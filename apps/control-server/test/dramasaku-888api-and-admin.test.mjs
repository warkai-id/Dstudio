import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalConsole } from '../server.mjs';
import { createVideoEngine } from '../video-engine.mjs';
import { createEncryptedKeyPools } from '../../../packages/security/src/key-pools.mjs';
import { createSeedanceLocalStore } from '../../../packages/media/src/seedance-local-store.mjs';
import { openCredits } from '../credit-ledger.mjs';
import {
  HAPPYWAN_888API_ID,
  SEEDANCE_JM_888API_ID,
  C3_SEEDANCE_FULL_888API_ID,
  QD_KLING45_480_888API_ID,
  QD_B_KLING45_888API_ID,
  QK_MAGI2_888API_ID,
  compileVideo,
  channelAdapter,
  SUBMIT_TIMEOUT_MS,
  POLL_TIMEOUT_MS,
} from '../../../packages/providers/src/video-routes.mjs';

const MODEL_S = 'seedance2.5-S（全参考）';
const MODEL_R3 = 'Seedance2.5 · 720P（全参考）';
const MODEL_HT = 'seedance-2.5-HT（满血·官链）';

const mp4Cache = new Map();
async function tinyMp4(root, seconds = 5) {
  if (mp4Cache.has(seconds)) return mp4Cache.get(seconds);
  const out = join(root, `sample-${seconds}s.mp4`);
  execFileSync('ffmpeg', [
    '-y', '-f', 'lavfi', '-i', `color=c=black:s=160x288:d=${seconds}:r=5`,
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out,
  ], { stdio: 'ignore' });
  const buf = await readFile(out);
  mp4Cache.set(seconds, buf);
  return buf;
}

function makeClient(base) {
  let cookie = '', csrf = '';
  return {
    async login(token) {
      const r = await fetch(base + '/api/login', {
        method: 'POST',
        headers: { origin: base, 'content-type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const data = await r.json();
      if (r.ok) {
        cookie = (r.headers.get('set-cookie') || '').split(';')[0];
        csrf = data.csrf || '';
      }
      return { status: r.status, data };
    },
    async call(path, method = 'GET', body) {
      const headers = { ...(cookie ? { cookie } : {}) };
      if (method !== 'GET') {
        headers.origin = base;
        headers['x-dramasaku-csrf'] = csrf;
        headers['content-type'] = 'application/json';
      }
      const r = await fetch(base + path, {
        method,
        headers,
        body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
      });
      const ct = r.headers.get('content-type') || '';
      const data = ct.includes('application/json') ? await r.json() : await r.arrayBuffer();
      return { status: r.status, data, headers: r.headers };
    },
    async upload(path, binary, extraHeaders = {}) {
      const r = await fetch(base + path, {
        method: 'POST',
        headers: {
          ...(cookie ? { cookie } : {}),
          origin: base,
          'x-dramasaku-csrf': csrf,
          'content-type': 'application/octet-stream',
          ...extraHeaders,
        },
        body: binary,
      });
      const ct = r.headers.get('content-type') || '';
      const data = ct.includes('application/json') ? await r.json() : await r.arrayBuffer();
      return { status: r.status, data, headers: r.headers };
    },
  };
}

test('888API HappyWan-720p (non-XD): separate key, separate funds, official GET content without URL, single asset save & single debit', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ds-888api-e2e-'));
  const mp4 = await tinyMp4(root);
  const requests = [];
  const SECRET_888 = 'mock-888api-secret-only-12345';
  const SECRET_HUB = 'mock-hubmodel-secret-only-67890';
  let postCount = 0;

  const mockFetch = async (url, opts = {}) => {
    const u = new URL(url);
    requests.push({ url, origin: u.origin, pathname: u.pathname, method: opts.method || 'GET', auth: opts.headers?.authorization || null });
    if (u.origin === 'https://888api.xin' && u.pathname === '/v1/models') {
      assert.equal(opts.headers?.authorization, 'Bearer ' + SECRET_888);
      return Response.json({ data: [{ id: HAPPYWAN_888API_ID }, { id: 'HappyWan-720p-XD' }] });
    }
    if (u.origin === 'https://huatianli.cc' && u.pathname === '/v1/models') {
      assert.equal(opts.headers?.authorization, 'Bearer ' + SECRET_HUB);
      return Response.json({ data: [{ id: MODEL_S }, { id: MODEL_R3 }] });
    }
    if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos' && opts.method === 'POST') {
      postCount++;
      assert.equal(opts.headers?.authorization, 'Bearer ' + SECRET_888);
      const body = JSON.parse(opts.body);
      assert.equal(body.model, HAPPYWAN_888API_ID);
      assert.equal(body.seconds, 5);
      assert.equal(body.ratio, '9:16');
      assert.equal(body.resolution, '720p');
      assert.equal(body.duration, undefined);
      assert.equal(body.aspect_ratio, undefined);
      return Response.json({ id: 'task_888_no_url_001', object: 'video', status: 'queued' });
    }
    if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos/task_888_no_url_001' && opts.method === 'GET') {
      assert.equal(opts.headers?.authorization, 'Bearer ' + SECRET_888);
      // Succeeded WITHOUT video URL -> engine must use official GET .../content on same Task ID!
      return Response.json({ id: 'task_888_no_url_001', status: 'completed', progress: 100 });
    }
    if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos/task_888_no_url_001/content' && opts.method === 'GET') {
      assert.equal(opts.headers?.authorization, 'Bearer ' + SECRET_888);
      return new Response(mp4, { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': String(mp4.length) } });
    }
    throw new Error('UNEXPECTED_MOCK_REQUEST ' + opts.method + ' ' + url);
  };

  const port = 49100 + Math.floor(Math.random() * 800);
  const app = createLocalConsole({
    port,
    internalTeam: true,
    managedVideo: true,
    videoEnabled: true,
    videoCapabilityVerified: true,
    readOnlyEnabled: true,
    htPilotEnabled: true,
    publicOrigin: 'https://studio-mock.example.com',
    adminToken: 'admin-888-test-token-12345678',
    vaultKey: randomBytes(32).toString('base64'),
    vaultFile: join(root, 'vault.enc'),
    channelMediaHosts: { hubmodel: ['cdn.example.com'], '888api': ['cdn888.example.com'] },
    keyTestFetchImpl: mockFetch,
    channelFetch: mockFetch,
    videoFetchImpl: mockFetch,
  });
  await app.listen();
  t.after(async () => {
    await new Promise((r) => app.server.close(r));
    await app.videoEngine.close();
    await rm(root, { recursive: true, force: true });
  });

  const base = `http://127.0.0.1:${port}`;
  const admin = makeClient(base);
  assert.equal((await admin.login('admin-888-test-token-12345678')).status, 200);

  // Add separate Video keys for Hubmodel and 888API
  const add888 = await admin.call('/api/key-pools', 'POST', { group: 'video', provider: '888api', label: '888API Test', secret: SECRET_888 });
  assert.equal(add888.status, 201);
  const addHub = await admin.call('/api/key-pools', 'POST', { group: 'video', provider: 'hubmodel', label: 'Hubmodel Test', secret: SECRET_HUB });
  assert.equal(addHub.status, 201);

  // Test connections -> HappyWan-720p detected; HappyWan-720p-XD must NOT be offered!
  const test888 = await admin.call('/api/key-pools/test', 'POST', { keyId: add888.data.key.id });
  assert.equal(test888.status, 200);
  assert.deepEqual(test888.data.matchingVideoModels, [HAPPYWAN_888API_ID]);

  // Reject HappyWan-720p-XD
  const xdPreview = await admin.call('/api/video/preview', 'POST', {
    model: 'HappyWan-720p-XD', mode: 'text_to_video', prompt: 'Tes XD ditolak.', ratio: '9:16', resolution: '720p', duration: 5, assets: [],
  });
  assert.notEqual(xdPreview.status, 200);

  // Allocate Rp 50.000 ONLY to 888API (Hubmodel stays Rp 0!)
  const alloc888 = await admin.call('/api/team-budget/allocate', 'POST', { provider: '888api', amountIdr: 50000, reason: 'Alokasi tes mock 888API' });
  assert.equal(alloc888.status, 200);
  assert.equal(alloc888.data.providers['888api'].remainingIdr, 50000);
  assert.equal(alloc888.data.providers.hubmodel.remainingIdr, 0);

  // Preview HappyWan-720p 5s -> budget sufficient on 888API even though Hubmodel balance is 0
  const input = { model: HAPPYWAN_888API_ID, mode: 'text_to_video', prompt: 'Jakarta commuter train night scene.', ratio: '9:16', resolution: '720p', duration: 5, assets: [] };
  const preview = await admin.call('/api/video/preview', 'POST', input);
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  assert.equal(preview.data.provider, '888api');
  assert.equal(preview.data.budgetSufficient, true);
  assert.equal(preview.data.estimateCny, '1.40');
  assert.equal(preview.data.estimate, Math.round(1.40 * 2742));

  // Submit HappyWan-720p
  const sub = await admin.call('/api/video/submit', 'POST', {
    input,
    consent: 'I_ACCEPT_PROVIDER_CHARGES',
    actionId: 'act-888-no-url-001',
    expectedQuote: preview.data.estimate,
    expectedRequestHash: preview.data.requestHash,
  });
  assert.equal(sub.status, 201, JSON.stringify(sub.data));
  const jobId = sub.data.job.id;

  // Wait for pump() submit + check() poll -> GET .../content -> ready
  await app.videoEngine.pump();
  const checked = await app.videoEngine.check(jobId);
  assert.equal(checked.status, 'ready');
  assert.equal(checked.provider, '888api');
  assert.equal(checked.providerTaskId, 'task_888_no_url_001');
  assert.ok(checked.assetId, 'MP4 must be saved to Assets once');
  assert.equal(postCount, 1, 'Must never re-POST');

  // Verify official GET .../content was called on exact same Task ID & auth only went to 888api.xin
  const contentCalls = requests.filter((r) => r.pathname === '/v1/videos/task_888_no_url_001/content');
  assert.equal(contentCalls.length, 1);
  assert.equal(contentCalls[0].origin, 'https://888api.xin');
  assert.equal(contentCalls[0].method, 'GET');

  // Verify single debit on 888API (¥1.40 = Rp 3.839) and ZERO debit on Hubmodel
  const budgetAfter = (await admin.call('/api/team-budget')).data;
  assert.equal(budgetAfter.providers['888api'].spentCny, '1.40');
  assert.equal(budgetAfter.providers['888api'].remainingIdr, 50000 - Math.round(1.4 * 2742));
  assert.equal(budgetAfter.providers.hubmodel.spentCny, '0.00');
  assert.equal(budgetAfter.providers.hubmodel.remainingIdr, 0);

  // Re-checking already-ready job must NOT double-debit or duplicate asset
  await assert.rejects(() => app.videoEngine.check(jobId), { code: 'VIDEO_JOB_NOT_POLLABLE' });
  const assets = (await admin.call('/api/seedance/assets')).data.assets;
  assert.equal(assets.filter((a) => a.generatedJobId === jobId).length, 1, 'Single saved MP4 asset');
  const budgetAfterRecheck = (await admin.call('/api/team-budget')).data;
  assert.equal(budgetAfterRecheck.providers['888api'].spentCny, '1.40', 'Zero double debit');

  // Verify playable & downloadable via /api/video/jobs/:id/media
  const mediaRes = await admin.call(`/api/video/jobs/${jobId}/media?download=1`);
  assert.equal(mediaRes.status, 200);
  assert.equal(mediaRes.headers.get('content-type'), 'video/mp4');
  assert.match(mediaRes.headers.get('content-disposition') || '', /attachment/);
});

test('GET .../content redirect strips Authorization header on CDN hop and blocks unapproved redirect host', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ds-content-redirect-'));
  const mp4 = await tinyMp4(root);
  t.after(async () => { await rm(root, { recursive: true, force: true }); });

  const keyPool = createEncryptedKeyPools({ file: join(root, 'keys.enc'), key: randomBytes(32).toString('base64') });
  const added = await keyPool.add({ label: '888API Redirect Test', provider: '888api', group: 'video', secret: 'secret-never-leak-to-cdn' });
  const seen = [];

  // Case 1: Redirect to APPROVED CDN host -> Authorization MUST be stripped on CDN request
  const engineOk = createVideoEngine({
    root: join(root, 'eng-ok'),
    keyPool,
    readOnlyEnabled: true,
    channelMediaHosts: { '888api': ['cdn-approved.example.com'] },
    channelFetch: async (url, opts = {}) => {
      seen.push({ url, auth: opts.headers?.authorization || null, method: opts.method || 'GET' });
      const u = new URL(url);
      if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos/task_redir_ok') {
        return Response.json({ status: 'completed' });
      }
      if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos/task_redir_ok/content') {
        assert.equal(opts.headers?.authorization, 'Bearer secret-never-leak-to-cdn');
        return new Response(null, { status: 302, headers: { location: 'https://cdn-approved.example.com/out/video.mp4' } });
      }
      if (u.origin === 'https://cdn-approved.example.com' && u.pathname === '/out/video.mp4') {
        assert.equal(opts.headers?.authorization, undefined, 'Authorization MUST NOT be forwarded to CDN redirect!');
        return new Response(mp4, { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': String(mp4.length) } });
      }
      throw new Error('UNEXPECTED ' + url);
    },
  });
  await engineOk.init();
  const jobOk = await engineOk.importTask({ providerTaskId: 'task_redir_ok', keyId: added.id });
  assert.equal(jobOk.status, 'ready');
  assert.equal(seen.length, 3);
  assert.equal(seen[2].auth, null);
  await engineOk.close();

  // Case 2: Redirect to UNAPPROVED host -> rejected with VIDEO_RESULT_HOST_NOT_APPROVED, zero fetch to attacker host
  let attackerTouched = false;
  const engineBad = createVideoEngine({
    root: join(root, 'eng-bad'),
    keyPool,
    readOnlyEnabled: true,
    channelMediaHosts: { '888api': ['cdn-approved.example.com'] },
    channelFetch: async (url) => {
      const u = new URL(url);
      if (u.origin === 'https://attacker.evil') { attackerTouched = true; throw new Error('LEAKED'); }
      if (u.pathname === '/v1/videos/task_redir_bad') return Response.json({ status: 'completed' });
      if (u.pathname === '/v1/videos/task_redir_bad/content') {
        return new Response(null, { status: 302, headers: { location: 'https://attacker.evil/steal.mp4' } });
      }
      throw new Error('UNEXPECTED ' + url);
    },
  });
  await engineBad.init();
  const jobBad = await engineBad.importTask({ providerTaskId: 'task_redir_bad', keyId: added.id });
  assert.equal(jobBad.status, 'download_pending');
  assert.equal(jobBad.errorCode, 'VIDEO_RESULT_HOST_NOT_APPROVED');
  assert.equal(attackerTouched, false);
  await engineBad.close();
});

