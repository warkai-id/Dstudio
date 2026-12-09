import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {createLocalConsole} from '../server.mjs';
import {modelShortInfo} from '../operator-view.mjs';
import {profiles} from '../../../packages/providers/src/video-routes.mjs';

// Butir 3 (Mas Ardi, 1 Des 2026): shortInfo tiap model Seedance 2.5 yang
// aktif — DUKUNGAN (ref gambar/video/audio, durasi, resolusi) + HARGA,
// singkat, padat, Bahasa Indonesia. Semua angka terverifikasi dari profil
// katalog live + tabel harga (kurs ¥1=Rp2.742). Tidak ada nama provider.
const expected={
 'Seedance2.5 · 720P（全参考）':'Route 3 — ¥0,468/dtk · 30 dtk ≈ Rp38.498 · 720p · 4–30 detik · rasio 9:16/16:9/1:1 · ref 30 gambar/10 video/10 audio · referensi penuh, bisa mulai 4 detik',
 'seedance2.5-S（全参考）':'Full Reference S 720p — ¥0,35/dtk · 30 dtk ≈ Rp28.791 · 720p · 5–30 detik · rasio 9:16/16:9/1:1/4:3/3:4/21:9 · ref 30 gambar/10 video/10 audio · referensi penuh, termurah per detik',
 'seedance-2.5 · 720P · 澜驰B(¥7.5)':'Lanchi B 720p — flat ¥7,5/video · 30 dtk ≈ Rp20.565 · 720p · 5–30 detik · rasio 9:16/16:9/1:1 · ref 30 gambar/10 video/10 audio · harga sama untuk semua durasi',
 'HappyWan-720p':'HappyWan-720p — ¥0,28/dtk · 45 dtk ≈ Rp34.549 · 720p · 2–45 detik · rasio 16:9/9:16/1:1/4:3/3:4 · ref 50 gambar/10 video/10 audio · rute terpisah · klip video/audio 2–45 dtk (total maks 45 dtk/kategori) · batas aplikasi 15.000 karakter (target lokal, belum limit resmi provider)',
 'seedance2.5-720p-jm':'Seedance 720p JM — ¥0,33/dtk · 30 dtk ≈ Rp27.146 · 720p · 4–30 detik · rasio 16:9/9:16/1:1/21:9/4:3/3:4 · ref 30 gambar/10 video/10 audio · rute terpisah · maks 30 total item · klip video/audio min 2 dtk (total maks 30 dtk/kategori) · batas aplikasi 15.000 karakter (target lokal, belum limit resmi provider)',
};

test('shortInfo: model Hubmodel dan HappyWan-720p aktif — dukungan + harga, tanpa nama provider',()=>{
 for(const m of profiles){
  const info=modelShortInfo(m);
  assert.equal(info,expected[m.id],m.id);
  assert.doesNotMatch(info,/hubmodel|888api|aiide/i);
 }
 assert.equal(modelShortInfo({id:'dramasaku-seedance-2.5'}),'Otomatis — model dipilih dari route aktif; harga mengikuti model terpilih.');
 assert.equal(modelShortInfo({id:'tidak-ada'}),null);
});

test('shortInfo: /api/video/catalog membawa shortInfo tiap model',async t=>{
 const root=await mkdtemp(join(tmpdir(),'dramasaku-shortinfo-'));
 const port=43000+Math.floor(Math.random()*9000);
 const app=createLocalConsole({port,adminToken:'test-shortinfo-admin-token-123456',vaultKey:randomBytes(32).toString('base64'),vaultFile:join(root,'secret.enc.json')});
 await app.listen();
 t.after(async()=>{await new Promise(r=>app.server.close(r));await rm(root,{recursive:true,force:true});});
 const base=`http://127.0.0.1:${port}`;
 const login=await fetch(base+'/api/login',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({token:'test-shortinfo-admin-token-123456'})});
 assert.equal(login.status,200);
 const cookie=login.headers.get('set-cookie').split(';')[0];
 const csrf=(await login.json()).csrf;
 const res=await fetch(base+'/api/video/catalog',{headers:{cookie}});
 assert.equal(res.status,200);
 const catalog=await res.json();
 assert.equal(catalog.models.length,5);
 for(const m of catalog.models){
  assert.equal(m.shortInfo,expected[m.id],m.id);
  assert.doesNotMatch(m.shortInfo,/hubmodel|888api|aiide/i);
 }
 // Elemen penampung di Buat Video: satu kartu premium model yang dipilih
 // (judul + harga 30 dtk + dukungan), bukan daftar semua model.
 const ui=await readFile(new URL('../ui.html',import.meta.url),'utf8');
 assert.match(ui,/<div id="sd-model-info" class="model-card" hidden><\/div>/);
 assert.ok(ui.indexOf('id="sd-model-info"')>ui.indexOf('id="sd-model"'));
 const server=await readFile(new URL('../server.mjs',import.meta.url),'utf8');
 assert.match(server,/shortInfo:modelShortInfo\(\{id:'dramasaku-seedance-2\.5'\}\)/);
 assert.match(server,/catalogWithShortInfo\(\)/);
});

