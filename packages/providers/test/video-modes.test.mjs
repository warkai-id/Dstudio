import test from 'node:test';
import assert from 'node:assert/strict';
import {videoCatalog,validateProviderReference} from '../src/video-plan.mjs';
import {profiles,compileVideo,normalizeProviderPromptTags,channelAdapter,validateShanghaiCosUrl,QD_KLING45_480_888API_ID,QD_B_KLING45_888API_ID,QK_MAGI2_888API_ID,SUBMIT_TIMEOUT_MS,JM_SUBMIT_TIMEOUT_MS,POLL_TIMEOUT_MS,resolveSubmitTimeoutMs} from '../src/video-routes.mjs';
const assets={
 a:{id:'a',kind:'image',sha256:'1'.repeat(64),width:600,height:600,providerReference:'https://cdn.example.com/start.png'},
 b:{id:'b',kind:'image',sha256:'2'.repeat(64),width:600,height:600,providerReference:'https://cdn.example.com/end.png'},
 v:{id:'v',kind:'video',inspected:true,bytes:1000,sha256:'3'.repeat(64),width:480,height:854,durationSeconds:4,fps:24,providerReference:'https://cdn.example.com/motion.mp4'},
 a1:{id:'a1',kind:'audio',mime:'audio/mpeg',sha256:'4'.repeat(64),durationSeconds:4,providerReference:'https://cdn.example.com/sound.mp3'}
};
function request(model,mode){return {model:model.id,mode,prompt:'A camera slowly follows the subject.',ratio:model.ratioOptions[0],resolution:model.resolutions[0],duration:Math.max(5,model.minDuration),assets:mode==='text_to_video'?[]:[{assetId:'a',role:'reference_image'}]};}
for(const model of profiles.filter(m=>m.provider==='hubmodel'))for(const mode of model.modes)test(`Hubmodel contract: ${model.id} / ${mode}`,async()=>{
 const input=request(model,mode),plan=compileVideo(input,id=>assets[id],{forDispatch:true}),sent=[];
 const a=channelAdapter('hubmodel','dummy-no-real-key-123',async(url,opts)=>{sent.push({url,...opts});return Response.json({task_id:'contract-task-00001'});});
 await a.submit(plan);assert.equal(sent.length,1);assert.equal(sent[0].url,'https://huatianli.cc/v1/video/generations');assert.equal(sent[0].redirect,'manual');
 assert.equal(sent[0].headers.authorization,'Bearer dummy-no-real-key-123');
 const body=JSON.parse(sent[0].body);assert.equal(body.model,model.id);assert.equal(body.prompt,input.prompt);assert.ok(!JSON.stringify(body).includes('dummy-no-real-key'));
 assert.ok(!('seconds' in body));assert.equal(body.duration,input.duration);assert.equal(body.aspect_ratio,input.ratio);if(model.id==='Seedance2.5 · 720P（全参考）')assert.equal(body.resolution,undefined);else assert.equal(body.resolution,input.resolution);
 assert.ok(!Object.keys(body).some(k=>k.endsWith('_refs')));
 if(mode==='reference'){assert.deepEqual(body.content.map(c=>c.type),['image_url']);assert.equal(body.content[0].image_url.url,assets.a.providerReference);}
});
for(const model of profiles.filter(m=>m.provider==='888api'))for(const mode of model.modes)test(`888API contract: ${model.id} / ${mode}`,async()=>{
 const isJm=model.id==='seedance2.5-720p-jm';
 const isC3=model.id==='C3-seedance25-720-full';
 const isKling=model.id===QD_B_KLING45_888API_ID;
 const isMagi=model.id===QK_MAGI2_888API_ID;
 assert.ok(['HappyWan-720p','seedance2.5-720p-jm','C3-seedance25-720-full','QD-B-Kling4.5','QK-MAGI2'].includes(model.id));
 assert.deepEqual(model.ratioOptions,isC3?['16:9','9:16','1:1','4:3','3:4','21:9','adaptive']:isJm?['16:9','9:16','1:1','21:9','4:3','3:4']:(isKling||isMagi)?['16:9','9:16','1:1','4:3','3:4','21:9']:['16:9','9:16','1:1','4:3','3:4']);
 assert.equal(model.minDuration,isC3?5:(isJm||isMagi)?4:isKling?3:2);
 assert.equal(model.maxDuration,(isJm||isC3||isMagi)?30:45);
 const input=request(model,mode),plan=compileVideo(input,id=>assets[id],{forDispatch:true}),sent=[];
 const a=channelAdapter('888api','dummy-888api-key-123',async(url,opts)=>{sent.push({url,...opts});return Response.json({id:'api888-task-00001'});});
 await a.submit(plan);assert.equal(sent.length,1);assert.equal(sent[0].url,'https://888api.xin/v1/videos');assert.equal(sent[0].redirect,'manual');
 assert.equal(sent[0].headers.authorization,'Bearer dummy-888api-key-123');
 const body=JSON.parse(sent[0].body);assert.equal(body.model,isKling?QD_KLING45_480_888API_ID:model.id);assert.equal(body.prompt,input.prompt);
 assert.equal(body.seconds,input.duration);assert.equal(body.duration,undefined);
 assert.equal(body.ratio,input.ratio);
 if(isMagi)assert.equal(body.resolution,undefined);
 else assert.equal(body.resolution,isKling?'480p':'720p');
 assert.equal(body.aspect_ratio,undefined);assert.equal(body.size,undefined);
 if(isKling){
  if(mode==='reference'){assert.equal(body.first_frame,assets.a.providerReference);assert.equal(body.last_frame,undefined);assert.equal(body.images,undefined);}
  else{assert.equal(body.first_frame,undefined);assert.equal(body.last_frame,undefined);assert.equal(body.images,undefined);}
 }else if(mode==='reference')assert.deepEqual(body.images,[assets.a.providerReference]);
 else assert.equal(body.images,undefined);
 assert.throws(()=>compileVideo({...input,model:'HappyWan-720p-XD'},id=>assets[id]),{code:'VIDEO_MODEL_NOT_DOCUMENTED'});
 assert.throws(()=>compileVideo({...input,duration:model.minDuration-1},id=>assets[id]),{code:'VIDEO_SETTINGS_UNSUPPORTED'});
 assert.throws(()=>compileVideo({...input,duration:model.maxDuration+1},id=>assets[id]),{code:'VIDEO_SETTINGS_UNSUPPORTED'});
 if(isKling){
  const fl480=compileVideo({...input,mode:'reference',resolution:'480p',duration:10,assets:[{assetId:'a',role:'reference_image'}]},id=>assets[id],{forDispatch:true});
  assert.equal(fl480.payload.model,QD_KLING45_480_888API_ID);
  assert.equal(fl480.payload.resolution,'480p');
  assert.equal(fl480.payload.first_frame,assets.a.providerReference);
  const fl=compileVideo({...input,mode:'reference',resolution:'1080p',duration:45,assets:[{assetId:'a',role:'reference_image'},{assetId:'b',role:'reference_image'}]},id=>assets[id],{forDispatch:true});
  assert.equal(fl.payload.model,QD_B_KLING45_888API_ID);
  assert.equal(fl.payload.resolution,'1080p');
  assert.equal(fl.payload.seconds,45);
  assert.equal(fl.payload.first_frame,assets.a.providerReference);
  assert.equal(fl.payload.last_frame,assets.b.providerReference);
  assert.equal(fl.payload.images,undefined);
  assert.throws(()=>compileVideo({...input,resolution:'720p'},id=>assets[id]),{code:'VIDEO_SETTINGS_UNSUPPORTED'});
  assert.throws(()=>compileVideo({...input,mode:'reference',assets:[{assetId:'b',role:'last_frame'}]},id=>assets[id]),{code:'ASSET_ROLE_MISMATCH'});
  assert.throws(()=>compileVideo({...input,mode:'reference',assets:[{assetId:'v',role:'reference_video'}]},id=>assets[id]),{code:'REF_LIMIT'});
  assert.throws(()=>compileVideo({...input,mode:'reference',assets:[{assetId:'a1',role:'reference_audio'}]},id=>assets[id]),{code:'REF_LIMIT'});
  assert.throws(()=>compileVideo({...input,prompt:'x'.repeat(20001)},id=>assets[id]),{code:'INVALID_PROMPT'});
 }else{
  const maxClip=compileVideo({...input,mode:'reference',duration:model.maxDuration,assets:[{assetId:'v',role:'reference_video'},{assetId:'a1',role:'reference_audio'}]},id=>assets[id],{forDispatch:true});
  assert.equal(maxClip.payload.seconds,model.maxDuration);
  assert.deepEqual(maxClip.payload.videos,[assets.v.providerReference]);
  assert.deepEqual(maxClip.payload.audios,[assets.a1.providerReference]);
  if(isMagi){
   assert.equal(maxClip.payload.resolution,undefined);
   assert.equal(resolveSubmitTimeoutMs({provider:'888api',model:QK_MAGI2_888API_ID,env:{}}),180_000);
  }
 }
});
test('unsupported modes/models/flags cannot be enabled by attaching a key',()=>{
 const input=request(profiles[0],'text_to_video');
 for(const override of [{mode:'extend'},{model:'attacker-model'},{resolution:'1080p'},{seed:1},{draft:true},{duration:31}])assert.throws(()=>compileVideo({...input,...override}));
 assert.equal(videoCatalog().modes.find(m=>m.id==='extend'),undefined);
});
test('references enforce roles, counts and explicit staging',()=>{
 const model=profiles[0],input=request(model,'reference');
 assert.throws(()=>compileVideo({...input,assets:[]},id=>assets[id]),{code:'VIDEO_SETTINGS_UNSUPPORTED'});
 assert.throws(()=>compileVideo({...input,mode:'text_to_video'},id=>assets[id]),{code:'VIDEO_SETTINGS_UNSUPPORTED'});
 const local=id=>({...assets[id],providerReference:undefined});const plan=compileVideo(input,local);assert.deepEqual(plan.missingReferences,['a']);
 assert.throws(()=>compileVideo(input,local,{forDispatch:true}),{code:'VIDEO_LOCAL_ASSETS_NEED_PUBLIC_REFERENCE'});
 const ref=compileVideo({...request(model,'reference'),assets:[{assetId:'a',role:'reference_image'},{assetId:'v',role:'reference_video'},{assetId:'a1',role:'reference_audio'}]},id=>assets[id]);assert.deepEqual(ref.payload.content.map(c=>c.type),['image_url','video_url','audio_url']);
});
test('reference addresses cannot target local files, localhost, private IPs or credentials',()=>{
 for(const value of ['file:///tmp/a.png','http://cdn.example.com/a.png','https://127.0.0.1/a.png','https://10.0.0.1/a.png','https://[::1]/a.png','https://localhost/a.png','https://a.local/a.png','https://user:pass@cdn.example.com/a.png','https://cdn.example.com:8443/a.png'])assert.throws(()=>validateProviderReference(value));
 assert.equal(validateProviderReference('mat_12345678'),'asset://mat_12345678');
 assert.throws(()=>validateProviderReference('mat_12345678',{allowAsset:false}));
});
test('Hubmodel status envelope recovers the documented video URL',async()=>{
 const adapter=channelAdapter('hubmodel','dummy-no-real-key-123',async()=>Response.json({data:{status:'completed',url:'https://cdn.example.com/render.mp4'}}));
 assert.equal((await adapter.getStatus('task-status-001')).state,'succeeded');
 assert.equal((await adapter.getStatus('task-status-001')).videoUrl,'https://cdn.example.com/render.mp4');
 const queued=channelAdapter('hubmodel','x',async()=>Response.json({data:{status:'queued'}}));
 assert.equal((await queued.getStatus('task-status-002')).state,'queued');
 const failed=channelAdapter('hubmodel','x',async()=>Response.json({data:{status:'failed'}}));
 assert.equal((await failed.getStatus('task-status-003')).state,'failed');
 const htMeta=channelAdapter('hubmodel','x',async()=>Response.json({id:'task_ht_001',status:'completed',progress:100,metadata:{url:'https://huatianli.cc/v1/videos/task_ht_001/content?sig=test'}}));
 assert.equal((await htMeta.getStatus('task_ht_001')).state,'succeeded');
 assert.equal((await htMeta.getStatus('task_ht_001')).videoUrl,'https://huatianli.cc/v1/videos/task_ht_001/content?sig=test');
});

