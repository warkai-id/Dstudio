function keyFormError(code){
 const messages={
  REQUEST_TIMEOUT_UNKNOWN:'Status penyimpanan belum dapat dipastikan. Muat ulang daftar kunci sebelum mencoba lagi; jangan tambahkan ulang jika kunci sudah tercantum.',
  DUPLICATE_PROVIDER_KEY:'Kunci ini sudah tersimpan untuk penyedia tersebut. Periksa kartu kunci yang ada; jangan tambahkan ulang.',
  INVALID_KEY_SECRET:'Format kunci belum valid. Tempel kunci API lengkap tanpa membagikannya di chat.',
  INVALID_KEY_LABEL:'Nama kunci harus berisi 2–80 karakter.',
  KEY_INPUT_INVALID:'Periksa layanan, penyedia, dan isian kunci, lalu simpan kembali.',
  KEY_PROVIDER_REQUIRED:'Pilih layanan dan penerbit kunci ini, lalu simpan.',
  AUTH_REQUIRED:'Sesi berakhir. Masuk kembali, lalu periksa daftar kunci sebelum menyimpan ulang.',
  CSRF_DENIED:'Sesi formulir sudah berubah. Muat ulang halaman dan masuk kembali bila diminta; periksa daftar kunci sebelum menyimpan ulang.',
  INVALID_DAILY_LIMIT:'Periksa batas permintaan harian pada pengaturan lanjutan.',
  INVALID_PRIORITY:'Pilih prioritas antara 1 dan 10.',
  KEY_POOL_FULL:'Daftar kunci penuh. Periksa kunci yang sudah ada sebelum menambahkan kunci baru.',
  KEY_CHECK_COOLDOWN:'Tunggu 30 detik sebelum memeriksa kunci yang sama.',
  KEY_CHECK_INVALID_RESPONSE:'Katalog penyedia belum dapat dibaca. Kunci tersimpan dan tidak perlu ditempel ulang.',
  KEY_CHECK_RESPONSE_TOO_LARGE:'Katalog penyedia terlalu besar untuk diperiksa. Kunci tetap tersimpan.',
  KEY_CHECK_UNAVAILABLE:'Koneksi belum dapat diperiksa. Coba Periksa Koneksi lagi nanti; status kunci belum terverifikasi.',
  KEY_CHECK_REDIRECT_REFUSED:'Alamat pemeriksaan dialihkan. Periksa pengaturan penyedia; kunci tidak dikirim ke alamat lain.'
 };
 return messages[code]||'Status belum dapat dipastikan. Muat ulang daftar kunci sebelum mencoba lagi. Jangan kirim ulang kunci secara berulang.';
}
function keyConnectionMessage(result){
 if(result.state==='connected'){
  const matched=(result.matchingVideoModels||[]).length;
  const images=(result.catalogImageModels||[]).length;
  return videoText(`Katalog terbaca: ${matched} profil Video cocok · ${images} model Gambar terdeteksi. Ini bukan izin Generate.`,`Catalog read: ${matched} matching Video profiles · ${images} Image models detected. This does not enable generation.`);
 }
 if(result.state==='rejected')return 'Kunci ditolak atau izin katalog tidak tersedia. Periksa akun dan izin kunci di penyedia, lalu Periksa Koneksi kembali. Tidak ada generate yang dijalankan.';
 if(result.state==='rate_limited')return 'Penyedia membatasi pemeriksaan. Tunggu sebelum Periksa Koneksi lagi. Tidak ada generate yang dijalankan.';
 return 'Koneksi belum terverifikasi. Periksa akun dan coba Periksa Koneksi lagi nanti. Tidak ada generate yang dijalankan.';
}
// CP-012: Two independent encrypted key groups, with provider-aware dry-run routing.
let keyPoolData=null;
// Router B Fase 1 (B.3 butir 1): hasil Periksa Koneksi tampil di kartu key.
// #pool-message tetap sebagai ringkasan singkat; daftar model lengkap pindah
// ke <details> di kartu itu supaya tidak memenuhi layar.
function keyCheckNote(card,result,key){
 card.querySelector('.key-catalog-candidates')?.remove();card.querySelector('.key-check-note')?.remove();card.querySelector('.key-image-note')?.remove();card.querySelector('.key-check-details')?.remove();
 const note=document.createElement('small');note.className='key-check-note';
 if(result.state==='connected'){
  const matched=(result.matchingVideoModels||[]).length;
  note.textContent=`Periksa Koneksi: terhubung \u00b7 ${result.modelCount} model \u00b7 Cocok profil video: ${matched}`;
  card.append(note);
  const images=result.catalogImageModels||[];
  const line=document.createElement('p');line.className='key-image-note';
  line.textContent=images.length?videoText('Gambar terdeteksi (katalog): '+images.join(', '),'Images detected (catalog): '+images.join(', ')):videoText('Belum ada model Gambar yang dikenali di katalog ini.','No recognized Image model in this catalog.');
  card.append(line);
  const candidates=result.catalogCandidates||[];
  if(candidates.length){const box=document.createElement('div');box.className='key-catalog-candidates';for(const candidate of candidates){const line=document.createElement('p');line.textContent=candidate.id+' — '+candidate.message;box.append(line);}card.append(box);}
  const ids=result.modelIds||[];
  if(ids.length){const d=document.createElement('details');d.className='key-check-details';const s=document.createElement('summary');s.textContent=`Lihat semua model (${ids.length})`;const list=document.createElement('small');list.textContent=ids.join(', ');d.append(s,list);card.append(d);}
 }else{
  note.textContent='Periksa Koneksi: '+(result.message||'belum berhasil. Tidak ada generate yang dijalankan.');
  card.append(note);
 }
}
let keyPoolLoadPromise=null;
function keyPoolsLoad(){
 if(keyPoolLoadPromise)return keyPoolLoadPromise;
 keyPoolLoadPromise=renderKeyPools().finally(()=>{keyPoolLoadPromise=null;});
 return keyPoolLoadPromise;
}
async function renderKeyPools(){
 keyPoolData=await api('/api/key-pools');
 const target=$('pool-list');target.replaceChildren();
 const entries=keyPoolData.pools.flatMap(p=>p.keys);
 if(!entries.length){const p=document.createElement('p');p.className='hint';p.textContent='Belum ada kunci. Tambahkan kunci untuk mulai mengatur layanan.';target.append(p);}
 for(const key of entries){
  const card=document.createElement('article');card.className='key-item';
  const info=document.createElement('div');
  const title=document.createElement('strong');title.textContent=key.label;
  const quota=key.dailyLimit===null?'Mengikuti saldo dan batas penyedia':`Sisa lokal: ${key.remaining}/${key.dailyLimit} permintaan`;
  const provName=key.provider==='888api'?'888API':key.provider==='hubmodel'?'Hubmodel':key.provider;
  const sub=document.createElement('small');sub.textContent=`${key.group==='creative'?'Gambar (Foto)':'Video'} · ${provName} · ${quota}`;
  info.append(title,sub);
  const actions=document.createElement('div');actions.className='key-item-actions';
  const pill=document.createElement('span');pill.className='pill subtle';pill.textContent=key.enabled?'Aktif':'Nonaktif';
  const toggle=document.createElement('button');toggle.className='ghost';toggle.type='button';toggle.textContent=key.enabled?'Matikan':'Aktifkan';
  toggle.addEventListener('click',async()=>{try{await api('/api/key-pools/update',{method:'POST',body:{id:key.id,enabled:!key.enabled}});await keyPoolsLoad();await sdRenderLiveJobs();}catch(e){$('pool-message').textContent=e.message;}});
  const remove=document.createElement('button');remove.className='ghost danger';remove.type='button';remove.textContent='Hapus';
  remove.addEventListener('click',async()=>{if(!confirm(`Hapus kunci "${key.label}"?`))return;try{const result=await api(`/api/key-pools/${key.id}`,{method:'DELETE'});
   if(result&&result.deleted===false){const reason=result.reason==='KEY_IN_USE_BY_JOB'?videoText('Tidak bisa dihapus: masih dipakai job '+(result.jobId||'')+'. Selesaikan atau rekonsiliasi job itu dulu.','Cannot delete: still used by job '+(result.jobId||'')+'. Finish or reconcile that job first.'):result.reason==='KEY_NOT_FOUND'?videoText('Kunci sudah tidak ada.','Key no longer exists.'):videoText('Tidak bisa dihapus: gagal menyimpan. Coba lagi.','Cannot delete: save failed. Try again.');
    card.querySelector('.key-delete-note')?.remove();const note=document.createElement('small');note.className='key-delete-note';note.textContent=reason;card.append(note);$('pool-message').textContent=reason;return;}
   $('pool-message').textContent=videoText('Kunci terhapus.','Key deleted.');await keyPoolsLoad();await sdRenderLiveJobs();}catch(e){$('pool-message').textContent=e.message;}});
  if(['hubmodel','888api'].includes(key.provider)){

   const check=document.createElement('button');check.className='ghost';check.type='button';check.textContent='Periksa Koneksi';check.disabled=!key.enabled;
   check.addEventListener('click',async()=>{
    check.disabled=true;$('pool-message').textContent='Memeriksa katalog provider...';
    try{const result=await api('/api/key-pools/test',{method:'POST',body:{keyId:key.id},timeoutMs:18000});
     const summary=keyConnectionMessage(result);
     $('pool-message').textContent=summary;keyCheckNote(card,{...result,message:summary},key);noteProviderCheck(key.provider,result);
    }catch(e){const text=e.message==='REQUEST_TIMEOUT_UNKNOWN'?videoText('Pemeriksaan katalog terlalu lama. Kunci tetap tersimpan.','Catalog check timed out. The key is still saved.'):keyFormError(e.message);$('pool-message').textContent=text;keyCheckNote(card,{state:'error',message:text},key);noteProviderCheck(key.provider,{state:'error'});}
    finally{check.disabled=!key.enabled;await sdRenderLiveJobs().catch(()=>{});}
   });actions.append(check);
  }
  actions.append(pill,toggle,remove);card.append(info,actions);target.append(card);
 }
 keyFormState();window.DramasakuLang?.apply();
 if(typeof teamDashboard!=='function'||!teamDashboard())refreshVideoControl();
}
function keyFormState(){
 const team=typeof teamDashboard==='function'&&teamDashboard();
 if(team)$('pool-group').value='video';
 const groupField=$('pool-group-field');if(groupField)groupField.hidden=!!team;
 const group=$('pool-group').value,providers=$('pool-provider');
 const opt888=providers?.querySelector('option[value="888api"]');
 if(opt888){opt888.disabled=group==='creative';if(group==='creative'&&providers.value==='888api')providers.value='hubmodel';}
 $('pool-advanced').hidden=group==='auto';
 const providerField=$('pool-provider-field');if(providerField)providerField.hidden=group==='auto';
 $('pool-save').textContent='Tambahkan Kunci';
 const ruleTitle=$('pool-rule-title');if(ruleTitle)ruleTitle.textContent='Aturan untuk kelompok '+$('pool-group').selectedOptions[0].textContent;
 const policy=keyPoolData?.pools.find(p=>p.id===group);
 if(policy)$('pool-strategy').value=policy.strategy;
}
for(const id of ['pool-group','pool-provider'])$(id).onchange=()=>{keyFormState();$('pool-message').textContent='';$('pool-preview-result').textContent='';};
let keySaveVersion=0;
$('keypool-form').addEventListener('submit',async event=>{
 event.preventDefault();const button=$('pool-save');if(button.disabled)return;
 const version=++keySaveVersion;
 const group=$('pool-group').value,provider=$('pool-provider').value,secret=$('pool-secret').value.trim();
 button.disabled=true;button.textContent='Menyimpan…';$('pool-message').textContent='Menyimpan kunci…';
 let saved=false;
 try{
  const label=$('pool-label').value.trim()||(typeof teamDashboard==='function'&&teamDashboard()?$('pool-provider').selectedOptions[0].textContent:$('pool-group').selectedOptions[0].textContent);
  const dailyLimit=group==='video'&&['hubmodel','888api'].includes(provider)&&!$('pool-advanced').open?null:Number($('pool-limit').value);
  await api('/api/key-pools',{method:'POST',body:{group,provider,label,secret,dailyLimit,priority:Number($('pool-priority').value),enabled:true}});
  saved=true;$('pool-secret').value='';$('pool-label').value='';
  $('pool-message').textContent='Kunci tersimpan. Belum terverifikasi; klik Periksa Koneksi pada kartu kunci.';
 }catch(e){$('pool-message').textContent=keyFormError(e.message);}
 finally{button.disabled=false;button.textContent='Tambahkan Kunci';}
 if(saved){
  try{await keyPoolsLoad();}
  catch{if(version===keySaveVersion)$('pool-message').textContent='Kunci tersimpan, tetapi panel belum diperbarui. Muat ulang daftar kunci lalu klik Periksa Koneksi; jangan tambahkan ulang.';}
 }
});
$('pool-policy-save').addEventListener('click',async()=>{
 try{await api('/api/key-pools/policy',{method:'POST',body:{group:$('pool-group').value,strategy:$('pool-strategy').value}});
 $('pool-preview-result').textContent='Aturan pemilihan kunci berhasil disimpan.';await keyPoolsLoad();
 }catch(e){$('pool-preview-result').textContent=e.message;}
});
$('pool-check').addEventListener('click',async()=>{
 try{const data=await api('/api/key-pools/preview',{method:'POST',body:{group:$('pool-group').value,provider:$('pool-provider').value}});
 $('pool-preview-result').textContent=data.selected?`Pilihan: ${data.selected.label} (${data.selected.dailyLimit===null?'mengikuti batas penyedia':data.selected.remaining+' permintaan lokal tersisa'}). Ini hanya simulasi.`:'Belum ada kunci aktif dengan kuota lokal untuk penyedia tersebut.';
 }catch(e){$('pool-preview-result').textContent=e.message;}
});
$('pool-reload').addEventListener('click',()=>keyPoolsLoad().catch(e=>{$('pool-message').textContent=e.message;}));

