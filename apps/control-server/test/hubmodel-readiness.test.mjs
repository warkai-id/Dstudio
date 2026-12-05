import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createServer as createNetServer} from 'node:net';
import {randomBytes} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseStagingEnv,startStagingConsole} from '../../../scripts/staging-console-lib.mjs';
import {referenceDelivery} from '../reference-delivery.mjs';

const PUBLIC_ORIGIN='https://studio-stg.example';
const MEDIA_ORIGIN='https://media-stg.example';
const PUBLIC_HOST=new URL(PUBLIC_ORIGIN).host;
const MEDIA_HOST=new URL(MEDIA_ORIGIN).host;
const UNIQUE_PASS='Dramasaku!2026#Readiness';

async function freePort(){
 return await new Promise((resolve,reject)=>{
  const s=createNetServer();
  s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});
  s.on('error',reject);
 });
}

function httpCall({port,path,method='GET',host,origin,cookie,csrf,contentType,body}){
 return new Promise((resolve,reject)=>{
  const headers={host};
  if(origin)headers.origin=origin;
  if(cookie)headers.cookie=cookie;
  if(csrf)headers['x-dramasaku-csrf']=csrf;
  if(contentType)headers['content-type']=contentType;
  const payload=body===undefined?null:Buffer.isBuffer(body)?body:Buffer.from(JSON.stringify(body),'utf8');
  if(payload)headers['content-length']=String(payload.byteLength);
  const req=http.request({hostname:'127.0.0.1',port,path,method,headers},res=>{
   const chunks=[];
   res.on('data',c=>chunks.push(c));
   res.on('end',()=>{
    const buf=Buffer.concat(chunks);
    let json=null;
    try{json=JSON.parse(buf.toString('utf8'));}catch{}
    resolve({status:res.statusCode,headers:res.headers,body:buf,json});
   });
  });
  req.on('error',reject);
  if(payload)req.write(payload);
  req.end();
 });
}

function baseEnv(dataDir,port,extra={}){
 return {
  PORT:String(port),
  STUDIO_OFFLINE:'1',
  DRAMASAKU_DATA_DIR:dataDir,
  DRAMASAKU_CONTAINER_BIND:'1',
  DRAMASAKU_PUBLIC_ORIGIN:PUBLIC_ORIGIN,
  DRAMASAKU_REFERENCE_MEDIA_ORIGIN:MEDIA_ORIGIN,
  DRAMASAKU_LOCAL_ADMIN_TOKEN:'staging-admin-operator-token-2026-secure',
  DRAMASAKU_VAULT_KEY_B64:randomBytes(32).toString('base64'),
  DRAMASAKU_INITIAL_TEAM_PASSWORD:UNIQUE_PASS,
  ...extra,
 };
}

test('parseStagingEnv enforces strict distinct HTTPS DRAMASAKU_REFERENCE_MEDIA_ORIGIN',()=>{
 const common={
  DRAMASAKU_DATA_DIR:'/tmp/ds-media-test',
  DRAMASAKU_PUBLIC_ORIGIN:PUBLIC_ORIGIN,
  DRAMASAKU_LOCAL_ADMIN_TOKEN:'01234567890123456789',
  DRAMASAKU_VAULT_KEY_B64:randomBytes(32).toString('base64'),
 };
 assert.equal(parseStagingEnv(common).referenceMediaOrigin,null);
 assert.equal(parseStagingEnv({...common,DRAMASAKU_REFERENCE_MEDIA_ORIGIN:MEDIA_ORIGIN}).referenceMediaOrigin,MEDIA_ORIGIN);
 assert.throws(()=>parseStagingEnv({...common,DRAMASAKU_REFERENCE_MEDIA_ORIGIN:'http://media-stg.example'}),/https/);
 assert.throws(()=>parseStagingEnv({...common,DRAMASAKU_REFERENCE_MEDIA_ORIGIN:'https://media-stg.example/'}),/trailing slash/);
 assert.throws(()=>parseStagingEnv({...common,DRAMASAKU_REFERENCE_MEDIA_ORIGIN:'https://media-stg.example/reference-media'}),/no path/);
 assert.throws(()=>parseStagingEnv({...common,DRAMASAKU_REFERENCE_MEDIA_ORIGIN:PUBLIC_ORIGIN}),/distinct/);
});

