(() => {
 const labels={
  HUBMODEL_CATALOG_CHECK_REQUIRED:'Cek koneksi key provider untuk memastikan model video muncul di katalog.',
  HUBMODEL_MEDIA_HOSTS_UNCONFIGURED:'Host unduhan hasil provider belum diverifikasi.',
  SIGNED_MEDIA_ORIGIN_NOT_SEPARATED:'Alamat referensi bertanda tangan belum dipisahkan dari dashboard.',
  HUBMODEL_WALLET_UNVERIFIED:'Sumber resmi saldo CNY belum terverifikasi.',
  HUBMODEL_PRICING_CONTRACT_PENDING:'Aturan harga untuk request berbayar belum terverifikasi.',
  HUBMODEL_DEBIT_CONTRACT_UNVERIFIED:'Debit aktual belum bisa dicocokkan ke Task ID.',
  PILOT_BUDGET_REQUIRED:'Isi alokasi saldo yang mencukupi untuk provider terpilih.',
  PILOT_PREVIOUS_RECEIPT_PENDING:'Satu job belum dicocokkan dengan debit provider. Jangan Generate ulang.',
  OWNER_CANARY_APPROVAL_PENDING:'Persetujuan untuk satu tes berbayar belum diberikan.',
 };
 const receiptLabels={charged:'Debit terverifikasi',refunded:'Refund penuh terverifikasi',no_charge:'Tanpa debit terverifikasi',legacy_unclassified:'Pencocokan lama'};
 let pending=null;
 const walletMessage=document.getElementById('team-wallet-status');
 const toggle=document.getElementById('team-paid-switch');
 const status=document.getElementById('team-paid-status');
 const list=document.getElementById('team-paid-blockers');
 const forms=document.getElementById('team-paid-forms');
 const receipt=document.getElementById('team-paid-receipt');
 const notice=document.getElementById('team-paid-notice');
 let current=null,latestModelsData=null,latestBudgetsData=null;

 const t=(id,en)=>typeof videoText==='function'?videoText(id,en):id;
 const fmtRp=(n)=>'Rp'+Math.round(Number(n)||0).toLocaleString('id-ID');
 const fmtCny=(s)=>'¥'+String(s||'0.00').replace('.',',');

 function renderAdminSummary(){
  const hubEl=document.getElementById('admin-summary-hubmodel');
  const a888El=document.getElementById('admin-summary-888api');
  const paidEl=document.getElementById('admin-summary-paid');
  if(!hubEl&&!a888El&&!paidEl)return;
  const routes=Array.isArray(latestModelsData?.routes)?latestModelsData.routes:[];
  const rHub=routes.find(r=>r.provider==='hubmodel')||null;
  const r888=routes.find(r=>r.provider==='888api')||null;
  const bHub=latestBudgetsData?.providers?.hubmodel||null;
  const b888=latestBudgetsData?.providers?.['888api']||null;
  if(hubEl){
   const st=hubEl.querySelector('strong'),sm=hubEl.querySelector('small');
   if(st)st.textContent=!rHub?'Memuat…':!rHub.keyConfigured?'Belum ada kunci aktif':`${rHub.readyCount}/${(rHub.models||[]).length} ${t('model siap di katalog','models available')}`;
   if(sm)sm.textContent=`${t('Saldo','Balance')}: ${bHub?.configured?fmtRp(bHub.remainingIdr):t('Belum diatur','Not configured')} · Route 3, Seedance S, HT 2.5`;
  }
  if(a888El){
   const st=a888El.querySelector('strong'),sm=a888El.querySelector('small');
   if(st)st.textContent=!r888?'Memuat…':!r888.keyConfigured?'Belum ada kunci aktif':`${r888.readyCount}/${(r888.models||[]).length} ${t('model siap di katalog','models available')}`;
   if(sm)sm.textContent=`${t('Saldo','Balance')}: ${b888?.configured?fmtRp(b888.remainingIdr):t('Belum diatur','Not configured')} · HappyWan-720p & Seedance 720p JM`;
  }
  if(paidEl){
   const st=paidEl.querySelector('strong'),sm=paidEl.querySelector('small');
   const paidOn=Boolean(latestModelsData?.paidCallsEnabled||current?.enabled);
   if(st)st.textContent=paidOn?'AKTIF':'BELUM TERSEDIA';
   if(sm)sm.textContent=paidOn?'Pengiriman berbayar aktif dengan konfirmasi biaya.':'Tim masih bisa menyiapkan video dan melihat estimasi biaya.';
  }
 }

 function renderAdminBudgets(data){
  if(!data)return;
  latestBudgetsData=data;
  const hubCard=document.getElementById('admin-budget-hubmodel');
  const a888Card=document.getElementById('admin-budget-888api');
  const histEl=document.getElementById('admin-budget-history');
  const formEl=document.getElementById('admin-budget-form');
  if(formEl)formEl.hidden=!data.canEdit;
  for(const [prov,el,sub] of [['hubmodel',hubCard,'Video & Gambar Hubmodel'],['888api',a888Card,'HappyWan-720p & Seedance 720p JM (terpisah)']]){
   if(!el)continue;
   const ps=data.providers?.[prov];
   const strong=el.querySelector('strong');
   const small=el.querySelector('small');
   if(ps?.configured){
    if(strong)strong.textContent=`${fmtRp(ps.remainingIdr)} (≈ ${fmtCny(ps.remainingCny)})`;
    if(small)small.textContent=`Alokasi ${fmtRp(ps.allocatedIdr)}${ps.correctionIdr?` · Penyesuaian ${ps.correctionIdr>0?'+':''}${fmtRp(ps.correctionIdr)}`:''}${ps.spentIdr?` · Terpakai ${fmtRp(ps.spentIdr)}`:''}`;
   }else{
    if(strong)strong.textContent='Belum diatur';
    if(small)small.textContent=sub;
   }
  }
  if(histEl){
   histEl.replaceChildren();
   const rows=Array.isArray(data.history)?data.history:[];
   if(!rows.length){
    const p=document.createElement('p');p.className='hint';p.textContent='Belum ada histori saldo.';histEl.append(p);
   }else{
    const kindLabels={allocation:'Alokasi',correction:'Penyesuaian',usage:'Pemakaian',refund:'Refund'};
    for(const item of rows.slice(0,30)){
     const row=document.createElement('div');row.className='activity-item';
     const provLabel=item.provider==='888api'?'888API':'Hubmodel';
     const sign=item.deltaIdr>0?'+':'';
     const left=document.createElement('span');
     left.textContent=`${provLabel} · ${kindLabels[item.kind]||item.kind} ${sign}${fmtRp(item.deltaIdr)} — ${item.reason||'-'}`;
     const right=document.createElement('small');
     right.textContent=item.at?new Date(item.at).toLocaleString('id-ID'):'';
     row.append(left,right);
     histEl.append(row);
    }
   }
  }
  renderAdminSummary();
 }

 async function refreshAdminBudgets(){
  try{
   const data=await api('/api/team-budget');
   renderAdminBudgets(data);
   if(typeof renderTeamBudget==='function')renderTeamBudget(data);
  }catch{/* non-blocking */}
 }

 function renderAdminModels(data){
  latestModelsData=data||null;
  const box=document.getElementById('admin-model-controls');
  const msg=document.getElementById('admin-models-status');
  if(!box)return;
  box.replaceChildren();
  const routes=Array.isArray(data?.routes)?data.routes:[];
  if(!routes.length){
   const p=document.createElement('p');p.className='hint';p.textContent='Belum ada model terdaftar.';box.append(p);
   renderAdminSummary();
   return;
  }
  const stateLabels={
   ready:'Siap di katalog kunci',
   disabled_by_admin:'Ada di katalog · dinonaktifkan Admin',
   no_key:'Belum siap · belum ada kunci',
   key_not_checked:'Belum siap · cek koneksi kunci',
   not_in_key_catalog:'Belum siap · tidak ada di katalog kunci',
  };
  for(const route of routes){
   const provLabel=route.provider==='888api'?'888API':'Hubmodel';
   const group=document.createElement('div');group.className='admin-model-group';
   const head=document.createElement('div');head.className='admin-model-head';
   const title=document.createElement('strong');
   title.textContent=route.provider==='888api'?'888API':'Hubmodel';
   const keyBadge=document.createElement('span');
   keyBadge.className='admin-model-state '+(route.keyConfigured&&route.matchedCount>0?'is-ready':'is-unready');
   keyBadge.textContent=!route.keyConfigured
    ?`${t('Belum ada kunci aktif','No active key')}: ${provLabel}`
    :!route.keyChecked
     ?`${provLabel}: ${t('kunci belum diperiksa','key not checked')}`
     :`${provLabel} · ${route.matchedCount}/${(route.models||[]).length} ${t('model tersedia','models available')}`;
   head.append(title,keyBadge);
   group.append(head);
   for(const m of route.models||[]){
    const row=document.createElement('div');row.className='admin-model-row';
    const label=document.createElement('label');label.className='admin-model-toggle';
    const cb=document.createElement('input');cb.type='checkbox';cb.checked=m.enabled!==false;cb.disabled=!data.canEdit;
    cb.addEventListener('change',async()=>{
     cb.disabled=true;
     if(msg)msg.textContent='Menyimpan preferensi model…';
     try{
      const updated=await api('/api/admin/models',{method:'POST',body:{provider:route.provider,model:m.id,enabled:cb.checked}});
      renderAdminModels(updated);
      const updatedModel=updated.routes?.find(r=>r.provider===route.provider)?.models?.find(x=>x.id===m.id);
      const readyNote=updatedModel&&!updatedModel.catalogReady?' (Katalog kunci belum siap)':'';
      if(msg)msg.textContent=`Preferensi ${m.label} (${provLabel}): ${cb.checked?'diizinkan Admin':'dinonaktifkan Admin'}.${readyNote}`;
      if(typeof sdRenderLiveJobs==='function')await sdRenderLiveJobs();
     }catch(err){
      cb.checked=!cb.checked;
      if(msg)msg.textContent='Gagal menyimpan: '+(err.message||'ERROR');
     }finally{cb.disabled=!data.canEdit;}
    });
    const text=document.createElement('span');
    text.textContent=` ${m.label} (${(m.resolutions||['720p']).join('/')}, ${m.minDuration}–${m.maxDuration} ${t('dtk','s')}, ${t('maks','up to')} ${m.maxImages} ${t('gambar','images')})`;
    label.append(cb,text);
    const meta=document.createElement('div');meta.className='admin-model-meta';
    const pref=document.createElement('span');
    pref.className='admin-model-pref';
    pref.textContent=m.enabled!==false?'Preferensi: Diizinkan':'Preferensi: Dinonaktifkan';
    const readiness=document.createElement('span');
    const stKey=m.readinessState||(m.catalogReady?(m.enabled!==false?'ready':'disabled_by_admin'):'no_key');
    readiness.className='admin-model-state '+(stKey==='ready'?'is-ready':'is-unready');
    readiness.textContent=(stateLabels[stKey]||'Belum siap');
    meta.append(pref,readiness);
    row.append(label,meta);
    group.append(row);
   }
   box.append(group);
  }
  renderAdminSummary();
 }

 async function refreshAdminModels(){
  try{renderAdminModels(await api('/api/admin/models'));}
  catch{/* non-blocking */}
 }

 function render(control){
  current=control;
  forms.hidden=control.configured!==true;
  receipt.hidden=!control.pending;
  const isHt=control.estimateCny==='1.50';
  const pilotLabel=isHt?'HT 2.5 480p, 5 detik':'Seedance S 720p, 5 detik';
  const availRp=Math.round((Number(control.availableCny)||0)*2742).toLocaleString('id-ID');
  const estRp=Math.round((Number(control.estimateCny)||0)*2742).toLocaleString('id-ID');
  document.getElementById('team-paid-budget').textContent=control.configured
    ? `Alokasi tersedia Rp${availRp} (≈ ¥${String(control.availableCny).replace('.',',')}) · ${pilotLabel}: perkiraan Rp${estRp} (≈ ¥${String(control.estimateCny).replace('.',',')})${control.pending?' · ditahan: ¥'+(control.pending.cents/100).toFixed(2):''}${control.receipt?' · '+(receiptLabels[control.receipt.outcome]||'Pencocokan Admin')+': ¥'+control.receipt.actualCny:''}`
    : '';
  toggle.checked=control.enabled===true;
  toggle.disabled=!(control.canEnable||control.enabled);
  const switchLabel=toggle.closest('label');
  if(switchLabel)switchLabel.hidden=control.autoArmed===true;
  status.textContent=control.autoArmed
    ?(control.enabled?'Aktif otomatis · siap generate selama saldo mencukupi':'Terkunci otomatis · cek saldo atau koneksi kunci di bawah')
    :(control.enabled?'Aktif':control.canEnable?'Mati · siap diaktifkan':'Mati · belum dapat diaktifkan');
  list.replaceChildren();
  for(const code of control.blockers||[]){
   const item=document.createElement('li');
   item.textContent=code==='PILOT_BUDGET_REQUIRED'
     ?`Saldo alokasi belum cukup. Minimal Rp${estRp} (≈ ¥${String(control.estimateCny).replace('.',',')}).`
     :(labels[code]||'Syarat server belum terpenuhi.');
   list.append(item);
  }
  renderAdminSummary();
 }

 async function refreshWallet(){
  if(pending)return pending;
  pending=(async()=>{
   const [wallet,control]=await Promise.allSettled([api('/api/hubmodel/wallet'),api('/api/hubmodel/paid-control')]);
   if(wallet.status==='fulfilled'){
    const w=wallet.value;
    walletMessage.textContent=w.state==='verified'&&w.balance!==null?`Dompet Hubmodel: ¥${w.balance} CNY · Diperiksa ${w.checkedAt}`:'Saldo CNY belum terverifikasi · Belum ada sinkronisasi resmi.';
   }else walletMessage.textContent='Saldo belum dapat dikonfirmasi.';
   if(control.status==='fulfilled')render(control.value);
   else{toggle.checked=false;toggle.disabled=true;status.textContent='Status sakelar tidak dapat diperiksa. Muat ulang sebelum melanjutkan.';list.replaceChildren();}
   await Promise.all([refreshAdminBudgets(),refreshAdminModels()]);
  })().finally(()=>{pending=null;});return pending;
 }

 toggle.addEventListener('change',async()=>{
  const enabled=toggle.checked;toggle.disabled=true;
  const isHt=current?.estimateCny==='1.50';
  const msg=isHt?'Buka satu tes HT 2.5 480p, 5 detik? Menyalakan sakelar tidak mengirim job. Perkiraan Rp4.113 (≈ ¥1,50).':'Buka satu tes Seedance S 720p, 5 detik? Menyalakan sakelar tidak mengirim job. Estimasi ¥1,75 bukan batas tagihan provider.';
  try{if(enabled&&!confirm(msg)){render(current);return;}render(await api('/api/hubmodel/paid-control',{method:'POST',body:{enabled}}));await sdRenderLiveJobs({selectAvailableModel:enabled});}
  catch{await refreshWallet();}
 });

 const adminIdrInput=document.getElementById('admin-budget-idr');
 const adminIdrPrev=document.getElementById('admin-budget-idr-preview');
 adminIdrInput?.addEventListener('input',()=>{
  const raw=(adminIdrInput.value||'').trim();
  const neg=raw.startsWith('-');
  const digits=raw.replace(/^[+-]/,'').replace(/[Rp\s.,]/gi,'');
  const n=Number(digits);
  if(!digits||!Number.isFinite(n)||n<=0){if(adminIdrPrev)adminIdrPrev.textContent='';return;}
  if(adminIdrPrev)adminIdrPrev.textContent=`Otomatis: ${neg?'-':''}≈ ¥${(n/2742).toFixed(2).replace('.',',')}`;
 });

 document.getElementById('admin-budget-form')?.addEventListener('submit',async e=>{
  e.preventDefault();
  const form=e.currentTarget,btn=document.getElementById('admin-budget-submit'),msg=document.getElementById('admin-budget-msg');
  if(btn?.disabled)return;
  const body=Object.fromEntries(new FormData(form));
  const endpoint=body.kind==='correction'?'/api/team-budget/adjust':'/api/team-budget/allocate';
  if(btn)btn.disabled=true;
  if(msg)msg.textContent='Menyimpan catatan saldo…';
  try{
   const updated=await api(endpoint,{method:'POST',body:{provider:body.provider,amountIdr:body.amountIdr,reason:body.reason}});
   renderAdminBudgets(updated);
   if(typeof renderTeamBudget==='function')renderTeamBudget(updated);
   form.reset();
   if(adminIdrPrev)adminIdrPrev.textContent='';
   if(msg)msg.textContent=body.kind==='correction'?'Penyesuaian saldo tersimpan dan tercatat di histori.':'Alokasi saldo tersimpan dan tercatat di histori.';
   if(typeof sdRenderLiveJobs==='function')await sdRenderLiveJobs();
   if(typeof videoGatePanel!=='undefined'&&videoGatePanel){videoGatePanel.refreshData();videoGatePanel.refresh(true);}
  }catch(err){
   const hints={ADMIN_REQUIRED:'Hanya Admin yang dapat mengubah saldo.',BUDGET_REASON_REQUIRED:'Alasan wajib diisi (minimal 3 karakter).',BUDGET_AMOUNT_INVALID:'Masukkan nominal rupiah yang valid.'};
   if(msg)msg.textContent=hints[err.message]||('Gagal menyimpan: '+err.message);
  }finally{if(btn)btn.disabled=false;}
 });

 const idrInput=document.getElementById('team-paid-idr');
 const idrPrev=document.getElementById('team-paid-idr-preview');
 idrInput?.addEventListener('input',()=>{
  const raw=(idrInput.value||'').replace(/[Rp\s.,]/gi,'');
  const n=Number(raw);
  if(!raw||!Number.isFinite(n)||n<=0){if(idrPrev)idrPrev.textContent='';return;}
  if(idrPrev)idrPrev.textContent=`Otomatis: ≈ ¥${(n/2742).toFixed(2).replace('.',',')}`;
 });

 for(const [id,path] of [['team-paid-deposit','paid-allocation'],['team-paid-receipt','paid-receipt']]){
  document.getElementById(id)?.addEventListener('submit',async e=>{
   e.preventDefault();
   const form=e.currentTarget,button=form.querySelector('button[type=submit]');
   if(button.disabled)return;
   const body=Object.fromEntries(new FormData(form));
   if(id==='team-paid-deposit'){
    const rawIdr=String(body.amountIdr||'').replace(/[Rp\s.,]/gi,'');
    const n=Number(rawIdr);
    if(rawIdr&&Number.isFinite(n)&&n>0){
     body.amountCny=(n/2742).toFixed(2);
     delete body.amountIdr;
    }
    const cleanRef=String(body.topupRef||'').trim().replace(/[^a-zA-Z0-9._-]+/g,'-');
    body.topupRef=cleanRef.length>=5?cleanRef:`PILOT-${Date.now()}`;
   }
   if(id==='team-paid-receipt'){if(!current?.pending)return;body.jobId=current.pending.id;}
   button.disabled=true;
   try{render(await api('/api/hubmodel/'+path,{method:'POST',body}));notice.textContent='Alokasi tersimpan.';form.reset();if(idrPrev)idrPrev.textContent='';await refreshAdminBudgets();if(typeof sdRenderLiveJobs==='function')await sdRenderLiveJobs();if(typeof videoGatePanel!=='undefined'&&videoGatePanel){videoGatePanel.refreshData();videoGatePanel.refresh(true);}}
   catch(err){notice.textContent='Belum tersimpan: '+err.message+'. Periksa nominal dan referensi.';}
   finally{button.disabled=false;}
  });
 }
 document.getElementById('team-wallet-refresh')?.addEventListener('click',refreshWallet);
 document.getElementById('team-paid-refresh')?.addEventListener('click',refreshWallet);
 document.getElementById('admin-models-refresh')?.addEventListener('click',refreshAdminModels);
 document.addEventListener('dramasaku:language',()=>{
  if(latestModelsData)renderAdminModels(latestModelsData);
  renderAdminSummary();
 });
 const recovery=document.getElementById('team-video-recovery');
 async function refreshRecovery(){
  if(!recovery)return;
  try{
   const {jobs}=await api('/api/admin/video-recovery');
   recovery.replaceChildren();
   recovery.hidden=!jobs.length;
   if(!jobs.length)return;
   const heading=document.createElement('h3');
   heading.textContent=t('Pemulihan pengiriman video','Video submission recovery');recovery.append(heading);
   const help=document.createElement('p');
   help.textContent=t('Cocokkan pekerjaan dengan Task Logs. Saldo yang tidak berubah bukan bukti pekerjaan tidak dibuat.','Match the job against Task Logs. An unchanged balance does not prove the job was not created.');recovery.append(help);
   for(const job of jobs){
    const row=document.createElement('div');row.className='work-row';
    const label=document.createElement('span');label.textContent=job.model+' · '+new Date(job.sentAt).toLocaleString()+' · '+job.id;row.append(label);
    const field=document.createElement('input');field.placeholder=t('Task ID provider atau referensi tiket','Provider Task ID or ticket reference');field.setAttribute('aria-label',field.placeholder);field.maxLength=200;row.append(field);
    const message=document.createElement('small');message.setAttribute('role','status');
    const buttons=[];
    for(const attach of [true,false]){
     const button=document.createElement('button');button.type='button';
     button.textContent=attach?t('Sambungkan Task ID','Attach Task ID'):t('Konfirmasi tidak dibuat','Confirm not created');
     button.addEventListener('click',async()=>{
      const value=field.value.trim();
      if(!value){message.textContent=t('Isi Task ID atau referensi konfirmasi resmi dulu.','Enter the Task ID or provider confirmation reference first.');return;}
      if(!confirm(attach?t('Task ID ini benar milik pekerjaan tersebut?','Does this Task ID belong to this job?'):t('Provider sudah mengonfirmasi pekerjaan ini tidak pernah dibuat? Jangan pilih jika hanya saldo tidak berubah.','Did the provider confirm this job was never created? Do not use this if only the balance is unchanged.')))return;
      buttons.forEach(b=>b.disabled=true);
      try{
       await api('/api/admin/video-recovery',{method:'POST',body:{id:job.id,...(attach?{providerTaskId:value}:{evidenceRef:value})}});
       await refreshRecovery();
       if(typeof sdRenderLiveJobs==='function')await sdRenderLiveJobs();
      }catch{message.textContent=t('Belum tersimpan. Periksa lagi status dan referensi pekerjaan.','Not saved. Recheck the job status and reference.');}
      finally{buttons.forEach(b=>b.disabled=false);}
     });buttons.push(button);row.append(button);
    }
    row.append(message);recovery.append(row);
   }
  }catch{recovery.hidden=true;recovery.replaceChildren();}
 }
 const imageRecoveryBox=document.getElementById('team-image-recovery');
 async function refreshImageRecovery(){
  if(!imageRecoveryBox)return;
  try{
   const {jobs}=await api('/api/admin/image-recovery');
   imageRecoveryBox.replaceChildren();
   imageRecoveryBox.hidden=!jobs.length;
   if(!jobs.length)return;
   const heading=document.createElement('h3');
   heading.textContent=t('Pemulihan pengiriman gambar','Image submission recovery');imageRecoveryBox.append(heading);
   const help=document.createElement('p');
   help.textContent=t('Konfirmasi pekerjaan gambar yang belum jelas setelah memeriksa log provider. Menutup pekerjaan akan melepas hold saldo.','Confirm unclear image jobs after checking provider logs. Closing a job releases its balance hold.');imageRecoveryBox.append(help);
   for(const job of jobs){
    const row=document.createElement('div');row.className='work-row';
    const diagPart=job.submitDiagnostics?.outcome?` · ${job.submitDiagnostics.outcome}${job.submitDiagnostics.httpStatus?' ('+job.submitDiagnostics.httpStatus+')':''}`:'';
    const closedPart=job.autoClosedAt?t(' · hold dilepas otomatis',' · hold auto-released'):'';
    const label=document.createElement('span');
    label.textContent=(job.model||'Studio Gambar')+' · '+new Date(job.submittedAt).toLocaleString()+' · '+job.id+diagPart+closedPart;
    row.append(label);
    const field=document.createElement('input');
    field.placeholder=t('Referensi konfirmasi log provider','Provider log confirmation reference');
    field.setAttribute('aria-label',field.placeholder);field.maxLength=80;row.append(field);
    const message=document.createElement('small');message.setAttribute('role','status');
    const button=document.createElement('button');button.type='button';
    button.textContent=t('Konfirmasi tidak dibuat','Confirm not created');
    button.addEventListener('click',async()=>{
     const value=field.value.trim();
     if(!value){message.textContent=t('Isi referensi konfirmasi log provider dulu (min. 5 karakter).','Enter a provider log confirmation reference first (min. 5 chars).');return;}
     if(!confirm(t('Provider sudah dipastikan tidak membuat gambar ini? Hold saldo akan dilepas.','Confirmed the provider did not create this image? Its balance hold will be released.')))return;
     button.disabled=true;
     try{
      await api('/api/admin/image-recovery',{method:'POST',body:{id:job.id,evidenceRef:value}});
      await Promise.all([refreshImageRecovery(),refreshAdminBudgets()]);
     }catch{message.textContent=t('Belum tersimpan. Periksa format referensi (huruf/angka, min. 5 karakter).','Not saved. Check reference format (letters/numbers, min. 5 chars).');}
     finally{button.disabled=false;}
    });
    row.append(button,message);imageRecoveryBox.append(row);
   }
  }catch{imageRecoveryBox.hidden=true;imageRecoveryBox.replaceChildren();}
 }
 window.dramasakuCredits={session:async session=>{
  if(!session.authenticated||session.role!=='admin'){
   if(recovery){recovery.hidden=true;recovery.replaceChildren();}
   if(imageRecoveryBox){imageRecoveryBox.hidden=true;imageRecoveryBox.replaceChildren();}
   if(session.authenticated)await refreshWallet();return;
  }
  await Promise.all([refreshWallet(),refreshRecovery(),refreshImageRecovery()]);
 },refresh:async()=>{await Promise.all([refreshWallet(),refreshRecovery(),refreshImageRecovery()]);}};
})();

