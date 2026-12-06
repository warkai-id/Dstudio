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
  document.getElementById('team-paid-budget').textContent=control.configured
    ? `Alokasi tersedia ¥${control.availableCny} · Seedance S 720p, 5 detik: estimasi ¥${control.estimateCny} · bukan saldo live${control.pending?' · dana ditahan: ¥'+(control.pending.cents/100).toFixed(2):''}${control.receipt?' · '+(receiptLabels[control.receipt.outcome]||'Pencocokan Admin')+': ¥'+control.receipt.actualCny:''}`
    : '';
  toggle.checked=control.enabled===true;
  toggle.disabled=!(control.canEnable||control.enabled);
  status.textContent=control.enabled?'Aktif':control.canEnable?'Mati · siap diaktifkan':'Mati · belum dapat diaktifkan';
  list.replaceChildren();
  for(const code of control.blockers||[]){
   const item=document.createElement('li');item.textContent=labels[code]||'Syarat server belum terpenuhi.';list.append(item);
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
  try{if(enabled&&!confirm('Buka satu tes Seedance S 720p, 5 detik? Menyalakan sakelar tidak mengirim job. Estimasi ¥1,75 bukan batas tagihan provider.')){render(current);return;}render(await api('/api/hubmodel/paid-control',{method:'POST',body:{enabled}}));await sdRenderLiveJobs({selectAvailableModel:enabled});}
  catch{await refreshWallet();}
 });
 for(const [id,path] of [['team-paid-deposit','paid-allocation'],['team-paid-receipt','paid-receipt']]){
  document.getElementById(id).addEventListener('submit',async e=>{
   e.preventDefault();
   const form=e.currentTarget,button=form.querySelector('button[type=submit]');
   if(button.disabled)return;
   const body=Object.fromEntries(new FormData(form));
   if(id==='team-paid-receipt'){if(!current?.pending)return;body.jobId=current.pending.id;}
   button.disabled=true;
   try{render(await api('/api/hubmodel/'+path,{method:'POST',body}));notice.textContent='Tersimpan.';form.reset();}
   catch(err){notice.textContent='Belum tersimpan: '+err.message+'. Periksa hasil di Hubmodel, nominal, referensi, dan Task ID.';}
   finally{button.disabled=false;}
  });
 }
 document.getElementById('team-wallet-refresh').addEventListener('click',refreshWallet);
 document.getElementById('team-paid-refresh').addEventListener('click',refreshWallet);
 window.dramasakuCredits={session:async session=>{if(session.authenticated)await refreshWallet();}};
})();
