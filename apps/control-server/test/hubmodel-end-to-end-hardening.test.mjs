import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { createEncryptedKeyPools } from '../../../packages/security/src/key-pools.mjs';
import { createSeedanceLocalStore } from '../../../packages/media/src/seedance-local-store.mjs';
import { compileVideo } from '../../../packages/providers/src/video-routes.mjs';
import { videoCatalog } from '../../../packages/providers/src/video-plan.mjs';
import { createProviderConnectionTester } from '../provider-connection.mjs';
import { createVideoEngine } from '../video-engine.mjs';
import { openCredits } from '../credit-ledger.mjs';

const MODEL_S = 'seedance2.5-S（全参考）';
const ROUTE3 = 'Seedance2.5 · 720P（全参考）';
const KEY_ID = 'b'.repeat(24);
const FAKE_SECRET = 'disposable-hubmodel-hardening-secret-only';

test('Stage 1 (Test 1): parallel key checks coalesce into 1 GET and never treat unchecked key as valid', async () => {
  let calls = 0;
  let releaseFetch;
  const gate = new Promise((r) => { releaseFetch = r; });
  const keyPools = {
    list: async () => ({ pools: [{ keys: [{ id: KEY_ID, provider: 'hubmodel', enabled: true, group: 'video' }] }] }),
    getForInternalTask: async () => FAKE_SECRET,
  };
  const tester = createProviderConnectionTester({
    keyPools,
    cooldownMs: 30000,
    fetchImpl: async () => {
      calls++;
      await gate;
      return Response.json({ data: [{ id: MODEL_S }] });
    },
  });
  assert.equal(tester.lastResult(KEY_ID), null);
  const p1 = tester.test({ keyId: KEY_ID });
  const p2 = tester.test({ keyId: KEY_ID });
  assert.equal(p1, p2);
  releaseFetch();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(calls, 1);
  assert.equal(r1.state, 'connected');
  assert.deepEqual(r1, r2);
  assert.equal(tester.lastResult(KEY_ID)?.state, 'connected');
});

test('Stage 2 (Test 2): UI prompt counter enforces 8,000 for S, marks Route 3 app-unverified, preserves text across model switch', async () => {
  const src = await readFile(new URL('../app.js', import.meta.url), 'utf8');
  const extract = (name) => {
    const start = src.indexOf(`function ${name}(`);
    let depth = 0, i = src.indexOf('{', start);
    for (; i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}') { depth--; if (depth === 0) break; }
    }
    return src.slice(start, i + 1);
  };
  const els = new Map();
  const makeEl = (id) => ({
    id, value: '', maxLength: 20000, disabled: false, textContent: '', dataset: {},
    validity: { customError: false },
    setCustomValidity(msg) { this.validity.customError = Boolean(msg); this.validationMessage = msg; },
    removeAttribute(attr) { if (attr === 'maxlength') this.maxLength = -1; },
    replaceChildren() {},
  });
  const $ = (id) => { if (!els.has(id)) els.set(id, makeEl(id)); return els.get(id); };
  const catalog = videoCatalog();
  const ctx = vm.createContext({
    $,
    sdCatalog: catalog,
    sdAssets: [],
    sdChosen: [],
    sdCurrent: () => catalog.models.find((m) => m.id === $('sd-model').value) || null,
    sdMode: () => $('sd-mode').value || 'text_to_video',
    sdOptions: (id, items, prev) => {
      const first = items.find((i) => !i.disabled && (i.id ?? i) === prev) || items.find((i) => !i.disabled);
      $(id).value = first ? (first.id ?? first) : '';
    },
    sdText: (id, txt) => { $(id).textContent = txt; },
    sdRenderModelCard: () => {},
    sdRenderAssets: () => {},
    mountVideoGatePanel: () => {},
    videoGatePanel: { refresh: () => {} },
    sdApplyLiveButton: () => {},
    sdDurationHint: () => '',
    sdBudgetHint: () => {},
    sdUpdateDuration: () => {},
  });
  vm.runInContext(['sdRevise', 'updatePromptCount'].map(extract).join('\n'), ctx);

  // Start on Route 3 with 9,000 characters (valid for Route 3 app limit)
  $('sd-model').value = ROUTE3;
  $('sd-prompt').value = 'a'.repeat(9000);
  ctx.sdRevise();
  assert.equal($('sd-prompt').validity.customError, false);
  assert.match($('sd-prompt-count').textContent, /batas aplikasi \(belum terverifikasi provider\)/);

  // Switch to Seedance S (8,000 verified limit): text MUST NOT be truncated, validity turns invalid
  $('sd-model').value = MODEL_S;
  ctx.sdRevise();
  assert.equal($('sd-prompt').value.length, 9000);
  assert.equal($('sd-prompt').validity.customError, true);
  assert.match($('sd-prompt-count').textContent, /8\.000/);
  assert.match($('sd-prompt-count').textContent, /batas provider terverifikasi/);

  // Exact boundary 8,000 valid vs 8,001 invalid
  $('sd-prompt').value = 'b'.repeat(8000);
  ctx.updatePromptCount('sd-prompt');
  assert.equal($('sd-prompt').validity.customError, false);
  $('sd-prompt').value = 'b'.repeat(8001);
  ctx.updatePromptCount('sd-prompt');
  assert.equal($('sd-prompt').validity.customError, true);

  // Switch back to Route 3: 8,001 chars preserved and valid again
  $('sd-model').value = ROUTE3;
  ctx.sdRevise();
  assert.equal($('sd-prompt').value.length, 8001);
  assert.equal($('sd-prompt').validity.customError, false);
});

