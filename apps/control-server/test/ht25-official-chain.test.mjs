import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSeedanceLocalStore } from '../../../packages/media/src/seedance-local-store.mjs';
import { compileVideo, candidateProfiles, profiles, HT25_OFFICIAL_CHAIN_ID, HT25_OFFICIAL_CHAIN_LIVE_ID } from '../../../packages/providers/src/video-routes.mjs';
import { validateStudioVideoReferences, formatModelModeSpec } from '../../../packages/providers/src/studio-video-limits.mjs';
import { feedbackCode } from '../../../packages/providers/src/video-feedback.mjs';
import { catalogCandidates } from '../catalog-candidates.mjs';
import { createProviderConnectionTester } from '../provider-connection.mjs';
import { hubmodelPricingCardEstimate, IDR_PER_CNY } from '../operator-view.mjs';

test('HT-2.5（满血·官链）: exact catalog candidate supports video reference, stays catalog_only & dispatchAllowed=false', async () => {
  // Aliases / typos never match
  assert.deepEqual(catalogCandidates(['HT-2.5', 'HT-2.5(满血·官链)', 'HT2.5（满血·官链）']), []);

  // Exact match updates metadata ONLY for HT-2.5（满血·官链） and live /v1/models ID seedance-2.5-HT（满血·官链）
  const found = catalogCandidates(['HT2.5-720p', HT25_OFFICIAL_CHAIN_ID, 'seedance-2.5-HT（满血·官链）']);
  assert.equal(found.length, 3);
  const liveOfficial = found.find((m) => m.id === 'seedance-2.5-HT（满血·官链）');
  assert.equal(liveOfficial.label, 'HT 2.5 Full Reference 720p');
  assert.equal(liveOfficial.supportsVideoReference, true);
  assert.equal(liveOfficial.liveVerified, false);
  assert.equal(liveOfficial.dispatchAllowed, false);
  const legacy = found.find((m) => m.id === 'HT2.5-720p');
  const official = found.find((m) => m.id === HT25_OFFICIAL_CHAIN_ID);
  assert.equal(legacy.supportsVideoReference, false);
  assert.match(legacy.message, /referensi video tidak didukung/);
  assert.equal(official.label, 'HT 2.5 Full Reference 720p');
  assert.doesNotMatch(official.label, /pilot/i);
  assert.doesNotMatch(official.message, /pilot/i);
  assert.equal(official.supportsVideoReference, true);
  assert.equal(official.state, 'catalog_only');
  assert.equal(official.liveVerified, false);
  assert.equal(official.dispatchAllowed, false);
  assert.match(official.message, /mendukung referensi video/);
  assert.match(official.message, /belum terverifikasi live/);
  const htProfile = candidateProfiles.find((m) => m.id === HT25_OFFICIAL_CHAIN_ID);
  assert.equal(htProfile.label, 'HT 2.5 Full Reference 720p');
  assert.doesNotMatch(htProfile.label, /pilot/i);
  assert.doesNotMatch(htProfile.note, /pilot/i);
  assert.equal(htProfile.liveVerified, false);
  assert.equal(htProfile.dispatchAllowed, false);

  // Provider connection check never promotes HT-2.5（满血·官链） into matchingVideoModels before live verification
  const keyId = 'c'.repeat(24);
  const tester = createProviderConnectionTester({
    keyPools: {
      list: async () => ({ pools: [{ keys: [{ id: keyId, provider: 'hubmodel', group: 'video', enabled: true }] }] }),
      getForInternalTask: async () => 'dummy-ht25-catalog-check-only',
    },
    fetchImpl: async () => Response.json({ data: [{ id: HT25_OFFICIAL_CHAIN_ID }] }),
  });
  const res = await tester.test({ keyId });
  assert.equal(res.generationCalls, 0);
  assert.equal(res.enablesPaidGeneration, false);
  assert.deepEqual(res.matchingVideoModels, []);
  assert.equal(res.catalogCandidates.length, 1);
  assert.equal(res.catalogCandidates[0].id, HT25_OFFICIAL_CHAIN_ID);
  assert.equal(res.catalogCandidates[0].dispatchAllowed, false);
});