test('Zero cross-provider fallback: 888API never falls back to Hubmodel, Hubmodel/Auto never falls back to 888API', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ds-no-fallback-'));
  t.after(async () => { await rm(root, { recursive: true, force: true }); });
  const keyPool = createEncryptedKeyPools({ file: join(root, 'keys.enc'), key: randomBytes(32).toString('base64') });
  // Only 888API key configured (no Hubmodel key)
  await keyPool.add({ label: 'Only 888API', provider: '888api', group: 'video', secret: 'only-888-key-secret' });
  const mockFetch = async (url) => {
    const u = new URL(url);
    if (u.origin === 'https://888api.xin' && u.pathname === '/v1/models') return Response.json({ data: [{ id: HAPPYWAN_888API_ID }] });
    throw new Error('CROSS_PROVIDER_LEAK ' + url);
  };
  const ledger = openCredits(join(root, 'credits.db'));
  ledger.lot({ provider: '888api', unit: 'CNY', units: 20, principal: 54840, fee: 0, reference: 'LOT-888-ONLY' });
  ledger.request('local-admin', { id: 'req-888', amount: 50000 });
  ledger.fund({ owner: 'local-admin', kind: 'topup', amount: 50000, reference: 'TOPUP-888', related: 'req-888', lot: ledger.lotBalances()[0].id });

  const engine = createVideoEngine({
    root: join(root, 'jobs'),
    keyPool,
    creditLedger: ledger,
    managed: true,
    enabled: true,
    capabilityVerified: true,
    channelFetch: mockFetch,
    catalogFetch: mockFetch,
  });
  await engine.init();
  await engine.configure({ provider: '888api', mode: 'auto', manual: '888api', limit: 1, priority: 1, enabled: true, quote: 30000, credit: 50000, revision: 0 });

  // Auto (dramasaku-seedance-2.5) MUST stay Hubmodel-only -> throws VIDEO_NO_ROUTE rather than falling back to 888API
  await assert.rejects(
    () => engine.prepare({ model: 'dramasaku-seedance-2.5', mode: 'text_to_video', prompt: 'No cross fallback', ratio: '9:16', resolution: '720p', duration: 5, assets: [] }),
    { code: 'VIDEO_NO_ROUTE' },
  );
  // Explicit Hubmodel model must fail (never routed to 888API)
  await assert.rejects(
    () => engine.submit({
      input: { model: MODEL_S, mode: 'text_to_video', prompt: 'Hubmodel requested without key', ratio: '9:16', resolution: '720p', duration: 5, assets: [] },
      consent: 'I_ACCEPT_PROVIDER_CHARGES',
      actionId: 'act-hub-missing-0001',
    }),
    (e) => ['VIDEO_ROUTE_DISABLED', 'VIDEO_NO_ACTIVE_KEY', 'VIDEO_CREDIT_LOW'].includes(e.code),
  );
  await engine.close();
  ledger.close();
});

test('Timeout / no re-POST: 888API adapter uses 90s POST / 30s poll and engine never resends after timeout', async (t) => {
  assert.equal(SUBMIT_TIMEOUT_MS, 90_000);
  assert.equal(POLL_TIMEOUT_MS, 30_000);

  let postCalls = 0;
  const hanging888 = channelAdapter('888api', 'mock-888-timeout-key', (url, opts) => new Promise((_, reject) => {
    if (opts.method === 'POST') postCalls++;
    const keepalive = setTimeout(() => {}, 500);
    opts.signal?.addEventListener('abort', () => { clearTimeout(keepalive); reject(opts.signal.reason); }, { once: true });
  }), { submitTimeoutMs: 40, pollTimeoutMs: 20 });

  await assert.rejects(
    () => hanging888.submit(compileVideo({ model: HAPPYWAN_888API_ID, mode: 'text_to_video', prompt: 'Timeout test', ratio: '9:16', resolution: '720p', duration: 5, assets: [] }, () => null, { forDispatch: true })),
    (e) => e?.name === 'TimeoutError' && e?.definitelyNotAccepted !== true,
  );
  assert.equal(postCalls, 1);

  // Full engine check: ambiguous timeout -> submission_unknown, 1 POST, pump() does NOT re-POST
  const root = await mkdtemp(join(tmpdir(), 'ds-888-timeout-eng-'));
  t.after(async () => { await rm(root, { recursive: true, force: true }); });
  const keyPool = createEncryptedKeyPools({ file: join(root, 'keys.enc'), key: randomBytes(32).toString('base64') });
  await keyPool.add({ label: '888 Timeout', provider: '888api', group: 'video', secret: 'mock-888-timeout-key' });
  const ledger = openCredits(join(root, 'credits.db'));
  ledger.lot({ provider: '888api', unit: 'CNY', units: 20, principal: 54840, fee: 0, reference: 'LOT-888-TO' });
  ledger.request('local-admin', { id: 'req-to', amount: 50000 });
  ledger.fund({ owner: 'local-admin', kind: 'topup', amount: 50000, reference: 'TOPUP-TO', related: 'req-to', lot: ledger.lotBalances()[0].id });

  let enginePosts = 0;
  const engine = createVideoEngine({
    root: join(root, 'jobs'),
    keyPool,
    creditLedger: ledger,
    managed: true,
    enabled: true,
    capabilityVerified: true,
    catalogFetch: async () => Response.json({ data: [{ id: HAPPYWAN_888API_ID }] }),
    channelFetch: async (url, opts) => {
      if (opts.method === 'POST') {
        enginePosts++;
        const err = new Error('Simulated timeout');
        err.name = 'TimeoutError';
        throw err;
      }
      return Response.json({ data: [{ id: HAPPYWAN_888API_ID }] });
    },
  });
  await engine.init();
  await engine.configure({ provider: '888api', mode: 'manual', manual: '888api', limit: 1, priority: 1, enabled: true, quote: 30000, credit: 50000, revision: 0 });
  const j = await engine.submit({
    input: { model: HAPPYWAN_888API_ID, mode: 'text_to_video', prompt: 'Ambiguous timeout', ratio: '9:16', resolution: '720p', duration: 5, assets: [] },
    consent: 'I_ACCEPT_PROVIDER_CHARGES',
    actionId: 'act-timeout-once',
  });
  await engine.pump();
  assert.equal(engine.job(j.id).status, 'submission_unknown');
  assert.equal(enginePosts, 1);
  // Calling pump() again MUST NOT resend!
  await engine.pump();
  assert.equal(enginePosts, 1);
  await engine.close();
  ledger.close();
});

test('Hubmodel regression: Seedance S, Route 3, and HT 2.5 (480p 5s) succeed without touching 888API funds', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ds-hub-reg-'));
  const mp4 = await tinyMp4(root);
  const SECRET_HUB = 'mock-hub-reg-secret-123';
  const mockFetch = async (url, opts = {}) => {
    const u = new URL(url);
    if (u.origin === 'https://huatianli.cc' && u.pathname === '/v1/models') {
      return Response.json({ data: [{ id: MODEL_S }, { id: MODEL_R3 }, { id: MODEL_HT }] });
    }
    if (u.origin === 'https://huatianli.cc' && u.pathname === '/v1/video/generations' && opts.method === 'POST') {
      const body = JSON.parse(opts.body);
      return Response.json({ task_id: 'task_hub_' + (body.model === MODEL_HT ? 'ht' : body.model === MODEL_R3 ? 'r3' : 's') });
    }
    if (u.origin === 'https://huatianli.cc' && u.pathname.startsWith('/v1/video/generations/task_hub_')) {
      const id = u.pathname.split('/').pop();
      // HT returns metadata.url; S & R3 return no URL (tests GET .../content recovery on Hubmodel too!)
      if (id === 'task_hub_ht') return Response.json({ id, status: 'completed', progress: 100, metadata: { url: `https://huatianli.cc/v1/videos/${id}/content?sig=ok` } });
      return Response.json({ data: { status: 'completed' } });
    }
    if (u.origin === 'https://huatianli.cc' && u.pathname.endsWith('/content')) {
      assert.equal(opts.headers?.authorization, 'Bearer ' + SECRET_HUB);
      return new Response(mp4, { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': String(mp4.length) } });
    }
    throw new Error('UNEXPECTED_HUB_MOCK ' + url);
  };

  const port = 49900 + Math.floor(Math.random() * 500);
  const app = createLocalConsole({
    port,
    internalTeam: true,
    managedVideo: true,
    videoEnabled: true,
    videoCapabilityVerified: true,
    readOnlyEnabled: true,
    htPilotEnabled: true,
    publicOrigin: 'https://studio-mock.example.com',
    adminToken: 'admin-hub-reg-token-12345678',
    vaultKey: randomBytes(32).toString('base64'),
    vaultFile: join(root, 'vault.enc'),
    channelMediaHosts: { hubmodel: ['cdn.example.com'] },
    keyTestFetchImpl: mockFetch,
    channelFetch: mockFetch,
    videoFetchImpl: mockFetch,
  });
  await app.listen();
  t.after(async () => {
    await new Promise((r) => app.server.close(r));
    await app.videoEngine.close();
    await rm(root, { recursive: true, force: true });
  });

  const base = `http://127.0.0.1:${port}`;
  const admin = makeClient(base);
  assert.equal((await admin.login('admin-hub-reg-token-12345678')).status, 200);

  const addHub = await admin.call('/api/key-pools', 'POST', { group: 'video', provider: 'hubmodel', label: 'Hub Reg', secret: SECRET_HUB });
  assert.equal(addHub.status, 201);
  assert.equal((await admin.call('/api/key-pools/test', 'POST', { keyId: addHub.data.key.id })).status, 200);
  assert.equal((await admin.call('/api/hubmodel/paid-allocation', 'POST', { amountCny: '10.00', topupRef: 'HUB-REG-10' })).status, 200);
  assert.equal((await admin.call('/api/team-budget/allocate', 'POST', { provider: '888api', amountIdr: 40000, reason: 'Saldo 888API terpisah' })).status, 200);

  // Run HT 2.5 480p 5s end-to-end
  const htIn = { model: MODEL_HT, mode: 'text_to_video', prompt: 'HT 2.5 regression check', ratio: '9:16', resolution: '480p', duration: 5, assets: [] };
  const prev = await admin.call('/api/video/preview', 'POST', htIn);
  assert.equal(prev.status, 200, JSON.stringify(prev.data));
  assert.equal(prev.data.estimateCny, '1.50');
  const sub = await admin.call('/api/video/submit', 'POST', {
    input: htIn,
    consent: 'I_ACCEPT_PROVIDER_CHARGES',
    actionId: 'act-hub-ht-reg-0001',
    expectedQuote: prev.data.estimate,
    expectedRequestHash: prev.data.requestHash,
  });
  assert.equal(sub.status, 201, JSON.stringify(sub.data));
  await app.videoEngine.pump();
  const ready = await app.videoEngine.check(sub.data.job.id);
  assert.equal(ready.status, 'ready');
  assert.equal(ready.providerTaskId, 'task_hub_ht');
  assert.ok(ready.assetId);

  // Verify 888API balance was completely untouched!
  const b = (await admin.call('/api/team-budget')).data;
  assert.equal(b.providers['888api'].remainingIdr, 40000);
  assert.equal(b.providers['888api'].spentCny, '0.00');
});

test('Admin vs Team controls: separated Video/Image keys, model toggle, per-provider saldo adjust + reason + history, Team view-only', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ds-admin-team-'));
  const port = 50500 + Math.floor(Math.random() * 500);
  const mockFetch = async (url) => {
    const u = new URL(url);
    if (u.origin === 'https://888api.xin') return Response.json({ data: [{ id: HAPPYWAN_888API_ID }] });
    return Response.json({ data: [{ id: MODEL_S }, { id: MODEL_R3 }] });
  };
  const app = createLocalConsole({
    port,
    internalTeam: true,
    managedVideo: true,
    videoEnabled: true,
    videoCapabilityVerified: true,
    htPilotEnabled: true,
    publicOrigin: 'https://studio-mock.example.com',
    adminToken: 'admin-controls-token-12345678',
    teamMemberToken: 'team-member-token-1234567890',
    vaultKey: randomBytes(32).toString('base64'),
    vaultFile: join(root, 'vault.enc'),
    channelMediaHosts: { hubmodel: ['cdn.example.com'], '888api': ['cdn.example.com'] },
    keyTestFetchImpl: mockFetch,
    channelFetch: mockFetch,
  });
  await app.listen();
  t.after(async () => {
    await new Promise((r) => app.server.close(r));
    await app.videoEngine.close();
    await rm(root, { recursive: true, force: true });
  });

  const base = `http://127.0.0.1:${port}`;
  const admin = makeClient(base);
  const member = makeClient(base);
  assert.equal((await admin.login('admin-controls-token-12345678')).status, 200);
  assert.equal((await member.login('team-member-token-1234567890')).status, 200);

  // Admin session role vs Member session role
  assert.equal((await admin.call('/api/session')).data.role, 'admin');
  assert.equal((await member.call('/api/session')).data.role, 'member');

  // Admin adds separated Video (Hubmodel & 888API) and Image (Hubmodel) keys; Image rejects 888API
  assert.equal((await admin.call('/api/key-pools', 'POST', { group: 'video', provider: 'hubmodel', label: 'Vid Hub', secret: 'vid-hub-secret' })).status, 201);
  assert.equal((await admin.call('/api/key-pools', 'POST', { group: 'video', provider: '888api', label: 'Vid 888', secret: 'vid-888-secret' })).status, 201);
  assert.equal((await admin.call('/api/key-pools', 'POST', { group: 'creative', provider: 'hubmodel', label: 'Img Hub', secret: 'img-hub-secret' })).status, 201);
  assert.equal((await admin.call('/api/key-pools', 'POST', { group: 'creative', provider: '888api', label: 'Img 888 Bad', secret: 'img-888-secret' })).status, 422);

  // Admin toggles HappyWan-720p OFF via /api/admin/models -> excluded from available models
  const modelsBefore = await admin.call('/api/admin/models');
  assert.equal(modelsBefore.status, 200);
  assert.equal(modelsBefore.data.routes.length, 2);
  const toggleOff = await admin.call('/api/admin/models', 'POST', { provider: '888api', model: HAPPYWAN_888API_ID, enabled: false });
  assert.equal(toggleOff.status, 200);
  const statusOff = (await admin.call('/api/video/status')).data;
  assert.ok(!statusOff.catalogModels.includes(HAPPYWAN_888API_ID));
  assert.equal((await admin.call('/api/admin/models', 'POST', { provider: '888api', model: HAPPYWAN_888API_ID, enabled: true })).status, 200);

  // Admin allocates & adjusts (+/-) per-provider balance with mandatory reason + persistent history
  assert.equal((await admin.call('/api/team-budget/allocate', 'POST', { provider: 'hubmodel', amountIdr: 100000, reason: 'Saldo awal Hubmodel' })).status, 200);
  assert.equal((await admin.call('/api/team-budget/allocate', 'POST', { provider: '888api', amountIdr: 60000, reason: 'Saldo awal 888API' })).status, 200);
  // Missing reason on adjust MUST be rejected with 422 BUDGET_REASON_REQUIRED
  const badAdj = await admin.call('/api/team-budget/adjust', 'POST', { provider: '888api', amountIdr: -10000, reason: '' });
  assert.equal(badAdj.status, 422);
  assert.equal(badAdj.data.error, 'BUDGET_REASON_REQUIRED');
  // Valid signed negative correction on 888api -> only 888api changes, recorded in history
  const goodAdj = await admin.call('/api/team-budget/adjust', 'POST', { provider: '888api', amountIdr: -15000, reason: 'Koreksi selisih rekonsiliasi' });
  assert.equal(goodAdj.status, 200);
  assert.equal(goodAdj.data.providers['888api'].remainingIdr, 45000);
  assert.equal(goodAdj.data.providers.hubmodel.remainingIdr, 100000);
  assert.ok(goodAdj.data.history.some((h) => h.kind === 'correction' && h.provider === '888api' && h.deltaIdr === -15000 && h.reason === 'Koreksi selisih rekonsiliasi'));

  // Team (member) sees remaining budget ONLY, cannot see admin history or mutate keys/models/saldo
  const memberBudget = await member.call('/api/team-budget');
  assert.equal(memberBudget.status, 200);
  assert.equal(memberBudget.data.canEdit, false);
  assert.deepEqual(memberBudget.data.history, []);
  assert.equal(memberBudget.data.providers['888api'].remainingIdr, 45000);
  assert.equal(memberBudget.data.providers.hubmodel.remainingIdr, 100000);

  assert.equal((await member.call('/api/key-pools', 'POST', { group: 'video', provider: '888api', label: 'Sneak', secret: 'nope' })).status, 403);
  assert.equal((await member.call('/api/admin/models', 'POST', { provider: '888api', model: HAPPYWAN_888API_ID, enabled: false })).status, 403);
  assert.equal((await member.call('/api/team-budget/allocate', 'POST', { provider: '888api', amountIdr: 5000, reason: 'unauthorized' })).status, 403);
  assert.equal((await member.call('/api/team-budget/adjust', 'POST', { provider: '888api', amountIdr: 5000, reason: 'unauthorized' })).status, 403);
});

