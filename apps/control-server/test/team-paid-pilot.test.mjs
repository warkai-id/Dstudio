import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLocalConsole} from '../server.mjs';
import {openTeamPaidPilot,PILOT_MODEL} from '../team-paid-pilot.mjs';

test('pilot budget: exact CNY, duplicate topup, spend once, and no new arming while ambiguous',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'pilot-ledger-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const file=join(dir,'ledger.sqlite');let p=openTeamPaidPilot(file);
 assert.throws(()=>p.arm('key'),{code:'PILOT_BUDGET_OR_PENDING'});
 p.deposit({amountCny:'5.12',topupRef:'TEST-2026'});p.deposit({amountCny:'5.12',topupRef:'TEST-2026'});
 assert.throws(()=>p.deposit({amountCny:'6',topupRef:'TEST-2026'}),{code:'PILOT_DEPOSIT_CONFLICT'});
 p.arm('key');p.hold('job1');assert.equal(p.available(),337);p.beginSend('job1','key');
 assert.throws(()=>p.beginSend('job1','key'),{code:'PILOT_DISPATCH_REVOKED'});
 p.close();p=openTeamPaidPilot(file);assert.equal(p.armKey(),null);p.releaseUnsentAtBoot();assert.equal(p.pending().state,'sent');
 assert.throws(()=>p.arm('key'),{code:'PILOT_BUDGET_OR_PENDING'});
 assert.throws(()=>p.reconcile({id:'job1',taskId:'actual',state:'failed'},{taskId:'wrong',actualCny:'0'}),{code:'PILOT_RECEIPT_TASK_MISMATCH'});
 p.reconcile({id:'job1',taskId:'actual',state:'failed'},{taskId:'actual',actualCny:'0',evidenceRef:'refund-fixture-1',outcome:'refunded'});
 p.reconcile({id:'job1',taskId:'actual',state:'failed'},{taskId:'actual',actualCny:'0',evidenceRef:'refund-fixture-1',outcome:'refunded'});
 assert.equal(p.available(),512);assert.equal(p.latestReceipt().source,'admin_matched_hubmodel_log');
 assert.equal(p.latestReceipt().outcome,'refunded');
 assert.equal(p.latestReceipt().evidenceRef,'refund-fixture-1');
 p.arm('key');p.hold('job-reuse');p.beginSend('job-reuse','key');
 const jobReuse={id:'job-reuse',taskId:'second-task',state:'failed'};
 assert.throws(()=>p.reconcile(jobReuse,{taskId:'second-task',actualCny:'0',evidenceRef:'refund-fixture-1',outcome:'refunded'}),{code:'PILOT_RECEIPT_ALREADY_USED'});
 assert.throws(()=>p.reconcile(jobReuse,{taskId:'second-task',actualCny:'0',evidenceRef:'another-proof',outcome:'charged'}),{code:'PILOT_RECEIPT_OUTCOME_INVALID'});
 assert.equal(p.available(),337);
 p.reconcile(jobReuse,{taskId:'second-task',actualCny:'0',evidenceRef:'no-debit-fixture-2',outcome:'no_charge'});
 assert.equal(p.latestReceipt().outcome,'no_charge');assert.equal(p.available(),512);
 p.arm('key');p.hold('job2');p.disable();assert.throws(()=>p.beginSend('job2','key'),{code:'PILOT_DISPATCH_REVOKED'});p.release('job2');assert.equal(p.available(),512);p.close();
});