$('sd-import-button').addEventListener('click',async()=>{
 const button=$('sd-import-button'),providerTaskId=$('sd-import-task').value.trim(),keyId=$('sd-import-account').value;
 if(!providerTaskId){sdText('sd-import-status','Isi Task ID.');return;}
 button.disabled=true;
 try{
  const res=await api('/api/video/import',{method:'POST',body:{providerTaskId,keyId}});
  sdPollCount=0;sdPollFailures=0;
  sdText('sd-import-status',res.job.status==='ready'?'Video berhasil diambil.':res.job.status==='download_pending'?'Video tersedia, tetapi unduhannya perlu diperiksa.':'Video ditemukan. Menunggu hasil...');
  await sdRenderLiveJobs();
 }catch(e){sdText('sd-import-status',`Gagal mengambil video: ${sdLiveError(e.message)}`);}
 finally{button.disabled=false;}
});
let controlSnapshot;
// Tugas 3: stempel waktu snapshot terakhir — "tidak ada job" bisa
// dibedakan dari data basi. Diisi loadVideoControl() setiap kali snapshot
// berhasil dimuat.
let controlSnapshotLoadedAt=null;
// Tugas 3: refresh snapshot + kartu provider. Satu promise yang sama
// dipakai semua pemanggil yang bersamaan (guard R2: jangan tumpuk
// refresh — pemanggil kedua menunggu refresh yang sedang berjalan,
// bukan memulai yang baru).
let controlRefreshPromise=null;
function refreshVideoControl(){
 if(controlRefreshPromise)return controlRefreshPromise;
 controlRefreshPromise=(async()=>{try{await loadVideoControl();await refreshProviderCards();}catch{/* best-effort: pesan error sudah di tempatnya */}finally{controlRefreshPromise=null;}})();
 return controlRefreshPromise;
}
// Jembatan untuk credits.js (IIFE terpisah): banner "Buka rekonsiliasi"
// di Pengelolaan Kredit memanggil refresh ini sebelum scroll.
window.dramasakuVideoControl={refresh:refreshVideoControl};
// Tugas 3: jam "HH:MM:SS" dari stempel snapshot (angka saja, tanpa tanggal).
function controlLoadedTime(){
 if(!controlSnapshotLoadedAt)return null;
 const t=controlSnapshotLoadedAt;
 return [t.getHours(),t.getMinutes(),t.getSeconds()].map(n=>String(n).padStart(2,'0')).join(':');
}
// Tugas 3: teks stempel lengkap (videoText: bahasa mengikuti UI saat ini).
// Sengaja videoText, bukan pasangan i18n — teksnya mengandung jam yang
// berubah tiap muat (aturan Tugas 6: teks dinamis tidak masuk pairs).
function controlLoadedStampText(){
 const time=controlLoadedTime();
 if(!time)return null;
 return videoText(`Data per ${time} — klik Muat ulang untuk memperbarui`,`Data as of ${time} — click Reload to refresh`);
}
// Router B Fase 2: kartu per provider (di dalam #video-central, bukan halaman
// baru — keputusan B3). Hasil Periksa Koneksi terakhir per provider disimpan
// di window (hanya ringkasan katalog: state/jumlah/model — tanpa nilai key)
// supaya kartu bisa menampilkan model yang cocok tanpa memanggil ulang
// endpoint test (ada cooldown 30 detik per key).
let providerCardsModule=null;
let providerCardCache=[];
window.dramasakuProviderChecks=window.dramasakuProviderChecks||{};
function noteProviderCheck(provider,result){
 if(!provider||!result)return;
 window.dramasakuProviderChecks[provider]={state:result.state,modelCount:result.modelCount,matchingVideoModels:result.matchingVideoModels,modelIds:result.modelIds};
}
let videoControlLoadPromise=null;
function loadVideoControl(){
 if(videoControlLoadPromise)return videoControlLoadPromise;
 videoControlLoadPromise=loadVideoControlSnapshot().finally(()=>{videoControlLoadPromise=null;});
 return videoControlLoadPromise;
}
async function loadVideoControlSnapshot() {
  if(typeof teamDashboard==='function'&&teamDashboard())return;
  // Router B Fase 1 (B1): sisa anggaran tampil-saja dari lot — sinkronkan dulu
  // supaya angka yang tampil tidak basi. Best-effort: kalau sinkron gagal,
  // tampilkan nilai tersimpan seperti sebelumnya.
  try{await api("/api/credits/sync-route-credit",{method:"POST",body:{}});}catch{}
  controlSnapshot = await api("/api/video-control");
  controlSnapshotLoadedAt = new Date();
  $("video-central").hidden = !controlSnapshot.managed;
  if (!controlSnapshot.managed) return;
  const options = controlSnapshot.routes.map((r) => ({
    id: r.id,
    label: r.label,
  }));
  sdOptions("route-id", options);
  sdOptions("route-manual", options, controlSnapshot.manual);
  $("route-mode").value = controlSnapshot.mode;
  paintRoute();
  const jobs = $("route-jobs");
  jobs.replaceChildren();
  for (const j of controlSnapshot.jobs || []) {
    const row = internalNode("article");
    row.append(
      internalNode(
        "strong",
        (accounts.find((a) => a.id === j.ownerId)?.label ?? j.ownerId) +
          " · " +
          j.model,
      ),
      videoProgress(j),
    );
    if (j.status === "ready") {
      const link = internalNode("a", videoText("Unduh", "Download"));
      link.href = "/api/video/jobs/" + j.id + "/media?download=1";
      row.append(link);
    }
    jobs.append(row);
  }

  const recovery = $("route-recovery");
  recovery.replaceChildren();
  // Tugas 3: stempel waktu data — "tidak ada job" bisa dibedakan dari
  // data basi; bila kosong, tulis eksplisit (bukan seksi kosong).
  const stampText=controlLoadedStampText();
  if(stampText)recovery.append(internalNode("small",stampText));
  if ((controlSnapshot.unknown || []).length) {
    recovery.append(
      internalNode(
        "small",
        videoText(
          "Konfirmasi status job yang pengirimannya belum jelas — bukan verifikasi biaya.",
          "Confirm the status of jobs with unclear submission — not cost verification."
        )
      )
    );
  }
  else {
    const time=controlLoadedTime();
    recovery.append(
      internalNode(
        "small",
        videoText(
          `Tidak ada job yang pengirimannya belum jelas (data per ${time}).`,
          `No jobs with unclear submission (data as of ${time}).`,
        ),
      ),
    );
  }
  for (const j of controlSnapshot.unknown) {
    const label = document.createElement("label");
    label.textContent = j.id;
    const task = document.createElement("input");
    task.placeholder = "Task ID";
    label.append(task);
    recovery.append(label);
    for (const [outcome, caption] of [
      ["found", videoText("Tautkan task yang ditemukan", "Link existing task")],
      [
        "confirmed_not_created",
        videoText(
          "Konfirmasi tidak dibuat dan tidak ditagih",
          "Confirm never created or billed",
        ),
      ],
    ]) {
      recovery.append(
        internalButton(caption, async () => {
          if (!confirm(caption + "?")) return;
          try {
            await api("/api/video-control/reconcile", {
              method: "POST",
              body: { id: j.id, outcome, providerTaskId: task.value.trim() },
            });
            await loadVideoControl();
            await refreshProviderCards();
          } catch (e) {
            $("route-message").textContent = videoMessage(e.message);
          }
        }),
      );
    }
  }
}
// Router B Fase 2 — glue kartu provider.
function openLotFormFor(provider){
 // Dipakai tombol "Tambah saldo provider" (Fase 1) dan kartu/strip Fase 2:
 // membuka form Sync Deposit yang SAMA dengan provider sudah terisi.
 window.dramasakuPendingLotProvider=provider;
 location.hash="#credit-admin";
 const details=document.getElementById("lot-details");
 if(details)details.open=true;
 const sel=document.querySelector('#lot-form [name="provider"]');
 if(sel&&[...sel.options].some((o)=>o.value===provider))sel.value=provider;
}
function goCreditAdmin(){
 // credits.js management() mengonsumsi window.dramasakuProviderCardAction saat
 // Pengelolaan Kredit dimuat; bila sudah di sana, muat ulang langsung.
 if(location.hash==="#credit-admin")window.dramasakuCredits?.refresh?.();
 else location.hash="#credit-admin";
}
async function checkProviderConnection(provider){
 // Periksa Koneksi dari kartu/strip: memakai endpoint test yang sama dengan
 // tombol di kartu key (Fase 1), hasilnya dicatat untuk kartu provider.
 const card=providerCardCache.find((c)=>c.id===provider);
 const keyId=card?.checkKeyId??keyPoolData?.pools.flatMap((x)=>x.keys).find((k)=>k.provider===provider&&k.enabled)?.id;
 if(!keyId){$("pool-message").textContent="Tidak ada kunci aktif untuk provider ini.";return;}
 $("pool-message").textContent="Memeriksa katalog provider...";
 try{
  const result=await api("/api/key-pools/test",{method:"POST",body:{keyId},timeoutMs:18000});
  noteProviderCheck(provider,result);
  $("pool-message").textContent=keyConnectionMessage(result);
 }catch(e){
  $("pool-message").textContent=keyFormError(e.message);
  noteProviderCheck(provider,{state:"error"});
 }
 await refreshProviderCards();
}
// Routing per-key (§5.3): body simpan untuk kartu provider — nilainya
// diambil dari snapshot tersimpan (bukan dari form, yang mungkin sedang
// menampilkan provider lain), ditambah peta model yang diubah.
function routeBodyFromSnapshot(provider, modelsOverride) {
  const route = controlSnapshot.routes.find((x) => x.id === provider);
  if (!route) return null;
  return {
    revision: controlSnapshot.revision,
    provider,
    mode: controlSnapshot.mode,
    manual: controlSnapshot.manual,
    enabled: route.enabled,
    autoApprove: route.autoApprove === true,
    limit: route.limit,
    priority: route.priority,
    quote: route.quote,
    credit: route.credit ?? null,
    ...(modelsOverride !== undefined ? { models: modelsOverride } : {}),
  };
}
async function refreshProviderCards(){
 if(typeof teamDashboard==='function'&&teamDashboard())return;
 const root=$("provider-cards");
 if(!root||!controlSnapshot)return;
 try{
  if(!providerCardsModule)providerCardsModule=await import("/provider-cards.mjs");
  const pools=keyPoolData??await api("/api/key-pools").catch(()=>null);
  const [lotsRes,adminRes]=await Promise.all([api("/api/credits/lots").catch(()=>null),api("/api/credits/admin").catch(()=>null)]);
  const keys=pools?pools.pools.flatMap((x)=>x.keys):[];
  const cards=providerCardsModule.buildProviderCards({routes:controlSnapshot.routes,mode:controlSnapshot.mode,manual:controlSnapshot.manual,keys,lots:lotsRes?.lots||[],usage:adminRes?.usage||[],requests:adminRes?.requests||[],unknown:controlSnapshot.unknown||[],jobs:controlSnapshot.jobs||[],checks:window.dramasakuProviderChecks||{},loadedAtText:controlLoadedStampText()});
  providerCardCache=cards;
  providerCardsModule.renderProviderCards(root,cards,{
   onCheck:(card)=>checkProviderConnection(card.id),
   onSelectRoute:(id)=>{$("route-id").value=id;paintRoute();},
   onToggleModel:async (card,modelId,enabled)=>{
    try{
     const models={};
     for(const m of card.routeModels||[])models[m.id]={enabled:m.id===modelId?enabled:m.enabled!==false};
     const body=routeBodyFromSnapshot(card.id,models);
     if(!body)return;
     await api("/api/video-control",{method:"POST",body});
     await loadVideoControl();
     await refreshProviderCards();
     await sdRenderLiveJobs();
     $("route-message").textContent=videoText("Pengaturan model tersimpan.","Model settings saved.");
    }catch(e){$("route-message").textContent=videoMessage(e.message);}
   },
   onAddLot:(id)=>openLotFormFor(id),
   onAcc:(id)=>{window.dramasakuProviderCardAction={provider:id,task:"acc"};goCreditAdmin();},
   onSettle:(id)=>{window.dramasakuProviderCardAction={provider:id,task:"settle"};goCreditAdmin();},
   onOpenRecovery:async()=>{await refreshVideoControl();$("route-recovery").scrollIntoView();},
  });
  providerCardsModule.updateProviderTaskStrip($("provider-tasks"),cards.find((c)=>c.id===$("route-id").value)||null);
  const msg=$("provider-cards-message");if(msg)msg.textContent="";
 }catch(e){
  const msg=$("provider-cards-message");
  if(msg)msg.textContent="Kartu provider belum dapat dimuat: "+(e?.message||e);
 }
}
function paintRoute() {
  const r = controlSnapshot.routes.find((x) => x.id === $("route-id").value);
  $("route-enabled").checked = r.enabled;
  $("route-enabled").disabled = !r.contractReady;
  // Auto-approve (Mode Go-Live): sakelar per-route, default MATI.
  $("route-auto-approve").checked = r.autoApprove === true;
  for (const key of ["limit", "priority", "quote", "credit"])
    $("route-" + key).value = r[key] ?? "";
  $("route-message").textContent = r.contractReady
    ? r.enabled
      ? videoText("Aktif", "Enabled")
      : videoText("Nonaktif", "Disabled")
    : videoMessage("VIDEO_CONTRACT_PENDING") + " · " + r.catalogModel;
  // Routing per-key (§5.3): sakelar On/Off per model provider ini.
  const modelsBox = $("route-models");
  if (modelsBox) {
    modelsBox.replaceChildren();
    const title = document.createElement("strong");
    title.textContent = videoText("Model provider ini", "Models for this provider");
    modelsBox.append(title);
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.textContent = videoText(
      "Matikan model yang tidak dipakai. Model yang mati tidak muncul di Studio dan tidak dipakai generate. Model yang tidak ada di katalog live key tidak akan tampil, walau sakelarnya nyala.",
      "Turn off models you don't use. Off models don't appear in the Studio and are never used for generation. Models missing from the key's live catalog won't appear even when switched on.",
    );
    modelsBox.append(hint);
    for (const m of r.modelList || []) {
      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = m.enabled !== false;
      box.dataset.modelId = m.id;
      label.append(
        box,
        document.createTextNode(
          " " + m.label + " · " + (m.resolutions || []).join(" / ") + " · " + (m.minDuration ?? "?") + "–" + (m.maxDuration ?? "?") + " dtk",
        ),
      );
      modelsBox.append(label);
    }
  }
  // Router B Fase 1 (B2): banner "butuh rekonsiliasi" di kartu provider yang
  // bersangkutan. Aksi tetap di #route-recovery (di bawah, di halaman ini).
  const banner = $("route-reconcile-banner");
  const stuck = (controlSnapshot.unknown || []).filter((j) => j.provider === r.id);
  banner.hidden = !stuck.length;
  if (stuck.length) {
    banner.replaceChildren();
    const text = document.createElement("small");
    text.textContent = videoText(
      `${stuck.length} job provider ini pengirimannya belum jelas \u2014 rekonsiliasi di bawah, bukan verifikasi biaya.`,
      `${stuck.length} job(s) from this provider have unclear submission \u2014 reconcile below, not cost verification.`,
    );
    const open = document.createElement("button");
    open.type = "button";open.className = "ghost";
    open.textContent = videoText("Buka rekonsiliasi", "Open reconciliation");
    open.onclick = async () => { await refreshVideoControl(); $("route-recovery").scrollIntoView(); };
    banner.append(text, open);
  }
  // Router B Fase 2: strip Tugas admin mengikuti provider yang dipilih.
  if(providerCardsModule){
   const card=providerCardCache.find((c)=>c.id===r.id);
   providerCardsModule.updateProviderTaskStrip($("provider-tasks"),card||null);
  }
}
$("route-id").onchange = paintRoute;
$("route-refresh").onclick = () =>
  loadVideoControl()
    .then(() => refreshProviderCards())
    .catch((e) => sdText("route-message", videoMessage(e.message)));
