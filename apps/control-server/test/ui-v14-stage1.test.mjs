import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { createLocalConsole } from '../server.mjs';
import { openStudioCore } from '../studio-core.mjs';
import { createSeedanceLocalStore } from '../../../packages/media/src/seedance-local-store.mjs';
import { createVideoPosterCache } from '../video-poster.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const VALID_PNG = Buffer.from(
 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
 'base64',
);

const LEAK_PATTERN = /\b(hubmodel|888api|huatianli|happywan|seedance|gpt-image|seedream|midjourney|gemini-|cny|providerTaskId|resultHost|submitDiagnostics)\b|¥/i;

function makeClient(base, { ip = '10.0.0.10' } = {}) {
 let cookie = '';
 let csrf = '';
 return {
  get cookie() { return cookie; },
  async raw(path, { method = 'GET', body, binary, headers = {}, customIp = ip } = {}) {
   const h = {
    origin: base,
    'x-forwarded-for': customIp,
    ...(cookie ? { cookie } : {}),
    ...(csrf && method !== 'GET' && method !== 'HEAD' ? { 'x-dramasaku-csrf': csrf } : {}),
    ...headers,
   };
   let payload;
   if (body !== undefined) {
    h['content-type'] = 'application/json';
    payload = JSON.stringify(body);
   } else if (binary !== undefined) {
    h['content-type'] = 'application/octet-stream';
    payload = binary;
   }
   const res = await fetch(base + path, { method, headers: h, body: payload });
   const sc = res.headers.get('set-cookie');
   if (sc) cookie = sc.split(';')[0];
   const text = await res.text();
   let data = null;
   try { data = JSON.parse(text); } catch {}
   if (data?.csrf) csrf = data.csrf;
   return { status: res.status, headers: res.headers, text, data };
  },
  async loginAdmin(token) {
   return this.raw('/api/login', { method: 'POST', body: { token } });
  },
  async loginUser(identifier, password) {
   return this.raw('/api/login', { method: 'POST', body: { mode: 'user', identifier, password } });
  },
 };
}

function makeSampleImageProfile() {
 return {
  schema: 1,
  denomination: 'CNY',
  provider: '888api',
  catalogOnly: ['midjourney-v8.2'],
  models: [
   {
    spec: {
     id: 'seedream-5.5-pixel',
     label: 'seedream-5.5-pixel',
     ratios: {
      '1:1': ['1:1@1K', '1:1@2K'],
      '16:9': ['16:9@1K', '16:9@2K'],
      '4:3': [],
     },
     sizes: ['1:1@1K', '1:1@2K', '16:9@1K', '16:9@2K'],
     maxReferences: 4,
     maxReferenceBytes: 50 * 1024 * 1024,
     maxSingleReferenceBytes: 30 * 1024 * 1024,
     maxPromptChars: 20000,
    },
    sizes: [
     { size: '1:1@1K', providerSize: '1024x1024', priceMicrosByReferenceCount: [100000, 137500, 175000, 212500, 250000] },
     { size: '1:1@2K', providerSize: '2048x2048', priceMicrosByReferenceCount: [175000, 212500, 250000, 287500, 325000] },
     { size: '16:9@1K', providerSize: '1536x864', priceMicrosByReferenceCount: [100000, 137500, 175000, 212500, 250000] },
     { size: '16:9@2K', providerSize: '2048x1152', priceMicrosByReferenceCount: [100000, 137500, 175000, 212500, 250000] },
    ],
   },
  ],
 };
}

