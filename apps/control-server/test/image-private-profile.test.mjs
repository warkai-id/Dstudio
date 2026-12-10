import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {imageProfileStore} from '../image-private-profile.mjs';

test('private profile is encrypted, exact by reference count, and fails closed when unavailable',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'ds-profile-')); t.after(()=>rm(dir,{recursive:true,force:true}));
 const path=join(dir,'image-profile.enc'), key=randomBytes(32).toString('base64');
 const origins={sample:'https://example.invalid'};
 const store=imageProfileStore(path,key,origins);
 assert.equal(await store.load(),null);
 const name='fixture-model';
 const profile={schema:1,denomination:'CNY',provider:'sample',catalogOnly:[],models:[{
  spec:{id:name,label:name,ratios:{'1:1':['1:1@1K']},sizes:['1:1@1K'],maxReferences:2,maxReferenceBytes:1024,maxSingleReferenceBytes:1024,maxPromptChars:500},
  sizes:[{size:'1:1@1K',providerSize:'1:1',resolution:'1K',priceMicrosByReferenceCount:[12000,19000,31000]}]
 }]};
 await assert.rejects(store.save({...profile,provider:'unknown'}),{code:'IMAGE_PROFILE_INVALID'});
 await assert.rejects(store.save({...profile,endpoint:'https://elsewhere.invalid'}),{code:'IMAGE_PROFILE_INVALID'});
 await store.save(profile);
 assert(!(await readFile(path)).includes(Buffer.from(name)));
 const loaded=await imageProfileStore(path,key,origins).load();
 assert.equal(loaded.quote({model:name,size:'1:1@1K',references:['a','b']},2742).micros,31000);
 assert.equal(loaded.quote({model:name,size:'1:1@1K',references:['a','b','c']},2742),null);
 assert.equal(await imageProfileStore(path,randomBytes(32).toString('base64'),origins).load(),null);
 await writeFile(path,'corrupt');
 assert.equal(await store.load(),null);
});