$("route-sync").onclick = async () => {
  try {
    const res = await api("/api/credits/sync-route-credit", { method: "POST", body: {} });
    await loadVideoControl();
    sdText(
      "route-message",
      res.failed && res.failed.length
        ? videoText(
            "Sinkronisasi sebagian gagal (" + res.failed.join(", ") + ") \u2014 cek log konsol.",
            "Sync partially failed (" + res.failed.join(", ") + ") \u2014 check console log.",
          )
        : videoText("Sisa anggaran disinkronkan dari lot.", "Remaining budget synced from lots."),
    );
  } catch (e) {
    sdText("route-message", videoMessage(e.message));
  }
};
$("route-add-lot").onclick = () => {
 openLotFormFor($("route-id").value);
};
$("route-form").onsubmit = async (event) => {
  event.preventDefault();
  const numeric = (id) => ($(id).value === "" ? null : Number($(id).value));
  const body = {
    revision: controlSnapshot.revision,
    provider: $("route-id").value,
    mode: $("route-mode").value,
    manual: $("route-manual").value,
    enabled: $("route-enabled").checked,
    autoApprove: $("route-auto-approve").checked,
  };
  for (const key of ["limit", "priority", "quote"])
    body[key] = numeric("route-" + key);
  // Router B Fase 1 (B1): sisa anggaran tampil-saja — nilainya tidak dibaca
  // dari input (readonly) dan tidak bisa diubah dari form ini.
  body.credit = controlSnapshot.routes.find((x) => x.id === $("route-id").value)?.credit ?? null;
  // Routing per-key (§5.3): sakelar On/Off per model. Hanya kirim bila
  // daftar model benar-benar ter-render — kalau tidak, pertahankan yang
  // tersimpan (jangan menimpa sakelar yang sudah diatur admin).
  const modelBoxes = [...document.querySelectorAll("#route-models input[type=checkbox]")];
  if (modelBoxes.length) {
    body.models = {};
    for (const box of modelBoxes)
      if (box.dataset.modelId) body.models[box.dataset.modelId] = { enabled: box.checked };
  }
  try {
    await api("/api/video-control", { method: "POST", body });
    await loadVideoControl();
    await sdRenderLiveJobs();
    $("route-message").textContent = videoText(
      "Pengaturan tersimpan.",
      "Settings saved.",
    );
  } catch (e) {
    $("route-message").textContent = videoMessage(e.message);
  }
};
// Router B Fase 2 — strip "Tugas admin": 6 langkah terpandu untuk provider
// yang dipilih di dropdown Pengaturan provider. Setiap langkah hanya membuka
// form yang relevan dengan isian terisi dari konteks; tidak ada aksi yang
// dieksekusi dari strip ini (ACC/settle tetap diisi lalu dikirim manual di
// Pengelolaan Kredit; reconcile tetap di #route-recovery).
for(const [id,task] of [["task-add-key","add-key"],["task-check","check"],["task-add-lot","add-lot"],["task-acc","acc"],["task-reconcile","reconcile"],["task-settle","settle"]]){
 const b=$(id);if(!b)continue;
 b.addEventListener("click",async()=>{
  const provider=$("route-id").value;
  if(task==="add-key"){
   location.hash="#credentials";
   $("pool-group").value="video";
   if([...$("pool-provider").options].some((o)=>o.value===provider))$("pool-provider").value=provider;
   keyFormState();$("keypool-form").scrollIntoView();$("pool-secret").focus();
  }
  else if(task==="check")checkProviderConnection(provider);
  else if(task==="add-lot")openLotFormFor(provider);
  else if(task==="acc"){window.dramasakuProviderCardAction={provider,task:"acc"};goCreditAdmin();}
  else if(task==="settle"){window.dramasakuProviderCardAction={provider,task:"settle"};goCreditAdmin();}
  else if(task==="reconcile"){await refreshVideoControl();$("route-recovery").scrollIntoView();}
 });
}
// Tugas 3: pindah ke halaman Provider & Kredit memuat ulang snapshot —
// menutup semua jalur masuk sekaligus (tombol apa pun tidak lagi
// mengandalkan data saat login). Guard in-flight ada di refreshVideoControl.
window.addEventListener("hashchange",()=>{
 if(location.hash==="#provider-credit")refreshVideoControl();
});
