import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createLocalConsole} from '../server.mjs';
import {consoleOptions} from '../../../scripts/console-options.mjs';
import {createPaidTestSession,estimatePaidTestCostCny} from '../paid-test-session.mjs';

const MODEL_S='seedance2.5-S（全参考）';
const MODEL_ROUTE3='Seedance2.5 · 720P（全参考）';
const ORIGIN='https://studio-test.example.com';

async function login(base,token,hostHeader){
 const headers={'content-type':'application/json',origin:hostHeader?ORIGIN:base};
 if(hostHeader)headers.host=hostHeader;
 const res=await fetch(base+'/api/login',{method:'POST',headers,body:JSON.stringify({token})});
 assert.equal(res.status,200);
 const body=await res.json();
 const cookie=res.headers.get('set-cookie').split(';')[0];
 return {cookie,csrf:body.csrf};
}

test('consoleOptions requires valid DRAMASAKU_MANUAL_TEST_CAP_CNY only when opt-in enabled',()=>{
 assert.equal(consoleOptions({}).paidTestSession,null);
 assert.throws(()=>consoleOptions({DRAMASAKU_PAID_TEST_SESSION:'2'}),/DRAMASAKU_PAID_TEST_SESSION/);
 assert.throws(()=>consoleOptions({DRAMASAKU_PAID_TEST_SESSION:'1'}),/DRAMASAKU_MANUAL_TEST_CAP_CNY/);
 assert.throws(()=>consoleOptions({DRAMASAKU_PAID_TEST_SESSION:'1',DRAMASAKU_MANUAL_TEST_CAP_CNY:'0'}),/DRAMASAKU_MANUAL_TEST_CAP_CNY/);
 const parsed=consoleOptions({STUDIO_OFFLINE:'0',DRAMASAKU_PAID_TEST_SESSION:'1',DRAMASAKU_MANUAL_TEST_CAP_CNY:'33.82',DRAMASAKU_PUBLIC_ORIGIN:ORIGIN});
 assert.deepEqual(parsed.paidTestSession,{enabled:true,manualCapCny:33.82});
 assert.equal(parsed.videoEnabled,true);
});

test('paidTestSession unit: exact official CNY rates without margin, hold, auto-settle, unknown lock, release',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'ds-paid-test-unit-'));
 try{
  const estS=estimatePaidTestCostCny(MODEL_S,5);
  assert.equal(estS.costCny,1.75);
  const estR3=estimatePaidTestCostCny(MODEL_ROUTE3,5);
  assert.equal(estR3.costCny,2.34);
  assert.equal(estimatePaidTestCostCny('unverified-ht-model',5),null);

  const session=createPaidTestSession({file:join(dir,'paid-test-session.json'),manualCapCny:33.82});
  await session.init();
  const w0=session.walletStatus();
  assert.equal(w0.state,'manual_test_cap');
  assert.equal(w0.label,'batas tes manual');
  assert.equal(w0.isLiveBalance,false);
  assert.equal(w0.balance,null);
  assert.equal(w0.manualCapCny,33.82);
  assert.equal(w0.availableCny,33.82);

  await session.hold('job1',{model:MODEL_S,duration:5,costMcny:estS.costMcny,unitPriceCny:estS.unitPriceCny,basis:estS.basis});
  assert.equal(session.walletStatus().heldCny,1.75);
  assert.equal(session.walletStatus().availableCny,32.07);

  // Automatic reconciliation with provider receipt settles cleanly and allows next job
  await session.settle('job1',{providerTaskId:'task_1',actualDurationSeconds:5,providerCostCny:1.75});
  const w1=session.walletStatus();
  assert.equal(w1.spentCny,1.75);
  assert.equal(w1.heldCny,0);
  assert.equal(w1.availableCny,32.07);
  assert.equal(w1.nextJobBlocked,false);

  // Missing official debit evidence: hold stays locked, labeled "debit belum terverifikasi", blocks next job
  await session.hold('job_unv',{model:MODEL_S,duration:5,costMcny:estS.costMcny,unitPriceCny:estS.unitPriceCny,basis:estS.basis});
  await session.settle('job_unv',{providerTaskId:'task_unv',actualDurationSeconds:5,providerCostCny:null});
  const wUnv=session.walletStatus();
  assert.equal(wUnv.heldCny,1.75);
  assert.equal(wUnv.unverifiedDebitCount,1);
  assert.equal(wUnv.debitStatus,'debit belum terverifikasi');
  assert.equal(wUnv.nextJobBlocked,true);
  assert.equal(wUnv.nextJobBlockReason,'PAID_TEST_DEBIT_UNVERIFIED');
  assert.equal(session.jobRecord('job_unv').status,'debit_unverified');
  assert.equal(session.jobRecord('job_unv').debitMessage,'debit belum terverifikasi');
  await assert.rejects(()=>session.hold('job_blocked',{model:MODEL_S,duration:5,costMcny:estS.costMcny,unitPriceCny:estS.unitPriceCny,basis:estS.basis}),/PAID_TEST_DEBIT_UNVERIFIED/);

  // Once official receipt arrives, job_unv settles and next jobs unlock
  await session.settle('job_unv',{providerTaskId:'task_unv',actualDurationSeconds:5,providerCostCny:1.75});
  assert.equal(session.walletStatus().nextJobBlocked,false);
  assert.equal(session.walletStatus().spentCny,3.5);
  assert.equal(session.walletStatus().availableCny,30.32);

  // Ambiguous submit keeps hold locked (no auto-retry, no double-spend)
  await session.hold('job2',{model:MODEL_ROUTE3,duration:5,costMcny:estR3.costMcny,unitPriceCny:estR3.unitPriceCny,basis:estR3.basis});
  await session.markUnknown('job2');
  const w2=session.walletStatus();
  assert.equal(w2.heldCny,2.34);
  assert.equal(w2.unknownCount,1);
  assert.equal(w2.nextJobBlocked,true);
  assert.equal(w2.availableCny,27.98);

  // Persists across restart
  const reloaded=createPaidTestSession({file:join(dir,'paid-test-session.json'),manualCapCny:33.82});
  await reloaded.init();
  assert.equal(reloaded.walletStatus().spentCny,3.5);
  assert.equal(reloaded.walletStatus().heldCny,2.34);
  assert.equal(reloaded.walletStatus().availableCny,27.98);
 }finally{await rm(dir,{recursive:true,force:true});}
});

