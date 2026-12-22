export const studioVideoModels=Object.freeze(['Seedance2.5 · 720P（全参考）','seedance2.5-S（全参考）','HT-2.5（满血·官链）','seedance-2.5-HT（满血·官链）']);
const HUBMODEL_ROUTE_3=studioVideoModels[0];
// Upstream Doubao reference only, not a verified Hubmodel Route 3 contract.
// https://docs.volcengine.com/docs/ark/seedance-2-5?lang=en
const ROUTE_3_IMAGE_GUIDE={minSide:300,maxSide:6000,minRatio:0.4,maxRatio:2.5};
export const STUDIO_VIDEO_MAX_SECONDS=30;

export function studioReferenceImageReport(input,resolveAsset){
 const guide=input?.model===HUBMODEL_ROUTE_3?ROUTE_3_IMAGE_GUIDE:null;
 const images=[],warnings=[];
 for(const ref of input?.assets??[]){
  const a=resolveAsset(ref?.assetId);
  if(ref?.role!=='reference_image'||a?.kind!=='image')continue;
  const tag='@image'+(images.length+1);
  const valid=[a.width,a.height].every(v=>Number.isSafeInteger(v)&&v>0);
  const width=valid?a.width:null,height=valid?a.height:null;
  images.push({tag,width,height});
  if(!valid){if(guide)warnings.push(tag+': dimensi belum terbaca. Periksa lebar dan tinggi gambar.');continue;}
  if(guide&&(Math.min(width,height)<guide.minSide||Math.max(width,height)>guide.maxSide||width/height<guide.minRatio||width/height>guide.maxRatio)){
   warnings.push(tag+' ('+width+' × '+height+' px) di luar acuan Doubao: sisi 300–6000 px, rasio 0,4–2,5. Batas Hubmodel Route 3 belum terverifikasi.');
  }
 }
 return {images,warnings};
}
export const STUDIO_VIDEO_MAX_BYTES=10000000;
export const STUDIO_AUDIO_MAX_SECONDS=30;
export const HAPPYWAN_888API_MODEL='HappyWan-720p';
export const SEEDANCE_JM_888API_MODEL='seedance2.5-720p-jm';
export const C3_SEEDANCE_FULL_888API_MODEL='C3-seedance25-720-full';
export const QD_B_KLING45_888API_MODEL='QD-B-Kling4.5';
export const QK_MAGI2_888API_MODEL='QK-MAGI2';
export const HAPPYWAN_888API_MIN_CLIP_SECONDS=2;
export const HAPPYWAN_888API_MAX_CLIP_SECONDS=45;
export const HAPPYWAN_888API_MAX_VIDEO_TOTAL_SECONDS=45;
export const HAPPYWAN_888API_MAX_AUDIO_TOTAL_SECONDS=45;
export const HAPPYWAN_888API_MAX_IMAGE_BYTES=29_999_999;
export const HAPPYWAN_888API_MAX_VIDEO_BYTES=200_000_000;
export const HAPPYWAN_888API_MAX_AUDIO_BYTES=15_000_000;

const API888_REF_RULES=Object.freeze({
 [HAPPYWAN_888API_MODEL]:Object.freeze({
  minClip:2,maxClip:45,maxVideoTotal:45,maxAudioTotal:45,maxTotalItems:null,
  maxImageBytes:29_999_999,maxVideoBytes:200_000_000,maxAudioBytes:15_000_000,
 }),
 [SEEDANCE_JM_888API_MODEL]:Object.freeze({
  minClip:2,maxClip:30,maxVideoTotal:30,maxAudioTotal:30,maxTotalItems:30,
  maxImageBytes:29_999_999,maxVideoBytes:200_000_000,maxAudioBytes:15_000_000,
 }),
 [C3_SEEDANCE_FULL_888API_MODEL]:Object.freeze({
  minClip:2,maxClip:30,maxVideoTotal:30,maxAudioTotal:30,maxCombinedMediaTotal:30,maxTotalItems:50,
  maxImageBytes:30*1024*1024,maxVideoBytes:200*1024*1024,maxAudioBytes:15*1024*1024,
 }),
 [QD_B_KLING45_888API_MODEL]:Object.freeze({
  minClip:0,maxClip:0,maxVideoTotal:0,maxAudioTotal:0,maxTotalItems:2,
  maxImageBytes:30*1024*1024,maxVideoBytes:0,maxAudioBytes:0,
 }),
 [QK_MAGI2_888API_MODEL]:Object.freeze({
  minClip:2,maxClip:30,maxVideoTotal:30,maxAudioTotal:30,maxTotalItems:18,
  maxImageBytes:30*1024*1024,maxVideoBytes:200*1024*1024,maxAudioBytes:15*1024*1024,
 }),
});