test('UI contract: Video Studio first/default, hidden studios non-destructive, Image Studio default vs Mode Profesional creative-only', async () => {
  const ui = await readFile(new URL('../ui.html', import.meta.url), 'utf8');
  const appJs = await readFile(new URL('../app.js', import.meta.url), 'utf8');

  // Video Studio is the first studio link & default view
  assert.ok(ui.indexOf('data-view="video-studio"') < ui.indexOf('data-view="image-studio"'));
  assert.match(appJs, /if\(!view\|\|!pageMeta\[view\]\)view='video-studio'/);
  assert.match(appJs, /DISABLED_STUDIOS=new Set\(\['motion-studio','voice-studio','film-studio'\]\)/);

  // Hidden studios have hidden nav links, but their data sections still exist non-destructively
  assert.match(ui, /data-view="motion-studio" href="#motion-studio" hidden/);
  assert.match(ui, /data-view="voice-studio" href="#voice-studio" hidden/);
  assert.match(ui, /data-view="film-studio" href="#film-studio" hidden/);

  // Studio Gambar: default prompt, ref, model, ratio, resolution; Mode Profesional creative specs only (shot/plan hidden)
  assert.match(ui, /id="image-prompt"/);
  assert.match(ui, /id="image-reference-slots"/);
  assert.match(ui, /id="image-model"/);
  assert.match(ui, /id="image-ratio"/);
  assert.match(ui, /id="image-output-size"/);
  assert.match(ui, /id="image-professional-settings"/);
  assert.match(ui, /<div hidden><label for="image-shot">/);
  assert.match(ui, /id="image-from-plan"[^>]*hidden/);

  // Admin dashboard has Kontrol API & Model + Saldo per Provider
  assert.match(ui, /id="admin-model-controls"/);
  assert.match(ui, /id="admin-provider-budgets"/);
  assert.match(ui, /id="admin-budget-provider"/);
  assert.match(ui, /id="admin-budget-kind"/);
  assert.match(ui, /id="admin-budget-reason"/);
  assert.match(ui, /id="admin-budget-history"/);

  // No stale "Lokal Internal" label visible in UI; UI estimate matches official ¥0.28/s (2–45s)
  assert.doesNotMatch(ui, /Lokal Internal/);
  assert.match(appJs, /'HappyWan-720p':\{basis:'per-second',tiers:\{'720p':0\.28\},minDuration:2,maxDuration:45\}/);
});

test('888API HappyWan-720p official docs: 45s output + 30s reference video in payload.videos -> POST /v1/videos -> GET /v1/videos/{id}/content -> single debit ¥21.00 with temporary ¥25.20 reserve', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ds-hw-45s-30s-'));
  const mp4_30s = await tinyMp4(root, 30);
  const mp4_45s = await tinyMp4(root, 45);
  const SECRET_888 = 'mock-888-45s-secret';
  let capturedPayload = null;
  let postCalls = 0;

  const mockFetch = async (url, opts = {}) => {
    const u = new URL(url);
    if (u.origin === 'https://888api.xin' && u.pathname === '/v1/models') {
      return Response.json({ data: [{ id: HAPPYWAN_888API_ID }] });
    }
    if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos' && opts.method === 'POST') {
      postCalls++;
      capturedPayload = JSON.parse(opts.body);
      assert.equal(app.videoEngine.staging888ReservedCents(),2520);
      return Response.json({ id: 'task_hw_45s_001', object: 'video', status: 'queued' });
    }
    if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos/task_hw_45s_001' && opts.method === 'GET') {
      return Response.json({ id: 'task_hw_45s_001', status: 'completed', progress: 100 });
    }
    if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos/task_hw_45s_001/content' && opts.method === 'GET') {
      assert.equal(opts.headers?.authorization, 'Bearer ' + SECRET_888);
      return new Response(mp4_45s, { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': String(mp4_45s.length) } });
    }
    throw new Error('UNEXPECTED_45S_REQUEST ' + opts.method + ' ' + url);
  };

  const port = 51100 + Math.floor(Math.random() * 500);
  const app = createLocalConsole({
    port,
    internalTeam: true,
    managedVideo: true,
    videoEnabled: true,
    videoCapabilityVerified: true,
    readOnlyEnabled: true,
    staging888Paid: true,
    staging888Models: [HAPPYWAN_888API_ID],
    referenceMediaOrigin: 'https://refs-mock.example.com',
    publicOrigin: 'https://studio-mock.example.com',
    adminToken: 'admin-45s-test-token-12345678',
    vaultKey: randomBytes(32).toString('base64'),
    vaultFile: join(root, 'vault.enc'),
    channelMediaHosts: { '888api': ['888api.xin', 'cdn888.example.com'] },
    keyTestFetchImpl: mockFetch,
    channelFetch: mockFetch,
    videoFetchImpl: mockFetch,
  });
  await app.listen();
  t.after(async () => {
    await new Promise((r) => app.server.close(r));
    await app.videoEngine.close();
    await rm(root, { recursive: true, force: true });
  });

  const base = `http://127.0.0.1:${port}`;
  const admin = makeClient(base);
  assert.equal((await admin.login('admin-45s-test-token-12345678')).status, 200);

  // Configure with enough for the estimated debit, but not the temporary reserve.
  const k888 = await admin.call('/api/key-pools', 'POST', { group: 'video', provider: '888api', label: '888 45s', secret: SECRET_888 });
  assert.equal(k888.status, 201);
  assert.equal((await admin.call('/api/key-pools/test', 'POST', { keyId: k888.data.key.id })).status, 200);
  assert.equal((await admin.call('/api/team-budget/allocate', 'POST', { provider: '888api', amountCny: '22', reason: 'Uji output 45 detik' })).status, 200);

  // Upload a 30-second reference MP4 video, inspect it, and bind a public HTTPS URL
  const loginRes = await fetch(base + '/api/login', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ token: 'admin-45s-test-token-12345678' }) });
  const cookie = loginRes.headers.get('set-cookie').split(';')[0];
  const { csrf } = await loginRes.json();
  const up = await fetch(base + '/api/seedance/assets', {
    method: 'POST',
    headers: { origin: base, cookie, 'x-dramasaku-csrf': csrf, 'content-type': 'application/octet-stream', 'x-asset-name': 'motion-30s.mp4' },
    body: mp4_30s,
  });
  assert.equal(up.status, 201);
  const videoAssetId = (await up.json()).asset.id;
  const insp = await admin.call(`/api/seedance/assets/${videoAssetId}/inspect`, 'POST', {});
  assert.equal(insp.status, 200);
  assert.ok(insp.data.asset.durationSeconds >= 29.5 && insp.data.asset.durationSeconds <= 30.5);
  const bind = await admin.call(`/api/seedance/assets/${videoAssetId}/reference`, 'POST', { reference: 'https://cdn888.example.com/motion-30s.mp4' });
  assert.equal(bind.status, 200);

  // Preview includes the 30-second video reference; reservation covers up to 45 seconds.
  const input = {
    model: HAPPYWAN_888API_ID,
    mode: 'reference',
    prompt: 'Lanjutkan aksi @video1 selama 45 detik penuh.',
    ratio: '4:3',
    resolution: '720p',
    duration: 45,
    assets: [{ assetId: videoAssetId, role: 'reference_video' }],
  };
  const prev = await admin.call('/api/video/preview', 'POST', input);
  assert.equal(prev.status, 200, JSON.stringify(prev.data));
  assert.equal(prev.data.estimateCny, '21.00');
  assert.equal(prev.data.estimate, 57582);
  assert.equal(prev.data.reserveCny, '25.20');
  assert.equal(prev.data.budgetSufficient, false);
  const blocked=await admin.call('/api/video/submit','POST',{
    input,consent:'I_ACCEPT_PROVIDER_CHARGES',actionId:'act-hw-45s-30s-hold',
    expectedQuote:prev.data.estimate,expectedRequestHash:prev.data.requestHash,
  });
  assert.equal(blocked.status,409);
  assert.equal(postCalls,0);
  assert.equal((await admin.call('/api/team-budget/allocate','POST',{
    provider:'888api',amountCny:'8',reason:'Cadangan sementara HappyWan',
  })).status,200);

  // Submit -> pump -> check -> ready
  const sub = await admin.call('/api/video/submit', 'POST', {
    input,
    consent: 'I_ACCEPT_PROVIDER_CHARGES',
    actionId: 'act-hw-45s-30s-0001',
    expectedQuote: prev.data.estimate,
    expectedRequestHash: prev.data.requestHash,
  });
  assert.equal(sub.status, 201, JSON.stringify(sub.data));
  await app.videoEngine.pump();
  assert.equal(app.videoEngine.staging888ReservedCents(),2100);
  const ready = await app.videoEngine.check(sub.data.job.id);
  assert.equal(ready.status, 'ready');
  assert.equal(postCalls, 1);
  assert.equal(app.videoEngine.staging888ReservedCents(),0);
  await assert.rejects(()=>app.videoEngine.check(sub.data.job.id),{code:"VIDEO_JOB_NOT_POLLABLE"});

  // Verify exact official payload fields sent to POST /v1/videos (including videos array!)
  assert.deepEqual(capturedPayload, {
    model: HAPPYWAN_888API_ID,
    prompt: input.prompt,
    seconds: 45,
    resolution: '720p',
    ratio: '4:3',
    videos: ['https://cdn888.example.com/motion-30s.mp4'],
  });

  // Full-tariff debit is posted once; Hubmodel is untouched.
  const b = (await admin.call('/api/team-budget')).data;
  assert.equal(b.providers['888api'].spentCny, '21.00');
  assert.equal(b.providers['888api'].remainingIdr, 82260 - 57582);
  assert.equal(b.providers.hubmodel.spentCny, '0.00');
});