function makeMockFetch(counters, { failImageTimeout = false } = {}) {
 return async (url, init = {}) => {
  const u = String(url);
  if (u.endsWith('/v1/models')) {
   return new Response(JSON.stringify({
    data: [
     { id: 'seedance2.5-720p-jm' },
     { id: 'C3-seedance25-720-full' },
     { id: 'QD-B-Kling4.5' },
     { id: 'QK-MAGI2' },
     { id: 'seedream-5.5-pixel' },
     { id: 'midjourney-v8.2' },
    ],
   }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (u.includes('/v1/images/')) {
   counters.imageCalls++;
   if (failImageTimeout) {
    const err = new Error('The operation was aborted due to timeout');
    err.name = 'TimeoutError';
    throw err;
   }
   return new Response(JSON.stringify({
    data: [{ b64_json: VALID_PNG.toString('base64') }],
   }), { status: 200, headers: { 'content-type': 'application/json', 'x-request-id': 'req-img-' + counters.imageCalls } });
  }
  if (u.endsWith('/v1/videos') && (init.method || 'GET').toUpperCase() === 'POST') {
   counters.videoCreateCalls++;
   return new Response(JSON.stringify({ id: 'task_mock_' + counters.videoCreateCalls, status: 'queued' }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
   });
  }
  if (u.includes('/v1/videos/task_mock_') && !u.endsWith('/content')) {
   return new Response(JSON.stringify({ id: 'task_mock_1', status: 'in_progress', progress: 50 }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
   });
  }
  return new Response(JSON.stringify({ error: 'unexpected_mock_url', url: u }), { status: 404 });
 };
}

test('UI V1.4 static user bundle has zero provider/technical/CNY leaks, strict CSP, drag-and-drop, and copyPrompt', async () => {
 const uiDir = fileURLToPath(new URL('../ui-v14', import.meta.url));
 for (const f of ['index.html', 'style.css', 'motion.js', 'api-adapter.js', 'app.js']) {
  const content = await readFile(join(uiDir, f), 'utf8');
  assert.equal(LEAK_PATTERN.test(content), false, `User bundle file ${f} must not leak provider/model/CNY tokens`);
  assert.equal(/\bstyle\s*=/.test(content), false, `File ${f} must not contain inline style= attributes`);
 }
 const appSrc = await readFile(join(uiDir, 'app.js'), 'utf8');
 assert.match(appSrc, /pointerdown/);
 assert.match(appSrc, /copyPrompt/);
});

test('Upload limits parity: WAV up to 15 MiB allowed, Image Studio allows >10 MiB with maxImageBytes, Video Studio stays <=10 MiB', async () => {
 const dir = await mkdtemp(join(tmpdir(), 'ds-v14-limits-'));
 const store = createSeedanceLocalStore({ root: dir });
 await store.init();
 try {
  // 12 MiB WAV header (RIFF....WAVE) passes (limit 15 MiB)
  const wav12 = Buffer.alloc(12 * 1024 * 1024);
  wav12.write('RIFF', 0, 'ascii');
  wav12.write('WAVE', 8, 'ascii');
  const savedWav = await store.addAsset(wav12, 'voice.wav');
  assert.equal(savedWav.mime, 'audio/wav');

  // 12 MiB PNG rejected on default Video Studio path (10 MiB max), accepted with Image Studio maxImageBytes=32 MiB
  const png12 = Buffer.alloc(12 * 1024 * 1024);
  VALID_PNG.copy(png12, 0);
  await assert.rejects(() => store.addAsset(png12, 'video-ref.png', { expectedKind: 'image' }), { code: 'ASSET_TOO_LARGE' });
  const savedImg = await store.addAsset(png12, 'image-ref.png', { maxImageBytes: 32 * 1024 * 1024 });
  assert.equal(savedImg.mime, 'image/png');
 } finally {
  await rm(dir, { recursive: true, force: true });
 }
});

test('Feature flag coexistence (/ vs /v14 vs /legacy), 5 simultaneous Admin sessions, per-IP rate limit, and single-session logout', async () => {
 const dir = await mkdtemp(join(tmpdir(), 'ds-v14-coexist-'));
 const vaultKey = randomBytes(32).toString('base64');
 const adminToken = 'admin-secret-token-for-coexistence-test-01';
 const port = 43000 + Math.floor(Math.random() * 5000);
 const app = createLocalConsole({
  port,
  internalTeam: true,
  managedVideo: true,
  uiV14Enabled: false,
  multiUserEnabled: false,
  adminToken,
  vaultKey,
  vaultFile: join(dir, 'credentials.enc.json'),
 });
 await app.listen();
 const base = `http://127.0.0.1:${port}`;
 try {
  // 1. DRAMASAKU_UI_V14=0: / serves legacy UI, /v14 serves UI V1.4 with strict CSP
  const rootRes = await fetch(base + '/');
  assert.equal(rootRes.status, 200);
  assert.match(await rootRes.text(), /Unified Production Workspace/);

  const v14Res = await fetch(base + '/v14');
  assert.equal(v14Res.status, 200);
  const csp = v14Res.headers.get('content-security-policy') || '';
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /style-src 'self'/);
  assert.match(csp, /img-src 'self' blob:/);
  assert.doesNotMatch(csp, /unsafe-inline/);
  assert.match(await v14Res.text(), /\/v14\/api-adapter\.js/);
  const motionRes = await fetch(base + '/v14/motion.js');
  assert.equal(motionRes.status, 200);
  assert.match(await motionRes.text(), /DSMotion/);

  // 2. Dormant multi-user rejects user login cleanly
  const dormantUser = makeClient(base, { ip: '10.0.0.99' });
  assert.equal((await dormantUser.loginUser('andi', 'Pass1234')).status, 403);

  // 3. Five teammates log in simultaneously on 1 Admin account; Teammate 1 logs out without kicking 2-5
  const team = [1, 2, 3, 4, 5].map((i) => makeClient(base, { ip: `10.0.1.${i}` }));
  for (const c of team) {
   const r = await c.loginAdmin(adminToken);
   assert.equal(r.status, 200);
   assert.equal(r.data.role, 'admin');
  }
  assert.equal((await team[0].raw('/api/logout', { method: 'POST', body: {} })).status, 200);
  assert.equal((await team[0].raw('/api/session')).data.authenticated, false);
  for (let i = 1; i < 5; i++) {
   assert.equal((await team[i].raw('/api/session')).data.authenticated, true);
   assert.equal((await team[i].raw('/v14/admin.js')).status, 200);
  }

  // 4. Per-IP login rate limit: 5 bad attempts on IP A lock IP A, NOT IP B
  const badIp = makeClient(base, { ip: '10.0.9.1' });
  for (let i = 0; i < 5; i++) {
   assert.equal((await badIp.loginAdmin('wrong-password-123456')).status, 401);
  }
  assert.equal((await badIp.loginAdmin(adminToken)).status, 429);
  const cleanIp = makeClient(base, { ip: '10.0.9.2' });
  assert.equal((await cleanIp.loginAdmin(adminToken)).status, 200);
 } finally {
  await new Promise((r) => app.server.close(r));
  await rm(dir, { recursive: true, force: true });
 }
});

test('Stage-1 4 Pillars E2E (Multi-User RBAC, Provider Privacy, Dynamic Pricing/Quote Binding, Anti-Double Video & Image + Restart + submission_unknown)', async () => {
 const dir = await mkdtemp(join(tmpdir(), 'ds-v14-pillars-'));
 const vaultKey = randomBytes(32).toString('base64');
 const adminToken = 'admin-secret-token-for-stage1-pillars-01';
 const counters = { imageCalls: 0, videoCreateCalls: 0 };
 const mockFetch = makeMockFetch(counters);

 const startServer = async (port, { fetchImpl = mockFetch } = {}) => {
  const app = createLocalConsole({
   port,
   internalTeam: true,
   managedVideo: true,
   uiV14Enabled: true,
   multiUserEnabled: true,
   staging888Paid: true,
   stagingImagePaid: true,
   publicOrigin: 'https://studio-stg.zetalgo.com',
   referenceMediaOrigin: 'https://media-stg.zetalgo.com',
   channelMediaHosts: { '888api': ['888api.xin'], hubmodel: [] },
   adminToken,
   vaultKey,
   vaultFile: join(dir, 'credentials.enc.json'),
   channelFetch: fetchImpl,
   keyTestFetchImpl: fetchImpl,
   imageFetchImpl: fetchImpl,
  });
  await app.listen();
  return app;
 };

 const port1 = 43500 + Math.floor(Math.random() * 4000);
 let app = await startServer(port1);
 let base = `http://127.0.0.1:${port1}`;

 try {
  // Verify DRAMASAKU_UI_V14=1 mounts UI V1.4 on /, redirects /v14 -> / (single canonical URL), and keeps /legacy
  assert.match(await (await fetch(base + '/')).text(), /\/v14\/app\.js/);
  const v14Redir = await fetch(base + '/v14', { redirect: 'manual' });
  assert.equal(v14Redir.status, 302);
  assert.equal(v14Redir.headers.get('location'), '/');
  const v14SlashRedir = await fetch(base + '/v14/', { redirect: 'manual' });
  assert.equal(v14SlashRedir.status, 302);
  assert.equal(v14SlashRedir.headers.get('location'), '/');
  assert.match(await (await fetch(base + '/legacy')).text(), /Unified Production Workspace/);

  // Admin setup: add 888API key, allocate budget, upload private image profile (with seedream-5.5-pixel dynamic tariff), create User A & User B
  const admin = makeClient(base, { ip: '10.1.0.1' });
  assert.equal((await admin.loginAdmin(adminToken)).status, 200);
  const addKey = await admin.raw('/api/key-pools', { method: 'POST', body: { group: 'video', provider: '888api', label: 'Mock 888', secret: 'mock-888-secret-key-99999' } });
  assert.equal(addKey.status, 201);
  assert.equal((await admin.raw('/api/key-pools/test', { method: 'POST', body: { keyId: addKey.data.key.id } })).status, 200);
  assert.equal((await admin.raw('/api/team-budget/allocate', { method: 'POST', body: { provider: 'hubmodel', amountIdr: 412, reason: 'Live parity Hubmodel low balance' } })).status, 200);
  assert.equal((await admin.raw('/api/team-budget/allocate', { method: 'POST', body: { provider: '888api', amountIdr: 500000, reason: 'Synthetic test allocation' } })).status, 200);
  assert.equal((await admin.raw('/api/admin/image-profile', { method: 'POST', body: makeSampleImageProfile() })).status, 200);

  // Verify Fix #1: Admin /api/budget/summary maps seedream-5.5-pixel to 888api (Rp500.000), NOT hubmodel (Rp412)
  const adminBud = await admin.raw('/api/budget/summary');
  assert.equal(adminBud.status, 200);
  assert.equal(adminBud.data.models['seedream-5.5-pixel'].availableIdr, 500000);
  assert.equal(adminBud.data.models['QK-MAGI2'].availableIdr, 500000);
  assert.equal(adminBud.data.models['QD-B-Kling4.5'].availableIdr, 500000);
  assert.equal(adminBud.data.models['Seedance2.5 · 720P（全参考）'].availableIdr, 412);

  const uA = await admin.raw('/api/admin/users', { method: 'POST', body: { username: 'usera', email: 'usera@example.test', displayName: 'User A', password: 'Password123' } });
  assert.equal(uA.status, 201);
  const uB = await admin.raw('/api/admin/users', { method: 'POST', body: { username: 'userb', email: 'userb@example.test', displayName: 'User B', password: 'Password123' } });
  assert.equal(uB.status, 201);

  // User A logs in by email + password; User B logs in by username + password
  const clientA = makeClient(base, { ip: '10.1.0.2' });
  assert.equal((await clientA.loginUser('usera@example.test', 'Password123')).status, 200);
  const clientB = makeClient(base, { ip: '10.1.0.3' });
  assert.equal((await clientB.loginUser('userb', 'Password123')).status, 200);

  // 1. Strict RBAC: User A blocked on ALL Admin routes & scripts (403)
  for (const adminPath of [
   '/api/admin/models', '/api/admin/users', '/api/admin/image-profile',
   '/api/admin/video-recovery', '/api/admin/image-recovery', '/api/key-pools',
   '/api/keys', '/api/team-budget', '/api/hubmodel/wallet', '/api/hubmodel/readiness',
   '/v14/admin.js', '/admin-keys.js', '/credits.js',
  ]) {
   assert.equal((await clientA.raw(adminPath)).status, 403, `User must receive 403 on ${adminPath}`);
  }

  // 2. Provider Privacy: zero leaks across ALL User API responses
  const vCatA = await clientA.raw('/api/video/catalog');
  const vStatA = await clientA.raw('/api/video/status');
  const iStatA = await clientA.raw('/api/image/status');
  const budA = await clientA.raw('/api/budget/summary');
  for (const [label, res] of [['videoCatalog', vCatA], ['videoStatus', vStatA], ['imageStatus', iStatA], ['budgetSummary', budA]]) {
   assert.equal(res.status, 200);
   assert.equal(LEAK_PATTERN.test(res.text), false, `User API ${label} leaked forbidden token: ${res.text}`);
  }
  assert.ok(vCatA.data.models.some((m) => m.id === 'saku-cinema' && m.label === 'Saku Cinema'));
  assert.ok(vCatA.data.models.some((m) => m.id === 'saku-magi-pro' && m.label === 'Saku Magi Pro'));
  assert.ok(vCatA.data.models.some((m) => m.id === 'saku-frame-pro' && m.label === 'Saku Frame Pro'));
  assert.ok(iStatA.data.modelSpecs.some((m) => m.id === 'saku-visual-12' && m.label === 'Saku Visual 12'));

  // 3. Per-user Asset & Draft Ownership Isolation (User A vs User B)
  const upA = await clientA.raw('/api/assets', {
   method: 'POST',
   binary: VALID_PNG,
   headers: { 'x-asset-name': 'char-a.png', 'x-attachment-kind': 'image' },
  });
  assert.equal(upA.status, 201);
  const assetAId = upA.data.asset.id;

  const draftA = await clientA.raw('/api/drafts', {
   method: 'POST',
   body: { studio: 'image', title: 'Draft Rahasia A', model: 'saku-visual-12', config: { prompt: 'Private scene' } },
  });
  assert.equal(draftA.status, 201);

  assert.equal((await clientB.raw('/api/assets')).data.assets.some((a) => a.id === assetAId), false);
  assert.equal((await clientB.raw(`/api/assets/${assetAId}/media`)).status, 404);
  assert.equal((await clientB.raw(`/api/assets/${assetAId}`, { method: 'DELETE' })).status, 404);
  assert.equal((await clientB.raw(`/api/drafts/${draftA.data.draft.id}`)).status, 404);
  assert.equal((await clientB.raw(`/api/drafts/${draftA.data.draft.id}`, { method: 'DELETE' })).status, 404);

  // 4. Dynamic Image Pricing (seedream-5.5-pixel: 0 ref vs 1 ref, ratio-dependent 2K) + Image Contract Checks
  const badRatio = await clientA.raw('/api/images/quote', {
   method: 'POST',
   body: { model: 'saku-visual-12', prompt: 'Sunrise', ratio: '1:1', size: '1:1@1K', references: [] },
  });
  assert.equal(badRatio.status, 422);
  assert.equal(badRatio.data.error, 'IMAGE_INPUT_INVALID');

  const q0 = await clientA.raw('/api/images/quote', {
   method: 'POST',
   body: { model: 'saku-visual-12', prompt: 'Sunrise over hills', size: '1:1@1K', references: [] },
  });
  assert.equal(q0.status, 200);
  assert.equal(LEAK_PATTERN.test(q0.text), false);
  assert.equal(q0.data.idr, 274); // ¥0.10 * 2742

  const q1 = await clientA.raw('/api/images/quote', {
   method: 'POST',
   body: { model: 'saku-visual-12', prompt: 'Sunrise over hills @Image 1', size: '1:1@1K', references: [assetAId] },
  });
  assert.equal(q1.status, 200);
  assert.equal(q1.data.idr, 377); // ¥0.1375 * 2742 (dynamic per-reference tariff!)

  const q2kSquare = await clientA.raw('/api/images/quote', {
   method: 'POST',
   body: { model: 'saku-visual-12', prompt: 'Sunrise', size: '1:1@2K', references: [] },
  });
  const q2kWide = await clientA.raw('/api/images/quote', {
   method: 'POST',
   body: { model: 'saku-visual-12', prompt: 'Sunrise', size: '16:9@2K', references: [] },
  });
  assert.equal(q2kSquare.data.idr, 480); // ¥0.175 * 2742
  assert.equal(q2kWide.data.idr, 274);   // ¥0.10 * 2742 (ratio-dependent 2K!)

  // Quote Binding: changing prompt after quote MUST reject with 409 QUOTE_INPUT_CHANGED (0 provider calls)
  const changedInput = await clientA.raw('/api/images/generate', {
   method: 'POST',
   body: {
    input: { model: 'saku-visual-12', prompt: 'CHANGED PROMPT', size: '1:1@1K', references: [] },
    consent: 'I_ACCEPT_PROVIDER_CHARGES',
    quoteId: q0.data.quoteId,
    idempotencyKey: 'img_changed_key_000001',
   },
  });
  assert.equal(changedInput.status, 409);
  assert.equal(changedInput.data.error, 'QUOTE_INPUT_CHANGED');
  assert.equal(counters.imageCalls, 0);

  // 5. Anti-Double Generate on IMAGE: 2 concurrent tabs + payload mismatch + post-ready retry
  const imgKey = 'img_idem_key_00000001';
  const imgBody = {
   input: { model: 'saku-visual-12', prompt: 'Sunrise over hills', size: '1:1@1K', references: [] },
   consent: 'I_ACCEPT_PROVIDER_CHARGES',
   quoteId: q0.data.quoteId,
   idempotencyKey: imgKey,
  };
  const [g1, g2] = await Promise.all([
   clientA.raw('/api/images/generate', { method: 'POST', body: imgBody }),
   clientA.raw('/api/images/generate', { method: 'POST', body: imgBody }),
  ]);
  assert.ok([200, 202].includes(g1.status) && [200, 202].includes(g2.status));
  assert.equal(g1.data.jobId, g2.data.jobId);

  // Wait briefly for mock async image settlement to finish
  for (let i = 0; i < 30; i++) {
   const list = await clientA.raw('/api/images/jobs');
   const found = list.data.jobs.find((j) => j.id === g1.data.jobId);
   if (found?.state === 'ready') break;
   await new Promise((r) => setTimeout(r, 30));
  }
  assert.equal(counters.imageCalls, 1, 'Concurrent double-click must call mock image provider EXACTLY ONCE');

  // Reusing same idempotencyKey AFTER job is already READY must still return existing job (0 extra calls/debits!)
  const gAfterReady = await clientA.raw('/api/images/generate', { method: 'POST', body: imgBody });
  assert.equal(gAfterReady.status, 200);
  assert.equal(gAfterReady.data.duplicate, true);
  assert.equal(gAfterReady.data.jobId, g1.data.jobId);
  assert.equal(counters.imageCalls, 1);

  // Reusing same idempotencyKey with DIFFERENT payload must reject 409 IDEMPOTENCY_PAYLOAD_MISMATCH
  const gMismatch = await clientA.raw('/api/images/generate', {
   method: 'POST',
   body: { ...imgBody, input: { ...imgBody.input, prompt: 'Different prompt same key' } },
  });
  assert.equal(gMismatch.status, 409);
  assert.equal(gMismatch.data.error, 'IDEMPOTENCY_PAYLOAD_MISMATCH');
  assert.equal(counters.imageCalls, 1);

  // User B must NOT see User A's image job
  assert.equal((await clientB.raw('/api/images/jobs')).data.jobs.length, 0);

  // 6. Anti-Double Generate on VIDEO: preview via publicId 'saku-cinema' -> 2 concurrent submits -> 1 provider call
  const vPrev = await clientA.raw('/api/video/preview', {
   method: 'POST',
   body: { model: 'saku-cinema', mode: 'text_to_video', prompt: 'Ocean waves at dawn', ratio: '16:9', resolution: '720p', duration: 5, generateAudio: false, watermark: false, draft: false, assets: [] },
  });
  assert.equal(vPrev.status, 200);
  assert.equal(LEAK_PATTERN.test(vPrev.text), false);
  assert.ok(vPrev.data.quoteId);
  // Verify Fix #4: estimatePerSecondIdrExact matches server /api/video/preview to the exact Rupiah (0 Rp drift)
  const jmCat = vCatA.data.models.find((m) => m.id === 'saku-cinema');
  assert.equal(Math.round(jmCat.estimatePerSecondIdrExact * 5), vPrev.data.estimate);

  const vidKey = 'vid_idem_key_00000001';
  const vidBody = {
   input: { model: 'saku-cinema', mode: 'text_to_video', prompt: 'Ocean waves at dawn', ratio: '16:9', resolution: '720p', duration: 5, generateAudio: false, watermark: false, draft: false, assets: [] },
   consent: 'I_ACCEPT_PROVIDER_CHARGES',
   quoteId: vPrev.data.quoteId,
   idempotencyKey: vidKey,
   actionId: vidKey,
   expectedQuote: vPrev.data.estimate,
   expectedRequestHash: vPrev.data.requestHash,
  };
  const [vs1, vs2] = await Promise.all([
   clientA.raw('/api/video/submit', { method: 'POST', body: vidBody }),
   clientA.raw('/api/video/submit', { method: 'POST', body: vidBody }),
  ]);
  assert.ok([200, 201].includes(vs1.status) && [200, 201].includes(vs2.status));
  assert.equal(vs1.data.job.id, vs2.data.job.id);
  assert.equal(LEAK_PATTERN.test(vs1.text), false);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(counters.videoCreateCalls, 1, 'Concurrent video submit must call provider POST /v1/videos EXACTLY ONCE');

  // Reusing same video idempotencyKey with different prompt -> 409 IDEMPOTENCY_PAYLOAD_MISMATCH
  const vMis = await clientA.raw('/api/video/submit', {
   method: 'POST',
   body: { ...vidBody, input: { ...vidBody.input, prompt: 'Different video prompt' } },
  });
  assert.equal(vMis.status, 409);
  assert.equal(vMis.data.error, 'IDEMPOTENCY_PAYLOAD_MISMATCH');

  // User B cannot access User A's video job
  assert.equal((await clientB.raw('/api/video/status')).data.jobs.length, 0);
  assert.equal((await clientB.raw(`/api/video/jobs/${vs1.data.job.id}/check`, { method: 'POST', body: {} })).status, 404);

  // 7. Process Restart Persistence: restart server, retry same image & video idempotency keys -> STILL 0 new calls!
  await new Promise((r) => app.server.close(r));
  const port2 = port1 + 1;
  const timeoutCounters = { imageCalls: 0, videoCreateCalls: 0 };
  app = await startServer(port2, { fetchImpl: makeMockFetch(timeoutCounters, { failImageTimeout: true }) });
  base = `http://127.0.0.1:${port2}`;

  const clientA2 = makeClient(base, { ip: '10.1.0.2' });
  assert.equal((await clientA2.loginUser('usera', 'Password123')).status, 200);
  const gAfterRestart = await clientA2.raw('/api/images/generate', { method: 'POST', body: imgBody });
  assert.equal(gAfterRestart.status, 200);
  assert.equal(gAfterRestart.data.duplicate, true);
  assert.equal(gAfterRestart.data.jobId, g1.data.jobId);
  assert.equal(timeoutCounters.imageCalls, 0);

  // 8. Uncertain status (submission_unknown) on timeout -> 0 auto-resend -> Admin reconciles & releases hold
  const qTimeout = await clientA2.raw('/api/images/quote', {
   method: 'POST',
   body: { model: 'saku-visual-12', prompt: 'Timeout test shot', size: '1:1@1K', references: [] },
  });
  const gTimeout = await clientA2.raw('/api/images/generate', {
   method: 'POST',
   body: {
    input: { model: 'saku-visual-12', prompt: 'Timeout test shot', size: '1:1@1K', references: [] },
    consent: 'I_ACCEPT_PROVIDER_CHARGES',
    quoteId: qTimeout.data.quoteId,
    idempotencyKey: 'img_timeout_key_000001',
   },
  });
  assert.equal(gTimeout.status, 202);
  for (let i = 0; i < 30; i++) {
   const list = await clientA2.raw('/api/images/jobs');
   if (list.data.jobs.find((j) => j.id === gTimeout.data.jobId)?.state === 'submission_unknown') break;
   await new Promise((r) => setTimeout(r, 30));
  }
  assert.equal(timeoutCounters.imageCalls, 1, 'Timeout must NOT auto-resend');

  const admin2 = makeClient(base, { ip: '10.1.0.1' });
  assert.equal((await admin2.loginAdmin(adminToken)).status, 200);
  const unk = await admin2.raw('/api/admin/image-recovery');
  assert.equal(unk.status, 200);
  assert.ok(unk.data.jobs.some((j) => j.id === gTimeout.data.jobId));
  const closed = await admin2.raw('/api/admin/image-recovery', {
   method: 'POST',
   body: { id: gTimeout.data.jobId, evidenceRef: 'audit-timeout-001' },
  });
  assert.equal(closed.status, 200);
  assert.equal(closed.data.state, 'failed');

  // Verify total image debit recorded ONLY ONCE (for g1, zero for duplicates/timeout)
  const finalBudget = await admin2.raw('/api/team-budget');
  const usageRows = finalBudget.data.history.filter((h) => h.kind === 'usage');
  assert.equal(usageRows.length, 1, 'Exactly 1 image debit recorded across concurrent + retry + restart');
 } finally {
  await new Promise((r) => app.server.close(r));
  await rm(dir, { recursive: true, force: true });
 }
});

test('Public model registry aliases remain stable regardless of catalog order', async () => {
 const dir = await mkdtemp(join(tmpdir(), 'ds-v14-reg-'));
 const core = openStudioCore({ file: join(dir, 'studio-core.sqlite') });
 try {
  const a1 = core.ensurePublicModel({ studio: 'image', provider: 'image_private', technicalModelId: 'seedream-5.5-pixel' });
  const a2 = core.ensurePublicModel({ studio: 'image', provider: 'image_private', technicalModelId: 'gpt-image-2.6-flare' });
  const b1 = core.ensurePublicModel({ studio: 'image', provider: 'image_private', technicalModelId: 'gpt-image-2.6-flare' });
  const b2 = core.ensurePublicModel({ studio: 'image', provider: 'image_private', technicalModelId: 'seedream-5.5-pixel' });
  assert.equal(a1.publicId, 'saku-visual-12');
  assert.equal(a1.publicId, b2.publicId);
  assert.equal(a2.publicId, 'saku-visual-01');
  assert.equal(a2.publicId, b1.publicId);
 } finally {
  core.close();
  await rm(dir, { recursive: true, force: true });
 }
});

test('Video poster cache extracts valid JPEG thumbnail via ffmpeg and serves cached ?poster=1 over HTTP, while strict video upload rejects <2s and >15 MiB', async () => {
 const dir = await mkdtemp(join(tmpdir(), 'ds-v14-poster-'));
 const shortMp4 = join(dir, 'short.mp4');
 const long32Mp4 = join(dir, 'long32.mp4');
 const sampleMp4 = join(dir, 'sample.mp4');
 try {
  await execFileAsync('ffmpeg', [
   '-v', 'error', '-nostdin', '-y',
   '-f', 'lavfi', '-i', 'color=c=crimson:s=320x180:d=0.4',
   '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', shortMp4,
  ]);
  await execFileAsync('ffmpeg', [
   '-v', 'error', '-nostdin', '-y',
   '-f', 'lavfi', '-i', 'color=c=black:s=64x64:r=2:d=32',
   '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', long32Mp4,
  ]);
  await execFileAsync('ffmpeg', [
   '-v', 'error', '-nostdin', '-y',
   '-f', 'lavfi', '-i', 'color=c=crimson:s=320x180:d=2.2',
   '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', sampleMp4,
  ]);
  const cache = createVideoPosterCache({ cacheDir: join(dir, 'poster-cache') });
  const first = await cache.getPoster(sampleMp4, 'asset-sample-001');
  assert.ok(first && first.size > 200);
  assert.equal(first.cached, false);
  const jpgBytes = await readFile(first.path);
  assert.equal(jpgBytes[0], 0xff);
  assert.equal(jpgBytes[1], 0xd8);
  assert.equal(jpgBytes[2], 0xff);
  const second = await cache.getPoster(sampleMp4, 'asset-sample-001');
  assert.equal(second.cached, true);
  assert.equal(second.size, first.size);

  // End-to-end HTTP check: strict video upload (<2s rejected 422, >15MiB rejected 413, 2.2s accepted 201 + ?poster=1 200 JPEG)
  const port = 43900 + Math.floor(Math.random() * 4000);
  const adminToken = 'admin-secret-token-for-poster-http-test-01';
  const app = createLocalConsole({
   port,
   internalTeam: true,
   managedVideo: true,
   uiV14Enabled: true,
   adminToken,
   vaultKey: randomBytes(32).toString('base64'),
   vaultFile: join(dir, 'credentials.enc.json'),
  });
  await app.listen();
  const base = `http://127.0.0.1:${port}`;
  try {
   const admin = makeClient(base, { ip: '10.2.0.1' });
   assert.equal((await admin.loginAdmin(adminToken)).status, 200);

   // 1. Short 0.4s video rejected (422 VIDEO_UPLOAD_DURATION_OUT_OF_RANGE) and NOT stored in assets
   const shortUp = await admin.raw('/api/assets', {
    method: 'POST',
    binary: await readFile(shortMp4),
    headers: { 'x-asset-name': 'too-short.mp4', 'x-attachment-kind': 'video' },
   });
   assert.equal(shortUp.status, 422);
   assert.equal(shortUp.data?.error, 'VIDEO_UPLOAD_DURATION_OUT_OF_RANGE');
   assert.equal((await admin.raw('/api/assets')).data.assets.length, 0);

   // 2. Per-model dynamic duration enforcement: 32s video rejected for seedance2.5-720p-jm (max 30s), accepted for HappyWan-720p (max 45s)
   const long32Buf = await readFile(long32Mp4);
   const jmOver = await admin.raw('/api/assets', {
    method: 'POST',
    binary: long32Buf,
    headers: { 'x-asset-name': 'clip-32s.mp4', 'x-attachment-kind': 'video', 'x-video-model': 'seedance2.5-720p-jm' },
   });
   assert.equal(jmOver.status, 422);
   assert.equal(jmOver.data?.error, 'VIDEO_UPLOAD_DURATION_OUT_OF_RANGE');
   const hwOk = await admin.raw('/api/assets', {
    method: 'POST',
    binary: long32Buf,
    headers: { 'x-asset-name': 'clip-32s.mp4', 'x-attachment-kind': 'video', 'x-video-model': 'HappyWan-720p' },
   });
   assert.equal(hwOk.status, 201);
   const c3Over = await admin.raw('/api/assets', {
    method: 'POST',
    binary: long32Buf,
    headers: { 'x-asset-name': 'clip-32s.mp4', 'x-attachment-kind': 'video', 'x-video-model': 'C3-seedance25-720-full' },
   });
   assert.equal(c3Over.status, 422);
   assert.equal(c3Over.data?.error, 'VIDEO_UPLOAD_DURATION_OUT_OF_RANGE');

   // 3. Oversized >15 MiB video rejected immediately (413 ASSET_TOO_LARGE)
   const bigBuf = Buffer.alloc(15 * 1024 * 1024 + 64);
   bigBuf.write('ftypisom', 4, 'ascii');
   const bigUp = await admin.raw('/api/assets', {
    method: 'POST',
    binary: bigBuf,
    headers: { 'x-asset-name': 'too-big.mp4', 'x-attachment-kind': 'video' },
   });
   assert.equal(bigUp.status, 413);
   assert.equal(bigUp.data?.error, 'ASSET_TOO_LARGE');

   // 3. Valid 2.2s video accepted (201) + ?poster=1 serves cached JPEG
   const mp4Buf = await readFile(sampleMp4);
   const up = await admin.raw('/api/assets', {
    method: 'POST',
    binary: mp4Buf,
    headers: { 'x-asset-name': 'clip.mp4', 'x-attachment-kind': 'video' },
   });
   assert.equal(up.status, 201);
   const posterRes = await fetch(base + `/api/assets/${up.data.asset.id}/media?poster=1`, {
    headers: { cookie: admin.cookie },
   });
   assert.equal(posterRes.status, 200);
   assert.equal(posterRes.headers.get('content-type'), 'image/jpeg');
   const body = Buffer.from(await posterRes.arrayBuffer());
   assert.equal(body[0], 0xff);
   assert.equal(body[1], 0xd8);
  } finally {
   await new Promise((r) => app.server.close(r));
  }
 } finally {
  await rm(dir, { recursive: true, force: true });
 }
});

test('UI V1.4 api-adapter & image-plan normalize and remap LLM @-tag variants cleanly', async () => {
 const vm = await import('node:vm');
 const { compileImageRequest } = await import('../../../packages/providers/src/image-plan.mjs');
 const adapterSrc = await readFile(new URL('../ui-v14/api-adapter.js', import.meta.url), 'utf8');
 const sandbox = { window: {}, crypto: { getRandomValues: (a) => a }, fetch: async () => { throw new Error('unused'); } };
 vm.createContext(sandbox);
 vm.runInContext(adapterSrc, sandbox);
 const A = sandbox.window.DSApi;

 assert.equal(
  A.normalizePromptTags('Shot @Image 1, @IMG_02, @gambar-1, @Vid#1, @suara 01 (user@image9.com @dramasaku @image1080p)'),
  'Shot @image1, @image2, @image1, @video1, @audio1 (user@image9.com @dramasaku @image1080p)',
 );

 // Reorder & remove still remap even when user pasted un-normalized LLM tags
 const r1 = { id: 'a', kind: 'image', name: 'A.png' };
 const r2 = { id: 'b', kind: 'image', name: 'B.png' };
 const v1 = { id: 'v', kind: 'video', name: 'V.mp4' };
 const draft = { prompt: 'Karakter @Image 1 dan @img_02 ikut @Vid 1.', refs: [r1, r2, v1] };
 assert.equal(A.moveReference(draft, 0, 1), true);
 assert.equal(draft.prompt, 'Karakter @image2 dan @image1 ikut @video1.');
 assert.equal(A.remap('Hapus @Gambar 2 dan @foto_01', [r1, r2], [r1]), 'Hapus [referensi terlepas] dan @image1');

 // Extract catches zero-index and out-of-range aliases
 const tags = A.extractPromptTags('Cek @img_0 dan @gambar 5');
 assert.deepEqual(Array.from(tags, (t) => [t.kind, t.index]), [['image', 0], ['image', 5]]);

 // Image Studio backend normalizes LLM variants to "@Image N" and rejects unbound/video tags
 const fakeAsset = { id: 'a'.repeat(24), kind: 'image', mime: 'image/png', bytes: 1024, sha256: '1'.repeat(64) };
 const imgPlan = compileImageRequest(
  { model: 'gpt-image-2', prompt: 'Gabungkan @img_01 dan @gambar 1 (email@image9.com)', size: '1024x1024', references: [fakeAsset.id] },
  (id) => (id === fakeAsset.id ? fakeAsset : null),
 );
 assert.equal(imgPlan.input.prompt, 'Gabungkan @Image 1 dan @Image 1 (email@image9.com)');
 assert.throws(
  () => compileImageRequest({ model: 'gpt-image-2', prompt: 'Pakai @img_2', size: '1024x1024', references: [fakeAsset.id] }, () => fakeAsset),
  { code: 'IMAGE_REFERENCE_TAG_UNBOUND' },
 );
 assert.throws(
  () => compileImageRequest({ model: 'gpt-image-2', prompt: 'Pakai @vid 1', size: '1024x1024', references: [fakeAsset.id] }, () => fakeAsset),
  { code: 'IMAGE_REFERENCE_TAG_UNBOUND' },
 );
});
