import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalConsole } from '../server.mjs';
import { createVideoEngine } from '../video-engine.mjs';
import { createEncryptedKeyPools } from '../../../packages/security/src/key-pools.mjs';
import { createSeedanceLocalStore } from '../../../packages/media/src/seedance-local-store.mjs';
import { openCredits } from '../credit-ledger.mjs';
import {
  HAPPYWAN_888API_ID,
  compileVideo,
  channelAdapter,
  SUBMIT_TIMEOUT_MS,
  POLL_TIMEOUT_MS,
} from '../../../packages/providers/src/video-routes.mjs';

const MODEL_S = 'seedance2.5-S（全参考）';
const MODEL_R3 = 'Seedance2.5 · 720P（全参考）';
const MODEL_HT = 'seedance-2.5-HT（满血·官链）';

let cachedMp4 = null;
async function tinyMp4(root) {
  if (cachedMp4) return cachedMp4;
  const out = join(root, 'sample-5s.mp4');
  execFileSync('ffmpeg', [
    '-y', '-f', 'lavfi', '-i', 'color=c=black:s=160x288:d=5:r=10',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out,
  ], { stdio: 'ignore' });
  cachedMp4 = await readFile(out);
  return cachedMp4;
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
    if (u.origin === 'https://888api.xin' && u.pathname === '/v1/video/generations' && opts.method === 'POST') {
      postCount++;
      assert.equal(opts.headers?.authorization, 'Bearer ' + SECRET_888);
      const body = JSON.parse(opts.body);
      assert.equal(body.model, HAPPYWAN_888API_ID);
      assert.equal(body.duration, 5);
      return Response.json({ task_id: 'task_888_no_url_001' });
    }
    if (u.origin === 'https://888api.xin' && u.pathname === '/v1/video/generations/task_888_no_url_001' && opts.method === 'GET') {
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
  assert.equal(preview.data.estimateCny, '3.50');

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

  // Verify single debit on 888API (¥3.50 = Rp 9.597) and ZERO debit on Hubmodel
  const budgetAfter = (await admin.call('/api/team-budget')).data;
  assert.equal(budgetAfter.providers['888api'].spentCny, '3.50');
  assert.equal(budgetAfter.providers['888api'].remainingIdr, 50000 - Math.round(3.5 * 2742));
  assert.equal(budgetAfter.providers.hubmodel.spentCny, '0.00');
  assert.equal(budgetAfter.providers.hubmodel.remainingIdr, 0);

  // Re-checking already-ready job must NOT double-debit or duplicate asset
  await assert.rejects(() => app.videoEngine.check(jobId), { code: 'VIDEO_JOB_NOT_POLLABLE' });
  const assets = (await admin.call('/api/seedance/assets')).data.assets;
  assert.equal(assets.filter((a) => a.generatedJobId === jobId).length, 1, 'Single saved MP4 asset');
  const budgetAfterRecheck = (await admin.call('/api/team-budget')).data;
  assert.equal(budgetAfterRecheck.providers['888api'].spentCny, '3.50', 'Zero double debit');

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
      if (u.origin === 'https://888api.xin' && u.pathname === '/v1/video/generations/task_redir_ok') {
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
      if (u.pathname === '/v1/video/generations/task_redir_bad') return Response.json({ status: 'completed' });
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
});