test('Hubmodel channelAdapter uses 90s timeout for POST submit and 30s timeout for GET poll', async () => {
 assert.equal(SUBMIT_TIMEOUT_MS, 90_000);
 assert.equal(POLL_TIMEOUT_MS, 30_000);

 const observedTimeouts = [];
 const origTimeout = AbortSignal.timeout;
 AbortSignal.timeout = (ms) => {
  observedTimeouts.push(ms);
  return origTimeout.call(AbortSignal, ms);
 };
 try {
  const adapter = channelAdapter('hubmodel', 'dummy-no-real-key-123', async (url, opts) => {
   assert.ok(opts.signal instanceof AbortSignal);
   if (opts.method === 'POST') return Response.json({ task_id: 'task_timeout_check_01' });
   return Response.json({ data: { status: 'queued' } });
  });
  const sub = await adapter.submit({ payload: { model: 'seedance2.5-S（全参考）', prompt: 'ok' } });
  assert.equal(sub.providerTaskId, 'task_timeout_check_01');
  const st = await adapter.getStatus('task_timeout_check_01');
  assert.equal(st.state, 'queued');
 } finally {
  AbortSignal.timeout = origTimeout;
 }
 assert.deepEqual(observedTimeouts, [90_000, 30_000]);
});

test('Hubmodel POST tolerates slow ACK longer than poll timeout without aborting, and times out cleanly without resend', async () => {
 let postCalls = 0;
 const slowFetch = (url, opts) => new Promise((resolve, reject) => {
  if (opts.method === 'POST') postCalls++;
  const timer = setTimeout(() => {
   resolve(Response.json(opts.method === 'POST' ? { task_id: 'task_slow_ack_001' } : { data: { status: 'running' } }));
  }, 80);
  opts.signal?.addEventListener('abort', () => {
   clearTimeout(timer);
   reject(opts.signal.reason);
  }, { once: true });
 });

 const adapter = channelAdapter('hubmodel', 'dummy-no-real-key-123', slowFetch, {
  submitTimeoutMs: 160,
  pollTimeoutMs: 40,
 });
 const ack = await adapter.submit({ payload: { model: 'seedance2.5-S（全参考）', prompt: 'slow ack test' } });
 assert.equal(ack.providerTaskId, 'task_slow_ack_001');
 assert.equal(postCalls, 1);
 await assert.rejects(() => adapter.getStatus('task_slow_ack_001'), (e) => e?.name === 'TimeoutError');

 let timeoutPostCalls = 0;
 const hangingAdapter = channelAdapter('hubmodel', 'dummy-no-real-key-123', (url, opts) => new Promise((_, reject) => {
  if (opts.method === 'POST') timeoutPostCalls++;
  // Ref'd keepalive timer prevents Node 22 event loop from exiting early while AbortSignal.timeout's unref'd timer is pending.
  const keepalive = setTimeout(() => {}, 500);
  opts.signal?.addEventListener('abort', () => {
   clearTimeout(keepalive);
   reject(opts.signal.reason);
  }, { once: true });
 }), { submitTimeoutMs: 40, pollTimeoutMs: 20 });

 await assert.rejects(
  () => hangingAdapter.submit({ payload: { model: 'seedance2.5-S（全参考）', prompt: 'timeout test' } }),
  (e) => e?.name === 'TimeoutError' && e?.definitelyNotAccepted !== true,
 );
 assert.equal(timeoutPostCalls, 1);
});

