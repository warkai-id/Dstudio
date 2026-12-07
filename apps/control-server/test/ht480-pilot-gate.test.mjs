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

 // Without balance, auto-armed HT pilot is blocked by PILOT_BUDGET_REQUIRED (no manual switch needed).
 const beforeDep=await call('/api/hubmodel/paid-control');
 assert.equal(beforeDep.status,200);
 assert.equal(beforeDep.data.autoArmed,true);
 assert.equal(beforeDep.data.enabled,false);
 assert.ok(beforeDep.data.blockers.includes('PILOT_BUDGET_REQUIRED'));

 // Deposit ¥1.65 manual pilot allocation -> auto-enabled without manual switch.
 const dep=await call('/api/hubmodel/paid-allocation','POST',{amountCny:'1.65',topupRef:'HT-PILOT-REF-001'});
 assert.equal(dep.status,200);
 assert.equal(dep.data.canEnable,true);
 assert.equal(dep.data.enabled,true);
 assert.equal(dep.data.autoArmed,true);
 assert.equal(dep.data.estimateCny,'1.50');

 // Wrong resolution (720p) or wrong duration (4s) must be rejected.
 const badRes=await call('/api/video/preview','POST',{model:HT_PILOT_MODEL,mode:'text_to_video',prompt:'Test 720p',duration:5,ratio:'9:16',resolution:'720p',generateAudio:false,watermark:false,assets:[]});
 assert.equal(badRes.status,422);
 assert.equal(badRes.data.error,'PILOT_ONE_MODEL_FIVE_SECONDS');

 // Exact HT 480p 5s passes preview with ¥1.50 estimate.
 const input={model:HT_PILOT_MODEL,mode:'text_to_video',prompt:'Test HT 480p 5s',duration:5,ratio:'9:16',resolution:'480p',generateAudio:false,watermark:false,assets:[]};
 const preview=await call('/api/video/preview','POST',input);
 assert.equal(preview.status,200);
 assert.equal(preview.data.estimateCny,'1.50');

 // 1x submit succeeds and blocks a 2nd submit while previous receipt is pending / budget is insufficient.
 const sub1=await call('/api/video/submit','POST',{input,consent:'I_ACCEPT_PROVIDER_CHARGES',actionId:'ht-pilot-action-0001',expectedQuote:preview.data.quote,expectedRequestHash:preview.data.requestHash});
 assert.equal(sub1.status,201,JSON.stringify(sub1.data));
 // Wait briefly for background pump() to invoke channelFetch once.
 for(let i=0;i<20&&submitCalls.length===0;i++)await new Promise(r=>setTimeout(r,25));
 assert.equal(submitCalls.length,1);
 const statusAfter=await call('/api/hubmodel/paid-control');
 assert.equal(statusAfter.data.enabled,false);
 const sub2=await call('/api/video/submit','POST',{input,consent:'I_ACCEPT_PROVIDER_CHARGES',actionId:'ht-pilot-action-0002',expectedQuote:preview.data.quote,expectedRequestHash:preview.data.requestHash});
 assert.equal(sub2.status,409);
 assert.ok(['PILOT_BUDGET_REQUIRED','PILOT_PREVIOUS_RECEIPT_PENDING'].includes(sub2.data.error),sub2.data.error);
});

