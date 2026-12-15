import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {createImageResults} from '../image-results.mjs';
import {createSeedanceLocalStore} from '../../../packages/media/src/seedance-local-store.mjs';
import {openCredits} from '../credit-ledger.mjs';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
test('received image survives failed gallery save and restart; concurrent recovery saves and charges once',async()=>{
 const root=await mkdtemp(join(tmpdir(),'image-recovery-'));const id='a'.repeat(24);let saves=0;
 const assets=createSeedanceLocalStore({root:join(root,'assets')});await assets.init();
 const ledger=openCredits(join(root,'credits.sqlite'));ledger.seedRates();ledger.fund({owner:'local-admin',kind:'allocation',amount:10000,reference:'fixture'});ledger.hold(id,'local-admin',{studio:'image',provider:'hubmodel',model:'gpt-image-2'},548);
 const settle=r=>ledger.settle({job:r.id,method:'invoice',evidence:r.requestHash,rupiah:r.charged});
 try{
  const broken=createImageResults({root:join(root,'results'),settle,saveAsset:async()=>{throw Error('disk temporarily unavailable');}});
  const generationDetail={prompt:'Akram dan Gika menatap bintang.',references:[]};
  await broken.begin({id,projectId:'fixture-project',charged:548,generationDetail});
  await assert.rejects(broken.finish(id,{bytes:png,requestHash:'hash-fixture'}),{code:'IMAGE_ASSET_RECOVERY_PENDING'});
  assert.equal((await broken.list())[0].state,'result_received');assert.equal(assets.listAssets().length,0);
  const restored=createImageResults({root:join(root,'results'),settle,saveAsset:async(...args)=>{saves++;return assets.addAsset(...args);}});
  await Promise.all([restored.recoverAll({startup:true}),restored.recoverAll()]);
  assert.equal(saves,1);assert.equal(assets.listAssets().length,1);
  const asset=assets.listAssets()[0];assert.equal(asset.hasGenerationDetail,true);
  assert.deepEqual(assets.resolveAsset(asset.id).generationDetail,generationDetail);assert.equal((await restored.list())[0].state,'ready');
  assert.equal(ledger.balance('local-admin').spent,548);
  const reboot=createImageResults({root:join(root,'results'),settle,saveAsset:()=>{throw Error('must not archive again');}});await reboot.recoverAll({startup:true});
  assert.equal(ledger.balance('local-admin').spent,548);
 }finally{ledger.close?.();await rm(root,{recursive:true,force:true});}
});
test('restart keeps missing provider result ambiguous and never invents an asset',async()=>{
 const root=await mkdtemp(join(tmpdir(),'image-unknown-'));let calls=0;
 try{
  const journal=createImageResults({root,settle:()=>{calls++;},saveAsset:()=>{calls++;}});
  await journal.begin({id:'b'.repeat(24),charged:548,provider:'mock',costMicros:100});
  await journal.recoverAll();assert.equal((await journal.list())[0].state,'submitting');
  await journal.recoverAll({startup:true});assert.equal((await journal.list())[0].state,'submission_unknown');assert.equal((await journal.teamHolds()).length,1);assert.equal(calls,0);
  await journal.recoverAll({now:Date.now()+6*60*60*1000});
  assert.ok((await journal.list())[0].autoClosedAt);
  assert.equal((await journal.list())[0].state,'submission_unknown');
  assert.equal((await journal.teamHolds()).length,0);
  assert.equal(calls,0);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('remote receipt retries the same job, reports failure stage, and settles once',async t=>{
 const root=await mkdtemp(join(tmpdir(),'image-retry-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const id='c'.repeat(24), projectId='fixture-project';let loaded=0, charges=0, assets=0;
 const issues=[];
 const receipt={url:'https://example.invalid/result'};
 const records=createImageResults({root,onRecoveryIssue:issue=>issues.push(issue),
  loadMedia:async r=>{assert.deepEqual(r.receipt,receipt);if(++loaded<=2)throw Error('IMAGE_PRIVATE_MEDIA_HOST');return {bytes:png,mime:'image/png'};},
  settle:r=>{assert.equal(r.id,id);charges++;},
  saveAsset:async(bytes,name,options)=>{assert.deepEqual(bytes,png);assert.equal(options.generatedJobId,id);assets++;return {id:'d'.repeat(24)};},
 });
 await records.begin({id,projectId});
 await records.receive(id,receipt);
 assert.deepEqual(await records.recoverAll({projectId:'different-project'}),[]);
 assert.equal(loaded,0);
 await records.recoverAll({projectId});await records.recoverAll({projectId});
 assert.deepEqual(issues,[{jobId:id,stage:'media',reason:'IMAGE_PRIVATE_MEDIA_HOST'}]);
 assert.equal(charges,0);
 await Promise.all([records.recoverAll({projectId}),records.recoverAll({projectId})]);
 assert.equal(charges,1);assert.equal(assets,1);
 assert.equal((await records.list())[0].state,'ready');
});

test('admin-supplied verified PNG is tied to a charged existing receipt and cannot settle twice',async t=>{
 const root=await mkdtemp(join(tmpdir(),'image-verified-png-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const id='e'.repeat(24), fresh='f'.repeat(24), projectId='fixture-project';let charges=0;
 const received={provider:'fixture',costMicros:37500,charged:103,projectId};
 const records=createImageResults({root,settle:r=>{assert.equal(r.id,id);assert.equal(r.verifiedArtifactTask,'task-fixture');charges++;},
  saveAsset:async(bytes,name,options)=>{assert.deepEqual(bytes,png);assert.equal(options.generatedJobId,id);return {id:'a'.repeat(24)};}});
 await records.begin({...received,id});
 await records.begin({...received,id:fresh});
 const attach={bytes:png,evidenceRef:'task-fixture',chargedMicros:37500};
 await assert.rejects(records.recoverVerifiedPng(id,attach),{code:'IMAGE_RECOVERY_CONFIRMATION_MISMATCH'});
 await records.receive(id,{url:'https://example.invalid/original-job'});
 await records.receive(fresh,{url:'https://example.invalid/another-job'});
 await assert.rejects(records.recoverVerifiedPng(id,{...attach,chargedMicros:1}),{code:'IMAGE_RECOVERY_CONFIRMATION_MISMATCH'});
 assert.equal((await records.recoverVerifiedPng(id,attach)).state,'ready');
 assert.equal((await records.recoverVerifiedPng(id,attach)).state,'ready');
 await assert.rejects(records.recoverVerifiedPng(fresh,attach),{code:'IMAGE_RECOVERY_EVIDENCE_USED'});
 assert.equal(charges,1);
});
