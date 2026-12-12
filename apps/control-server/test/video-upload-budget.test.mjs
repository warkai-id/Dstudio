import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFile} from 'node:fs/promises';
const src=await readFile(new URL('../app.js',import.meta.url),'utf8');
const check=src.slice(src.indexOf('function sdUsesStudioVideoBudget'),src.indexOf('function sdAcceptsAsset'));
const upload=src.slice(src.indexOf('async function sdUploadAttachments'),src.indexOf("$('sd-upload').addEventListener('change'"));
for(const id of ['Seedance2.5 · 720P（全参考）','seedance2.5-S（全参考）','dramasaku-seedance-2.5'])for(const sizes of [[6000000,4000000],[10000000]])test('upload entry accepts combined budget '+id+' '+sizes,async()=>{
 const els=new Map();const get=id=>{if(!els.has(id))els.set(id,{value:id==='sd-duration'?'30':'',disabled:false});return els.get(id);};get('sd-model').value=id;
 let posts=0,status='';const attached=[];let last;
 const ctx=vm.createContext({$:get,sdCurrent:()=>({id,family:id==='dramasaku-seedance-2.5'?'seedance':'external',maxImages:30,maxVideos:10,maxAudios:10}),sdMode:()=> 'reference',sdUploading:false,sdAssets:[],csrf:'fixture',sdAcceptsAsset:()=>true,fetch:async(url,o)=>{assert.equal(url,'/api/seedance/assets');assert.equal(o.headers['x-attachment-kind'],'video');posts++;last={id:String(posts),kind:'video',bytes:o.body.size,inspected:true,durationSeconds:30/sizes.length};return {ok:true,json:async()=>({asset:last})};},api:async()=>({asset:last}),sdText:(id,text)=>{status=text;},videoText:id=>id,studioError:e=>e.message,sdRenderLibrary(){},sdApplyLiveButton(){}});
 vm.runInContext(check+upload,ctx);ctx.sdAttachAsset=a=>{ctx.sdAttachmentCheck([...attached,a]);attached.push(a);};
 ctx.input={id:'sd-video-upload',files:[{name:'reject.txt',type:'text/plain',size:100},...sizes.map(size=>({name:'fixture.mp4',type:'video/mp4',size}))],value:''};await vm.runInContext('sdUploadAttachments(input)',ctx);
 assert.equal(posts,sizes.length);assert.equal(attached.length,sizes.length,status);assert.match(status,/Lampiran siap/);assert.match(status,/reject.txt: Gunakan MP4, MOV/);
 get('sd-duration').value='29';assert.throws(()=>ctx.sdAttachmentCheck(attached),/melebihi durasi hasil/);assert.equal(attached.length,sizes.length);
});
