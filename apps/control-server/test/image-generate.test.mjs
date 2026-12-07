import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,rename,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createLocalConsole} from '../server.mjs';
import {createImageEngine} from '../image-engine.mjs';

// S2: generate gambar AI via Hubmodel (gpt-image-2, Rp548/gambar).
// Endpoint terverifikasi docs resmi: POST /v1/images/generations|edits.
const pngB64='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const pngBytes=Buffer.from(pngB64,'base64');
const key={id:'a'.repeat(24),group:'video',provider:'hubmodel'};
const engineHarness=(fetchImpl,select=async()=>key)=>createImageEngine({keyPools:{getForInternalTask:async()=>'mock-hubmodel-secret-123456'},capabilities:{select,authorize:async()=>{}},fetchImpl});

test('image engine: generations tanpa referensi, Bearer Hubmodel, tanpa secret di hasil',async()=>{
 const calls=[];
 const engine=engineHarness(async(url,opts)=>{calls.push([url,opts]);return Response.json({data:[{b64_json:pngB64}]});});
 const result=await engine.generate({input:{model:'gpt-image-2',prompt:'Ruangan merah',size:'1024x1024',references:[]},consent:'I_ACCEPT_PROVIDER_CHARGES',resolveAsset:()=>null,readAsset:async()=>{throw Error('no');}});
 assert.equal(calls[0][0],'https://huatianli.cc/v1/images/generations');
 assert.equal(calls[0][1].headers.authorization,'Bearer mock-hubmodel-secret-123456');
 assert.deepEqual(result.bytes,pngBytes);assert.equal(result.mime,'image/png');
 assert.match(result.requestHash,/^[a-f0-9]{64}$/);
 assert.ok(!JSON.stringify(result).includes('mock-hubmodel-secret'));
});
test('image engine: edits dengan referensi; consent wajib; 402 dan payload rusak ditolak',async()=>{
 let calls=0;
 const engine=engineHarness(async()=>{calls++;return Response.json({data:[{b64_json:pngB64}]});});
 const resolveAsset=()=>({id:'b'.repeat(24),kind:'image',mime:'image/png',bytes:pngBytes.length,sha256:'a'.repeat(64)});
 const readAsset=async()=>({bytes:pngBytes,asset:{id:'b'.repeat(24),kind:'image',mime:'image/png',bytes:pngBytes.length,sha256:'a'.repeat(64)}});
 const result=await engine.generate({input:{model:'gpt-image-2',prompt:'Edit @Image 1',size:'1024x1024',references:['b'.repeat(24)]},consent:'I_ACCEPT_PROVIDER_CHARGES',resolveAsset,readAsset});
 assert.equal(calls,1);assert.equal(result.mime,'image/png');
 await assert.rejects(engine.generate({input:{model:'gpt-image-2',prompt:'x'},consent:'NO',resolveAsset,readAsset}),e=>e.code==='PAID_CONSENT_REQUIRED');
 await assert.rejects(engineHarness(async()=>new Response('',{status:402})).generate({input:{model:'gpt-image-2',prompt:'x'},consent:'I_ACCEPT_PROVIDER_CHARGES',resolveAsset:()=>null,readAsset}),e=>e.code==='IMAGE_PROVIDER_BALANCE');
 await assert.rejects(engineHarness(async()=>Response.json({data:[]})).generate({input:{model:'gpt-image-2',prompt:'x'},consent:'I_ACCEPT_PROVIDER_CHARGES',resolveAsset:()=>null,readAsset}),e=>e.code==='IMAGE_PROVIDER_INVALID');
 await assert.rejects(engineHarness(async()=>{throw Error('boom');},async()=>null).generate({input:{model:'gpt-image-2',prompt:'x'},consent:'I_ACCEPT_PROVIDER_CHARGES',resolveAsset:()=>null,readAsset}),e=>e.code==='IMAGE_NO_ACTIVE_KEY');
});

