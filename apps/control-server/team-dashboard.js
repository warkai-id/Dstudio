(() => {
 let pending=null;
 const fmt=n=>{const v=Number(n);if(!Number.isFinite(v))return '—';const f=Math.abs(v*100-Math.round(v*100))>0.0001?v.toFixed(3):v.toFixed(2);return '¥'+f.replace('.',',');};
 async function refreshWallet(){
  if(pending)return pending;
  const message=document.getElementById('team-wallet-status');
  pending=(async()=>{
   try{
    const wallet=await api('/api/hubmodel/wallet');
    if(wallet.state==='verified'&&wallet.balance!==null){
     message.textContent=`Dompet Hubmodel: ${fmt(wallet.balance)} CNY · Diperiksa ${wallet.checkedAt}`;
    }else if(wallet.state==='manual_test_cap'){
     const warn=wallet.unverifiedDebitCount>0?` ⚠ Debit belum terverifikasi (${wallet.unverifiedDebitCount} job) — cadangan ditahan, job berikutnya diblokir.`:'';
     message.textContent=`Batas tes manual: sisa ${fmt(wallet.availableCny)} dari ${fmt(wallet.manualCapCny)} CNY (terpakai ${fmt(wallet.spentCny)}, ditahan ${fmt(wallet.heldCny)}) · Bukan saldo aktual Hubmodel.${warn}`;
    }else{
     message.textContent='Saldo CNY belum terverifikasi · Belum ada sinkronisasi resmi. Generate terkunci.';
    }
   }catch{message.textContent='Saldo belum dapat dikonfirmasi. Coba Muat ulang; Generate tetap terkunci.';}
  })().finally(()=>{pending=null;});return pending;
 }
 document.getElementById('team-wallet-refresh').addEventListener('click',refreshWallet);
 window.dramasakuCredits={session:async session=>{if(session.authenticated)await refreshWallet();},refreshWallet};
})();