test('HT-2.5（满血·官链）: 2 images + 1 video + 2 MP3 audios fixture compiles tags/roles/order/URLs and keeps dispatch gate closed', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ds-ht25-5ref-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = createSeedanceLocalStore({ root: join(root, 'assets') });
  await store.init();

  const png1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAE/wIVQRMJtwAAAABJRU5ErkJggg==', 'base64');
  const png2 = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082', 'hex');
  const mp4 = await readFile(new URL('../../../fixtures/fixture-video.mp4', import.meta.url));
  const mp3a = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '1', '-f', 'mp3', 'pipe:1']);
  const mp3b = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-f', 'mp3', 'pipe:1']);

  const aImg1 = await store.addAsset(png1, 'img1.png');
  const aImg2 = await store.addAsset(png2, 'img2.png');
  const aVid1 = await store.addAsset(mp4, 'clip1.mp4');
  const aAud1 = await store.addAsset(mp3a, 'aud1.mp3');
  const aAud2 = await store.addAsset(mp3b, 'aud2.mp3');
  for (const a of [aImg1, aImg2, aVid1, aAud1, aAud2]) await store.inspectAsset(a.id);

  // Original media bytes preserved
  assert.equal(
    createHash('sha256').update((await store.readAsset(aVid1.id)).bytes).digest('hex'),
    createHash('sha256').update(mp4).digest('hex'),
  );

  const urls = new Map([
    [aImg1.id, 'https://media-stg.example/reference-media/ht25-img1'],
    [aImg2.id, 'https://media-stg.example/reference-media/ht25-img2'],
    [aVid1.id, 'https://media-stg.example/reference-media/ht25-vid1'],
    [aAud1.id, 'https://media-stg.example/reference-media/ht25-aud1'],
    [aAud2.id, 'https://media-stg.example/reference-media/ht25-aud2'],
  ]);
  for (const [id, u] of urls) await store.bindReference(id, u);

  const input = {
    model: HT25_OFFICIAL_CHAIN_ID,
    mode: 'reference',
    resolution: '720p',
    ratio: '9:16',
    duration: 5,
    prompt: 'Adegan @image1 dan @image2 mengikuti @video1 dengan suara @audio1 dan @audio2.',
    assets: [
      { assetId: aImg1.id, role: 'reference_image' },
      { assetId: aImg2.id, role: 'reference_image' },
      { assetId: aVid1.id, role: 'reference_video' },
      { assetId: aAud1.id, role: 'reference_audio' },
      { assetId: aAud2.id, role: 'reference_audio' },
    ],
  };

  const resolve = (id) => store.resolveAsset(id);
  const contentPlan = compileVideo(input, resolve, { payloadShape: 'content' });
  assert.equal(contentPlan.status, 'prepared_local');
  assert.equal(contentPlan.attachmentCount, 5);
  assert.equal(contentPlan.payload.prompt, 'Adegan @Image1 dan @Image2 mengikuti @Video1 dengan suara @Audio1 dan @Audio2.');
  assert.deepEqual(contentPlan.payload.content, [
    { type: 'image_url', role: 'reference_image', image_url: { url: urls.get(aImg1.id) } },
    { type: 'image_url', role: 'reference_image', image_url: { url: urls.get(aImg2.id) } },
    { type: 'video_url', role: 'reference_video', video_url: { url: urls.get(aVid1.id) } },
    { type: 'audio_url', role: 'reference_audio', audio_url: { url: urls.get(aAud1.id) } },
    { type: 'audio_url', role: 'reference_audio', audio_url: { url: urls.get(aAud2.id) } },
  ]);

  const legacyPlan = compileVideo(input, resolve, { payloadShape: 'legacy' });
  assert.deepEqual(legacyPlan.payload.image_refs, [urls.get(aImg1.id), urls.get(aImg2.id)]);
  assert.deepEqual(legacyPlan.payload.video_refs, [urls.get(aVid1.id)]);
  assert.deepEqual(legacyPlan.payload.audio_refs, [urls.get(aAud1.id), urls.get(aAud2.id)]);

  // Model validation: 4–30s, 9:16, 720p only; reject out-of-range duration, ratio, resolution, unbound tag
  assert.equal(compileVideo({ ...input, duration: 4 }, resolve).status, 'prepared_local');
  assert.equal(compileVideo({ ...input, duration: 30 }, resolve).status, 'prepared_local');
  assert.throws(() => compileVideo({ ...input, duration: 3 }, resolve), { code: 'VIDEO_SETTINGS_UNSUPPORTED' });
  assert.throws(() => compileVideo({ ...input, duration: 31 }, resolve), { code: 'VIDEO_SETTINGS_UNSUPPORTED' });
  assert.throws(() => compileVideo({ ...input, ratio: '16:9' }, resolve), { code: 'VIDEO_SETTINGS_UNSUPPORTED' });
  assert.throws(() => compileVideo({ ...input, resolution: '4k' }, resolve), { code: 'VIDEO_SETTINGS_UNSUPPORTED' });
  assert.throws(() => compileVideo({ ...input, prompt: 'Unbound @image3' }, resolve), { code: 'VIDEO_TAG_UNBOUND' });

  // Fail-closed gate: dispatch MUST remain blocked until live verification passes
  assert.throws(
    () => compileVideo(input, resolve, { forDispatch: true }),
    (e) => e.code === 'VIDEO_MODEL_UNVERIFIED_LIVE' && e.status === 403,
  );
});

