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

export function formatModelModeSpec(model,mode='text_to_video',duration=5){
 if(!model)return '';
 const promptMax=model.promptMaxChars??20000;
 const promptSrc=model.promptLimitVerified?'batas provider terverifikasi':'batas aplikasi belum terverifikasi';
 const outDur=Math.min(Math.max(Number(duration)||model.minDuration||5,model.minDuration||4),model.maxDuration||30);
 const modeLabel=mode==='reference'?'Referensi Multimodal':'Teks → Video';
 const base=`${model.label||model.id} · Mode ${modeLabel} · Prompt maks ${promptMax.toLocaleString('id-ID')} karakter (${promptSrc})`;
 if(mode==='text_to_video')return `${base} · Tanpa lampiran referensi.`;
 const formats=(model.referenceAudioFormats||['audio/mpeg']).map(f=>f==='audio/mpeg'?'MP3':f).join('/');
 return `${base} · Ref maks ${model.maxImages??0} gambar/${model.maxVideos??0} video/${model.maxAudios??0} audio (${formats}) · Total video ≤ ${outDur} dtk (maks ${STUDIO_VIDEO_MAX_SECONDS} dtk) & ≤ 10 MB (aturan Studio) · Total audio ≤ ${STUDIO_AUDIO_MAX_SECONDS} dtk (fallback Studio, terpisah dari video) · Tanpa auto-crop.`+(model.id===HUBMODEL_ROUTE_3?' Acuan gambar Doubao: sisi 300–6000 px, rasio 0,4–2,5; bukan batas terverifikasi Hubmodel.':'');
}

export function validateStudioVideoReferences(input,resolveAsset){
 if(input?.model!=='dramasaku-seedance-2.5'&&!studioVideoModels.includes(input?.model))return null;
 let seconds=0,bytes=0,audioSeconds=0;
 const fail=code=>{throw Object.assign(Error(code),{code,status:422});};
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
