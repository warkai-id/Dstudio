let csrf=null;
const teamDashboard=()=>document.body?.dataset?.teamDashboard==='true';
const sdLiveBase=()=>'/api/video';const $=id=>document.getElementById(id);
// A 60-minute presentation window, independent of archived assets and job state.
const studioResultLifetime=60*60*1000;
const studioTimers=new Map();
function latestStudioResult(items, status=item=>item.status, now=Date.now()){
 const terminal=new Set(['ready','failed']);
 const rows=(items||[]).filter(item=>terminal.has(status(item)))
  .map(item=>({item,at:Date.parse(item.finishedAt||item.updatedAt||'')}))
  .filter(row=>Number.isFinite(row.at)).sort((a,b)=>b.at-a.at);
 const latest=rows[0];
 return latest&&['ready','failed'].includes(status(latest.item))&&latest.at<=now&&now<latest.at+studioResultLifetime?latest.item:null;
}
function studioResultTimer(key,result,refresh){
 clearTimeout(studioTimers.get(key));studioTimers.delete(key);
 if(!result)return;
 const ms=Date.parse(result.finishedAt||result.updatedAt||'')+studioResultLifetime-Date.now();
 if(ms>0)studioTimers.set(key,setTimeout(()=>{studioTimers.delete(key);refresh();},ms));
}
function studioNotice(id, message){
 const node=$(id);if(!node)return;
 node.textContent=message;
 studioResultTimer(id,{updatedAt:new Date().toISOString()},()=>{
  const current=$(id);if(current?.textContent===message)current.textContent='';
 });
}
const stages={idle:'Belum dimulai',awaiting_approval:'Menunggu persetujuan',awaiting_take_review:'Rencana disetujui',ready_to_export:'Hasil ditinjau',ready_to_render:'Siap diproses',ready_to_publish_dry_run:'Video contoh tersedia',completed_dry_run:'Simulasi selesai'};
const notify=(s)=>{$('status').textContent=s;if(!$('auth').hidden)$('auth-message').textContent=s;};
async function api(path,{method='GET',body=null,timeoutMs=10000}={}){
  const headers={};if(body!==null)headers['content-type']='application/json';if(csrf&&method!=='GET')headers['x-dramasaku-csrf']=csrf;
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
    const r=await fetch(path,{method,headers,body:body===null?null:JSON.stringify(body),credentials:'same-origin',cache:'no-store',signal:controller.signal});
    const data=await r.json();if(!r.ok)throw Error(data.error||`HTTP_${r.status}`);return data;
  }catch(error){
    if(controller.signal.aborted)throw Error('REQUEST_TIMEOUT_UNKNOWN');
    throw error;
  }finally{clearTimeout(timer);}
}
async function refresh(){const session=await api('/api/session');csrf=session.csrf;document.body.classList.toggle('signed-out',!session.authenticated);
  const isAdminSession=!session.authenticated||session.role!=='member';
  if(document.body?.dataset)document.body.dataset.role=session.role||'admin';
  document.querySelectorAll?.('.admin-only')?.forEach(el=>{el.hidden=!isAdminSession;});
  $('authbadge').textContent=session.authenticated?(session.offlineOnly?'● Studio Tim':'● Siap digunakan'):'● Belum masuk';
  $('auth').hidden=session.authenticated;document.querySelectorAll('[data-run]').forEach(b=>b.disabled=!session.authenticated);
  $('savekey').querySelector('button').disabled=!session.authenticated;
  const keyToolsReady=typeof keyPoolsLoad==='function';
  for(const id of ['pool-save','pool-policy-save','pool-check','pool-reload'])$(id).disabled=!session.authenticated||!keyToolsReady;
  // A failed or blocked operator script must not leave its native form enabled.
  if(session.authenticated&&!keyToolsReady){
    $('authbadge').textContent='● Muat ulang Studio';
    $('pool-message').textContent='Modul Kunci API belum dimuat. Muat ulang Studio sebelum menyimpan kunci.';
    return;
  }
  Promise.resolve().then(()=>window.dramasakuCredits?.session(session)).catch(()=>{});
  if(session.authenticated){
    if($('pool-message')?.textContent==='Masuk untuk menambahkan kunci.')$('pool-message').textContent='Siap mengelola kunci Hubmodel.';
    await Promise.all([refreshDemo(),refreshSlots(),refreshTeamBudget(),sdLoad(),keyPoolsLoad()]);
  }else if($('pool-message')){$('pool-message').textContent='Masuk untuk menambahkan kunci.';}
}
function formatBudgetCny(str){return '¥'+String(str).replace('.',',');}
function formatBudgetIdr(n){return 'Rp'+Math.round(Number(n)||0).toLocaleString('id-ID');}
let latestTeamBudget=null;
function activeVideoProvider(){
 const m=$('sd-model')?.value||'';
 return ['HappyWan-720p','seedance2.5-720p-jm','C3-seedance25-720-full','QD-B-Kling4.5','QK-MAGI2'].includes(m)?'888api':'hubmodel';
}
function renderTeamBudget(data){
 latestTeamBudget=data||null;
 const val=$('team-budget-value'),det=$('team-budget-detail'),form=$('team-budget-form');
 const pill=$('sd-budget-pill'),pop=$('sd-budget-popover');
 const prov=activeVideoProvider();
 const provLabel=prov==='888api'?'888API':'Hubmodel';
 const ps=data?.providers?.[prov]||null;
 const hasProv=Boolean(ps?.configured);
 if(!data||(!data.configured&&!hasProv)){
  if(val)val.textContent='Anggaran tim belum diatur';
  if(det)det.textContent='Anggaran bersama tim';
  if(pill){pill.textContent='Sisa anggaran tim: Belum diatur';pill.title='Anggaran tim belum diatur';}
  if(pop)pop.textContent='Anggaran tim belum diatur oleh Admin.';
 }else if(ps){
  const remRp=formatBudgetIdr(ps.remainingIdr??0);
  const remCny=formatBudgetCny(ps.remainingCny??'0.00');
  const allocRp=formatBudgetIdr(ps.allocatedIdr??0);
  const spentPart=ps.spentIdr>0?` · Terpakai ${formatBudgetIdr(ps.spentIdr)}`:'';
  const summary=hasProv?`≈ ${remCny} · Alokasi ${allocRp}${spentPart}`:'Belum diatur oleh Admin';
  if(val)val.textContent=formatBudgetIdr(data.remainingIdr??data.remainingIdrEstimate??0);
  if(det)det.textContent=`Hubmodel: ${data.providers?.hubmodel?.configured?formatBudgetIdr(data.providers.hubmodel.remainingIdr):'Belum diatur'} · 888API: ${data.providers?.['888api']?.configured?formatBudgetIdr(data.providers['888api'].remainingIdr):'Belum diatur'}`;
  if(pill){pill.textContent=hasProv?`Sisa anggaran ${provLabel}: ${remRp} (≈ ${remCny})`:`Sisa anggaran ${provLabel}: Belum diatur`;pill.title=hasProv?`Sisa ${provLabel} ${remRp} (${summary})`:`Anggaran ${provLabel} belum diatur`;}
  if(pop){
   const hubLine=data.providers?.hubmodel?.configured?`Hubmodel: ${formatBudgetIdr(data.providers.hubmodel.remainingIdr)} (≈ ${formatBudgetCny(data.providers.hubmodel.remainingCny)})`:'Hubmodel: Belum diatur';
   const a888Line=data.providers?.['888api']?.configured?`888API: ${formatBudgetIdr(data.providers['888api'].remainingIdr)} (≈ ${formatBudgetCny(data.providers['888api'].remainingCny)})`:'888API: Belum diatur';
   pop.textContent=`${hubLine} · ${a888Line}. Anggaran internal terpisah per provider.`;
  }
 }else{
  const remRp=formatBudgetIdr(data.remainingIdr??data.remainingIdrEstimate??0);
  const remCny=formatBudgetCny(data.remainingCny);
  const allocRp=formatBudgetIdr(data.allocatedIdr??0);
  const spentPart=data.spentIdr>0?` · Terpakai ${formatBudgetIdr(data.spentIdr)}`:'';
  const summary=`≈ ${remCny} · Alokasi ${allocRp}${spentPart}`;
  if(val)val.textContent=remRp;
  if(det)det.textContent=summary;
  if(pill){pill.textContent=`Sisa anggaran tim: ${remRp} (≈ ${remCny})`;pill.title=`Sisa ${remRp} (${summary})`;}
  if(pop)pop.textContent=`Sisa anggaran tim: ${remRp} (${summary}). Anggaran bersama tim, bukan saldo penyedia.`;
 }
 if(form)form.hidden=!data?.canEdit;
}
$('team-budget-input')?.addEventListener?.('input',()=>{
 const raw=($('team-budget-input')?.value||'').replace(/[Rp\s.,]/gi,'');
 const prev=$('team-budget-preview');
 if(!prev)return;
 const idr=Number(raw);
 if(!raw||!Number.isFinite(idr)||idr<=0){prev.textContent='';return;}
 const cny=(idr/2742).toFixed(2).replace('.',',');
 prev.textContent=`Otomatis: ≈ ¥${cny}`;
});
$('sd-budget-pill')?.addEventListener?.('click',()=>{
 const pop=$('sd-budget-popover'),pill=$('sd-budget-pill');
 if(!pop||!pill)return;
 const open=pop.hidden;pop.hidden=!open;pill.setAttribute?.('aria-expanded',String(open));
});
async function refreshTeamBudget(){
 try{renderTeamBudget(await api('/api/team-budget'));}
 catch{/* non-blocking info card */}
}
$('team-budget-form')?.addEventListener?.('submit',async(e)=>{
 e.preventDefault();
 const input=$('team-budget-input'),btn=$('team-budget-submit'),msg=$('team-budget-message'),prev=$('team-budget-preview');
 const amountIdr=(input?.value||'').trim();
 if(!amountIdr)return;
 if(btn)btn.disabled=true;
 if(msg)msg.textContent='Menyimpan alokasi…';
 try{
  const updated=await api('/api/team-budget/allocate',{method:'POST',body:{amountIdr}});
  renderTeamBudget(updated);
  if(input)input.value='';
  if(prev)prev.textContent='';
  if(msg)msg.textContent=`Alokasi ditambahkan (≈ ${formatBudgetCny(updated.allocatedCny)}).`;
 }catch(err){
  if(msg)msg.textContent=err.message==='ADMIN_REQUIRED'?'Hanya Admin yang dapat menambah alokasi.':'Masukkan nominal rupiah bulat (contoh: 10000).';
 }finally{if(btn)btn.disabled=false;}
});
async function refreshDemo(){const d=await api('/api/demo/state');$('stage').textContent=stages[d.step]||d.step;$('shots').textContent=String(d.plan?.shots?.length??'—');
  $('stagedetail').textContent=d.events?.length?'Proses terbaru berhasil disimpan.':'Belum ada proses';$('manifest').textContent=JSON.stringify({planHash:d.plan?.planHash,scenes:d.plan?.story?.scenes,shotList:d.plan?.shots,manifest:d.manifest,publish:d.publishing},null,2);
  $('videolink').hidden=!d.render;$('player').hidden=!d.render;if(d.render&&!$('player').getAttribute('src')){$('player').src='/api/demo/final.mp4';}
  if(!d.render){$('player').pause();$('player').removeAttribute('src');$('player').load();}
}
async function refreshSlots(){const d=await api('/api/keys');const target=$('slotlist');target.textContent='';
  for(const [k,v] of Object.entries(d.slots)){const row=document.createElement('div');row.className='slot';const title=document.createElement('strong');title.textContent=k.replace(/_/g,' ').toUpperCase();const status=document.createElement('span');status.textContent=v.configured?'● Configured · encrypted':'○ Not configured';row.append(title,status);target.append(row);}
}
$('login').addEventListener('submit',async(e)=>{e.preventDefault();const secret=$('adminpass').value;try{const d=await api('/api/login',{method:'POST',body:{token:secret}});csrf=d.csrf;$('adminpass').value='';window.location.reload();}catch(err){$('adminpass').value='';notify(`Login failed: ${err.message}`);}});
$('savekey').addEventListener('submit',async(e)=>{e.preventDefault();const secret=$('apikey').value;$('apikey').value='';try{const slot=$('slot').value;await api('/api/keys',{method:'POST',body:{slot,secret}});$('keystatus').textContent=`${slot} saved encrypted; API is NOT tested or activated.`;await refreshSlots();}catch(err){$('keystatus').textContent=`Save failed: ${err.message}`;}});
document.querySelectorAll('[data-run]').forEach(b=>b.addEventListener('click',async()=>{const step=b.dataset.run;try{b.disabled=true;await api(`/api/demo/${step}`,{method:'POST',body:{}});await refreshDemo();notify('Langkah selesai. Lanjutkan ke tahap berikutnya.');}catch(err){notify(`Step ${step}: ${err.message}`);}finally{b.disabled=false;}}));
window.addEventListener('DOMContentLoaded',()=>refresh().catch(e=>notify(`Studio belum dimuat: ${e.message}`)));