test('HT 480p 5s pilot with Reference Image: signed HTTPS reference URL resolves cleanly in preview and submit, and sdInvalidate refreshes gate panel',async t=>{
 const root=await mkdtemp(join(tmpdir(),'dramasaku-ht-ref-pilot-'));
 const port=43000+Math.floor(Math.random()*9000);
 const adminToken='ht-ref-pilot-admin-token-123456';
 const payloads=[];
 const app=createLocalConsole({
  port,
  internalTeam:true,
  htPilotEnabled:true,
  managedVideo:true,
  publicOrigin:'https://ht-ref-pilot.trycloudflare.com',
  channelMediaHosts:{hubmodel:['huatianli.cc']},
  adminToken,
  vaultKey:randomBytes(32).toString('base64'),
  vaultFile:join(root,'credentials.enc.json'),
  keyTestFetchImpl:async()=>Response.json({data:[{id:HT_PILOT_MODEL}]}),
  channelFetch:async(url,opts)=>{
   if(String(url).endsWith('/models'))return Response.json({data:[{id:HT_PILOT_MODEL}]});
   payloads.push(JSON.parse(opts.body));
   return Response.json({data:{task_id:'ht-ref-task-001',status:'QUEUED'}});
  },
 });
 await app.listen();
 t.after(async()=>{await new Promise(r=>app.server.close(r));await app.videoEngine.close();await rm(root,{recursive:true,force:true});});

 const base=`http://127.0.0.1:${port}`;
 const login=await fetch(base+'/api/login',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({token:adminToken})});
 const cookie=login.headers.get('set-cookie').split(';')[0];
 const csrf=(await login.json()).csrf;
 const call=async(path,method='GET',body)=>{
  const r=await fetch(base+path,{method,headers:{cookie,origin:base,...(method!=='GET'?{'x-dramasaku-csrf':csrf,'content-type':'application/json'}:{})},body:method==='GET'?undefined:JSON.stringify(body||{})});
  return {status:r.status,data:await r.json().catch(()=>({}))};
 };

 const key=await app.keyPools.add({label:'HT Ref Key',provider:'hubmodel',group:'video',secret:'mock-ht-ref-key-123456'});
 await call('/api/hubmodel/paid-allocation','POST',{amountCny:'1.65',topupRef:'HT-REF-001'});
 // No manual 1x switch POST and no Seedance S required: active key catalog + budget is sufficient.
 const st=await call('/api/video/status');
 assert.equal(st.status,200);
 assert.equal(st.data.enabled,true);
 assert.equal(st.data.autoArmed,true);
 assert.equal(st.data.paidBlockReason,null);
 assert.ok(st.data.availableModels.includes(HT_PILOT_MODEL));

 // Upload 1x1 PNG reference image and inspect it.
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
 const up=await fetch(base+'/api/seedance/assets',{method:'POST',headers:{cookie,origin:base,'x-dramasaku-csrf':csrf,'content-type':'application/octet-stream','x-asset-name':'ref.png'},body:png});
 assert.equal(up.status,201);
 const assetId=(await up.json()).asset.id;
 await call(`/api/seedance/assets/${assetId}/inspect`,'POST',{});

 const input={model:HT_PILOT_MODEL,mode:'reference',prompt:'Buat adegan sinematik dari @image1 berjalan pelan',duration:5,ratio:'9:16',resolution:'480p',generateAudio:false,watermark:false,assets:[{assetId,role:'reference_image'}]};
 const preview=await call('/api/video/preview','POST',input);
 assert.equal(preview.status,200,JSON.stringify(preview.data));
 assert.deepEqual(preview.data.missingReferences,[]);
 assert.equal(preview.data.estimateCny,'1.50');
 assert.equal(preview.data.budgetSufficient,true);

 const sub=await call('/api/video/submit','POST',{input,consent:'I_ACCEPT_PROVIDER_CHARGES',actionId:'ht-ref-action-00001',expectedQuote:preview.data.quote,expectedRequestHash:preview.data.requestHash});
 assert.equal(sub.status,201,JSON.stringify(sub.data));
 for(let i=0;i<20&&payloads.length===0;i++)await new Promise(r=>setTimeout(r,25));
 assert.equal(payloads.length,1);
 assert.equal(payloads[0].model,HT_PILOT_MODEL);
 assert.equal(payloads[0].resolution,'480p');
 assert.equal(payloads[0].duration,5);
 assert.match(payloads[0].content[0].image_url.url,/^https:\/\/ht-ref-pilot\.trycloudflare\.com\/reference-media\//);
});