const httpHarness=async({imageFetch}={})=>{
 const root=await mkdtemp(join(tmpdir(),'ds-image-http-'));
 let imageCalls=0;
 const app=createLocalConsole({port:43000+Math.floor(Math.random()*9000),teamLogin:true,managedVideo:true,adminToken:'local-image-operator-1234567890',vaultKey:randomBytes(32).toString('base64'),vaultFile:join(root,'vault.enc.json'),
  imageFetchImpl:imageFetch??(async()=>{imageCalls++;return Response.json({data:[{b64_json:pngB64}]});}),
  keyTestFetchImpl:async()=>Response.json({data:[{id:'gpt-image-2'},{id:'seedance2.5-S（全参考）'},{id:'deepseek-v4-flash'}]})});
 await app.listen();
 const origin=`http://127.0.0.1:${app.server.address().port}`;
 const login=await fetch(origin+'/api/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({token:'654321'})});
 assert.equal(login.status,200);
 const cookie=login.headers.get('set-cookie').split(';')[0],csrf=(await login.json()).csrf;
 const auth=async(path,body)=>{
  const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{origin,'content-type':'application/json',cookie,'x-dramasaku-csrf':csrf},body:body?JSON.stringify(body):undefined});
  const ct=r.headers.get('content-type')||'';
  return {status:r.status,json:ct.includes('json')?await r.json():await r.text()};
 };
 return {root,app,auth,getImageCalls:()=>imageCalls,close:async()=>{if(app.server.listening)await new Promise(r=>app.server.close(r));await rm(root,{recursive:true,force:true});}};
};
test('image HTTP: status live, generate hold -> settle Rp548 -> aset tersimpan',async()=>{
 const h=await httpHarness();try{
  const status=await h.auth('/api/image/status');
  assert.equal(status.status,200);assert.equal(status.json.configured,false,'belum ada key: belum terkonfigurasi');
  const keyRes=await h.auth('/api/key-pools',{group:'creative',provider:'hubmodel',label:'Hubmodel Foto',secret:'mock-hubmodel-image-secret-123456',dailyLimit:100,priority:1});
  assert.equal(keyRes.status,201);
  const status2=await h.auth('/api/image/status');
  assert.equal(status2.json.configured,true);assert.equal(status2.json.liveAvailable,true);assert.deepEqual(status2.json.models,['gpt-image-2']);
  const fund=await h.auth('/api/credits/fund',{owner:'local-admin',kind:'allocation',amount:10000,reference:'TES-IMG-001'});
  assert.equal(fund.status,200,JSON.stringify(fund.json));
  const gen=await h.auth('/api/images/generate',{input:{model:'gpt-image-2',prompt:'Ruangan merah',size:'1024x1024',references:[]},consent:'I_ACCEPT_PROVIDER_CHARGES'});
  assert.equal(gen.status,201,JSON.stringify(gen.json));assert.equal(gen.json.charged,548);
  assert.equal(gen.json.asset.kind,'image');
  assert.equal(h.getImageCalls(),1);
  const me=await h.auth('/api/credits/me');
  assert.equal(me.json.available,10000-548,'saldo berkurang Rp548 setelah settle');
  const admin=await h.auth('/api/credits/admin');
  const usage=admin.json.usage.find(u=>u.studio==='image');
  assert.equal(usage.state,'settled');assert.equal(usage.charged,548);assert.equal(usage.provider,'hubmodel');
  const assets=await h.auth('/api/seedance/assets');
  assert.ok(assets.json.assets.some(a=>a.id===gen.json.asset.id),'gambar hasil harus ada di Aset');
 }finally{await h.close();}
});
test('image HTTP: tanpa consent 403; timeout ambigu mempertahankan hold tanpa submit ulang',async()=>{
 const h=await httpHarness({imageFetch:async()=>{throw Error('provider down');}});try{
  await h.auth('/api/key-pools',{group:'creative',provider:'hubmodel',label:'Hubmodel Foto',secret:'mock-hubmodel-image-secret-123456',dailyLimit:100,priority:1});
  await h.auth('/api/credits/fund',{owner:'local-admin',kind:'allocation',amount:10000,reference:'TES-IMG-002'});
  const noConsent=await h.auth('/api/images/generate',{input:{model:'gpt-image-2',prompt:'x'},consent:'NO'});
  assert.equal(noConsent.status,403);assert.equal(noConsent.json.error,'PAID_CONSENT_REQUIRED');
  const failed=await h.auth('/api/images/generate',{input:{model:'gpt-image-2',prompt:'Ruangan merah'},consent:'I_ACCEPT_PROVIDER_CHARGES'});
  assert.equal(failed.status,502);assert.equal(failed.json.error,'IMAGE_SUBMISSION_UNKNOWN');
  const me=await h.auth('/api/credits/me');
  assert.equal(me.json.available,10000-548);
  assert.equal(me.json.held,548);
  const jobs=await h.auth('/api/images/jobs');assert.equal(jobs.json.jobs[0].state,'submission_unknown');
  const admin=await h.auth('/api/credits/admin');
  assert.equal(admin.json.usage.filter(u=>u.studio==='image').length,1);
  assert.equal(admin.json.usage.find(u=>u.studio==='image').state,'pending');
 }finally{await h.close();}
});

test('image HTTP restores received output on reload after gallery storage failure, no second provider call',async()=>{
 let h,submits=0;
 h=await httpHarness({imageFetch:async()=>{
  submits++;const idx=join(h.root,'seedance-assets','index.json');await rename(idx,idx+'.saved');await mkdir(idx);
  return Response.json({data:[{b64_json:pngB64}]});
 }});
 try{
  await h.auth('/api/key-pools',{group:'creative',provider:'hubmodel',label:'Fixture Foto',secret:'mock-hubmodel-recovery-fixture'});
  await h.auth('/api/credits/fund',{owner:'local-admin',kind:'allocation',amount:10000,reference:'FIXTURE-RECOVERY'});
  const result=await h.auth('/api/images/generate',{input:{model:'gpt-image-2',prompt:'Test recovery'},consent:'I_ACCEPT_PROVIDER_CHARGES'});
  assert.equal(result.status,202);assert.equal(result.json.state,'result_received');
  assert.equal((await h.auth('/api/seedance/assets')).json.assets.length,0);
  const idx=join(h.root,'seedance-assets','index.json');await rm(idx,{recursive:true});await rename(idx+'.saved',idx);
  const jobs=await h.auth('/api/images/jobs');assert.equal(jobs.json.jobs[0].state,'ready');
  await h.auth('/api/images/jobs');assert.equal(submits,1);
  assert.equal((await h.auth('/api/seedance/assets')).json.assets.length,1);
  const account=(await h.auth('/api/credits/me')).json;assert.equal(account.spent,548);assert.equal(account.held,0);
 }finally{await h.close();}
});
