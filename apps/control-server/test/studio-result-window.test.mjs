import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const app=await readFile(new URL('../app.js',import.meta.url),'utf8');
const helper=app.slice(app.indexOf('const studioResultLifetime='),app.indexOf('const stages='));
const hour=3_600_000, now=5*hour;
const item=(id,status,at)=>({id,status,updatedAt:new Date(at).toISOString()});

function environment(){
 let clock=now, id=0;
 const pending=new Map();
 const ctx=vm.createContext({
   Date:class extends Date { static now(){return clock;} },
   setTimeout(fn,ms){pending.set(++id,{fn,ms});return id;},
   clearTimeout(n){pending.delete(n);},
 });
 vm.runInContext(helper,ctx);
 return {ctx,pending,setClock(value){clock=value;}};
}
test('only newest terminal result shows; active or unknown jobs never displace it',()=>{
 const {ctx}=environment();
 const old=item('old','ready',now-25_000);
 const latest=item('new','failed',now-500);
 assert.equal(ctx.latestStudioResult([old,item('active','submission_unknown',now),latest]),latest);
 assert.equal(ctx.latestStudioResult([old,item('expired','expired',now)]),old);
 assert.equal(ctx.latestStudioResult([{status:'failed',updatedAt:'bad'}]),null);
});
test('exact 60 minute cutoff and original finish timestamp never reset on refresh',()=>{
 const {ctx}=environment();
 const at=now-hour;
 assert.equal(ctx.latestStudioResult([item('old','ready',at)]),null);
 const fresh=item('new','ready',at+1);
 assert.equal(ctx.latestStudioResult([fresh]),fresh);
 assert.equal(ctx.latestStudioResult([{...fresh,finishedAt:new Date(at).toISOString(),updatedAt:new Date(now).toISOString()}]),null);
});
test('the UI timer replaces old callbacks and expires at the original finish time',()=>{
 const env=environment(), {ctx,pending}=env;
 const old=item('old','ready',now-5_000), fresh=item('new','ready',now-1_000);
 ctx.studioResultTimer('video',old,()=>assert.fail('superseded timer'));
 let visible=true;
 ctx.studioResultTimer('video',fresh,()=>{visible=Boolean(ctx.latestStudioResult([fresh]));});
 const [timer]=pending.values();
 assert.equal(pending.size,1);
 assert.equal(timer.ms,hour-1_000);
 env.setClock(now+timer.ms);
 timer.fn();
 assert.equal(visible,false);
});