test('888API HappyWan-720p attachment limits: 50 images / 10 videos / 10 audios, clips 2–45s, separate 45s totals per category', () => {
  const store = new Map();
  for (let i = 1; i <= 51; i++) store.set(`img${i}`, { id: `img${i}`, kind: 'image', sha256: '1'.repeat(64), bytes: 100_000, providerReference: `https://cdn888.example.com/i${i}.png` });
  for (let i = 1; i <= 11; i++) store.set(`vid${i}`, { id: `vid${i}`, kind: 'video', inspected: true, sha256: '2'.repeat(64), bytes: 500_000, durationSeconds: 4, providerReference: `https://cdn888.example.com/v${i}.mp4` });
  for (let i = 1; i <= 11; i++) store.set(`aud${i}`, { id: `aud${i}`, kind: 'audio', inspected: true, mime: 'audio/mpeg', sha256: '3'.repeat(64), bytes: 200_000, durationSeconds: 4, providerReference: `https://cdn888.example.com/a${i}.mp3` });
  store.set('vid30', { id: 'vid30', kind: 'video', inspected: true, sha256: '4'.repeat(64), bytes: 10_000_000, durationSeconds: 30, providerReference: 'https://cdn888.example.com/v30.mp4' });
  store.set('vid15', { id: 'vid15', kind: 'video', inspected: true, sha256: '5'.repeat(64), bytes: 5_000_000, durationSeconds: 15, providerReference: 'https://cdn888.example.com/v15.mp4' });
  store.set('vid16', { id: 'vid16', kind: 'video', inspected: true, sha256: '6'.repeat(64), bytes: 5_000_000, durationSeconds: 16, providerReference: 'https://cdn888.example.com/v16.mp4' });
  store.set('vidShort', { id: 'vidShort', kind: 'video', inspected: true, sha256: '7'.repeat(64), bytes: 100_000, durationSeconds: 1.5, providerReference: 'https://cdn888.example.com/v1.mp4' });
  store.set('vid46', { id: 'vid46', kind: 'video', inspected: true, sha256: '8'.repeat(64), bytes: 10_000_000, durationSeconds: 46, providerReference: 'https://cdn888.example.com/v46.mp4' });
  store.set('aud30', { id: 'aud30', kind: 'audio', inspected: true, mime: 'audio/wav', sha256: '9'.repeat(64), bytes: 2_000_000, durationSeconds: 30, providerReference: 'https://cdn888.example.com/a30.wav' });
  store.set('aud15', { id: 'aud15', kind: 'audio', inspected: true, mime: 'audio/mp4', sha256: 'a'.repeat(64), bytes: 1_000_000, durationSeconds: 15, providerReference: 'https://cdn888.example.com/a15.m4a' });
  store.set('aud16', { id: 'aud16', kind: 'audio', inspected: true, mime: 'audio/mpeg', sha256: 'b'.repeat(64), bytes: 1_000_000, durationSeconds: 16, providerReference: 'https://cdn888.example.com/a16.mp3' });
  store.set('audShort', { id: 'audShort', kind: 'audio', inspected: true, mime: 'audio/mpeg', sha256: 'c'.repeat(64), bytes: 50_000, durationSeconds: 1.5, providerReference: 'https://cdn888.example.com/a1.mp3' });
  const resolve = (id) => store.get(id);
  const baseReq = (assets, duration = 5) => ({ model: HAPPYWAN_888API_ID, mode: 'reference', prompt: 'Tes batas lampiran HappyWan.', ratio: '3:4', resolution: '720p', duration, assets });

  // 50 images OK; 51 images rejected
  const p50 = compileVideo(baseReq(Array.from({ length: 50 }, (_, i) => ({ assetId: `img${i + 1}`, role: 'reference_image' }))), resolve, { forDispatch: true });
  assert.equal(p50.payload.images.length, 50);
  assert.throws(() => compileVideo(baseReq(Array.from({ length: 51 }, (_, i) => ({ assetId: `img${i + 1}`, role: 'reference_image' }))), resolve), { code: 'REF_LIMIT' });

  // 10 videos (40s total) OK; 11 videos rejected
  assert.equal(compileVideo(baseReq(Array.from({ length: 10 }, (_, i) => ({ assetId: `vid${i + 1}`, role: 'reference_video' }))), resolve, { forDispatch: true }).payload.videos.length, 10);
  assert.throws(() => compileVideo(baseReq(Array.from({ length: 11 }, (_, i) => ({ assetId: `vid${i + 1}`, role: 'reference_video' }))), resolve), { code: 'REF_LIMIT' });

  // 10 audios (40s total) OK; 11 audios rejected
  assert.equal(compileVideo(baseReq(Array.from({ length: 10 }, (_, i) => ({ assetId: `aud${i + 1}`, role: 'reference_audio' }))), resolve, { forDispatch: true }).payload.audios.length, 10);
  assert.throws(() => compileVideo(baseReq(Array.from({ length: 11 }, (_, i) => ({ assetId: `aud${i + 1}`, role: 'reference_audio' }))), resolve), { code: 'REF_LIMIT' });

  // Separate 45s totals: 30s+15s video AND 30s+15s audio simultaneously in one request -> OK!
  const combo = compileVideo(baseReq([
    { assetId: 'vid30', role: 'reference_video' },
    { assetId: 'vid15', role: 'reference_video' },
    { assetId: 'aud30', role: 'reference_audio' },
    { assetId: 'aud15', role: 'reference_audio' },
  ], 5), resolve, { forDispatch: true });
  assert.deepEqual(combo.payload.videos, ['https://cdn888.example.com/v30.mp4', 'https://cdn888.example.com/v15.mp4']);
  assert.deepEqual(combo.payload.audios, ['https://cdn888.example.com/a30.wav', 'https://cdn888.example.com/a15.m4a']);

  // Video total 46s > 45s rejected; Audio total 46s > 45s rejected
  assert.throws(() => compileVideo(baseReq([{ assetId: 'vid30', role: 'reference_video' }, { assetId: 'vid16', role: 'reference_video' }]), resolve), { code: 'STUDIO_VIDEO_TOTAL_DURATION' });
  assert.throws(() => compileVideo(baseReq([{ assetId: 'aud30', role: 'reference_audio' }, { assetId: 'aud16', role: 'reference_audio' }]), resolve), { code: 'STUDIO_AUDIO_TOTAL_DURATION' });

  // Clip < 2s or > 45s rejected
  assert.throws(() => compileVideo(baseReq([{ assetId: 'vidShort', role: 'reference_video' }]), resolve), { code: 'VIDEO_REF_CLIP_DURATION_OUT_OF_RANGE' });
  assert.throws(() => compileVideo(baseReq([{ assetId: 'vid46', role: 'reference_video' }]), resolve), { code: 'VIDEO_REF_CLIP_DURATION_OUT_OF_RANGE' });
  assert.throws(() => compileVideo(baseReq([{ assetId: 'audShort', role: 'reference_audio' }]), resolve), { code: 'AUDIO_REF_CLIP_DURATION_OUT_OF_RANGE' });
});

test('888API HappyWan-720p prompt boundary: 15.000 chars intact (with reference tags) accepted, 15.001 rejected clearly without truncation/resend, other models untouched', async (t) => {
  const store = new Map([
    ['i1', { id: 'i1', kind: 'image', sha256: '1'.repeat(64), bytes: 100_000, providerReference: 'https://cdn888.example.com/char.png' }],
    ['v1', { id: 'v1', kind: 'video', inspected: true, sha256: '2'.repeat(64), bytes: 1_000_000, durationSeconds: 10, providerReference: 'https://cdn888.example.com/motion.mp4' }],
    ['a1', { id: 'a1', kind: 'audio', inspected: true, mime: 'audio/mpeg', sha256: '3'.repeat(64), bytes: 200_000, durationSeconds: 10, providerReference: 'https://cdn888.example.com/voice.mp3' }],
  ]);
  const resolve = (id) => store.get(id);
  const tagPrefix = 'Adegan utama @image1 bergerak mengikuti @video1 dengan irama @audio1. ';
  const pad15000 = 'a'.repeat(15000 - [...tagPrefix].length);
  const prompt15000 = tagPrefix + pad15000;
  const prompt15001 = prompt15000 + 'x';
  assert.equal([...prompt15000].length, 15000);
  assert.equal([...prompt15001].length, 15001);

  const refs = [
    { assetId: 'i1', role: 'reference_image' },
    { assetId: 'v1', role: 'reference_video' },
    { assetId: 'a1', role: 'reference_audio' },
  ];

  // Backend compileVideo: 15.000 intact (including @image1/@video1/@audio1) -> accepted with zero truncation
  const plan15000 = compileVideo({
    model: HAPPYWAN_888API_ID,
    mode: 'reference',
    prompt: prompt15000,
    ratio: '9:16',
    resolution: '720p',
    duration: 5,
    assets: refs,
  }, resolve, { forDispatch: true });
  assert.equal([...plan15000.payload.prompt].length, 15000);
  assert.equal(plan15000.payload.prompt, prompt15000, 'Prompt 15.000 karakter + tag referensi harus utuh tanpa dipotong');
  assert.deepEqual(plan15000.payload.images, ['https://cdn888.example.com/char.png']);
  assert.deepEqual(plan15000.payload.videos, ['https://cdn888.example.com/motion.mp4']);
  assert.deepEqual(plan15000.payload.audios, ['https://cdn888.example.com/voice.mp3']);

  // Dispatch mock check: POST /v1/videos receives exact 15.000 chars intact in 1 request
  let sentBody = null, postCalls = 0;
  const adapter = channelAdapter('888api', 'mock-888-prompt-key', async (url, opts) => {
    postCalls++;
    assert.equal(url, 'https://888api.xin/v1/videos');
    sentBody = JSON.parse(opts.body);
    return Response.json({ id: 'task_hw_15000_ok', status: 'queued' });
  });
  await adapter.submit(plan15000);
  assert.equal(postCalls, 1);
  assert.equal(sentBody.prompt, prompt15000);
  assert.equal([...sentBody.prompt].length, 15000);

  // Backend compileVideo: 15.001 -> rejected clearly with INVALID_PROMPT (no truncation, no dispatch)
  assert.throws(
    () => compileVideo({
      model: HAPPYWAN_888API_ID,
      mode: 'reference',
      prompt: prompt15001,
      ratio: '9:16',
      resolution: '720p',
      duration: 5,
      assets: refs,
    }, resolve, { forDispatch: true }),
    (e) => e.code === 'INVALID_PROMPT' && e.status === 422,
  );
  assert.equal(postCalls, 1, '15.001 tidak boleh memicu POST atau ulang otomatis');

  // Other models remain untouched: Seedance S still 8.000 verified; Route 3 still 20.000
  assert.throws(
    () => compileVideo({ model: MODEL_S, mode: 'text_to_video', prompt: 's'.repeat(8001), ratio: '9:16', resolution: '720p', duration: 5, assets: [] }, resolve),
    { code: 'INVALID_PROMPT' },
  );
  const r3Ok = compileVideo({ model: MODEL_R3, mode: 'text_to_video', prompt: 'r'.repeat(15001), ratio: '9:16', resolution: '720p', duration: 5, assets: [] }, resolve);
  assert.equal([...r3Ok.payload.prompt].length, 15001);

  // UI updatePromptCount check: 15.000 valid + local target label; 15.001 rejected clearly without truncating textarea value
  const appSrc = await readFile(new URL('../app.js', import.meta.url), 'utf8');
  const start = appSrc.indexOf('function updatePromptCount(');
  let depth = 0, end = appSrc.indexOf('{', start);
  for (; end < appSrc.length; end++) {
    if (appSrc[end] === '{') depth++;
    else if (appSrc[end] === '}') { depth--; if (depth === 0) break; }
  }
  const fnSrc = appSrc.slice(start, end + 1);
  let customValidity = '', liveButtonCalls = 0;
  const promptEl = {
    value: prompt15000,
    maxLength: -1,
    dataset: { promptMax: '15000', promptLimitVerified: 'false', promptModelLabel: 'HappyWan-720p' },
    setCustomValidity(msg) { customValidity = msg; },
  };
  const countEl = { textContent: '' };
  const ctx = vm.createContext({
    $: (id) => (id === 'sd-prompt' ? promptEl : countEl),
    sdApplyLiveButton: () => { liveButtonCalls++; },
  });
  vm.runInContext(fnSrc, ctx);

  ctx.updatePromptCount('sd-prompt');
  assert.equal(customValidity, '');
  assert.match(countEl.textContent, /15\.000 \/ 15\.000 karakter/);
  assert.match(countEl.textContent, /batas Studio/);
  assert.equal(promptEl.value, prompt15000, 'UI tidak boleh memotong prompt');

  promptEl.value = prompt15001;
  ctx.updatePromptCount('sd-prompt');
  assert.match(countEl.textContent, /15\.001 \/ 15\.000 karakter/);
  assert.match(countEl.textContent, /melebihi batas/);
  assert.match(customValidity, /15\.000 karakter.*15\.001.*tidak dipotong otomatis/);
  assert.equal(promptEl.value, prompt15001, 'UI tidak boleh memotong prompt 15.001 secara otomatis');
  assert.ok(liveButtonCalls >= 2);
});