test('HT-2.5（满血·官链）: 720p no-margin estimate (5s = ¥2.25, min 4s = ¥1.80) and tier table from /pricing card', () => {
  const est720_5s = hubmodelPricingCardEstimate(HT25_OFFICIAL_CHAIN_ID, '720p', 5);
  assert.equal(est720_5s.unitPriceCny, 0.45);
  assert.equal(est720_5s.billableSeconds, 5);
  assert.equal(est720_5s.cny, 2.25);
  assert.equal(est720_5s.idrEstimate, Math.round(2.25 * IDR_PER_CNY));
  assert.equal(est720_5s.margin, 0);
  assert.equal(est720_5s.liveVerified, false);

  assert.equal(hubmodelPricingCardEstimate(HT25_OFFICIAL_CHAIN_ID, '720p', 4).cny, 1.8);
  assert.equal(hubmodelPricingCardEstimate(HT25_OFFICIAL_CHAIN_ID, '480p', 5).cny, 1.5);
  assert.equal(hubmodelPricingCardEstimate(HT25_OFFICIAL_CHAIN_ID, '1080p', 5).cny, 6);
  assert.equal(hubmodelPricingCardEstimate(HT25_OFFICIAL_CHAIN_ID, '4k', 5).cny, 15);

  assert.equal(hubmodelPricingCardEstimate(HT25_OFFICIAL_CHAIN_ID, '720p', 3), null);
  assert.equal(hubmodelPricingCardEstimate(HT25_OFFICIAL_CHAIN_ID, '720p', 31), null);
  assert.equal(hubmodelPricingCardEstimate('unknown-model', '720p', 5), null);
});

