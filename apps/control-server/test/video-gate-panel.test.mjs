import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

// Tugas 5.2 — Panel Gerbang Generate (fake-DOM, pola sidebar-navigation).
// evaluate() murni + create() merender 8 baris cek, menonaktifkan tombol
// bila ada cek gagal, dan menghitung ulang tiap perubahan input.
// Tidak ada generate berbayar di tes ini.
const panelSrc=await readFile(new URL('../video-gate-panel.js',import.meta.url),'utf8');
const messages={
  VIDEO_VIDEO_DISABLED:'Video belum diaktifkan.',
  VIDEO_MODEL_PROFILE_UNVERIFIED:'Profil model belum terverifikasi.',
  VIDEO_NO_ACTIVE_KEY:'Tambahkan key video aktif.',
  VIDEO_MODEL_NOT_AVAILABLE:'Key belum memiliki akses model ini.',
  VIDEO_ROUTE_DISABLED:'Jalur ini belum diaktifkan admin.',
  VIDEO_ACCOUNT_FULL:'Dua slot akun sedang dipakai.',
  INVALID_PROMPT:'Prompt wajib diisi, maksimal 20.000 karakter.',
  VIDEO_TAG_UNBOUND:'Ada tag prompt yang belum memiliki lampiran.',
  VIDEO_LOCAL_ASSETS_NEED_PUBLIC_REFERENCE:'Lampiran lokal butuh URL publik.',
  VIDEO_BUDGET_REQUIRED:'Anggaran tersedia belum mencukupi.',
  VIDEO_CLIP_BUDGET:'Total komitmen biaya klip melebihi Rp50.000.',
  CREDIT_INSUFFICIENT:'Saldo operator tidak cukup.',
  VIDEO_DUPLICATE_JOB:'Video yang sama sedang dibuat.',
  VIDEO_QUOTE_CHANGED:'Estimasi biaya berubah.',
};
function makeClassList(){
  const set=new Set();
  return {
    toggle(name,force){if(force===undefined){if(set.has(name))set.delete(name);else set.add(name);}else if(force)set.add(name);else set.delete(name);},
    add(name){set.add(name);},remove(name){set.delete(name);},contains(name){return set.has(name);},
    toString(){return [...set].join(' ');},
  };
}
function makeEl(tag='div'){
  const el={
    tagName:tag.toUpperCase(),children:[],classList:makeClassList(),dataset:{},style:{},
    textContent:'',hidden:false,disabled:false,checked:false,value:'',
    className:'',id:'',
    append(...nodes){for(const n of nodes){if(n)this.children.push(n);}},
    prepend(...nodes){for(const n of [...nodes].reverse()){if(n)this.children.unshift(n);}},
    replaceChildren(...nodes){this.children=nodes.filter(Boolean);},
    setAttribute(k,v){this[k]=v;},getAttribute(k){return this[k]??null;},removeAttribute(k){delete this[k];},
    addEventListener(){},removeEventListener(){},focus(){},click(){},
    scrollIntoView(){},querySelector:()=>null,querySelectorAll:()=>[],
  };
  return el;
}
function buildSandbox(){
  const els=new Map();
  const documentStub={
    createElement:(tag)=>makeEl(tag),
    getElementById:(id)=>{if(!els.has(id))els.set(id,makeEl());return els.get(id);},
    querySelector:()=>null,querySelectorAll:()=>[],body:makeEl('body'),
  };
  const sandbox={
    window:{},document:documentStub,console,setTimeout,clearTimeout,
    videoText:(id)=>id,
    videoMessage:(code)=>messages[code]||code,
    api:async()=>{throw Error('api stub must be overridden per test');},
    openView:()=>{},
  };
  sandbox.window=sandbox;sandbox.globalThis=sandbox;
  vm.createContext(sandbox);
  vm.runInContext(panelSrc,sandbox);
  return {sandbox,els,documentStub};
}
const tick=(ms=20)=>new Promise(r=>setTimeout(r,ms));
const GOOD_INPUT={model:'seedance2.5-S（全参考）',mode:'text_to_video',prompt:'A lighthouse in fog',duration:5,ratio:'9:16',resolution:'720p',assets:[]};
const GOOD_STATUS={enabled:true,capabilityVerified:true,credentialVerified:true,configured:true,
  availableModels:['seedance2.5-S（全参考）','Seedance2.5 · 720P（全参考）'],occupied:0,jobs:[]};
