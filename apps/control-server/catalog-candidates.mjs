// Catalog observation is not a generation contract or price authorization.
export const HT25_OFFICIAL_CHAIN_ID='HT-2.5（满血·官链）';
export const HT25_OFFICIAL_CHAIN_LIVE_ID='seedance-2.5-HT（满血·官链）';
const legacyCandidates=Object.freeze(['HT2.5-480p','HT2.5-720p','HT2.5-1080p']);
const officialCandidates=new Set([HT25_OFFICIAL_CHAIN_ID,HT25_OFFICIAL_CHAIN_LIVE_ID]);
const candidates=Object.freeze([...legacyCandidates,HT25_OFFICIAL_CHAIN_ID,HT25_OFFICIAL_CHAIN_LIVE_ID]);
export function catalogCandidates(modelIds){
 const present=new Set(modelIds);
 return candidates.filter(id=>present.has(id)).map(id=>{
  if(officialCandidates.has(id)){
   return {
    id,
    label:'HT 2.5 Full Reference 720p',
    state:'catalog_only',
    liveVerified:false,
    dispatchAllowed:false,
    supportsVideoReference:true,
    message:'Kandidat katalog (belum terverifikasi live) — kartu /pricing: 4–30 detik (min tagih 4 dtk), 9:16, maks 30 gambar/10 video/10 audio (mendukung referensi video), 480p ¥0,30 / 720p ¥0,45 / 1080p ¥1,20 / 4K ¥3,00 per detik. Nama exact /v1/models, format create/status, konten referensi dan saldo belum terverifikasi live; Generate terkunci.',
   };
  }
  return {
   id,
   state:'catalog_only',
   liveVerified:false,
   dispatchAllowed:false,
   supportsVideoReference:false,
   message:'Kandidat katalog — belum siap dipakai. Teks, 30 gambar, 10 audio, output 4–30 detik; referensi video tidak didukung. Rute, tarif dan saldo belum terverifikasi.',
  };
 });
}
