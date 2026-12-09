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
 let current=null;

 const fmtRp=(n)=>'Rp'+Math.round(Number(n)||0).toLocaleString('id-ID');
 const fmtCny=(s)=>'¥'+String(s||'0.00').replace('.',',');

 function renderAdminBudgets(data){
  if(!data)return;
  const hubCard=document.getElementById('admin-budget-hubmodel');
  const a888Card=document.getElementById('admin-budget-888api');
  const histEl=document.getElementById('admin-budget-history');
  const formEl=document.getElementById('admin-budget-form');
  if(formEl)formEl.hidden=!data.canEdit;
  for(const [prov,el,sub] of [['hubmodel',hubCard,'Video & Gambar Hubmodel'],['888api',a888Card,'HappyWan-720p (terpisah)']]){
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
 }

 async function refreshAdminBudgets(){
  try{
   const data=await api('/api/team-budget');
   renderAdminBudgets(data);
   if(typeof renderTeamBudget==='function')renderTeamBudget(data);
  }catch{/* non-blocking */}
 }

 function renderAdminModels(data){
  const box=document.getElementById('admin-model-controls');
  const msg=document.getElementById('admin-models-status');
  if(!box)return;
  box.replaceChildren();
  const routes=Array.isArray(data?.routes)?data.routes:[];
  if(!routes.length){
   const p=document.createElement('p');p.className='hint';p.textContent='Belum ada model terdaftar.';box.append(p);return;
  }
  for(const route of routes){
   const group=document.createElement('div');group.className='admin-model-group';
   const title=document.createElement('strong');
   title.textContent=route.provider==='888api'?'888API (Rute terpisah)':'Hubmodel';
   group.append(title);
   for(const m of route.models||[]){
    const label=document.createElement('label');label.className='admin-model-toggle';
    const cb=document.createElement('input');cb.type='checkbox';cb.checked=m.enabled!==false;cb.disabled=!data.canEdit;
    cb.addEventListener('change',async()=>{
     cb.disabled=true;
     if(msg)msg.textContent='Menyimpan pengaturan model…';
     try{
      const updated=await api('/api/admin/models',{method:'POST',body:{provider:route.provider,model:m.id,enabled:cb.checked}});
      renderAdminModels(updated);
      if(msg)msg.textContent=`${m.label} (${route.provider==='888api'?'888API':'Hubmodel'}) ${cb.checked?'diaktifkan':'dinonaktifkan'}.`;
      if(typeof sdRenderLiveJobs==='function')await sdRenderLiveJobs();
     }catch(err){
      cb.checked=!cb.checked;
      if(msg)msg.textContent='Gagal menyimpan: '+(err.message||'ERROR');
     }finally{cb.disabled=!data.canEdit;}
    });
    const text=document.createElement('span');
    text.textContent=` ${m.label} (${(m.resolutions||['720p']).join('/')}, ${m.minDuration}–${m.maxDuration} dtk, maks ${m.maxImages} gambar)`;
    label.append(cb,text);
    group.append(label);
   }
   box.append(group);
  }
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
 window.dramasakuCredits={session:async session=>{if(session.authenticated)await refreshWallet();},refresh:refreshWallet};
})();
