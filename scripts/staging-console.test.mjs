import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createServer as createNetServer} from 'node:net';
import {lstat,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {parseStagingEnv,startStagingConsole} from './staging-console-lib.mjs';

const ORIGIN='https://staging.dramasaku.example.com';
const PUBLIC_HOST=new URL(ORIGIN).host;
const UNIQUE_PASS='Dramasaku!2026#Unique';

async function freePort(){
 return await new Promise((resolve,reject)=>{
  const s=createNetServer();
  s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});
  s.on('error',reject);
 });
}

function baseEnv(dataDir,port){
 return {
  PORT:String(port),
  STUDIO_OFFLINE:'1',
  DRAMASAKU_DATA_DIR:dataDir,
  DRAMASAKU_CONTAINER_BIND:'1',
  DRAMASAKU_PUBLIC_ORIGIN:ORIGIN,
  DRAMASAKU_LOCAL_ADMIN_TOKEN:'staging-admin-operator-token-2026-secure',
  DRAMASAKU_VAULT_KEY_B64:randomBytes(32).toString('base64'),
  DRAMASAKU_INITIAL_TEAM_PASSWORD:UNIQUE_PASS,
 };
}

function httpCall({port,path,method='GET',host,origin,cookie,csrf,contentType,body}){
 return new Promise((resolve,reject)=>{
  const headers={host};
  if(origin)headers.origin=origin;
  if(cookie)headers.cookie=cookie;
  if(csrf)headers['x-dramasaku-csrf']=csrf;
  if(contentType)headers['content-type']=contentType;
  const payload=body===undefined?null:Buffer.isBuffer(body)?body:Buffer.from(JSON.stringify(body),'utf8');
  if(payload)headers['content-length']=String(payload.byteLength);
  const req=http.request({hostname:'127.0.0.1',port,path,method,headers},res=>{
   const chunks=[];
   res.on('data',c=>chunks.push(c));
   res.on('end',()=>{
    const buf=Buffer.concat(chunks);
    let json=null;
    try{json=JSON.parse(buf.toString('utf8'));}catch{}
    resolve({status:res.statusCode,headers:res.headers,body:buf,json});
   });
  });
  req.on('error',reject);
  if(payload)req.write(payload);
  req.end();
 });
}

test('parseStagingEnv rejects missing/invalid origin, relative data dir, short token, and bad vault key',()=>{
 assert.throws(()=>parseStagingEnv({}),/DRAMASAKU_DATA_DIR/);
 assert.throws(()=>parseStagingEnv({DRAMASAKU_DATA_DIR:'relative/data'}),/DRAMASAKU_DATA_DIR/);
 assert.throws(()=>parseStagingEnv({DRAMASAKU_DATA_DIR:'/tmp/ds',DRAMASAKU_PUBLIC_ORIGIN:'http://plain.example.com'}),/https/);
 assert.throws(()=>parseStagingEnv({DRAMASAKU_DATA_DIR:'/tmp/ds',DRAMASAKU_PUBLIC_ORIGIN:'https://staging.example.com/'}),/trailing slash/);
 assert.throws(()=>parseStagingEnv({DRAMASAKU_DATA_DIR:'/tmp/ds',DRAMASAKU_PUBLIC_ORIGIN:ORIGIN,DRAMASAKU_LOCAL_ADMIN_TOKEN:'short'}),/20 characters/);
 assert.throws(()=>parseStagingEnv({DRAMASAKU_DATA_DIR:'/tmp/ds',DRAMASAKU_PUBLIC_ORIGIN:ORIGIN,DRAMASAKU_LOCAL_ADMIN_TOKEN:'01234567890123456789',DRAMASAKU_VAULT_KEY_B64:'not-32-bytes'}),/32-byte base64/);
});