test('888API seedance2.5-720p-jm (Seedance 720p JM): E2E POST /v1/videos -> GET /v1/videos/{id} -> GET /v1/videos/{id}/content -> 1 Asset & 1 debit (¥0,33/s, 15.000 chars intact, fail-closed if key lacks model)', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ds-888-jm-e2e-'));
  const mp4_5s = await tinyMp4(root, 5);
  const SECRET_888 = 'mock-888-jm-secret-001';
  let capturedPayload = null;
  let postCalls = 0;
  let keyHasJm = true;

  const mockFetch = async (url, opts = {}) => {
    const u = new URL(url);
    if (u.origin === 'https://888api.xin' && u.pathname === '/v1/models') {
      return Response.json({
        data: keyHasJm
          ? [{ id: HAPPYWAN_888API_ID }, { id: SEEDANCE_JM_888API_ID }]
          : [{ id: HAPPYWAN_888API_ID }],
      });
    }
    if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos' && opts.method === 'POST') {
      postCalls++;
      capturedPayload = JSON.parse(opts.body);
      return Response.json({ id: 'task_jm_e2e_001', object: 'video', status: 'queued' });
    }
    if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos/task_jm_e2e_001' && opts.method === 'GET') {
      return Response.json({ id: 'task_jm_e2e_001', status: 'completed', progress: 100 });
    }
    if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos/task_jm_e2e_001/content' && opts.method === 'GET') {
      assert.equal(opts.headers?.authorization, 'Bearer ' + SECRET_888);
      return new Response(mp4_5s, { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': String(mp4_5s.length) } });
    }
    throw new Error('UNEXPECTED_JM_REQUEST ' + opts.method + ' ' + url);
  };

  const port = 51700 + Math.floor(Math.random() * 400);
  const app = createLocalConsole({
    port,
    internalTeam: true,
    managedVideo: true,
    videoEnabled: true,
    videoCapabilityVerified: true,
    readOnlyEnabled: true,
    staging888Paid: true,
    publicOrigin: 'https://studio-mock.example.com',
    referenceMediaOrigin: 'https://media-mock.example.com',
    adminToken: 'admin-jm-e2e-token-12345678',
    vaultKey: randomBytes(32).toString('base64'),
    vaultFile: join(root, 'vault.enc'),
    channelMediaHosts: { '888api': ['888api.xin', 'cdn888.example.com'] },
    keyTestFetchImpl: mockFetch,
    channelFetch: mockFetch,
    videoFetchImpl: mockFetch,
  });
  await app.listen();
  t.after(async () => {
    await new Promise((r) => app.server.close(r));
    await app.videoEngine.close();
    await rm(root, { recursive: true, force: true });
  });

  const base = `http://127.0.0.1:${port}`;
  const admin = makeClient(base);
  assert.equal((await admin.login('admin-jm-e2e-token-12345678')).status, 200);

  const k888 = await admin.call('/api/key-pools', 'POST', { group: 'video', provider: '888api', label: '888 JM', secret: SECRET_888 });
  assert.equal(k888.status, 201);
  const tested = await admin.call('/api/key-pools/test', 'POST', { keyId: k888.data.key.id });
  assert.equal(tested.status, 200);
  assert.deepEqual(tested.data.matchingVideoModels.sort(), [HAPPYWAN_888API_ID, SEEDANCE_JM_888API_ID].sort());

  const beforeAllocation=(await admin.call('/api/video/status')).data;
  assert.equal(beforeAllocation.pricingStatusByModel[SEEDANCE_JM_888API_ID],'waiting');
  assert.ok(!beforeAllocation.availableModels.includes(SEEDANCE_JM_888API_ID));
  // Allocate Rp 50.000 ONLY on 888API (Hubmodel stays Rp 0)
  assert.equal((await admin.call('/api/team-budget/allocate', 'POST', { provider: '888api', amountIdr: 50000, reason: 'Alokasi tes Seedance 720p JM' })).status, 200);

  assert.equal((await admin.call('/api/health')).data.paidCallsEnabled,true);
  const liveStatus=(await admin.call('/api/video/status')).data;
  assert.equal(liveStatus.serialVideoSubmit,true);
  assert.deepEqual(liveStatus.availableModels.sort(),[SEEDANCE_JM_888API_ID].sort());
  assert.equal(liveStatus.paidBlockReasonByProvider.hubmodel,'HUBMODEL_WALLET_UNVERIFIED');
  assert.equal(liveStatus.pricingStatusByModel[SEEDANCE_JM_888API_ID],'ready');
  const hubTry=await admin.call('/api/video/preview','POST',{model:'seedance2.5-S（全参考）',prompt:'Not authorized by staging 888API'});
  assert.equal(hubTry.status,409);
  assert.equal(postCalls,0);
  // Upload & bind a 5s reference video (public HTTPS URL)
  const loginRes = await fetch(base + '/api/login', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ token: 'admin-jm-e2e-token-12345678' }) });
  const cookie = loginRes.headers.get('set-cookie').split(';')[0];
  const { csrf } = await loginRes.json();
  const up = await fetch(base + '/api/seedance/assets', {
    method: 'POST',
    headers: { origin: base, cookie, 'x-dramasaku-csrf': csrf, 'content-type': 'application/octet-stream', 'x-asset-name': 'jm-ref.mp4' },
    body: mp4_5s,
  });
  assert.equal(up.status, 201);
  const vidId = (await up.json()).asset.id;
  assert.equal((await admin.call(`/api/seedance/assets/${vidId}/inspect`, 'POST', {})).status, 200);
  assert.equal((await admin.call(`/api/seedance/assets/${vidId}/reference`, 'POST', { reference: 'https://cdn888.example.com/jm-ref.mp4' })).status, 200);

  // Build exact 15.000-char prompt including @video1 tag -> intact, zero truncation
  const tagPrefix = 'Ikuti gerakan kamera @video1 dalam rasio sinematik 21:9. ';
  const prompt15000 = tagPrefix + 'j'.repeat(15000 - [...tagPrefix].length);
  assert.equal([...prompt15000].length, 15000);

  // 30s billed at ¥0.33/s -> ¥9.90 = Rp27.146
  const input = {
    model: SEEDANCE_JM_888API_ID,
    mode: 'reference',
    prompt: prompt15000,
    ratio: '21:9',
    resolution: '720p',
    duration: 30,
    assets: [{ assetId: vidId, role: 'reference_video' }],
  };
  const prev = await admin.call('/api/video/preview', 'POST', input);
  assert.equal(prev.status, 200, JSON.stringify(prev.data));
  assert.equal(prev.data.provider, '888api');
  assert.equal(prev.data.estimateCny, '9.90');
  assert.equal(prev.data.estimate, 27146);

  // Submit -> pump -> check (no URL -> GET /v1/videos/task_jm_e2e_001/content) -> ready
  const sub = await admin.call('/api/video/submit', 'POST', {
    input,
    consent: 'I_ACCEPT_PROVIDER_CHARGES',
    actionId: 'act-jm-30s-e2e-0001',
    expectedQuote: prev.data.estimate,
    expectedRequestHash: prev.data.requestHash,
  });
  assert.equal(sub.status, 201, JSON.stringify(sub.data));
  assert.deepEqual(sub.data.job.inputSummary,{promptChars:15000,referenceCounts:{image:0,video:1,audio:0}});
  const jobJson=JSON.stringify(sub.data.job);
  assert.doesNotMatch(jobJson,/Ikuti gerakan kamera|cdn888\.example\.com|jm-ref\.mp4/);
  const secondInput={...input,prompt:prompt15000.slice(0,-1)+'k'};
  const secondPreview=await admin.call('/api/video/preview','POST',secondInput);
  assert.equal(secondPreview.status,200);
  assert.equal(secondPreview.data.budgetSufficient,false,'the first 30s job reserves its cost before download');
  const second=await admin.call('/api/video/submit','POST',{
    input:secondInput,consent:'I_ACCEPT_PROVIDER_CHARGES',actionId:'act-jm-30s-e2e-0002',
    expectedQuote:secondPreview.data.estimate,expectedRequestHash:secondPreview.data.requestHash,
  });
  assert.equal(second.status,409);
  assert.equal(second.data.error,'PILOT_BUDGET_REQUIRED');
  await app.videoEngine.pump();
  const ready = await app.videoEngine.check(sub.data.job.id);
  assert.equal(ready.status, 'ready');
  assert.equal(ready.providerTaskId, 'task_jm_e2e_001');
  assert.ok(ready.assetId);
  assert.equal(postCalls, 1);
  assert.deepEqual(capturedPayload, {
    model: SEEDANCE_JM_888API_ID,
    prompt: prompt15000,
    seconds: 30,
    resolution: '720p',
    ratio: '21:9',
    videos: ['https://cdn888.example.com/jm-ref.mp4'],
  });

  // Verify 1 Asset saved and 1 debit (¥9.90 = Rp27.146, billed by submitted duration 30s); Hubmodel untouched
  const assets = (await admin.call('/api/seedance/assets')).data.assets;
  assert.equal(assets.filter((a) => a.generatedJobId === sub.data.job.id).length, 1);
  const b1 = (await admin.call('/api/team-budget')).data;
  assert.equal(b1.providers['888api'].spentCny, '9.90');
  assert.equal(b1.providers['888api'].remainingIdr, 50000 - 27146);
  assert.equal(b1.providers.hubmodel.spentCny, '0.00');
  // Re-check fails & never double-debits
  await assert.rejects(() => app.videoEngine.check(sub.data.job.id), { code: 'VIDEO_JOB_NOT_POLLABLE' });
  assert.equal((await admin.call('/api/team-budget')).data.providers['888api'].spentCny, '9.90');

  // Fail-closed when active 888API key does NOT list seedance2.5-720p-jm
  keyHasJm = false;
  assert.equal((await admin.call('/api/key-pools/update', 'POST', { id: k888.data.key.id, enabled: false })).status, 200);
  const k888NoJm = await admin.call('/api/key-pools', 'POST', { group: 'video', provider: '888api', label: '888 Tanpa JM', secret: 'mock-888-no-jm-secret-002' });
  assert.equal(k888NoJm.status, 201);
  const retest = await admin.call('/api/key-pools/test', 'POST', { keyId: k888NoJm.data.key.id });
  assert.equal(retest.status, 200);
  assert.deepEqual(retest.data.matchingVideoModels, [HAPPYWAN_888API_ID]);
  const failClosedPreview = await admin.call('/api/video/preview', 'POST', {
    model: SEEDANCE_JM_888API_ID,
    mode: 'text_to_video',
    prompt: 'Key tanpa JM harus fail-closed',
    ratio: '16:9',
    resolution: '720p',
    duration: 4,
    assets: [],
  });
  assert.equal(failClosedPreview.status, 409);
  assert.equal(failClosedPreview.data.error, 'VIDEO_MODEL_NOT_AVAILABLE');
  const failClosedSubmit = await admin.call('/api/video/submit', 'POST', {
    actionId: 'req-jm-failclosed-001',
    expectedQuote: 132,
    expectedRequestHash: 'stale-hash',
    input: {
      model: SEEDANCE_JM_888API_ID,
      mode: 'text_to_video',
      prompt: 'Key tanpa JM tidak boleh terkirim',
      ratio: '16:9',
      resolution: '720p',
      duration: 4,
      assets: [],
    },
  });
  assert.equal(failClosedSubmit.status, 409);
  assert.equal(failClosedSubmit.data.error, 'VIDEO_MODEL_NOT_AVAILABLE');
  assert.equal(postCalls, 1, 'Fail-closed tidak boleh mengirim POST atau fallback');
});

test('888API seedance2.5-720p-jm limits: 6 ratios, 4–30s, 30/10/10 & max 30 total items, clip min 2s, 30s per category, byte caps, 15.000/15.001 prompt', () => {
  const store = new Map();
  for (let i = 1; i <= 31; i++) store.set(`img${i}`, { id: `img${i}`, kind: 'image', sha256: '1'.repeat(64), bytes: 100_000, providerReference: `https://cdn888.example.com/ji${i}.png` });
  for (let i = 1; i <= 11; i++) store.set(`vid${i}`, { id: `vid${i}`, kind: 'video', inspected: true, sha256: '2'.repeat(64), bytes: 500_000, durationSeconds: 2.5, providerReference: `https://cdn888.example.com/jv${i}.mp4` });
  for (let i = 1; i <= 11; i++) store.set(`aud${i}`, { id: `aud${i}`, kind: 'audio', inspected: true, mime: 'audio/mpeg', sha256: '3'.repeat(64), bytes: 200_000, durationSeconds: 2.5, providerReference: `https://cdn888.example.com/ja${i}.mp3` });
  store.set('vidDur20', { id: 'vidDur20', kind: 'video', inspected: true, sha256: '4'.repeat(64), bytes: 10_000_000, durationSeconds: 20, providerReference: 'https://cdn888.example.com/jv20.mp4' });
  store.set('vidDur10', { id: 'vidDur10', kind: 'video', inspected: true, sha256: '5'.repeat(64), bytes: 5_000_000, durationSeconds: 10, providerReference: 'https://cdn888.example.com/jv10.mp4' });
  store.set('vidDur11', { id: 'vidDur11', kind: 'video', inspected: true, sha256: '6'.repeat(64), bytes: 5_000_000, durationSeconds: 11, providerReference: 'https://cdn888.example.com/jv11.mp4' });
  store.set('vidShort', { id: 'vidShort', kind: 'video', inspected: true, sha256: '7'.repeat(64), bytes: 100_000, durationSeconds: 1.5, providerReference: 'https://cdn888.example.com/jvs.mp4' });
  store.set('audDur20', { id: 'audDur20', kind: 'audio', inspected: true, mime: 'audio/wav', sha256: '8'.repeat(64), bytes: 2_000_000, durationSeconds: 20, providerReference: 'https://cdn888.example.com/ja20.wav' });
  store.set('audDur10', { id: 'audDur10', kind: 'audio', inspected: true, mime: 'audio/mp4', sha256: '9'.repeat(64), bytes: 1_000_000, durationSeconds: 10, providerReference: 'https://cdn888.example.com/ja10.m4a' });
  store.set('audDur11', { id: 'audDur11', kind: 'audio', inspected: true, mime: 'audio/mpeg', sha256: 'a'.repeat(64), bytes: 1_000_000, durationSeconds: 11, providerReference: 'https://cdn888.example.com/ja11.mp3' });
  store.set('audShort', { id: 'audShort', kind: 'audio', inspected: true, mime: 'audio/mpeg', sha256: 'b'.repeat(64), bytes: 50_000, durationSeconds: 1.5, providerReference: 'https://cdn888.example.com/jas.mp3' });
  store.set('imgBig', { id: 'imgBig', kind: 'image', sha256: 'c'.repeat(64), bytes: 30_000_000, providerReference: 'https://cdn888.example.com/big.png' });
  store.set('vidBig', { id: 'vidBig', kind: 'video', inspected: true, sha256: 'd'.repeat(64), bytes: 200_000_001, durationSeconds: 5, providerReference: 'https://cdn888.example.com/big.mp4' });
  store.set('audBig', { id: 'audBig', kind: 'audio', inspected: true, mime: 'audio/mpeg', sha256: 'e'.repeat(64), bytes: 15_000_001, durationSeconds: 5, providerReference: 'https://cdn888.example.com/big.mp3' });

  const resolve = (id) => store.get(id);
  const req = (assets, overrides = {}) => ({
    model: SEEDANCE_JM_888API_ID,
    mode: assets.length ? 'reference' : 'text_to_video',
    prompt: 'Tes batas Seedance 720p JM.',
    ratio: '21:9',
    resolution: '720p',
    duration: 4,
    assets,
    ...overrides,
  });

  // All 6 official ratios accepted; duration 4–30s accepted, 3s/31s rejected
  for (const ratio of ['16:9', '9:16', '1:1', '21:9', '4:3', '3:4']) {
    assert.equal(compileVideo(req([], { ratio, duration: 4 }), resolve).payload.ratio, ratio);
  }
  assert.equal(compileVideo(req([], { duration: 30 }), resolve).payload.seconds, 30);
  assert.throws(() => compileVideo(req([], { duration: 3 }), resolve), { code: 'VIDEO_SETTINGS_UNSUPPORTED' });
  assert.throws(() => compileVideo(req([], { duration: 31 }), resolve), { code: 'VIDEO_SETTINGS_UNSUPPORTED' });

  // Combined 30 total items: 25 images + 5 videos = 30 OK; 25 images + 6 videos = 31 REJECTED
  const mix30 = [
    ...Array.from({ length: 25 }, (_, i) => ({ assetId: `img${i + 1}`, role: 'reference_image' })),
    ...Array.from({ length: 5 }, (_, i) => ({ assetId: `vid${i + 1}`, role: 'reference_video' })),
  ];
  assert.equal(compileVideo(req(mix30), resolve, { forDispatch: true }).attachmentCount, 30);
  const mix31 = [...mix30, { assetId: 'vid6', role: 'reference_video' }];
  assert.throws(() => compileVideo(req(mix31), resolve), { code: 'REF_LIMIT' });

  // Per-category counts: 30 img / 10 vid / 10 aud OK; +1 rejected
  assert.equal(compileVideo(req(Array.from({ length: 30 }, (_, i) => ({ assetId: `img${i + 1}`, role: 'reference_image' }))), resolve).attachmentCount, 30);
  assert.throws(() => compileVideo(req(Array.from({ length: 31 }, (_, i) => ({ assetId: `img${i + 1}`, role: 'reference_image' }))), resolve), { code: 'REF_LIMIT' });
  assert.equal(compileVideo(req(Array.from({ length: 10 }, (_, i) => ({ assetId: `vid${i + 1}`, role: 'reference_video' }))), resolve).attachmentCount, 10);
  assert.throws(() => compileVideo(req(Array.from({ length: 11 }, (_, i) => ({ assetId: `vid${i + 1}`, role: 'reference_video' }))), resolve), { code: 'REF_LIMIT' });
  assert.equal(compileVideo(req(Array.from({ length: 10 }, (_, i) => ({ assetId: `aud${i + 1}`, role: 'reference_audio' }))), resolve).attachmentCount, 10);
  assert.throws(() => compileVideo(req(Array.from({ length: 11 }, (_, i) => ({ assetId: `aud${i + 1}`, role: 'reference_audio' }))), resolve), { code: 'REF_LIMIT' });

  // Separate 30s video & 30s audio totals OK simultaneously; 31s rejected; <2s clip rejected
  const combo = compileVideo(req([
    { assetId: 'vidDur20', role: 'reference_video' },
    { assetId: 'vidDur10', role: 'reference_video' },
    { assetId: 'audDur20', role: 'reference_audio' },
    { assetId: 'audDur10', role: 'reference_audio' },
  ]), resolve, { forDispatch: true });
  assert.equal(combo.payload.videos.length, 2);
  assert.equal(combo.payload.audios.length, 2);
  assert.throws(() => compileVideo(req([{ assetId: 'vidDur20', role: 'reference_video' }, { assetId: 'vidDur11', role: 'reference_video' }]), resolve), { code: 'STUDIO_VIDEO_TOTAL_DURATION' });
  assert.throws(() => compileVideo(req([{ assetId: 'audDur20', role: 'reference_audio' }, { assetId: 'audDur11', role: 'reference_audio' }]), resolve), { code: 'STUDIO_AUDIO_TOTAL_DURATION' });
  assert.throws(() => compileVideo(req([{ assetId: 'vidShort', role: 'reference_video' }]), resolve), { code: 'VIDEO_REF_CLIP_DURATION_OUT_OF_RANGE' });
  assert.throws(() => compileVideo(req([{ assetId: 'audShort', role: 'reference_audio' }]), resolve), { code: 'AUDIO_REF_CLIP_DURATION_OUT_OF_RANGE' });

  // Byte limits (29,999,999 / 200,000,000 / 15,000,000)
  assert.throws(() => compileVideo(req([{ assetId: 'imgBig', role: 'reference_image' }]), resolve), { code: 'HAPPYWAN_IMAGE_TOO_LARGE' });
  assert.throws(() => compileVideo(req([{ assetId: 'vidBig', role: 'reference_video' }]), resolve), { code: 'STUDIO_VIDEO_TOTAL_BYTES' });
  assert.throws(() => compileVideo(req([{ assetId: 'audBig', role: 'reference_audio' }]), resolve), { code: 'STUDIO_AUDIO_TOO_LARGE' });

  // Prompt boundary: 15.000 intact OK; 15.001 rejected
  const p15000 = 'Referensi @image1 ' + 'm'.repeat(15000 - 'Referensi @image1 '.length);
  assert.equal(compileVideo(req([{ assetId: 'img1', role: 'reference_image' }], { prompt: p15000 }), resolve).payload.prompt, p15000);
  assert.throws(() => compileVideo(req([{ assetId: 'img1', role: 'reference_image' }], { prompt: p15000 + 'x' }), resolve), { code: 'INVALID_PROMPT' });
});