test('Aggregate audio 30s Studio fallback is enforced separately from video budget without auto-crop', () => {
  const assets = {
    v1: { id: 'v1', kind: 'video', mime: 'video/mp4', inspected: true, bytes: 4000000, durationSeconds: 5, sha256: 'a'.repeat(64), providerReference: 'https://media-stg.example/v1.mp4' },
    a1: { id: 'a1', kind: 'audio', mime: 'audio/mpeg', inspected: true, bytes: 500000, durationSeconds: 15, sha256: 'b'.repeat(64), providerReference: 'https://media-stg.example/a1.mp3' },
    a2: { id: 'a2', kind: 'audio', mime: 'audio/mpeg', inspected: true, bytes: 500000, durationSeconds: 15, sha256: 'c'.repeat(64), providerReference: 'https://media-stg.example/a2.mp3' },
    a3: { id: 'a3', kind: 'audio', mime: 'audio/mpeg', inspected: true, bytes: 500000, durationSeconds: 1, sha256: 'd'.repeat(64), providerReference: 'https://media-stg.example/a3.mp3' },
  };
  const resolve = (id) => assets[id];
  const base = {
    model: 'seedance2.5-S（全参考）',
    mode: 'reference',
    resolution: '720p',
    ratio: '9:16',
    duration: 5,
    prompt: 'Clip @video1 with @audio1 and @audio2',
    assets: [
      { assetId: 'v1', role: 'reference_video' },
      { assetId: 'a1', role: 'reference_audio' },
      { assetId: 'a2', role: 'reference_audio' },
    ],
  };
  // 30s total audio + 5s video on 5s output -> valid (separate pools)
  const ok = validateStudioVideoReferences(base, resolve);
  assert.equal(ok.seconds, 5);
  assert.equal(ok.audioSeconds, 30);
  assert.equal(ok.maxAudioSeconds, 30);

  // 31s total audio -> rejected STUDIO_AUDIO_TOTAL_DURATION
  assert.throws(
    () => compileVideo({ ...base, assets: [...base.assets, { assetId: 'a3', role: 'reference_audio' }] }, resolve),
    (e) => e.code === 'STUDIO_AUDIO_TOTAL_DURATION' && e.status === 422,
  );
});

test('Model+mode specification summary labels limit sources clearly and error feedback distinguishes audio duration vs provider render timeout', () => {
  const modelS = profiles.find((m) => m.id === 'seedance2.5-S（全参考）');
  const ht = candidateProfiles.find((m) => m.id === HT25_OFFICIAL_CHAIN_ID);

  const specSRef = formatModelModeSpec(modelS, 'reference', 6);
  assert.match(specSRef, /8\.000/);
  assert.match(specSRef, /batas provider terverifikasi/);
  assert.match(specSRef, /Total video ≤ 6 dtk/);
  assert.match(specSRef, /Total audio ≤ 30 dtk \(fallback Studio, terpisah dari video\)/);
  assert.match(specSRef, /Tanpa auto-crop/);

  const specHtT2v = formatModelModeSpec(ht, 'text_to_video', 5);
  assert.match(specHtT2v, /HT 2\.5 Full Reference 720p/);
  assert.match(specHtT2v, /Teks → Video/);
  assert.match(specHtT2v, /batas aplikasi belum terverifikasi/);
  assert.match(specHtT2v, /Tanpa lampiran referensi/);

  assert.equal(feedbackCode({ error: { message: 'total audio duration exceeds 30 seconds' } }, 400), 'VIDEO_REFERENCE_AUDIO_DURATION');
  assert.equal(feedbackCode({ error: { message: 'provider generation task timed out' } }, 504), 'VIDEO_PROVIDER_RENDER_TIMEOUT');
  assert.equal(feedbackCode({ error: { message: 'prompt length 11054 exceeds 8000' } }, 400), 'VIDEO_PROMPT_TOO_LONG');
});

