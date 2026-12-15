import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,rm,writeFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {createSeedanceLocalStore} from '../../../packages/media/src/seedance-local-store.mjs';
import {createReferenceDeliveryMedia} from '../reference-delivery-media.mjs';
import {createLocalConsole} from '../server.mjs';
import {SEEDANCE_JM_888API_ID} from '../../../packages/providers/src/video-routes.mjs';

function makeLargeNoisePng(width = 900, height = 900) {
  // High-entropy noise produces a >700 KB PNG that compresses cleanly to a much smaller JPEG.
  const raw = randomBytes(width * height * 3);
  return execFileSync(
    'ffmpeg',
    ['-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${width}x${height}`, '-i', 'pipe:0', '-frames:v', '1', '-c:v', 'png', '-f', 'image2pipe', 'pipe:1'],
    { input: raw, maxBuffer: 15 * 1024 * 1024 },
  );
}

function requestRaw({ port, host, path, method = 'GET', headers = {} }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: { host, ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('reference-delivery-media: optimizes large PNG to cached JPEG, preserves original asset, deduplicates concurrent calls, falls back safely, and prunes', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ds-delivery-opt-'));
  t.after(() => rm(root, { recursive: true, force: true }));

  const store = createSeedanceLocalStore({ root: join(root, 'assets') });
  await store.init();
  const pngBytes = makeLargeNoisePng(700, 700);
  assert.ok(pngBytes.length > 600_000, `Expected PNG > 600KB, got ${pngBytes.length}`);
  const asset = await store.addAsset(pngBytes, 'char-sheet-4k.png');
  const cacheDir = join(root, 'assets', 'delivery-cache');

  const deliveryMedia = createReferenceDeliveryMedia({
    cacheDir,
    localPathFor: (id) => store.localPath(id),
  });

  // Concurrent resolve calls share a single encode and produce a smaller JPEG delivery copy
  const [r1, r2] = await Promise.all([deliveryMedia.resolve(asset), deliveryMedia.resolve(asset)]);
  assert.equal(r1.optimized, true);
  assert.equal(r2.optimized, true);
  assert.equal(r1.mime, 'image/jpeg');
  assert.ok(r1.size < asset.bytes * 0.85, `Expected JPEG (${r1.size}) < 85% of PNG (${asset.bytes})`);
  assert.equal(r1.path, r2.path);

  // Original asset remains byte-for-byte untouched and passes sha256 integrity check
  const orig = await store.readAsset(asset.id);
  assert.equal(orig.bytes.length, pngBytes.length);
  assert.equal(orig.asset.sha256, asset.sha256);

  // prepareMany returns accurate bandwidth savings
  const stats = await deliveryMedia.prepareMany([asset]);
  assert.equal(stats.originalBytes, pngBytes.length);
  assert.equal(stats.deliveryBytes, r1.size);
  assert.equal(stats.optimizedCount, 1);

  // Safe fallback to original when FFmpeg fails
  const brokenMedia = createReferenceDeliveryMedia({
    cacheDir: join(root, 'broken-cache'),
    localPathFor: (id) => store.localPath(id),
    execImpl: async () => { throw new Error('FFMPEG_MISSING'); },
  });
  const fallback = await brokenMedia.resolve(asset);
  assert.equal(fallback.optimized, false);
  assert.equal(fallback.mime, 'image/png');
  assert.equal(fallback.size, pngBytes.length);

  // prune removes orphaned delivery cache files when asset is no longer in keep list
  assert.equal((await readdir(cacheDir)).length, 1);
  const pruned = await deliveryMedia.prune([]);
  assert.equal(pruned.removed, 1);
  assert.equal((await readdir(cacheDir)).length, 0);
});

test('/reference-media streaming & Range 206 + submitDiagnostics (timeout, network error, 503, accepted) end-to-end', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ds-diag-e2e-'));
  const port = 52550 + Math.floor(Math.random() * 400);
  const vaultKey = randomBytes(32).toString('base64');
  const SECRET_888 = 'mock-888-diag-secret-001';
  let submitMode = 'timeout';
  let submitCalls = 0;
  let capturedSignedUrl = null;

  const mockFetch = async (url, opts = {}) => {
    const u = new URL(url);
    if (u.origin === 'https://888api.xin' && u.pathname === '/v1/models') {
      return Response.json({ data: [{ id: SEEDANCE_JM_888API_ID }] });
    }
    if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos' && opts.method === 'POST') {
      submitCalls++;
      const payload = JSON.parse(opts.body);
      capturedSignedUrl = payload.images?.[0] ?? null;
      if (submitMode === 'timeout') {
        throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
      }
      if (submitMode === 'reset') {
        throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });
      }
      if (submitMode === '503') {
        return new Response(JSON.stringify({ error: { message: 'busy' } }), { status: 503, headers: { 'content-type': 'application/json' } });
      }
      return Response.json({ id: 'task_diag_ok_001', status: 'queued' });
    }
    if (u.origin === 'https://888api.xin' && u.pathname === '/v1/videos/task_diag_ok_001' && opts.method === 'GET') {
      return Response.json({ id: 'task_diag_ok_001', status: 'queued', progress: 10 });
    }
    throw new Error('UNEXPECTED_FETCH ' + opts.method + ' ' + url);
  };

  const app = createLocalConsole({
    port,
    internalTeam: true,
    managedVideo: true,
    videoEnabled: true,
    videoCapabilityVerified: true,
    htPilotEnabled: true,
    publicOrigin: 'https://studio-mock.example.com',
    referenceMediaOrigin: 'https://media-mock.example.com',
    adminToken: 'admin-diag-e2e-token-12345678',
    vaultKey,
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
  const loginRes = await fetch(base + '/api/login', {
    method: 'POST',
    headers: { origin: base, 'content-type': 'application/json' },
    body: JSON.stringify({ token: 'admin-diag-e2e-token-12345678' }),
  });
  assert.equal(loginRes.status, 200);
  const cookie = loginRes.headers.get('set-cookie').split(';')[0];
  const { csrf } = await loginRes.json();
  const call = async (path, method = 'GET', body) => {
    const res = await fetch(base + path, {
      method,
      headers: {
        cookie,
        origin: base,
        ...(body !== undefined ? { 'content-type': 'application/json', 'x-dramasaku-csrf': csrf } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json() };
  };

  const k888 = await call('/api/key-pools', 'POST', { group: 'video', provider: '888api', label: '888 Diag', secret: SECRET_888 });
  assert.equal(k888.status, 201);
  assert.equal((await call('/api/key-pools/test', 'POST', { keyId: k888.data.key.id })).status, 200);
  assert.equal((await call('/api/team-budget/allocate', 'POST', { provider: '888api', amountIdr: 100000, reason: 'Tes diagnostik' })).status, 200);

  const pngBytes = makeLargeNoisePng(700, 700);
  const asset = await app.seedance.addAsset(pngBytes, 'large-char.png');
  await app.seedance.inspectAsset(asset.id);

  // Submit #1: TimeoutError -> records outcome:'timeout', errorName:'TimeoutError', optimized delivery stats, no re-POST
  const input1 = {
    model: SEEDANCE_JM_888API_ID,
    mode: 'reference',
    prompt: 'Referensi @image1 berjalan di koridor stasiun.',
    ratio: '9:16',
    resolution: '720p',
    duration: 4,
    assets: [{ assetId: asset.id, role: 'reference_image' }],
  };
  const prev1 = await call('/api/video/preview', 'POST', input1);
  assert.equal(prev1.status, 200);
  const sub1 = await call('/api/video/submit', 'POST', {
    actionId: 'action-diag-timeout-001',
    consent: 'I_ACCEPT_PROVIDER_CHARGES',
    expectedQuote: prev1.data.quote,
    expectedRequestHash: prev1.data.requestHash,
    input: input1,
  });
  assert.equal(sub1.status, 201);
  await new Promise((r) => setTimeout(r, 150));

  const status1 = (await call('/api/video/status')).data;
  const job1 = status1.jobs.find((j) => j.id === sub1.data.job.id);
  assert.equal(job1.status, 'submission_unknown');
  assert.equal(job1.submitDiagnostics.outcome, 'timeout');
  assert.equal(job1.submitDiagnostics.errorName, 'TimeoutError');
  assert.equal(job1.submitDiagnostics.httpStatus, null);
  assert.equal(job1.submitDiagnostics.timeoutMs, 180_000);
  assert.equal(job1.submitDiagnostics.referenceBytesOriginal, pngBytes.length);
  assert.ok(job1.submitDiagnostics.referenceBytesDelivery < pngBytes.length * 0.85);
  assert.equal(job1.submitDiagnostics.referenceOptimizedCount, 1);
  assert.equal(submitCalls, 1, 'Timeout must never re-POST');

  // Verify the signed /reference-media/ URL actually streams the optimized JPEG with HEAD + Range 206 + 416
  assert.ok(capturedSignedUrl && capturedSignedUrl.startsWith('https://media-mock.example.com/reference-media/'));
  const signedPath = new URL(capturedSignedUrl).pathname;
  const headRes = await requestRaw({ port, host: 'media-mock.example.com', path: signedPath, method: 'HEAD' });
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers['content-type'], 'image/jpeg');
  assert.equal(headRes.headers['accept-ranges'], 'bytes');
  assert.equal(headRes.body.length, 0);
  const fullSize = Number(headRes.headers['content-length']);
  assert.equal(fullSize, job1.submitDiagnostics.referenceBytesDelivery);

  const rangeRes = await requestRaw({ port, host: 'media-mock.example.com', path: signedPath, method: 'GET', headers: { range: 'bytes=0-63' } });
  assert.equal(rangeRes.status, 206);
  assert.equal(rangeRes.headers['content-range'], `bytes 0-63/${fullSize}`);
  assert.equal(rangeRes.body.length, 64);

  const badRange = await requestRaw({ port, host: 'media-mock.example.com', path: signedPath, method: 'GET', headers: { range: `bytes=${fullSize + 10}-${fullSize + 20}` } });
  assert.equal(badRange.status, 416);

  // Reconcile job1 as not created so we can verify ECONNRESET, 503, and accepted diagnostics cleanly
  await app.videoEngine.reconcile({ id: job1.id, outcome: 'confirmed_not_created' });

  // Submit #2: ECONNRESET -> outcome:'network_error', networkCode:'ECONNRESET'
  submitMode = 'reset';
  const input2 = { ...input1, prompt: 'Referensi @image1 tes ECONNRESET.' };
  const prev2 = await call('/api/video/preview', 'POST', input2);
  const sub2 = await call('/api/video/submit', 'POST', {
    actionId: 'action-diag-reset-002',
    consent: 'I_ACCEPT_PROVIDER_CHARGES',
    expectedQuote: prev2.data.quote,
    expectedRequestHash: prev2.data.requestHash,
    input: input2,
  });
  await new Promise((r) => setTimeout(r, 120));
  const job2 = (await call('/api/video/status')).data.jobs.find((j) => j.id === sub2.data.job.id);
  assert.equal(job2.submitDiagnostics.outcome, 'network_error');
  assert.equal(job2.submitDiagnostics.networkCode, 'ECONNRESET');
  await app.videoEngine.reconcile({ id: job2.id, outcome: 'confirmed_not_created' });

  // Submit #3: HTTP 503 -> outcome:'http_error', httpStatus:503
  submitMode = '503';
  const input3 = { ...input1, prompt: 'Referensi @image1 tes HTTP 503.' };
  const prev3 = await call('/api/video/preview', 'POST', input3);
  const sub3 = await call('/api/video/submit', 'POST', {
    actionId: 'action-diag-503-003',
    consent: 'I_ACCEPT_PROVIDER_CHARGES',
    expectedQuote: prev3.data.quote,
    expectedRequestHash: prev3.data.requestHash,
    input: input3,
  });
  await new Promise((r) => setTimeout(r, 120));
  const job3 = (await call('/api/video/status')).data.jobs.find((j) => j.id === sub3.data.job.id);
  assert.equal(job3.submitDiagnostics.outcome, 'http_error');
  assert.equal(job3.submitDiagnostics.httpStatus, 503);
  await app.videoEngine.reconcile({ id: job3.id, outcome: 'confirmed_not_created' });

  // Submit #4: accepted -> outcome:'accepted', httpStatus:200, zero secrets in submitDiagnostics
  submitMode = 'ok';
  const input4 = { ...input1, prompt: 'Referensi @image1 tes sukses.' };
  const prev4 = await call('/api/video/preview', 'POST', input4);
  const sub4 = await call('/api/video/submit', 'POST', {
    actionId: 'action-diag-ok-004',
    consent: 'I_ACCEPT_PROVIDER_CHARGES',
    expectedQuote: prev4.data.quote,
    expectedRequestHash: prev4.data.requestHash,
    input: input4,
  });
  await new Promise((r) => setTimeout(r, 120));
  const job4 = (await call('/api/video/status')).data.jobs.find((j) => j.id === sub4.data.job.id);
  assert.equal(job4.status, 'submitted');
  assert.equal(job4.submitDiagnostics.outcome, 'accepted');
  assert.equal(job4.submitDiagnostics.httpStatus, 200);
  const serializedDiag = JSON.stringify(job4.submitDiagnostics);
  assert.ok(!serializedDiag.includes(SECRET_888), 'submitDiagnostics must never leak secrets');
  assert.ok(!serializedDiag.includes('Referensi @image1'), 'submitDiagnostics must never leak prompt text');
  assert.ok(!serializedDiag.includes('reference-media'), 'submitDiagnostics must never leak signed URLs');
});