test('JM defaults to 180s submit timeout while HappyWan and polling keep their limits; adaptive env overrides work for all providers', async () => {
 const timeout = AbortSignal.timeout;
 const observed = [];
 const calls = [];
 AbortSignal.timeout = (ms) => {
  observed.push(ms);
  return timeout.call(AbortSignal, ms);
 };
 try {
  const adapter = channelAdapter('888api', 'dummy-no-real-key-123', async (_url, opts) => {
   calls.push(opts.method);
   if (opts.method === 'POST') return Response.json({ id: 'task_submit_timeout_jm' });
   return Response.json({ status: 'queued' });
  }, { env: {} });
  await adapter.submit({ payload: { model: 'seedance2.5-720p-jm' } });
  await adapter.getStatus('task_submit_timeout_jm');
  await adapter.submit({ payload: { model: 'HappyWan-720p' } });
 } finally {
  AbortSignal.timeout = timeout;
 }
 assert.deepEqual(calls, ['POST', 'GET', 'POST']);
 assert.deepEqual(observed, [JM_SUBMIT_TIMEOUT_MS, POLL_TIMEOUT_MS, SUBMIT_TIMEOUT_MS]);
 assert.equal(JM_SUBMIT_TIMEOUT_MS, 180_000);

 // Adaptive env resolution: model-specific > provider-specific > global > built-in, clamped [15s..600s]
 assert.equal(resolveSubmitTimeoutMs({ provider: '888api', model: 'seedance2.5-720p-jm', env: { DRAMASAKU_JM_SUBMIT_TIMEOUT_MS: '240000' } }), 240_000);
 assert.equal(resolveSubmitTimeoutMs({ provider: '888api', model: 'HappyWan-720p', env: { DRAMASAKU_SUBMIT_TIMEOUT_888API_MS: '150000' } }), 150_000);
 assert.equal(resolveSubmitTimeoutMs({ provider: 'hubmodel', model: 'seedance2.5-S（全参考）', env: { DRAMASAKU_SUBMIT_TIMEOUT_HUBMODEL_MS: '135000' } }), 135_000);
 assert.equal(resolveSubmitTimeoutMs({ provider: 'future_provider', model: 'future-v1', env: { DRAMASAKU_SUBMIT_TIMEOUT_FUTURE_PROVIDER_MS: '210000' } }), 210_000);
 assert.equal(resolveSubmitTimeoutMs({ provider: 'future_provider', model: 'future-v1', env: { DRAMASAKU_VIDEO_SUBMIT_TIMEOUT_MS: '160000' } }), 160_000);
 assert.equal(resolveSubmitTimeoutMs({ provider: '888api', model: 'seedance2.5-720p-jm', env: { DRAMASAKU_JM_SUBMIT_TIMEOUT_MS: '5000' } }), 15_000);
 assert.equal(resolveSubmitTimeoutMs({ provider: '888api', model: 'seedance2.5-720p-jm', env: { DRAMASAKU_JM_SUBMIT_TIMEOUT_MS: '9999999' } }), 600_000);
 assert.equal(resolveSubmitTimeoutMs({ provider: '888api', model: 'C3-seedance25-720-full', env: {} }), 180_000);
});

