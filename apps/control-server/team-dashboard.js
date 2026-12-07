(() => {
 const labels={
  HUBMODEL_CATALOG_CHECK_REQUIRED:'Cek koneksi key Hubmodel untuk memastikan Seedance S muncul di katalog.',
  HUBMODEL_MEDIA_HOSTS_UNCONFIGURED:'Host unduhan hasil Hubmodel belum diverifikasi.',
  SIGNED_MEDIA_ORIGIN_NOT_SEPARATED:'Alamat referensi bertanda tangan belum dipisahkan dari dashboard.',
  HUBMODEL_WALLET_UNVERIFIED:'Sumber resmi saldo CNY belum terverifikasi.',
  HUBMODEL_PRICING_CONTRACT_PENDING:'Aturan harga untuk request berbayar belum terverifikasi.',
  HUBMODEL_DEBIT_CONTRACT_UNVERIFIED:'Debit aktual belum bisa dicocokkan ke Task ID.',
  PILOT_BUDGET_REQUIRED:'Isi alokasi tes minimal ¥1,75 sesuai dana yang masuk.',
  PILOT_PREVIOUS_RECEIPT_PENDING:'Satu job belum dicocokkan dengan debit Hubmodel. Jangan Generate ulang.',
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
  })().finally(()=>{pending=null;});return pending;
 }
 toggle.addEventListener('change',async()=>{
  const enabled=toggle.checked;toggle.disabled=true;
  const isHt=current?.estimateCny==='1.50';
  const msg=isHt?'Buka satu tes HT 2.5 480p, 5 detik? Menyalakan sakelar tidak mengirim job. Perkiraan Rp4.113 (≈ ¥1,50).':'Buka satu tes Seedance S 720p, 5 detik? Menyalakan sakelar tidak mengirim job. Estimasi ¥1,75 bukan batas tagihan provider.';
  try{if(enabled&&!confirm(msg)){render(current);return;}render(await api('/api/hubmodel/paid-control',{method:'POST',body:{enabled}}));await sdRenderLiveJobs({selectAvailableModel:enabled});}
  catch{await refreshWallet();}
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
  document.getElementById(id).addEventListener('submit',async e=>{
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
   try{render(await api('/api/hubmodel/'+path,{method:'POST',body}));notice.textContent='Alokasi tersimpan.';form.reset();if(idrPrev)idrPrev.textContent='';if(typeof refreshTeamBudget==='function')await refreshTeamBudget();if(typeof sdRenderLiveJobs==='function')await sdRenderLiveJobs();if(typeof videoGatePanel!=='undefined'&&videoGatePanel){videoGatePanel.refreshData();videoGatePanel.refresh(true);}}
   catch(err){notice.textContent='Belum tersimpan: '+err.message+'. Periksa nominal dan referensi.';}
   finally{button.disabled=false;}
  });
 }
 document.getElementById('team-wallet-refresh').addEventListener('click',refreshWallet);
 document.getElementById('team-paid-refresh').addEventListener('click',refreshWallet);
 window.dramasakuCredits={session:async session=>{if(session.authenticated)await refreshWallet();}};
})();
