// One Gate panel — komponen checklist "Gerbang Generate" (Tugas 5.2/5.3).
// Satu komponen, tiga tempat: Buat Video, Studio Gerak, Alur Produksi.
// Panel HANYA menampilkan status gerbang + memberi tahu pemanggil lewat
// onBlockedChange (pemanggil yang menggabungkan dengan syarat tombolnya
// sendiri, mis. sdCanGenerate). Gerbang yang mengikat tetap
// videoGate.check() di server saat submit() — panel tidak pernah memicu
// generate berbayar, tidak hold, dan tidak memanggil provider kecuali
// preview (POST /api/video/preview atau /api/motion/preview, tanpa biaya).
//
// Data panel: GET /api/video/status (model katalog + job terbuka) +
// GET /api/video-control (route + kredit) + GET /api/credits/me (saldo
// operator) — ketiganya di-cache 30 detik — + preview yang di-debounce
// 600 ms tiap perubahan input. Bila data belum ada, cek tampil
// 'pending' (kuning) dan tombol tetap disabled sampai gerbang terkonfirmasi.
(function(){
 const OPEN=new Set(['waiting','sending','submitted','queued','running','download_pending']);
 const DIALOG_LINE=/^\s*[A-Z][A-Z0-9 _'\-]{1,30}:\s*"/;
 const CHECKS=[
  {id:'session',idLabel:'Sesi & mode',enLabel:'Session & mode'},
  {id:'key',idLabel:'Kunci & katalog',enLabel:'Key & catalog'},
  {id:'route',idLabel:'Route & slot',enLabel:'Route & slots'},
  {id:'input',idLabel:'Input valid',enLabel:'Valid input'},
  {id:'references',idLabel:'Referensi lengkap',enLabel:'Complete references'},
  {id:'price',idLabel:'Harga & saldo',enLabel:'Price & balance'},
  {id:'duplicate',idLabel:'Duplikat',enLabel:'Duplicate'},
  {id:'consent',idLabel:'Konfirmasi manusia',enLabel:'Human confirmation'},
 ];
 const GATE1=[
  {id:'brief',idLabel:'Brief lengkap',enLabel:'Complete brief'},
  {id:'order',idLabel:'Urutan prompt benar',enLabel:'Correct prompt order'},
  {id:'length',idLabel:'Batas prompt',enLabel:'Prompt limit'},
  {id:'dialog',idLabel:'Dialog dalam batas durasi',enLabel:'Dialogue within duration limit'},
  {id:'cost',idLabel:'Biaya ≤ plafon',enLabel:'Cost within cap'},
 ];
 // Registry instance per jalur (redesain sidebar): dibaca agregator
 // updateEngineReadinessStatus() di app.js. Nilai null sebelum dipasang.
 const panels={video:null,motion:null,workflow:null};
 function register(source,panel){if(source in panels)panels[source]=panel;}
 const msg=(code)=>(typeof videoMessage==='function'?videoMessage(code):code); const txt=(id,en)=>(typeof videoText==='function'?videoText(id,en):id);
 const rp=(n)=>'Rp'+Number(n||0).toLocaleString('id-ID');
 const countDialogLines=(prompt)=>(prompt||'').split('\n').filter(line=>DIALOG_LINE.test(line)).length;
 const promptLimit=(model)=>({
  'HappyWan-720p':15000,'seedance2.5-720p-jm':15000,'seedance2.5-S（全参考）':8000,
 }[model]??20000);
 const inputHash=(input)=>{try{return JSON.stringify([input?.model,input?.mode,input?.prompt,input?.duration,input?.ratio,input?.resolution,input?.generateAudio,input?.assets]);}catch{return String(Date.now());}};

 // Evaluasi murni (tanpa DOM/fetch) — bisa dites langsung.
 // input: {model, mode, prompt, duration, ratio, resolution, assets}.
 // data: {status, control, balance, preview, previewError, inputError}.
 // manual: {orderChecked} — checklist Gate 1 butir urutan (manual).
 function evaluate(input,data,manual){
  data=data||{};manual=manual||{};
  const status=data.status||null,control=data.control||null,balance=data.balance||null;
  const preview=data.preview||null,previewError=data.previewError||null;
  const model=input?.model||'';
  const prompt=typeof input?.prompt==='string'?input.prompt:'';
  const duration=Number(input?.duration)||0;
  const assets=Array.isArray(input?.assets)?input.assets:[];
  const routes=Array.isArray(control?.routes)?control.routes:Object.values(control?.routes||{});
  const targetProvider=['HappyWan-720p','seedance2.5-720p-jm'].includes(model)?'888api':'hubmodel';
  const is888=targetProvider==='888api';
  const providerReasons=status?.paidBlockReasonByProvider;
  const providerBlock=providerReasons?providerReasons[targetProvider]:status?.paidBlockReason;
  const stagingOff=Boolean(status?.stagingPaidOff||providerBlock==='STAGING_PAID_DISABLED'||(!providerReasons&&is888&&providerBlock==='HUBMODEL_WALLET_UNVERIFIED'));
  const route=routes.find(r=>r.id===targetProvider)||null;
  const openCount=typeof status?.occupied==='number'?status.occupied:(status?.jobs||[]).filter(j=>OPEN.has(j.status)).length;
  const maxOpen=Number.isInteger(status?.maxOpenJobs)&&status.maxOpenJobs>0?status.maxOpenJobs:2;
  const checks=[];
  const push=(id,state,reason,fix)=>checks.push({id,state,reason:reason||'',fix:fix||null});
  const fixView=(view)=>({view,label:txt('Perbaiki','Fix')});
  // 1. Sesi & mode — konsol aktif + profil terverifikasi (terpisah per provider).
  if(!status)push('session','pending',txt('Memuat status video…','Loading video status…'));
  else if(is888){
   if(stagingOff)push('session','fail',txt('Pembuatan video belum tersedia. Pengaturan dan estimasi biaya tetap bisa dilihat.','Video generation isn’t available. You can still review settings and estimated costs.'),fixView('team-dashboard'));
   else if(providerBlock==='VIDEO_NO_ACTIVE_KEY')push('session','fail',txt('Belum ada kunci Video 888API yang aktif.','No active 888API Video key.'),fixView('credentials'));
   else if(providerBlock==='VIDEO_CATALOG_CHECK_REQUIRED')push('session','fail',txt('Periksa koneksi kunci Video 888API di menu Kunci API.','Check the 888API Video key connection in API Keys.'),fixView('credentials'));
   else if(providerBlock==='API888_MEDIA_HOSTS_UNCONFIGURED')push('session','fail',txt('Host unduhan hasil 888API belum dikonfigurasi di server.','888API result media hosts are not configured on the server.'),fixView('team-dashboard'));
   else if(providerBlock==='API888_BUDGET_REQUIRED'||providerBlock==='PILOT_BUDGET_REQUIRED')push('session','fail',txt('Saldo alokasi 888API belum mencukupi. Tambahkan alokasi 888API di Dashboard Admin.','888API allocation balance is insufficient. Add 888API allocation in Admin Dashboard.'),fixView('team-dashboard'));
   else if(providerBlock==='PILOT_NOT_ARMED')push('session','fail',txt('Pengiriman berbayar 888API belum diaktifkan di server.','888API paid dispatch is not enabled on the server.'),fixView('team-dashboard'));
   else if(!status.enabled)push('session','fail',txt('Generate berbayar 888API belum diaktifkan.','888API paid generation is not enabled.'),fixView('team-dashboard'));
   else if(!(status.capabilityVerified||status.credentialVerified))push('session','fail',txt('Katalog model 888API belum terkonfirmasi.','888API model catalog is not confirmed yet.'),fixView('credentials'));
   else push('session','pass','');
  }
  else if(providerBlock==='HUBMODEL_WALLET_UNVERIFIED')push('session','fail',txt('Saldo dompet dan tarif Hubmodel belum terverifikasi. Generate terkunci.','Hubmodel wallet and pricing are unverified. Generate is locked.'),fixView('team-dashboard'));
  else if(providerBlock==='PILOT_NOT_ARMED')push('session','fail',txt('Aktifkan sakelar tes 1x di Dashboard Admin.','Enable the 1x test switch in Dashboard Admin.'),fixView('team-dashboard'));
  else if(providerBlock==='PILOT_BUDGET_REQUIRED')push('session','fail',msg('PILOT_BUDGET_REQUIRED'),fixView('team-dashboard'));
  else if(providerBlock==='PILOT_PREVIOUS_RECEIPT_PENDING')push('session','fail',msg('PILOT_PREVIOUS_RECEIPT_PENDING'),fixView('team-dashboard'));
  else if(providerBlock==='HUBMODEL_CATALOG_CHECK_REQUIRED')push('session','fail',msg('HUBMODEL_CATALOG_CHECK_REQUIRED'),fixView('credentials'));
  else if(!status.enabled)push('session','fail',msg('VIDEO_VIDEO_DISABLED'),fixView('provider-credit'));
  else if(!(status.capabilityVerified||status.credentialVerified))push('session','fail',msg('VIDEO_MODEL_PROFILE_UNVERIFIED'),fixView('provider-credit'));
  else push('session','pass','');
  // 2. Kunci & katalog — key aktif provider terpilih + model ada di katalog live key itu.
  const provConfigured=status?.configuredByProvider?Boolean(status.configuredByProvider[targetProvider]):Boolean(status?.configured);
  const provModels=status?.catalogModelsByProvider?.[targetProvider]??status?.availableModelsByProvider?.[targetProvider]??null;
  const knownModels=provModels?[...provModels]:[...(status?.catalogModels||[]),...(status?.availableModels||[])];
  if(!status)push('key','pending',txt('Memuat status video…','Loading video status…'));
  else if(!provConfigured)push('key','fail',is888?txt('Belum ada kunci Video 888API yang aktif.','No active 888API Video key.'):msg('VIDEO_NO_ACTIVE_KEY'),fixView('credentials'));
  else if(!model)push('key','fail',txt('Pilih model video.','Choose a video model.'),{focus:'model',label:txt('Perbaiki','Fix')});
  else if(!knownModels.includes(model))push('key','fail',is888?txt('Model '+model+' tidak ditemukan di katalog kunci aktif 888API.','Model '+model+' was not found in the active 888API key catalog.'):msg('VIDEO_MODEL_NOT_AVAILABLE'),fixView('credentials'));
  else push('key','pass',is888?txt('Kunci 888API terhubung · model cocok di katalog','888API key connected · model matched in catalog'):'');
  // 3. Route & slot — route aktif + mode cocok + slot tersedia (< 2 job).
  if(is888&&stagingOff)push('route','pending',txt('888API belum dapat menerima permintaan video.','888API can’t accept video requests yet.'),fixView('team-dashboard'));
  else if(!is888&&providerBlock==='HUBMODEL_WALLET_UNVERIFIED')push('route','pending',txt('Hubmodel · menunggu kontrak resmi.','Hubmodel · awaiting verified contract.'),fixView('team-dashboard'));
  else if(status?.teamPaidPilot){
   if(openCount>=maxOpen&&!(is888&&status.serialVideoSubmit))push('route','fail',msg('VIDEO_ACCOUNT_FULL'),fixView('history'));
   else if(!status.enabled&&!status.autoArmed)push('route','pending',is888?txt('888API · menunggu aktivasi pengiriman berbayar di server.','888API · waiting for paid dispatch activation on server.'):txt('Menunggu sakelar tes di Dashboard Admin.','Waiting for test switch in Dashboard Admin.'),fixView('team-dashboard'));
   else push('route','pass','');
  }
  else if(!control||!status)push('route','pending',txt('Memuat route…','Loading route…'));
  else if(!route||!route.enabled)push('route','fail',msg('VIDEO_ROUTE_DISABLED'),fixView('provider-credit'));
  else if(control.mode==='manual'&&control.manual&&control.manual!==targetProvider)push('route','fail',msg('VIDEO_ROUTE_DISABLED'),fixView('provider-credit'));
  else if(openCount>=maxOpen)push('route','fail',msg('VIDEO_ACCOUNT_FULL'),fixView('history'));
  else push('route','pass','');
  // 4. Input valid — prompt sesuai batas model, mode/lampiran cocok.
  //    previewError di sini adalah kode prepare() (cek 4/5 tabel server).
  const previewCode=previewError?(previewError.code||previewError.message||''):'';
  const promptCap=promptLimit(model);
  const locale=txt('id-ID','en-US');
  const promptError=txt(
   'Prompt wajib diisi, maksimal '+promptCap.toLocaleString(locale)+' karakter.',
   'Enter a prompt of up to '+promptCap.toLocaleString(locale)+' characters.'
  );
  if(data.inputError)push('input','fail',data.inputError,{focus:'prompt',label:txt('Perbaiki','Fix')});
  else if(is888&&previewCode==='HUBMODEL_CONTRACT_UNVERIFIED'){
   if(!prompt.trim()||[...prompt].length>promptCap)push('input','fail',promptError,{focus:'prompt',label:txt('Perbaiki','Fix')});
   else push('input','pending',txt('Pembuatan video belum tersedia.','Video generation isn’t available.'),fixView('team-dashboard'));
  }
  else if(previewCode==='HUBMODEL_CONTRACT_UNVERIFIED')push('input','pending',txt('Batas model dan estimasi menunggu kontrak resmi.','Model limits and estimate await verified contract.'),fixView('team-dashboard'));
  else if(previewCode==='VIDEO_LOCAL_ASSETS_NEED_PUBLIC_REFERENCE')push('input','pass','');
  else if(previewCode)push('input','fail',msg(previewCode),
    ['VIDEO_MODEL_NOT_AVAILABLE','VIDEO_MODEL_NOT_DOCUMENTED','VIDEO_NO_ROUTE'].includes(previewCode)?fixView('credentials'):{focus:'prompt',label:txt('Perbaiki','Fix')});
  else if(!prompt.trim())push('input','fail',promptError,{focus:'prompt',label:txt('Perbaiki','Fix')});
  else if([...prompt].length>promptCap)push('input','fail',promptError,{focus:'prompt',label:txt('Perbaiki','Fix')});
  else if(!preview)push('input','pending',txt('Memeriksa pengaturan…','Checking settings…'));
  else push('input','pass','');
  // 5. Referensi lengkap — missingReferences kosong (staging otomatis).
  if(previewCode==='VIDEO_LOCAL_ASSETS_NEED_PUBLIC_REFERENCE')push('references','fail',msg('VIDEO_LOCAL_ASSETS_NEED_PUBLIC_REFERENCE'),fixView('assets'));
  else if(!preview)push('references','pending',txt('Memeriksa lampiran…','Checking attachments…'));
  else if((preview.missingReferences||[]).length)push('references','fail',msg('VIDEO_LOCAL_ASSETS_NEED_PUBLIC_REFERENCE'),fixView('assets'));
  else push('references','pass','');
  // 6. Harga & saldo — terpisah penuh antara 888API dan Hubmodel.
  const b888=data.teamBudget?.providers?.['888api']||status?.budgetByProvider?.['888api']||null;
  if(is888&&stagingOff){
   if(!b888?.configured)push('price','fail',txt('Saldo alokasi 888API belum diatur Admin (terpisah dari Hubmodel).','888API allocation balance is not set by Admin (separate from Hubmodel).'),fixView('team-dashboard'));
   else push('price','pending',txt('Saldo alokasi 888API tersedia '+rp(b888.remainingIdr)+' (≈ ¥'+String(b888.remainingCny||'0.00').replace('.',',')+')','888API allocation balance available '+rp(b888.remainingIdr)+' (≈ ¥'+String(b888.remainingCny||'0.00')+')'),fixView('team-dashboard'));
  }
  else if(is888&&(providerBlock==='API888_BUDGET_REQUIRED'||providerBlock==='PILOT_BUDGET_REQUIRED'))push('price','fail',txt('Saldo alokasi 888API belum mencukupi. Tambahkan alokasi 888API di Dashboard Admin.','888API allocation balance is insufficient. Add 888API allocation in Admin Dashboard.'),fixView('team-dashboard'));
  else if(!is888&&providerBlock==='HUBMODEL_WALLET_UNVERIFIED')push('price','fail',txt('Saldo dan tarif CNY Hubmodel belum terverifikasi.','Hubmodel CNY wallet and pricing are unverified.'),fixView('team-dashboard'));
  else if(!is888&&providerBlock==='PILOT_BUDGET_REQUIRED')push('price','fail',msg('PILOT_BUDGET_REQUIRED'),fixView('team-dashboard'));
  else if(!is888&&providerBlock==='PILOT_PREVIOUS_RECEIPT_PENDING')push('price','fail',msg('PILOT_PREVIOUS_RECEIPT_PENDING'),fixView('team-dashboard'));
  else if(status?.teamPaidPilot&&!status.enabled&&!status.autoArmed)push('price','pending',is888?txt('888API · menunggu aktivasi pengiriman berbayar di server.','888API · waiting for paid dispatch activation on server.'):txt('Aktifkan sakelar tes di Dashboard Admin.','Enable test switch in Dashboard Admin.'),fixView('team-dashboard'));
  else if(!preview)push('price','pending',txt('Menunggu estimasi…','Waiting for estimate…'));
  else{
   const quote=preview.estimate??preview.quote;
   if(quote==null)push('price','fail',msg('VIDEO_BUDGET_REQUIRED'),fixView('provider-credit'));
   else if(quote>50000&&!preview.reserveCny)push('price','fail',msg('VIDEO_CLIP_BUDGET'),{focus:'duration',label:txt('Perbaiki','Fix')});
   else if(preview.reserveCny&&preview.budgetSufficient===false)push('price','fail',txt('Saldo tidak cukup untuk cadangan sementara ¥'+preview.reserveCny+' (estimasi akhir '+rp(quote)+').','Balance cannot cover the temporary ¥'+preview.reserveCny+' reserve (final estimate '+rp(quote)+').'),fixView('team-dashboard'));
   else if(preview.budgetSufficient===false)push('price','fail',txt('Saldo alokasi '+(is888?'888API':'Hubmodel')+' tidak cukup (estimasi '+rp(quote)+', tersedia ≈ ¥'+String(preview.availableCny||'0.00').replace('.',',')+').',(is888?'888API':'Hubmodel')+' allocation balance is insufficient (estimate '+rp(quote)+', available ≈ ¥'+String(preview.availableCny||'0.00')+').'),fixView('team-dashboard'));
   else if(preview.reserveCny)push('price','pass',txt('Estimasi '+rp(quote)+' · cadangan sementara ¥'+preview.reserveCny,'Estimate '+rp(quote)+' · temporary reserve ¥'+preview.reserveCny));
   else if(status?.teamPaidPilot)push('price','pass',txt('Estimasi '+rp(quote)+' · saldo '+(is888?'888API':'Hubmodel')+' mencukupi','Estimate '+rp(quote)+' · '+(is888?'888API':'Hubmodel')+' balance sufficient'));
   else if(!route)push('price','pending',txt('Memuat route…','Loading route…'));
   else if(route.credit<quote)push('price','fail',
     txt('Kredit route kurang '+rp(quote-route.credit)+' — isi lot lewat Provider & Kredit → Sync Deposit.',
         'Route credit short '+rp(quote-route.credit)+' — add a lot via Provider & Credit → Sync Deposit.'),
     fixView('provider-credit'));
   else if(!balance)push('price','pending',txt('Memuat saldo…','Loading balance…'));
   else if(balance.available<quote)push('price','fail',
     txt('Saldo operator kurang '+rp(quote-balance.available)+' — isi lewat Pengelolaan Kredit → Alokasi tim.',
         'Operator balance short '+rp(quote-balance.available)+' — add via Credit Management → Team allocation.'),
     fixView('credit-admin'));
   else push('price','pass',txt('Estimasi '+rp(quote),'Estimate '+rp(quote)));
  }
  // 7. Duplikat — request yang sama belum berjalan.
  if(is888&&stagingOff)push('duplicate','info',txt('Belum ada permintaan berbayar yang dikirim dari pratinjau ini.','This preview does not submit a paid request.'));
  else if(!preview)push('duplicate','pending',txt('Menunggu estimasi…','Waiting for estimate…'));
  else{
   const dup=(status?.jobs||[]).find(j=>j.requestHash===preview.requestHash&&OPEN.has(j.status));
   if(dup)push('duplicate','fail',msg('VIDEO_DUPLICATE_JOB'),fixView('history'));
   else push('duplicate','pass','');
  }
  // 8. Konfirmasi manusia — TIDAK PERNAH memblokir tombol (konfirmasi
  //    diberikan dengan mengklik tombol itu sendiri).
  push('consent','info',txt('Konfirmasi biaya akan diminta saat klik Hasilkan.','Cost confirmation will be asked when you click Generate.'));
  // Gate 1 — Prompt (checklist aragi_prompt_formula; TAMPILAN saja,
  // bukan blokir baru).
  const maxDialog=duration<=15?6:8;
  const dialogLines=countDialogLines(prompt);
  const quote1=preview?.estimate??preview?.quote;
  const gate1=[
   {id:'brief',state:(prompt.trim()&&model&&duration>0&&input?.ratio&&input?.resolution)?'pass':'fail',
    detail:(prompt.trim()&&model&&duration>0&&input?.ratio&&input?.resolution)?'':txt('Isi prompt dan pilih model/durasi/rasio/resolusi.','Fill the prompt and choose model/duration/ratio/resolution.')},
   {id:'order',state:manual.orderChecked?'pass':'manual',
    detail:txt('Periksa urutan: identitas → lokasi → karakter → cerita → dialog → audio.','Check the order: identity → location → characters → story → dialogue → audio.')},
   {id:'length',state:[...prompt].length<=promptCap?'pass':'fail',
    detail:[...prompt].length.toLocaleString(locale)+' / '+promptCap.toLocaleString(locale)},
   {id:'dialog',state:dialogLines<=maxDialog?'pass':'fail',
    detail:dialogLines===0?txt('tanpa dialog','no dialogue'):dialogLines+' baris · maks '+maxDialog},
   {id:'cost',state:quote1==null?'pending':(quote1<=50000?'pass':'fail'),
    detail:quote1==null?txt('Menunggu estimasi…','Waiting for estimate…'):rp(quote1)+' / Rp50.000'},
  ];
  const failed=checks.filter(c=>c.id!=='consent'&&(c.state==='fail'||c.state==='pending'));
  return {checks,gate1,failed:failed.map(c=>c.id),blocked:failed.length>0,
   estimate:preview?.estimate??null,quote:preview?.estimate??preview?.quote??null,
   requestHash:preview?.requestHash??null,missingReferences:preview?.missingReferences||[]};
 }

 function create(options){
  options=options||{};
  const prefix=options.idPrefix||'video';
  const CACHE_MS=30000,DEBOUNCE_MS=600;
  const state={input:null,inputError:null,hash:'',status:null,control:null,balance:null,
   statusAt:0,controlAt:0,balanceAt:0,preview:null,previewError:null,previewHash:'',
   previewTimer:null,previewBusy:false,orderChecked:false,orderPrompt:'',
   evaluation:null,blocked:true,builtFor:null,refs:null};
  const callApi=async(path,opts)=>{
   if(typeof window!=='undefined'&&typeof window.api==='function')return window.api(path,opts);
   if(typeof api==='function')return api(path,opts);
   throw Error('API_UNAVAILABLE');
  };
  const getStatus=async()=>{
   if(typeof options.getStatus==='function'){
    const v=await options.getStatus();if(v){state.status=v;return v;}
   }
   if(Date.now()-state.statusAt<CACHE_MS&&state.status)return state.status;
   try{state.status=await callApi('/api/video/status');state.statusAt=Date.now();}catch{/* tetap pending */}
   return state.status;
  };
  const getControl=async()=>{
   if(document.body?.dataset?.teamDashboard==='true')return null;
   if(typeof options.getControl==='function'){
    const v=await options.getControl();if(v){state.control=v;return v;}
   }
   if(Date.now()-state.controlAt<CACHE_MS&&state.control)return state.control;
   try{state.control=await callApi('/api/video-control');state.controlAt=Date.now();}catch{}
   return state.control;
  };
  const getBalance=async()=>{
   if(document.body?.dataset?.teamDashboard==='true')return null;
   if(typeof options.getBalance==='function'){
    const v=await options.getBalance();if(v){state.balance=v;return v;}
   }
   if(Date.now()-state.balanceAt<CACHE_MS&&state.balance)return state.balance;
   try{state.balance=await callApi('/api/credits/me');state.balanceAt=Date.now();}catch{}
   return state.balance;
  };
  function build(container){
   if(!container)return;
   container.replaceChildren();
   const root=document.createElement('div');root.className='video-gate';
   const head=document.createElement('div');head.className='video-gate-head';
   const title=document.createElement('h3');title.textContent=txt('Gerbang Generate','Generation Gate');
   const retry=document.createElement('button');retry.type='button';retry.className='ghost';
   retry.textContent=txt('Periksa ulang','Re-check');
   retry.onclick=()=>{refreshData();refresh(true);};
   head.append(title,retry);
   const list=document.createElement('ul');list.className='video-gate-list';list.id=prefix+'-gate-list';
   const rows={};
   for(const c of CHECKS){
    const li=document.createElement('li');li.dataset.check=c.id;
    const dot=document.createElement('span');dot.className='dot warn';
    const body=document.createElement('div');
    const label=document.createElement('strong');label.textContent=txt(c.idLabel,c.enLabel);
    const detail=document.createElement('small');detail.textContent='';
    body.append(label,detail);
    const fix=document.createElement('button');fix.type='button';fix.className='ghost';fix.hidden=true;
    fix.textContent=txt('Perbaiki','Fix');
    fix.onclick=()=>doFix(checks.find(x=>x.id===c.id));
    li.append(dot,body,fix);
    list.append(li);
    rows[c.id]={li,dot,detail,fix};
   }
   const human=document.createElement('details');human.className='video-gate-human';
   const summary=document.createElement('summary');
   summary.textContent=txt('Gate 1 — Prompt (checklist)','Gate 1 — Prompt (checklist)');
   const g1list=document.createElement('ul');g1list.className='video-gate-checklist';
   const g1rows={};
   for(const g of GATE1){
    const li=document.createElement('li');li.dataset.gate1=g.id;
    const label=document.createElement('strong');label.textContent=txt(g.idLabel,g.enLabel);
    const detail=document.createElement('small');detail.textContent='';
    if(g.id==='order'){
     // Satu-satunya butir manual: urutan prompt dinilai manusia.
     const box=document.createElement('input');box.type='checkbox';box.setAttribute('aria-label',txt(g.idLabel,g.enLabel));
     box.onchange=()=>{state.orderChecked=box.checked;update();};
     li.append(box,label,detail);
     g1rows[g.id]={li,mark:null,detail,box};
    }else{
     const mark=document.createElement('span');mark.className='video-gate-mark';mark.textContent='○';
     li.append(mark,label,detail);
     g1rows[g.id]={li,mark,detail,box:null};
    }
    g1list.append(li);
   }
   human.append(summary,g1list);
   const reason=document.createElement('p');reason.className='video-gate-reason';reason.id=prefix+'-gate-reason';reason.setAttribute('role','status');
   root.append(head,list,human,reason);
   container.append(root);
   state.builtFor=container;
   state.refs={rows,g1rows,reason};
  }
  function update(){
   const container=typeof options.getContainer==='function'?options.getContainer():null;
   if(!container)return;
   if(state.builtFor!==container)build(container);
   const refs=state.refs;if(!refs)return;
   const teamBudget=typeof options.getTeamBudget==='function'?options.getTeamBudget():null;
   const ev=state.evaluation||evaluate(state.input,{status:state.status,control:state.control,balance:state.balance,teamBudget,preview:state.preview,previewError:state.previewError,inputError:state.inputError},{orderChecked:state.orderChecked});
   state.evaluation=ev;
   for(const c of ev.checks){
    const row=refs.rows[c.id];if(!row)continue;
    row.dot.className='dot '+(c.state==='pass'?'ok':c.state==='fail'?'bad':c.state==='info'?'info':'warn');
    row.detail.textContent=c.reason||(c.state==='pass'?txt('Lolos','Passed'):'');
    row.fix.hidden=!(c.state==='fail'&&c.fix);
    row.li.classList.toggle('is-fail',c.state==='fail');
   }
   for(const g of ev.gate1){
    const row=refs.g1rows[g.id];if(!row)continue;
    if(row.box){row.box.checked=g.state==='pass';row.detail.textContent=g.detail;}
    else{
     row.mark.textContent=g.state==='pass'?'✓':g.state==='fail'?'✗':'○';
     row.mark.className='video-gate-mark '+(g.state==='pass'?'ok':g.state==='fail'?'bad':'');
     row.detail.textContent=g.detail;
    }
    row.li.classList.toggle('is-fail',g.state==='fail');
   }
   const firstFail=ev.checks.find(c=>c.id!=='consent'&&c.state==='fail');
   const pending=ev.checks.find(c=>c.id!=='consent'&&c.state==='pending');
   if(firstFail)refs.reason.textContent=firstFail.reason;
   else if(pending)refs.reason.textContent=txt('Memeriksa gerbang…','Checking the gate…');
   else refs.reason.textContent=txt('Semua cek lolos — klik Hasilkan untuk konfirmasi biaya.','All checks passed — click Generate for cost confirmation.');
   refs.reason.classList.toggle('ok',!firstFail&&!pending);
   // Satu peringatan krusial di studio (redesain sidebar, Tugas 4): hanya
   // saat ada cek GAGAL (bukan saat masih memeriksa) — alasan gagal pertama
   // + tautan ke Kesiapan Engine. Saat lolos/sedang memeriksa, sembunyi.
   const warning=typeof options.getWarningEl==='function'?options.getWarningEl():null;
   if(warning){
    if(firstFail){
     const a=document.createElement('a');
     a.href='#engine-readiness';
     a.textContent=txt('Lihat di Kesiapan Produksi','See production readiness');
     const member=document.body?.dataset.role==='member';
     const reason=member&&['session','key','route'].includes(firstFail.id)
      ?txt('Model ini belum bisa digunakan. Estimasi biaya tetap bisa dilihat.','This model is currently unavailable. Estimated prices are still visible.')
      :firstFail.reason;
     if(member&&reason!==firstFail.reason)warning.replaceChildren(reason);
     else warning.replaceChildren(reason+' ',a);
     warning.hidden=false;
    }else{
     warning.replaceChildren();
     warning.hidden=true;
    }
   }
   state.blocked=ev.blocked;
   if(typeof options.onBlockedChange==='function')options.onBlockedChange(ev.blocked,ev);
  }
  function doFix(check){
   if(!check||!check.fix)return;
   if(typeof options.onFix==='function'){options.onFix(check);return;}
   const fix=check.fix;
   if(fix.view){
    if(typeof openView==='function')openView(fix.view);
    else location.hash='#'+fix.view;
    return;
   }
   if(fix.focus){
    const els=options.focusEls||{};
    const target=typeof els[fix.focus]==='function'?els[fix.focus]():els[fix.focus];
    if(target&&typeof target.focus==='function'){target.focus();if(typeof target.scrollIntoView==='function')target.scrollIntoView({block:'center'});}
   }
  }
  function recompute(){
   const teamBudget=typeof options.getTeamBudget==='function'?options.getTeamBudget():null;
   state.evaluation=evaluate(state.input,
    {status:state.status,control:state.control,balance:state.balance,teamBudget,
     preview:state.preview,previewError:state.previewError,inputError:state.inputError},
    {orderChecked:state.orderChecked});
   update();
  }
  let dataPending=null;
  function loadData(){
   if(dataPending)return dataPending;
   dataPending=Promise.all([getStatus(),getControl(),getBalance()]).then(recompute).finally(()=>{dataPending=null;});
   return dataPending;
  }
  function schedulePreview(immediate){
   if(state.previewTimer){clearTimeout(state.previewTimer);state.previewTimer=null;}
   const run=async()=>{
    state.previewTimer=null;
    if(state.inputError||!state.input){recompute();return;}
    if(state.previewHash===state.hash&&state.preview!==null)return;
    if(state.previewBusy)return;
    // Input belum valid secara lokal (prompt kosong / > 20.000 / model
    // kosong) — jangan panggil preview; cek 4 sudah merah dari
    // pemeriksaan lokal, dan cek 5/6/7 menunggu input valid.
    const p=typeof state.input.prompt==='string'?state.input.prompt:'';
    if(!p.trim()||[...p].length>promptLimit(state.input.model)||!state.input.model){recompute();return;}
    state.previewBusy=true;
    const requestedHash=state.hash,requestedInput=state.input;
    try{
     const result=await options.preview(requestedInput);
     if(requestedHash===state.hash){state.preview=result;state.previewError=null;state.previewHash=requestedHash;}
    }catch(e){if(requestedHash===state.hash){state.preview=null;state.previewError=e;state.previewHash='';}}
    finally{state.previewBusy=false;}
    recompute();
    if(requestedHash!==state.hash)schedulePreview(true);
   };
   if(immediate)run();
   else state.previewTimer=setTimeout(run,DEBOUNCE_MS);
  }
  function refresh(immediate){
   let input=null,inputError=null;
   try{input=typeof options.getInput==='function'?options.getInput():null;}
   catch(e){inputError=e&&e.message?e.message:String(e);}
   // Gerak mengembalikan input fallback berisi `error` (pesan kompilasi
   // Indonesia) agar model tetap dikenal cek 2 dan cek 4 menampilkan
   // pesan kompilasinya; throw di atas untuk jalur yang tidak punya input.
   if(!inputError&&input&&typeof input.error==='string')inputError=input.error;
   const promptText=input?.prompt??'';
   if(promptText!==state.orderPrompt){state.orderChecked=false;state.orderPrompt=promptText;}
   const hash=inputHash(input);
   const changed=hash!==state.hash;
   state.input=input;state.inputError=inputError;state.hash=hash;
   if(changed){
    // Preview lama milik input lama — jangan tampilkan hasilnya untuk
    // input baru; cek 5/6/7 kembali pending sampai preview baru datang.
    state.preview=null;state.previewError=null;state.previewHash='';
   }
   if(inputError){state.preview=null;state.previewError=null;}
   loadData();
   if(changed)schedulePreview(!!immediate);
   else if(immediate||(!state.preview&&state.previewError))schedulePreview(true);
   else recompute();
  }
  function refreshData(){
   state.statusAt=0;state.controlAt=0;state.balanceAt=0;
   state.previewError=null;state.previewHash='';
   loadData();
  }
  function destroy(){
   document.removeEventListener?.('dramasaku:language',recompute);
   if(state.previewTimer){clearTimeout(state.previewTimer);state.previewTimer=null;}
  }
  document.addEventListener?.('dramasaku:language',recompute);
  build(options.getContainer());
  // Evaluasi pertama saat dipasang: panel langsung menampilkan status
  // gerbang (bukan kosong) dan lencana header terisi.
  refresh(true);
  return {refresh,refreshData,destroy,evaluate,get evaluation(){return state.evaluation;},get blocked(){return state.blocked;}};
 }
 window.dramasakuVideoGatePanel={create,evaluate,CHECKS,GATE1,countDialogLines,panels,register};
})();