test('Admin HTTP: manual allocation → armed → signed reference → one POST → same Task ID → valid MP4 → one matched debit', async t=>{
 const dir=await mkdtemp(join(tmpdir(),'pilot-http-'));
 const video=join(dir,'demo.mp4');
 execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=c=blue:s=64x64:d=5','-c:v','libx264','-pix_fmt','yuv420p',video]);
 const mp4=await readFile(video);
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQ8sAAAAASUVORK5CYII=','base64');
 const key='only-an-offline-fixture-credential';let posts=0, polls=0, downloads=0, outcome='accepted';
 const port=56000+Math.floor(Math.random()*3000);
 const app=createLocalConsole({port,internalTeam:true,teamPilotEnabled:true,managedVideo:true,publicOrigin:'https://studio.example.org',referenceMediaOrigin:'https://media.example.org',channelMediaHosts:{hubmodel:['cdn.example.org']},adminToken:'offline-admin-fixture-token',vaultKey:randomBytes(32).toString('base64'),vaultFile:join(dir,'credentials.enc'),keyTestFetchImpl:async (url,options)=>{
  assert.equal(options.method,'GET');assert.equal(url,'https://huatianli.cc/v1/models');
  assert.equal(new Headers(options.headers).get('authorization'),'Bearer '+key);
  return Response.json({data:[{id:PILOT_MODEL}]});
 },channelFetch:async (url,options)=>{
  if(options.method==='POST'){
   posts++;assert.equal(url,'https://huatianli.cc/v1/video/generations');assert.equal(new Headers(options.headers).get('authorization'),'Bearer '+key);
   const body=JSON.parse(options.body);assert.equal(body.model,PILOT_MODEL);assert.equal(body.duration,5);
   assert.match(body.content[0].image_url.url,/^https:\/\/media\.example\.org\/reference-media\/[a-f0-9]{24}\/\d{13}\/[a-f0-9]{64}$/);
   if(outcome==='definitive')return Response.json({error:{type:'invalid_request_error',code:'upstream_error',message:`当前视频模型提示词最多 10 个字符，完整提示词为 ${[...body.prompt].length} 个字符。系统不会自动截断，请精简当前输入、连线内容或技能上下文后重试`}},{status:400});
   if(outcome==='ambiguous')return Response.json({error:{message:'upstream unavailable'}},{status:502});
   return Response.json({task_id:'same-task-for-paid-pilot-fixture'});
  }
  if(url.endsWith('/same-task-for-paid-pilot-fixture')){polls++;return Response.json({data:{status:'SUCCESS',url:'https://cdn.example.org/demo.mp4'}});}
  assert.equal(url,'https://cdn.example.org/demo.mp4');downloads++;
  return new Response(mp4,{headers:{'content-type':'video/mp4','content-length':String(mp4.length)}});
 }});
 await app.listen();
 t.after(async()=>{await new Promise(r=>app.server.close(r));await app.videoEngine.close();await rm(dir,{recursive:true,force:true});});
 const origin='http://127.0.0.1:'+port;let cookie='',csrf='';
 const call=async(path,body,csrfHeader=csrf)=>{const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{origin,cookie,'content-type':'application/json','x-dramasaku-csrf':csrfHeader},body:body?JSON.stringify(body):undefined});if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];return {status:r.status,data:await r.json()};};
 assert.equal((await call('/api/hubmodel/paid-control')).status,401);
 csrf=(await call('/api/login',{token:'offline-admin-fixture-token'})).data.csrf;
 const k=(await call('/api/key-pools',{group:'video',provider:'hubmodel',label:'Hubmodel fixture',secret:key})).data.key;
 assert.equal((await call('/api/key-pools/test',{keyId:k.id})).data.state,'connected');
 const deposit={amountCny:'5.12',topupRef:'ADMIN-TEST-001'};
 assert.equal((await call('/api/hubmodel/paid-allocation',deposit,'')).status,403);
 assert.equal((await call('/api/hubmodel/paid-control',{enabled:true})).status,409);
 assert.equal((await call('/api/hubmodel/paid-allocation',deposit)).data.availableCny,'5.12');
 assert.equal((await call('/api/hubmodel/paid-allocation',deposit)).data.availableCny,'5.12');
 assert.equal((await call('/api/hubmodel/paid-control',{enabled:true})).data.enabled,true);
 assert.equal(posts,0);
 const asset=await app.seedance.addAsset(png,'reference.png');
 const input={model:PILOT_MODEL,resolution:'720p',duration:5,ratio:'9:16',mode:'reference',prompt:'Gunakan @image1 untuk adegan.',assets:[{assetId:asset.id,role:'reference_image'}]};
 const preview=await call('/api/video/preview',input);
 assert.equal(preview.status,200,JSON.stringify(preview.data));assert.equal(preview.data.estimateCny,'1.75');
 assert.equal((await call('/api/motion/generate',{})).status,409);
 assert.equal((await call('/api/video/preview',{...input,duration:6})).status,422);
 const submit={input,expectedRequestHash:preview.data.requestHash,expectedQuote:preview.data.estimate,actionId:'canary-fixture-request-id',consent:'I_ACCEPT_PROVIDER_CHARGES'};
 const [a,b]=await Promise.all([call('/api/video/submit',submit),call('/api/video/submit',submit)]);
 assert.deepEqual([a.status,b.status].sort(),[201,409],JSON.stringify([a,b]));
 const job=(a.data.job??b.data.job);
 for(let n=0;n<50&&app.videoEngine.creditJob(job.id).state!=='submitted';n++)await new Promise(r=>setTimeout(r,20));
 assert.equal(posts,1);assert.equal(app.videoEngine.creditJob(job.id).taskId,'same-task-for-paid-pilot-fixture');
 assert.equal((await call('/api/hubmodel/paid-control')).data.availableCny,'3.37');
 assert.equal((await call('/api/hubmodel/paid-control',{enabled:true})).status,409);
 const result=await app.videoEngine.check(job.id);
 assert.equal(result.status,'ready');assert.equal(result.needsSettlement,true);assert.equal(polls,1);assert.equal(downloads,1);
 const r=await fetch(origin+'/api/video/jobs/'+job.id+'/media',{headers:{cookie}});
 assert.equal(r.status,200);assert.equal((await r.arrayBuffer()).byteLength,mp4.length);
 const receipt={jobId:job.id,taskId:'same-task-for-paid-pilot-fixture',actualCny:'1.75',evidenceRef:'usage-fixture-request-1',outcome:'charged'};
 assert.equal((await call('/api/hubmodel/paid-receipt',{...receipt,taskId:'wrong-task'})).status,409);
 assert.equal((await call('/api/hubmodel/paid-receipt',{...receipt,evidenceRef:''})).status,422);
 assert.equal((await call('/api/hubmodel/paid-receipt',{...receipt,outcome:'refunded',actualCny:'0'})).status,422);
 assert.equal((await call('/api/hubmodel/paid-control')).data.availableCny,'3.37');
 assert.equal((await call('/api/hubmodel/paid-receipt',receipt)).data.receipt.actualCny,'1.75');
 assert.equal((await call('/api/hubmodel/paid-receipt',receipt)).data.availableCny,'3.37');
 assert.equal((await call('/api/hubmodel/paid-receipt',{...receipt,actualCny:'2.00'})).status,409);
 assert.equal(posts,1);
 async function failureCase(kind,actionId,expectedState){
  outcome=kind;
  assert.equal((await call('/api/hubmodel/paid-control',{enabled:true})).data.enabled,true);
  const changed={...input,prompt:'Gunakan @image1 untuk tes '+kind};
  const plan=(await call('/api/video/preview',changed)).data;
  const body={...submit,input:changed,expectedRequestHash:plan.requestHash,actionId};
  const response=await call('/api/video/submit',body);
  assert.equal(response.status,201,JSON.stringify(response.data));
  await app.videoEngine.pump();
  for(let n=0;n<50&&app.videoEngine.creditJob(response.data.job.id).state!==expectedState;n++)await new Promise(r=>setTimeout(r,20));
  assert.equal(app.videoEngine.creditJob(response.data.job.id).state,expectedState);
  assert.equal((await call('/api/video/submit',body)).status,409);
 }
 await failureCase('definitive','canary-explicit-reject-two','failed');
 assert.equal((await call('/api/hubmodel/paid-control')).data.availableCny,'3.37');
 await failureCase('ambiguous','canary-unknown-submit-three','submission_unknown');
 assert.equal((await call('/api/hubmodel/paid-control')).data.availableCny,'1.62');
 assert.equal((await call('/api/hubmodel/paid-control',{enabled:true})).status,409);
 assert.equal(posts,3);
});

test('ledger upgrade preserves the existing balance and does not invent old refund evidence',async t=>{
 const {DatabaseSync}=await import('node:sqlite');
 const dir=await mkdtemp(join(tmpdir(),'dstudio-legacy-pilot-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const path=join(dir,'legacy.sqlite');
 const old=new DatabaseSync(path);
 old.exec(`CREATE TABLE deposits(ref TEXT PRIMARY KEY,cents INTEGER NOT NULL);
 CREATE TABLE usage(id TEXT PRIMARY KEY,state TEXT NOT NULL,cents INTEGER NOT NULL,actual INTEGER,task TEXT UNIQUE);
 INSERT INTO deposits VALUES('legacy-fixture',500);
 INSERT INTO usage VALUES('legacy-job','matched',175,0,'legacy-task');`);
 old.close();
 const pilot=openTeamPaidPilot(path);
 try{
  assert.equal(pilot.available(),500);
  assert.equal(pilot.receiptFor('legacy-job').outcome,'legacy_unclassified');
  assert.equal(pilot.receiptFor('legacy-job').evidenceRef,null);
 }finally{pilot.close();}
});