test('888API C3-seedance25-720-full specific limits (adaptive ratio, 45.000-char prompt, combined video+audio <= 30s)', () => {
 const c3Model = profiles.find((m) => m.id === 'C3-seedance25-720-full');
 assert.ok(c3Model);
 const map = {
  v16: { id: 'v16', kind: 'video', sha256: 'b'.repeat(64), bytes: 4_000_000, durationSeconds: 16, inspected: true, providerReference: 'https://media.example/v16.mp4' },
  a18: { id: 'a18', kind: 'audio', mime: 'audio/mpeg', sha256: 'd'.repeat(64), bytes: 1_000_000, durationSeconds: 18, inspected: true, providerReference: 'https://media.example/a18.mp3' },
 };
 const c3Ok = compileVideo({ model: c3Model.id, mode: 'text_to_video', prompt: 'x'.repeat(45000), ratio: 'adaptive', resolution: '720p', duration: 30, assets: [] }, (id) => map[id], { forDispatch: true });
 assert.equal(c3Ok.payload.ratio, 'adaptive');
 assert.equal(c3Ok.payload.seconds, 30);
 assert.throws(() => compileVideo({ model: c3Model.id, mode: 'reference', prompt: 'ok', ratio: '16:9', resolution: '720p', duration: 10, assets: [{ assetId: 'v16', role: 'reference_video' }, { assetId: 'a18', role: 'reference_audio' }] }, (id) => map[id], { forDispatch: true }), { code: 'STUDIO_VIDEO_TOTAL_DURATION' });
});