test('staging launcher refuses bootstrap 654321 or missing initial admin password before listen',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'ds-staging-pw-'));
 const port=await freePort();
 try{
  const envMissing=baseEnv(dir,port);
  delete envMissing.DRAMASAKU_INITIAL_TEAM_PASSWORD;
  await assert.rejects(()=>startStagingConsole({env:envMissing}),/STAGING_ADMIN_PASSWORD_REQUIRED/);

  const envBootstrap={...baseEnv(dir,port),DRAMASAKU_INITIAL_TEAM_PASSWORD:'654321'};
  await assert.rejects(()=>startStagingConsole({env:envBootstrap}),/STAGING_ADMIN_PASSWORD_WEAK/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('Linux staging console: POSIX 0700/0600, single-instance lock, unique admin, Hubmodel-only, 65-model simulated catalog, references, paid OFF',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'ds-staging-e2e-'));
 const port=await freePort();
 const env=baseEnv(dir,port);

 // Simulated 65-model Hubmodel catalog (2 matching Seedance video profiles, 0 paid calls)
 const simulatedModels=[
  {id:'Seedance2.5 · 720P（全参考）'},
  {id:'seedance2.5-S（全参考）'},
  ...Array.from({length:63},(_,i)=>({id:`hubmodel-other-model-${i+1}`})),
 ];
 let catalogCalls=0;
 const keyTestFetchImpl=async(url,opts)=>{
  assert.equal(opts.method,'GET');
  assert.ok(url.endsWith('/v1/models'));
  catalogCalls++;
  return Response.json({data:simulatedModels});
 };

 const inst=await startStagingConsole({env,keyTestFetchImpl});
 try{
  assert.equal(inst.admin.provisioned,true);
  // 1. Strict POSIX permissions on Linux (never weakened)
  if(process.platform!=='win32'){
   assert.equal((await lstat(dir)).mode&0o777,0o700);
   assert.equal((await lstat(join(dir,'team-password.json'))).mode&0o777,0o600);
   assert.equal((await lstat(join(dir,'.console.lock'))).mode&0o777,0o600);
  }

  // 2. Single-instance lock prevents second instance on same SQLite/data dir
  const port2=await freePort();
  await assert.rejects(()=>startStagingConsole({env:{...env,PORT:String(port2)},keyTestFetchImpl}),/STAGING_INSTANCE_LOCKED/);

  // 3. Healthcheck on loopback confirms ok:true and paidCallsEnabled:false
  const health=await httpCall({port,path:'/api/health',host:`127.0.0.1:${port}`});
  assert.equal(health.status,200);
  assert.equal(health.json.ok,true);
  assert.equal(health.json.paidCallsEnabled,false);

  // 4. Unknown Host header is denied even when bound to 0.0.0.0
  const badHost=await httpCall({port,path:'/api/health',host:'evil.example.com'});
  assert.equal(badHost.status,403);
  assert.equal(badHost.json.error,'HOST_DENIED');

  // 5. Login via public HTTPS origin: bootstrap 654321 rejected, unique password succeeds with Secure cookie
  const badLogin=await httpCall({port,path:'/api/login',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,contentType:'application/json',body:{token:'654321'}});
  assert.equal(badLogin.status,401);
  const okLogin=await httpCall({port,path:'/api/login',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,contentType:'application/json',body:{token:UNIQUE_PASS}});
  assert.equal(okLogin.status,200);
  const setCookie=okLogin.headers['set-cookie']?.[0]||'';
  assert.match(setCookie,/Secure/);
  assert.match(setCookie,/HttpOnly/);
  const cookie=setCookie.split(';')[0];
  const csrf=okLogin.json.csrf;

  // 6. Hubmodel-only key onboarding; non-Hubmodel (e.g. AIIDE/OpenAI) rejected
  const nonHub=await httpCall({port,path:'/api/key-pools',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie,csrf,contentType:'application/json',body:{provider:'openai',label:'Not allowed',secret:'sk-non-hubmodel-dummy-key-123456'}});
  assert.equal(nonHub.status,422);
  assert.equal(nonHub.json.error,'KEY_PROVIDER_UNSUPPORTED');

  const addKey=await httpCall({port,path:'/api/key-pools',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie,csrf,contentType:'application/json',body:{provider:'hubmodel',label:'Staging Dummy Hubmodel',secret:'sk-hubmodel-staging-dummy-123456'}});
  assert.equal(addKey.status,201);
  const keyId=addKey.json.key.id;
  if(process.platform!=='win32'){
   assert.equal((await lstat(join(dir,'key-pools.enc.json'))).mode&0o777,0o600);
  }

  // 7. Simulated catalog check: 65 models, 2 matching video profiles, 0 generation calls
  const catTest=await httpCall({port,path:'/api/key-pools/test',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie,csrf,contentType:'application/json',body:{keyId}});
  assert.equal(catTest.status,200);
  assert.equal(catTest.json.state,'connected');
  assert.equal(catTest.json.modelCount,65);
  assert.equal(catTest.json.matchingVideoModels.length,2);
  assert.equal(catTest.json.generationCalls,0);
  assert.equal(catalogCalls,1);

  // 8. Reference asset upload & invalid signed URL rejection while API remains 401 without cookie
  const png=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082','hex');
  const up=await httpCall({port,path:'/api/seedance/assets?name=ref.png',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie,csrf,contentType:'application/octet-stream',body:png});
  assert.equal(up.status,201);
  const invalidRef=await httpCall({port,path:'/reference-media/000000000000000000000000/9999999999999/'+'0'.repeat(64),host:PUBLIC_HOST});
  assert.equal(invalidRef.status,404);
  const unauthApi=await httpCall({port,path:'/api/hubmodel/wallet',host:PUBLIC_HOST});
  assert.equal(unauthApi.status,401);

  // 9. Paid OFF: wallet unverified, video status disabled, all 6 paid endpoints rejected 409
  const wallet=await httpCall({port,path:'/api/hubmodel/wallet',host:PUBLIC_HOST,cookie});
  assert.equal(wallet.status,200);
  assert.equal(wallet.json.state,'unverified');
  assert.equal(wallet.json.balance,null);
  assert.equal(wallet.json.paidDispatchAllowed,false);

  const vStatus=await httpCall({port,path:'/api/video/status',host:PUBLIC_HOST,cookie});
  assert.equal(vStatus.status,200);
  assert.equal(vStatus.json.enabled,false);
  assert.equal(vStatus.json.paidBlockReason,'HUBMODEL_WALLET_UNVERIFIED');
  assert.deepEqual(vStatus.json.availableModels,[]);

  for(const paidPath of ['/api/video/submit','/api/motion/generate','/api/images/generate','/api/tts/generate','/api/workflow/dispatch','/api/workflow/analyse']){
   const res=await httpCall({port,path:paidPath,method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie,csrf,contentType:'application/json',body:{}});
   assert.equal(res.status,409,`Expected 409 on ${paidPath}`);
   assert.equal(res.json.error,'HUBMODEL_WALLET_UNVERIFIED');
  }
 }finally{
  await inst.close();
 }

 // 10. Restart on the same persistent volume works WITHOUT DRAMASAKU_INITIAL_TEAM_PASSWORD
 const envRestart={...baseEnv(dir,await freePort())};
 delete envRestart.DRAMASAKU_INITIAL_TEAM_PASSWORD;
 const inst2=await startStagingConsole({env:envRestart,keyTestFetchImpl});
 try{
  assert.equal(inst2.admin.provisioned,false);
  const okLogin2=await httpCall({port:inst2.config.port,path:'/api/login',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,contentType:'application/json',body:{token:UNIQUE_PASS}});
  assert.equal(okLogin2.status,200);
 }finally{
  await inst2.close();
  await rm(dir,{recursive:true,force:true});
 }
});