export function formatModelModeSpec(model,mode='text_to_video',duration=5){
 if(!model)return '';
 const is888=Boolean(API888_REF_RULES[model.id]);
 const promptMax=model.promptMaxChars??(is888?15000:20000);
 const promptSrc=model.promptLimitVerified?'batas provider terverifikasi':'target lokal, belum limit resmi provider';
 const outDur=Math.min(Math.max(Number(duration)||model.minDuration||5,model.minDuration||4),model.maxDuration||30);
 const modeLabel=mode==='reference'?'Referensi Multimodal':'Teks → Video';
 const base=`${model.label||model.id} · Mode ${modeLabel} · Prompt maks ${promptMax.toLocaleString('id-ID')} karakter (${is888?promptSrc:(model.promptLimitVerified?'batas provider terverifikasi':'batas aplikasi belum terverifikasi')})`;
 if(mode==='text_to_video')return `${base} · Tanpa lampiran referensi.`;
 if(is888){
  const rule=API888_REF_RULES[model.id];
  const totalPart=rule.maxTotalItems?` · Maks ${rule.maxTotalItems} total item`:'';
  return `${base} · Ref maks ${model.maxImages??0} gambar/${model.maxVideos??0} video/${model.maxAudios??0} audio (MP3/WAV/M4A)${totalPart} · Klip video & audio ${rule.minClip}–${rule.maxClip} dtk · Total video maks ${rule.maxVideoTotal} dtk · Total audio maks ${rule.maxAudioTotal} dtk (terpisah).`;
 }
 const formats=(model.referenceAudioFormats||['audio/mpeg']).map(f=>f==='audio/mpeg'?'MP3':f).join('/');
 return `${base} · Ref maks ${model.maxImages??0} gambar/${model.maxVideos??0} video/${model.maxAudios??0} audio (${formats}) · Total video ≤ ${outDur} dtk (maks ${STUDIO_VIDEO_MAX_SECONDS} dtk) & ≤ 10 MB (aturan Studio) · Total audio ≤ ${STUDIO_AUDIO_MAX_SECONDS} dtk (fallback Studio, terpisah dari video) · Tanpa auto-crop.`+(model.id===HUBMODEL_ROUTE_3?' Acuan gambar Doubao: sisi 300–6000 px, rasio 0,4–2,5; bukan batas terverifikasi Hubmodel.':'');
}

