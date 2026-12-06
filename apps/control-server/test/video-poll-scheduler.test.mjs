import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as flush} from 'node:timers/promises';
import {createVideoPollScheduler} from '../video-poll-scheduler.mjs';

test('two later jobs keep getting status while one video is still downloading',async t=>{
 let complete, freePump, scans=0, pending=['large','first'], calls=[];
 const scheduler=createVideoPollScheduler({
  pendingIds:()=>pending,
  pump:()=>{scans++;return new Promise(r=>{freePump=r;});},
  check:id=>{calls.push(id);if(id==='large')return new Promise(r=>{complete=r;});},
 },{maxChecks:2});
 t.after(()=>{scheduler.stop();complete?.();freePump?.();});
 scheduler.start();scheduler.tick();await flush();
 pending=['large','first','second'];
 scheduler.tick();await flush();
 assert.deepEqual(calls,['large','first','second']);
 assert.equal(scans,1);
 scheduler.stop();scheduler.tick();await flush();
 assert.equal(calls.length,3);
});

test('status failures back off without blocking later jobs, then retry',async t=>{
 let clock=0;
 const calls=[];
 const scheduler=createVideoPollScheduler({
  pendingIds:()=>['failed-read','next'],
  pump:()=>{},
  check:id=>{calls.push(id);if(id==='failed-read')throw Error('timeout');},
 },{now:()=>clock,maxChecks:1,errorBackoffMs:60});
 t.after(()=>scheduler.stop());
 scheduler.start();
 for(const instant of [0,10,59,60]){
  clock=instant;scheduler.tick();await flush();
 }
 assert.deepEqual(calls,['failed-read','next','next','failed-read']);
});

test('Dramasaku polls job B while A downloads, then publishes both original MP4s without POST', {timeout:10_000}, async t=>{
 const {mkdtemp,readFile,writeFile,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const {createVideoEngine}=await import('../video-engine.mjs');
 const root=await mkdtemp(join(tmpdir(),'dstudio-video-scheduler-'));
 const clip=await readFile(new URL('../../../fixtures/fixture-video.mp4',import.meta.url));
 const first='a'.repeat(24),second='b'.repeat(24),calls=[];
 let finishA, entered;
 const mediaStarted=new Promise(resolve=>{entered=resolve;});
 const engine=createVideoEngine({root,managed:true,enabled:true,
  keyPool:{getForInternalTask:async()=>'offline-key'},
  channelMediaHosts:{hubmodel:['fixtures.example.test']},
  channelFetch:async(value,opts)=>{
   assert.equal(opts.method??'GET','GET');
   const url=new URL(value);
   calls.push(url.pathname);
   if(url.hostname==='huatianli.cc'){
    const name=url.pathname.endsWith('task_A')?'a':'b';
    return Response.json({status:'completed',url:'https://fixtures.example.test/'+name+'.mp4'});
   }
   const headers={'content-type':'video/mp4','content-length':String(clip.length)};
   if(url.pathname==='/a.mp4')return new Response(new ReadableStream({
    start(controller){finishA=()=>{controller.enqueue(clip);controller.close();};entered();},
   }),{headers});
   return new Response(clip,{headers});
  },
 });
 t.after(async()=>{await engine.close();await rm(root,{recursive:true,force:true});});
 const at=new Date().toISOString();
 await writeFile(join(root,'video-jobs.json'),JSON.stringify({version:1,jobs:[
  {id:first,provider:'hubmodel',providerTaskId:'task_A',keyId:'fixture',status:'submitted',updatedAt:at,createdAt:at},
  {id:second,provider:'hubmodel',providerTaskId:'task_B',keyId:'fixture',status:'submitted',updatedAt:at,createdAt:at},
 ]}));
 await engine.init();
 const a=engine.check(first);
 await mediaStarted;
 const b=await engine.check(second);
 assert.equal(b.status,'download_pending');
 assert.equal(b.downloadActive,false);
 assert.equal(engine.job(first).downloadActive,true);
 assert.equal(b.providerTaskId,'task_B');
 assert.equal(calls.some(path=>path.endsWith('/task_B')),true);
 assert.equal(calls.includes('/b.mp4'),false);
 finishA();
 assert.equal((await a).status,'ready');
 assert.equal((await engine.check(second)).status,'ready');
 assert.equal(calls.filter(path=>path==='/b.mp4').length,1);
});