test('team staging recovery is admin-only, needs provider evidence, and never submits or debits', async t=>{
 const root=await mkdtemp(join(tmpdir(),'ds-jm-recovery-'));
 const video=join(root,'video');
 const vaultFile=join(root,'vault.enc');
 const vaultKey=randomBytes(32).toString('base64');
 const keyPool=createEncryptedKeyPools({file:join(root,'key-pools.enc.json'),key:vaultKey});
 const key=await keyPool.add({provider:'888api',group:'video',label:'test',secret:'mock-recovery-secret'});
 const id='abba00000000000000000001', id2='abba00000000000000000002', other='abba00000000000000000003';
 const job={provider:'888api',keyId:key.id,model:SEEDANCE_JM_888API_ID,teamBudgetMode:true,status:'submission_unknown',stagingReservedCents:330,createdAt:new Date().toISOString()};
 await mkdir(video);
 await writeFile(join(video,'video-jobs.json'),JSON.stringify({version:1,jobs:[{...job,id},{...job,id:id2},{...job,id:other,provider:'hubmodel',teamBudgetMode:false}]}));
 let posts=0;
 const provider=async(url,opts)=>{
  if(opts?.method==='POST'){posts++;throw Error('unexpected paid POST');}
  if(String(url).endsWith('/task_recovery_jm_mock_01'))return Response.json({status:'queued'});
  return Response.json({}, {status:404});
 };
 const adminToken='admin-recovery-sandbox-788999', memberToken='member-recovery-sandbox-788999';
 const port=53791;
 const app=createLocalConsole({port,internalTeam:true,staging888Paid:true,managedVideo:true,videoEnabled:true,videoCapabilityVerified:true,
  referenceMediaOrigin:'https://media.example.test',publicOrigin:'https://studio.example.test',channelMediaHosts:{'888api':['888api.xin']},
  channelFetch:provider,videoFetchImpl:provider,keyTestFetchImpl:provider,adminToken,teamMemberToken:memberToken,vaultFile,vaultKey});
 await app.listen();
 t.after(async()=>{await new Promise(r=>app.server.close(r));await app.videoEngine.close();await rm(root,{recursive:true,force:true});});
 const admin=makeClient('http://127.0.0.1:'+port), member=makeClient('http://127.0.0.1:'+port);
 const path='/api/admin/video-recovery';
 assert.equal((await member.call(path)).status,401);
 assert.equal((await admin.login(adminToken)).status,200);
 assert.equal((await member.login(memberToken)).status,200);
 assert.equal((await member.call(path)).status,403);
 assert.equal((await member.call(path,'POST',{id,evidenceRef:'ticket-888-01'})).status,403);
 assert.deepEqual((await admin.call(path)).data.jobs.map(j=>j.id).sort(),[id,id2].sort());
 assert.equal((await admin.call(path,'POST',{id})).status,422);
 assert.equal((await admin.call(path,'POST',{id:other,evidenceRef:'ticket-888-01'})).status,409);
 const before=(await admin.call('/api/team-budget')).data;
 const attached=await admin.call(path,'POST',{id:id2,providerTaskId:'task_recovery_jm_mock_01'});
 assert.equal(attached.status,200);
 assert.equal(attached.data.status,'submitted');
 assert.equal((await admin.call(path,'POST',{id,providerTaskId:'task_recovery_jm_mock_01'})).status,409);
 const closed=await admin.call(path,'POST',{id,evidenceRef:'ticket-888-01'});
 assert.equal(closed.status,200);
 assert.equal(closed.data.status,'failed');
 assert.equal((await admin.call(path,'POST',{id,evidenceRef:'ticket-888-01'})).status,409);
 assert.equal((await admin.call(path)).data.jobs.length,0);
 assert.deepEqual((await admin.call('/api/team-budget')).data,before);
 assert.equal(posts,0);
});

test('888API staging serializes create ACKs, not renders; reserves timeout, respects corrected funds and 429',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ds-jm-concurrent-'));
 const keyPool=createEncryptedKeyPools({file:join(root,'keys.enc'),key:randomBytes(32).toString('base64')});
 await keyPool.add({provider:'888api',group:'video',label:'JM',secret:'mock-jm-parallel-key'});
 let budget=1500,gateAck,active=0,peak=0;
 const seen=[];
 const firstAck=new Promise(r=>gateAck=r);
 const catalog=async()=>Response.json({data:[{id:SEEDANCE_JM_888API_ID}]});
 const e=createVideoEngine({root:join(root,'video'),keyPool,managed:true,enabled:true,capabilityVerified:true,teamPilot:{},
  staging888Models:[SEEDANCE_JM_888API_ID],staging888Budget:()=>budget,catalogFetch:catalog,
  priceVideo:()=>({unitPrice:'0.33',blockSize:1,basis:'per-second'}),
  channelFetch:async(url,opts)=>{
   if(opts.method!=='POST')return catalog();
   const prompt=JSON.parse(opts.body).prompt;
   seen.push(prompt);peak=Math.max(peak,++active);
   try{
    if(prompt==='shot-A'){await firstAck;throw Object.assign(new Error('timeout'),{name:'TimeoutError'});}
    if(prompt==='shot-C')return Response.json({error:{code:'busy'}},{status:429,headers:{'Retry-After':'120'}});
    return Response.json({id:'task_mock_'+prompt});
   }finally{active--;}
  }});
 await e.init();
 t.after(async()=>{gateAck();await e.close();await rm(root,{recursive:true,force:true});});
 const req=(prompt,n)=>({input:{model:SEEDANCE_JM_888API_ID,mode:'text_to_video',prompt,duration:5,ratio:'9:16',resolution:'720p',assets:[]},consent:'I_ACCEPT_PROVIDER_CHARGES',actionId:'test-stg-parallel-'+n});
 const a=await e.submit(req('shot-A',1));
 const b=await e.submit(req('shot-B',2));
 assert.equal((await e.submit(req('shot-A',7))).id,a.id);
 assert.equal(e.staging888AvailableCents(),1170);
 const run=e.pump();
 for(let i=0;i<100&&!seen.length;i++)await new Promise(r=>setTimeout(r,5));
 assert.deepEqual(seen,['shot-A']);
 await e.pump();
 assert.deepEqual(seen,['shot-A']);
 gateAck();await run;
 assert.equal(peak,1);
 assert.deepEqual(seen,['shot-A','shot-B']);
 assert.equal(e.job(a.id).status,'submission_unknown');
 assert.equal(e.job(b.id).status,'submitted');
 assert.equal(e.staging888AvailableCents(),1170);
 const c=await e.submit(req('shot-C',3));
 const d=await e.submit(req('shot-D',4));
 budget=400;await e.pump();
 assert.equal(e.job(c.id).dispatchBlock,'budget');
 assert.deepEqual(seen,['shot-A','shot-B']);
 budget=1500;await e.pump();
 assert.deepEqual(seen,['shot-A','shot-B','shot-C']);
 assert.equal(e.job(c.id).status,'submission_unknown');
 assert.equal(e.job(d.id).dispatchBlock,'provider_busy');
 await e.pump();assert.deepEqual(seen,['shot-A','shot-B','shot-C']);
 const due=Date.now()+6*60*60*1000;
 assert.deepEqual(await e.closeStaleStagingJobs({now:due}),{unsent:1,unverified:2});
 assert.equal(e.job(d.id).status,'cancelled');
 assert.equal(e.job(d.id).errorCode,'VIDEO_QUEUE_TIMEOUT_NOT_SENT');
 assert.equal(e.job(a.id).status,'submission_unknown');
 assert.ok(e.job(a.id).autoClosedAt);
 assert.equal(e.job(b.id).status,'submitted');
 assert.equal(e.staging888ReservedCents(),495);
 assert.deepEqual(await e.closeStaleStagingJobs({now:due}),{unsent:0,unverified:0});
 await e.recoverTeam888({id:a.id,evidenceRef:'fixture-confirmed-absent'});
 assert.equal(e.job(a.id).status,'failed');
 assert.equal(e.staging888ReservedCents(),330);
 assert.deepEqual(seen,['shot-A','shot-B','shot-C']);
});

test('888API C3-seedance25-720-full entitlement & flat-rate E2E: key catalog match, Rp14.533/¥5.30 flat for 5s & 30s, single debit ¥5.30, Admin toggle, and fail-closed when key lacks entitlement', async (t) => {
 const root = await mkdtemp(join(tmpdir(), 'ds-888-c3-e2e-'));
 const mp4_5s = await tinyMp4(root, 5);
 const SECRET_888 = 'mock-888-c3-secret-001';
 let keyHasC3 = true;
 let postCalls = 0;
 let capturedPayload = null;

 const mockFetch = async (url, opts = {}) => {
  const u = new URL(url);
  if (u.origin === 'https://888api.xin' && u.pathname === '/v1/models') {
   return Response.json({
    data: keyHasC3
     ? [{ id: HAPPYWAN_888API_ID }, { id: SEEDANCE_JM_888API_ID }, { id: C3_SEEDANCE_FULL_888API_ID }]
     : [{ id: HAPPYWAN_888API_ID }, { id: SEEDANCE_JM_888API_ID }],
   });
  }
  if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos' && opts.method === 'POST') {
   postCalls++;
   capturedPayload = JSON.parse(opts.body);
   return Response.json({ id: 'task_c3_e2e_001', object: 'video', status: 'queued' });
  }
  if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos/task_c3_e2e_001' && opts.method === 'GET') {
   return Response.json({ id: 'task_c3_e2e_001', status: 'completed', progress: 100 });
  }
  if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos/task_c3_e2e_001/content' && opts.method === 'GET') {
   assert.equal(opts.headers?.authorization, 'Bearer ' + SECRET_888);
   return new Response(mp4_5s, { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': String(mp4_5s.length) } });
  }
  throw new Error('UNEXPECTED_C3_REQUEST ' + opts.method + ' ' + url);
 };

 const port = 52100 + Math.floor(Math.random() * 400);
 const app = createLocalConsole({
  port,
  internalTeam: true,
  managedVideo: true,
  videoEnabled: true,
  videoCapabilityVerified: true,
  readOnlyEnabled: true,
  staging888Paid: true,
  publicOrigin: 'https://studio-mock.example.com',
  referenceMediaOrigin: 'https://media-mock.example.com',
  adminToken: 'admin-c3-e2e-token-12345678',
  vaultKey: randomBytes(32).toString('base64'),
  vaultFile: join(root, 'vault.enc'),
  channelMediaHosts: { '888api': ['888api.xin'] },
  keyTestFetchImpl: mockFetch,
  channelFetch: mockFetch,
  videoFetchImpl: mockFetch,
 });
 await app.listen();
 t.after(async () => {
  await new Promise((r) => app.server.close(r));
  await app.videoEngine.close();
  await rm(root, { recursive: true, force: true });
 });

 const base = `http://127.0.0.1:${port}`;
 const admin = makeClient(base);
 assert.equal((await admin.login('admin-c3-e2e-token-12345678')).status, 200);

 // 1. Add 888API key & verify catalog entitlement matches exact 3 models
 const k888 = await admin.call('/api/key-pools', 'POST', { group: 'video', provider: '888api', label: '888 C3', secret: SECRET_888 });
 assert.equal(k888.status, 201);
 const tested = await admin.call('/api/key-pools/test', 'POST', { keyId: k888.data.key.id });
 assert.equal(tested.status, 200);
 assert.deepEqual(tested.data.matchingVideoModels.sort(), [C3_SEEDANCE_FULL_888API_ID, HAPPYWAN_888API_ID, SEEDANCE_JM_888API_ID].sort());

 // 2. Budget entitlement gate: Rp 10.000 (< ¥5.30 = Rp14.533) keeps C3 waiting; Rp 30.000 makes C3 ready
 assert.equal((await admin.call('/api/team-budget/allocate', 'POST', { provider: '888api', amountIdr: 10000, reason: 'Below C3 flat rate' })).status, 200);
 const lowStatus = (await admin.call('/api/video/status')).data;
 assert.equal(lowStatus.pricingStatusByModel[C3_SEEDANCE_FULL_888API_ID], 'waiting');
 assert.ok(!lowStatus.availableModels.includes(C3_SEEDANCE_FULL_888API_ID));

 assert.equal((await admin.call('/api/team-budget/allocate', 'POST', { provider: '888api', amountIdr: 20000, reason: 'Topup for C3 flat rate' })).status, 200);
 const readyStatus = (await admin.call('/api/video/status')).data;
 assert.equal(readyStatus.pricingStatusByModel[C3_SEEDANCE_FULL_888API_ID], 'ready');
 assert.ok(readyStatus.availableModels.includes(C3_SEEDANCE_FULL_888API_ID));

 // 3. Preview flat rate: both 5s and 30s return exact flat Rp14.533 (¥5.30)
 const prev5 = await admin.call('/api/video/preview', 'POST', {
  model: C3_SEEDANCE_FULL_888API_ID, mode: 'text_to_video', prompt: 'Uji C3 5 detik', duration: 5, ratio: 'adaptive', resolution: '720p', assets: [],
 });
 assert.equal(prev5.status, 200);
 assert.equal(prev5.data.estimate, 14533);
 assert.equal(prev5.data.estimateCny, '5.30');

 const prev30 = await admin.call('/api/video/preview', 'POST', {
  model: C3_SEEDANCE_FULL_888API_ID, mode: 'text_to_video', prompt: 'Uji C3 30 detik flat', duration: 30, ratio: 'adaptive', resolution: '720p', assets: [],
 });
 assert.equal(prev30.status, 200);
 assert.equal(prev30.data.estimate, 14533);
 assert.equal(prev30.data.estimateCny, '5.30');

 // 4. Submit 30s clip -> poll -> download -> 1 Asset & exact single flat debit ¥5.30
 const sub = await admin.call('/api/video/submit', 'POST', {
  input: prev30.data.input,
  consent: 'I_ACCEPT_PROVIDER_CHARGES',
  quoteId: prev30.data.quoteId,
  idempotencyKey: 'c3-flat-e2e-idem-0001',
  actionId: 'c3-flat-e2e-idem-0001',
  expectedQuote: prev30.data.estimate,
  expectedRequestHash: prev30.data.requestHash,
 });
 assert.equal(sub.status, 201);
 for (let i = 0; i < 60; i++) {
  await app.videoEngine.pump();
  const st = (await admin.call('/api/video/status')).data.jobs.find((j) => j.id === sub.data.job.id);
  if (st?.status === 'ready') break;
  if (st?.providerTaskId) await app.videoEngine.check(st.id).catch(() => {});
  await new Promise((r) => setTimeout(r, 20));
 }
 const finalJob = (await admin.call('/api/video/status')).data.jobs.find((j) => j.id === sub.data.job.id);
 assert.equal(finalJob.status, 'ready');
 assert.ok(finalJob.assetId);
 assert.equal(postCalls, 1);
 assert.equal(capturedPayload.model, C3_SEEDANCE_FULL_888API_ID);
 assert.equal(capturedPayload.seconds, 30);
 assert.equal(capturedPayload.ratio, 'adaptive');
 const budgetAfter = (await admin.call('/api/team-budget')).data;
 assert.equal(budgetAfter.providers['888api'].spentCny, '5.30');
 assert.equal(budgetAfter.providers['888api'].remainingIdr, 30000 - 14533);
 assert.equal(budgetAfter.providers.hubmodel.spentCny, '0.00');

 // 5. Fail-closed entitlement when active key does NOT list C3-seedance25-720-full
 keyHasC3 = false;
 assert.equal((await admin.call('/api/key-pools/update', 'POST', { id: k888.data.key.id, enabled: false })).status, 200);
 const k888NoC3 = await admin.call('/api/key-pools', 'POST', { group: 'video', provider: '888api', label: '888 Tanpa C3', secret: 'mock-888-no-c3-secret-002' });
 assert.equal(k888NoC3.status, 201);
 const retest = await admin.call('/api/key-pools/test', 'POST', { keyId: k888NoC3.data.key.id });
 assert.equal(retest.status, 200);
 assert.ok(!retest.data.matchingVideoModels.includes(C3_SEEDANCE_FULL_888API_ID));
 const deniedPrev = await admin.call('/api/video/preview', 'POST', {
  model: C3_SEEDANCE_FULL_888API_ID, mode: 'text_to_video', prompt: 'Harus ditolak tanpa entitlement', duration: 5, ratio: '16:9', resolution: '720p', assets: [],
 });
 assert.equal(deniedPrev.status, 409);
 assert.equal(deniedPrev.data.error, 'VIDEO_MODEL_NOT_AVAILABLE');
 assert.equal(postCalls, 1);
});