const GOOD_CONTROL={mode:'manual',manual:'hubmodel',routes:[{id:'hubmodel',enabled:true,contractReady:true,credit:200000,quote:50000}]};
const GOOD_BALANCE={available:100000,held:0,spent:0};
const GOOD_PREVIEW={input:{...GOOD_INPUT},requestHash:'req-hash-1',missingReferences:[],quote:4799,estimate:4799};
const goodData=()=>({status:GOOD_STATUS,control:GOOD_CONTROL,balance:GOOD_BALANCE,preview:GOOD_PREVIEW,previewError:null,inputError:null});

test('5.2 evaluate: 8 cek, semua hijau bila data lengkap',()=>{
  const {sandbox}=buildSandbox();
  const ev=sandbox.dramasakuVideoGatePanel.evaluate(GOOD_INPUT,goodData(),{orderChecked:false});
  assert.equal(ev.checks.length,8);
  assert.equal(ev.checks.map(c=>c.id).join(','),'session,key,route,input,references,price,duplicate,consent');
  assert.equal(ev.blocked,false);
  assert.equal(ev.quote,4799);
  assert.equal(ev.requestHash,'req-hash-1');
  assert.equal(ev.checks.find(c=>c.id==='consent').state,'info','cek 8 tidak pernah memblokir');
  assert.equal(ev.gate1.length,5);
  assert.equal(ev.gate1.find(g=>g.id==='length').state,'pass');
  assert.equal(ev.gate1.find(g=>g.id==='dialog').state,'pass');
  assert.equal(ev.gate1.find(g=>g.id==='cost').state,'pass');
  assert.equal(ev.gate1.find(g=>g.id==='order').state,'manual','urutan prompt checklist manual');
});
test('5.2 evaluate: prompt kosong -> cek 4 merah, tombol terblokir',()=>{
  const {sandbox}=buildSandbox();
  const ev=sandbox.dramasakuVideoGatePanel.evaluate({...GOOD_INPUT,prompt:''},goodData(),{});
  assert.equal(ev.checks.find(c=>c.id==='input').state,'fail');
  assert.equal(ev.checks.find(c=>c.id==='input').reason,'Prompt wajib diisi, maksimal 8.000 karakter.');
  assert.equal(ev.blocked,true);
  assert.ok(ev.failed.includes('input'));
});
test('5.2 evaluate: saldo operator kurang -> cek 6 merah CREDIT_INSUFFICIENT + selisih',()=>{
  const {sandbox}=buildSandbox();
  const data=goodData();data.balance={available:100,held:0,spent:0};
  const ev=sandbox.dramasakuVideoGatePanel.evaluate(GOOD_INPUT,data,{});
  const price=ev.checks.find(c=>c.id==='price');
  assert.equal(price.state,'fail');
  assert.match(price.reason,/Saldo operator kurang Rp4\.699/);
  assert.equal(price.fix.view,'credit-admin');
  assert.equal(ev.blocked,true);
});
test('5.2 evaluate: kredit route kurang -> cek 6 merah VIDEO_BUDGET_REQUIRED',()=>{
  const {sandbox}=buildSandbox();
  const data=goodData();data.control={mode:'manual',manual:'hubmodel',routes:[{id:'hubmodel',enabled:true,contractReady:true,credit:100,quote:50000}]};
  const ev=sandbox.dramasakuVideoGatePanel.evaluate(GOOD_INPUT,data,{});
  const price=ev.checks.find(c=>c.id==='price');
  assert.equal(price.state,'fail');
  assert.match(price.reason,/Kredit route kurang Rp4\.699/);
  assert.equal(price.fix.view,'provider-credit');
});
test('5.2 evaluate: job sama sedang berjalan -> cek 7 merah duplikat',()=>{
  const {sandbox}=buildSandbox();
  const data=goodData();
  data.status={...GOOD_STATUS,occupied:1,jobs:[{id:'j1',requestHash:'req-hash-1',status:'running'}]};
  const ev=sandbox.dramasakuVideoGatePanel.evaluate(GOOD_INPUT,data,{});
  assert.equal(ev.checks.find(c=>c.id==='duplicate').state,'fail');
  assert.equal(ev.blocked,true);
});
test('5.2 evaluate: Gate 1 — dialog melebihi batas + prompt > 20.000',()=>{
  const {sandbox}=buildSandbox();
  const dialog=Array.from({length:9},(_,i)=>'KINAN: "baris dialog '+(i+1)+'"').join('\n');
  const ev=sandbox.dramasakuVideoGatePanel.evaluate({...GOOD_INPUT,prompt:dialog,duration:10},goodData(),{orderChecked:true});
  assert.equal(ev.gate1.find(g=>g.id==='dialog').state,'fail','9 baris > maks 6 untuk 10 detik');
  assert.equal(ev.gate1.find(g=>g.id==='order').state,'pass','urutan dicentang manual');
  const long=sandbox.dramasakuVideoGatePanel.evaluate({...GOOD_INPUT,prompt:'x'.repeat(20001)},goodData(),{});
  assert.equal(long.gate1.find(g=>g.id==='length').state,'fail');
  assert.equal(long.checks.find(c=>c.id==='input').state,'fail');
});
test('5.2 panel DOM: 8 baris + Gate 1, cek merah -> tombol disabled + alasan tampil',async()=>{
  const {sandbox}=buildSandbox();
  const container=makeEl('div'),button=makeEl('button');
  let blocked=null,blockedEv=null;
  const panel=sandbox.dramasakuVideoGatePanel.create({
    idPrefix:'video',source:'video',
    getContainer:()=>container,
    getInput:()=>({...GOOD_INPUT,prompt:''}),
    preview:async()=>GOOD_PREVIEW,
    getStatus:()=>GOOD_STATUS,getControl:()=>GOOD_CONTROL,getBalance:()=>GOOD_BALANCE,
    onBlockedChange:(b,ev)=>{blocked=b;blockedEv=ev;button.disabled=b;},
  });
  await tick(50);
  // Panel ter-render: 1 root berisi head + list 8 + Gate 1 + alasan.
  const root=container.children[0];
  assert.ok(root,'panel harus ter-render di container');
  const list=root.children.find(c=>c.className==='video-gate-list');
  assert.equal(list.children.length,8,'daftar harus punya 8 baris cek');
  assert.equal(blocked,true,'prompt kosong -> tombol terblokir');
  assert.equal(button.disabled,true);
  const reason=root.children.find(c=>c.className==='video-gate-reason');
  assert.match(reason.textContent,/Prompt wajib diisi/,'alasan tampil di bawah panel');
  panel.destroy();
});
test('5.2 panel DOM: semua hijau -> tombol enabled; perubahan input memicu hitung ulang',async()=>{
  const {sandbox}=buildSandbox();
  const container=makeEl('div'),button=makeEl('button');
  let input={...GOOD_INPUT};
  let previewCalls=0;
  const panel=sandbox.dramasakuVideoGatePanel.create({
    idPrefix:'video',source:'video',
    getContainer:()=>container,
    getInput:()=>({...input}),
    preview:async(i)=>{previewCalls++;return {...GOOD_PREVIEW,input:{...i}};},
    getStatus:()=>GOOD_STATUS,getControl:()=>GOOD_CONTROL,getBalance:()=>GOOD_BALANCE,
    onBlockedChange:(b)=>{button.disabled=b;},
  });
  await tick(50);
  assert.equal(button.disabled,false,'semua cek hijau -> tombol enabled');
  assert.equal(previewCalls,1,'preview pertama jalan saat mount');
  // Ubah input (durasi 5 -> 10): debounce 600 ms lalu preview ulang.
  input={...input,duration:10};
  panel.refresh();
  await tick(50);
  assert.equal(previewCalls,1,'debounce: belum ada preview ulang sebelum 600 ms');
  await tick(700);
  assert.equal(previewCalls,2,'perubahan input memicu hitung ulang (preview baru)');
  assert.equal(button.disabled,false,'tetap enabled setelah hitung ulang');
  panel.destroy();
});
test('5.2 panel DOM: cek 8 (konfirmasi) tidak pernah memblokir tombol',async()=>{
  const {sandbox}=buildSandbox();
  const container=makeEl('div'),button=makeEl('button');
  let blocked=null;
  const panel=sandbox.dramasakuVideoGatePanel.create({
    idPrefix:'video',source:'video',
    getContainer:()=>container,
    getInput:()=>({...GOOD_INPUT}),
    preview:async()=>GOOD_PREVIEW,
    getStatus:()=>GOOD_STATUS,getControl:()=>GOOD_CONTROL,getBalance:()=>GOOD_BALANCE,
    onBlockedChange:(b)=>{blocked=b;button.disabled=b;},
  });
  await tick(50);
  assert.equal(blocked,false);
  assert.equal(button.disabled,false);
  panel.destroy();
});