test('Stage 2 (Test 2): 5-reference fixture (2 images + 1 video + 2 MP3 audios) preserves roles, tags, order, URLs, and original bytes in content and legacy shapes', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ds-5ref-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = createSeedanceLocalStore({ root: join(root, 'assets') });
  await store.init();
  const png1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAE/wIVQRMJtwAAAABJRU5ErkJggg==', 'base64');
  const png2 = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082', 'hex');
  const mp4 = await readFile(new URL('../../../fixtures/fixture-video.mp4', import.meta.url));
  const mp3a = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '1', '-f', 'mp3', 'pipe:1']);
  const mp3b = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-f', 'mp3', 'pipe:1']);

  const aImg1 = await store.addAsset(png1, 'char1.png');
  const aImg2 = await store.addAsset(png2, 'char2.png');
  const aVid1 = await store.addAsset(mp4, 'previz.mp4');
  const aAud1 = await store.addAsset(mp3a, 'voice1.mp3');
  const aAud2 = await store.addAsset(mp3b, 'voice2.mp3');
  for (const a of [aImg1, aImg2, aVid1, aAud1, aAud2]) await store.inspectAsset(a.id);

  // Verify original bytes preserved byte-for-byte
  assert.equal(createHash('sha256').update((await store.readAsset(aVid1.id)).bytes).digest('hex'), createHash('sha256').update(mp4).digest('hex'));

  const urls = new Map([
    [aImg1.id, 'https://media-stg.example/reference-media/img1'],
    [aImg2.id, 'https://media-stg.example/reference-media/img2'],
    [aVid1.id, 'https://media-stg.example/reference-media/vid1'],
    [aAud1.id, 'https://media-stg.example/reference-media/aud1'],
    [aAud2.id, 'https://media-stg.example/reference-media/aud2'],
  ]);
  for (const [id, u] of urls) await store.bindReference(id, u);

  const prompt6196 = ('@image1 dan @image2 mengikuti @video1 dengan @audio1 serta @audio2. ').padEnd(6196, 'x');
  const input = {
    model: MODEL_S,
    mode: 'reference',
    resolution: '720p',
    ratio: '9:16',
    duration: 5,
    prompt: prompt6196,
    assets: [
      { assetId: aImg1.id, role: 'reference_image' },
      { assetId: aImg2.id, role: 'reference_image' },
      { assetId: aVid1.id, role: 'reference_video' },
      { assetId: aAud1.id, role: 'reference_audio' },
      { assetId: aAud2.id, role: 'reference_audio' },
    ],
  };

  const contentPlan = compileVideo(input, (id) => store.resolveAsset(id), { forDispatch: true, payloadShape: 'content' });
  assert.equal(contentPlan.attachmentCount, 5);
  assert.ok(contentPlan.payload.prompt.startsWith('@Image1 dan @Image2 mengikuti @Video1 dengan @Audio1 serta @Audio2.'));
  assert.deepEqual(contentPlan.payload.content, [
    { type: 'image_url', role: 'reference_image', image_url: { url: urls.get(aImg1.id) } },
    { type: 'image_url', role: 'reference_image', image_url: { url: urls.get(aImg2.id) } },
    { type: 'video_url', role: 'reference_video', video_url: { url: urls.get(aVid1.id) } },
    { type: 'audio_url', role: 'reference_audio', audio_url: { url: urls.get(aAud1.id) } },
    { type: 'audio_url', role: 'reference_audio', audio_url: { url: urls.get(aAud2.id) } },
  ]);

  const legacyPlan = compileVideo(input, (id) => store.resolveAsset(id), { forDispatch: true, payloadShape: 'legacy' });
  assert.deepEqual(legacyPlan.payload.image_refs, [urls.get(aImg1.id), urls.get(aImg2.id)]);
  assert.deepEqual(legacyPlan.payload.video_refs, [urls.get(aVid1.id)]);
  assert.deepEqual(legacyPlan.payload.audio_refs, [urls.get(aAud1.id), urls.get(aAud2.id)]);
  assert.equal(legacyPlan.payload.content, undefined);
});