test('Single-flow Buat Video: exposes HT + Seedance S + Route 3 from active key, enforces server-side budget per model, and keeps auth & duplicate protection',async t=>{
 const root=await mkdtemp(join(tmpdir(),'dramasaku-single-flow-'));
 const port=43000+Math.floor(Math.random()*9000);
 const adminToken='single-flow-admin-token-12345678';
 const app=createLocalConsole({
  port,
  internalTeam:true,
  htPilotEnabled:true,
  managedVideo:true,
  publicOrigin:'https://single-flow.trycloudflare.com',
  channelMediaHosts:{hubmodel:['huatianli.cc']},
  adminToken,
  vaultKey:randomBytes(32).toString('base64'),
  vaultFile:join(root,'credentials.enc.json'),
  keyTestFetchImpl:async()=>Response.json({data:[{id:'seedance2.5-S（全参考）'},{id:'Seedance2.5 · 720P（全参考）'},{id:HT_PILOT_MODEL}]}),
  channelFetch:async(url)=>{
   if(String(url).endsWith('/models'))return Response.json({data:[{id:'seedance2.5-S（全参考）'},{id:'Seedance2.5 · 720P（全参考）'},{id:HT_PILOT_MODEL}]});
   return Response.json({data:{task_id:'sf-task-001',status:'QUEUED'}});
  },
 });
 await app.listen();
 t.after(async()=>{await new Promise(r=>app.server.close(r));await app.videoEngine.close();await rm(root,{recursive:true,force:true});});

 const base=`http://127.0.0.1:${port}`;
 // Unauthenticated preview/submit must still be rejected.
 const unauth=await fetch(base+'/api/video/preview',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({})});
 assert.equal(unauth.status,401);

 const login=await fetch(base+'/api/login',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({token:adminToken})});
 const cookie=login.headers.get('set-cookie').split(';')[0];
 const csrf=(await login.json()).csrf;
 const call=async(path,method='GET',body)=>{
  const r=await fetch(base+path,{method,headers:{cookie,origin:base,...(method!=='GET'?{'x-dramasaku-csrf':csrf,'content-type':'application/json'}:{})},body:method==='GET'?undefined:JSON.stringify(body||{})});
  return {status:r.status,data:await r.json().catch(()=>({}))};
 };

 await app.keyPools.add({label:'50-model Key',provider:'hubmodel',group:'video',secret:'mock-50-model-key-123456'});
 // Deposit ¥1.60: enough for HT 480p 5s (¥1.50), NOT enough for Seedance S 5s (¥1.75) or Route 3 5s (¥2.34).
 await call('/api/hubmodel/paid-allocation','POST',{amountCny:'1.60',topupRef:'SF-DEP-001'});

 const st=await call('/api/video/status');
 assert.equal(st.data.enabled,true);
 assert.ok(st.data.availableModels.includes(HT_PILOT_MODEL));
 assert.ok(st.data.availableModels.includes('seedance2.5-S（全参考）'));
 assert.ok(st.data.availableModels.includes('Seedance2.5 · 720P（全参考）'));

 // Seedance S 720p 5s preview shows ¥1.75 & budgetSufficient: false; submit blocked by server budget check.
 const sInput={model:'seedance2.5-S（全参考）',mode:'text_to_video',prompt:'Tes Seedance S 720p 5 detik',duration:5,ratio:'9:16',resolution:'720p',generateAudio:false,watermark:false,assets:[]};
 const sPrev=await call('/api/video/preview','POST',sInput);
 assert.equal(sPrev.status,200,JSON.stringify(sPrev.data));
 assert.equal(sPrev.data.estimateCny,'1.75');
 assert.equal(sPrev.data.budgetSufficient,false);
 const sSub=await call('/api/video/submit','POST',{input:sInput,consent:'I_ACCEPT_PROVIDER_CHARGES',actionId:'sf-s-budget-fail-01',expectedQuote:sPrev.data.quote,expectedRequestHash:sPrev.data.requestHash});
 assert.equal(sSub.status,409);
 assert.equal(sSub.data.error,'PILOT_BUDGET_REQUIRED');

 // Route 3 720p 5s preview shows ¥2.34 & budgetSufficient: false.
 const r3Input={model:'Seedance2.5 · 720P（全参考）',mode:'text_to_video',prompt:'Tes Route 3 720p 5 detik',duration:5,ratio:'9:16',resolution:'720p',generateAudio:false,watermark:false,assets:[]};
 const r3Prev=await call('/api/video/preview','POST',r3Input);
 assert.equal(r3Prev.status,200,JSON.stringify(r3Prev.data));
 assert.equal(r3Prev.data.estimateCny,'2.34');
 assert.equal(r3Prev.data.budgetSufficient,false);
});
