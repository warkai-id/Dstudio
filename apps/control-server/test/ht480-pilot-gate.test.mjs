import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {createLocalConsole} from '../server.mjs';
import {HT_PILOT_MODEL} from '../team-paid-pilot.mjs';

test('HT 480p 5s controlled 1x pilot: enforces exact model/480p/5s, ¥1.50 estimate, fresh catalog check, and single-submit auto-disarm',async t=>{
 const root=await mkdtemp(join(tmpdir(),'dramasaku-ht-pilot-'));
 const port=43000+Math.floor(Math.random()*9000);
 const adminToken='ht-pilot-admin-token-1234567890';
 const submitCalls=[];
 const app=createLocalConsole({
  port,
  internalTeam:true,
  htPilotEnabled:true,
  managedVideo:true,
  publicOrigin:'https://ht-pilot.example.test',
  channelMediaHosts:{hubmodel:['huatianli.cc']},
  adminToken,
  vaultKey:randomBytes(32).toString('base64'),
  vaultFile:join(root,'credentials.enc.json'),
  keyTestFetchImpl:async()=>Response.json({data:[{id:'seedance2.5-S（全参考）'},{id:HT_PILOT_MODEL}]}),
  channelFetch:async(url,opts)=>{
   if(String(url).endsWith('/models'))return Response.json({data:[{id:'seedance2.5-S（全参考）'},{id:HT_PILOT_MODEL}]});
   submitCalls.push({url:String(url),method:opts?.method,body:opts?.body});
   return Response.json({data:{task_id:'ht-task-mock-001',status:'QUEUED'}});
  },
 });
 await app.listen();
 t.after(async()=>{await new Promise(r=>app.server.close(r));await app.videoEngine.close();await rm(root,{recursive:true,force:true});});

 const base=`http://127.0.0.1:${port}`;
 const login=await fetch(base+'/api/login',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({token:adminToken})});
 assert.equal(login.status,200);
 const cookie=login.headers.get('set-cookie').split(';')[0];
 const csrf=(await login.json()).csrf;
 const call=async(path,method='GET',body)=>{
  const r=await fetch(base+path,{method,headers:{cookie,origin:base,...(method!=='GET'?{'x-dramasaku-csrf':csrf,'content-type':'application/json'}:{})},body:method==='GET'?undefined:JSON.stringify(body||{})});
  return {status:r.status,data:await r.json().catch(()=>({}))};
 };

 const key=await app.keyPools.add({label:'HT Pilot Video Key',provider:'hubmodel',group:'video',secret:'mock-ht-pilot-key-123456'});
 // Check connection (populates fresh catalog check with exact HT ID).
 const check=await call('/api/key-pools/test','POST',{keyId:key.id});
 assert.equal(check.status,200);
 assert.ok(check.data.catalogCandidates.some(c=>c.id===HT_PILOT_MODEL));

 // Deposit ¥1.65 manual pilot allocation and arm.
 const dep=await call('/api/hubmodel/paid-allocation','POST',{amountCny:'1.65',topupRef:'HT-PILOT-REF-001'});
 assert.equal(dep.status,200);
 assert.equal(dep.data.canEnable,true);
 assert.equal(dep.data.estimateCny,'1.50');

 const armed=await call('/api/hubmodel/paid-control','POST',{enabled:true});
 assert.equal(armed.status,200);
 assert.equal(armed.data.enabled,true);

 // Wrong resolution (720p) or wrong duration (4s) must be rejected.
 const badRes=await call('/api/video/preview','POST',{model:HT_PILOT_MODEL,mode:'text_to_video',prompt:'Test 720p',duration:5,ratio:'9:16',resolution:'720p',generateAudio:false,watermark:false,assets:[]});
 assert.equal(badRes.status,422);
 assert.equal(badRes.data.error,'PILOT_ONE_MODEL_FIVE_SECONDS');

 // Exact HT 480p 5s passes preview with ¥1.50 estimate.
 const input={model:HT_PILOT_MODEL,mode:'text_to_video',prompt:'Test HT 480p 5s',duration:5,ratio:'9:16',resolution:'480p',generateAudio:false,watermark:false,assets:[]};
 const preview=await call('/api/video/preview','POST',input);
 assert.equal(preview.status,200);
 assert.equal(preview.data.estimateCny,'1.50');

 // 1x submit succeeds and auto-disarms pilot so 2nd submit is blocked.
 const sub1=await call('/api/video/submit','POST',{input,consent:'I_ACCEPT_PROVIDER_CHARGES',actionId:'ht-pilot-action-0001',expectedQuote:preview.data.quote,expectedRequestHash:preview.data.requestHash});
 assert.equal(sub1.status,201,JSON.stringify(sub1.data));
 // Wait briefly for background pump() to invoke channelFetch once.
 for(let i=0;i<20&&submitCalls.length===0;i++)await new Promise(r=>setTimeout(r,25));
 assert.equal(submitCalls.length,1);
 const statusAfter=await call('/api/hubmodel/paid-control');
 assert.equal(statusAfter.data.enabled,false);
 const sub2=await call('/api/video/submit','POST',{input,consent:'I_ACCEPT_PROVIDER_CHARGES',actionId:'ht-pilot-action-0002',expectedQuote:preview.data.quote,expectedRequestHash:preview.data.requestHash});
 assert.equal(sub2.status,409);
 assert.equal(sub2.data.error,'PILOT_NOT_ARMED');
});