test('Stage 3 (Test 2): definitive HTTP 400 releases internal hold once; ambiguous 502/timeout holds funds across restart until Admin reconcile', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ds-stage3-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const keyPools = createEncryptedKeyPools({ file: join(root, 'keys.enc.json'), key: randomBytes(32) });
  await keyPools.add({ group: 'video', provider: 'hubmodel', label: 'Mock Hub', secret: FAKE_SECRET });
  const ledger = openCredits(join(root, 'credits.sqlite'));
  t.after(() => ledger.close());
  ledger.fund({ kind: 'allocation', owner: 'local-admin', amount: 50000, reference: 'local test budget' });

  let mode = 'reject_400';
  let postCount = 0;
  const mockFetch = async (url, opts) => {
    if (String(url).endsWith('/v1/models')) return Response.json({ data: [{ id: MODEL_S }, { id: ROUTE3 }] });
    if (opts.method === 'POST') {
      postCount++;
      if (mode === 'reject_400_prompt_limit') {
        return Response.json(
          { error: { type: 'invalid_request_error', code: 'upstream_error', message: '当前视频模型提示词最多 8000 个字符，完整提示词为 11054 个字符。系统不会自动截断，请精简当前输入、连线内容或技能上下文后重试' } },
          { status: 400 },
        );
      }
      return Response.json({ error: { message: 'upstream gateway timeout' } }, { status: 502 });
    }
    throw new Error('UNEXPECTED_GET');
  };

  const makeEngine = () => createVideoEngine({
    root: join(root, 'jobs'),
    keyPool: keyPools,
    creditLedger: ledger,
    managed: true,
    enabled: true,
    capabilityVerified: true,
    channelFetch: mockFetch,
    catalogFetch: mockFetch,
  });

  let engine = makeEngine();
  await engine.init();
  await engine.configure({ provider: 'hubmodel', mode: 'manual', manual: 'hubmodel', limit: 2, priority: 1, enabled: true, quote: 4799, credit: 20000, revision: 0 });

  // 1. Verified Hubmodel prompt-limit HTTP 400 (type=invalid_request_error, code=upstream_error, actual 11054 > max 8000, no Task ID) -> failed + release hold ONCE
  mode = 'reject_400_prompt_limit';
  const in1 = { model: ROUTE3, mode: 'text_to_video', prompt: 'p'.repeat(11054), ratio: '9:16', resolution: '720p', duration: 5, assets: [] };
  const j1 = await engine.submit({ input: in1, consent: 'I_ACCEPT_PROVIDER_CHARGES', actionId: 'act-definitive-400' });
  await engine.pump();
  const after1 = engine.job(j1.id);
  assert.equal(after1.status, 'failed');
  assert.equal(after1.errorCode, 'VIDEO_PROMPT_TOO_LONG');
  assert.equal(after1.httpStatus, 400);
  assert.equal(after1.providerTaskId, null);
  assert.equal(engine.control().unknown.length, 0);
  assert.equal(ledger.balance('local-admin').available, 50000);
  assert.equal(engine.control().routes[0].credit, 20000);
  assert.equal(postCount, 1);

  // 2. Ambiguous HTTP 502 -> submission_unknown, hold retained, no auto-retry across restart, Admin reconcile releases once
  mode = 'ambiguous_502';
  const in2 = { model: MODEL_S, mode: 'text_to_video', prompt: 'Prompt uji 502 ambigu', ratio: '9:16', resolution: '720p', duration: 5, assets: [] };
  const j2 = await engine.submit({ input: in2, consent: 'I_ACCEPT_PROVIDER_CHARGES', actionId: 'act-ambiguous-502' });
  // Duplicate click with same actionId returns same job, no second POST
  const j2Dup = await engine.submit({ input: in2, consent: 'I_ACCEPT_PROVIDER_CHARGES', actionId: 'act-ambiguous-502' });
  assert.equal(j2Dup.id, j2.id);
  await engine.pump();
  assert.equal(engine.job(j2.id).status, 'submission_unknown');
  assert.equal(engine.control().unknown.length, 1);
  assert.equal(ledger.balance('local-admin').available, 50000 - 4799);
  assert.equal(postCount, 2);

  // Restart engine: must stay submission_unknown and NEVER auto-retry POST
  await engine.close();
  engine = makeEngine();
  await engine.init();
  await engine.pump();
  assert.equal(engine.job(j2.id).status, 'submission_unknown');
  assert.equal(postCount, 2);

  // Admin reconciles as confirmed_not_created -> releases hold once
  const rec = await engine.reconcile({ id: j2.id, outcome: 'confirmed_not_created' });
  assert.equal(rec.status, 'failed');
  assert.equal(rec.errorCode, 'VIDEO_NOT_CREATED');
  assert.equal(ledger.balance('local-admin').available, 50000);
  assert.equal(engine.control().unknown.length, 0);
  await engine.close();
});