test('dedicated signed-media origin serves ONLY valid HMAC /reference-media and hard-blocks dashboard/API',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'ds-media-iso-'));
 const port=await freePort();
 const env=baseEnv(dir,port);
 const inst=await startStagingConsole({env});
 t.after(async()=>{await inst.close();await rm(dir,{recursive:true,force:true});});

 // Login on dashboard host succeeds
 const login=await httpCall({port,path:'/api/login',method:'POST',host:PUBLIC_HOST,origin:PUBLIC_ORIGIN,contentType:'application/json',body:{token:UNIQUE_PASS}});
 assert.equal(login.status,200);
 const cookie=login.headers['set-cookie'][0].split(';')[0];
 const csrf=login.json.csrf;

 // Upload asset via dashboard host
 const png=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082','hex');
 const up=await httpCall({port,path:'/api/seedance/assets?name=ref.png',method:'POST',host:PUBLIC_HOST,origin:PUBLIC_ORIGIN,cookie,csrf,contentType:'application/octet-stream',body:png});
 assert.equal(up.status,201);
 const asset=inst.app.seedance.resolveAsset(up.json.asset.id);

 // Signed URL is bound to dedicated MEDIA_ORIGIN
 const delivery=referenceDelivery(MEDIA_ORIGIN,env.DRAMASAKU_VAULT_KEY_B64,inst.app.seedance);
 const signedUrl=delivery.resolve(asset,true).providerReference;
 assert.ok(signedUrl.startsWith(MEDIA_ORIGIN+'/reference-media/'));
 const signedPath=new URL(signedUrl).pathname;

 // Valid GET and HEAD on MEDIA_HOST succeed with strict no-store & noindex headers
 const okGet=await httpCall({port,path:signedPath,host:MEDIA_HOST});
 assert.equal(okGet.status,200);
 assert.deepEqual(okGet.body,png);
 assert.equal(okGet.headers['cache-control'],'private, no-store, max-age=0');
 assert.equal(okGet.headers['x-robots-tag'],'noindex, nofollow');

 const okHead=await httpCall({port,path:signedPath,method:'HEAD',host:MEDIA_HOST});
 assert.equal(okHead.status,200);
 assert.equal(okHead.body.length,0);

 // Same signed path is NOT served on dashboard PUBLIC_HOST when dedicated media host is configured
 const onDash=await httpCall({port,path:signedPath,host:PUBLIC_HOST});
 assert.equal(onDash.status,401);

 // Dashboard, API, health, login, listing, unsigned path, and POST are ALL blocked on MEDIA_HOST
 for(const [method,path] of [
  ['GET','/'],
  ['GET','/api/health'],
  ['GET','/api/session'],
  ['GET','/api/hubmodel/readiness'],
  ['GET','/api/key-pools'],
  ['POST','/api/login'],
  ['GET','/reference-media/'],
  ['GET',`/reference-media/${asset.id}`],
  ['POST',signedPath],
  ['DELETE',signedPath],
 ]){
  const r=await httpCall({port,path,method,host:MEDIA_HOST,origin:MEDIA_ORIGIN});
  assert.equal(r.status,404,`expected 404 on MEDIA_HOST for ${method} ${path}, got ${r.status}`);
  assert.equal(r.json?.error,'MEDIA_UNAVAILABLE');
 }
});

test('GET /api/hubmodel/readiness requires auth, stays paid OFF, reports exact blockers without secrets',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'ds-readiness-'));
 const port=await freePort();
 const env=baseEnv(dir,port,{DRAMASAKU_HUBMODEL_MEDIA_HOSTS:'cdn.example.org'});
 const inst=await startStagingConsole({env});
 t.after(async()=>{await inst.close();await rm(dir,{recursive:true,force:true});});

 // Anonymous denied
 const anon=await httpCall({port,path:'/api/hubmodel/readiness',host:PUBLIC_HOST});
 assert.equal(anon.status,401);

 // Authenticated operator gets readiness snapshot
 const login=await httpCall({port,path:'/api/login',method:'POST',host:PUBLIC_HOST,origin:PUBLIC_ORIGIN,contentType:'application/json',body:{token:UNIQUE_PASS}});
 const cookie=login.headers['set-cookie'][0].split(';')[0];
 const res=await httpCall({port,path:'/api/hubmodel/readiness',host:PUBLIC_HOST,cookie});
 assert.equal(res.status,200);
 assert.equal(res.json.provider,'hubmodel');
 assert.equal(res.json.productionReady,false);
 assert.equal(res.json.paidCallsEnabled,false);
 assert.equal(res.json.primaryProductionCandidate,'seedance2.5-S（全参考）');
 assert.equal(res.json.internalTeam,true);
 assert.equal(res.json.wallet.state,'unverified');
 assert.equal(res.json.signedMedia.mode,'dedicated_origin');
 assert.equal(res.json.signedMedia.dashboardBlockedOnMediaHost,true);
 assert.deepEqual(res.json.mediaHostsAllowlist,{configured:true,count:1});
 assert.equal(res.json.payloadShape,'content');
 assert.ok(res.json.blockers.includes('HUBMODEL_WALLET_UNVERIFIED'));
 assert.ok(res.json.blockers.includes('HUBMODEL_PRICING_CONTRACT_PENDING'));
 assert.ok(res.json.blockers.includes('OWNER_CANARY_APPROVAL_PENDING'));
 assert.ok(!res.json.blockers.includes('SIGNED_MEDIA_ORIGIN_NOT_SEPARATED'));
 assert.ok(!res.json.blockers.includes('HUBMODEL_MEDIA_HOSTS_UNCONFIGURED'));

 // Never leaks secrets
 const raw=JSON.stringify(res.json);
 assert.ok(!raw.includes(env.DRAMASAKU_LOCAL_ADMIN_TOKEN));
 assert.ok(!raw.includes(env.DRAMASAKU_VAULT_KEY_B64));
 assert.ok(!raw.includes(UNIQUE_PASS));
});