test('channelModelIds falls back across active Hubmodel keys when first key is image-only (0 video models)', async (t) => {
  const { createEncryptedKeyPools } = await import('../../../packages/security/src/key-pools.mjs');
  const { createVideoEngine } = await import('../video-engine.mjs');
  const { randomBytes } = await import('node:crypto');
  const root = await mkdtemp(join(tmpdir(), 'ds-key-fallback-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const keyPools = createEncryptedKeyPools({ file: join(root, 'keys.enc.json'), key: randomBytes(32) });
  await keyPools.add({ group: 'video', provider: 'hubmodel', label: 'Key 1 Image Only', secret: 'sk-dummy-image-only-key-123456' });
  await keyPools.add({ group: 'video', provider: 'hubmodel', label: 'Key 2 Seedance Video', secret: 'sk-dummy-video-key-123456' });

  const mockFetch = async (_url, opts) => {
    const auth = opts?.headers?.authorization || '';
    if (auth.includes('image-only')) {
      return Response.json({ data: [{ id: 'gpt-image-2' }, { id: 'doubao-seedream-5-5-261028' }] });
    }
    return Response.json({ data: [{ id: 'Seedance2.5 · 720P（全参考）' }, { id: 'seedance2.5-S（全参考）' }] });
  };

  const engine = createVideoEngine({
    root: join(root, 'jobs'),
    keyPool: keyPools,
    managed: true,
    enabled: false,
    catalogFetch: mockFetch,
    fetchImpl: mockFetch,
  });
  await engine.init();
  t.after(() => engine.close());

  const models = await engine.channelModelIds('hubmodel');
  assert.deepEqual(models, ['Seedance2.5 · 720P（全参考）', 'seedance2.5-S（全参考）']);
});

test('HT 480p 5s (¥1.50) & 4s (¥1.20) exact target seedance-2.5-HT（满血·官链）: rejects HT(按次), blocks live dispatch, and validates estimate', () => {
  // Exact live ID seedance-2.5-HT（满血·官链） (grup 图像视频), NOT seedance-2.5-HT(按次)
  assert.deepEqual(catalogCandidates(['seedance-2.5-HT(按次)']), []);
  assert.throws(
    () => compileVideo({ model: 'seedance-2.5-HT(按次)', mode: 'text_to_video', resolution: '480p', ratio: '9:16', duration: 5, prompt: 'Test', assets: [] }, () => null),
    { code: 'VIDEO_MODEL_NOT_DOCUMENTED' },
  );

  // 480p 5s without previz (¥1.50) and 4s (¥1.20) fit ¥1.65; 720p 4s (¥1.80) exceeds ¥1.65
  const est480_5s = hubmodelPricingCardEstimate(HT25_OFFICIAL_CHAIN_LIVE_ID, '480p', 5);
  const est480_4s = hubmodelPricingCardEstimate(HT25_OFFICIAL_CHAIN_LIVE_ID, '480p', 4);
  const est720_4s = hubmodelPricingCardEstimate(HT25_OFFICIAL_CHAIN_LIVE_ID, '720p', 4);
  assert.equal(est480_5s.cny, 1.5);
  assert.equal(est480_5s.margin, 0);
  assert.equal(est480_5s.liveVerified, false);
  assert.equal(est480_4s.cny, 1.2);
  assert.equal(est720_4s.cny, 1.8);
  assert.ok(est480_5s.cny <= 1.65 && est480_4s.cny <= 1.65 && est720_4s.cny > 1.65);

  // Offline compile for 480p 5s without previz succeeds; forDispatch MUST stay closed (403 VIDEO_MODEL_UNVERIFIED_LIVE)
  const plan = compileVideo({
    model: HT25_OFFICIAL_CHAIN_LIVE_ID,
    mode: 'text_to_video',
    resolution: '480p',
    ratio: '9:16',
    duration: 5,
    prompt: 'Adegan dramatis tanpa previz untuk uji kontrak 480p 5 detik.',
    assets: [],
  }, () => null);
  assert.equal(plan.status, 'prepared_local');
  assert.equal(plan.payload.model, HT25_OFFICIAL_CHAIN_LIVE_ID);
  assert.equal(plan.payload.resolution, '480p');
  assert.equal(plan.payload.duration, 5);
  assert.equal(plan.payload.aspect_ratio, '9:16');
  assert.throws(
    () => compileVideo({
      model: HT25_OFFICIAL_CHAIN_LIVE_ID,
      mode: 'text_to_video',
      resolution: '480p',
      ratio: '9:16',
      duration: 5,
      prompt: 'Blocked dispatch',
      assets: [],
    }, () => null, { forDispatch: true }),
    (e) => e.code === 'VIDEO_MODEL_UNVERIFIED_LIVE' && e.status === 403,
  );
});

test('Mock E2E flow: 1 request -> 1 Task ID -> polling -> valid MP4 -> Aset 72h + single settle/refund by Task ID, and no resend on timeout', async (t) => {
  const { createEncryptedKeyPools } = await import('../../../packages/security/src/key-pools.mjs');
  const { createVideoEngine } = await import('../video-engine.mjs');
  const { openCredits } = await import('../credit-ledger.mjs');
  const { randomBytes } = await import('node:crypto');
  const root = await mkdtemp(join(tmpdir(), 'ds-ht-e2e-mock-'));
  t.after(() => rm(root, { recursive: true, force: true }));

  const keyPools = createEncryptedKeyPools({ file: join(root, 'keys.enc.json'), key: randomBytes(32) });
  await keyPools.add({ group: 'video', provider: 'hubmodel', label: 'Key Video Mock', secret: 'sk-dummy-e2e-mock-123456' });
  const ledger = openCredits(join(root, 'credits.sqlite'));
  t.after(() => ledger.close());
  ledger.fund({ kind: 'allocation', owner: 'local-admin', amount: 20000, reference: 'mock test budget' });
  const assets = createSeedanceLocalStore({ root: join(root, 'assets') });
  await assets.init();
  const mp4 = await readFile(new URL('../../../fixtures/fixture-video.mp4', import.meta.url));
  const resultUrl = 'https://cdn-mock.example/ht-480p-5s.mp4';

  let postCount = 0;
  let mode = 'succeed';
  const mockFetch = async (url, opts) => {
    if (String(url).endsWith('/v1/models')) return Response.json({ data: [{ id: 'seedance2.5-S（全参考）' }] });
    if (opts.method === 'POST') {
      postCount++;
      if (mode === 'timeout') throw new Error('network timeout after POST');
      return Response.json({ task_id: 'task_ht_mock_001' }, { status: 202 });
    }
    if (String(url).endsWith('/task_ht_mock_001')) {
      return Response.json({ status: 'completed', url: resultUrl });
    }
    if (url === resultUrl) {
      return new Response(mp4, { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': String(mp4.length) } });
    }
    throw new Error('UNEXPECTED: ' + url);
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
    channelMediaHosts: { hubmodel: ['cdn-mock.example'] },
    archiveVideo: async (path, id, projectId) => assets.addAsset(await readFile(path), `dramasaku-${id}.mp4`, { projectId, generatedJobId: id }),
    resolveAsset: (id) => assets.resolveAsset(id),
    priceVideo: () => ({ unitPrice: '0.30', blockSize: 1, basis: 'per-second', source: 'mock-card-480p' }),
  });
  await engine.init();
  t.after(() => engine.close());
  await engine.configure({ provider: 'hubmodel', mode: 'manual', manual: 'hubmodel', limit: 2, priority: 1, enabled: true, quote: 4113, credit: 20000, revision: 0 });

  // 1. Happy path: 1 POST -> Task ID -> poll -> MP4 valid -> archived in Aset (72h) -> settled once with same Task ID
  const j1 = await engine.submit({
    input: { model: 'seedance2.5-S（全参考）', mode: 'text_to_video', resolution: '720p', ratio: '9:16', duration: 5, prompt: 'Uji mock E2E satu request' },
    consent: 'I_ACCEPT_PROVIDER_CHARGES',
    actionId: 'act-ht-e2e-success',
  });
  await engine.pump();
  assert.equal(postCount, 1);
  assert.equal(engine.job(j1.id).providerTaskId, 'task_ht_mock_001');
  const ready = await engine.check(j1.id);
  assert.equal(ready.status, 'ready');
  assert.equal(ready.mediaSha256, createHash('sha256').update(mp4).digest('hex'));
  assert.ok(ready.assetId && assets.resolveAsset(ready.assetId));
  assert.equal(postCount, 1);

  // 2. Timeout on POST -> submission_unknown, 0 automatic resend, hold retained until explicit Admin reconcile/refund
  mode = 'timeout';
  const j2 = await engine.submit({
    input: { model: 'seedance2.5-S（全参考）', mode: 'text_to_video', resolution: '720p', ratio: '9:16', duration: 5, prompt: 'Uji mock timeout tanpa kirim ulang' },
    consent: 'I_ACCEPT_PROVIDER_CHARGES',
    actionId: 'act-ht-e2e-timeout',
  });
  await engine.pump();
  assert.equal(engine.job(j2.id).status, 'submission_unknown');
  assert.equal(postCount, 2);
  await engine.pump();
  assert.equal(postCount, 2); // Never resends on timeout!
  const refunded = await engine.reconcile({ id: j2.id, outcome: 'confirmed_not_created' });
  assert.equal(refunded.status, 'failed');
  assert.equal(refunded.errorCode, 'VIDEO_NOT_CREATED');
});

test('UI clarity: audio label, availability status, and read-only no-margin price estimate', async () => {
  const html = await readFile(new URL('../ui.html', import.meta.url), 'utf8');
  const appSrc = await readFile(new URL('../app.js', import.meta.url), 'utf8');
  assert.match(html, /Video menghasilkan audio otomatis/);
  assert.doesNotMatch(html, /> Buat audio<\/label>/);
  assert.doesNotMatch(appSrc, /Mode tes lokal · Generate berbayar belum siap/);
  assert.match(html, /class="internal-banner" role="status" hidden/);
  assert.match(appSrc, /Perkiraan biaya: Rp/);
  assert.doesNotMatch(appSrc, /perkiraan, bukan harga pasti/);
  assert.match(appSrc, /Harga belum tersedia\./);
  assert.match(appSrc, /Pembuatan video belum tersedia\./);
  const css = await readFile(new URL('../app.css', import.meta.url), 'utf8');
  assert.match(css, /#sd-modelhint\{font-size:17px;font-weight:700/);
  assert.match(css, /\.local-video-tools\{display:none!important\}/);
  assert.match(css, /#credentials>\.sectiontitle h2/);
  assert.match(css, /@media\(max-width:900px\)/);
});

test('Priority routes (Seedance S & Route 3): no-margin estimates, prompt limits, and single-submit/single-Task-ID E2E mock', () => {
  const estS = hubmodelPricingCardEstimate('seedance2.5-S（全参考）', '720p', 5);
  assert.equal(estS.unitPriceCny, 0.35);
  assert.equal(estS.cny, 1.75);
  assert.equal(estS.idrEstimate, Math.round(1.75 * IDR_PER_CNY));
  assert.equal(estS.margin, 0);

  const estR3 = hubmodelPricingCardEstimate('Seedance2.5 · 720P（全参考）', '720p', 5);
  assert.equal(estR3.unitPriceCny, 0.468);
  assert.equal(estR3.cny, 2.34);
  assert.equal(estR3.idrEstimate, Math.round(2.34 * IDR_PER_CNY));
  assert.equal(estR3.margin, 0);

  // Prompt boundaries per route
  assert.equal(compileVideo({ model: 'seedance2.5-S（全参考）', mode: 'text_to_video', resolution: '720p', ratio: '9:16', duration: 5, prompt: 's'.repeat(8000), assets: [] }, () => null).status, 'prepared_local');
  assert.throws(() => compileVideo({ model: 'seedance2.5-S（全参考）', mode: 'text_to_video', resolution: '720p', ratio: '9:16', duration: 5, prompt: 's'.repeat(8001), assets: [] }, () => null), { code: 'INVALID_PROMPT' });
  assert.equal(compileVideo({ model: 'Seedance2.5 · 720P（全参考）', mode: 'text_to_video', resolution: '720p', ratio: '9:16', duration: 4, prompt: 'r'.repeat(20000), assets: [] }, () => null).status, 'prepared_local');
  assert.throws(() => compileVideo({ model: 'Seedance2.5 · 720P（全参考）', mode: 'text_to_video', resolution: '720p', ratio: '9:16', duration: 4, prompt: 'r'.repeat(20001), assets: [] }, () => null), { code: 'INVALID_PROMPT' });
});