test('Stage 3 QC guard: generic 400/422, conflicting task ID, and mismatched length stay submission_unknown with hold retained', async (t) => {
  const cases = [
    { name: 'generic 400', status: 400, body: { error: { type: 'invalid_request_error', code: 'bad_param', message: 'invalid parameter' } } },
    { name: 'generic 422', status: 422, body: { error: { type: 'invalid_request_error', code: 'upstream_error', message: 'Prompt length 11054 exceeds 8000' } } },
    { name: '400 with conflicting task_id', status: 400, body: { task_id: 'task_conflict_99', error: { type: 'invalid_request_error', code: 'upstream_error', message: '当前视频模型提示词最多 8000 个字符，完整提示词为 11054 个字符。系统不会自动截断，请精简当前输入、连线内容或技能上下文后重试' } } },
    { name: '400 with conflicting nested task ID', status: 400, body: { error: { task_id: 'task_conflict_nested', type: 'invalid_request_error', code: 'upstream_error', message: '当前视频模型提示词最多 8000 个字符，完整提示词为 11054 个字符。系统不会自动截断，请精简当前输入、连线内容或技能上下文后重试' } } },
    { name: 'generic 400 with coincidental numbers', status: 400, body: { error: { type: 'invalid_request_error', code: 'upstream_error', message: 'Prompt length is valid. Delivery 11054 failed (upstream reference 8000).' } } },
    { name: '400 with mismatched actual length', status: 400, body: { error: { type: 'invalid_request_error', code: 'upstream_error', message: '当前视频模型提示词最多 8000 个字符，完整提示词为 9999 个字符。系统不会自动截断，请精简当前输入、连线内容或技能上下文后重试' } } },
  ];

  for (const c of cases) {
    const root = await mkdtemp(join(tmpdir(), 'ds-qc-guard-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const keyPools = createEncryptedKeyPools({ file: join(root, 'keys.enc.json'), key: randomBytes(32) });
    await keyPools.add({ group: 'video', provider: 'hubmodel', label: 'Mock Hub', secret: FAKE_SECRET });
    const ledger = openCredits(join(root, 'credits.sqlite'));
    t.after(() => ledger.close());
    ledger.fund({ kind: 'allocation', owner: 'local-admin', amount: 50000, reference: c.name });

    let posts = 0;
    const mockFetch = async (url, opts) => {
      if (String(url).endsWith('/v1/models')) return Response.json({ data: [{ id: ROUTE3 }] });
      if (opts.method === 'POST') { posts++; return Response.json(c.body, { status: c.status }); }
      throw new Error('UNEXPECTED_GET');
    };
    const engine = createVideoEngine({
      root: join(root, 'jobs'),
      keyPool: keyPools,
      creditLedger: ledger,
      managed: true,
      enabled: true,
      capabilityVerified: true,
      channelFetch: mockFetch,
      catalogFetch: mockFetch,
    });
    await engine.init();
    t.after(() => engine.close());
    await engine.configure({ provider: 'hubmodel', mode: 'manual', manual: 'hubmodel', limit: 1, priority: 1, enabled: true, quote: 4799, credit: 20000, revision: 0 });

    const j = await engine.submit({
      input: { model: ROUTE3, mode: 'text_to_video', prompt: 'q'.repeat(11054), ratio: '9:16', resolution: '720p', duration: 5, assets: [] },
      consent: 'I_ACCEPT_PROVIDER_CHARGES',
      actionId: 'act-' + c.name.replace(/[^a-z0-9]/gi, '').padEnd(16, '0'),
    });
    await engine.pump();
    assert.equal(engine.job(j.id).status, 'submission_unknown', c.name);
    assert.equal(engine.control().unknown.length, 1, c.name);
    assert.equal(ledger.balance('local-admin').available, 50000 - 4799, c.name);
    assert.equal(engine.control().routes[0].credit, 20000 - 4799, c.name);
    assert.equal(posts, 1, c.name);
  }
});

test('Stage 3 QC guard: crash between persisting terminal failed decision and ledger release recovers idempotently on restart', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ds-qc-crash-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const keyPools = createEncryptedKeyPools({ file: join(root, 'keys.enc.json'), key: randomBytes(32) });
  await keyPools.add({ group: 'video', provider: 'hubmodel', label: 'Mock Hub', secret: FAKE_SECRET });
  const ledger = openCredits(join(root, 'credits.sqlite'));
  t.after(() => ledger.close());
  ledger.fund({ kind: 'allocation', owner: 'local-admin', amount: 50000, reference: 'crash recovery test' });

  let posts = 0;
  const mockFetch = async (url, opts) => {
    if (String(url).endsWith('/v1/models')) return Response.json({ data: [{ id: ROUTE3 }] });
    if (opts.method === 'POST') {
      posts++;
      return Response.json(
        { error: { type: 'invalid_request_error', code: 'upstream_error', message: '当前视频模型提示词最多 8000 个字符，完整提示词为 11054 个字符。系统不会自动截断，请精简当前输入、连线内容或技能上下文后重试' } },
        { status: 400 },
      );
    }
    throw new Error('UNEXPECTED_GET');
  };

  // Wrapper that simulates a crash right after terminal failed decision is persisted, BEFORE ledger.release executes
  let failReleaseOnce = true;
  let releaseCalls = 0;
  const crashingLedger = {
    canSend: (id) => ledger.canSend(id),
    hold: (...args) => ledger.hold(...args),
    settle: (x) => ledger.settle(x),
    lotForOwner: (o, p) => ledger.lotForOwner(o, p),
    balance: (o) => ledger.balance(o),
    release(id) {
      releaseCalls++;
      if (failReleaseOnce) {
        failReleaseOnce = false;
        throw new Error('SIMULATED_CRASH_BEFORE_LEDGER_RELEASE');
      }
      return ledger.release(id);
    },
  };

  const makeEngine = (activeLedger) => createVideoEngine({
    root: join(root, 'jobs'),
    keyPool: keyPools,
    creditLedger: activeLedger,
    managed: true,
    enabled: true,
    capabilityVerified: true,
    channelFetch: mockFetch,
    catalogFetch: mockFetch,
  });

  let engine = makeEngine(crashingLedger);
  await engine.init();
  await engine.configure({ provider: 'hubmodel', mode: 'manual', manual: 'hubmodel', limit: 1, priority: 1, enabled: true, quote: 4799, credit: 20000, revision: 0 });

  const j = await engine.submit({
    input: { model: ROUTE3, mode: 'text_to_video', prompt: 'z'.repeat(11054), ratio: '9:16', resolution: '720p', duration: 5, assets: [] },
    consent: 'I_ACCEPT_PROVIDER_CHARGES',
    actionId: 'act-crash-between-save-release',
  });
  await assert.rejects(() => engine.pump(), /SIMULATED_CRASH_BEFORE_LEDGER_RELEASE/);
  // Terminal failed decision IS already persisted, route credit released, ledger hold still pending
  assert.equal(engine.job(j.id).status, 'failed');
  assert.equal(engine.job(j.id).errorCode, 'VIDEO_PROMPT_TOO_LONG');
  assert.equal(ledger.balance('local-admin').available, 50000 - 4799);
  assert.equal(posts, 1);
  await engine.close();

  // Restart #1: init() recovers pending ledger release idempotently, zero new POSTs
  engine = makeEngine(crashingLedger);
  await engine.init();
  await engine.pump();
  assert.equal(engine.job(j.id).status, 'failed');
  assert.equal(ledger.balance('local-admin').available, 50000);
  assert.equal(posts, 1);
  assert.equal(releaseCalls, 2);
  await engine.close();

  // Restart #2: idempotent no-op (no further release calls, balance unchanged, zero new POSTs)
  engine = makeEngine(crashingLedger);
  await engine.init();
  assert.equal(ledger.balance('local-admin').available, 50000);
  assert.equal(posts, 1);
  assert.equal(releaseCalls, 2);
  await engine.close();
});

test('Stage 4 (Test 1): stalled MP4 stream hits idle timeout cleanly and retry only GETs same Task ID (never re-POSTs)', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ds-stage4-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const keyPools = createEncryptedKeyPools({ file: join(root, 'keys.enc.json'), key: randomBytes(32) });
  await keyPools.add({ group: 'video', provider: 'hubmodel', label: 'Mock Hub', secret: FAKE_SECRET });
  const mp4 = await readFile(new URL('../../../fixtures/fixture-video.mp4', import.meta.url));

  let postCount = 0;
  let statusPolls = 0;
  let downloadAttempts = 0;
  const resultUrl = 'https://cdn-stg.example/output-test1.mp4';

  const mockFetch = async (url, opts) => {
    if (String(url).endsWith('/v1/models')) return Response.json({ data: [{ id: MODEL_S }] });
    if (opts.method === 'POST') {
      postCount++;
      return Response.json({ task_id: 'task_test1_stream' }, { status: 202 });
    }
    if (String(url).includes('/v1/video/generations/task_test1_stream')) {
      statusPolls++;
      if (statusPolls === 1) return Response.json({ status: 'processing', progress: 30 });
      return Response.json({ status: 'completed', url: resultUrl });
    }
    if (url === resultUrl) {
      downloadAttempts++;
      if (downloadAttempts === 1) {
        // Stalled single stream: sends 0 bytes and hangs past idleTimeoutMs
        const stalled = new ReadableStream({ start() {} });
        return new Response(stalled, { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': String(mp4.length) } });
      }
      return new Response(mp4, { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': String(mp4.length) } });
    }
    throw new Error('UNEXPECTED_URL: ' + url);
  };

  const engine = createVideoEngine({
    root: join(root, 'jobs'),
    keyPool: keyPools,
    managed: true,
    enabled: true,
    capabilityVerified: true,
    channelFetch: mockFetch,
    catalogFetch: mockFetch,
    channelMediaHosts: { hubmodel: ['cdn-stg.example'] },
    downloadIdleTimeoutMs: 80,
    downloadTotalTimeoutMs: 5000,
  });
  await engine.init();
  t.after(() => engine.close());
  await engine.configure({ provider: 'hubmodel', mode: 'manual', manual: 'hubmodel', limit: 1, priority: 1, enabled: true, quote: 4799, credit: 20000, revision: 0 });

  const input = { model: MODEL_S, mode: 'text_to_video', prompt: 'Test 1 stream recovery', ratio: '9:16', resolution: '720p', duration: 5, assets: [] };
  const j = await engine.submit({ input, consent: 'I_ACCEPT_PROVIDER_CHARGES', actionId: 'act-stage4-stream' });
  await engine.pump();
  assert.equal(postCount, 1);

  // Poll 1: 30% progress
  const p1 = await engine.check(j.id);
  assert.equal(p1.status, 'running');
  assert.equal(p1.progress, 30);

  // Poll 2: provider succeeded -> download stalls -> idle timeout -> download_pending (stageLabel distinguishes render done vs MP4 ready)
  const p2 = await engine.check(j.id);
  assert.equal(p2.status, 'download_pending');
  assert.equal(p2.stageLabel, 'render_completed_downloading');
  assert.equal(p2.progress, 100);
  assert.equal(p2.errorCode, 'VIDEO_DOWNLOAD_IDLE_TIMEOUT');
  assert.equal(postCount, 1);

  // Poll 3: retry GET same task ID -> MP4 downloads, validated by ffprobe -> ready (media_ready), still ONLY 1 POST!
  const p3 = await engine.check(j.id);
  assert.equal(p3.status, 'ready');
  assert.equal(p3.stageLabel, 'media_ready');
  assert.equal(p3.downloadBytes, mp4.length);
  assert.equal(p3.mediaBytes, mp4.length);
  assert.equal(p3.mediaSha256, createHash('sha256').update(mp4).digest('hex'));
  assert.equal(postCount, 1);
  assert.equal(downloadAttempts, 2);
});
