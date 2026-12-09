import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

// Toggle lihat/sembunyikan password + perbaikan tag section wallet yang rusak.
// Regresi 1: form login (#adminpass) dan Ganti Password (#change-password)
// tidak punya cara melihat password yang diketik.
// Regresi 2: ui.html baris `id="wallet">` dan `id="credit-admin">` adalah teks
// mentah (tag pembuka <section ...> hilang saat port panel Provider & Kredit),
// sehingga teks itu tampil literal di bawah form Ganti Password dan panel
// saldo selalu terlihat di semua view (bukan view-section). Pola sandbox
// mengikuti sidebar-navigation.test.mjs: baca sumber sebagai teks + evaluasi
// app.js dengan DOM palsu, tanpa DOM asli.
const ui=await readFile(new URL('../ui.html',import.meta.url),'utf8');
const appSrc=await readFile(new URL('../app.js',import.meta.url),'utf8');
const i18nSrc=await readFile(new URL('../i18n.js',import.meta.url),'utf8');

const PASSWORD_IDS=['adminpass','old-password','new-password','repeat-password'];
const VIEWS=['overview','projects','storyboard','image-studio','video-studio','motion-studio','voice-studio','film-studio','workflow','approvals','assets','history','help','credentials','team-password','audit','credit-admin'];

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
 const attrs=new Map();
 const el={
  id,value:'',textContent:'',type:'',disabled:false,hidden:false,checked:false,
  classList:makeClassList(),dataset:{},style:{},options:[],
  selectedOptions:[{textContent:'Video',disabled:false}],
  addEventListener(type,fn){ if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn); },
  listeners(type){ return listeners.get(type)??[]; },
  click(){ for(const fn of listeners.get('click')??[])fn(); },
  removeEventListener(){},querySelector:()=>null,querySelectorAll:()=>[],
  replaceChildren(){},append(){},focus(){},blur(){},
  setAttribute(name,value){ attrs.set(name,String(value)); },
  getAttribute(name){ return attrs.has(name)?attrs.get(name):null; },
  removeAttribute(name){ attrs.delete(name); },
  scrollIntoView(){},reset(){},submit(){},pause(){},load(){},
  files:[],elements:{namedItem:()=>null},
 };
 return el;
}
function buildSandbox(){
 const els=new Map();
 const sections=VIEWS.map(id=>makeEl(id));
 const navLinks=VIEWS.map(view=>{ const el=makeEl('nav-'+view);el.dataset.view=view;return el; });
 const toggles=PASSWORD_IDS.map(id=>{ const el=makeEl('toggle-'+id);el.dataset.togglePassword=id;el.textContent='Lihat';return el; });
 const winListeners={};
 const windowStub={
  addEventListener(type,fn){ if(!winListeners[type])winListeners[type]=[];winListeners[type].push(fn); },
  location:{hash:'#team-password'},
  scrollTo(){},
  DramasakuLang:undefined,
 };
 const documentStub={
  title:'',hidden:false,
  getElementById(id){ if(!els.has(id))els.set(id,makeEl(id));return els.get(id); },
  querySelectorAll(selector){
   if(selector==='.view-section')return sections;
   if(selector==='.sidebar nav [data-view]')return navLinks;
   if(selector==='[data-toggle-password]')return toggles;
   return [];
  },
  querySelector:()=>null,
  createElement:()=>makeEl('created'),
  body:{append(){},classList:makeClassList()},
  documentElement:{lang:'id'},
  addEventListener(){},
 };
 for(const id of PASSWORD_IDS)documentStub.getElementById(id).type='password';
 const sandbox={
  window:windowStub,document:documentStub,location:windowStub.location,
  console,setTimeout,clearTimeout,URL,
  fetch:async()=>{ throw Error('fetch tidak boleh dipanggil saat evaluasi top-level'); },
  confirm:()=>true,
 };
 sandbox.globalThis=sandbox;
 return {sandbox,els,sections,winListeners,windowStub,toggles};
}

test('ui.html: halaman dompet user sudah dihapus; section credit-admin punya tag pembuka yang benar',()=>{
 assert.doesNotMatch(ui,/id="wallet"/,'section #wallet (dompet user) harus sudah dihapus — UI admin saja');
 assert.doesNotMatch(ui,/id="studio-credit-summary"/,'ringkasan pemakaian per-studio harus sudah dihapus dari header');
 assert.doesNotMatch(ui,/data-go="wallet"/,'tombol Saldo saya tidak boleh lagi mengarah ke #wallet');
 assert.match(ui,/id="credit-balance-link" data-go="credit-admin"/,'tombol Saldo saya harus membuka Pengelolaan Kredit');
 assert.match(ui,/<section class="panel view-section" id="credit-admin">/);
 assert.doesNotMatch(ui,/(^|\n)id="wallet">/,'teks mentah id="wallet"> masih ada');
 assert.doesNotMatch(ui,/(^|\n)id="credit-admin">/,'teks mentah id="credit-admin"> masih ada');
});

