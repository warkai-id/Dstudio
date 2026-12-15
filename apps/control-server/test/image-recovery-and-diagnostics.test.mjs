import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createImageResults} from '../image-results.mjs';
import {IMAGE_SUBMIT_TIMEOUT_MS,resolveImageSubmitTimeoutMs} from '../image-private-adapter.mjs';
import {createLocalConsole} from '../server.mjs';

test('image-results: autoClosedAt releases hold from teamHolds & triggers onHoldReleased; confirmNotCreated closes submission_unknown cleanly', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ds-img-rec-'));
  t.after(() => rm(root, { recursive: true, force: true }));

  const released = [];
  const store = createImageResults({
    root,
    saveAsset: async () => ({ id: 'a'.repeat(24) }),
    settle: async () => {},
    loadMedia: async () => { throw new Error('unused'); },
    onHoldReleased: (id) => released.push(id),
  });

  const id1 = '1'.repeat(24);
  const id2 = '2'.repeat(24);
  await store.begin({ id: id1, provider: '888api', model: 'gpt-image-2', projectId: null, charged: 548, costMicros: 200_000, requestHash: 'h1' });
  await store.failed(id1, true, { durationMs: 120_005, timeoutMs: 120_000, errorName: 'TimeoutError', networkCode: null, httpStatus: null, referenceCount: 1, referenceBytes: 1000, outcome: 'timeout' });

  await store.begin({ id: id2, provider: '888api', model: 'gpt-image-2', projectId: null, charged: 548, costMicros: 200_000, requestHash: 'h2' });
  await store.failed(id2, true, { durationMs: 4200, timeoutMs: 120_000, errorName: null, networkCode: null, httpStatus: 503, referenceCount: 0, referenceBytes: 0, outcome: 'http_error' });

  // Both initially held
  assert.equal((await store.teamHolds()).length, 2);
  const unknownBefore = await store.listUnknown();
  assert.equal(unknownBefore.length, 2);
  assert.equal(unknownBefore.find((j) => j.id === id1).submitDiagnostics.outcome, 'timeout');
  assert.equal(unknownBefore.find((j) => j.id === id2).submitDiagnostics.httpStatus, 503);

  // Admin confirms id2 not created -> transitions to failed, releases hold
  await assert.rejects(() => store.confirmNotCreated(id2, { evidenceRef: 'x' }), { code: 'IMAGE_CONFIRMATION_REQUIRED' });
  const closed2 = await store.confirmNotCreated(id2, { evidenceRef: 'LOG-888-NO-TASK-002' });
  assert.equal(closed2.state, 'failed');
  assert.equal(closed2.errorCode, 'IMAGE_NOT_CREATED');
  assert.deepEqual(released, [id2]);
  assert.deepEqual((await store.teamHolds()).map((r) => r.id), [id1]);

  // After 6+ hours, recoverAll sets autoClosedAt on id1 -> releases hold automatically from teamHolds & calls onHoldReleased
  const futureNow = Date.now() + 7 * 60 * 60 * 1000;
  await store.recoverAll({ skipRemote: true, now: futureNow });
  assert.deepEqual(released, [id2, id1]);
  assert.equal((await store.teamHolds()).length, 0, 'autoClosedAt job must no longer hold balance');
  const listed = await store.list();
  assert.ok(listed.find((j) => j.id === id1).autoClosedAt);
});

test('resolveImageSubmitTimeoutMs: defaults to 120s and honors provider/global env overrides with safe clamping', () => {
  assert.equal(IMAGE_SUBMIT_TIMEOUT_MS, 120_000);
  assert.equal(resolveImageSubmitTimeoutMs({ provider: '888api', env: {} }), 120_000);
  assert.equal(resolveImageSubmitTimeoutMs({ provider: '888api', env: { DRAMASAKU_IMAGE_SUBMIT_TIMEOUT_888API_MS: '180000' } }), 180_000);
  assert.equal(resolveImageSubmitTimeoutMs({ provider: 'future_img', env: { DRAMASAKU_IMAGE_SUBMIT_TIMEOUT_MS: '150000' } }), 150_000);
  assert.equal(resolveImageSubmitTimeoutMs({ provider: '888api', env: { DRAMASAKU_IMAGE_SUBMIT_TIMEOUT_MS: '1000' } }), 15_000);
  assert.equal(resolveImageSubmitTimeoutMs({ provider: '888api', env: { DRAMASAKU_IMAGE_SUBMIT_TIMEOUT_MS: '9999999' } }), 600_000);
});