// ---- 5.3: komponen yang sama dipakai ulang di Gerak + Alur Produksi ----
test('5.3 panel dipakai ulang: prefix motion + workflow merender 8 cek yang sama',async()=>{
  const {sandbox}=buildSandbox();
  for(const prefix of ['motion','wf']){
    const container=makeEl('div');
    const panel=sandbox.dramasakuVideoGatePanel.create({
      idPrefix:prefix,source:prefix==='motion'?'motion':'workflow',
      getContainer:()=>container,
      getInput:()=>({...GOOD_INPUT}),
      preview:async()=>GOOD_PREVIEW,
      getStatus:()=>GOOD_STATUS,getControl:()=>GOOD_CONTROL,getBalance:()=>GOOD_BALANCE,
    });
    await tick(50);
    const root=container.children[0];
    assert.ok(root,prefix+': panel ter-render');
    const list=root.children.find(c=>c.className==='video-gate-list');
    assert.equal(list.children.length,8,prefix+': 8 baris cek');
    assert.equal(list.id,prefix+'-gate-list','id list memakai prefix '+prefix);
    panel.destroy();
  }
});
test('5.3 getInput gagal kompilasi (Gerak) -> cek 4 tampilkan pesan, tanpa preview',async()=>{
  const {sandbox}=buildSandbox();
  const container=makeEl('div'),button=makeEl('button');
  let previewCalls=0,blocked=null;
  const panel=sandbox.dramasakuVideoGatePanel.create({
    idPrefix:'motion',source:'motion',
    getContainer:()=>container,
    // Pola nyata motionInput(): input fallback + pesan kompilasi di `error`.
    getInput:()=>({...GOOD_INPUT,error:'Pilih gambar karakter / frame awal.'}),
    preview:async()=>{previewCalls++;return GOOD_PREVIEW;},
    getStatus:()=>GOOD_STATUS,getControl:()=>GOOD_CONTROL,getBalance:()=>GOOD_BALANCE,
    onBlockedChange:(b)=>{blocked=b;button.disabled=b;},
  });
  await tick(50);
  assert.equal(blocked,true,'error kompilasi -> tombol terblokir');
  assert.equal(button.disabled,true);
  assert.equal(previewCalls,0,'input tidak valid -> preview tidak dipanggil');
  const root=container.children[0];
  const reason=root.children.find(c=>c.className==='video-gate-reason');
  assert.match(reason.textContent,/Pilih gambar karakter/,'pesan kompilasi tampil sebagai alasan');
  panel.destroy();
});
test('5.3 kontainer berubah (final() bangun ulang DOM) -> panel membangun ulang ke kontainer baru',async()=>{
  const {sandbox}=buildSandbox();
  const containerA=makeEl('div'),containerB=makeEl('div');
  let current=containerA;
  const panel=sandbox.dramasakuVideoGatePanel.create({
    idPrefix:'wf',source:'workflow',
    getContainer:()=>current,
    getInput:()=>({...GOOD_INPUT}),
    preview:async()=>GOOD_PREVIEW,
    getStatus:()=>GOOD_STATUS,getControl:()=>GOOD_CONTROL,getBalance:()=>GOOD_BALANCE,
  });
  await tick(50);
  assert.equal(containerA.children.length,1,'panel di kontainer pertama');
  current=containerB; // final() berikutnya membangun ulang DOM
  panel.refresh();
  await tick(50);
  assert.equal(containerB.children.length,1,'panel dibangun ulang ke kontainer baru');
  const list=containerB.children[0].children.find(c=>c.className==='video-gate-list');
  assert.equal(list.children.length,8,'kontainer baru punya 8 baris cek');
  panel.destroy();
});
test('5.3 wiring statis: ketiga jalur memanggil komponen panel yang sama',async()=>{
  const {readFile}=await import('node:fs/promises');
  const app=await readFile(new URL('../app.js',import.meta.url),'utf8');
  const motion=await readFile(new URL('../motion-studio.js',import.meta.url),'utf8');
  const workflow=await readFile(new URL('../workflow.js',import.meta.url),'utf8');
  const ui=await readFile(new URL('../ui.html',import.meta.url),'utf8');
  const panel=await readFile(new URL('../video-gate-panel.js',import.meta.url),'utf8');
  assert.match(app,/mountVideoGatePanel\(\)/,'Buat Video memasang panel');
  assert.match(ui,/id="engine-gate-video"/,'ui.html punya kontainer Buat Video di sidebar Kesiapan Produksi');
  assert.match(motion,/mountMotionGatePanel\(\)/,'Gerak memasang panel di paint()');
  assert.match(motion,/preview: \(\) =>\s*api\("\/api\/motion\/preview"/,'Gerak memakai /api/motion/preview');
  assert.match(ui,/id="engine-gate-motion"/,'ui.html punya kontainer Gerak di sidebar Kesiapan Produksi');
  assert.match(workflow,/q\("#engine-gate-workflow"\)/,'workflow memasang panel ke kontainer sidebar');
  assert.match(workflow,/dramasakuVideoGatePanel\.create/,'workflow membuat panel dari modul yang sama');
  assert.match(workflow,/wfGateBlocked \|\| !record\.approvalValid/,'blokir panel dilipat ke tombol wf-send');
  assert.match(panel,/window\.dramasakuVideoGatePanel=\{create,evaluate/,'modul panel diekspos sekali untuk ketiga jalur');
  // Redesain sidebar Tugas 2: kontainer lama + lencana header HILANG.
  assert.doesNotMatch(ui,/id="video-gate"/,'ui.html tidak lagi punya kontainer panel di Buat Video');
  assert.doesNotMatch(ui,/id="motion-gate"/,'ui.html tidak lagi punya kontainer panel di Studio Gerak');
  assert.doesNotMatch(ui,/id="video-gate-badge"/,'lencana header Gerbang dihapus');
  assert.doesNotMatch(workflow,/id="wf-gate"/,'final() workflow tidak lagi merender kontainer panel');
  assert.doesNotMatch(panel,/getBadge/,'modul panel tidak lagi mengenal getBadge');
  // Registry: tiap jalur mendaftarkan instance-nya setelah create().
  assert.match(panel,/panels,register/,'modul panel mengekspos registry + register');
  assert.match(app,/dramasakuVideoGatePanel\.register\('video'/,'Buat Video mendaftarkan instance ke registry');
  assert.match(motion,/dramasakuVideoGatePanel\.register\("motion"/,'Gerak mendaftarkan instance ke registry');
  assert.match(workflow,/dramasakuVideoGatePanel\.register\("workflow"/,'workflow mendaftarkan instance ke registry');
  // Redesain sidebar Tugas 4: satu peringatan krusial per studio.
  assert.match(ui,/id="sd-gate-warning"/,'ui.html punya peringatan Buat Video');
  assert.match(ui,/id="motion-gate-warning"/,'ui.html punya peringatan Gerak');
  assert.match(workflow,/id="wf-gate-warning"/,'final() workflow merender peringatan');
  assert.match(app,/getWarningEl:\(\)=>\$\('sd-gate-warning'\)/,'Buat Video memasang peringatan ke panel');
  assert.match(motion,/getWarningEl: \(\) => \$\("motion-gate-warning"\)/,'Gerak memasang peringatan ke panel');
  assert.match(workflow,/getWarningEl: \(\) => q\("#wf-gate-warning"\)/,'workflow memasang peringatan ke panel');
  assert.match(panel,/getWarningEl/,'modul panel mengenal getWarningEl');
});

test('redesain sidebar Tugas 4: satu peringatan krusial di studio (alasan pertama + tautan), sembunyi saat lolos',async()=>{
  const {sandbox}=buildSandbox();
  const container=makeEl('div'),button=makeEl('button'),warning=makeEl('p');
  warning.hidden=true;
  let input={...GOOD_INPUT,prompt:''};
  const panel=sandbox.dramasakuVideoGatePanel.create({
    idPrefix:'video',source:'video',
    getContainer:()=>container,getWarningEl:()=>warning,
    getInput:()=>({...input}),
    preview:async()=>GOOD_PREVIEW,
    getStatus:()=>GOOD_STATUS,getControl:()=>GOOD_CONTROL,getBalance:()=>GOOD_BALANCE,
    onBlockedChange:(b)=>{button.disabled=b;},
  });
  await tick(50);
  assert.equal(warning.hidden,false,'cek gagal -> peringatan tampil');
  assert.match(warning.children[0],/Prompt wajib diisi/,'alasan gagal pertama tampil');
  const link=warning.children[1];
  assert.equal(link.tagName,'A','tautan ke Kesiapan Produksi');
  assert.equal(link.href,'#engine-readiness','tautan menuju halaman Kesiapan Produksi');
  assert.equal(link.textContent,'Lihat di Kesiapan Produksi');
  assert.equal(button.disabled,true,'tombol tetap terkunci saat ada peringatan');
  // Perbaiki input: semua lolos -> peringatan hilang + tombol enabled.
  input={...GOOD_INPUT};
  panel.refresh();
  await tick(700);
  assert.equal(warning.hidden,true,'semua lolos -> peringatan sembunyi');
  assert.equal(warning.children.length,0,'isi peringatan dibersihkan');
  assert.equal(button.disabled,false,'tombol enabled setelah lolos');
  panel.destroy();
});

test('redesain sidebar Tugas 2: registry panels + register()',async()=>{
  const {sandbox}=buildSandbox();
  const mod=sandbox.dramasakuVideoGatePanel;
  assert.deepEqual(Object.keys(mod.panels),['video','motion','workflow'],'registry punya tiga jalur');
  assert.equal(mod.panels.video,null,'belum terdaftar sebelum mount');
  const container=makeEl('div');
  const panel=mod.create({
    idPrefix:'video',source:'video',
    getContainer:()=>container,
    getInput:()=>({...GOOD_INPUT}),
    preview:async()=>GOOD_PREVIEW,
    getStatus:()=>GOOD_STATUS,getControl:()=>GOOD_CONTROL,getBalance:()=>GOOD_BALANCE,
  });
  mod.register('video',panel);
  assert.equal(mod.panels.video,panel,'register() menyimpan instance');
  mod.register('tidak-ada',panel);
  assert.equal(mod.panels['tidak-ada'],undefined,'register() mengabaikan sumber tak dikenal');
  await tick(50);
  panel.destroy();
});

 test('stale quote cannot authorize changed input; newest input is quoted next',async()=>{
 const {sandbox}=buildSandbox();let input={...GOOD_INPUT};const pending=[];
 const panel=sandbox.dramasakuVideoGatePanel.create({getContainer:()=>makeEl(),getInput:()=>input,preview:i=>new Promise(resolve=>pending.push({i,resolve})),getStatus:()=>GOOD_STATUS,getControl:()=>GOOD_CONTROL,getBalance:()=>GOOD_BALANCE});
 await tick();input={...input,duration:10};panel.refresh(true);
 pending[0].resolve({...GOOD_PREVIEW,estimate:111,input:pending[0].i});await tick();
 assert.notEqual(panel.evaluation.estimate,111);assert.equal(panel.blocked,true);assert.equal(pending.length,2);
 pending[1].resolve({...GOOD_PREVIEW,estimate:222,input:pending[1].i});await tick();assert.equal(panel.evaluation.estimate,222);panel.destroy();
 });

test('team mode reports unverified wallet without offline activation advice or false catalog failure',()=>{
 const {sandbox}=buildSandbox();const data=goodData();
 data.status={...GOOD_STATUS,enabled:false,availableModels:[],catalogModels:GOOD_STATUS.availableModels,paidBlockReason:'HUBMODEL_WALLET_UNVERIFIED'};
 const ev=sandbox.dramasakuVideoGatePanel.evaluate(GOOD_INPUT,data,{});
 assert.equal(ev.blocked,true);assert.match(ev.checks[0].reason,/belum terverifikasi/);
 assert.equal(ev.checks[0].fix.view,'team-dashboard');assert.equal(ev.checks.find(c=>c.id==='key').state,'pass');
});
