import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

// Regresi: app.js mati di top-level saat elemen #sd-provider tidak ada di
// ui.html (TypeError dari $('sd-provider').addEventListener), sehingga
// navigate()/hashchange dan handler submit Ganti Password tidak pernah
// terdaftar dan seluruh navigasi sidebar mati. Tes ini mengevaluasi app.js
// dengan DOM palsu tanpa #sd-provider dan membuktikan navigasi tetap jalan.
// Pola mengikuti tes statis yang sudah ada (video-clean-ui, cp019-fixes):
// baca sumber sebagai teks + evaluasi dengan stub minimal, tanpa DOM asli.
const appSrc=await readFile(new URL('../app.js',import.meta.url),'utf8');
const keysSrc=await readFile(new URL('../admin-keys.js',import.meta.url),'utf8');
const uiSrc=await readFile(new URL('../ui.html',import.meta.url),'utf8');
const internalSrc=await readFile(new URL('../internal.js',import.meta.url),'utf8');
const i18nSrc=await readFile(new URL('../i18n.js',import.meta.url),'utf8');

const VIEWS=['overview','projects','storyboard','image-studio','video-studio','motion-studio','voice-studio','film-studio','workflow','approvals','assets','history','help','credentials','provider-credit','team-password','audit','engine-readiness'];

function makeClassList(){
 const set=new Set();
 return {
  toggle(name,force){ if(force===undefined){ if(set.has(name))set.delete(name);else set.add(name); } else if(force)set.add(name);else set.delete(name); },
  add(name){ set.add(name); },
  remove(name){ set.delete(name); },
  contains(name){ return set.has(name); },
 };
}
function makeEl(id){
 const listeners=new Map();
 const el={
  id,value:'',textContent:'',disabled:false,hidden:false,checked:false,
  classList:makeClassList(),dataset:{},style:{},options:[],
  selectedOptions:[{textContent:'Video',disabled:false}],
  addEventListener(type,fn){ if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn); },
  listeners(type){ return listeners.get(type)??[]; },
  removeEventListener(){},querySelector:()=>null,querySelectorAll:()=>[],
  replaceChildren(){},append(){},focus(){},click(){},blur(){},
  setAttribute(){},getAttribute:()=>null,removeAttribute(){},
  scrollIntoView(){},reset(){},submit(){},pause(){},load(){},
  files:[],elements:{namedItem:()=>null},
 };
 return el;
}
function buildSandbox(missing){
 const els=new Map();
 const sections=VIEWS.map(id=>makeEl(id));
 const navLinks=VIEWS.map(view=>{ const el=makeEl('nav-'+view);el.dataset.view=view;return el; });
 const winListeners={};
 const windowStub={
  addEventListener(type,fn){ if(!winListeners[type])winListeners[type]=[];winListeners[type].push(fn); },
  location:{hash:'#team-password'},
  scrollTo(){},
  DramasakuLang:undefined,
 };
 const documentStub={
  title:'',hidden:false,
  getElementById(id){ if(missing.has(id))return null;if(!els.has(id))els.set(id,makeEl(id));return els.get(id); },
  querySelectorAll(selector){
   if(selector==='.view-section')return sections;
   if(selector==='.sidebar nav [data-view]')return navLinks;
   return [];
  },
  querySelector:()=>null,
  createElement:()=>makeEl('created'),
  body:{append(){},classList:makeClassList()},
  documentElement:{lang:'id'},
  addEventListener(){},
 };
 const sandbox={
  window:windowStub,document:documentStub,location:windowStub.location,
  console,setTimeout,clearTimeout,URL,
  // videoText didefinisikan i18n.js (dimuat sebelum app.js di halaman asli).
  videoText:(id,en)=>id,
  fetch:async()=>{ throw Error('fetch tidak boleh dipanggil saat evaluasi top-level'); },
  confirm:()=>true,
 };
 sandbox.globalThis=sandbox;
 return {sandbox,els,sections,winListeners,windowStub,documentStub};
}
const sectionById=(sections,id)=>sections.find(s=>s.id===id);

test('app.js: referensi #sd-provider dijaga, bukan pemanggilan langsung',()=>{
 assert.match(appSrc,/\$\('sd-provider'\)\?\.addEventListener/);
 assert.doesNotMatch(appSrc,/\$\('sd-provider'\)\.addEventListener/);
});

test('admin-keys.js: keyFormState dijaga untuk elemen yang tidak ada di ui.html',()=>{
 assert.match(keysSrc,/if\(providerField\)providerField\.hidden=group==='auto'/);
 assert.match(keysSrc,/if\(ruleTitle\)ruleTitle\.textContent='Aturan untuk kelompok '/);
 assert.doesNotMatch(keysSrc,/\$\('pool-provider-field'\)\.hidden/);
 assert.doesNotMatch(keysSrc,/\$\('pool-rule-title'\)\.textContent/);
});

