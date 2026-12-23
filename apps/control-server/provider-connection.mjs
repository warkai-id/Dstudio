import {catalogCandidates} from './catalog-candidates.mjs';
import {origins,profiles} from '../../packages/providers/src/video-routes.mjs';
/** Read-only credential verification. No generation endpoints, reservations or paid flags. */
/** Endpoint katalog read-only per provider video (terpisah, tanpa fallback silang). */
const endpoints={hubmodel:'https://huatianli.cc/v1/models','888api':'https://888api.xin/v1/models'};
// Catalog observation does not authorize image dispatch.
export const catalogImageModelIds = ids => ids.filter(id => /^(?:gpt-image-[a-z0-9._-]+|(?:doubao-)?seedream(?:[-_.][a-z0-9._-]+)?)$/i.test(id));
const fail=(code,status=422)=>Object.assign(new Error(code),{code,status});
async function boundedJson(response){
 if(!(response.headers.get('content-type')||'').toLowerCase().startsWith('application/json')||!response.body)throw fail('KEY_CHECK_INVALID_RESPONSE',502);
 const limit=1024*1024;
 if(Number(response.headers.get('content-length'))>limit)throw fail('KEY_CHECK_RESPONSE_TOO_LARGE',502);
 const reader=response.body.getReader();const parts=[];let total=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>limit){await reader.cancel().catch(()=>{});throw fail('KEY_CHECK_RESPONSE_TOO_LARGE',502);}parts.push(Buffer.from(value));}}
 finally{reader.releaseLock();}
 try{return JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{throw fail('KEY_CHECK_INVALID_RESPONSE',502);}
}
export function createProviderConnectionTester({keyPools,fetchImpl=fetch,cooldownMs=30000,clock=Date.now}={}){
 const inFlight=new Map(),last=new Map(),lastResults=new Map();
 return Object.freeze({
  lastResult(keyId){return lastResults.get(keyId)??null;},
  test({keyId}={}){
   if(typeof keyId!=='string'||!/^[a-f0-9]{24}$/.test(keyId))return Promise.reject(fail('INVALID_KEY_ID'));
   if(inFlight.has(keyId))return inFlight.get(keyId);
   const run=(async()=>{
    try{
     const snapshot=await keyPools.list();const key=snapshot.pools.flatMap(p=>p.keys).find(k=>k.id===keyId);
     if(!key)throw fail('KEY_NOT_FOUND',404);
     if(!key.enabled)throw fail('KEY_DISABLED',409);
     if(!Object.hasOwn(endpoints,key.provider))throw fail('KEY_CHECK_PROVIDER_UNSUPPORTED',422);
     const now=clock();if(last.has(keyId)&&now-last.get(keyId)<cooldownMs)throw fail('KEY_CHECK_COOLDOWN',429);
     last.set(keyId,now);
     const secret=await keyPools.getForInternalTask(keyId,key.group,key.provider);
     let response;try{response=await fetchImpl(endpoints[key.provider],{method:'GET',headers:{authorization:`Bearer ${secret}`,accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(15000)});}catch{throw fail('KEY_CHECK_UNAVAILABLE',503);}
     const base={provider:key.provider,keyId,checkedAt:new Date().toISOString(),method:'GET',generationCalls:0,enablesPaidGeneration:false,videoContractTested:false};
     if([401,403].includes(response.status)){const r={...base,state:'rejected',catalogReadable:false};lastResults.set(keyId,r);return r;}
     if(response.status===429){const r={...base,state:'rate_limited',catalogReadable:false};lastResults.set(keyId,r);return r;}
     if(response.status!==200)throw fail(response.status>=300&&response.status<400?'KEY_CHECK_REDIRECT_REFUSED':'KEY_CHECK_UNAVAILABLE',502);
     const data=await boundedJson(response);
     const entries=data?.data;
     const field='id';
     if(!Array.isArray(entries)||entries.length>10000||entries.some(m=>typeof m?.[field]!=='string'))throw fail('KEY_CHECK_INVALID_RESPONSE',502);
     const modelIds=[...new Set(entries.map(m=>m[field]))];
     if(modelIds.some(id=>id.length>160||(Object.hasOwn(origins,key.provider)?/[\p{C}<>]/u.test(id):!/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(id))||id===secret))throw fail('KEY_CHECK_INVALID_RESPONSE',502);
     const ids=new Set(modelIds);
     const r={...base,state:'connected',catalogReadable:true,modelCount:ids.size,modelIds,catalogImageModels:catalogImageModelIds(modelIds),catalogCandidates:catalogCandidates(modelIds),matchingVideoModels:profiles.filter(m=>m.provider===key.provider&&m.dispatchAllowed!==false).filter(m=>ids.has(m.id)||(m.catalogAliases||[]).some(alias=>ids.has(alias))).map(m=>m.id)};
     lastResults.set(keyId,r);
     return r;
    }finally{inFlight.delete(keyId);}
   })();
   inFlight.set(keyId,run);
   return run;
  },
 });
}
