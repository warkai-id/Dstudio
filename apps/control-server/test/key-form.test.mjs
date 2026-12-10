import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../admin-keys.js',import.meta.url),'utf8');
const helpers=source.slice(0,source.indexOf('// CP-012'));
const handler=helpers+source.slice(source.indexOf("let keySaveVersion=0;"),source.indexOf("$('pool-policy-save').addEventListener"));
async function run({postError,refreshError,refreshWait,onRefresh}={}){
 const fields={};
 for(const id of ['pool-save','pool-group','pool-provider','pool-secret','pool-label','pool-advanced','pool-limit','pool-priority','pool-message']) fields[id]={value:'',textContent:'',disabled:false,focus(){}};
 fields['pool-group'].value='video';fields['pool-group'].selectedOptions=[{textContent:'Video'}];
 fields['pool-provider'].value='hubmodel';fields['pool-secret'].value='  fixture-key-never-live  ';
 fields['pool-limit'].value='100';fields['pool-priority'].value='5';fields['pool-advanced'].open=false;
 let submit,payload,saved=false;const requests=[];
 fields['keypool-form']={addEventListener(type,fn){submit=fn;}};
 vm.runInNewContext(handler,{$:id=>fields[id],api:async(path,opts)=>{requests.push({path,method:opts.method});payload=opts.body;if(postError)throw Error(postError);saved=true;return{};},keyPoolsLoad:async()=>{onRefresh?.(fields);if(refreshWait)await refreshWait;if(refreshError)throw Error(refreshError);},ttsLoad:async()=>{},sdRenderLiveJobs:async()=>{}});
 await submit({preventDefault(){}});assert.deepEqual(requests,[{path:'/api/key-pools',method:'POST'}]);return{fields,payload,saved};
}
test('default form sends explicit Video/Hubmodel, trims key, null limit',async()=>{const r=await run();assert.equal(r.payload.group,'video');assert.equal(r.payload.provider,'hubmodel');assert.equal(r.payload.secret,'fixture-key-never-live');assert.equal(r.payload.dailyLimit,null);assert.match(r.fields['pool-message'].textContent,/Kunci tersimpan.*Belum terverifikasi/);assert.equal(r.fields['pool-secret'].value,'');});
test('successful save survives refresh failure',async()=>{const r=await run({refreshError:'REFRESH_FIXTURE_FAILED'});assert.equal(r.saved,true);assert.equal(r.fields['pool-secret'].value,'');assert.match(r.fields['pool-message'].textContent,/Kunci tersimpan, tetapi panel belum diperbarui/);});
for(const error of ['DUPLICATE_PROVIDER_KEY','INVALID_KEY_SECRET','INVALID_KEY_LABEL','AUTH_REQUIRED','CSRF_DENIED','REQUEST_TIMEOUT_UNKNOWN'])test(`actionable error without retry: ${error}`,async()=>{const r=await run({postError:error});assert.equal(r.saved,false);assert.notEqual(r.fields['pool-message'].textContent,error);assert.ok(r.fields['pool-message'].textContent.length>30);assert.equal(r.fields['pool-save'].disabled,false);assert.notEqual(r.fields['pool-secret'].value,'');});

test('connection messages distinguish catalog, rejection, limits and unknown without generate',()=>{
 const ctx=vm.createContext({videoText:id=>id});vm.runInContext(helpers,ctx);
 for(const state of ['connected','rejected','rate_limited','unavailable']){
 const message=ctx.keyConnectionMessage({state,modelCount:1,matchingVideoModels:[]});
 assert.match(message,/generate|Generate/);assert.doesNotMatch(message,/undefined|secret/);
 }
 assert.match(ctx.keyConnectionMessage({state:'rejected'}),/Periksa akun dan izin/);
});

test('save unlocks button while list refresh is still pending',async()=>{
 let release,observed;const pending=new Promise(r=>release=r);const seen=new Promise(r=>observed=r);
 const done=run({refreshWait:pending,onRefresh:fields=>{assert.equal(fields['pool-save'].disabled,false);assert.match(fields['pool-message'].textContent,/Kunci tersimpan/);observed();}});
 await seen;release();await done;
});