export function validateStudioVideoReferences(input,resolveAsset){
 const fail=code=>{throw Object.assign(Error(code),{code,status:422});};
 const rule888=API888_REF_RULES[input?.model];
 if(rule888){
  const refs=input.assets||[];
  if(rule888.maxTotalItems&&refs.length>rule888.maxTotalItems)fail('REF_LIMIT');
  let videoSeconds=0,audioSeconds=0;
  for(const ref of refs){
   const asset=resolveAsset(ref?.assetId);
   if(!asset){
    if(ref?.role==='reference_video')fail('STUDIO_VIDEO_METADATA_REQUIRED');
    if(ref?.role==='reference_audio')fail('STUDIO_AUDIO_METADATA_REQUIRED');
    continue;
   }
   if(asset.kind==='image'){
    if(Number.isSafeInteger(asset.bytes)&&asset.bytes>rule888.maxImageBytes)fail('HAPPYWAN_IMAGE_TOO_LARGE');
   }else if(asset.kind==='video'){
    if(rule888.maxVideoBytes===0)fail('REF_LIMIT');
    if(!asset.inspected||!Number.isFinite(asset.durationSeconds)||asset.durationSeconds<=0||!Number.isSafeInteger(asset.bytes)||asset.bytes<=0)fail('STUDIO_VIDEO_METADATA_REQUIRED');
    if(asset.bytes>rule888.maxVideoBytes)fail('STUDIO_VIDEO_TOTAL_BYTES');
    if(asset.durationSeconds<rule888.minClip||asset.durationSeconds>rule888.maxClip)fail('VIDEO_REF_CLIP_DURATION_OUT_OF_RANGE');
    videoSeconds+=asset.durationSeconds;
   }else if(asset.kind==='audio'){
    if(rule888.maxAudioBytes===0)fail('REF_LIMIT');
    if(!Number.isFinite(asset.durationSeconds)||asset.durationSeconds<=0)fail('STUDIO_AUDIO_METADATA_REQUIRED');
    if(Number.isSafeInteger(asset.bytes)&&asset.bytes>rule888.maxAudioBytes)fail('STUDIO_AUDIO_TOO_LARGE');
    if(asset.durationSeconds<rule888.minClip||asset.durationSeconds>(rule888.maxAudioClip??rule888.maxClip))fail('AUDIO_REF_CLIP_DURATION_OUT_OF_RANGE');
    audioSeconds+=asset.durationSeconds;
   }
  }
  if(videoSeconds>rule888.maxVideoTotal)fail('STUDIO_VIDEO_TOTAL_DURATION');
  if(audioSeconds>rule888.maxAudioTotal)fail('STUDIO_AUDIO_TOTAL_DURATION');
  if(rule888.maxCombinedMediaTotal&&(videoSeconds+audioSeconds)>rule888.maxCombinedMediaTotal)fail('STUDIO_VIDEO_TOTAL_DURATION');
  return {seconds:videoSeconds,maxSeconds:rule888.maxVideoTotal,audioSeconds,maxAudioSeconds:rule888.maxAudioTotal};
 }
 if(input?.model!=='dramasaku-seedance-2.5'&&!studioVideoModels.includes(input?.model))return null;
 let seconds=0,bytes=0,audioSeconds=0;
 for(const ref of input.assets||[]){
  const asset=resolveAsset(ref?.assetId);
  if(!asset){if(ref?.role==='reference_video')fail('STUDIO_VIDEO_METADATA_REQUIRED');continue;}
  if(asset.kind==='video'){
   if(!asset.inspected||!Number.isFinite(asset.durationSeconds)||asset.durationSeconds<=0||!Number.isSafeInteger(asset.bytes)||asset.bytes<=0)fail('STUDIO_VIDEO_METADATA_REQUIRED');
   seconds+=asset.durationSeconds;bytes+=asset.bytes;
  }else if(asset.kind==='audio'){
   if(Number.isFinite(asset.durationSeconds)&&asset.durationSeconds>0){
    audioSeconds+=asset.durationSeconds;
   }
  }
 }
 if(bytes>STUDIO_VIDEO_MAX_BYTES)fail('STUDIO_VIDEO_TOTAL_BYTES');
 const maxSeconds=Math.min(Number(input.duration)||0,STUDIO_VIDEO_MAX_SECONDS);
 if(seconds>maxSeconds)fail('STUDIO_VIDEO_TOTAL_DURATION');
 if(audioSeconds>STUDIO_AUDIO_MAX_SECONDS)fail('STUDIO_AUDIO_TOTAL_DURATION');
 return {seconds,bytes,maxSeconds,maxBytes:STUDIO_VIDEO_MAX_BYTES,audioSeconds,maxAudioSeconds:STUDIO_AUDIO_MAX_SECONDS};
}