test('888API C3-seedance25-720-full download recovers from relative path and malformed status url without ERR_INVALID_URL or re-POST', async (t) => {
 const root = await mkdtemp(join(tmpdir(), 'ds-c3-url-recover-'));
 const mp4 = await tinyMp4(root);
 t.after(async () => { await rm(root, { recursive: true, force: true }); });

 const keyPool = createEncryptedKeyPools({ file: join(root, 'keys.enc'), key: randomBytes(32).toString('base64') });
 const added = await keyPool.add({ label: '888API C3 Download Fix', provider: '888api', group: 'video', secret: 'c3-secret-token-001' });

 const requests = [];
 let badUrlAttackerTouched = false;
 const engine = createVideoEngine({
  root: join(root, 'eng'),
  keyPool,
  readOnlyEnabled: true,
  channelMediaHosts: { '888api': ['cdn-approved.example.com'] },
  channelFetch: async (url, opts = {}) => {
   requests.push({ url, method: opts.method || 'GET', auth: opts.headers?.authorization || null });
   const u = new URL(url);
   if (u.origin === 'https://attacker.evil') { badUrlAttackerTouched = true; throw new Error('LEAKED'); }
   if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos/task_c3_rel') {
    return Response.json({ status: 'completed', model: C3_SEEDANCE_FULL_888API_ID, url: '/v1/videos/task_c3_rel/content' });
   }
   if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos/task_c3_rel/content') {
    assert.equal(opts.headers?.authorization, 'Bearer c3-secret-token-001');
    return new Response(mp4, { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': String(mp4.length) } });
   }
   if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos/task_c3_badurl') {
    return Response.json({ status: 'completed', model: C3_SEEDANCE_FULL_888API_ID, url: 'not-a-valid-url' });
   }
   if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos/task_c3_badurl/content') {
    assert.equal(opts.headers?.authorization, 'Bearer c3-secret-token-001');
    return new Response(mp4, { status: 200, headers: { 'content-type': 'binary/octet-stream', 'content-length': String(mp4.length) } });
   }
   if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos/task_c3_evil') {
    return Response.json({ status: 'completed', model: C3_SEEDANCE_FULL_888API_ID, url: '/v1/videos/task_c3_evil/content' });
   }
   if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos/task_c3_evil/content') {
    return new Response(null, { status: 302, headers: { location: 'https://attacker.evil/steal.mp4' } });
   }
   throw new Error('UNEXPECTED ' + url);
  },
 });
 await engine.init();

 // 1. Relative url "/v1/videos/task_c3_rel/content" resolves to https://888api.xin with Bearer auth & saves MP4
 const jobRel = await engine.importTask({ providerTaskId: 'task_c3_rel', keyId: added.id });
 assert.equal(jobRel.status, 'ready');
 assert.equal(jobRel.resultHost, '888api.xin');
 assert.ok(jobRel.mediaBytes > 0);

 // 2. Malformed url "not-a-valid-url" falls back cleanly to official GET /v1/videos/{id}/content (no ERR_INVALID_URL)
 const jobBadUrl = await engine.importTask({ providerTaskId: 'task_c3_badurl', keyId: added.id });
 assert.equal(jobBadUrl.status, 'ready');
 assert.equal(jobBadUrl.resultHost, '888api.xin');
 assert.equal(jobBadUrl.errorCode, null);

 // 3. Unapproved redirect host still fails closed with VIDEO_RESULT_HOST_NOT_APPROVED
 const jobEvil = await engine.importTask({ providerTaskId: 'task_c3_evil', keyId: added.id });
 assert.equal(jobEvil.status, 'download_pending');
 assert.equal(jobEvil.errorCode, 'VIDEO_RESULT_HOST_NOT_APPROVED');
 assert.equal(badUrlAttackerTouched, false);

 // Zero POST calls made
 assert.equal(requests.some((r) => r.method === 'POST'), false);
 await engine.close();
});

test('888API resumable download uses Range + If-Range ETag + 206 Partial Content and preserves exact MP4 SHA-256', async (t) => {
 const root = await mkdtemp(join(tmpdir(), 'ds-resume-206-'));
 const mp4 = await tinyMp4(root);
 const expectedSha = createHash('sha256').update(mp4).digest('hex');
 const split = Math.floor(mp4.length / 2);
 t.after(async () => { await rm(root, { recursive: true, force: true }); });

 const keyPool = createEncryptedKeyPools({ file: join(root, 'keys.enc'), key: randomBytes(32).toString('base64') });
 const added = await keyPool.add({ label: '888API Resume Test', provider: '888api', group: 'video', secret: 'resume-secret-001' });

 let attempt = 0;
 const contentHeaders = [];
 const engine = createVideoEngine({
  root: join(root, 'eng'),
  keyPool,
  readOnlyEnabled: true,
  shanghaiCosFallback: false,
  channelFetch: async (url, opts = {}) => {
   const u = new URL(url);
   if (u.pathname === '/v1/videos/task_resume01') return Response.json({ status: 'completed' });
   if (u.pathname === '/v1/videos/task_resume01/content') {
    attempt++;
    contentHeaders.push(opts.headers || {});
    if (attempt === 1) {
     const truncated = new ReadableStream({
      start(c) {
       c.enqueue(mp4.subarray(0, split));
       c.close();
      },
     });
     return new Response(truncated, {
      status: 200,
      headers: {
       'content-type': 'video/mp4',
       'content-length': String(mp4.length),
       'content-encoding': 'identity',
       etag: '"abc-etag-1"',
      },
     });
    }
    assert.equal(opts.headers?.['accept-encoding'], 'identity');
    assert.equal(opts.headers?.range, `bytes=${split}-`);
    assert.equal(opts.headers?.['if-range'], '"abc-etag-1"');
    const tail = mp4.subarray(split);
    return new Response(tail, {
     status: 206,
     headers: {
      'content-type': 'video/mp4',
      'content-length': String(tail.length),
      'content-range': `bytes ${split}-${mp4.length - 1}/${mp4.length}`,
      'content-encoding': 'identity',
      etag: '"abc-etag-1"',
     },
    });
   }
   throw new Error('UNEXPECTED ' + url);
  },
 });
 await engine.init();

 const first = await engine.importTask({ providerTaskId: 'task_resume01', keyId: added.id });
 assert.equal(first.status, 'download_pending');
 assert.equal(first.errorCode, 'VIDEO_DOWNLOAD_INCOMPLETE');
 assert.equal(contentHeaders[0]['accept-encoding'], 'identity');
 assert.equal(contentHeaders[0].range, undefined);

 const resumed = await engine.check(first.id);
 assert.equal(resumed.status, 'ready');
 assert.equal(resumed.mediaSha256, expectedSha);
 assert.equal(resumed.mediaBytes, mp4.length);
 assert.equal(attempt, 2);
 await engine.close();
});

