import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import vm from 'node:vm';
import {createEncryptedKeyPools} from '../../../packages/security/src/key-pools.mjs';
import {createVideoEngine} from '../video-engine.mjs';
import {createLocalConsole} from '../server.mjs';
import {SEEDANCE_JM_888API_ID} from '../../../packages/providers/src/video-routes.mjs';

function tinyMp4Bytes() {
  return execFileSync(
    'ffmpeg',
    ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=160x160:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'],
    { maxBuffer: 5 * 1024 * 1024 },
  );
}

test('Stage 1 concurrency: parallel POSTs (maxConcurrentSubmits=3) with atomic budget protection and parallel MP4 downloads (maxConcurrentDownloads=3)', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ds-stage1-conc-'));
  const keyPool = createEncryptedKeyPools({ file: join(root, 'keys.enc'), key: randomBytes(32).toString('base64') });
  await keyPool.add({ provider: '888api', group: 'video', label: 'JM Pool', secret: 'mock-stage1-parallel-key-001' });

  const mp4 = tinyMp4Bytes();
  let budget = 700; // Allow all 4 to enqueue; then lower to 500 before pump so only 3 fit (3x165=495 <= 500)
  let activePosts = 0, peakPosts = 0;
  let activeDownloads = 0, peakDownloads = 0;
  let releasePosts, releaseDownloads;
  const holdPosts = new Promise((r) => { releasePosts = r; });
  const holdDownloads = new Promise((r) => { releaseDownloads = r; });
  let postsStarted = 0, downloadsStarted = 0;

  const catalog = async () => Response.json({ data: [{ id: SEEDANCE_JM_888API_ID }] });
  const engine = createVideoEngine({
    root: join(root, 'video'),
    keyPool,
    managed: true,
    enabled: true,
    capabilityVerified: true,
    teamPilot: {},
    staging888Models: [SEEDANCE_JM_888API_ID],
    staging888Budget: () => budget,
    maxOpenJobs: 8,
    maxConcurrentSubmits: 3,
    maxConcurrentDownloads: 3,
    catalogFetch: catalog,
    priceVideo: () => ({ unitPrice: '0.33', blockSize: 1, basis: 'per-second' }),
    channelFetch: async (url, opts = {}) => {
      const u = new URL(url);
      if (u.pathname === '/v1/models') return catalog();
      if (u.pathname === '/v1/videos' && opts.method === 'POST') {
        const prompt = JSON.parse(opts.body).prompt;
        postsStarted++;
        peakPosts = Math.max(peakPosts, ++activePosts);
        try {
          await holdPosts;
          return Response.json({ id: 'task_s1_' + prompt, status: 'queued' });
        } finally {
          activePosts--;
        }
      }
      if (/^\/v1\/videos\/task_s1_[^/]+$/.test(u.pathname) && opts.method === 'GET') {
        return Response.json({ id: u.pathname.split('/').pop(), status: 'completed', progress: 100 });
      }
      if (/^\/v1\/videos\/task_s1_[^/]+\/content$/.test(u.pathname) && opts.method === 'GET') {
        downloadsStarted++;
        peakDownloads = Math.max(peakDownloads, ++activeDownloads);
        try {
          await holdDownloads;
          return new Response(mp4, { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': String(mp4.length) } });
        } finally {
          activeDownloads--;
        }
      }
      throw new Error('UNEXPECTED ' + opts.method + ' ' + url);
    },
  });
  await engine.init();
  t.after(async () => {
    releasePosts();
    releaseDownloads();
    await engine.close();
    await rm(root, { recursive: true, force: true });
  });

  const makeReq = (tag, n) => ({
    input: { model: SEEDANCE_JM_888API_ID, mode: 'text_to_video', prompt: tag, duration: 5, ratio: '9:16', resolution: '720p', assets: [] },
    consent: 'I_ACCEPT_PROVIDER_CHARGES',
    actionId: 'stage1-parallel-action-' + n,
  });

  // Queue 4 jobs; then adjust budget to 500 so only 3 can dispatch simultaneously
  const j1 = await engine.submit(makeReq('clip1', 1));
  const j2 = await engine.submit(makeReq('clip2', 2));
  const j3 = await engine.submit(makeReq('clip3', 3));
  const j4 = await engine.submit(makeReq('clip4', 4));
  budget = 500;

  const pumpPromise = engine.pump();
  for (let i = 0; i < 100 && postsStarted < 3; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(postsStarted, 3, 'First 3 POSTs should fly concurrently');
  assert.equal(peakPosts, 3);
  assert.equal(engine.job(j4.id).status, 'waiting', '4th job must wait for budget without overdraw');
  assert.equal(engine.job(j4.id).dispatchBlock, 'budget');

  releasePosts();
  await pumpPromise;
  assert.equal(engine.job(j1.id).status, 'submitted');
  assert.equal(engine.job(j2.id).status, 'submitted');
  assert.equal(engine.job(j3.id).status, 'submitted');
  assert.equal(engine.job(j4.id).status, 'waiting');

  // Parallel MP4 downloads for all 3 completed jobs simultaneously
  const dlPromise = Promise.all([engine.check(j1.id), engine.check(j2.id), engine.check(j3.id)]);
  for (let i = 0; i < 100 && downloadsStarted < 3; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(downloadsStarted, 3, 'All 3 MP4 downloads should run concurrently');
  assert.equal(peakDownloads, 3);
  releaseDownloads();
  const doneJobs = await dlPromise;
  assert.ok(doneJobs.every((j) => j.status === 'ready'));

  // Top up budget -> 4th job dispatches cleanly
  budget = 1000;
  await engine.pump();
  assert.equal(engine.job(j4.id).status, 'submitted');
});

test('Stage 1 server exposes default team concurrency limits (8 open / 3 submits / 3 downloads) and video-gate-panel honors status.maxOpenJobs', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ds-stage1-srv-'));
  const port = 53600 + Math.floor(Math.random() * 400);
  const app = createLocalConsole({
    port,
    internalTeam: true,
    managedVideo: true,
    staging888Paid: true,
    publicOrigin: 'https://studio-mock.example.com',
    referenceMediaOrigin: 'https://media-mock.example.com',
    adminToken: 'admin-stage1-token-123456789',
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
  const login = await fetch(base + '/api/login', {
    method: 'POST',
    headers: { origin: base, 'content-type': 'application/json' },
    body: JSON.stringify({ token: 'admin-stage1-token-123456789' }),
  });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const st = await (await fetch(base + '/api/video/status', { headers: { cookie } })).json();
  assert.equal(st.maxOpenJobs, 8);
  assert.equal(st.maxConcurrentSubmits, 3);
  assert.equal(st.maxConcurrentDownloads, 3);

  // Verify video-gate-panel.js respects dynamic maxOpenJobs (passes at 7, blocks at 8)
  const panelCode = await readFile(new URL('../video-gate-panel.js', import.meta.url), 'utf8');
  const sandbox = { window: {}, document: {}, videoText: (id) => id, videoMessage: (c) => c };
  vm.runInNewContext(panelCode, sandbox);
  const { evaluate } = sandbox.window.dramasakuVideoGatePanel;
  const input = { model: 'seedance2.5-S（全参考）', mode: 'text_to_video', prompt: 'Tes', duration: 5, ratio: '16:9', resolution: '720p', assets: [] };
  const baseStatus = { enabled: true, configured: true, capabilityVerified: true, teamPaidPilot: true, autoArmed: true, availableModels: ['seedance2.5-S（全参考）'], maxOpenJobs: 8, occupied: 7, jobs: [] };
  const ev7 = evaluate(input, { status: baseStatus, preview: { estimate: 5000, requestHash: 'h1', missingReferences: [] } }, {});
  assert.equal(ev7.checks.find((c) => c.id === 'route').state, 'pass');
  const ev8 = evaluate(input, { status: { ...baseStatus, occupied: 8 }, preview: { estimate: 5000, requestHash: 'h1', missingReferences: [] } }, {});
  assert.equal(ev8.checks.find((c) => c.id === 'route').state, 'fail');
});