test('Staging entrypoint (Coolify): 888API HappyWan-720p catalog ready (non-XD), price preview, Previz, 15.000 prompt, paid OFF, Admin/Member isolated, Hubmodel intact',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'ds-staging-888api-'));
 const port=await freePort();
 const MEMBER_TOKEN='staging-member-view-only-2026';
 const env={
  ...baseEnv(dir,port),
  DRAMASAKU_HUBMODEL_MEDIA_HOSTS:'cdn.hubmodel.example.com',
  DRAMASAKU_888API_MEDIA_HOSTS:'cdn.888api.example.com',
  DRAMASAKU_TEAM_MEMBER_TOKEN:MEMBER_TOKEN,
 };

 // Validate parseStagingEnv rejects bad 888API media host or weak/duplicate member token
 assert.throws(()=>parseStagingEnv({...env,DRAMASAKU_888API_MEDIA_HOSTS:'http://bad.host/path'}),/DRAMASAKU_888API_MEDIA_HOSTS/);
 assert.throws(()=>parseStagingEnv({...env,DRAMASAKU_TEAM_MEMBER_TOKEN:'short'}),/DRAMASAKU_TEAM_MEMBER_TOKEN/);
 assert.throws(()=>parseStagingEnv({...env,DRAMASAKU_TEAM_MEMBER_TOKEN:env.DRAMASAKU_LOCAL_ADMIN_TOKEN}),/distinct/);

 const parsed=parseStagingEnv(env);
 assert.deepEqual(parsed.channelMediaHosts,{hubmodel:['cdn.hubmodel.example.com'],'888api':['cdn.888api.example.com']});
 assert.equal(parsed.teamMemberToken,MEMBER_TOKEN);
 assert.equal(parsed.teamPilotEnabled,false);

 let paidCalls=0;
 const keyTestFetchImpl=async(url,opts)=>{
  assert.equal(opts.method,'GET');
  const u=new URL(url);
  if(u.origin==='https://888api.xin'&&u.pathname==='/v1/models'){
   return Response.json({data:[{id:'HappyWan-720p'},{id:'HappyWan-720p-XD'}]});
  }
  if(u.origin==='https://huatianli.cc'&&u.pathname==='/v1/models'){
   return Response.json({data:[{id:'Seedance2.5 · 720P（全参考）'},{id:'seedance2.5-S（全参考）'}]});
  }
  paidCalls++;
  throw new Error('UNEXPECTED_STAGING_FETCH '+url);
 };

 const inst=await startStagingConsole({env,keyTestFetchImpl});
 try{
  // Confirm paid OFF at healthcheck & HT pilot NOT enabled implicitly
  const health=await httpCall({port,path:'/api/health',host:`127.0.0.1:${port}`});
  assert.equal(health.status,200);
  assert.equal(health.json.paidCallsEnabled,false);

  // Admin login via unique password
  const loginAdmin=await httpCall({port,path:'/api/login',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,contentType:'application/json',body:{token:UNIQUE_PASS}});
  assert.equal(loginAdmin.status,200);
  const adminCookie=loginAdmin.headers['set-cookie'][0].split(';')[0];
  const adminCsrf=loginAdmin.json.csrf;
  assert.equal((await httpCall({port,path:'/api/session',host:PUBLIC_HOST,cookie:adminCookie})).json.role,'admin');

  // Add separate Hubmodel and 888API video keys (mock secrets only)
  const kHub=await httpCall({port,path:'/api/key-pools',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{group:'video',provider:'hubmodel',label:'Staging Mock Hubmodel',secret:'sk-mock-hubmodel-staging-12345'}});
  assert.equal(kHub.status,201);
  const k888=await httpCall({port,path:'/api/key-pools',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{group:'video',provider:'888api',label:'Staging Mock 888API',secret:'sk-mock-888api-staging-12345'}});
  assert.equal(k888.status,201);

  // Check 888API connection: exact 1 HappyWan-720p (non-XD), 0 generation calls
  const test888=await httpCall({port,path:'/api/key-pools/test',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{keyId:k888.json.key.id}});
  assert.equal(test888.status,200);
  assert.equal(test888.json.state,'connected');
  assert.deepEqual(test888.json.matchingVideoModels,['HappyWan-720p']);
  assert.equal(test888.json.generationCalls,0);

  // Video status in real staging (paid OFF, no implicit HT pilot):
  // exact 1 HappyWan-720p visible in catalogModels alongside Hubmodel, paid dispatch strictly OFF
  const vStatus=await httpCall({port,path:'/api/video/status',host:PUBLIC_HOST,cookie:adminCookie});
  assert.equal(vStatus.status,200);
  assert.equal(vStatus.json.enabled,false);
  assert.deepEqual(vStatus.json.availableModels,[]);
  assert.equal(vStatus.json.paidBlockReason,'HUBMODEL_WALLET_UNVERIFIED');
  assert.ok(vStatus.json.catalogModels.includes('HappyWan-720p'));
  assert.ok(!vStatus.json.catalogModels.includes('HappyWan-720p-XD'));
  assert.ok(vStatus.json.catalogModels.includes('seedance2.5-S（全参考）'));
  assert.ok(vStatus.json.catalogModels.includes('Seedance2.5 · 720P（全参考）'));
  assert.deepEqual(vStatus.json.availableModelsByProvider['888api'],['HappyWan-720p']);

  // Paid control reports 888API catalog readiness without enabling paid dispatch
  const paidCtrl=await httpCall({port,path:'/api/hubmodel/paid-control',host:PUBLIC_HOST,cookie:adminCookie});
  assert.equal(paidCtrl.status,200);
  assert.equal(paidCtrl.json.enabled,false);
  assert.equal(paidCtrl.json.canEnable,false);
  assert.equal(paidCtrl.json.api888CatalogReady,true);
  assert.deepEqual(paidCtrl.json.availableModelsByProvider['888api'],['HappyWan-720p']);

  // Admin toggle OFF hides HappyWan-720p from catalogModels; toggle ON restores it
  assert.equal((await httpCall({port,path:'/api/admin/models',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{provider:'888api',model:'HappyWan-720p',enabled:false}})).status,200);
  const vOff=await httpCall({port,path:'/api/video/status',host:PUBLIC_HOST,cookie:adminCookie});
  assert.ok(!vOff.json.catalogModels.includes('HappyWan-720p'));
  assert.equal((await httpCall({port,path:'/api/admin/models',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{provider:'888api',model:'HappyWan-720p',enabled:true}})).status,200);

  // Zero-cost local test/preview: price preview (¥0.28/s -> 45s = ¥12.60 / Rp34.549) & 15.000/15.001 prompt boundary
  const png=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082','hex');
  const up=await httpCall({port,path:'/api/seedance/assets?name=ref.png',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/octet-stream',body:png});
  assert.equal(up.status,201);
  const imgId=up.json.asset.id;

  const prefix='Referensi @image1 adegan KRL malam. ';
  const p15000=prefix+'a'.repeat(15000-[...prefix].length);
  const testOk=await httpCall({port,path:'/api/video/test',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{model:'HappyWan-720p',mode:'reference',resolution:'720p',duration:45,ratio:'3:4',prompt:p15000,assets:[{assetId:imgId,role:'reference_image'}]}});
  assert.equal(testOk.status,200,JSON.stringify(testOk.json));
  assert.equal(testOk.json.outboundRequests,0);
  assert.equal(testOk.json.paidCalls,0);
  assert.equal(testOk.json.estimate,34549);
  assert.equal(testOk.json.estimateCny,'12.60');
  assert.equal(testOk.json.promptChars,15000);
  assert.equal(testOk.json.promptMaxChars,15000);

  // 15.001 rejected cleanly; XD rejected cleanly; Hubmodel Seedance S still 8.000
  const test15001=await httpCall({port,path:'/api/video/test',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{model:'HappyWan-720p',mode:'reference',resolution:'720p',duration:5,ratio:'9:16',prompt:p15000+'x',assets:[{assetId:imgId,role:'reference_image'}]}});
  assert.equal(test15001.status,422);
  assert.equal(test15001.json.error,'INVALID_PROMPT');

  const testXd=await httpCall({port,path:'/api/video/test',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{model:'HappyWan-720p-XD',mode:'text_to_video',resolution:'720p',duration:5,ratio:'9:16',prompt:'Tolak XD',assets:[]}});
  assert.equal(testXd.status,422);
  assert.equal(testXd.json.error,'VIDEO_MODEL_NOT_DOCUMENTED');

  const testHubS=await httpCall({port,path:'/api/video/test',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{model:'seedance2.5-S（全参考）',mode:'text_to_video',resolution:'720p',duration:5,ratio:'9:16',prompt:'s'.repeat(8001),assets:[]}});
  assert.equal(testHubS.status,422);
  assert.equal(testHubS.json.error,'INVALID_PROMPT');

  // Previz supports HappyWan-720p (2–45s, 5 ratios) and Hubmodel
  const previzTargetsRes=await httpCall({port,path:'/api/previz/targets',host:PUBLIC_HOST,cookie:adminCookie});
  assert.equal(previzTargetsRes.status,200);
  const hwTarget=previzTargetsRes.json.targets.find(t=>t.id==='HappyWan-720p');
  assert.ok(hwTarget);
  assert.equal(hwTarget.maxSeconds,45);
  assert.deepEqual(hwTarget.ratios,['16:9','9:16','1:1','4:3','3:4']);
  const previzPlan=await httpCall({port,path:'/api/previz/plan',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{model:'HappyWan-720p',ratio:'3:4',seconds:90,story:'Faisal dan Sabrina berhenti di gerbong KRL. Oji memberi tanda diam saat siluet muncul di pintu penghubung.'}});
  assert.equal(previzPlan.status,200);
  assert.equal(previzPlan.json.clips.length,2);

  // Paid submit remains strictly blocked (409) for both Hubmodel and HappyWan-720p
  for(const model of ['HappyWan-720p','seedance2.5-S（全参考）']){
   const sub=await httpCall({port,path:'/api/video/submit',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{input:{model,mode:'text_to_video',resolution:'720p',duration:5,ratio:'9:16',prompt:'Paid must stay OFF'}}});
   assert.equal(sub.status,409);
   assert.equal(sub.json.error,'HUBMODEL_WALLET_UNVERIFIED');
  }

  // Admin allocates separate budgets; Member sees remaining budget only & gets 403 on all Admin mutations
  assert.equal((await httpCall({port,path:'/api/team-budget/allocate',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{provider:'hubmodel',amountIdr:75000,reason:'Alokasi staging Hubmodel'}})).status,200);
  assert.equal((await httpCall({port,path:'/api/team-budget/allocate',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{provider:'888api',amountIdr:40000,reason:'Alokasi staging 888API'}})).status,200);

  const loginMember=await httpCall({port,path:'/api/login',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,contentType:'application/json',body:{token:MEMBER_TOKEN}});
  assert.equal(loginMember.status,200);
  const memberCookie=loginMember.headers['set-cookie'][0].split(';')[0];
  const memberCsrf=loginMember.json.csrf;
  assert.equal((await httpCall({port,path:'/api/session',host:PUBLIC_HOST,cookie:memberCookie})).json.role,'member');

  const mBudget=await httpCall({port,path:'/api/team-budget',host:PUBLIC_HOST,cookie:memberCookie});
  assert.equal(mBudget.status,200);
  assert.equal(mBudget.json.canEdit,false);
  assert.deepEqual(mBudget.json.history,[]);
  assert.equal(mBudget.json.providers.hubmodel.remainingIdr,75000);
  assert.equal(mBudget.json.providers['888api'].remainingIdr,40000);

  const mStatus=await httpCall({port,path:'/api/video/status',host:PUBLIC_HOST,cookie:memberCookie});
  assert.equal(mStatus.status,200);
  assert.deepEqual(mStatus.json.availableAccounts,[]);

  for(const [path,body] of [
   ['/api/key-pools',{group:'video',provider:'888api',label:'No',secret:'sk-no-member-key-123'}],
   ['/api/admin/models',{provider:'888api',model:'HappyWan-720p',enabled:false}],
   ['/api/team-budget/allocate',{provider:'888api',amountIdr:10000,reason:'unauthorized'}],
   ['/api/team-budget/adjust',{provider:'888api',amountIdr:-5000,reason:'unauthorized'}],
  ]){
   const denied=await httpCall({port,path,method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:memberCookie,csrf:memberCsrf,contentType:'application/json',body});
   assert.equal(denied.status,403,`Member must be denied on ${path}`);
   assert.equal(denied.json.error,'ADMIN_REQUIRED');
  }

  assert.equal(paidCalls,0);
 }finally{
  await inst.close();
  await rm(dir,{recursive:true,force:true});
 }
});