test('app.js dievaluasi tanpa #sd-provider: navigasi sidebar dan Ganti Password tetap jalan',()=>{
 const {sandbox,els,sections,winListeners,windowStub}=buildSandbox(new Set(['sd-provider']));
 assert.equal(sandbox.document.getElementById('sd-provider'),null);
 assert.doesNotThrow(()=>vm.runInNewContext(appSrc,sandbox));
 // Listener hashchange terdaftar saat load.
 assert.equal((winListeners.hashchange??[]).length,1);
 // navigate() sudah jalan saat load dengan hash awal #team-password.
 assert.equal(sectionById(sections,'team-password').classList.contains('is-active'),true);
 assert.equal(sectionById(sections,'overview').classList.contains('is-active'),false);
 assert.equal(els.get('page-title').textContent,'Ganti Password');
 // Handler submit form Ganti Password terdaftar (baris 728 app.js).
 assert.equal(els.get('change-password').listeners('submit').length,1);
 // Simulasi klik sidebar Buat Video: hash berubah, view ikut berubah.
 windowStub.location.hash='#video-studio';
 for(const fn of winListeners.hashchange)fn();
 assert.equal(sectionById(sections,'video-studio').classList.contains('is-active'),true);
 assert.equal(sectionById(sections,'team-password').classList.contains('is-active'),false);
 assert.equal(els.get('page-title').textContent,'Buat Video AI');
});

test('admin-keys.js keyPoolsLoad jalan tanpa pool-provider-field dan pool-rule-title',async()=>{
 const {sandbox}=buildSandbox(new Set(['sd-provider','pool-provider-field','pool-rule-title']));
 sandbox.$=id=>sandbox.document.getElementById(id);
 sandbox.api=async path=>{
  if(path==='/api/key-pools')return {pools:[{id:'video',keys:[]},{id:'creative',keys:[]}]};
  if(path==='/api/keys')return {slots:{voice:{configured:false}}};
  return {};
 };
 sandbox.loadVideoControl=async()=>{};
 sandbox.sdRenderLiveJobs=async()=>{};
 sandbox.videoText=(id)=>id;
 sandbox.sdText=(id,text)=>{ const el=sandbox.document.getElementById(id);if(el)el.textContent=text; };
 assert.doesNotThrow(()=>vm.runInNewContext(keysSrc,sandbox));
 assert.equal(typeof sandbox.keyPoolsLoad,'function');
 await assert.doesNotReject(()=>sandbox.keyPoolsLoad());
});

