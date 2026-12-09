import {createHmac} from 'node:crypto';
import {IMAGE_MODELS} from '../../packages/providers/src/image-plan.mjs';
import {profiles} from '../../packages/providers/src/video-routes.mjs';

const videoModels=[...profiles];
const pick=(value,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(value,k)).map(k=>[k,value[k]]));
const capabilityFields=['modes','minDuration','maxDuration','durationStep','ratioOptions','resolutions','supportsAudio','supportsWatermark','supportsSeed','supportsDraft','maxImages','maxVideos','maxAudios','sizes','maxReferences','maxReferenceBytes','referenceAudioFormats'];
const privateFields=new Set(['provider','sources','sourceUrls','documentationUrls','endpoint','payload','contract','keyId','keyLabel','resultHost','providerTaskId','httpStatus','feedback','availableAccounts','sourceUrl','origin','modelCompatibility','costEstimate','simulatedRequests','catalogModels','activationState','apiKey','policy','requestUrl','resultUrl']);
const videoIds=new Set(videoModels.map(m=>m.id));
const imageIds=new Set(IMAGE_MODELS.map(m=>m.id));
const prefix='format-';
const publicError=code=>{
 if(typeof code!=='string')return null;
 if(/REFERENCE|ASSET/.test(code)&&/PROVIDER|HOST/.test(code))return 'STUDIO_REFERENCE_INVALID';
 if(/CHANGED/.test(code)&&/KEY/.test(code))return 'STUDIO_SETTINGS_CHANGED';
 if(/BALANCE|NO_ACTIVE_KEY|KEY_REQUIRED|MODEL_NOT_AVAILABLE|PROVIDER|SEEDANCE|HUBMODEL|CDN/.test(code))return 'STUDIO_UNAVAILABLE';
 return code;
};
export function operatorView(secret){
 const aliases=new Map();
 function token(value,kind='model'){
  if(!value)return value;
  const id=(kind==='model'?prefix:'selection-')+createHmac('sha256',secret).update(kind+'|'+value).digest('hex').slice(0,20);
  aliases.set(id,value);return id;
 }
 for(const m of [...videoModels,...IMAGE_MODELS])token(m.id);
 function label(id){
  if(imageIds.has(id))return 'Gambar studio';
  if(id==='dramasaku-seedance-2.5')return 'Otomatis';
  const index=videoModels.findIndex(m=>m.id===id);
  return index<0?'Format studio':'Video '+String(index+1).padStart(2,'0');
 }
 function model(m){
  const external=m.family==='external';
  const shortInfo=modelShortInfo(m);
  return {...pick(m,capabilityFields),id:token(m.id),label:label(m.id),...(m.variants?{variants:m.variants.map(model)}:{}),
    ...(shortInfo?{shortInfo}:{}),
    family:external?'external':'studio',referenceSeconds:['seedance','sora'].includes(m.family)?15:null};
 }
 function serialize(obj,field=''){
  if(Array.isArray(obj))return obj.map(x=>serialize(x,field));
  if(!obj||typeof obj!=='object'){
   if(typeof obj!=='string')return obj;
   if(['model','modelId','availableModels','llmModels'].includes(field))return token(obj);
   if(field==='error'||field==='errorCode'||field==='assetError'||field==='previewError')return publicError(obj);
   if(field==='note'&&['Mapping Hubmodel','Review QC Hubmodel'].includes(obj))return obj.replace('Hubmodel','studio');
   if(field==='qcSource'&&obj==='hubmodel')return 'studio';
   if(field==='name'&&/^dramasaku-[a-f0-9]{24}\.mp4$/.test(obj))return obj;
   return obj;
  }
  if((obj.id&&Array.isArray(obj.modes)&&obj.maxDuration!==undefined)||imageIds.has(obj.id))return model(obj);
  if(obj.id&&videoIds.has(obj.id)&&obj.maxSeconds!==undefined)return {...pick(obj,['minSeconds','maxSeconds','maxVideoReferences','referenceSeconds','ratios','resolutions']),id:token(obj.id),label:label(obj.id)};
  const out=Object.create(null);
  for(const [k,v] of Object.entries(obj)){
   if(privateFields.has(k))continue;
   if(k==='models'&&Array.isArray(v)){out.models=v.map(m=>typeof m==='string'?token(m):model(m));continue;}
   if(k==='modes'&&Array.isArray(v)&&v.some(x=>x?.id==='extend')){out.modes=v.map(x=>x.id==='extend'?{...x,label:'Video Extend'}:x);continue;}
   if(k==='unsupportedReason'||k==='warnings'||k==='quotaType'||k==='verifiedAsOf')continue;
   if(k==='checks'&&Array.isArray(v)){out.checks=v.map(x=>typeof x==='string'?x.replace(/Hubmodel/gi,'video'):x);continue;}
   out[k]=serialize(v,k);
  }
  if(obj.providerTaskId)out.canCheck=true;
  if(obj.keyId&&Array.isArray(obj.availableModels))out.selection=token(obj.keyId,'selection');
  return out;
 }
 function input(value,field=''){
  if(Array.isArray(value))return value.map(v=>input(v,field));
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,input(v,k)]));
  if(value==='studio'&&field==='qcSource')return 'hubmodel';
  if(typeof value==='string'&&['model','modelId','expectedKeyId'].includes(field)&&aliases.has(value))return aliases.get(value);
  return value;
 }
 return {serialize,input,token,label};
}