test('888API Shanghai sh-cos-v1 fallback triggers on origin 503 with stripped auth/no range, respects 429 Retry-After, 410 stop, and rejects gzip', async (t) => {
 const root = await mkdtemp(join(tmpdir(), 'ds-sh-fallback-'));
 const mp4 = await tinyMp4(root);
 const expectedSha = createHash('sha256').update(mp4).digest('hex');
 t.after(async () => { await rm(root, { recursive: true, force: true }); });

 const keyPool = createEncryptedKeyPools({ file: join(root, 'keys.enc'), key: randomBytes(32).toString('base64') });
 const added = await keyPool.add({ label: '888API Shanghai Test', provider: '888api', group: 'video', secret: 'sh-secret-001' });

 const cosHex = 'b'.repeat(64);
 const cosUrl = `https://47.116.72.61:8443/cos-video/task_sh01/${cosHex}`;
 const seen = [];
 const engine = createVideoEngine({
  root: join(root, 'eng'),
  keyPool,
  readOnlyEnabled: true,
  channelFetch: async (url, opts = {}) => {
   seen.push({ url, headers: opts.headers || {} });
   const u = new URL(url);
   if (u.pathname === '/v1/videos/task_sh01') return Response.json({ status: 'completed' });
   if (u.pathname === '/v1/videos/task_sh01/content') return new Response('busy', { status: 503 });
   if (u.pathname === '/api/plugin/video-download/task_sh01') {
    assert.equal(opts.headers?.['x-video-delivery'], 'sh-cos-v1');
    assert.equal(opts.headers?.authorization, 'Bearer sh-secret-001');
    return Response.json({ url: cosUrl });
   }
   if (url === cosUrl) {
    assert.equal(opts.headers?.authorization, undefined, 'Never leak Bearer token to Shanghai edge IP');
    assert.equal(opts.headers?.range, undefined, 'Never send Range to :8443 single-use COS ticket');
    assert.equal(opts.headers?.['accept-encoding'], 'identity');
    return new Response(mp4, { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': String(mp4.length) } });
   }
   if (u.pathname === '/v1/videos/task_shbad') return Response.json({ status: 'completed' });
   if (u.pathname === '/v1/videos/task_shbad/content') return new Response('busy', { status: 503 });
   if (u.pathname === '/api/plugin/video-download/task_shbad') {
    return Response.json({ url: `https://47.116.72.61:8443/cos-video/task_other/${cosHex}` });
   }
   if (u.pathname === '/v1/videos/task_dl429') return Response.json({ status: 'completed' });
   if (u.pathname === '/v1/videos/task_dl429/content') return new Response('slow', { status: 429, headers: { 'retry-after': '120' } });
   if (u.pathname === '/v1/videos/task_dl410') return Response.json({ status: 'completed' });
   if (u.pathname === '/v1/videos/task_dl410/content') return new Response('gone', { status: 410 });
   if (u.pathname === '/v1/videos/task_dlgzip') return Response.json({ status: 'completed' });
   if (u.pathname === '/v1/videos/task_dlgzip/content') {
    return new Response(mp4, { status: 200, headers: { 'content-type': 'video/mp4', 'content-encoding': 'gzip', 'content-length': String(mp4.length) } });
   }
   throw new Error('UNEXPECTED ' + url);
  },
 });
 await engine.init();

 // 1. Valid Shanghai fallback succeeds cleanly
 const jOk = await engine.importTask({ providerTaskId: 'task_sh01', keyId: added.id });
 assert.equal(jOk.status, 'ready');
 assert.equal(jOk.mediaSha256, expectedSha);
 assert.equal(jOk.resultHost, '47.116.72.61');

 // 2. Mismatched task ticket is ignored (fails back to origin 503)
 const jBad = await engine.importTask({ providerTaskId: 'task_shbad', keyId: added.id });
 assert.equal(jBad.status, 'download_pending');
 assert.equal(jBad.errorCode, 'VIDEO_VIDEO_FETCH_FAILED');
 assert.equal(jBad.httpStatus, 503);

 // 3. 429 respects Retry-After and excludes from immediate pendingIds()
 const j429 = await engine.importTask({ providerTaskId: 'task_dl429', keyId: added.id });
 assert.equal(j429.status, 'download_pending');
 assert.equal(j429.errorCode, 'VIDEO_DOWNLOAD_RATE_LIMITED');
 assert.equal(j429.httpStatus, 429);
 assert.ok(!engine.pendingIds().includes(j429.id));

 // 4. 410 stops auto-retry loop cleanly
 const j410 = await engine.importTask({ providerTaskId: 'task_dl410', keyId: added.id });
 assert.equal(j410.status, 'download_pending');
 assert.equal(j410.errorCode, 'VIDEO_RESULT_EXPIRED');
 assert.equal(j410.httpStatus, 410);
 assert.ok(!engine.pendingIds().includes(j410.id));

 // 5. Non-identity content-encoding rejected strictly
 const jGzip = await engine.importTask({ providerTaskId: 'task_dlgzip', keyId: added.id });
 assert.equal(jGzip.status, 'download_pending');
 assert.equal(jGzip.errorCode, 'VIDEO_CONTENT_ENCODING_UNSUPPORTED');

 // Verify no POSTs were ever issued
 assert.equal(seen.some((s) => s.url.endsWith('/v1/videos')), false);
 await engine.close();
});

test('888API QD-B-Kling4.5 & QK-MAGI2 E2E: entitlement, 1080p ¥0.27/s first/last frame, flat ¥5.00/klip + auto Chinese @-tags + omit resolution, HappyWan excluded from active staging, and fail-closed', async (t) => {
 const dir = await mkdtemp(join(tmpdir(), 'ds-qdb-magi2-'));
 const mp4 = await tinyMp4(dir);
 const port = 52600 + Math.floor(Math.random() * 600);
 let keyHasNewModels = true;
 let postCalls = 0;
 const capturedPayloads = [];

 const mockFetch = async (url, opts = {}) => {
  const u = new URL(url);
  if (u.origin === 'https://888api.xin' && u.pathname === '/v1/models') {
   return Response.json({
    // Simulate real 888API /v1/models returning Legacy/Compat IDs (C4-kling4.5-1080p, C4-kling4.5-480p, C11-Magi-2)
    data: keyHasNewModels
     ? [{ id: HAPPYWAN_888API_ID }, { id: SEEDANCE_JM_888API_ID }, { id: C3_SEEDANCE_FULL_888API_ID }, { id: 'C4-kling4.5-1080p' }, { id: 'C4-kling4.5-480p' }, { id: 'C11-Magi-2' }]
     : [{ id: SEEDANCE_JM_888API_ID }],
   });
  }
  if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos' && opts.method === 'POST') {
   postCalls++;
   const body = JSON.parse(opts.body);
   capturedPayloads.push(body);
   const tid = body.model === QK_MAGI2_888API_ID
    ? 'task_qkmagi2_e2e_001'
    : body.model === QD_KLING45_480_888API_ID
     ? 'task_qdkling45_480_001'
     : 'task_qdbkling45_e2e_001';
   return Response.json({ id: tid, status: 'queued' });
  }
  if (u.origin === 'https://888api.xin' && (u.pathname === '/v1/videos/task_qdbkling45_e2e_001' || u.pathname === '/v1/videos/task_qdkling45_480_001' || u.pathname === '/v1/videos/task_qkmagi2_e2e_001')) {
   return Response.json({ id: u.pathname.split('/').pop(), status: 'completed' });
  }
  if (u.origin === 'https://888api.xin' && (u.pathname === '/v1/videos/task_qdbkling45_e2e_001/content' || u.pathname === '/v1/videos/task_qdkling45_480_001/content' || u.pathname === '/v1/videos/task_qkmagi2_e2e_001/content')) {
   return new Response(mp4, { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': String(mp4.length) } });
  }
  throw new Error('UNEXPECTED_URL ' + url);
 };

 const app = createLocalConsole({
  port,
  internalTeam: true,
  managedVideo: true,
  staging888Paid: true,
  publicOrigin: 'https://studio-kling.example.com',
  referenceMediaOrigin: 'https://media-kling.example.com',
  channelMediaHosts: { '888api': ['888api.xin'] },
  adminToken: 'admin-token-qdb-magi2-test-123456',
  vaultKey: randomBytes(32).toString('base64'),
  vaultFile: join(dir, 'vault.enc.json'),
  assetRoot: join(dir, 'assets'),
  keyTestFetchImpl: mockFetch,
  channelFetch: mockFetch,
  videoFetchImpl: mockFetch,
 });
 await app.listen();
 t.after(async () => {
  await new Promise((r) => app.server.close(r));
  await app.videoEngine.close();
  await rm(dir, { recursive: true, force: true });
 });

 const base = `http://127.0.0.1:${port}`;
 const admin = makeClient(base);
 assert.equal((await admin.login('admin-token-qdb-magi2-test-123456')).status, 200);

 // 1. Add key + verify entitlement + add budget Rp 40.000
 const k888 = await admin.call('/api/key-pools', 'POST', { group: 'video', provider: '888api', label: '888 QDB+Magi Key', secret: 'mock-888-qdb-magi-001' });
 assert.equal(k888.status, 201);
 const tested = await admin.call('/api/key-pools/test', 'POST', { keyId: k888.data.key.id });
 assert.equal(tested.status, 200);
 assert.ok(tested.data.matchingVideoModels.includes(QD_B_KLING45_888API_ID));
 assert.ok(tested.data.matchingVideoModels.includes(QK_MAGI2_888API_ID));
 assert.equal((await admin.call('/api/team-budget/allocate', 'POST', { provider: '888api', amountIdr: 40000, reason: 'QDB+Magi test budget' })).status, 200);

 // Active staging catalog serves exact 4 models (HappyWan-720p replaced by QK-MAGI2)
 const stBefore = (await admin.call('/api/video/status')).data;
 assert.deepEqual(stBefore.availableModels.sort(), [SEEDANCE_JM_888API_ID, C3_SEEDANCE_FULL_888API_ID, QD_B_KLING45_888API_ID, QK_MAGI2_888API_ID].sort());
 assert.ok(!stBefore.availableModels.includes(HAPPYWAN_888API_ID));
 const catBefore = (await admin.call('/api/video/catalog')).data;
 assert.ok(!catBefore.models.some((m) => m.id === HAPPYWAN_888API_ID));
 assert.ok(catBefore.models.some((m) => m.id === QD_B_KLING45_888API_ID));
 assert.ok(catBefore.models.some((m) => m.id === QK_MAGI2_888API_ID));

 // 2. Strict video upload guard rejects video upload for QD-B-Kling4.5 (maxVideos: 0), allows for QK-MAGI2
 const vidRej = await admin.upload('/api/assets', mp4, {
  'x-asset-name': 'clip.mp4',
  'x-attachment-kind': 'video',
  'x-video-model': QD_B_KLING45_888API_ID,
 });
 assert.equal(vidRej.status, 422);
 assert.equal(vidRej.data.error, 'VIDEO_REFERENCE_NOT_SUPPORTED_BY_MODEL');

 const vidOkMagi = await admin.upload('/api/assets', mp4, {
  'x-asset-name': 'magi-ref.mp4',
  'x-attachment-kind': 'video',
  'x-video-model': QK_MAGI2_888API_ID,
 });
 assert.equal(vidOkMagi.status, 201);
 const refVidId = vidOkMagi.data.asset.id;

 // 3. Upload 2 valid PNG frames
 const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7+X2kAAAAASUVORK5CYII=', 'base64');
 const upImg = async (name) => {
  const res = await admin.upload('/api/assets', png, {
   'x-asset-name': name,
   'x-attachment-kind': 'image',
   'x-video-model': QD_B_KLING45_888API_ID,
  });
  assert.equal(res.status, 201);
  return res.data.asset.id;
 };
 const img1 = await upImg('start.png');
 const img2 = await upImg('end.png');

 // 4. Unified QD Kling 4.5: 480p ¥0.095/s (dispatches QD-Kling4.5) & 1080p ¥0.27/s (dispatches QD-B-Kling4.5), 720p rejected
 const bad720 = await admin.call('/api/video/preview', 'POST', {
  model: QD_B_KLING45_888API_ID, mode: 'text_to_video', prompt: 'Should reject 720p', duration: 10, ratio: '16:9', resolution: '720p', assets: [],
 });
 assert.equal(bad720.status, 422);

 const prevKling480 = await admin.call('/api/video/preview', 'POST', {
  model: QD_B_KLING45_888API_ID, mode: 'text_to_video', prompt: 'Kling 480p ekonomis', duration: 10, ratio: '16:9', resolution: '480p', assets: [],
 });
 assert.equal(prevKling480.status, 200);
 assert.equal(prevKling480.data.estimateCny, '0.95');
 assert.equal(prevKling480.data.estimate, Math.round(0.095 * 10 * 2742));

 const subKling480 = await admin.call('/api/video/submit', 'POST', {
  input: prevKling480.data.input,
  consent: 'I_ACCEPT_PROVIDER_CHARGES',
  actionId: 'qd_kling45_480_submit_00001',
  expectedQuote: prevKling480.data.estimate,
  expectedRequestHash: prevKling480.data.requestHash,
 });
 assert.equal(subKling480.status, 201);
 for (let i = 0; i < 60; i++) {
  await app.videoEngine.pump();
  const st = (await admin.call('/api/video/status')).data.jobs.find((j) => j.id === subKling480.data.job.id);
  if (st?.status === 'ready') break;
  if (st?.providerTaskId) await app.videoEngine.check(st.id).catch(() => {});
  await new Promise((r) => setTimeout(r, 20));
 }
 const kling480Payload = capturedPayloads[0];
 assert.equal(kling480Payload.model, QD_KLING45_480_888API_ID);
 assert.equal(kling480Payload.resolution, '480p');
 assert.equal(kling480Payload.seconds, 10);

 const prevKling = await admin.call('/api/video/preview', 'POST', {
  model: QD_B_KLING45_888API_ID, mode: 'reference', prompt: 'Smooth transition from start to end frame', duration: 10, ratio: '16:9', resolution: '1080p',
  assets: [{ assetId: img1, role: 'reference_image' }, { assetId: img2, role: 'reference_image' }],
 });
 assert.equal(prevKling.status, 200);
 assert.equal(prevKling.data.estimateCny, '2.70');
 assert.equal(prevKling.data.estimate, Math.round(0.27 * 10 * 2742));

 const subKling = await admin.call('/api/video/submit', 'POST', {
  input: {
   model: QD_B_KLING45_888API_ID, mode: 'reference', prompt: 'Smooth transition from start to end frame', duration: 10, ratio: '16:9', resolution: '1080p',
   assets: [{ assetId: img1, role: 'reference_image' }, { assetId: img2, role: 'reference_image' }],
  },
  consent: 'I_ACCEPT_PROVIDER_CHARGES',
  actionId: 'qdb_kling45_submit_00001',
  expectedQuote: prevKling.data.estimate,
  expectedRequestHash: prevKling.data.requestHash,
 });
 assert.equal(subKling.status, 201);
 for (let i = 0; i < 60; i++) {
  await app.videoEngine.pump();
  const st = (await admin.call('/api/video/status')).data.jobs.find((j) => j.id === subKling.data.job.id);
  if (st?.status === 'ready') break;
  if (st?.providerTaskId) await app.videoEngine.check(st.id).catch(() => {});
  await new Promise((r) => setTimeout(r, 20));
 }
 const finalKling = (await admin.call('/api/video/status')).data.jobs.find((j) => j.id === subKling.data.job.id);
 assert.equal(finalKling.status, 'ready');
 assert.ok(finalKling.assetId);
 const klingPayload = capturedPayloads[1];
 assert.equal(klingPayload.model, QD_B_KLING45_888API_ID);
 assert.equal(klingPayload.resolution, '1080p');
 assert.equal(klingPayload.seconds, 10);
 assert.match(klingPayload.first_frame, /^https:\/\/media-kling\.example\.com\/reference-media\//);
 assert.match(klingPayload.last_frame, /^https:\/\/media-kling\.example\.com\/reference-media\//);
 assert.equal(klingPayload.images, undefined);
 assert.equal(klingPayload.videos, undefined);
 assert.equal(klingPayload.audios, undefined);

 // 5. QK-MAGI2: flat ¥5.00/klip (Rp13.710) for both 4s and 30s, omits resolution, translates @image1/@video1 -> @图片1/@视频1
 const prevMagi4 = await admin.call('/api/video/preview', 'POST', {
  model: QK_MAGI2_888API_ID, mode: 'text_to_video', prompt: 'Magi 4s flat', duration: 4, ratio: '9:16', resolution: '1080p', assets: [],
 });
 assert.equal(prevMagi4.status, 200);
 assert.equal(prevMagi4.data.estimateCny, '5.00');
 assert.equal(prevMagi4.data.estimate, 13710);

 const prevMagi30 = await admin.call('/api/video/preview', 'POST', {
  model: QK_MAGI2_888API_ID, mode: 'reference', prompt: 'Karakter @Image 1 mengikuti gerakan @video1 secara sinematik', duration: 30, ratio: '9:16', resolution: '1080p',
  assets: [{ assetId: img1, role: 'reference_image' }, { assetId: refVidId, role: 'reference_video' }],
 });
 assert.equal(prevMagi30.status, 200);
 assert.equal(prevMagi30.data.estimateCny, '5.00');
 assert.equal(prevMagi30.data.estimate, 13710);

 const subMagi = await admin.call('/api/video/submit', 'POST', {
  input: prevMagi30.data.input,
  consent: 'I_ACCEPT_PROVIDER_CHARGES',
  actionId: 'qk_magi2_submit_00001',
  expectedQuote: prevMagi30.data.estimate,
  expectedRequestHash: prevMagi30.data.requestHash,
 });
 assert.equal(subMagi.status, 201);
 for (let i = 0; i < 60; i++) {
  await app.videoEngine.pump();
  const st = (await admin.call('/api/video/status')).data.jobs.find((j) => j.id === subMagi.data.job.id);
  if (st?.status === 'ready') break;
  if (st?.providerTaskId) await app.videoEngine.check(st.id).catch(() => {});
  await new Promise((r) => setTimeout(r, 20));
 }
 const finalMagi = (await admin.call('/api/video/status')).data.jobs.find((j) => j.id === subMagi.data.job.id);
 assert.equal(finalMagi.status, 'ready');
 assert.ok(finalMagi.assetId);
 const magiPayload = capturedPayloads[2];
 assert.equal(magiPayload.model, QK_MAGI2_888API_ID);
 assert.equal(magiPayload.resolution, undefined);
 assert.equal(magiPayload.seconds, 30);
 assert.equal(magiPayload.prompt, 'Karakter @图片1 mengikuti gerakan @视频1 secara sinematik');
 assert.equal(magiPayload.images.length, 1);
 assert.equal(magiPayload.videos.length, 1);

 const budgetAfter = (await admin.call('/api/team-budget')).data;
 assert.equal(budgetAfter.providers['888api'].spentCny, '8.65');

 // 6. Fail-closed entitlement when active key lacks QD-B-Kling4.5 & QK-MAGI2
 keyHasNewModels = false;
 assert.equal((await admin.call('/api/key-pools/update', 'POST', { id: k888.data.key.id, enabled: false })).status, 200);
 const kNoNew = await admin.call('/api/key-pools', 'POST', { group: 'video', provider: '888api', label: '888 Tanpa New', secret: 'mock-888-no-new-002' });
 assert.equal(kNoNew.status, 201);
 const retest = await admin.call('/api/key-pools/test', 'POST', { keyId: kNoNew.data.key.id });
 assert.equal(retest.status, 200);
 assert.ok(!retest.data.matchingVideoModels.includes(QD_B_KLING45_888API_ID));
 assert.ok(!retest.data.matchingVideoModels.includes(QK_MAGI2_888API_ID));
 const deniedKling = await admin.call('/api/video/preview', 'POST', {
  model: QD_B_KLING45_888API_ID, mode: 'text_to_video', prompt: 'Ditolak tanpa entitlement', duration: 5, ratio: '16:9', resolution: '1080p', assets: [],
 });
 assert.equal(deniedKling.status, 409);
 assert.equal(deniedKling.data.error, 'VIDEO_MODEL_NOT_AVAILABLE');
 const deniedMagi = await admin.call('/api/video/preview', 'POST', {
  model: QK_MAGI2_888API_ID, mode: 'text_to_video', prompt: 'Ditolak tanpa entitlement', duration: 5, ratio: '16:9', resolution: '1080p', assets: [],
 });
 assert.equal(deniedMagi.status, 409);
 assert.equal(deniedMagi.data.error, 'VIDEO_MODEL_NOT_AVAILABLE');
 assert.equal(postCalls, 3);
});