import {createServer as createNetServer} from 'node:net';
async function freePort(){
 return await new Promise((resolve,reject)=>{
  const s=createNetServer();
  s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});
  s.on('error',reject);
 });
}
test('opt-in paid test session HTTP: signed media without PIN, CNY preview, dedup submit, non-video stays locked',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'ds-paid-test-http-'));
 const port=await freePort();
 const adminToken='local-paid-test-operator-token-2026';
 const vaultKey=randomBytes(32).toString('base64');
 let submitCalls=0;
 let lastSubmittedPayload=null;
 const catalogFetch=async(url,opts)=>{
  assert.equal(opts.method,'GET');
  return Response.json({data:[{id:MODEL_S},{id:MODEL_ROUTE3},{id:'some-ht-model'}]});
 };
 const channelFetch=async(url,opts)=>{
  if(opts.method==='POST'&&url.endsWith('/v1/video/generations')){
   submitCalls++;
   lastSubmittedPayload=JSON.parse(opts.body);
   return Response.json({task_id:'hub_task_optin_001'});
  }
  if(opts.method==='GET'&&url.includes('hub_task_optin_001')){
   return Response.json({status:'running',progress:25});
  }
  throw Error('Unexpected outbound URL: '+url);
 };
 const app=createLocalConsole({
  port,
  internalTeam:true,
  managedVideo:true,
  videoEnabled:true,
  videoCapabilityVerified:true,
  readOnlyEnabled:true,
  publicOrigin:ORIGIN,
  paidTestSession:{enabled:true,manualCapCny:33.82},
  adminToken,
  vaultKey,
  vaultFile:join(dir,'vault.enc.json'),
  keyTestFetchImpl:catalogFetch,
  channelFetch,
 });
 await app.listen();
 const base=`http://127.0.0.1:${port}`;
 try{
  const health=await(await fetch(base+'/api/health')).json();
  assert.equal(health.ok,true);
  assert.equal(health.paidTestSession,true);
  assert.equal(health.paidCallsEnabled,true);

  const auth=await login(base,adminToken);
  const req=(path,method='GET',body)=>fetch(base+path,{
   method,
   headers:{cookie:auth.cookie,'x-dramasaku-csrf':auth.csrf,origin:base,...(body?{'content-type':'application/json'}:{})},
   body:body?JSON.stringify(body):undefined,
  });

  // Wallet reports manual_test_cap with explicit batas tes manual label
  const wallet=await(await req('/api/hubmodel/wallet')).json();
  assert.equal(wallet.state,'manual_test_cap');
  assert.equal(wallet.label,'batas tes manual');
  assert.equal(wallet.balance,null);
  assert.equal(wallet.availableCny,33.82);

  // Non-video paid endpoints remain strictly locked
  const imgBlocked=await req('/api/images/generate','POST',{prompt:'test'});
  assert.equal(imgBlocked.status,409);
  assert.equal((await imgBlocked.json()).error,'HUBMODEL_WALLET_UNVERIFIED');

  // Add Hubmodel video key
  const keyRes=await req('/api/key-pools','POST',{provider:'hubmodel',label:'Test Key',secret:'sk-hubmodel-optin-test-key-123456'});
  assert.equal(keyRes.status,201);

  // Catalog exposes verified official CNY prices without margin
  const catalog=await(await req('/api/video/catalog')).json();
  const sModel=catalog.models.find(m=>m.id===MODEL_S);
  const r3Model=catalog.models.find(m=>m.id===MODEL_ROUTE3);
  assert.equal(sModel.priceVerified,true);
  assert.equal(sModel.unitPriceCny,0.35);
  assert.equal(r3Model.priceVerified,true);
  assert.equal(r3Model.unitPriceCny,0.468);

  // Video status only exposes Seedance S & Route 3 (not HT)
  const status=await(await req('/api/video/status')).json();
  assert.equal(status.paidTestSession,true);
  assert.equal(status.enabled,true);
  assert.deepEqual(status.availableModels.sort(),[MODEL_ROUTE3,MODEL_S].sort());

  // Upload a tiny valid PNG reference asset
  const png=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082','hex');
  const upRes=await fetch(base+'/api/seedance/assets?name=ref.png',{
   method:'POST',
   headers:{cookie:auth.cookie,'x-dramasaku-csrf':auth.csrf,origin:base,'content-type':'application/octet-stream'},
   body:png,
  });
  assert.equal(upRes.status,201);
  const {asset}=await upRes.json();

  // Preview returns exact CNY cost (5s * 0.35 = 1.75) and no missing references
  const input={model:MODEL_S,mode:'reference',prompt:'Test @image1 motion',duration:5,resolution:'720p',ratio:'9:16',generateAudio:false,watermark:false,assets:[{assetId:asset.id,role:'reference_image'}]};
  const prevRes=await req('/api/video/preview','POST',input);
  assert.equal(prevRes.status,200);
  const preview=await prevRes.json();
  assert.equal(preview.costCny,1.75);
  assert.equal(preview.priceVerified,true);
  assert.deepEqual(preview.missingReferences,[]);

  // Submit with expectedCostCny; duplicate submit with same actionId is idempotent
  const actionId='optin-action-id-0001';
  const sub1=await req('/api/video/submit','POST',{input,actionId,expectedCostCny:1.75,expectedRequestHash:preview.requestHash,consent:'I_ACCEPT_PROVIDER_CHARGES'});
  assert.equal(sub1.status,201);
  const body1=await sub1.json();
  assert.equal(body1.wallet.heldCny,1.75);
  assert.equal(body1.wallet.availableCny,32.07);

  const sub2=await req('/api/video/submit','POST',{input,actionId,expectedCostCny:1.75,expectedRequestHash:preview.requestHash,consent:'I_ACCEPT_PROVIDER_CHARGES'});
  assert.equal(sub2.status,201);
  const body2=await sub2.json();
  assert.equal(body2.job.id,body1.job.id);

  // Wait briefly for immediate pump dispatch
  for(let i=0;i<30&&submitCalls===0;i++)await new Promise(r=>setTimeout(r,25));
  assert.equal(submitCalls,1);
  assert.ok(lastSubmittedPayload?.content?.[0]?.image_url?.url?.startsWith(ORIGIN+'/reference-media/'));

  // Signed reference URL can be fetched via public Host WITHOUT session cookie/PIN
  const {request:httpRequest}=await import('node:http');
  const getWithHost=(path,host)=>new Promise((resolve,reject)=>{
   const r=httpRequest({hostname:'127.0.0.1',port,path,method:'GET',headers:{host}},res=>{
    const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));
   });
   r.on('error',reject);r.end();
  });
  const signedUrl=new URL(lastSubmittedPayload.content[0].image_url.url);
  const mediaRes=await getWithHost(signedUrl.pathname,signedUrl.host);
  assert.equal(mediaRes.status,200);
  assert.equal(mediaRes.headers['content-type'],'image/png');

  // Tampered signed URL is rejected, and API remains protected without cookie
  const tampered=await getWithHost(signedUrl.pathname.slice(0,-1)+'0',signedUrl.host);
  assert.equal(tampered.status,404);
  const unauthApi=await getWithHost('/api/hubmodel/wallet',signedUrl.host);
  assert.equal(unauthApi.status,401);
 }finally{
  await new Promise(r=>app.server.close(r));
  await app.videoEngine.close();
  await rm(dir,{recursive:true,force:true});
 }
});
