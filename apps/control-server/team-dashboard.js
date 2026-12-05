(() => {
 const labels={
  HUBMODEL_CATALOG_CHECK_REQUIRED:'Cek koneksi key Hubmodel untuk memastikan Seedance S muncul di katalog.',
  HUBMODEL_MEDIA_HOSTS_UNCONFIGURED:'Host unduhan hasil Hubmodel belum diverifikasi.',
  SIGNED_MEDIA_ORIGIN_NOT_SEPARATED:'Alamat referensi bertanda tangan belum dipisahkan dari dashboard.',
  HUBMODEL_WALLET_UNVERIFIED:'Sumber resmi saldo CNY belum terverifikasi.',
  HUBMODEL_PRICING_CONTRACT_PENDING:'Aturan harga untuk request berbayar belum terverifikasi.',
  HUBMODEL_DEBIT_CONTRACT_UNVERIFIED:'Debit aktual belum bisa dicocokkan ke Task ID.',
  OWNER_CANARY_APPROVAL_PENDING:'Persetujuan untuk satu tes berbayar belum diberikan.',
 };
 let pending=null;
 const walletMessage=document.getElementById('team-wallet-status');
 const toggle=document.getElementById('team-paid-switch');
 const status=document.getElementById('team-paid-status');
 const list=document.getElementById('team-paid-blockers');
 function render(control){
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
  try{render(await api('/api/hubmodel/paid-control',{method:'POST',body:{enabled}}));}
  catch{await refreshWallet();}
 });
 document.getElementById('team-wallet-refresh').addEventListener('click',refreshWallet);
 document.getElementById('team-paid-refresh').addEventListener('click',refreshWallet);
 window.dramasakuCredits={session:async session=>{if(session.authenticated)await refreshWallet();}};
})();
