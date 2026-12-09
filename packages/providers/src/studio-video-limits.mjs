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
export const HAPPYWAN_888API_MIN_CLIP_SECONDS=2;
export const HAPPYWAN_888API_MAX_CLIP_SECONDS=45;
export const HAPPYWAN_888API_MAX_VIDEO_TOTAL_SECONDS=45;
export const HAPPYWAN_888API_MAX_AUDIO_TOTAL_SECONDS=45;
export const HAPPYWAN_888API_MAX_IMAGE_BYTES=29_999_999;
export const HAPPYWAN_888API_MAX_VIDEO_BYTES=200_000_000;
export const HAPPYWAN_888API_MAX_AUDIO_BYTES=15_000_000;

export function formatModelModeSpec(model,mode='text_to_video',duration=5){
 if(!model)return '';
 const promptMax=model.promptMaxChars??(model.id===HAPPYWAN_888API_MODEL?15000:20000);
 const promptSrc=model.promptLimitVerified?'batas provider terverifikasi':'target lokal, belum limit resmi provider';
 const outDur=Math.min(Math.max(Number(duration)||model.minDuration||5,model.minDuration||4),model.maxDuration||30);
 const modeLabel=mode==='reference'?'Referensi Multimodal':'Teks → Video';
 const base=`${model.label||model.id} · Mode ${modeLabel} · Prompt maks ${promptMax.toLocaleString('id-ID')} karakter (${model.id===HAPPYWAN_888API_MODEL?promptSrc:(model.promptLimitVerified?'batas provider terverifikasi':'batas aplikasi belum terverifikasi')})`;
 if(mode==='text_to_video')return `${base} · Tanpa lampiran referensi.`;
 if(model.id===HAPPYWAN_888API_MODEL){
  return `${base} · Ref maks ${model.maxImages??50} gambar/${model.maxVideos??10} video/${model.maxAudios??10} audio (MP3/WAV/M4A) · Klip video & audio ${HAPPYWAN_888API_MIN_CLIP_SECONDS}–${HAPPYWAN_888API_MAX_CLIP_SECONDS} dtk · Total video maks ${HAPPYWAN_888API_MAX_VIDEO_TOTAL_SECONDS} dtk · Total audio maks ${HAPPYWAN_888API_MAX_AUDIO_TOTAL_SECONDS} dtk (terpisah).`;
 }
 const formats=(model.referenceAudioFormats||['audio/mpeg']).map(f=>f==='audio/mpeg'?'MP3':f).join('/');
 return `${base} · Ref maks ${model.maxImages??0} gambar/${model.maxVideos??0} video/${model.maxAudios??0} audio (${formats}) · Total video ≤ ${outDur} dtk (maks ${STUDIO_VIDEO_MAX_SECONDS} dtk) & ≤ 10 MB (aturan Studio) · Total audio ≤ ${STUDIO_AUDIO_MAX_SECONDS} dtk (fallback Studio, terpisah dari video) · Tanpa auto-crop.`+(model.id===HUBMODEL_ROUTE_3?' Acuan gambar Doubao: sisi 300–6000 px, rasio 0,4–2,5; bukan batas terverifikasi Hubmodel.':'');
}

export function validateStudioVideoReferences(input,resolveAsset){
 const fail=code=>{throw Object.assign(Error(code),{code,status:422});};
 if(input?.model===HAPPYWAN_888API_MODEL){
  let videoSeconds=0,audioSeconds=0;
  for(const ref of input.assets||[]){
   const asset=resolveAsset(ref?.assetId);
   if(!asset){
    if(ref?.role==='reference_video')fail('STUDIO_VIDEO_METADATA_REQUIRED');
    if(ref?.role==='reference_audio')fail('STUDIO_AUDIO_METADATA_REQUIRED');
    continue;
   }
   if(asset.kind==='image'){
    if(Number.isSafeInteger(asset.bytes)&&asset.bytes>HAPPYWAN_888API_MAX_IMAGE_BYTES)fail('HAPPYWAN_IMAGE_TOO_LARGE');
   }else if(asset.kind==='video'){
    if(!asset.inspected||!Number.isFinite(asset.durationSeconds)||asset.durationSeconds<=0||!Number.isSafeInteger(asset.bytes)||asset.bytes<=0)fail('STUDIO_VIDEO_METADATA_REQUIRED');
    if(asset.bytes>HAPPYWAN_888API_MAX_VIDEO_BYTES)fail('STUDIO_VIDEO_TOTAL_BYTES');
    if(asset.durationSeconds<HAPPYWAN_888API_MIN_CLIP_SECONDS||asset.durationSeconds>HAPPYWAN_888API_MAX_CLIP_SECONDS)fail('VIDEO_REF_CLIP_DURATION_OUT_OF_RANGE');
    videoSeconds+=asset.durationSeconds;
   }else if(asset.kind==='audio'){
    if(!Number.isFinite(asset.durationSeconds)||asset.durationSeconds<=0)fail('STUDIO_AUDIO_METADATA_REQUIRED');
    if(Number.isSafeInteger(asset.bytes)&&asset.bytes>HAPPYWAN_888API_MAX_AUDIO_BYTES)fail('STUDIO_AUDIO_TOO_LARGE');
    if(asset.durationSeconds<HAPPYWAN_888API_MIN_CLIP_SECONDS||asset.durationSeconds>HAPPYWAN_888API_MAX_CLIP_SECONDS)fail('AUDIO_REF_CLIP_DURATION_OUT_OF_RANGE');
    audioSeconds+=asset.durationSeconds;
   }
  }
  if(videoSeconds>HAPPYWAN_888API_MAX_VIDEO_TOTAL_SECONDS)fail('STUDIO_VIDEO_TOTAL_DURATION');
  if(audioSeconds>HAPPYWAN_888API_MAX_AUDIO_TOTAL_SECONDS)fail('STUDIO_AUDIO_TOTAL_DURATION');
  return {seconds:videoSeconds,maxSeconds:HAPPYWAN_888API_MAX_VIDEO_TOTAL_SECONDS,audioSeconds,maxAudioSeconds:HAPPYWAN_888API_MAX_AUDIO_TOTAL_SECONDS};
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