test('LLM @-tag variants normalize per provider while protecting emails, handles, and rejecting unbound/zero/detached tags', () => {
 assert.equal(
  normalizeProviderPromptTags('Scene @Image 1 & @IMG_02 with @gambar-1, @Vid#1, @suara 01. Keep user@image1.com @dramasaku @image1080p @@image1.', '888api'),
  'Scene @image1 & @image2 with @image1, @video1, @audio1. Keep user@image1.com @dramasaku @image1080p @@image1.',
 );
 assert.equal(
  normalizeProviderPromptTags('Scene @img 1 + @video_01 + @aud-1.', 'hubmodel'),
  'Scene @Image1 + @Video1 + @Audio1.',
 );

 const c3Model = profiles.find((m) => m.id === 'C3-seedance25-720-full');
 const hubModel = profiles.find((m) => m.id === 'seedance2.5-S（全参考）');
 const refs = [
  { assetId: 'a', role: 'reference_image' },
  { assetId: 'b', role: 'reference_image' },
  { assetId: 'v', role: 'reference_video' },
  { assetId: 'a1', role: 'reference_audio' },
 ];
 const c3Plan = compileVideo({
  model: c3Model.id, mode: 'reference', resolution: '720p', ratio: '16:9', duration: 6,
  prompt: 'Tokoh @Image 1 dan @gambar_02 bergerak seperti @Vid-1 dengan @suara 1 (user@image9.com aman).',
  assets: refs,
 }, (id) => assets[id], { forDispatch: true });
 assert.equal(c3Plan.payload.prompt, 'Tokoh @image1 dan @image2 bergerak seperti @video1 dengan @audio1 (user@image9.com aman).');

 const hubPlan = compileVideo({
  model: hubModel.id, mode: 'reference', resolution: '720p', ratio: '16:9', duration: 6,
  prompt: 'Tokoh @img_1 dan @foto 2 ikut @clip#1 suara @aud01.',
  assets: refs,
 }, (id) => assets[id], { forDispatch: true });
 assert.equal(hubPlan.payload.prompt, 'Tokoh @Image1 dan @Image2 ikut @Video1 suara @Audio1.');

 // QK-MAGI2 Chinese dialect (@图片N / @视频N / @音频N): auto-translates @imageN/@videoN/@audioN + LLM variants
 assert.equal(
  normalizeProviderPromptTags('Scene @Image 1 & @gambar_02 with @Vid-1 and @suara 1 (user@image1.com).', '888api', 'zh'),
  'Scene @图片1 & @图片2 with @视频1 and @音频1 (user@image1.com).',
 );
 const magiPlan = compileVideo({
  model: QK_MAGI2_888API_ID, mode: 'reference', resolution: '1080p', ratio: '16:9', duration: 6,
  prompt: 'Tokoh @Image 1 dan @gambar_02 bergerak seperti @video1 dengan @audio1.',
  assets: refs,
 }, (id) => assets[id], { forDispatch: true });
 assert.equal(magiPlan.payload.prompt, 'Tokoh @图片1 dan @图片2 bergerak seperti @视频1 dengan @音频1.');
 assert.equal(magiPlan.payload.resolution, undefined);

 // Out-of-range alias, zero index, and detached marker must be rejected
 assert.throws(() => compileVideo({ model: c3Model.id, mode: 'reference', resolution: '720p', ratio: '16:9', duration: 6, prompt: 'Pakai @img_9', assets: refs }, (id) => assets[id]), { code: 'VIDEO_TAG_UNBOUND' });
 assert.throws(() => compileVideo({ model: c3Model.id, mode: 'reference', resolution: '720p', ratio: '16:9', duration: 6, prompt: 'Pakai @image0', assets: refs }, (id) => assets[id]), { code: 'VIDEO_TAG_UNBOUND' });
 assert.throws(() => compileVideo({ model: c3Model.id, mode: 'reference', resolution: '720p', ratio: '16:9', duration: 6, prompt: 'Pakai [referensi terlepas]', assets: refs }, (id) => assets[id]), { code: 'VIDEO_TAG_UNBOUND' });
});