// Tugas 1 (spec 3 Des 2026) — menu "Persetujuan" menjadi "Review Karya".
// Isi halaman review tidak berubah; ID/hash/data-view "approvals" tetap
// (deep link lama tetap jalan). Pola asersi teks sumber seperti tes di atas.
test('Tugas 1: menu "Persetujuan" menjadi "Review Karya", isi review tidak berubah',()=>{
 // Sidebar: tautan #approvals berlabel "Review Karya", bukan "Persetujuan".
 assert.match(uiSrc,/data-view="approvals"[^>]*>✓\s+Review Karya</);
 assert.doesNotMatch(uiSrc,/data-view="approvals"[^>]*>✓\s+Persetujuan</);
 // Judul halaman: <h2>Review Karya</h2>; judul lama hilang.
 assert.match(uiSrc,/<h2>Review Karya<\/h2>/);
 assert.doesNotMatch(uiSrc,/<h2>Persetujuan Karya<\/h2>/);
 // Kalimat isi review SENGAJA dipertahankan (artinya persetujuan aset).
 assert.match(uiSrc,/Persetujuan berlaku untuk aset dan versi cerita saat ini\./);
 // pageMeta: judul halaman dari navigate() menjadi "Review Karya".
 assert.match(appSrc,/'approvals':\['Review Karya','Tinjau hasil sebelum melanjutkan\.'\]/);
 assert.doesNotMatch(appSrc,/'approvals':\['Persetujuan Karya'/);
 // Pesan filmRenderHint() dan MEDIA_REVIEW_REQUIRED merujuk halaman baru.
 assert.match(internalSrc,/pada menu Review Karya\./);
 assert.doesNotMatch(internalSrc,/pada menu Persetujuan\./);
 assert.match(internalSrc,/pada Review Karya untuk versi cerita ini\./);
 // i18n: pasangan baru untuk label menu + judul; pasangan lama hilang.
 assert.match(i18nSrc,/\['Review Karya','Work Review'\]/);
 assert.match(i18nSrc,/\['✓\s+Review Karya','✓\s+Work Review'\]/);
 assert.doesNotMatch(i18nSrc,/\['Persetujuan','Approvals'\]/);
 assert.doesNotMatch(i18nSrc,/\['✓\s+Persetujuan','✓\s+Approvals'\]/);
 // ID, hash, dan data-view TIDAK berubah — deep link lama tetap jalan.
 assert.match(uiSrc,/id="approvals"/);
 assert.match(uiSrc,/href="#approvals"/);
});

// Tugas 2 (spec 3 Des 2026) — "Provider & Kredit" jadi menu sendiri.
// #video-central pindah dari #credentials ke halaman #provider-credit;
// semua ID di dalamnya tetap, logika tidak berubah.
test('Tugas 2: sidebar "Provider & Kredit" dan pageMeta halaman baru',()=>{
 // Entri baru di antara Kunci API dan Pengelolaan Kredit.
 const cred=uiSrc.indexOf('data-view="credentials"');
 const prov=uiSrc.indexOf('data-view="provider-credit"');
 const creditAdmin=uiSrc.indexOf('data-view="credit-admin"');
 assert.ok(cred>-1&&prov>cred&&creditAdmin>prov);
 assert.match(uiSrc,/data-view="provider-credit"[^>]*>Provider &amp; Kredit</);
 // Halaman baru: section view + #video-central di dalamnya.
 assert.match(uiSrc,/<section class="panel view-section" id="provider-credit">/);
 // pageMeta: judul halaman dari navigate().
 assert.match(appSrc,/'provider-credit':\['Provider & Kredit','Route, kartu provider, dan rekonsiliasi\.'\]/);
 // i18n: pasangan baru; judul lama "Pemakaian dan rekonsiliasi" hilang.
 assert.match(i18nSrc,/\['Provider & Kredit','Provider & Credit'\]/);
 assert.match(i18nSrc,/\['Pemakaian dan verifikasi biaya','Usage and cost verification'\]/);
 assert.match(uiSrc,/<h3>Pemakaian dan verifikasi biaya<\/h3>/);
 assert.doesNotMatch(uiSrc,/<h3>Pemakaian dan rekonsiliasi<\/h3>/);
});

test('app.js dievaluasi: navigate("provider-credit") membuka halaman baru',()=>{
 const {sandbox,els,sections,winListeners,windowStub}=buildSandbox(new Set(['sd-provider']));
 assert.doesNotThrow(()=>vm.runInNewContext(appSrc,sandbox));
 windowStub.location.hash='#provider-credit';
 for(const fn of winListeners.hashchange)fn();
 assert.equal(sectionById(sections,'provider-credit').classList.contains('is-active'),true);
 assert.equal(sectionById(sections,'credentials').classList.contains('is-active'),false);
 assert.equal(els.get('page-title').textContent,'Provider & Kredit');
});

// Redesain panel (spec 3 Des 2026) — Tugas 1: shell sidebar "Kesiapan Produksi".
// Grup nav ENGINE (paling bawah, setelah PENGATURAN) + entri + section +
// pageMeta. Panel-nya di Tugas 2; status span + ringkasan di Tugas 3;
// pasangan i18n di Tugas 5.
test('Tugas 1: sidebar "Kesiapan Produksi" dan pageMeta halaman baru',()=>{
 // Satu pintu kesiapan produksi; panel lama tidak muncul di sidebar.
 const audit=uiSrc.indexOf('data-view="audit"');
 const engine=uiSrc.indexOf('data-view="engine-readiness"');
 const group=uiSrc.indexOf('<div class="nav-group-label">PRODUKSI</div>');
 assert.equal(audit,-1);
 assert.ok(group>-1&&engine>group);
 assert.match(uiSrc,/data-view="engine-readiness"[^>]*>◈  Kesiapan Produksi<span class="gate-status" id="engine-readiness-status" hidden><\/span><\/a>/);
 // Halaman baru: section view + ringkasan + tiga kontainer panel kosong.
 assert.match(uiSrc,/<section class="panel view-section" id="engine-readiness">/);
 assert.match(uiSrc,/<p id="engine-readiness-summary" role="status">Memeriksa kesiapan…<\/p>/);
 assert.match(uiSrc,/<div id="engine-gate-video" class="panel-inner"><\/div>/);
 assert.match(uiSrc,/<div id="engine-gate-motion" class="panel-inner"><\/div>/);
 assert.match(uiSrc,/<div id="engine-gate-workflow" class="panel-inner"><\/div>/);
 // pageMeta: judul halaman dari navigate().
 assert.match(appSrc,/'engine-readiness':\['Kesiapan Produksi','Cek model, anggaran, dan perlengkapan sebelum membuat video\.'\]/);
});

test('app.js dievaluasi: navigate("engine-readiness") membuka halaman baru',()=>{
 const {sandbox,els,sections,winListeners,windowStub}=buildSandbox(new Set(['sd-provider']));
 assert.doesNotThrow(()=>vm.runInNewContext(appSrc,sandbox));
 windowStub.location.hash='#engine-readiness';
 for(const fn of winListeners.hashchange)fn();
 assert.equal(sectionById(sections,'engine-readiness').classList.contains('is-active'),true);
 assert.equal(sectionById(sections,'audit').classList.contains('is-active'),false);
 assert.equal(els.get('page-title').textContent,'Kesiapan Produksi');
});

// Redesain panel (spec 3 Des 2026) — Tugas 3: agregator status Kesiapan
// Engine. Membaca registry instance panel, menjumlah cek gagal (tanpa
// consent), memperbarui span status sidebar + ringkasan section.
test('Tugas 3: navigate("engine-readiness") memperbarui span status + ringkasan dari registry panel',()=>{
 const {sandbox,els,winListeners,windowStub}=buildSandbox(new Set(['sd-provider']));
 assert.doesNotThrow(()=>vm.runInNewContext(appSrc,sandbox));
 const go=()=>{
  windowStub.location.hash='#engine-readiness';
  for(const fn of winListeners.hashchange)fn();
 };
 // Span mulai tersembunyi (atribut hidden di ui.html); agregator menampilkannya.
 const statusEl=sandbox.document.getElementById('engine-readiness-status');
 statusEl.hidden=true;
 // Belum ada instance: "Belum diperiksa".
 go();
 assert.equal(statusEl.hidden,false,'agregator menampilkan span status');
 assert.equal(statusEl.textContent,'Belum diperiksa');
 assert.match(els.get('engine-readiness-summary').textContent,/Belum ada jalur yang diperiksa/);
 // Satu jalur gagal 2 cek (consent gagal TIDAK dihitung): span + ringkasan.
 windowStub.dramasakuVideoGatePanel={panels:{
  video:{evaluation:{checks:[
   {id:'input',state:'pass'},{id:'model',state:'fail'},{id:'balance',state:'pending'},{id:'consent',state:'fail'},
  ]}},
  motion:null,workflow:null,
 }};
 go();
 assert.equal(statusEl.textContent,'Gerbang: 2 cek belum lolos');
 assert.match(els.get('engine-readiness-summary').textContent,/2 cek belum lolos di 1 jalur/);
 // Semua hijau: "Gerbang: siap" + "Semua jalur siap."
 windowStub.dramasakuVideoGatePanel.panels.video.evaluation.checks.forEach(c=>{c.state='pass';});
 go();
 assert.equal(statusEl.textContent,'Gerbang: siap');
 assert.equal(els.get('engine-readiness-summary').textContent,'Semua jalur siap.');
});

test('Tugas 3: agregator dipanggil dari onBlockedChange ketiga jalur + navigate()',async()=>{
 const {readFile}=await import('node:fs/promises');
 const app=await readFile(new URL('../app.js',import.meta.url),'utf8');
 const motion=await readFile(new URL('../motion-studio.js',import.meta.url),'utf8');
 const workflow=await readFile(new URL('../workflow.js',import.meta.url),'utf8');
 assert.match(app,/function updateEngineReadinessStatus\(\)/,'agregator didefinisikan di app.js');
 assert.match(app,/window\.dramasakuEngineReadinessUpdate=updateEngineReadinessStatus/,'agregator diekspos untuk motion/workflow');
 assert.match(app,/onBlockedChange:\(blocked\)=>\{videoGateBlocked=blocked;sdApplyLiveButton\(\);updateEngineReadinessStatus\(\);\}/,'Buat Video memanggil agregator saat status gerbang berubah');
 assert.match(app,/if\(view==='engine-readiness'\)updateEngineReadinessStatus\(\);/,'navigate() menyegarkan agregator saat halaman dibuka');
 assert.match(app,/dramasakuVideoGatePanel\.panels/,'agregator membaca registry modul panel');
 assert.match(motion,/window\.dramasakuEngineReadinessUpdate\(\)/,'Gerak memanggil agregator (guard)');
 assert.match(workflow,/window\.dramasakuEngineReadinessUpdate\(\)/,'workflow memanggil agregator (guard)');
});

test('Panduan produksi memakai alur Video, Gambar, dan satu job',()=>{
 const help=uiSrc.slice(uiSrc.indexOf('id="help"')).split('</section>')[0];
 assert.match(help,/Membuat video/);
 assert.match(help,/Membuat gambar/);
 assert.match(help,/jangan klik Generate lagi/);
 assert.match(help,/72 jam/);
 assert.doesNotMatch(help,/Uji Mode Lokal|Studio Film|Storyboard|Periksa Status Lokal/);
});