// Harga live Hubmodel per-detik (katalog /v1/models, kurs ¥1=Rp2.742).
// Estimasi = tarif per-detik x durasi yang dipilih (default 5 detik,
// durasi Tes 01). Total 30 detik:
// - S: 30 dtk = ¥10,50 ≈ Rp28.791 — TERBUKTI tagihan Tes 02 (Hubmodel
//   Common Logs, 26 Nov 2026 14:06:59; Task Logs Success 1134 dtk).
// - Route 3: 30 dtk = ¥14,04 ≈ Rp38.498 — tarif per-detik TERBUKTI Tes 01
//   (5 dtk = ¥2,34); total 30 dtk = tarif x 30.
// Stable DIHAPUS 2 Des 2026 (ID "Seedance 2.5 · 720P稳定（301按秒）" tidak
// ada lagi di katalog live Hubmodel; tarif lamanya ¥0,43/dtk, 30 dtk
// ¥12,90 ≈ Rp35.372 — kalau ID itu muncul lagi, profil bisa ditambah kembali).
// Lanchi B: flat ¥7,5/request (katalog live, 30 Nov 2026) — estimasi sama
// untuk semua durasi (5 dtk = 30 dtk = ¥7,50 ≈ Rp20.565).
// The active route's booking cap is separate (clipLimit, video-control.mjs).
export const IDR_PER_CNY=2742;
const hubmodelPerSecond={
 'Seedance2.5 · 720P（全参考）':0.468,
 'seedance2.5-S（全参考）':0.35,
};
const api888PerSecond={
 'HappyWan-720p':0.28,
 'seedance2.5-720p-jm':0.33,
};
const perSecondRate=id=>hubmodelPerSecond[id]??api888PerSecond[id]??null;
// Info singkat per model aktif di bawah dropdown Buat Video (§5.5 spec
// routing per-key): DUKUNGAN + HARGA, Bahasa Indonesia, singkat dan padat.
// Format: nama pendek — tarif · total 30 dtk dalam rupiah · resolusi ·
// durasi · rasio · ref gambar/video/audio · catatan pembeda. Semua angka
// dari profil katalog live + tabel harga terverifikasi (lihat komentar di
// atas); TANPA nama provider. Hanya model aktif (katalog live key +
// sakelar admin ON) yang ditampilkan UI — penyaringan itu di app.js.
const fmtRp=n=>'Rp'+Math.round(n).toLocaleString('id-ID');
const flatCnyPerVideo={
 'seedance-2.5 · 720P · 澜驰B(¥7.5)':7.5,
 'seedance2.5-720p-lite':3.5,
 'seedance2.5-720-max':5,
};
function priceShort(id){
 const rate=perSecondRate(id);
 if(rate!=null)return '¥'+String(rate).replace('.',',')+'/dtk';
 if(id==='seedance2.5-flash-720p')return '¥0,20/dtk';
 if(flatCnyPerVideo[id]!=null)return 'flat ¥'+String(flatCnyPerVideo[id]).replace('.',',')+'/video';
 return null;
}
function priceMaxRp(id,maxSec=30){
 const rate=perSecondRate(id);
 const sec=Number(maxSec)||30;
 if(rate!=null)return Math.round(rate*sec*IDR_PER_CNY);
 if(flatCnyPerVideo[id]!=null)return Math.round(flatCnyPerVideo[id]*IDR_PER_CNY);
 return null;
}
// Tarif Hubmodel per model untuk /api/credits/prices (S1): {cny, perSecond}
// atau null bila model tidak punya tarif terverifikasi. Dipakai creditOffers()
// di server.mjs; jangan tambah tarif tanpa sumber katalog live/tagihan.
export function hubmodelVideoPrice(id){
 if(hubmodelPerSecond[id]!=null)return {cny:hubmodelPerSecond[id],perSecond:true};
 if(flatCnyPerVideo[id]!=null)return {cny:flatCnyPerVideo[id],perSecond:false};
 return null;
}
// Catatan pembeda antar model — hanya fakta terverifikasi dari profil
// katalog live (durasi, rasio, tarif) dan tagihan Tes 01/02. Jangan tambah
// klaim kualitas yang tidak ada sumbernya.
const modelNotes={
 'Seedance2.5 · 720P（全参考）':'referensi penuh, bisa mulai 4 detik',
 'seedance2.5-S（全参考）':'referensi penuh, termurah per detik',
 'seedance-2.5 · 720P · 澜驰B(¥7.5)':'harga sama untuk semua durasi',
 'HappyWan-720p':'rute terpisah · klip video/audio 2–45 dtk (total maks 45 dtk/kategori) · batas aplikasi 15.000 karakter (target lokal, belum limit resmi provider)',
 'seedance2.5-720p-jm':'rute terpisah · maks 30 total item · klip video/audio min 2 dtk (total maks 30 dtk/kategori) · batas aplikasi 15.000 karakter (target lokal, belum limit resmi provider)',
};
export function modelShortInfo(m){
 if(!videoIds.has(m.id)&&m.id!=='dramasaku-seedance-2.5')return null;
 if(m.id==='dramasaku-seedance-2.5')return 'Otomatis — model dipilih dari route aktif; harga mengikuti model terpilih.';
 const short=((m.label||'').replace(/^(Dreamina |Doubao )?Seedance 2\.5\s*/,'')||m.label);
 const price=priceShort(m.id);
 const capSec=Number(m.maxDuration)||30;
 const totalCap=priceMaxRp(m.id,capSec);
 const dur=m.minDuration===-1||m.maxDuration===-1?'durasi mengikuti sumber':`${m.minDuration??4}–${m.maxDuration??30} detik`;
 const res=Array.isArray(m.resolutions)&&m.resolutions.length?m.resolutions.join('/'):'720p';
 const ratios=Array.isArray(m.ratioOptions)&&m.ratioOptions.length?` · rasio ${m.ratioOptions.join('/')}`:'';
 const refs=`ref ${m.maxImages??0} gambar/${m.maxVideos??0} video/${m.maxAudios??0} audio`;
 const note=modelNotes[m.id];
 return `${short} — ${price?price+' · ':''}${totalCap!=null?`${capSec} dtk ≈ ${fmtRp(totalCap)} · `:''}${res} · ${dur}${ratios} · ${refs}${note?` · ${note}`:''}`;
}
// Kartu tarif acuan tanpa margin (bukan klaim harga aktif / bukan debit aktual).
const ht25PricingCard=Object.freeze({
 basis:'per-second',
 minDuration:4,
 maxDuration:30,
 minBillableSeconds:4,
 liveVerified:false,
 paidReady:false,
 source:'https://huatianli.cc/pricing',
 evidence:'Kartu /pricing resmi (kandidat belum terverifikasi live; belum siap paid)',
 tiersCnyPerSecond:Object.freeze({'480p':0.30,'720p':0.45,'1080p':1.20,'4k':3.00}),
});
const hubmodelPricingCards=Object.freeze({
 'HT-2.5（满血·官链）':ht25PricingCard,
 'seedance-2.5-HT（满血·官链）':ht25PricingCard,
 'seedance2.5-S（全参考）':Object.freeze({
  basis:'per-second',
  minDuration:5,
  maxDuration:30,
  minBillableSeconds:5,
  liveVerified:false,
  paidReady:false,
  source:'aragi-hubmodel-tes-02',
  evidence:'Acuan historis Tes 02 (Aragi/Hubmodel): 720p ¥0,35/dtk · 5 dtk ¥1,75 (30 dtk ¥10,50) — bukan klaim harga aktif',
  tiersCnyPerSecond:Object.freeze({'720p':0.35}),
 }),
 'Seedance2.5 · 720P（全参考）':Object.freeze({
  basis:'per-second',
  minDuration:4,
  maxDuration:30,
  minBillableSeconds:4,
  liveVerified:false,
  paidReady:false,
  source:'aragi-hubmodel-tes-01',
  evidence:'Acuan historis Tes 01 (Aragi/Hubmodel): 720p ¥0,468/dtk · 5 dtk ¥2,34 (30 dtk ¥14,04) — bukan klaim harga aktif',
  tiersCnyPerSecond:Object.freeze({'720p':0.468}),
 }),
});
export function hubmodelPricingContract(model){
 const id=typeof model==='string'?model:model?.id;
 const card=hubmodelPricingCards[id];
 if(!card)return {exactId:id||null,available:false,basis:null,livePriceVerified:false,paidReady:false,reason:'Tarif dan kontrak model ini belum terverifikasi di Hubmodel (tidak menyalin tarif rute lain).'};
 return {
  exactId:id,
  available:true,
  basis:card.basis,
  minDuration:card.minDuration,
  maxDuration:card.maxDuration,
  minBillableSeconds:card.minBillableSeconds,
  tiersCnyPerSecond:card.tiersCnyPerSecond,
  idrPerCny:IDR_PER_CNY,
  margin:0,
  livePriceVerified:card.liveVerified,
  paidReady:card.paidReady,
  source:card.source,
  evidence:card.evidence,
 };
}
export function hubmodelPricingCardEstimate(id,resolution='720p',seconds=5){
 const card=hubmodelPricingCards[id];
 if(!card)return null;
 const res=String(resolution||'').toLowerCase();
 const rate=card.tiersCnyPerSecond[res];
 if(rate==null)return null;
 const sec=Number(seconds);
 if(!Number.isInteger(sec)||sec<card.minDuration||sec>card.maxDuration)return null;
 const billableSeconds=Math.max(card.minBillableSeconds,sec);
 const cny=Number((rate*billableSeconds).toFixed(2));
 return {
  id,
  basis:card.basis,
  resolution:res,
  seconds:sec,
  billableSeconds,
  unitPriceCny:rate,
  cny,
  idrEstimate:Math.round(cny*IDR_PER_CNY),
  idrPerCny:IDR_PER_CNY,
  margin:0,
  liveVerified:card.liveVerified,
  paidReady:card.paidReady,
  source:card.source,
  evidence:card.evidence,
 };
}
export function hubmodelPricingEstimateOrReason(id,resolution='720p',seconds=5){
 const card=hubmodelPricingCards[id];
 if(!card)return {available:false,id:id||null,reason:`Estimasi belum tersedia: tarif dan kontrak untuk ${id||'model ini'} belum terverifikasi di Hubmodel (tidak menyalin tarif rute lain).`};
 const res=String(resolution||'').toLowerCase();
 if(card.tiersCnyPerSecond[res]==null)return {available:false,id,resolution:res,reason:`Estimasi belum tersedia: tarif resolusi ${res||'terpilih'} untuk ${id} belum terverifikasi (tidak menyalin tarif rute lain).`};
 const sec=Number(seconds);
 if(!Number.isInteger(sec)||sec<card.minDuration||sec>card.maxDuration)return {available:false,id,resolution:res,seconds:sec,reason:`Estimasi belum tersedia: durasi ${seconds} detik di luar rentang kontrak ${card.minDuration}–${card.maxDuration} detik.`};
 return {available:true,...hubmodelPricingCardEstimate(id,res,sec)};
}
export function researchPrice(id,resolution,seconds=5){
 if(id==='seedance-2.5 · 720P · 澜驰B(¥7.5)')return Math.round(7.5*IDR_PER_CNY);
 if(id==='seedance2.5-720p-lite')return Math.round(3.5*IDR_PER_CNY);
 if(id==='seedance2.5-720-max')return Math.round(5*IDR_PER_CNY);
 if(id==='seedance2.5-flash-720p'){const s=Math.min(30,Math.max(1,Math.floor(Number(seconds)||5)));return Math.round(0.20*s*IDR_PER_CNY);}
 const rate=perSecondRate(id);
 if(rate==null)return null;
 const maxSec=profiles.find(p=>p.id===id)?.maxDuration??30;
 const s=Math.min(maxSec,Math.max(1,Math.floor(Number(seconds)||5)));
 return Math.round(rate*s*IDR_PER_CNY);
}