test('shortInfo: /api/video/status automaticFormat (Otomatis) membawa shortInfo',async t=>{
 // Katalog live mock: ketiga model ada di key Hubmodel.
 const ids=profiles.map(m=>m.id);
 const provider=async(url,opts={})=>{
  if(new URL(url).pathname.endsWith('/models'))return Response.json({data:ids.map(id=>({id}))});
  return Response.json({status:'completed'});
 };
 const root=await mkdtemp(join(tmpdir(),'dramasaku-shortinfo-live-'));
 const port=43000+Math.floor(Math.random()*9000);
 const app=createLocalConsole({port,managedVideo:true,adminToken:'test-shortinfo-live-token-123456',vaultKey:randomBytes(32).toString('base64'),vaultFile:join(root,'secret.enc.json'),videoEnabled:true,videoCapabilityVerified:true,videoFetchImpl:provider,keyTestFetchImpl:provider,channelFetch:provider});
 await app.listen();
 t.after(async()=>{await new Promise(r=>app.server.close(r));await app.videoEngine.close();await rm(root,{recursive:true,force:true});});
 const base=`http://127.0.0.1:${port}`;
 let cookie='',csrf='';
 const call=async(path,method='GET',body)=>{
  const r=await fetch(base+path,{method,headers:{...(cookie?{cookie}:{}),origin:base,...(method!=='GET'?{'x-dramasaku-csrf':csrf,'content-type':'application/json'}:{})},body:method==='GET'?undefined:JSON.stringify(body||{})});
  const set=r.headers.get('set-cookie');
  if(set?.startsWith('ds_session='))cookie=set.split(';')[0];
  const data=await r.json().catch(()=>({}));
  if(data.csrf)csrf=data.csrf;
  return {status:r.status,data};
 };
 assert.equal((await call('/api/login','POST',{token:'test-shortinfo-live-token-123456'})).status,200);
 await app.keyPools.add({label:'Hubmodel mock',provider:'hubmodel',group:'video',secret:'mock-hubmodel-key'});
 assert.equal((await call('/api/credits/lot','POST',{provider:'hubmodel',unit:'CNY',units:30,principal:82260,fee:0,reference:'HUBMODEL-QA-30CNY'})).status,200);
 assert.equal((await call('/api/credits/request','POST',{id:'req-qa-50000',amount:50000})).status,201);
 assert.equal((await call('/api/credits/fund','POST',{owner:'local-admin',kind:'topup',amount:50000,reference:'ACC-qa-50000',related:'req-qa-50000',lot:(await call('/api/credits/lots')).data.lots[0].id})).status,200);
 const revision=(await call('/api/video-control')).data.revision;
 assert.equal((await call('/api/video-control','POST',{provider:'hubmodel',manual:'hubmodel',mode:'manual',priority:1,limit:1,enabled:true,quote:30000,credit:32260,revision})).status,200);
 const status=(await call('/api/video/status')).data;
 assert.equal(status.automaticFormat.id,'dramasaku-seedance-2.5');
 assert.equal(status.automaticFormat.shortInfo,'Otomatis — model dipilih dari route aktif; harga mengikuti model terpilih.');
 assert.ok(status.availableModels.includes('dramasaku-seedance-2.5'));
});
