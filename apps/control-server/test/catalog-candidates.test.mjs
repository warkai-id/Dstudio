import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFile} from 'node:fs/promises';
import {catalogCandidates} from '../catalog-candidates.mjs';import {createProviderConnectionTester} from '../provider-connection.mjs';import {profiles} from '../../../packages/providers/src/video-routes.mjs';
const ids=['HT2.5-480p','HT2.5-720p','HT2.5-1080p'];
test('HT candidates require exact ID; missing, aliases and 4k never become candidates or routes',()=>{
 assert.deepEqual(catalogCandidates([]),[]);assert.deepEqual(catalogCandidates(['HT-2.5-480','ht2.5-720p','HT2.5-1080p ','HT2.5-4k']),[]);
 assert.deepEqual(catalogCandidates([...ids,...ids]).map(m=>m.id),ids);assert.ok(ids.every(id=>!profiles.some(p=>p.id===id)));
});
test('Periksa Koneksi result renders exact HT candidates as unavailable, with GET-only egress',async()=>{
 const keyId='a'.repeat(24);let calls=0;
 const tester=createProviderConnectionTester({keyPools:{list:async()=>({pools:[{keys:[{id:keyId,provider:'hubmodel',group:'video',enabled:true}]}]}),getForInternalTask:async()=>'dummy-catalog-test-only'},fetchImpl:async(url,o)=>{calls++;assert.equal(url,'https://huatianli.cc/v1/models');assert.equal(o.method,'GET');assert.equal(o.redirect,'manual');assert.equal(o.body,undefined);return Response.json({data:[...ids,'HT2.5-4k','gpt-image-2'].map(id=>({id}))});}});
 const result=await tester.test({keyId});assert.equal(calls,1);assert.equal(result.generationCalls,0);assert.equal(result.enablesPaidGeneration,false);assert.deepEqual(result.catalogImageModels,['gpt-image-2']);assert.deepEqual(result.matchingVideoModels,[]);assert.ok(result.catalogCandidates.every(m=>!m.dispatchAllowed));
 const source=await readFile(new URL('../admin-keys.js',import.meta.url),'utf8');
 const el=()=>({children:[],textContent:'',append(...nodes){this.children.push(...nodes);},querySelector(){return null;}});const card=el();
 const ctx=vm.createContext({document:{createElement:el},videoText:id=>id,card,result});vm.runInContext(source.slice(source.indexOf('function keyCheckNote('),source.indexOf('let keyPoolLoadPromise=')),ctx);vm.runInContext('keyCheckNote(card,result,{})',ctx);
 assert.match(card.children.find(e=>e.className==='key-image-note').textContent,/Gambar terdeteksi.*gpt-image-2/);
 const candidates=card.children.find(e=>e.className==='key-catalog-candidates');assert.equal(candidates.children.length,3);for(const [i,line] of candidates.children.entries()){assert.ok(line.textContent.startsWith(ids[i]));assert.match(line.textContent,/belum siap dipakai/);}
});
