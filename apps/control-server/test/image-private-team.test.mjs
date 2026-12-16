import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {createLocalConsole} from '../server.mjs';

test('team image: verified catalog, exact official tariff, consent, reserve, one provider POST, asset and one debit',async(t)=>{
 const root=await mkdtemp(join(tmpdir(),'ds-team-img-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
 const secret='synthetic-team-image-key-not-real'; let posts=0,release,started;
 const sent=new Promise(r=>started=r),go=new Promise(r=>release=r);
 const adminToken='mock-token-team-image-123456789';
 const app=createLocalConsole({port:46000+Math.floor(Math.random()*8000),internalTeam:true,managedVideo:true,stagingImagePaid:true,adminToken,
  vaultKey:randomBytes(32).toString('base64'),vaultFile:join(root,'keys.enc'),
  keyTestFetchImpl:async(url,opts)=>{
   assert.equal(url,'https://huatianli.cc/v1/models');
   assert.equal(opts.method,'GET');assert.equal(opts.headers.authorization,'Bearer '+secret);
   return Response.json({data:[{id:'fixture-image-one'},{id:'fixture-image-two'},{id:'fixture-video'}]});
  }, imageFetchImpl:async(url,opts)=>{
   assert.equal(url,'https://huatianli.cc/v1/images/generations');
   assert.equal(opts.method,'POST');assert.equal(opts.headers.authorization,'Bearer '+secret);
   const input=JSON.parse(opts.body);
   if(input.model==='fixture-image-two')assert.equal(input.prompt,'🌅'.repeat(20000));
   posts++;started();await go;
   return Response.json({data:[{b64_json:image}]},{headers:{'x-request-id':'fixture-img-charge'}});
  }});
 await app.listen();t.after(()=>new Promise(r=>app.server.close(r)));
 const origin='http://127.0.0.1:'+app.server.address().port;
 let csrf='',cookie='';
 async function req(path,body){
  const res=await fetch(origin+path,{method:body?'POST':'GET',headers:{origin,cookie,'content-type':'application/json','x-dramasaku-csrf':csrf},body:body?JSON.stringify(body):undefined});
  return {code:res.status,data:await res.json(),headers:res.headers};
 }
 const html=await (await fetch(origin)).text();
 const dashboard=html.match(/<section[^>]+id="team-dashboard"[\s\S]+?<\/section>/)?.[0];
 assert.match(dashboard??'',/<details class="admin-only panel-inner"><summary>Konfigurasi privat Studio Gambar/);
 assert.match(dashboard??'',/id="private-image-profile-form"/);
 assert(dashboard.indexOf('id="private-image-profile-form"')<dashboard.indexOf('id="admin-summary-box"'));
 assert(!dashboard.slice(1,dashboard.indexOf('id="private-image-profile-form"')).includes('<section'));

 const login=await req('/api/login',{token:adminToken});assert.equal(login.code,200);
 cookie=login.headers.get('set-cookie').split(';')[0];csrf=login.data.csrf;
 await req('/api/key-pools',{group:'video',provider:'hubmodel',label:'Image and Video',secret});
 assert.equal((await req('/api/image/status')).data.liveAvailable,false);
 const make=(id,size,price,maxPromptChars=120)=>({spec:{id,label:id,ratios:{'1:1':[size]},sizes:[size],maxReferences:0,maxReferenceBytes:1024,maxSingleReferenceBytes:1024,maxPromptChars},sizes:[{size,providerSize:size,priceMicrosByReferenceCount:[price]}]});
 const profile={schema:1,denomination:'CNY',provider:'hubmodel',models:[make('fixture-image-one','1024x1024',57000),make('fixture-image-two','1254x1254',31000,20000)],catalogOnly:[]};
 assert.equal((await req('/api/admin/image-profile',{...profile,models:[]})).code,422);
 const valid=await req('/api/admin/image-profile',profile);
 assert.deepEqual(valid.data,{configured:true,modelCount:2});
 assert(!JSON.stringify(valid.data).includes(profile.provider));
 const status=await req('/api/image/status');
 assert.equal(status.data.liveAvailable,false,'catalog alone does not open generation without budget');
 assert.deepEqual(status.data.catalogPriceCards.map(x=>x.id),['fixture-image-one','fixture-image-two']);
 assert.equal((await req('/api/team-budget/allocate',{provider:'hubmodel',amountCny:'0.10'})).code,200);
 const ready=(await req('/api/image/status')).data;
 assert.equal(ready.liveAvailable,true);assert.equal(ready.privateImageRoute,true);assert.equal(ready.provider,undefined);
 const body={consent:'I_ACCEPT_PROVIDER_CHARGES',expectedPriceCny:'0.057',expectedPriceIdr:156,input:{model:'fixture-image-one',prompt:'a blue cup',size:'1024x1024',references:[]}};
 assert.equal((await req('/api/images/generate',{...body,expectedPriceIdr:1})).code,409);
 assert.equal(posts,0);
 const first=await req('/api/images/generate',body);
 assert.equal(first.code,202,JSON.stringify(first.data));
 await sent;
 try{const duplicate=await req('/api/images/generate',body);assert.equal(duplicate.data.error,'IMAGE_CHECK_PREVIOUS_JOB');}
 finally{release();}
 let job;
 for(let i=0;i<25;i++){job=(await req('/api/images/jobs')).data.jobs.find(j=>j.id===first.data.jobId);if(job?.state==='ready')break;await delay(20);}
 assert.equal(job?.state,'ready',JSON.stringify(job));
 const bal=(await req('/api/team-budget')).data.providers['hubmodel'];
 assert.equal(bal.remainingCny,'0.043');assert.equal(bal.spentCny,'0.057');assert.equal(posts,1);
 assert.ok((await req('/api/seedance/assets')).data.assets.some(a=>a.id===job.assetId));
 assert(!JSON.stringify(job).includes(secret));
 const longInput={model:'fixture-image-two',size:'1254x1254',references:[],prompt:'🌅'.repeat(20000)};
 const overflow=await req('/api/images/quote',{...longInput,prompt:longInput.prompt+'a'});
 assert.equal(overflow.data.error,'IMAGE_PROMPT_TOO_LONG');
 assert.equal(posts,1);
 const tier=await req('/api/images/quote',longInput);
 assert.deepEqual({cny:tier.data.cny,idr:tier.data.idr,budgetSufficient:tier.data.budgetSufficient},{cny:'0.031',idr:85,budgetSufficient:true});
 assert.match(tier.data.quoteId,/^[a-f0-9]{24}$/);
 assert.match(tier.data.requestHash,/^[a-f0-9]{64}$/);
 assert.ok(tier.data.rateVersion&&tier.data.expiresAt);
 const second=await req('/api/images/generate',{...body,expectedPriceCny:tier.data.cny,expectedPriceIdr:tier.data.idr,input:longInput});
 assert.equal(second.code,202,JSON.stringify(second.data));
 for(let i=0;i<25;i++){job=(await req('/api/images/jobs')).data.jobs.find(j=>j.id===second.data.jobId);if(job?.state==='ready')break;await delay(20);}
 assert.equal(job?.state,'ready',JSON.stringify(job));
 assert.equal((await req('/api/team-budget')).data.providers['hubmodel'].remainingCny,'0.012');
 assert.equal(posts,2);
});