document.getElementById('private-image-profile-form')?.addEventListener('submit',async e=>{
 e.preventDefault();
 const field=document.getElementById('private-image-profile-file');
 const status=document.getElementById('private-image-profile-message');
 const file=field.files?.[0];
 const button=e.currentTarget.querySelector('button');
 if(!file||file.size>240000){status.textContent='Pilih file JSON hingga 240 KB.';return;}
 button.disabled=true;
 try{
  const data=await api('/api/admin/image-profile',{method:'POST',body:JSON.parse(await file.text())});
  status.textContent='Konfigurasi tersimpan untuk '+data.modelCount+' model.';
  field.value='';
 }catch(err){
  status.textContent=err?.message==='IMAGE_JOBS_UNRESOLVED'?'Tunggu semua job Gambar selesai sebelum mengganti konfigurasi.':'Konfigurasi tidak tersimpan. Periksa file dan akses Admin.';
 }finally{button.disabled=false;}
});

document.getElementById('private-image-recovery-form')?.addEventListener('submit',async e=>{
 e.preventDefault();
 const form=e.currentTarget,fields=form.elements,status=document.getElementById('private-image-recovery-message');
 const file=fields.artifact.files?.[0], cost=fields.cost.value.trim().replace(',','.');
 if(!file||file.size>20*1024*1024||!/^\d{1,4}(?:\.\d{1,6})?$/.test(cost)){status.textContent='Periksa PNG asli dan biaya aktual.';return;}
 const button=form.querySelector('button');button.disabled=true;
 try{
  const response=await fetch('/api/admin/image-recovery/'+fields.job.value,{
   method:'POST',headers:{'content-type':'application/octet-stream','x-dramasaku-csrf':csrf,
    'x-image-task-evidence':fields.evidence.value.trim(),'x-image-cost-micros':String(Math.round(Number(cost)*1000000))},
   body:file,
  });
  const result=await response.json();
  if(!response.ok||result.state!=='ready')throw Error(result.error||'IMAGE_ASSET_RECOVERY_PENDING');
  status.textContent='Hasil job lama tersimpan di Aset. Tidak ada render baru.';
  form.reset();
  await window.dramasakuCredits?.refresh?.();
 }catch(err){status.textContent='Pemulihan belum selesai: '+String(err?.message||'IMAGE_ASSET_RECOVERY_PENDING');}
 finally{button.disabled=false;}
});