test('ui.html: tiap kolom password punya tombol toggle lihat/sembunyikan',()=>{
 for(const id of PASSWORD_IDS){
  assert.match(ui,new RegExp(`data-toggle-password="${id}"`),`toggle untuk #${id} hilang`);
 }
 const toggles=[...ui.matchAll(/<button[^>]*data-toggle-password="[^"]+"[^>]*>/g)];
 assert.equal(toggles.length,4,'harus ada tepat 4 tombol toggle password');
 for(const [button] of toggles){
  assert.match(button,/type="button"/,'toggle harus type="button" supaya tidak submit form');
  assert.match(button,/aria-label="Lihat password"/);
 }
});

test('app.js + i18n.js: logika toggle ada dan teksnya bisa diterjemahkan',()=>{
 assert.match(appSrc,/document\.querySelectorAll\('\[data-toggle-password\]'\)\.forEach\(bindPasswordToggle\)/);
 assert.match(appSrc,/input\.type=show\?'text':'password'/);
 assert.match(appSrc,/button\.textContent=show\?'Sembunyikan':'Lihat'/);
 assert.match(i18nSrc,/\['Lihat','Show'\]/);
 assert.match(i18nSrc,/\['Sembunyikan','Hide'\]/);
 assert.match(i18nSrc,/\['Lihat password','Show password'\]/);
 assert.match(i18nSrc,/\['Sembunyikan password','Hide password'\]/);
});

test('app.js dievaluasi: klik toggle membalik type input dan teks tombol',()=>{
 const {sandbox,els,toggles}=buildSandbox();
 assert.doesNotThrow(()=>vm.runInNewContext(appSrc,sandbox));
 for(const toggle of toggles){
  const id=toggle.dataset.togglePassword;
  const input=els.get(id);
  assert.equal(toggle.listeners('click').length,1,`toggle #${id} tidak terdaftar`);
  assert.equal(input.type,'password');
  assert.equal(toggle.textContent,'Lihat');
  toggle.click();
  assert.equal(input.type,'text',`#${id} harus terlihat setelah klik pertama`);
  assert.equal(toggle.textContent,'Sembunyikan');
  assert.equal(toggle.getAttribute('aria-pressed'),'true');
  assert.equal(toggle.getAttribute('aria-label'),'Sembunyikan password');
  toggle.click();
  assert.equal(input.type,'password',`#${id} harus tersembunyi lagi setelah klik kedua`);
  assert.equal(toggle.textContent,'Lihat');
  assert.equal(toggle.getAttribute('aria-pressed'),'false');
 }
 // Toggle satu kolom tidak mengubah kolom lain.
 const first=toggles[0];
 first.click();
 assert.equal(els.get('adminpass').type,'text');
 for(const other of PASSWORD_IDS.slice(1))assert.equal(els.get(other).type,'password');
});

test('app.js dievaluasi: #wallet & studio kreatif nonaktif jatuh ke Buat Video; #credit-admin tetap bisa dinavigasi',()=>{
 const {sandbox,sections,winListeners,windowStub,els}=buildSandbox();
 assert.doesNotThrow(()=>vm.runInNewContext(appSrc,sandbox));
 const sectionById=(id)=>sections.find(s=>s.id===id);
 windowStub.location.hash='#wallet';
 for(const fn of winListeners.hashchange)fn();
 assert.equal(sectionById('video-studio').classList.contains('is-active'),true,'hash #wallet harus jatuh kembali ke Buat Video');
 assert.equal(els.get('page-title').textContent,'Buat Video AI');
 for(const hiddenView of ['motion-studio','voice-studio','film-studio']){
  windowStub.location.hash='#'+hiddenView;
  for(const fn of winListeners.hashchange)fn();
  assert.equal(sectionById('video-studio').classList.contains('is-active'),true,`hash #${hiddenView} harus diarahkan ke Buat Video`);
  assert.equal(sectionById(hiddenView).classList.contains('is-active'),false);
 }
 windowStub.location.hash='#credit-admin';
 for(const fn of winListeners.hashchange)fn();
 assert.equal(sectionById('credit-admin').classList.contains('is-active'),true);
 assert.equal(els.get('page-title').textContent,'Pengelolaan Kredit');
});