test('HTTP /api/admin/image-recovery is admin-only and releases submission_unknown image jobs cleanly', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ds-img-http-rec-'));
  const port = 53100 + Math.floor(Math.random() * 400);
  const app = createLocalConsole({
    port,
    internalTeam: true,
    managedVideo: true,
    stagingImagePaid: true,
    publicOrigin: 'https://studio-mock.example.com',
    referenceMediaOrigin: 'https://media-mock.example.com',
    adminToken: 'admin-img-rec-token-12345678',
    teamMemberToken: 'member-img-rec-token-1234',
    vaultKey: randomBytes(32).toString('base64'),
    vaultFile: join(root, 'vault.enc'),
    channelMediaHosts: { '888api': ['888api.xin'] },
  });
  await app.listen();
  t.after(async () => {
    await new Promise((r) => app.server.close(r));
    await app.videoEngine.close();
    await rm(root, { recursive: true, force: true });
  });

  const base = `http://127.0.0.1:${port}`;
  async function login(token) {
    const res = await fetch(base + '/api/login', {
      method: 'POST',
      headers: { origin: base, 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    assert.equal(res.status, 200);
    const cookie = res.headers.get('set-cookie').split(';')[0];
    const { csrf } = await res.json();
    return async (path, method = 'GET', body) => {
      const r = await fetch(base + path, {
        method,
        headers: {
          cookie,
          origin: base,
          ...(body !== undefined ? { 'content-type': 'application/json', 'x-dramasaku-csrf': csrf } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      return { status: r.status, data: await r.json() };
    };
  }

  const admin = await login('admin-img-rec-token-12345678');
  const member = await login('member-img-rec-token-1234');

  // Seed a stale submission_unknown image record directly in image-results
  const imgStore = createImageResults({
    root: join(root, 'image-results'),
    saveAsset: async () => ({ id: 'a'.repeat(24) }),
    settle: async () => {},
    loadMedia: async () => { throw new Error('unused'); },
  });
  const jobId = 'a'.repeat(24);
  await imgStore.begin({ id: jobId, provider: '888api', model: 'gpt-image-2', projectId: null, charged: 548, costMicros: 200_000, requestHash: 'req-img-01' });
  await imgStore.failed(jobId, true, { durationMs: 120_010, timeoutMs: 120_000, errorName: 'TimeoutError', networkCode: null, httpStatus: null, referenceCount: 0, referenceBytes: 0, outcome: 'timeout' });

  // Member is strictly blocked
  assert.equal((await member('/api/admin/image-recovery')).status, 403);
  assert.equal((await member('/api/admin/image-recovery', 'POST', { id: jobId, evidenceRef: 'NO-IMG-001' })).status, 403);

  // Admin sees the job with submitDiagnostics
  const listRes = await admin('/api/admin/image-recovery');
  assert.equal(listRes.status, 200);
  assert.equal(listRes.data.jobs.length, 1);
  assert.equal(listRes.data.jobs[0].id, jobId);
  assert.equal(listRes.data.jobs[0].submitDiagnostics.outcome, 'timeout');

  // Invalid evidenceRef rejected
  assert.equal((await admin('/api/admin/image-recovery', 'POST', { id: jobId, evidenceRef: 'bad' })).status, 422);

  // Valid confirmation closes job & removes it from unknown list
  const closeRes = await admin('/api/admin/image-recovery', 'POST', { id: jobId, evidenceRef: 'NO-IMG-20261215-01' });
  assert.equal(closeRes.status, 200);
  assert.equal(closeRes.data.state, 'failed');
  assert.equal(closeRes.data.errorCode, 'IMAGE_NOT_CREATED');
  assert.equal((await admin('/api/admin/image-recovery')).data.jobs.length, 0);
});
