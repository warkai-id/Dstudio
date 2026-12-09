// Dramasaku satu provider: hanya Hubmodel (+ 'Lainnya' untuk layanan kreatif
// bila penyedia lain diverifikasi nanti — pola plug-in, lihat
// docs/DRAMASAKU_RESET_2026-12-01.md). Auto-deteksi format secret DIHAPUS
// 1 Des 2026: format ambigu wajib pilih penerbit key secara eksplisit
// sebelum disimpan.
const providers={hubmodel:['video','Hubmodel'],'888api':['video','888API'],other:['creative','Lainnya']};
function invalid(code){
 throw Object.assign(new Error(code),{code,status:422});
}
export function keyOnboardingInput(input){
 if(!input||typeof input!=='object'||Array.isArray(input))invalid('KEY_INPUT_INVALID');
 const keys=Object.keys(input);
 if(keys.some(k=>!['secret','provider','group','label','dailyLimit','priority','enabled'].includes(k)))invalid('KEY_INPUT_INVALID');
 if(keys.some(k=>k!=='provider'&&k!=='secret')){
  if(!input.group||!input.provider)invalid('KEY_INPUT_INVALID');
  // Jalur lanjutan pun hanya boleh hubmodel/'other' — provider lain ditolak
  // di sini (bukan cuma di auto-deteksi), supaya tidak ada key provider
  // lain yang bisa masuk lewat form lanjutan.
  if(!Object.hasOwn(providers,input.provider))invalid('KEY_INPUT_INVALID');
  return input;
 }
 const secret=input.secret;
 if(typeof secret!=='string'||secret.length<12)invalid('KEY_INPUT_INVALID');
 let provider=input.provider;
 if(provider===undefined)invalid('KEY_PROVIDER_REQUIRED');
 if(!Object.hasOwn(providers,provider))invalid('KEY_INPUT_INVALID');
 const [group,label]=providers[provider];
 return {group,provider,label,secret,dailyLimit:['hubmodel','888api'].includes(provider)?null:100,priority:5,enabled:true};
}