// Seedance generation composer. Browser never sees API secrets; all validation is server-side.
let sdCatalog=null,sdAssets=[],sdChosen=[],sdLiveConfiguration=null;
function sdText(id,text){$(id).textContent=text;}
// One Gate panel (redesain sidebar): satu komponen Gerbang Generate yang
// dirender di sidebar "Kesiapan Engine" (bukan lagi di atas tombol
// Hasilkan). videoGateBlocked = hasil terakhir panel (true = ada cek merah /
// masih diperiksa); tombol akhir = !sdCanGenerate() ATAU panel memblokir.
// Panel dipasang malas (lazy) dari sdRevise()/sdRenderLiveJobs() karena
// video-gate-panel.js dimuat SETELAH app.js di ui.html. Blok ini sengaja
// di sini (setelah sdText) agar ikut dalam slice app.js yang dipakai tes
// seedance-controls / video-mentions; tanpa skrip panel (tes vm) mount
// berhenti di guard window dan tombol mengikuti sdCanGenerate saja.
let videoGatePanel=null,videoGateBlocked=false;
function sdApplyLiveButton(){const b=$('sd-live');if(b)b.disabled=!sdCanGenerate(sdLiveConfiguration)||videoGateBlocked;}
function mountVideoGatePanel(){
 if(videoGatePanel||typeof window==='undefined'||!window.dramasakuVideoGatePanel||!$('engine-gate-video'))return;
 videoGatePanel=window.dramasakuVideoGatePanel.create({
  idPrefix:'video',source:'video',
  getContainer:()=>$('engine-gate-video'),
  getWarningEl:()=>$('sd-gate-warning'),
  getInput:()=>sdInput(),
  preview:async(input)=>{
   if(sdLiveConfiguration?.stagingPaidOff&&['HappyWan-720p','seedance2.5-720p-jm','C3-seedance25-720-full','QD-B-Kling4.5','QK-MAGI2'].includes(input?.model)){
    const result=await api('/api/video/test',{method:'POST',body:input});
    return {...result.plan,estimate:result.estimate,estimateCny:result.estimateCny};
   }
   return api('/api/video/preview',{method:'POST',body:input});
  },
  getStatus:()=>sdLiveConfiguration,
  getTeamBudget:()=>latestTeamBudget,
  focusEls:{prompt:()=>$('sd-prompt'),model:()=>$('sd-model'),duration:()=>$('sd-duration')},
  onBlockedChange:(blocked)=>{videoGateBlocked=blocked;sdApplyLiveButton();updateEngineReadinessStatus();},
 });
 window.dramasakuVideoGatePanel.register('video',videoGatePanel);
 videoGatePanel.refresh(true);
}
// Agregator status Kesiapan Engine (redesain sidebar, Tugas 3): membaca
// registry instance panel (window.dramasakuVideoGatePanel.panels), menjumlah
// cek gagal (state fail/pending, tanpa consent) dari tiap instance yang punya
// .evaluation, lalu memperbarui span status di entri sidebar + ringkasan di
// section. Toleran: instance yang belum ada/belum berevaluasi diabaikan.
// Dipanggil dari onBlockedChange tiap jalur + navigate() saat view
// engine-readiness. videoText: teks dinamis (jumlah cek) mengikuti pola
// stempel jam — tidak ada pasangan i18n, terjemahan dipilih saat render.
function updateEngineReadinessStatus(){
 const statusEl=$('engine-readiness-status'),summaryEl=$('engine-readiness-summary');
 if(!statusEl&&!summaryEl)return;
 const panels=typeof window!=='undefined'&&window.dramasakuVideoGatePanel?window.dramasakuVideoGatePanel.panels:null;
 let evaluated=0,failed=0,failedPaths=0;
 if(panels)for(const key of ['video']){
  const p=panels[key];
  if(!p||!p.evaluation||!Array.isArray(p.evaluation.checks))continue;
  evaluated++;
  const n=p.evaluation.checks.filter(c=>c.id!=='consent'&&(c.state==='fail'||c.state==='pending')).length;
  if(n>0){failed+=n;failedPaths++;}
 }
 if(statusEl){
  statusEl.hidden=false;
  statusEl.textContent=evaluated===0?videoText('Belum diperiksa','Not checked yet')
   :failed===0?videoText('Gerbang: siap','Gate: ready')
   :videoText('Gerbang: '+failed+' cek belum lolos','Gate: '+failed+' checks not passed');
 }
 if(summaryEl){
  const pilotActive=Boolean(sdLiveConfiguration?.enabled&&sdLiveConfiguration?.teamPaidPilot);
  const autoArmed=Boolean(sdLiveConfiguration?.autoArmed);
  const firstFailReason=panels?.video?.evaluation?.checks?.find(c=>c.id!=='consent'&&c.state==='fail')?.reason||panels?.video?.evaluation?.checks?.find(c=>c.id!=='consent'&&c.state==='pending')?.reason||'';
  const fallbackReason=sdIs888Api()
   ?videoText('Pembuatan video belum tersedia.','Video generation isn’t available.')
   :videoText('kontrak saldo & tarif Hubmodel belum terverifikasi.','Hubmodel wallet & pricing contract unverified.');
  summaryEl.textContent=evaluated===0?videoText('Belum ada jalur yang diperiksa — buka Buat Video, Studio Gerak, atau Alur Produksi untuk memeriksa.','No path checked yet — open Generate Video, Motion Studio, or Production Flow to check.')
   :failed===0?videoText('Semua jalur siap.','All paths are ready.')
   :pilotActive?videoText((autoArmed?'Alur Buat Video siap':'Pembuatan video tersedia')+' — '+failed+' cek belum lolos di '+failedPaths+' jalur. Lengkapi prompt dan lampiran di Buat Video.',(autoArmed?'Generate Video flow ready':'Video generation available')+' — '+failed+' checks not passed in '+failedPaths+' paths. Complete prompt and attachments in Generate Video.')
   :videoText('Pembuatan video belum tersedia. '+failed+' cek belum lolos di '+failedPaths+' jalur. Alasan utama: '+(firstFailReason||fallbackReason)+' Langkah berikutnya: cek detail di bawah atau Dashboard Admin.','Video generation isn’t available. '+failed+' checks not passed in '+failedPaths+' paths. Top reason: '+(firstFailReason||fallbackReason)+' Next step: inspect checks below or Admin Dashboard.');
 }
}
if(typeof window!=='undefined')window.dramasakuEngineReadinessUpdate=updateEngineReadinessStatus;
function sdOptions(id,items,value){const el=$(id);const prev=value??el.value;el.replaceChildren();items.forEach(item=>{const o=document.createElement('option');o.value=typeof item==='string'?item:item.id;o.textContent=typeof item==='string'?item:item.label;if(typeof item==='object'){o.disabled=Boolean(item.disabled);if(item.title)o.title=item.title;}el.append(o);});const choices=[...el.options].filter(o=>!o.disabled);if(choices.some(o=>o.value===prev))el.value=prev;else if(choices.length)el.value=choices[0].value;}
function sdCurrent(){
 const model=sdCatalog?.models.find(m=>m.id===$('sd-model').value);
 if(!model?.variants)return model;
 const variant=model.variants.find(m=>m.resolutions.includes($('sd-resolution').value))||model.variants[0];
 return {...variant,id:model.id,label:model.label,resolutions:model.resolutions};
}
function sdFormatSignature(status){return JSON.stringify([status?.catalogModels,status?.availableModels,status?.automaticFormat]);}
// Kartu model premium: HANYA model yang dipilih yang tampil, satu kartu
// ringkas (judul + harga 30 dtk + dukungan), bukan daftar semua model yang
// menumpuk. shortInfo server berformat "Judul — segmen · segmen · ..." atau,
// untuk model Otomatis, "Otomatis — kalimat penjelasan." Parser ini hanya
// memecah tampilan — data harga/dukungan tetap dari server, tidak diubah.
function sdParseModelInfo(text){
 if(typeof text!=='string'||!text.includes(' — '))return null;
 const [title,...restParts]=text.split(' — ');
 const rest=restParts.join(' — ');
 const segments=rest.split(' · ').map(s=>s.trim()).filter(Boolean);
 if(!title.trim()||!segments.length)return null;
 let price=null;const support=[];let note=null;
 for(const seg of segments){
  if(/^\d+ dtk ≈ /.test(seg))price=seg;
  else if(/^(¥|flat ¥)/.test(seg))continue; // tarif/dtk sudah terwakili harga 30 dtk
  else if(/^(720p|1080p)/.test(seg)||/^\d+–\d+ detik/.test(seg)||seg==='durasi mengikuti sumber'||/^rasio /.test(seg)||/^ref /.test(seg))support.push(seg);
  else note=note?note+' · '+seg:seg;
 }
 return {title:title.trim(),price,support:support.join(' · '),note};
}
function sdRenderModelCard(model){
 const t=typeof videoText==='function'?videoText:(id)=>id;
 let infoEl=null;try{infoEl=$('sd-model-info');}catch{infoEl=null;}
 if(!infoEl)return;
 const raw=typeof model?.shortInfo==='string'?model.shortInfo.replace(/\s*·\s*Harga belum terverifikasi\.?$/,''):'';
 const parsed=raw?sdParseModelInfo(raw):null;
 if(!parsed){infoEl.replaceChildren();infoEl.hidden=true;return;}
 const head=document.createElement('div');head.className='model-card-head';
 const title=document.createElement('strong');title.className='model-card-title';title.textContent=parsed.title;head.append(title);
 if(parsed.price){const price=document.createElement('span');price.className='model-card-price';price.textContent=parsed.price;head.append(price);}
 const body=document.createElement('p');body.className='model-card-support';const localized=(value)=>t(value,value.replace(/detik|dtk/g,'s').replace(/rasio/g,'aspect ratios').replace(/gambar/g,'images').replace(/maks/g,'max').replace(/total item/g,'items total').replace(/klip min/g,'min. clip').replace(/klip/g,'clip').replace(/kategori/g,'type'));
 body.textContent=localized(parsed.support||parsed.note||'');
 const kids=[head,body];
 if(parsed.support&&parsed.note){const note=document.createElement('p');note.className='model-card-note';note.textContent=parsed.note.includes('target lokal')?t('Batas Studio: 15.000 karakter.','Studio limit: 15,000 characters.'):localized(parsed.note);kids.push(note);}
 infoEl.replaceChildren(...kids);infoEl.hidden=false;
}
function sdSyncFormats(data){
 if(!sdCatalog)return;
 const oldModel=$('sd-model').value,oldResolution=$('sd-resolution').value;
 sdCatalog.models=sdCatalog.models.filter(m=>!m.variants&&!m.candidateOnly);
 if(data.automaticFormat)sdCatalog.models.push(data.automaticFormat);
 const candidateEntries=Array.isArray(data.candidateModels)?data.candidateModels:[];
 const liveReady=new Set(data.availableModels??[]);
 for(const cand of candidateEntries){
  if(!cand?.id||sdCatalog.models.some(m=>m.id===cand.id))continue;
  const pilotReady=Boolean(data.enabled&&liveReady.has(cand.id));
  sdCatalog.models.push({
   id:cand.id,
   label:'HT 2.5 Full Reference',
   family:'external',
   provider:'hubmodel',
   candidateOnly:!pilotReady,
   dispatchAllowed:pilotReady,
   modes:['text_to_video','reference'],
   resolutions:['480p','720p'],
   ratioOptions:['9:16'],
   minDuration:4,
   maxDuration:30,
   promptMaxChars:20000,
   promptLimitVerified:false,
   maxImages:30,
   maxVideos:10,
   maxAudios:10,
   supportsAudio:false,
   supportsWatermark:false,
   referenceAudioFormats:['audio/mpeg'],
   shortInfo:pilotReady?'HT 2.5 Full Reference — 480p · 5 detik · rasio 9:16 · maks. 30 gambar, 10 video, 10 audio (MP3) · Tersedia dari kunci aktif.':'HT 2.5 Full Reference — 480p/720p · 4–30 detik · rasio 9:16 · maks. 30 gambar, 10 video, 10 audio (MP3) · Belum tersedia untuk pembuatan video.',
  });
 }
 const active=new Set([...(data.catalogModels??data.availableModels??[]),...candidateEntries.map(c=>c.id)]);
 const offered=data.catalogModels!==undefined||data.managed?sdCatalog.models.filter(m=>active.has(m.id)):sdCatalog.models;
 const choices=offered.map(m=>({...m,label:m.label+' · '+m.resolutions.map(r=>r==='provider_default'?videoText('Otomatis','Auto'):r).join(' / ')+(m.candidateOnly?' (Belum tersedia)':''),disabled:active.size>0&&!active.has(m.id)}));
 if(!choices.length)choices.push({id:'',label:videoText('Belum ada model aktif','No active model'),disabled:true});
 sdOptions('sd-model',choices,oldModel);
 // Kartu model: hanya model yang sedang dipilih yang tampil (satu kartu).
 sdRenderModelCard(sdCatalog.models.find(m=>m.id===$('sd-model').value));
 if(choices.every(m=>m.disabled)){
  for(const id of ['sd-ratio','sd-resolution','sd-mode'])$(id).replaceChildren();
  $('sd-duration').disabled=true;
  $('sd-live').disabled=true;
  sdText('sd-duration-value','—');sdText('sd-duration-hint','');
  sdText('sd-modelhint','Harga belum tersedia.');
 }else sdRevise();
 if(oldModel!==$('sd-model').value||oldResolution!==$('sd-resolution').value)sdInvalidate();
}
const SD_ESTIMATE_RATES={
 'seedance2.5-S（全参考）':{basis:'per-second',tiers:{'720p':0.35},minDuration:5,maxDuration:30},
 'Seedance2.5 · 720P（全参考）':{basis:'per-second',tiers:{'720p':0.468},minDuration:4,maxDuration:30},
 'HappyWan-720p':{basis:'per-second',tiers:{'720p':0.28},minDuration:2,maxDuration:45},
 'seedance2.5-720p-jm':{basis:'per-second',tiers:{'720p':0.33},minDuration:4,maxDuration:30},
 'C3-seedance25-720-full':{basis:'per-submit',tiers:{'720p':5.30},minDuration:5,maxDuration:30},
 'QD-B-Kling4.5':{basis:'per-second',tiers:{'480p':0.095,'1080p':0.27},minDuration:3,maxDuration:45},
 'QK-MAGI2':{basis:'per-submit',tiers:{'1080p':5.00},minDuration:4,maxDuration:30},
 'HT-2.5（满血·官链）':{basis:'per-second',tiers:{'480p':0.30,'720p':0.45,'1080p':1.20},minDuration:4,maxDuration:30,candidateOnly:true},
 'seedance-2.5-HT（满血·官链）':{basis:'per-second',tiers:{'480p':0.30,'720p':0.45,'1080p':1.20},minDuration:4,maxDuration:30,candidateOnly:true},
};
const SD_ESTIMATE_IDR_PER_CNY=2742;
function sdCatalogPriceEstimate(model,resolution,seconds){
 if(!model?.id)return 'Harga belum tersedia.';
 const entry=SD_ESTIMATE_RATES[model.id];
 if(!entry)return 'Harga belum tersedia.';
 const res=String(resolution||model.resolutions?.[0]||'').toLowerCase();
 const rate=entry.tiers[res];
 if(rate==null)return 'Harga belum tersedia.';
 const sec=Math.floor(Number(seconds));
 if(!Number.isFinite(sec)||sec<entry.minDuration||sec>entry.maxDuration)return 'Harga belum tersedia.';
 const t=typeof videoText==='function'?videoText:(id)=>id;
 if(model.id==='HappyWan-720p'&&typeof sdChosen!=='undefined'&&typeof sdAssets!=='undefined'){
  const videoRefs=sdChosen.filter(ref=>ref.role==='reference_video').map(ref=>sdAssets.find(a=>a.id===ref.assetId));
  if(videoRefs.length){
   if(videoRefs.some(a=>!Number.isFinite(a?.durationSeconds)||a.durationSeconds<=0))return t('Perkiraan biaya menunggu durasi video referensi.','Cost estimate waits for reference video durations.');
   const refSeconds=videoRefs.reduce((sum,a)=>sum+a.durationSeconds,0);
   const rp=Math.round(rate*(sec+refSeconds)*SD_ESTIMATE_IDR_PER_CNY);
   const display=(locale)=>refSeconds.toLocaleString(locale,{maximumFractionDigits:3});
   return t('Perkiraan biaya: Rp'+rp.toLocaleString('id-ID')+' untuk '+sec+' dtk output + '+display('id-ID')+' dtk video referensi.',
            'Estimated cost: Rp'+rp.toLocaleString('en-US')+' for '+sec+' s output + '+display('en-US')+' s of video references.');
  }
 }
 const cny=Number((rate*sec).toFixed(2));
 const rp=Math.round(cny*SD_ESTIMATE_IDR_PER_CNY);
 return t(`Perkiraan biaya: Rp${rp.toLocaleString('id-ID')} untuk ${sec} detik`,`Estimated cost: Rp${rp.toLocaleString('en-US')} for ${sec} seconds`);
}
function sdComparisonPrices(models,statusByModel={}){
 return models.flatMap(model=>{
  const entry=SD_ESTIMATE_RATES[model.id];
  if(!entry||entry.candidateOnly)return [];
  const rate=entry.tiers['720p'];
  if(rate==null)return [];
  const estimate=seconds=>Math.round(Number((rate*seconds).toFixed(2))*SD_ESTIMATE_IDR_PER_CNY);
  return [{label:model.label,state:statusByModel[model.id]??null,minDuration:entry.minDuration,maxDuration:entry.maxDuration,minRp:estimate(entry.minDuration),maxRp:estimate(entry.maxDuration)}];
 });
}
function sdPaintComparisonPrices(){
 const list=$('sd-price-info-list');
 if(!list)return;
 const rows=sdComparisonPrices(sdCatalog?.models??[],sdLiveConfiguration?.pricingStatusByModel);
 const en=window.DramasakuLang?.language==='en';
 const rp=n=>'Rp'+n.toLocaleString(en?'en-US':'id-ID');
 list.replaceChildren(...rows.map(row=>{
  const item=document.createElement('li');
  const state=row.state==='ready'?(en?'Ready':'Siap'):row.state==='waiting'?(en?'On · not ready':'Aktif · belum siap'):row.state==='off'?'Off':'';
  item.textContent=`${row.label} · ${row.minDuration}–${row.maxDuration} ${en?'s':'dtk'} · ${rp(row.minRp)}–${rp(row.maxRp)}${state?' · '+state:''}`;
  return item;
 }));
}
function sdUpdateEstimateDisplay(){
 const model=sdCurrent();if(!model)return;
 const slider=$('sd-duration'),sourceDuration=model.minDuration===-1;
 const estNote=typeof sdCatalogPriceEstimate==='function'?sdCatalogPriceEstimate(model,$('sd-resolution').value,slider.value):'';
 sdText('sd-duration-value',sourceDuration?'Ikuti video sumber':slider.value+(typeof videoText==='function'?videoText(' detik',' seconds'):' detik'));
 sdText('sd-duration-hint',(sourceDuration?'Durasi mengikuti sumber.':`Model ini: ${slider.min}–${slider.max} detik.`)+(estNote?' '+estNote:''));
 sdText('sd-modelhint',estNote||'Pilih format dan lampirkan referensi yang diperlukan.');
 if(typeof latestTeamBudget!=='undefined'&&latestTeamBudget&&typeof renderTeamBudget==='function')renderTeamBudget(latestTeamBudget);
}
function sdMode(){return $('sd-mode').value;}
function sdRevise(){const model=sdCurrent();if(!model)return;
 sdRenderModelCard(sdCatalog?.models.find(m=>m.id===model.id));
 const promptEl=$('sd-prompt');
 if(promptEl){
  promptEl.removeAttribute?.('maxlength');
  if(!promptEl.dataset)promptEl.dataset={};
  promptEl.dataset.promptMax=String(model.promptMaxChars??20000);
  promptEl.dataset.promptLimitVerified=model.promptLimitVerified===true?'true':'false';
  promptEl.dataset.promptModelLabel=model.label||model.id;
 }
 updatePromptCount('sd-prompt');
 sdOptions('sd-mode',sdCatalog.modes.map(m=>({...m,disabled:!model.modes.includes(m.id)})),sdMode());
 const mode=sdMode();
 // Keep all references when the operator changes models or modes.
 if(mode==='image_to_video'&&sdChosen.length===1)sdChosen[0].role='first_frame';
 else if(mode==='first_last'&&sdChosen.length<=2){
  const first=sdChosen[0]?.role==='last_frame'?'last_frame':'first_frame';
  sdChosen=sdChosen.map((ref,i)=>({...ref,role:i===0?first:first==='first_frame'?'last_frame':'first_frame'}));
 }else if(mode==='reference'||mode==='edit')sdChosen=sdChosen.map(ref=>({...ref,role:'reference_'+sdAssets.find(a=>a.id===ref.assetId)?.kind}));
 sdOptions('sd-ratio',model.ratioOptions,$('sd-ratio').value);
 sdText('sd-ratio-hint','Pilih rasio untuk klip ini.');
 const slider=$('sd-duration'),sourceDuration=model.minDuration===-1;
 slider.min=sourceDuration?-1:Math.max(1,model.minDuration);slider.max=sourceDuration?-1:Math.min(45,model.maxDuration);slider.step=model.durationStep||1;
 slider.value=sourceDuration?-1:Math.max(Number(slider.min),Math.min(Number(slider.max),Number(slider.value)||5));
 slider.disabled=slider.min===slider.max;
 sdOptions('sd-resolution',model.resolutions.map(id=>({id,label:id==='provider_default'?videoText('Otomatis','Auto'):id})),$('sd-resolution').value);
 $('sd-resolution').disabled=model.resolutions.length<2;
 const estNote=typeof sdCatalogPriceEstimate==='function'?sdCatalogPriceEstimate(model,$('sd-resolution').value,slider.value):'';
 sdText('sd-duration-value',sourceDuration?'Ikuti video sumber':slider.value+(typeof videoText==='function'?videoText(' detik',' seconds'):' detik'));
 sdText('sd-duration-hint',(sourceDuration?'Durasi mengikuti sumber.':`Model ini: ${slider.min}–${slider.max} detik.`)+(estNote?' '+estNote:''));
 $('sd-draft').disabled=true;$('sd-draft').checked=false;$('sd-seed').disabled=true;$('sd-seed').value='';
 $('sd-audio').disabled=!model.supportsAudio;if(!model.supportsAudio)$('sd-audio').checked=false;
 const audioRow=typeof document!=='undefined'?document.getElementById?.('sd-audio-row'):null;
 if(audioRow)audioRow.hidden=!model.supportsAudio;
 $('sd-watermark').disabled=!model.supportsWatermark;if(!model.supportsWatermark)$('sd-watermark').checked=false;
 const watermarkRow=typeof document!=='undefined'?document.getElementById?.('sd-watermark-row'):null;
 if(watermarkRow)watermarkRow.hidden=!model.supportsWatermark;
 sdText('sd-modelhint',estNote||'Pilih format dan lampirkan referensi yang diperlukan.');
 if(typeof latestTeamBudget!=='undefined'&&latestTeamBudget&&typeof renderTeamBudget==='function')renderTeamBudget(latestTeamBudget);
 $('sd-reference-section').hidden=mode==='text_to_video'&&!sdChosen.length;
 sdRenderAssets();mountVideoGatePanel();videoGatePanel?.refresh();sdApplyLiveButton();
}
const sdReferenceEdits=new Map(),sdReferenceWrites=new Map();
const sdRoles={image:[['first_frame','First frame'],['last_frame','Last frame'],['reference_image','Reference image']],video:[['reference_video','Reference video']],audio:[['reference_audio','Reference audio']]};
function sdTags(){const counts={image:0,audio:0,video:0};return new Map(sdChosen.map(r=>{const a=sdAssets.find(x=>x.id===r.assetId);return [r.assetId,a?'@'+a.kind+(++counts[a.kind]):''];}));}
function sdRemapPromptTags(before){
 const after=sdTags();
 const mapping=new Map([...before].map(([id,tag])=>[tag,after.get(id)||'[missing-reference:'+tag.slice(1)+']']));
 $('sd-prompt').value=$('sd-prompt').value.replace(/(?<![\w@])@(image|audio|video)[ \t]*(\d+)\b/gi,(tag,kind,n)=>{const canonical='@'+kind.toLowerCase()+Number(n);return mapping.has(canonical)?mapping.get(canonical):canonical;});
}
function sdRemoveAttachment(id){
 const before=sdTags();
 sdChosen=sdChosen.filter(ref=>ref.assetId!==id);
 sdRemapPromptTags(before);
 sdRenderAssets();sdInvalidate();
}
function sdUsesStudioVideoBudget(){return ['Seedance2.5 · 720P（全参考）','seedance2.5-S（全参考）','HT-2.5（满血·官链）','seedance-2.5-HT（满血·官链）','dramasaku-seedance-2.5'].includes(sdCurrent()?.id)||$('sd-model').value==='dramasaku-seedance-2.5';}
function sdIs888Api(model=sdCurrent()){return ['HappyWan-720p','seedance2.5-720p-jm','C3-seedance25-720-full','QD-B-Kling4.5','QK-MAGI2'].includes(model?.id);}
function sdIsHappyWan(model=sdCurrent()){return sdIs888Api(model);}
function sdVideoAudioFormats(model){
 return model?.referenceAudioFormats??(model?.family==='external'?['audio/mpeg','audio/wav']:['audio/mpeg']);
}
function sdVideoAttachmentLimit(kind,mime,model){
 const mib=1024*1024;
 if(kind==='image')return 10*mib;
 if(kind==='video')return sdUsesStudioVideoBudget()?10000000:sdIs888Api(model)||model?.family==='external'?20*mib:5*mib;
 if(!sdIs888Api(model)&&!sdUsesStudioVideoBudget()&&model?.family!=='external')return 5*mib;
 return mime==='audio/mpeg'?10*mib:sdIs888Api(model)?15000000:15*mib;
}
function sdVideoSizeLabel(bytes){
 return bytes%1048576===0?(bytes/1048576)+' MiB':(bytes/1000000)+' MB';
}
function sdPaintAttachmentRules(model,mode){
 if(!$('sd-rule-image'))return;
 const frames=['image_to_video','first_last'].includes(mode),withVideo=!frames&&model?.maxVideos>0,withAudio=!frames&&model?.maxAudios>0,api=sdIs888Api(model);
 sdText('sd-rule-image',videoText('Gambar: JPG/PNG, maks. 10 MiB per file. WebP tidak diterima di Studio Video.','Images: JPG/PNG, max 10 MiB per file. Video Studio does not accept WebP.'));
 const direct=sdUsesStudioVideoBudget(),limitSeconds=Math.min(Number($('sd-duration').value)||0,30);
 const durationVideo=api?(model.maxReferenceVideoTotalSeconds??(model.id==='HappyWan-720p'?45:30)):direct?limitSeconds:(model?.referenceSeconds??(['seedance','sora'].includes(model?.family)?15:30));
 const clip=api?videoText(' · 2–'+durationVideo+' detik per klip',' · 2–'+durationVideo+' seconds per clip'):'';
 const size=sdVideoSizeLabel(sdVideoAttachmentLimit('video','video/mp4',model));
 sdText('sd-rule-video',withVideo?videoText('Video: MP4/MOV, maks. '+size+(direct?' gabungan':' per file')+' · total durasi '+durationVideo+' detik'+clip+'.','Video: MP4/MOV, max '+size+(direct?' total':' per file')+' · '+durationVideo+' seconds total'+clip+'.'):videoText('Video referensi tidak tersedia di mode ini.','Reference video is unavailable in this mode.'));
 const labels={'audio/mpeg':'MP3','audio/wav':'WAV','audio/mp4':'M4A'};
 const options=sdVideoAudioFormats(model).filter(mime=>labels[mime]).map(mime=>labels[mime]+' '+sdVideoSizeLabel(sdVideoAttachmentLimit('audio',mime,model)));
 const durationAudio=api?(model.maxReferenceAudioTotalSeconds??(model.id==='HappyWan-720p'?45:30)):30;
 const audioSum=!api&&!direct&&model?.family!=='external';
 const totalRule=model?.maxTotalReferences??(model?.id==='seedance2.5-720p-jm'?30:null);
 if($('sd-rule-total')){$('sd-rule-total').hidden=!totalRule||frames;if(totalRule)sdText('sd-rule-total',videoText('Gabungan semua jenis: maks. '+totalRule+' lampiran.','Combined across all types: max '+totalRule+' attachments.'));}
 sdText('sd-rule-audio',withAudio?videoText('Audio: maks. '+options.join(' / ')+' per file'+(audioSum?' dan 5 MiB gabungan':'')+' · total '+durationAudio+' detik, terpisah dari video.','Audio: max '+options.join(' / ')+' per file'+(audioSum?' and 5 MiB combined':'')+' · '+durationAudio+' seconds total, separate from video.'):videoText('Audio referensi tidak tersedia di mode ini.','Reference audio is unavailable in this mode.'));
}
function sdHappyWanCheck(items){
 const model=sdCurrent();
 if(!sdIs888Api(model))return;
 const isJm=model.id==='seedance2.5-720p-jm';
 const maxImg=model.maxImages??(isJm?30:50),maxVid=model.maxVideos??10,maxAud=model.maxAudios??10;
 const maxTotalItems=model.maxTotalReferences??(isJm?30:null);
 const maxClip=model.maxReferenceClipSeconds??(isJm?30:45);
 const maxVidTot=model.maxReferenceVideoTotalSeconds??(isJm?30:45);
 const maxAudTot=model.maxReferenceAudioTotalSeconds??(isJm?30:45);
 const label=model.label||model.id;
 const images=items.filter(a=>a?.kind==='image'),videos=items.filter(a=>a?.kind==='video'),audios=items.filter(a=>a?.kind==='audio');
 if(images.length>maxImg||videos.length>maxVid||audios.length>maxAud)throw Error(`Jumlah lampiran melebihi batas ${label} (maks ${maxImg} gambar, ${maxVid} video, ${maxAud} audio).`);
 if(maxTotalItems&&items.length>maxTotalItems)throw Error(`Total lampiran ${label} maksimal ${maxTotalItems} item (gambar + video + audio).`);
 if(images.some(a=>Number.isSafeInteger(a.bytes)&&a.bytes>29_999_999))throw Error('Ukuran 1 gambar melebihi batas 29,9 MB.');
 if(videos.some(a=>!a.inspected||!Number.isFinite(a.durationSeconds)||a.durationSeconds<=0||!Number.isSafeInteger(a.bytes)||a.bytes<=0))throw Error('Metadata video belum terverifikasi. Unggah video melalui Studio.');
 if(videos.some(a=>a.bytes>200_000_000))throw Error('Ukuran 1 klip video melebihi batas 200 MB.');
 if(videos.some(a=>a.durationSeconds<2||a.durationSeconds>maxClip))throw Error(`Durasi tiap klip video ${label} harus 2–${maxClip} detik.`);
 if(videos.reduce((n,a)=>n+a.durationSeconds,0)>maxVidTot)throw Error(`Total durasi video referensi ${label} maksimal ${maxVidTot} detik.`);
 if(audios.some(a=>!Number.isFinite(a.durationSeconds)||a.durationSeconds<=0))throw Error('Durasi audio belum terbaca. Periksa FFprobe.');
 if(audios.some(a=>Number.isSafeInteger(a.bytes)&&a.bytes>15_000_000))throw Error('Ukuran 1 klip audio melebihi batas 15 MB.');
 if(audios.some(a=>a.durationSeconds<2||a.durationSeconds>maxClip))throw Error(`Durasi tiap klip audio ${label} harus 2–${maxClip} detik.`);
 if(audios.reduce((n,a)=>n+a.durationSeconds,0)>maxAudTot)throw Error(`Total durasi audio referensi ${label} maksimal ${maxAudTot} detik.`);
}
function sdStudioVideoCheck(items){
 if(!sdUsesStudioVideoBudget())return;
 const videos=items.filter(a=>a?.kind==='video'),audios=items.filter(a=>a?.kind==='audio'),limit=Math.min(Number($('sd-duration').value)||0,30);
 if(videos.some(a=>!a.inspected||!Number.isFinite(a.durationSeconds)||a.durationSeconds<=0||!Number.isSafeInteger(a.bytes)||a.bytes<=0))throw Error('Metadata video belum terverifikasi. Unggah video melalui Studio.');
 if(videos.reduce((n,a)=>n+a.bytes,0)>10000000)throw Error('Gabungan video melebihi 10 MB (10.000.000 byte). Lepas atau ganti lampiran.');
 if(videos.reduce((n,a)=>n+a.durationSeconds,0)>limit)throw Error('Total durasi video sumber melebihi durasi hasil '+limit+' detik. Ubah durasi atau lampiran; video tidak dipotong otomatis.');
 if(audios.reduce((n,a)=>n+(Number.isFinite(a.durationSeconds)?a.durationSeconds:0),0)>30)throw Error('Total durasi audio referensi melebihi 30 detik (fallback Studio, terpisah dari video). Lepas atau ganti audio; tidak dipotong otomatis.');
}
function sdAttachmentCheck(items){
 sdStudioVideoCheck(items);
 sdHappyWanCheck(items);
 const model=sdCurrent(),counts={image:0,video:0,audio:0},seconds={audio:0,video:0};
 if(sdMode()==='text_to_video'&&items.length)throw Error('Lepas lampiran atau pilih mode referensi.');
 for(const a of items){counts[a.kind]++;
  if(a.kind==='image'&&!['image/png','image/jpeg'].includes(a.mime))throw Error('VIDEO_REFERENCE_IMAGE_FORMAT');
  if(a.kind==='audio'&&!sdVideoAudioFormats(model).includes(a.mime))throw Error('VIDEO_REFERENCE_AUDIO_FORMAT');
  if(Number.isSafeInteger(a.bytes)&&a.bytes>sdVideoAttachmentLimit(a.kind,a.mime,model))throw Error(videoText('Ukuran maksimal '+sdVideoSizeLabel(sdVideoAttachmentLimit(a.kind,a.mime,model))+' per file untuk lampiran ini.','Maximum '+sdVideoSizeLabel(sdVideoAttachmentLimit(a.kind,a.mime,model))+' per file for this attachment.'));
  if(a.kind==='audio'&&model.referenceAudioFormats&&!model.referenceAudioFormats.includes(a.mime))throw Error(sdIsHappyWan(model)?'Audio referensi harus MP3, WAV, atau M4A.':'REFERENCE_AUDIO_MP3_REQUIRED');
  if(a.kind!=='image'&&model.family!=='external'&&!sdIsHappyWan(model)){
   if(!sdUsesStudioVideoBudget()&&a.bytes>5*1024*1024)throw Error('Audio/video maksimal 5 MB per file.');
   if(a.kind==='audio'&&a.mime!=='audio/mpeg')throw Error('Audio referensi harus MP3.');
   if(!a.inspected||!Number.isFinite(a.durationSeconds)||a.durationSeconds<=0)throw Error('Durasi belum terbaca. Periksa FFprobe.');
   seconds[a.kind]+=a.durationSeconds;
  }
 }
 if(counts.image>((model.family==='external'||sdIsHappyWan(model))?model.maxImages:Math.min(10,model.maxImages))||counts.video>model.maxVideos||counts.audio>model.maxAudios)throw Error('Jumlah lampiran melebihi batas model terpilih.');
 if(model.family!=='external'&&!sdIsHappyWan(model)&&!sdUsesStudioVideoBudget()&&items.filter(a=>a.kind==='audio').reduce((sum,a)=>sum+a.bytes,0)>5*1024*1024)throw Error('Total ukuran audio maksimal 5 MB.');
 if(model.family!=='external'&&!sdIsHappyWan(model)&&(seconds.audio>30.001||seconds.video>30.001))throw Error('Total audio atau video maksimal 30 detik.');
 if(!sdUsesStudioVideoBudget()&&!sdIsHappyWan(model)&&(model.referenceSeconds===15||['seedance','sora'].includes(model.family))&&seconds.video>15.01)throw Error('Profil model ini membatasi total video referensi hingga 15 detik.');
 if(sdMode()==='image_to_video'&&items.length>1)throw Error('Mode gambar awal hanya menerima satu gambar.');
 if(sdMode()==='first_last'&&items.length>2)throw Error('Mode awal/akhir hanya menerima dua gambar.');
}
function sdAcceptsAsset(asset){
 const model=sdCurrent(),mode=sdMode();
 if(!model||!asset||mode==='text_to_video')return false;
 if(asset.kind==='image'&&!['image/png','image/jpeg'].includes(asset.mime))return false;
 if(['first_last','image_to_video'].includes(mode)&&asset.kind!=='image')return false;
 const audioFormats=sdVideoAudioFormats(model);
 if(asset.kind==='audio'&&!audioFormats.includes(asset.mime))return false;
 return model[{image:'maxImages',audio:'maxAudios',video:'maxVideos'}[asset.kind]]>0;
}
function sdAttachAsset(asset){
 if(!sdAcceptsAsset(asset))throw Error('Pilih mode yang mendukung jenis media ini.');
 if(sdChosen.some(ref=>ref.assetId===asset.id))throw Error('Media sudah dilampirkan.');
 sdAttachmentCheck([...sdChosen.map(ref=>sdAssets.find(a=>a.id===ref.assetId)),asset]);
 let role='reference_'+asset.kind;
 if(sdMode()==='image_to_video')role='first_frame';
 if(sdMode()==='first_last')role=sdChosen.some(ref=>ref.role==='first_frame')?'last_frame':'first_frame';
 sdChosen.push({assetId:asset.id,role});
 sdRenderAssets();
 sdInvalidate();
}
function sdRenderLibrary(){
 const term=$('sd-library-search').value.trim().toLowerCase();
 const available=sdAssets.filter(asset=>sdAcceptsAsset(asset)&&asset.name.toLowerCase().includes(term)&&!sdChosen.some(ref=>ref.assetId===asset.id));
 const choices=available.map(asset=>({id:asset.id,label:asset.name+' · '+asset.kind}));
 if(!choices.length)choices.push({id:'',label:term?'Tidak ada media yang cocok':'Belum ada media yang dapat dipilih'});
 sdOptions('sd-library-asset',choices);
 $('sd-library-add').disabled=!available.length||sdUploading;
}
$('sd-library-search').addEventListener('input',sdRenderLibrary);
$('sd-library-add').addEventListener('click',async()=>{
 const id=$('sd-library-asset').value,asset=sdAssets.find(item=>item.id===id);
 if(!asset||sdUploading)return;
 $('sd-library-add').disabled=true;
 try{
  if(!asset.inspected)Object.assign(asset,(await api('/api/seedance/assets/'+id+'/inspect',{method:'POST',body:{}})).asset);
  if(sdAssets.some(item=>item.id===id))sdAttachAsset(asset);
 }catch(e){sdText('sd-upload-status',studioError(e));}
 finally{sdRenderLibrary();}
});
function sdRenderAssets(){
 sdRenderLibrary();
 const target=$('sd-assets'),videoTarget=$('sd-video-assets'),audioTarget=$('sd-audio-assets');target.replaceChildren();videoTarget.replaceChildren();audioTarget.replaceChildren();
 const model=sdCurrent(),mode=sdMode(),tags=sdTags(),chosen=sdChosen.map(r=>sdAssets.find(a=>a.id===r.assetId)).filter(Boolean);
 const total=kind=>chosen.filter(a=>a.kind===kind).reduce((sum,a)=>sum+(a.durationSeconds||0),0).toFixed(1);
 const count=kind=>chosen.filter(a=>a.kind===kind).length;
 // Batas mengikuti kontrak per model: family external (Hubmodel) memakai
 // maxImages penuh (30), bukan 10; sufiks "batas Dramasaku" menandai batas
 // itu berasal dari kontrak model, bukan dari UI.
 const frames=['image_to_video','first_last'].includes(mode);
 const imageMax=frames?(mode==='first_last'?2:1):(model?.family==='external'||sdUsesStudioVideoBudget()?model?.maxImages??0:Math.min(10,model?.maxImages||0));
 sdText('sd-attachment-summary',count('image')+' / '+imageMax+' '+videoText('gambar','images'));
 $('sd-audio-group').hidden=(frames||!model?.maxAudios)&&!count('audio');
 sdPaintAttachmentRules(model,mode);
 const audioFormats=sdVideoAudioFormats(model),acceptsWav=audioFormats.includes('audio/wav'),acceptsM4a=audioFormats.includes('audio/mp4');
 $('sd-audio-upload').accept=acceptsM4a?'audio/mpeg,.mp3,audio/wav,.wav,audio/mp4,.m4a':acceptsWav?'audio/mpeg,.mp3,audio/wav,.wav':'audio/mpeg,.mp3';
 const durationUnit=videoText(' detik',' sec');
 sdText('sd-audio-summary',count('audio')+' / '+(model?.maxAudios||0)+' '+videoText('audio','audio files')+' · '+total('audio')+durationUnit);
 const videoAllowed=!frames&&!!model?.maxVideos;
 for(const el of [document.querySelector('label[for="sd-video-upload"]'),$('sd-video-upload'),$('sd-video-summary')])el.hidden=!videoAllowed;
 sdText('sd-video-summary',count('video')+' / '+(model?.maxVideos||0)+' '+videoText('video','videos')+' · '+total('video')+durationUnit);
 for(const a of chosen){
  const row=document.createElement('article');row.className='reference-row attachment-card';row.id='sd-asset-'+a.id;row.tabIndex=-1;
  const visual=document.createElement('div');visual.className='asset-preview';
  if(a.kind==='image'){const img=document.createElement('img');img.src=`/api/seedance/assets/${a.id}/media`;img.alt=a.name;visual.append(img);}else visual.textContent=a.kind==='video'?'▶':'♫';
  const title=document.createElement('div');title.className='asset-title';const strong=document.createElement('strong');strong.textContent=a.name;const small=document.createElement('small');small.textContent=`${Math.ceil(a.bytes/1024)} KB`+(a.kind==='image'&&a.width>0&&a.height>0?` · ${a.width} × ${a.height} px`:'')+(a.durationSeconds?` · ${a.durationSeconds.toFixed(1)} detik`:'');title.append(strong,small);
  const tag=document.createElement('button');tag.type='button';tag.className='ghost';tag.textContent=tags.get(a.id);tag.onclick=()=>{const prompt=$('sd-prompt');prompt.setRangeText(tag.textContent+' ',prompt.selectionStart,prompt.selectionEnd,'end');prompt.focus();sdInvalidate();};
  const remove=document.createElement('button');remove.type='button';remove.className='ghost';remove.textContent='×';remove.setAttribute('aria-label','Hapus '+tags.get(a.id));remove.onclick=()=>sdRemoveAttachment(a.id);
  row.append(visual,title,tag,remove);
  if(mode==='first_last'){const sel=document.createElement('select');for(const [value,label] of sdRoles.image.slice(0,2)){const op=document.createElement('option');op.value=value;op.textContent=label;sel.append(op);}sel.value=sdChosen.find(r=>r.assetId===a.id).role;sel.onchange=()=>{for(const ref of sdChosen)ref.role=ref.assetId===a.id?sel.value:sel.value==='first_frame'?'last_frame':'first_frame';sdRenderAssets();sdInvalidate();};row.append(sel);}
  const link=document.createElement('div');link.className='attachment-link';const label=document.createElement('label');label.textContent='URL publik aset ini';const field=document.createElement('input');field.type='url';field.value=a.providerReference||'';field.maxLength=2048;field.placeholder='https://...';field.setAttribute('aria-label','URL '+tags.get(a.id));
  const message=document.createElement('small');message.textContent=a.providerReference?'URL tersimpan':'Diperlukan untuk generate live; tes lokal tetap tersedia.';
  const edit=sdReferenceEdits.get(a.id);
  if(edit){field.value=edit.value;message.textContent=edit.message;}
  field.oninput=()=>{
   if(!sdReferenceWrites.has(a.id)&&field.value.trim()===(a.providerReference||'')){
    sdReferenceEdits.delete(a.id);
    message.textContent=a.providerReference?'URL tersimpan':'Diperlukan untuk generate live.';
    return;
   }
   sdReferenceEdits.set(a.id,{value:field.value,message:'Simpan perubahan URL dengan meninggalkan kolom.'});
  };
  field.onchange=async()=>{
   const value=field.value.trim();
   const previous=sdReferenceWrites.get(a.id)||Promise.resolve();
   const entry={value,message:'Menyimpan URL…'};
   sdReferenceEdits.set(a.id,entry);
   message.textContent=entry.message;
   const write=previous.then(async()=>{
    try{
     const result=await api('/api/seedance/assets/'+a.id+'/reference',{method:'POST',body:{reference:value}});
     const cached=sdAssets.find(asset=>asset.id===a.id);
     if(cached)Object.assign(cached,result.asset);
     if(sdReferenceEdits.get(a.id)===entry){
      sdReferenceEdits.delete(a.id);
      message.textContent=value?'URL tersimpan':'URL dilepas';
      sdInvalidate();
     }
    }catch(e){
     entry.message=studioError(e);
     if(sdReferenceEdits.get(a.id)===entry)message.textContent=entry.message;
    }
   });
   sdReferenceWrites.set(a.id,write);
   await write;
   if(sdReferenceWrites.get(a.id)===write)sdReferenceWrites.delete(a.id);
  };
  label.append(field);link.append(label,message);row.append(link);
  if(a.kind==='image'&&count('image')>1)sdOrderControls(row,visual,a.id,chosen.filter(item=>item.kind==='image'));
  const container=a.kind==='video'?videoTarget:a.kind==='audio'?audioTarget:target;
  container.append(row);
 }
 sdPromptPaint();
}
function sdCanGenerate(live){const current=sdCurrent();return !!(!current?.candidateOnly&&!$('sd-prompt').validity?.customError&&live?.enabled&&(live.capabilityVerified||live.credentialVerified)&&live.configured&&(!(live.managed||live.autoActivation)||live.availableModels.includes($('sd-model').value)));}
function videoLiveHelp(live){
 if(sdCurrent()?.candidateOnly)return 'Pembuatan video belum tersedia untuk model ini.';
 const is888=sdIs888Api();
 const providerReasons=live?.paidBlockReasonByProvider;
 const provBlock=providerReasons?providerReasons[is888?'888api':'hubmodel']:live?.paidBlockReason;
 if(is888){
  if(live?.stagingPaidOff||provBlock==='STAGING_PAID_DISABLED'||(!providerReasons&&live?.paidBlockReason==='HUBMODEL_WALLET_UNVERIFIED'))return videoText('Pembuatan video belum tersedia. Model dan estimasi biaya tetap bisa dilihat.','Video generation isn’t available. You can still review models and estimated costs.');
  if(live?.configuredByProvider?.['888api']===false||provBlock==='VIDEO_NO_ACTIVE_KEY')return 'Kunci Video 888API belum terhubung. Periksa Kunci API sebelum membuat video.';
  if(provBlock==='API888_BUDGET_REQUIRED'||provBlock==='PILOT_BUDGET_REQUIRED')return 'Saldo alokasi 888API tidak mencukupi. Tambahkan alokasi 888API di Dashboard Admin.';
  if(provBlock==='VIDEO_CATALOG_CHECK_REQUIRED')return 'Periksa koneksi kunci Video 888API di menu Kunci API.';
  if(!live?.enabled)return 'Generate berbayar 888API belum diaktifkan.';
  if(live.autoActivation&&!live.availableModels.includes($('sd-model').value))return 'Model 888API ini tidak tersedia pada katalog key terpilih. Pilih model yang tersedia.';
  return `Engine 888API siap (${sdCurrent()?.label||$('sd-model')?.value}). Konfirmasi biaya diperlukan setiap kali Generate.`;
 }
 if(provBlock==='PILOT_NOT_ARMED')return 'Pembuatan video belum tersedia.';
 if(provBlock==='PILOT_BUDGET_REQUIRED')return 'Saldo alokasi Hubmodel tidak mencukupi. Tambahkan alokasi di Dashboard Admin.';
 if(provBlock==='PILOT_PREVIOUS_RECEIPT_PENDING')return 'Satu tugas video sebelumnya masih menunggu pencocokan hasil. Jangan Generate ulang.';
 if(provBlock==='HUBMODEL_CATALOG_CHECK_REQUIRED')return 'Periksa koneksi kunci Video Hubmodel di menu Kunci API.';
 if(provBlock==='HUBMODEL_WALLET_UNVERIFIED')return 'Pembuatan video Hubmodel belum tersedia.';
 if(live?.activationState==='catalog_not_supported')return 'Pembuatan video belum tersedia.';
 if(!live?.enabled)return 'Pembuatan video belum tersedia.';
 if(!live?.configured)return 'Akun Hubmodel belum terhubung. Periksa Kunci API sebelum membuat video.';
 if(!(live.capabilityVerified||live.credentialVerified))return 'Izin uji model belum diaktifkan. Konfirmasi model dan biaya pada akun Hubmodel dahulu.';
 if(live.autoActivation&&!live.availableModels.includes($('sd-model').value))return 'Model ini tidak tersedia pada katalog key terpilih. Pilih model yang tersedia.';
 // Tanpa batas harian (perintah Mas 3 Des 2026 08:54 WIB): yang membatasi
 // hanyalah saldo. Tidak ada lagi pesan "batas generate harian tercapai".
 return 'Engine siap. Hubmodel menentukan saldo dan kuota saat permintaan dikirim. Konfirmasi biaya diperlukan setiap kali Generate.';
}
function showEngineState(live){
 const states={
  no_available_key:'Key video Hubmodel belum tersedia',catalog_not_supported:'Hubmodel terhubung tanpa model video yang cocok',
  rejected:'Key ditolak Hubmodel',rate_limited:'Pemeriksaan katalog dibatasi Hubmodel',unavailable:'Status Hubmodel belum dapat diperiksa'
 };
 const connected=live?.enabled&&live.configured&&(live.credentialVerified||live.capabilityVerified);
 const label=connected?'Engine Hubmodel terhubung':states[live?.activationState]||(live?.autoActivation===false?'Pembuatan video belum tersedia.':'Status Hubmodel belum dapat diperiksa');
 sdText('engine-state',label);
 // Banner: hitung profil katalog yang cocok saja — pseudo-model
 // 'dramasaku-seedance-2.5' (pilihan Otomatis) bukan profil katalog,
 // jadi tidak dihitung; ditampilkan terpisah lewat #engine-auto-note.
 const count=(live?.availableModels||[]).filter(id=>id!=='dramasaku-seedance-2.5').length;
 sdText('engine-model-count',String(count));
 $('engine-matches').hidden=!connected||!count;
 $('engine-auto-note').hidden=!live?.automaticFormat;
 sdText('engine-hint',connected?'Generate memerlukan konfirmasi biaya.':'Pembuatan video belum tersedia.');
}
async function sdLiveStatus(){
 try{
  const data=await api(sdLiveBase()+'/status');
  showEngineState(data);return data;
 }catch(e){
  sdLiveConfiguration=null;$('sd-live').disabled=true;showEngineState(null);
  // Audit go-live 2 Des 2026 (A1a): jangan biarkan kegagalan status diam —
  // tulis jelas di bawah tombol, bukan hanya status bar kecil di atas.
  sdText('sd-live-status','Status video gagal dimuat: '+e.message+'. Klik Muat ulang.');
  throw e;
 }
}
let sdPollTimer=null,sdPollBusy=false,sdPollCount=0,sdPollFailures=0;
function videoAction(hash){let action;try{action=JSON.parse(sessionStorage.getItem('dramasaku.video.action'));}catch{}if(action?.hash!==hash){action={hash,id:crypto.randomUUID()};sessionStorage.setItem('dramasaku.video.action',JSON.stringify(action));}return action.id;}
const sdPollable=new Set(['waiting','sending','submitted','queued','running','succeeded','download_pending']);
function sdStopPolling(){if(sdPollTimer!==null)clearTimeout(sdPollTimer);sdPollTimer=null;}
function sdQueuePoll(data){
 sdStopPolling();
 const current=data?.jobs?.find(j=>sdPollable.has(j.status)&&!j.errorCode);
 if(!current||!sdPollable.has(current.status)||current.errorCode||sdPollCount>=150)return;
 // Polling GET on provider through local authenticated /check. NEVER submit another paid task.
 sdPollTimer=setTimeout(async()=>{
  if(sdPollBusy){sdQueuePoll(data);return;}
  if(data.serverPolling){
   sdRenderLiveJobs().catch(()=>{sdPollTimer=setTimeout(()=>sdQueuePoll(data),10000);});return;
  }
  if(location.hash!=='#video-studio'){sdPollTimer=setTimeout(()=>sdRenderLiveJobs().catch(()=>{}),9000);return;}
  sdPollBusy=true;
  try{
    sdPollCount++;
    const result=await api(`${sdLiveBase()}/jobs/${current.id}/check`,{method:'POST',body:{}});
    sdPollFailures=0;
    await sdRenderLiveJobs();
    if(result.job.status==='ready')sdText('sd-live-status','Video selesai! Hasil sudah muncul di sebelah kanan.');
  }catch(e){
    sdPollFailures++;
    sdText('sd-live-status',`Menunggu hasil Hubmodel: ${e.message}. ${sdPollFailures>=3?'Gunakan Muat ulang jika koneksi sudah normal.':'Mencoba kembali tanpa membuat video baru.'}`);
    if(sdPollFailures<3)sdPollTimer=setTimeout(()=>sdRenderLiveJobs().catch(()=>{}),9000);
  }finally{sdPollBusy=false;}
 },7500);
}
function sdLiveError(error){
 const codes={VIDEO_REFERENCE_IMAGE_FORMAT:videoText('Gambar referensi Studio Video harus JPG atau PNG. Ekspor ulang WebP lalu pilih file pengganti.','Video Studio reference images must be JPG or PNG. Export WebP as one of those formats, then replace the file.'),VIDEO_REFERENCE_VIDEO_FORMAT:videoText('Video referensi harus MP4 atau MOV.','Reference video must be MP4 or MOV.'),VIDEO_REFERENCE_AUDIO_FORMAT:videoText('Format audio tidak didukung model ini. Cek Info Lampiran.','This model does not support the audio format. Check Attachment Info.'),VIDEO_REFERENCE_FILE_TOO_LARGE:videoText('Ukuran lampiran melampaui batas Studio Video. Cek Info Lampiran.','This attachment exceeds the Video Studio limit. Check Attachment Info.'),VIDEO_REFERENCE_IMAGE_DIMENSIONS:'Hubmodel menolak dimensi gambar referensi. Periksa lebar, tinggi, dan jumlah piksel tiap @image sesuai model; Hubmodel tidak selalu menyebut file yang ditolak.',VIDEO_NO_ACTIVE_KEY:'Tidak ada kunci Hubmodel yang aktif.',VIDEO_VIDEO_DISABLED:'Video belum diaktifkan. Jalankan konsol dengan STUDIO_OFFLINE=0.',VIDEO_MODEL_PROFILE_UNVERIFIED:'Model Hubmodel belum dikonfirmasi.',VIDEO_POLL_UNAVAILABLE:'Status Hubmodel tidak dapat dibaca. Cek Task ID dan akses akun; jangan generate ulang.',VIDEO_RESULT_HOST_NOT_APPROVED:'Hasil Hubmodel tersedia, tetapi alamat unduhan belum disetujui.'};
 return codes[error]||error;
}
document.addEventListener('change',event=>{if(event.target?.id==='language-switch')queueMicrotask(()=>{sdPaintComparisonPrices();sdPaintAttachmentRules(sdCurrent(),sdMode());});});
async function sdLoad(){
 sdCatalog=await api('/api/video/catalog');
 sdPaintComparisonPrices();
 $('sd-live').disabled=true;
 sdOptions('sd-model',sdCatalog.models,sdCatalog.models[0].id);
 sdOptions('sd-mode',sdCatalog.modes,'text_to_video');
 $('sd-model').disabled=false;$('sd-mode').disabled=false;
 // Mode availability comes from Hubmodel's per-model contract registry.
 ['sd-upload-btn','sd-preview','sd-generate','sd-refresh'].forEach(id=>$(id).disabled=false);
 sdRevise();await sdRefresh();await sdRenderLiveJobs({selectAvailableModel:true});
 if(sdLiveConfiguration?.autoActivation&&sdLiveConfiguration.availableModels.length&&!sdLiveConfiguration.availableModels.includes($('sd-model').value)){$('sd-model').value=sdLiveConfiguration.availableModels[0];sdRevise();sdText('sd-live-status',videoLiveHelp(sdLiveConfiguration));}
 if(sdLiveConfiguration?.teamPaidPilot&&!$('sd-prompt').value.trim()&&historyDrafts?.[0]&&sdCatalog?.models.some(m=>m.id===historyDrafts[0].model)){await sdOpenDraft(historyDrafts[0].id,{navigate:false});}
}
async function sdRefresh(){
 const [a,j]=await Promise.all([api('/api/seedance/assets'),api('/api/video/drafts')]);
 historyDrafts=j.jobs;internalPaintHistory();
 const before=sdTags();
 sdAssets=a.assets;
 sdChosen=sdChosen.filter(ref=>sdAssets.some(asset=>asset.id===ref.assetId));
 sdRemapPromptTags(before);
 updatePromptCount('sd-prompt');
 sdRenderAssets();const list=$('sd-jobs');list.replaceChildren();
 for(const item of j.jobs){const line=document.createElement('div');line.className='activity-item';const text=document.createElement('span');text.textContent=`${sdCatalog?.models.find(m=>m.id===item.model)?.label||item.model} · ${item.mode}`;
 const button=document.createElement('button');button.type='button';button.className='ghost';button.textContent='Buka Draf';button.onclick=()=>sdOpenDraft(item.id);line.append(text,button);list.append(line);}
 if(!j.jobs.length)list.textContent='Belum ada draf video.';
 for(const item of j.legacyJobs||[]){const line=document.createElement('div');line.className='activity-item';const text=document.createElement('span');text.textContent=`Draf versi lama · ${item.model} · ${item.mode}`;const button=document.createElement('button');button.type='button';button.className='ghost';button.textContent='Unduh Draf Lama';button.onclick=async()=>{try{const data=await api('/api/seedance/jobs/'+item.id),url=URL.createObjectURL(new Blob([JSON.stringify(data.job,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='studio-legacy-draft-'+item.id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){sdText('sd-plan-status',studioError(e));}};line.append(text,button);list.append(line);}
 if(typeof internalPaintMedia==='function')internalPaintMedia();
}
async function sdOpenDraft(id,{navigate=true}={}){try{
 if($('sd-prompt').value.trim()&&!confirm('Muat draf video? Isian video yang belum disimpan akan diganti.'))return;
 const {job}=await api('/api/video/drafts/'+id),input=job.request;
 $('sd-model').value=input.model;sdChosen=[];sdRevise();$('sd-mode').value=input.mode;sdChosen=input.assets.filter(r=>sdAssets.some(a=>a.id===r.assetId)).map(x=>({...x}));sdRevise();
 for(const [field,value] of Object.entries({'sd-prompt':input.prompt,'sd-prompt-language':input.promptLanguage,'sd-ratio':input.ratio,'sd-resolution':input.resolution,'sd-duration':input.duration}))$(field).value=String(value);
 $('sd-audio').checked=input.generateAudio;$('sd-watermark').checked=input.watermark;sdRevise();if(navigate)openView('video-studio');const missing=input.assets.length-sdChosen.length;
 if(missing){
  const counts={image:0,audio:0,video:0},original=new Map();
  for(const ref of input.assets){
   const kind=ref.role==='reference_audio'?'audio':ref.role==='reference_video'?'video':'image';
   original.set(ref.assetId,'@'+kind+(++counts[kind]));
  }
  sdRemapPromptTags(original);sdPromptPaint();updatePromptCount('sd-prompt');
 }
 sdText('sd-plan-status',missing?missing+' lampiran telah dihapus. Pilih pengganti dan simpan draf baru.':'Draf dipulihkan lengkap. Periksa referensi sebelum melanjutkan.');
 }catch(e){sdText('sd-plan-status',studioError(e));}}
function sdInput(){const seed=$('sd-seed').value.trim();return {model:$('sd-model').value,mode:sdMode(),prompt:$('sd-prompt').value,promptLanguage:$('sd-prompt-language').value,ratio:$('sd-ratio').value,resolution:$('sd-resolution').value,duration:Number($('sd-duration').value),generateAudio:$('sd-audio').checked,watermark:$('sd-watermark').checked,draft:$('sd-draft').checked,...(seed===''?{}:{seed:Number(seed)}),assets:sdChosen.map(x=>({...x}))};}
$('sd-provider')?.addEventListener('change',async()=>{sdStopPolling();sdPollCount=0;await sdRenderLiveJobs().catch(e=>sdText('sd-live-status',e.message));});
function sdInvalidate(){if(sdCurrent()?.id==='HappyWan-720p')sdUpdateEstimateDisplay();sdPromptPaint();updatePromptCount('sd-prompt');sdText('sd-plan-status','Pengaturan berubah. Jalankan Uji Mode Lokal atau simpan draf terbaru.');$('sd-request').textContent='';sdText('sd-upload-status',`${sdChosen.length} referensi dipilih.`);videoGatePanel?.refresh();}
for(const control of ['sd-model','sd-mode']){
 $(control).addEventListener('change',()=>{
  const before=sdTags();
  sdRevise();
  sdRemapPromptTags(before);
  sdInvalidate();
  sdText('sd-live-status',videoLiveHelp(sdLiveConfiguration));
 });
}
for(const id of ['sd-prompt','sd-prompt-language','sd-duration','sd-resolution','sd-ratio','sd-audio','sd-watermark'])$(id).addEventListener('input',sdInvalidate);
$('sd-draft').addEventListener('change',sdRevise);
$('sd-refresh').addEventListener('click',()=>sdRefresh().catch(e=>sdText('sd-live-status',e.message)));
$('sd-live-refresh').addEventListener('click',async()=>{
 sdPollCount=0;sdPollFailures=0;
 try{const snapshot=await sdLiveStatus();const retry=snapshot.jobs?.find(j=>j.status==='download_pending');
   if(retry){await api(`${sdLiveBase()}/jobs/${retry.id}/check`,{method:'POST',body:{}});}
   await sdRenderLiveJobs();
 }catch(e){sdText('sd-live-status',`Hasil belum tersedia: ${sdLiveError(e.message)}`);}
});
let sdUploading=false;
async function sdUploadAttachments(input){
 if(sdUploading)return;const files=[...input.files];if(!files.length)return;sdUploading=true;
 $('sd-upload').disabled=true;$('sd-audio-upload').disabled=true;$('sd-video-upload').disabled=true;$('sd-live').disabled=true;
 const kind={'sd-upload':'image','sd-audio-upload':'audio','sd-video-upload':'video'}[input.id],errors=[];
 let attached=0;
 try{for(const file of files){
  try{
   const model=sdCurrent(),audioFormats=sdVideoAudioFormats(model);
   const formats=kind==='image'?{png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg'}:kind==='video'?{mp4:'video/mp4',mov:'video/quicktime'}:
    Object.fromEntries(Object.entries({mp3:'audio/mpeg',wav:'audio/wav',m4a:'audio/mp4'}).filter(([,mime])=>audioFormats.includes(mime)));
   const ext=file.name.split('.').pop()?.toLowerCase(),mime=formats[ext];
   if(!mime)throw Error(videoText('Gunakan '+Object.keys(formats).join(', ').toUpperCase()+'.','Use '+Object.keys(formats).join(', ').toUpperCase()+'.'));
   const maxBytes=sdVideoAttachmentLimit(kind,mime,model);
   if(file.size>maxBytes)throw Error(videoText('Ukuran maksimal '+sdVideoSizeLabel(maxBytes)+' per file.','Maximum '+sdVideoSizeLabel(maxBytes)+' per file.'));
   if(!sdAcceptsAsset({kind,mime}))throw Error(videoText('Model atau mode ini tidak menerima lampiran tersebut.','This model or mode does not accept this attachment.'));
   const response=await fetch('/api/seedance/assets',{method:'POST',headers:{'content-type':'application/octet-stream','x-dramasaku-csrf':csrf,'x-asset-name':encodeURIComponent(file.name),'x-attachment-kind':kind},credentials:'same-origin',body:file});const data=await response.json();if(!response.ok)throw Error(data.error||'Upload gagal');
   const asset=data.asset;
   sdAssets.unshift(asset);
   try{sdAttachAsset(asset);attached++;}catch(e){errors.push(file.name+': '+studioError(e)+' '+videoText('File tersimpan di Aset, belum terlampir.','The file is saved in Assets but not attached.'));}
  }catch(e){errors.push(file.name+': '+studioError(e));}
 }
 sdText('sd-upload-status',[attached?videoText('Lampiran siap: '+attached+'.','Attachments ready: '+attached+'.'):'',...errors].filter(Boolean).join(' · '));
 } finally{input.value='';sdUploading=false;sdRenderLibrary();$('sd-upload').disabled=false;$('sd-audio-upload').disabled=false;$('sd-video-upload').disabled=false;sdApplyLiveButton();}
}
$('sd-upload').addEventListener('change',()=>sdUploadAttachments($('sd-upload')));
$('sd-audio-upload').addEventListener('change',()=>sdUploadAttachments($('sd-audio-upload')));


$('sd-video-upload').addEventListener('change',()=>sdUploadAttachments($('sd-video-upload')));
$('sd-resolution').addEventListener('change',()=>{if(sdCatalog?.models.find(m=>m.id===$('sd-model').value)?.variants)sdRevise();else{sdUpdateEstimateDisplay();videoGatePanel?.refresh();}});
$('sd-upload-btn').addEventListener('click',()=>sdUploadAttachments($('sd-upload')));
$('sd-duration').addEventListener('input',()=>{sdUpdateEstimateDisplay();sdRenderAssets();videoGatePanel?.refresh();});
$('sd-preview').addEventListener('click',async()=>{try{const plan=await api('/api/video/preview',{method:'POST',body:sdInput()});sdText('sd-plan-status',plan.warnings?.length?plan.warnings.join(' '):'Pengaturan sesuai untuk draf lokal. Tidak ada request provider.');}catch(e){sdText('sd-plan-status',e.message);}});
$('sd-generate').addEventListener('click',async()=>{try{await api('/api/video/drafts',{method:'POST',body:sdInput()});await sdRefresh();sdText('sd-plan-status','Draf video tersimpan lengkap.');if(typeof internalReload==='function')await internalReload();}catch(e){sdText('sd-plan-status',studioError(e));}});
$('sd-live').addEventListener('click',async()=>{
 const button=$('sd-live');button.disabled=true;let submitError=null;
 try{
  if(sdUploading){submitError='Tunggu lampiran selesai diperiksa.';return;}
  await Promise.all(sdChosen.map(ref=>sdReferenceWrites.get(ref.assetId)));
  if(sdChosen.some(ref=>sdReferenceEdits.has(ref.assetId))){
   submitError='Periksa dan simpan URL publik yang diubah sebelum generate.';return;
  }
  sdAttachmentCheck(sdChosen.map(r=>sdAssets.find(a=>a.id===r.assetId)));
  if(sdPromptPaint().invalid){sdText('sd-live-status','Periksa tag lampiran.');return;}
  const live=await sdLiveStatus();
  if(sdFormatSignature(live)!==sdFormatSignature(sdLiveConfiguration)){sdLiveConfiguration=live;sdSyncFormats(live);sdText('sd-live-status','Pengaturan berubah. Periksa kembali sebelum menghasilkan video.');return;}
  sdLiveConfiguration=live;
  if(!sdCanGenerate(live)){sdText('sd-live-status',videoLiveHelp(live));return;}
  const input=sdInput();
  const plan=await api('/api/video/preview',{method:'POST',body:input});
  if(plan.missingReferences.length){submitError='Pasangkan setiap lampiran dengan URL publik aset yang sama sebelum generate.';return;}
  if(window.dramasakuCredits?.quoted)window.dramasakuCredits.quoted('sd-live',plan.estimate??plan.quote,plan.estimate!=null);
  const imageWarnings=plan.warnings?.length?'\n\nPeringatan referensi:\n'+plan.warnings.join('\n'):'';
  const happyWanBillingNote=plan.reserveCny?videoText(
   'Hasilkan satu video? Estimasi Rp'+plan.estimate.toLocaleString('id-ID')+' (¥'+plan.estimateCny+'). Cadangan sementara ¥'+plan.reserveCny+' sampai Task ID diterima; selisih dilepas.',
   'Generate one video? Estimated Rp'+plan.estimate.toLocaleString('en-US')+' (¥'+plan.estimateCny+'). Temporary reserve ¥'+plan.reserveCny+' until a Task ID is received; the difference is released.'
  ):null;
  if(happyWanBillingNote&&!confirm(happyWanBillingNote+imageWarnings))return;
  if(!happyWanBillingNote&&!confirm('Hasilkan satu video'+(plan.estimate!=null?' · tahan Rp'+plan.estimate.toLocaleString('id-ID')+(plan.estimateCny?' (≈ ¥'+plan.estimateCny+')':''):plan.estimateCny?' · tahan ¥'+plan.estimateCny+' CNY (estimasi)':plan.quote?' · tahan hingga Rp'+plan.quote.toLocaleString('id-ID'):'')+'?'+imageWarnings))return;
  const res=await api(sdLiveBase()+'/submit',{method:'POST',body:{input,actionId:videoAction(plan.requestHash),expectedQuote:plan.estimate??plan.quote,expectedRequestHash:plan.requestHash,consent:'I_ACCEPT_PROVIDER_CHARGES'}});
  sessionStorage.removeItem('dramasaku.video.action');
  sdPollCount=0;sdPollFailures=0;
  sdText('sd-live-status',res.job.status==='submission_unknown'?'Pengiriman belum pasti. Cek Task Logs sebelum mengulang.':'Video sedang dibuat. Hasil akan muncul otomatis di kanan.');
  await sdRenderLiveJobs();
 }catch(e){submitError=`Belum dapat membuat video: ${sdLiveError(e.message)}`;}
 finally{await sdRenderLiveJobs().catch(()=>{button.disabled=true;});if(submitError&&latestStudioResult(sdLiveConfiguration?.jobs)?.status!=='failed')studioNotice('sd-live-status',submitError);}
});
$('sd-import-button').addEventListener('click',async()=>{
 const button=$('sd-import-button'),providerTaskId=$('sd-import-task').value.trim(),keyId=$('sd-import-account').value;
 if(!providerTaskId){sdText('sd-import-status','Isi Task ID Hubmodel.');return;}
 button.disabled=true;
 try{
  const res=await api('/api/video/import',{method:'POST',body:{providerTaskId,keyId}});
  sdPollCount=0;sdPollFailures=0;
  sdText('sd-import-status',res.job.status==='ready'?'Video berhasil diambil.':res.job.status==='download_pending'?'Video tersedia, tetapi unduhannya perlu diperiksa.':'Video ditemukan. Menunggu hasil...');
  await sdRenderLiveJobs();
 }catch(e){sdText('sd-import-status',`Gagal mengambil video: ${sdLiveError(e.message)}`);}
 finally{button.disabled=false;}
});
function sdShowPlayer(job){
 const player=$('sd-live-player'),download=$('sd-video-download');
 if(job){const url=`${sdLiveBase()}/jobs/${job.id}/media`;
   if(player.getAttribute('src')!==url){player.src=url;player.load();}
   player.hidden=false;$('sd-viewer-icon').hidden=true;
   download.href=url+'?download=1';download.download='dramasaku-'+job.id+'.mp4';download.hidden=false;
   sdText('sd-viewer-note','Video siap diputar dan diunduh.');sdText('sd-viewer-tag','Selesai');
 }else{if(player.getAttribute('src')){player.pause();player.removeAttribute('src');player.load();}player.hidden=true;download.hidden=true;$('sd-viewer-icon').hidden=false;}
}
const sdKnownReadyJobs=new Set();
async function sdRenderLiveJobs({selectAvailableModel=false}={}){
 const data=await sdLiveStatus(),previous=sdLiveConfiguration;sdLiveConfiguration=data;
 sdPaintComparisonPrices();
 if(selectAvailableModel||!previous||sdFormatSignature(data)!==sdFormatSignature(previous))sdSyncFormats(data);
 mountVideoGatePanel();videoGatePanel?.refresh();sdApplyLiveButton();
 const account=$('sd-import-account'),selected=account.value;account.replaceChildren();
 const options=data.availableAccounts||[];
 const recovery=$('sd-video-recovery');recovery.hidden=!data.readOnlyEnabled&&!options.length;
 for(const item of options){const op=document.createElement('option');op.value=item.id;op.textContent=item.label;account.append(op);}
 if(options.some(o=>o.id===selected))account.value=selected;
 $('sd-import-button').disabled=!data.readOnlyEnabled||!options.length;
 sdText('sd-import-status',!options.length?'Tidak ada akun Hubmodel aktif. Cek Pengaturan Kunci API.':!data.readOnlyEnabled?'Pengambilan video lama belum diaktifkan oleh pengelola Studio.':'Masukkan Task ID dari Hubmodel jika videonya sudah pernah dibuat.');
 sdText('sd-live-status',videoLiveHelp(data));
 if(typeof internalPaintHistory==='function')internalPaintHistory();
 if(location.hash==='#assets'&&typeof paintAssetLibrary==='function')paintAssetLibrary();
 const readyIds=(data.jobs||[]).filter(j=>j.status==='ready').map(j=>j.id);
 if(readyIds.some(id=>!sdKnownReadyJobs.has(id))){
  readyIds.forEach(id=>sdKnownReadyJobs.add(id));
  if(typeof refreshTeamBudget==='function')void refreshTeamBudget();
  if(typeof window!=='undefined'&&window.dramasakuCredits?.refresh)void window.dramasakuCredits.refresh();
 }
 sdPaintStudioJobs(data.jobs||[]);
 sdQueuePoll(data);
}
function sdPaintStudioJobs(allJobs){
 const jobs=(allJobs||[]).filter(j=>j.source!=='workflow'&&!j.source?.startsWith('motion_'));
 const list=$('sd-live-jobs');list.replaceChildren();
 const latest=latestStudioResult(jobs);
 studioResultTimer('video-result',latest,()=>sdPaintStudioJobs(allJobs));
 const ready=latest?.status==='ready'?latest:null;sdShowPlayer(ready);
 const current=jobs.find(j=>sdPollable.has(j.status)&&!j.errorCode);
 if(current){sdText('sd-viewer-tag',current.status==='download_pending'?(current.downloadActive?'Render selesai · mengunduh file MP4…':'Render selesai · menunggu file MP4'):'Sedang render video…');if(!ready)sdText('sd-viewer-note','Sedang diproses di provider. File MP4 belum siap sampai unduhan selesai.');}
 if(!ready&&!current){
  sdText('sd-viewer-tag','Belum ada video');
  sdText('sd-viewer-note','Hasil video tampil selama 60 menit. Hasil tersimpan dapat dilihat di Aset (72 jam).');
 }
 const visibleJobs=jobs.filter(j=>!['ready','failed','cancelled','expired'].includes(j.status)).slice(0,6).concat(latest?[latest]:[]);
 if(!visibleJobs.length){const p=document.createElement('p');p.className='hint';p.textContent='Hasil video dapat dilihat di menu Aset.';list.append(p);}
 for(const j of visibleJobs){
  const row=document.createElement('div');row.className='simple-job-row';const text=document.createElement('span');
  text.textContent=j.status==='ready'?'✓ File MP4 siap diputar & diunduh':j.status==='submission_unknown'?(j.autoClosedAt?videoText('Ditutup dari antrean · status kirim perlu dicek Admin','Closed in queue · submission needs admin review'):'⚠ Status kirim belum pasti · cek Task Logs'):j.status==='download_pending'?(j.downloadActive?'Render selesai · mengunduh file MP4':'Render selesai · menunggu file MP4'):j.status==='running'?'Sedang render video':j.status==='submitted'||j.status==='queued'?'Dalam antrean':j.status;
  if(j.status==='waiting')text.textContent=j.dispatchBlock==='budget'
   ?videoText('Menunggu saldo','Waiting for budget')
   :j.dispatchBlock==='provider_busy'?videoText('Layanan sibuk · menunggu giliran kirim','Service busy · waiting to submit'):videoText('Menunggu pengiriman','Waiting to submit');
  row.append(text);
  if(j.status==='ready'){text.remove();
   if(j.expiresAt){const exp=document.createElement('small');exp.textContent='Terhapus '+new Date(j.expiresAt).toLocaleString('id-ID');row.append(exp);}
   if(j.assetId){const library=document.createElement('button');library.type='button';library.className='ghost';library.textContent='Buka Aset';library.onclick=()=>openView('assets');row.append(library);}
   if(j.assetError)row.append(document.createTextNode('MP4 siap diunduh. Penyimpanan ke pustaka belum berhasil.'));
   const attach=document.createElement('button');attach.type='button';attach.className='ghost';attach.textContent='Simpan ke Aset proyek aktif';attach.onclick=async()=>{attach.disabled=true;try{await api(`/api/video/jobs/${j.id}/attach`,{method:'POST',body:{}});await sdRefresh();await internalReload();await sdRenderLiveJobs();sdText('sd-live-status','Video tersimpan di Aset proyek (72 jam).');}catch(e){sdText('sd-live-status',studioError(e));}finally{attach.disabled=false;}};row.append(attach);}
  else if(j.status==='download_pending'&&j.errorCode){const desc=document.createElement('small');desc.textContent=j.errorCode==='VIDEO_RESULT_HOST_NOT_APPROVED'?videoText('Video selesai, tetapi unduhan belum tersedia. Hubungi admin untuk mengambil hasil yang sama.','Video is ready, but download is unavailable. Ask an admin to recover the same result.'):sdLiveError(j.errorCode);row.append(desc);}
  else if(j.status==='failed'){text.textContent=j.errorCode==='VIDEO_REFERENCE_IMAGE_DIMENSIONS'?'Gagal · '+sdLiveError(j.errorCode):'Pembuatan video gagal.';}
  else if(j.status==='submission_unknown'){const desc=document.createElement('small');desc.textContent=videoText('Jangan Generate ulang klip ini. Minta Admin memeriksa status pengirimannya.','Do not generate this clip again. Ask an admin to verify its submission.');row.append(desc);}
  list.append(row);
 }
}

// CP-011: unified single-UI navigation. No second preview app or server needed.
const pageMeta={
 'credit-admin':['Pengelolaan Kredit','Konfirmasi dana tim dan cocokkan biaya dengan laporan provider.'],
 'overview':['Beranda','Buat cerita, gambar, video, dan kelola karya dalam satu tempat.'],
 'projects':['Proyek & Cerita','Tulis ide dan siapkan cerita berikutnya.'],
 'storyboard':['Storyboard & Karakter','Susun karakter, adegan, dan arahan visual.'],
 'image-studio':['Studio Gambar','Siapkan ide dan referensi visual.'],
 'video-studio':['Buat Video AI','Pilih model dan siapkan video.'],
 'motion-studio':['Studio Gerak','Beri gerakan pada gambar dan cuplikan.'],
 'voice-studio':['Studio Suara','Impor dan kelola audio lokal.'],
 'film-studio':['Studio Film','Tinjau dan lihat hasil video.'],
 'workflow':['Alur Produksi','Ikuti tahap pembuatan karya.'],
 'approvals':['Review Karya','Tinjau hasil sebelum melanjutkan.'],
 'history':['Riwayat Karya','Lihat aktivitas dan draf terbaru.'],
 'team-dashboard':['Dashboard Admin','Hubmodel & 888API · Kontrol model, saldo terpisah, dan kesiapan Studio.'],
 'credentials':['Pengaturan Kunci API','Kelola layanan AI untuk tim.'],
 'provider-credit':['Provider & Kredit','Route, kartu provider, dan rekonsiliasi.'],
 'engine-readiness':['Kesiapan Produksi','Cek model, anggaran, dan perlengkapan sebelum membuat video.'],
 'audit':['Status Studio','Lihat fitur yang siap digunakan.'],
 'assets':['Aset','Kelola media lokal untuk produksi.'],
 'team-password':['Ganti Password','Kelola password tim pada perangkat ini.'],
 'help':['Panduan & Ketentuan','Panduan produksi video dan gambar untuk tim Dramasaku.']
};
const DISABLED_STUDIOS=new Set(['motion-studio','voice-studio','film-studio']);
function navigate(view){
 const requested=view;
 if(DISABLED_STUDIOS.has(view))view='video-studio';
 if(document.body?.dataset?.role==='member'&&['team-dashboard','credentials','provider-credit','credit-admin'].includes(view))view='video-studio';
 if(teamDashboard()&&['provider-credit','credit-admin','wallet'].includes(view))view='team-dashboard';
 if(!view||!pageMeta[view])view='video-studio';
 if(view!==requested&&typeof history!=='undefined'&&typeof history.replaceState==='function'){
  try{history.replaceState(null,'','#'+view);}catch{}
 }
 for(const el of document.querySelectorAll('.view-section'))el.classList.toggle('is-active',el.id===view);
 for(const link of document.querySelectorAll('.sidebar nav [data-view]')){
   const chosen=link.dataset.view===view;link.classList.toggle('selected',chosen);
   if(chosen)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
 }
 $('page-title').textContent=pageMeta[view][0];$('page-subtitle').textContent=pageMeta[view][1];
 document.title=`${pageMeta[view][0]} | Dramasaku Studio`;
 if(view==='video-studio'){
  updatePromptCount('sd-prompt');
  if(typeof refreshTeamBudget==='function'&&!document.body?.classList?.contains('signed-out'))void refreshTeamBudget();
 }
 if(view==='image-studio')updatePromptCount('image-prompt');
 if(view==='engine-readiness')updateEngineReadinessStatus();
 if(view==='team-dashboard'&&!document.body?.classList?.contains('signed-out')){
  if(typeof window!=='undefined'&&window.dramasakuCredits?.refresh)void window.dramasakuCredits.refresh();
 }
 if(view==='assets'&&typeof paintAssetLibrary==='function')paintAssetLibrary();
 window.scrollTo?.({top:0,behavior:'auto'});
}
function openView(view){location.hash=view;if(location.hash==='#'+view)navigate(view);}
window.addEventListener('hashchange',()=>navigate(location.hash.slice(1)));
document.querySelectorAll('[data-go]').forEach(b=>b.addEventListener('click',()=>openView(b.dataset.go)));
navigate(location.hash.slice(1));

let activeWorkspace=null,savedWorkspaceHash=null;
function workspaceInput(){
 const characters=$('project-characters').value.trim().split(/\r?\n/).filter(Boolean).map(row=>{
   const parts=row.split('|').map(x=>x.trim());if(parts.length!==3||parts.some(x=>!x))throw Error('Each character must be: NAME | appearance | wardrobe');
   return {name:parts[0],appearance:parts[1],wardrobe:parts[2]};
 });
 return {projectName:$('project-name').value,screenplay:$('project-story').value,visualStyle:$('project-style').value,characters,shotsPerScene:Number($('project-shots').value),durationSec:Number($('project-duration').value)};
}
function workspaceSummary(metric,label){const div=document.createElement('div');div.className='metric-mini';const strong=document.createElement('strong');strong.textContent=String(metric);const small=document.createElement('small');small.textContent=label;div.append(strong,small);return div;}
function updatePromptCount(id){
 const t=typeof videoText==='function'?videoText:(id)=>id;
 const el=$(id);if(!el)return;
 const len=[...(el.value||'')].length;
 const dsMax=Number(el.dataset?.promptMax);
 const max=Number.isFinite(dsMax)&&dsMax>0?dsMax:(el.maxLength>0?el.maxLength:20000);
 if(el.dataset?.promptMax){
  const over=len>max;
  const limitNote=el.dataset?.promptLimitVerified==='false'?t(' · batas Studio',' · Studio limit'):'';
  const locale=t('id-ID','en-US');
  $(id+'-count').textContent=`${len.toLocaleString(locale)} / ${max.toLocaleString(locale)} ${t('karakter','characters')}${limitNote}`+(over?t(' · melebihi batas',' · over the limit'):'');
  el.setCustomValidity?.(over?`Prompt melebihi batas ${max.toLocaleString('id-ID')} karakter (${len.toLocaleString('id-ID')}). Ringkas prompt sebelum mengirim; tidak dipotong otomatis.`:'');
  if(id==='sd-prompt'&&typeof sdApplyLiveButton==='function')sdApplyLiveButton();
 }else{
  $(id+'-count').textContent=len+' / '+max;
 }
}
for(const button of document.querySelectorAll('[data-expand-prompt]')){
 const id=button.dataset.expandPrompt;
 $(id).addEventListener('input',()=>updatePromptCount(id));
 button.addEventListener('click',()=>{
  const expanded=$(id).classList.toggle('prompt-expanded');
  button.setAttribute('aria-expanded',String(expanded));
  button.textContent=expanded?'Ringkas tampilan':'Perluas prompt';
  $(id).focus();
 });
}
function transferVideoPrompt(prompt,statusId){
 const max=(typeof sdCurrent==='function'?sdCurrent()?.promptMaxChars:null)??sdCatalog?.promptMaxChars??4000;
 if(!prompt.trim()||[...prompt].length>max){sdText(statusId,`Prompt video perlu 1–${max.toLocaleString('id-ID')} karakter. Ringkas prompt sebelum melanjutkan.`);return false;}
 $('sd-prompt').value=prompt;sdPromptPaint();openView('video-studio');sdText('sd-plan-status','Prompt shot sudah dimuat. Naskah proyek tetap tersimpan.');return true;
}
function createStoryboardPromptEditor(prompt,shotId){
 const max=sdCatalog?.promptMaxChars??4000;
 const container=document.createElement('div');
 const label=document.createElement('label');label.textContent=`Prompt shot · ${shotId}`;
 const editor=document.createElement('textarea');editor.className='full-textarea';editor.rows=6;editor.value=prompt;editor.setAttribute('aria-label',`Prompt video ${shotId}`);
 const counter=document.createElement('p');counter.className='hint';counter.setAttribute('role','status');
 const button=document.createElement('button');button.type='button';button.className='ghost';button.textContent='Gunakan untuk Video →';
 const update=()=>{
  const valid=editor.value.trim().length>0&&editor.value.length<=max;
  button.disabled=!valid;imageButton.disabled=!valid;
  counter.textContent=`${editor.value.length}/${max} karakter. `+(editor.value.length>max?'Ringkas prompt shot ini sebelum melanjutkan. Pertahankan dialog dan identitas karakter.':'Periksa prompt sebelum melanjutkan.');
  editor.setAttribute('aria-invalid',String(!valid));
 };
 editor.addEventListener('input',update);
 button.addEventListener('click',()=>{
  update();if(button.disabled)return;
  transferVideoPrompt(editor.value,'project-status');
 });
 const imageButton=document.createElement('button');imageButton.type='button';imageButton.className='ghost';imageButton.textContent='Gunakan untuk Gambar';
 imageButton.addEventListener('click',()=>{
  if(imageButton.disabled)return;
  const field=$('image-prompt');
  if(field.value.trim()&&field.value!==editor.value&&!confirm('Ganti deskripsi gambar yang sedang terbuka dengan prompt shot ini?'))return;
  field.value=editor.value;$('image-shot').value=shotId;openView('image-studio');
  sdText('image-status','Deskripsi dari '+shotId+' siap disunting.');
 });
 const note=document.createElement('small');note.textContent='Simpan draf di studio tujuan untuk memakai prompt ini kembali.';
 label.append(editor);container.append(label,counter,button,imageButton,note);update();
 return container;
}
function renderWorkspace(w){
 activeWorkspace=w;
 if(w)$('shots').textContent=String(w.plan.shots.length);
 const sm=$('storyboard-summary'),shots=$('storyboard-shots');sm.replaceChildren();shots.replaceChildren();
 if(!w){const p=document.createElement('p');p.className='hint';p.textContent='Belum ada storyboard. Siapkan cerita dahulu.';sm.append(p);return;}
 sm.append(workspaceSummary(w.story.scenes.length,'Adegan'),workspaceSummary(w.plan.shots.length,'Shot'),workspaceSummary(w.dna.characters.length,'Karakter'));
 const canon=$('storyboard-canon');canon.replaceChildren();
 const title=document.createElement('summary');title.textContent='Karakter dan gaya visual';canon.append(title);
 const style=document.createElement('p');style.textContent=w.input.visualStyle;canon.append(style);
 for(const character of w.input.characters){
  const line=document.createElement('p');line.textContent=[character.name,character.appearance,character.wardrobe].join(' · ');canon.append(line);
 }
 canon.hidden=false;
 const result=w.plan.shots;
 for(const shot of result){
  const card=document.createElement('article');card.className='shot-card';const meta=document.createElement('div');meta.className='meta';meta.textContent=`${shot.sceneId} · Shot ${shot.sequence} · ${shot.durationSec}s · ${shot.framing}`;
  const heading=document.createElement('h3');heading.textContent=shot.id;
  const desc=document.createElement('p');desc.textContent=shot.description;
  const editor=createStoryboardPromptEditor(w.prompts.find(p=>p.shotId===shot.id)?.prompt||'',shot.id);
  card.append(meta,heading,desc,editor);shots.append(card);
 }
 $('workspace-json').textContent=JSON.stringify({project:w.input.projectName,dna:w.dna,story:w.story,plan:{hash:w.plan.planHash,shots:w.plan.shots,nodes:w.plan.nodes,edges:w.plan.edges}},null,2);
}
async function loadWorkspace(){const data=await api('/api/workspace');savedWorkspaceHash=data.currentInputHash??null;if(!data.saved?.workspace){$('project-status').textContent='Belum ada cerita tersimpan. Lengkapi isian lalu simpan proyek.';return;}
 const w=data.saved.workspace,i=w.input;
 $('project-name').value=i.projectName;$('project-story').value=i.screenplay;$('project-style').value=i.visualStyle;
 $('project-characters').value=i.characters.map(c=>`${c.name} | ${c.appearance} | ${c.wardrobe}`).join('\n');$('project-shots').value=String(i.shotsPerScene);$('project-duration').value=String(i.durationSec);
 renderWorkspace(w);$('project-status').textContent='Cerita tersimpan di perangkat ini.';
}
async function workAction(save){try{
 const data=await api(save?'/api/workspace/save':'/api/workspace/preview',{method:'POST',body:save?{...workspaceInput(),expectedCurrentInputHash:savedWorkspaceHash}:workspaceInput()});
 if(save){savedWorkspaceHash=data.currentInputHash;$('project-reload').hidden=true;}
 const w=save?data.workspace:data;renderWorkspace(w);
 if(save)await sdRefresh();if(typeof internalReload==='function')await internalReload();
 $('project-status').textContent=`${save?'Cerita tersimpan':'Cerita siap'} · ${w.story.scenes.length} adegan, ${w.plan.shots.length} shot.`;
 openView('storyboard');
 }catch(e){
  if(e.message==='PROJECT_CHANGED_RELOAD'){$('project-status').textContent='Cerita sudah berubah di tab lain. Salin perubahanmu sebelum memuat versi terbaru.';$('project-reload').hidden=false;}
  else $('project-status').textContent='Cerita belum bisa diproses. Periksa nama karakter, dialog, dan isian wajib.';
 }
}
$('project-reload').addEventListener('click',async()=>{
 if(!confirm('Muat cerita terbaru? Isian yang belum disimpan akan diganti. Salin perubahanmu terlebih dahulu.'))return;
 try{await loadWorkspace();$('project-reload').hidden=true;}catch(e){$('project-status').textContent='Cerita terbaru belum dapat dimuat. Isianmu tetap tersedia.';}
});
$('project-preview').addEventListener('click',()=>workAction(false));
$('storyboard-generate').addEventListener('click',()=>workAction(false));
$('workspace-form').addEventListener('submit',e=>{e.preventDefault();workAction(true);});
// Project portability: creative plan only. Never exports keys, job history or media.
$('project-export').addEventListener('click',async()=>{
 try{
  const r=await fetch('/api/workspace/export',{credentials:'same-origin',cache:'no-store'});
  if(!r.ok)throw Error('PROJECT_EXPORT_UNAVAILABLE');
  const blob=await r.blob(),url=URL.createObjectURL(blob);
  const link=document.createElement('a');link.href=url;link.download='dramasaku-proyek.json';document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  $('project-status').textContent='Cerita berhasil disiapkan untuk dipindahkan. File ini belum menyertakan video atau audio.';
 }catch(e){$('project-status').textContent='Simpan cerita dahulu, lalu coba ekspor lagi.';}
});
$('project-import').addEventListener('click',()=>$('project-import-file').click());
$('project-import-file').addEventListener('change',async()=>{
 const file=$('project-import-file').files?.[0];if(!file)return;
 try{
  if(file.size>85_000)throw Error('FILE_TOO_LARGE');
  const project=JSON.parse(await file.text());
  const latest=await api('/api/workspace');
  const current=latest.currentInputHash??null;
  if(current&&!confirm('Impor cerita akan menggantikan cerita aktif di perangkat ini. Lanjutkan?'))return;
  await api('/api/workspace/import',{method:'POST',body:{project,replace:!!current,expectedCurrentInputHash:current}});
  await loadWorkspace();sdChosen=[];await sdRefresh();if(typeof internalReload==='function')await internalReload();$('project-status').textContent='Cerita berhasil diimpor. Periksa sebelum melanjutkan.';
 }catch(e){$('project-status').textContent='File cerita tidak sesuai atau sudah berubah. Tidak ada data yang diganti.';}
 finally{$('project-import-file').value='';}
});
// Enable project actions once a real local operator session exists (not before authentication).
const originalRefresh=refresh;
refresh=async function(){await originalRefresh();const s=await api('/api/session');if(s.authenticated){$('project-preview').disabled=false;$('project-save').disabled=false;$('project-export').disabled=false;$('project-import').disabled=false;$('image-generate').disabled=false;$('image-generate-ai').disabled=false;$('motion-generate').disabled=false;$('storyboard-generate').disabled=false;await loadWorkspace();}};
$('image-from-plan').addEventListener('click',()=>{
 const p=activeWorkspace?.prompts?.find(p=>p.shotId===$('image-shot').value)||activeWorkspace?.prompts?.[0];if(!p){$('image-status').textContent='Prepare a project in Projects & Story first.';return;}
 $('image-prompt').value=p.prompt;$('image-shot').value=p.shotId;updatePromptCount('image-prompt');$('image-status').textContent='Deskripsi dari '+p.shotId+' siap disunting.';
});
/* $('image-to-video') + $('image-generate-ai') ditangani image-studio.js
   (prompt terstruktur + referensi + hasil); handler lama di sini dicabut
   supaya generate tidak jalan dua kali. */

function publicEventLabel(text){
 if(text.startsWith('Story +'))return 'Rencana karya disiapkan';
 if(text.startsWith('Demo plan'))return 'Rencana ditinjau';
 if(text.includes('takes selected'))return 'Hasil dipilih';
 if(text.startsWith('Approved asset'))return 'Paket karya disiapkan';
 if(text.startsWith('Rendered'))return 'Video contoh siap diputar';
 if(text.startsWith('Publishing'))return 'Simulasi publikasi selesai';
 return 'Aktivitas karya diperbarui';
}


$('sd-test').addEventListener('click',async()=>{const b=$('sd-test');b.disabled=true;try{const result=await api('/api/video/test',{method:'POST',body:sdInput()});$('sd-request').textContent=JSON.stringify({checks:result.checks,mode:result.plan.mode,model:result.plan.model,missingPublicReferences:result.plan.missingReferences.length,outboundRequests:0,paidCalls:0,liveVerified:false},null,2);sdText('sd-plan-status','LULUS TES LOKAL · 0 request provider · belum menghasilkan video AI.'+(result.plan.missingReferences.length?' Referensi dapat dipakai lokal; jalur live kelak membutuhkan alamat publik/aset Hubmodel.':''));}catch(e){sdText('sd-plan-status',studioError(e));}finally{b.disabled=false;}});

// Toggle lihat/sembunyikan password (login + Ganti Password). Satu tombol per
// kolom; hanya mengubah type input di browser, tanpa menyimpan apa pun.
function bindPasswordToggle(button){
 const input=$(button.dataset.togglePassword);
 if(!input||!button)return;
 button.addEventListener('click',()=>{
  const show=input.type==='password';
  input.type=show?'text':'password';
  button.textContent=show?'Sembunyikan':'Lihat';
  button.setAttribute('aria-pressed',String(show));
  button.setAttribute('aria-label',show?'Sembunyikan password':'Lihat password');
 });
}
document.querySelectorAll('[data-toggle-password]').forEach(bindPasswordToggle);

$('change-password').addEventListener('submit',async event=>{
 event.preventDefault();
 const form=event.currentTarget,button=form.querySelector('button'),next=$('new-password').value;
 if(next!==$('repeat-password').value){sdText('password-status','Ulangan password berbeda.');return;}
 button.disabled=true;
 try{
  await api('/api/team/password',{method:'POST',body:{currentPassword:$('old-password').value,newPassword:next}});
  form.reset();location.hash='video-studio';location.reload();
 }catch(e){
  const hints={WRONG_PASSWORD:'Password saat ini salah.',PASSWORD_POLICY:'Gunakan minimal 6 karakter dengan huruf, angka, dan simbol.'};
  sdText('password-status',hints[e.message]||studioError(e));
 }finally{button.disabled=false;}
});

$('pool-secret').addEventListener('input',()=>{$('quick-provider').value='';$('quick-choice').hidden=true;});

document.addEventListener('dramasaku:language',()=>{ updatePromptCount('sd-prompt'); if(sdCurrent()){ sdRenderModelCard(sdCatalog?.models.find(m=>m.id===sdCurrent().id)); sdUpdateEstimateDisplay(); } });
