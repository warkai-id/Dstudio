import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import vm from 'node:vm';
import {createServer as createNetServer} from 'node:net';
import {lstat,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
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

test('staging 888API opt-in is off by default and requires its official media host and dedicated references',()=>{
 const base=baseEnv('/tmp/dstudio-stage-guard',4184);
 assert.equal(parseStagingEnv(base).staging888Paid,false);
 assert.equal(parseStagingEnv({...base,DRAMASAKU_STAGING_888API_PAID:'1'}).staging888Paid,false);
 const live={...base,STUDIO_OFFLINE:'0',DRAMASAKU_STAGING_888API_PAID:'1'};
 assert.throws(()=>parseStagingEnv(live),/dedicated reference origin/);
 const media={...live,DRAMASAKU_REFERENCE_MEDIA_ORIGIN:'https://staging-media.example.com'};
 assert.throws(()=>parseStagingEnv({...media,DRAMASAKU_888API_MEDIA_HOSTS:'example.com'}),/888api.xin/);
 assert.equal(parseStagingEnv({...media,DRAMASAKU_888API_MEDIA_HOSTS:'888api.xin'}).staging888Paid,true);
 assert.equal(parseStagingEnv({...media,DRAMASAKU_888API_MEDIA_HOSTS:'888api.xin'}).teamPilotEnabled,false);
 assert.equal(parseStagingEnv({...media,DRAMASAKU_888API_MEDIA_HOSTS:'888api.xin',DRAMASAKU_STAGING_888API_ORIGIN:'https://studio-stg.zetalgo.com'}).staging888Paid,false);
});

test('image opt-in requires online mode, matching staging origin, and approved media',()=>{
 const base={
  DRAMASAKU_DATA_DIR:'/tmp/ds',DRAMASAKU_PUBLIC_ORIGIN:ORIGIN,
  DRAMASAKU_LOCAL_ADMIN_TOKEN:'01234567890123456789',
  DRAMASAKU_VAULT_KEY_B64:Buffer.alloc(32).toString('base64'),
  STUDIO_OFFLINE:'0',DRAMASAKU_STAGING_IMAGE_PAID:'1',
  DRAMASAKU_STAGING_888API_ORIGIN:ORIGIN,
  DRAMASAKU_REFERENCE_MEDIA_ORIGIN:'https://media.example.com',
  DRAMASAKU_888API_MEDIA_HOSTS:'888api.xin'
 };
 assert.equal(parseStagingEnv(base).stagingImagePaid,true);
 assert.equal(parseStagingEnv(base).staging888Paid,false);
 for(const override of [
  {STUDIO_OFFLINE:'1'},{DRAMASAKU_STAGING_IMAGE_PAID:''},
  {DRAMASAKU_STAGING_888API_ORIGIN:''},
  {DRAMASAKU_STAGING_888API_ORIGIN:'https://another.example.com'},
  {DRAMASAKU_REFERENCE_MEDIA_ORIGIN:''},{DRAMASAKU_888API_MEDIA_HOSTS:''}
 ])assert.equal(parseStagingEnv({...base,...override}).stagingImagePaid,false);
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

test('Staging entrypoint (Coolify): exact 5-model readiness (Route 3, Seedance S, HT 2.5 via Hubmodel + HappyWan-720p & Seedance 720p JM via 888API), UI/price/contract checks, paid OFF, Admin/Member isolated, and honest fail-closed missing-model behavior',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'ds-staging-5models-'));
 const port=await freePort();
 const MEMBER_TOKEN='staging-member-view-only-2026';
 const HT_ID='seedance-2.5-HT（满血·官链）';
 const ROUTE3_ID='Seedance2.5 · 720P（全参考）';
 const S_ID='seedance2.5-S（全参考）';
 const HW_ID='HappyWan-720p';
 const JM_ID='seedance2.5-720p-jm';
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
   return Response.json({data:[{id:HW_ID},{id:JM_ID},{id:'HappyWan-720p-XD'}]});
  }
  if(u.origin==='https://huatianli.cc'&&u.pathname==='/v1/models'){
   return Response.json({data:[{id:ROUTE3_ID},{id:S_ID},{id:HT_ID},{id:'seedance-2.5-HT(按次)'}]});
  }
  paidCalls++;
  throw new Error('UNEXPECTED_STAGING_FETCH '+url);
 };

 // Helper to evaluate real UI sdSyncFormats + sdCatalogPriceEstimate from apps/control-server/app.js
 const appJsSrc=await readFile(new URL('../apps/control-server/app.js',import.meta.url),'utf8');
 const uiSlice=appJsSrc.slice(appJsSrc.indexOf('function sdParseModelInfo('),appJsSrc.indexOf('function sdUpdateEstimateDisplay('));
 function evalUiModelChoices(catalog,status){
  const options={};
  const els=new Map();
  const get=id=>{if(!els.has(id))els.set(id,{value:'',disabled:false,hidden:false,textContent:'',replaceChildren(){},append(){}});return els.get(id);};
  const ctx=vm.createContext({
   $:get,
   sdCatalog:structuredClone(catalog),
   sdOptions:(id,list)=>{options[id]=list;},
   sdText:()=>{},
   sdRevise:()=>{},
   sdInvalidate:()=>{},
   videoText:(id)=>id,
   document:{createElement:()=>({className:'',textContent:'',append(){}})},
  });
  vm.runInContext(uiSlice,ctx);
  ctx.sdSyncFormats(status);
  return {choices:options['sd-model']||[],catalogModels:ctx.sdCatalog.models,prices:(models,state)=>ctx.sdComparisonPrices(models,state),estimate:(model,res,sec)=>ctx.sdCatalogPriceEstimate(model,res,sec)};
 }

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

  // Check Hubmodel connection: Route 3 + Seedance S matched, HT exact live ID in catalogCandidates (HT(按次) excluded)
  const testHub=await httpCall({port,path:'/api/key-pools/test',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{keyId:kHub.json.key.id}});
  assert.equal(testHub.status,200);
  assert.deepEqual(testHub.json.matchingVideoModels.sort(),[ROUTE3_ID,S_ID].sort());
  assert.deepEqual(testHub.json.catalogCandidates.map(c=>c.id),[HT_ID]);
  assert.equal(testHub.json.generationCalls,0);

  // Check 888API connection: exact 2 models (HappyWan-720p & seedance2.5-720p-jm), XD excluded, 0 generation calls
  const test888=await httpCall({port,path:'/api/key-pools/test',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{keyId:k888.json.key.id}});
  assert.equal(test888.status,200);
  assert.equal(test888.json.state,'connected');
  assert.deepEqual(test888.json.matchingVideoModels.sort(),[HW_ID,JM_ID].sort());
  assert.equal(test888.json.generationCalls,0);

  // Video status & catalog in real staging (paid OFF, NO implicit HT pilot):
  // Exact 5 models represented (Route 3, Seedance S, HappyWan-720p, Seedance 720p JM + HT candidate), decoys absent
  const vCatalog=await httpCall({port,path:'/api/video/catalog',host:PUBLIC_HOST,cookie:adminCookie});
  const vStatus=await httpCall({port,path:'/api/video/status',host:PUBLIC_HOST,cookie:adminCookie});
  assert.equal(vCatalog.status,200);
  assert.equal(vStatus.status,200);
  assert.equal(vStatus.json.enabled,false);
  assert.deepEqual(vStatus.json.availableModels,[]);
  assert.equal(vStatus.json.paidBlockReason,'HUBMODEL_WALLET_UNVERIFIED');
  assert.deepEqual(vStatus.json.catalogModels.sort(),[HW_ID,JM_ID,ROUTE3_ID,HT_ID,S_ID].sort());
  assert.deepEqual(vStatus.json.candidateModels.map(c=>c.id),[HT_ID]);
  assert.equal(vStatus.json.candidateModels[0].dispatchAllowed,false);
  assert.deepEqual(vStatus.json.availableModelsByProvider['888api'].sort(),[HW_ID,JM_ID].sort());

  // Verify real UI sdSyncFormats produces EXACT 5 model choices + exact official labels & matching Rupiah estimates
  const ui5=evalUiModelChoices(vCatalog.json,vStatus.json);
  assert.deepEqual(ui5.choices.map(c=>c.id).sort(),[HW_ID,JM_ID,ROUTE3_ID,HT_ID,S_ID].sort());
  const hwChoice=ui5.choices.find(c=>c.id===HW_ID);
  assert.ok(hwChoice.label.startsWith('HappyWan-720p'));
  assert.doesNotMatch(hwChoice.label,/non-XD/i);
  const jmChoice=ui5.choices.find(c=>c.id===JM_ID);
  assert.ok(jmChoice.label.startsWith('Seedance 720p JM'));
  const byId=id=>ui5.catalogModels.find(m=>m.id===id);
  assert.equal(byId(HW_ID).label,'HappyWan-720p');
  assert.doesNotMatch(byId(HW_ID).shortInfo||'',/non-XD/i);
  assert.equal(byId(JM_ID).label,'Seedance 720p JM');
  assert.equal(ui5.estimate(byId(ROUTE3_ID),'720p',5),'Perkiraan biaya: Rp6.416 untuk 5 detik');
  assert.equal(ui5.estimate(byId(S_ID),'720p',5),'Perkiraan biaya: Rp4.799 untuk 5 detik');
  assert.equal(ui5.estimate(byId(HT_ID),'480p',5),'Perkiraan biaya: Rp4.113 untuk 5 detik');
  assert.equal(ui5.estimate(byId(HT_ID),'720p',5),'Perkiraan biaya: Rp6.170 untuk 5 detik');
  assert.equal(ui5.estimate(byId(HW_ID),'720p',5),'Perkiraan biaya: Rp3.839 untuk 5 detik');
  assert.equal(ui5.estimate(byId(HW_ID),'720p',45),'Perkiraan biaya: Rp34.549 untuk 45 detik');
  assert.equal(ui5.estimate(byId(JM_ID),'720p',4),'Perkiraan biaya: Rp3.619 untuk 4 detik');
  assert.equal(ui5.estimate(byId(JM_ID),'720p',5),'Perkiraan biaya: Rp4.524 untuk 5 detik');
  assert.equal(ui5.estimate(byId(JM_ID),'720p',30),'Perkiraan biaya: Rp27.146 untuk 30 detik');
  const prices=state=>JSON.parse(JSON.stringify(ui5.prices([byId(JM_ID),byId(HT_ID)],{[JM_ID]:state})));
  for(const state of ['ready','waiting','off'])assert.deepEqual(prices(state),[{label:'Seedance 720p JM',state,minDuration:4,maxDuration:30,minRp:3619,maxRp:27146}]);

  // Paid control reports BOTH 888API (2 models) & HT catalog presence read-only without enabling paid dispatch
  const paidCtrl=await httpCall({port,path:'/api/hubmodel/paid-control',host:PUBLIC_HOST,cookie:adminCookie});
  assert.equal(paidCtrl.status,200);
  assert.equal(paidCtrl.json.enabled,false);
  assert.equal(paidCtrl.json.canEnable,false);
  assert.equal(paidCtrl.json.api888CatalogReady,true);
  assert.equal(paidCtrl.json.htCatalogPresent,true);
  assert.deepEqual(paidCtrl.json.candidateModels,[HT_ID]);
  assert.deepEqual(paidCtrl.json.availableModelsByProvider['888api'].sort(),[HW_ID,JM_ID].sort());

  // Admin toggle OFF hides seedance2.5-720p-jm from catalogModels; toggle ON restores it
  assert.equal((await httpCall({port,path:'/api/admin/models',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{provider:'888api',model:JM_ID,enabled:false}})).status,200);
  const vOff=await httpCall({port,path:'/api/video/status',host:PUBLIC_HOST,cookie:adminCookie});
  assert.ok(!vOff.json.catalogModels.includes(JM_ID));
  assert.ok(vOff.json.catalogModels.includes(HW_ID));
  assert.equal((await httpCall({port,path:'/api/admin/models',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{provider:'888api',model:JM_ID,enabled:true}})).status,200);

  // Zero-cost local preview/contract checks for ALL 5 models (0 outbound, 0 paid):
  const png=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082','hex');
  const up=await httpCall({port,path:'/api/seedance/assets?name=ref.png',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/octet-stream',body:png});
  assert.equal(up.status,201);
  const imgId=up.json.asset.id;

  // 1) Route 3 (4s minimum, 720p, 20.000 app limit)
  const testR3=await httpCall({port,path:'/api/video/test',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{model:ROUTE3_ID,mode:'text_to_video',resolution:'720p',duration:4,ratio:'9:16',prompt:'Route 3 4 detik.',assets:[]}});
  assert.equal(testR3.status,200);
  assert.equal(testR3.json.estimate,Math.round(0.468*4*2742));
  assert.equal(testR3.json.promptMaxChars,20000);
  assert.equal(testR3.json.paidCalls,0);

  // 2) Seedance S (5s minimum, 720p, 8.000 verified limit)
  const testS=await httpCall({port,path:'/api/video/test',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{model:S_ID,mode:'text_to_video',resolution:'720p',duration:5,ratio:'9:16',prompt:'s'.repeat(8000),assets:[]}});
  assert.equal(testS.status,200);
  assert.equal(testS.json.estimate,4799);
  assert.equal(testS.json.promptMaxChars,8000);
  const testSOver=await httpCall({port,path:'/api/video/test',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{model:S_ID,mode:'text_to_video',resolution:'720p',duration:5,ratio:'9:16',prompt:'s'.repeat(8001),assets:[]}});
  assert.equal(testSOver.status,422);
  assert.equal(testSOver.json.error,'INVALID_PROMPT');

  // 3) HT 2.5 (seedance-2.5-HT（满血·官链）): verified 480p 5s 9:16 bound = ¥1.50 (Rp4.113); 720p card-only; wrong ratio/variant rejected
  const testHt480=await httpCall({port,path:'/api/video/test',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{model:HT_ID,mode:'reference',resolution:'480p',duration:5,ratio:'9:16',prompt:'Adegan KRL @image1 HT 480p.',assets:[{assetId:imgId,role:'reference_image'}]}});
  assert.equal(testHt480.status,200,JSON.stringify(testHt480.json));
  assert.equal(testHt480.json.estimate,4113);
  assert.equal(testHt480.json.estimateCny,'1.50');
  assert.equal(testHt480.json.testedBounds.withinVerifiedBound,true);
  assert.equal(testHt480.json.paidCalls,0);
  const testHt720=await httpCall({port,path:'/api/video/test',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{model:HT_ID,mode:'text_to_video',resolution:'720p',duration:5,ratio:'9:16',prompt:'HT 720p card preview.',assets:[]}});
  assert.equal(testHt720.status,200);
  assert.equal(testHt720.json.estimate,6170);
  assert.equal(testHt720.json.estimateCny,'2.25');
  assert.equal(testHt720.json.testedBounds.withinVerifiedBound,false);
  assert.equal((await httpCall({port,path:'/api/video/test',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{model:HT_ID,mode:'text_to_video',resolution:'480p',duration:5,ratio:'16:9',prompt:'Wrong ratio',assets:[]}})).status,422);
  assert.equal((await httpCall({port,path:'/api/video/test',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{model:'seedance-2.5-HT(按次)',mode:'text_to_video',resolution:'480p',duration:5,ratio:'9:16',prompt:'Reject wrong HT',assets:[]}})).json.error,'VIDEO_MODEL_NOT_DOCUMENTED');

  // 4) HappyWan-720p (¥0.28/s -> 45s = ¥12.60 / Rp34.549, 15.000/15.001 prompt boundary)
  const prefix='Referensi @image1 adegan KRL malam. ';
  const p15000=prefix+'a'.repeat(15000-[...prefix].length);
  const testOk=await httpCall({port,path:'/api/video/test',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{model:HW_ID,mode:'reference',resolution:'720p',duration:45,ratio:'3:4',prompt:p15000,assets:[{assetId:imgId,role:'reference_image'}]}});
  assert.equal(testOk.status,200,JSON.stringify(testOk.json));
  assert.equal(testOk.json.outboundRequests,0);
  assert.equal(testOk.json.paidCalls,0);
  assert.equal(testOk.json.estimate,34549);
  assert.equal(testOk.json.estimateCny,'12.60');
  assert.equal(testOk.json.promptChars,15000);
  assert.equal(testOk.json.promptMaxChars,15000);
  const test15001=await httpCall({port,path:'/api/video/test',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{model:HW_ID,mode:'reference',resolution:'720p',duration:5,ratio:'9:16',prompt:p15000+'x',assets:[{assetId:imgId,role:'reference_image'}]}});
  assert.equal(test15001.status,422);
  assert.equal(test15001.json.error,'INVALID_PROMPT');
  const testXd=await httpCall({port,path:'/api/video/test',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{model:'HappyWan-720p-XD',mode:'text_to_video',resolution:'720p',duration:5,ratio:'9:16',prompt:'Tolak XD',assets:[]}});
  assert.equal(testXd.status,422);
  assert.equal(testXd.json.error,'VIDEO_MODEL_NOT_DOCUMENTED');

  // 5) Seedance 720p JM (seedance2.5-720p-jm, ¥0.33/s -> 30s = ¥9.90 / Rp27.146, 21:9 ratio, 15.000/15.001 prompt)
  const testJm=await httpCall({port,path:'/api/video/test',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{model:JM_ID,mode:'reference',resolution:'720p',duration:30,ratio:'21:9',prompt:p15000,assets:[{assetId:imgId,role:'reference_image'}]}});
  assert.equal(testJm.status,200,JSON.stringify(testJm.json));
  assert.equal(testJm.json.outboundRequests,0);
  assert.equal(testJm.json.paidCalls,0);
  assert.equal(testJm.json.estimate,27146);
  assert.equal(testJm.json.estimateCny,'9.90');
  assert.equal(testJm.json.promptChars,15000);
  assert.equal(testJm.json.promptMaxChars,15000);
  const testJm15001=await httpCall({port,path:'/api/video/test',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{model:JM_ID,mode:'reference',resolution:'720p',duration:4,ratio:'16:9',prompt:p15000+'x',assets:[{assetId:imgId,role:'reference_image'}]}});
  assert.equal(testJm15001.status,422);
  assert.equal(testJm15001.json.error,'INVALID_PROMPT');

  // Previz supports both 888API models (HappyWan-720p 2–45s & Seedance 720p JM 4–30s 6 ratios) + Hubmodel
  const previzTargetsRes=await httpCall({port,path:'/api/previz/targets',host:PUBLIC_HOST,cookie:adminCookie});
  assert.equal(previzTargetsRes.status,200);
  const hwTarget=previzTargetsRes.json.targets.find(t=>t.id===HW_ID);
  assert.ok(hwTarget);
  assert.equal(hwTarget.maxSeconds,45);
  assert.deepEqual(hwTarget.ratios,['16:9','9:16','1:1','4:3','3:4']);
  const jmTarget=previzTargetsRes.json.targets.find(t=>t.id===JM_ID);
  assert.ok(jmTarget);
  assert.equal(jmTarget.minSeconds,4);
  assert.equal(jmTarget.maxSeconds,30);
  assert.deepEqual(jmTarget.ratios,['16:9','9:16','1:1','21:9','4:3','3:4']);
  const previzPlan=await httpCall({port,path:'/api/previz/plan',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{model:JM_ID,ratio:'21:9',seconds:60,story:'Faisal dan Sabrina berhenti di gerbong KRL. Oji memberi tanda diam saat siluet muncul di pintu penghubung.'}});
  assert.equal(previzPlan.status,200);
  assert.equal(previzPlan.json.clips.length,2);

  // Paid submit remains strictly blocked (409) for ALL 5 models (zero implicit HT pilot!)
  for(const model of [ROUTE3_ID,S_ID,HT_ID,HW_ID,JM_ID]){
   const sub=await httpCall({port,path:'/api/video/submit',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:adminCookie,csrf:adminCsrf,contentType:'application/json',body:{input:{model,mode:'text_to_video',resolution:model===HT_ID?'480p':'720p',duration:5,ratio:'9:16',prompt:'Paid must stay OFF'}}});
   assert.equal(sub.status,409,`Expected 409 on paid submit for ${model}`);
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
   ['/api/admin/models',{provider:'888api',model:JM_ID,enabled:false}],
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

 // Scenario B: Honest fail-closed behavior when keys omit HT and seedance2.5-720p-jm
 const dirPartial=await mkdtemp(join(tmpdir(),'ds-staging-partial-'));
 const portPartial=await freePort();
 const fetchPartial=async(url)=>{
  const u=new URL(url);
  if(u.origin==='https://888api.xin'&&u.pathname==='/v1/models')return Response.json({data:[{id:HW_ID}]});
  if(u.origin==='https://huatianli.cc'&&u.pathname==='/v1/models')return Response.json({data:[{id:ROUTE3_ID},{id:S_ID}]});
  throw new Error('UNEXPECTED '+url);
 };
 const instPartial=await startStagingConsole({env:baseEnv(dirPartial,portPartial),keyTestFetchImpl:fetchPartial});
 try{
  const l=await httpCall({port:portPartial,path:'/api/login',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,contentType:'application/json',body:{token:UNIQUE_PASS}});
  const ck=l.headers['set-cookie'][0].split(';')[0],cs=l.json.csrf;
  await httpCall({port:portPartial,path:'/api/key-pools',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:ck,csrf:cs,contentType:'application/json',body:{group:'video',provider:'hubmodel',label:'Hub No HT',secret:'sk-hub-no-ht-123456'}});
  await httpCall({port:portPartial,path:'/api/key-pools',method:'POST',host:PUBLIC_HOST,origin:ORIGIN,cookie:ck,csrf:cs,contentType:'application/json',body:{group:'video',provider:'888api',label:'888 No JM',secret:'sk-888-no-jm-123456'}});
  const cat=await httpCall({port:portPartial,path:'/api/video/catalog',host:PUBLIC_HOST,cookie:ck});
  const st=await httpCall({port:portPartial,path:'/api/video/status',host:PUBLIC_HOST,cookie:ck});
  const pc=await httpCall({port:portPartial,path:'/api/hubmodel/paid-control',host:PUBLIC_HOST,cookie:ck});
  assert.deepEqual(st.json.candidateModels,[]);
  assert.equal(pc.json.htCatalogPresent,false);
  assert.deepEqual(pc.json.candidateModels,[]);
  assert.deepEqual(pc.json.availableModelsByProvider['888api'],[HW_ID]);
  // UI honestly shows ONLY the 3 models present on the keys (no phantom HT, no phantom seedance2.5-720p-jm)
  const ui3=evalUiModelChoices(cat.json,st.json);
  assert.deepEqual(ui3.choices.map(c=>c.id).sort(),[HW_ID,ROUTE3_ID,S_ID].sort());
  assert.ok(!ui3.choices.some(c=>c.id===HT_ID||c.id===JM_ID));
 }finally{
  await instPartial.close();
  await rm(dirPartial,{recursive:true,force:true});
 }
});

test('stale .console.lock carrying our own PID (killed Docker PID 1) is reclaimed on startup, while an actively held lock is still rejected',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'ds-staging-stale-pid-'));
 const port=await freePort();
 const lockFile=join(dir,'.console.lock');
 try{
  // Simulate a killed container leaving behind .console.lock with our own PID (e.g. PID 1 in Docker)
  await writeFile(lockFile,JSON.stringify({pid:process.pid,startedAt:'2026-12-22T10:27:00.000Z'}),{mode:0o600});
  const inst=await startStagingConsole({env:baseEnv(dir,port)});
  try{
   const health=await httpCall({port,path:'/api/health',host:`127.0.0.1:${port}`});
   assert.equal(health.status,200);
   assert.equal(health.json.ok,true);
   // While this process holds the lock, a second start on the same data dir must still be rejected
   const port2=await freePort();
   await assert.rejects(()=>startStagingConsole({env:baseEnv(dir,port2)}),/STAGING_INSTANCE_LOCKED/);
  }finally{
   await inst.close();
  }
 }finally{
  await rm(dir,{recursive:true,force:true});
 }
});