test('888API getStatus resolves relative /v1/videos paths and discards malformed or non-string url values', async () => {
 const relAdapter = channelAdapter('888api', 'dummy-888-key', async () =>
  Response.json({ status: 'completed', url: '/v1/videos/task_rel/content' }),
 );
 assert.equal((await relAdapter.getStatus('task_rel')).videoUrl, 'https://888api.xin/v1/videos/task_rel/content');

 const badStrAdapter = channelAdapter('888api', 'dummy-888-key', async () =>
  Response.json({ status: 'completed', url: 'not-a-valid-url' }),
 );
 assert.equal((await badStrAdapter.getStatus('task_bad')).videoUrl, undefined);

 const objAdapter = channelAdapter('888api', 'dummy-888-key', async () =>
  Response.json({ status: 'completed', url: { bad: true } }),
 );
 assert.equal((await objAdapter.getStatus('task_obj')).videoUrl, undefined);

 const absAdapter = channelAdapter('888api', 'dummy-888-key', async () =>
  Response.json({ status: 'completed', url: 'https://cdn.example.com/a.mp4' }),
 );
 assert.equal((await absAdapter.getStatus('task_abs')).videoUrl, 'https://cdn.example.com/a.mp4');
});

test('validateShanghaiCosUrl, content() identity/range headers, and shanghaiCosTicket() enforce strict 888API contract', async () => {
 const validHex = 'a'.repeat(64);
 const okUrl = `https://47.116.72.61:8443/cos-video/task_abc123/${validHex}`;
 assert.equal(validateShanghaiCosUrl(okUrl, 'task_abc123'), okUrl);
 // Reject mismatched task, wrong host/port, http, query string, legacy /plugin-video/, or traversal
 for (const bad of [
  `https://47.116.72.61:8443/cos-video/task_other/${validHex}`,
  `https://47.116.72.62:8443/cos-video/task_abc123/${validHex}`,
  `https://47.116.72.61/cos-video/task_abc123/${validHex}`,
  `http://47.116.72.61:8443/cos-video/task_abc123/${validHex}`,
  `https://47.116.72.61:8443/cos-video/task_abc123/${validHex}?x=1`,
  `https://47.116.72.61/plugin-video/task_abc123/12345/${validHex}`,
  `https://47.116.72.61:8443/cos-video/task_abc123/../../evil`,
 ]) {
  assert.equal(validateShanghaiCosUrl(bad, 'task_abc123'), null, bad);
 }

 const seen = [];
 const adapter = channelAdapter('888api', 'secret-888-test', async (url, opts = {}) => {
  seen.push({ url, headers: opts.headers, redirect: opts.redirect });
  if (url.endsWith('/content')) return new Response(null, { status: 206 });
  if (url.includes('/api/plugin/video-download/task_abc123')) return Response.json({ url: okUrl });
  return Response.json({ url: 'https://evil.example/x.mp4' });
 });
 await adapter.content('task_abc123', { range: 'bytes=100-', ifRange: '"etag-1"' });
 assert.equal(seen[0].headers['accept-encoding'], 'identity');
 assert.equal(seen[0].headers.range, 'bytes=100-');
 assert.equal(seen[0].headers['if-range'], '"etag-1"');
 assert.equal(seen[0].redirect, 'manual');

 const ticket = await adapter.shanghaiCosTicket('task_abc123');
 assert.deepEqual(ticket, { url: okUrl });
 assert.equal(seen[1].url, 'https://888api.xin/api/plugin/video-download/task_abc123');
 assert.equal(seen[1].headers['x-video-delivery'], 'sh-cos-v1');
 assert.equal(seen[1].headers.authorization, 'Bearer secret-888-test');
 assert.equal(seen[1].headers['accept-encoding'], 'identity');
 assert.equal(await adapter.shanghaiCosTicket('task_badhost'), null);
});
