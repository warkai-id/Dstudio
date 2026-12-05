export const studioVideoModels=Object.freeze(['Seedance2.5 · 720P（全参考）','seedance2.5-S（全参考）','HT-2.5（满血·官链）']);
export function validateStudioVideoReferences(input,resolveAsset){
 if(input?.model!=='dramasaku-seedance-2.5'&&!studioVideoModels.includes(input?.model))return null;
 let seconds=0,bytes=0;
 const fail=code=>{throw Object.assign(Error(code),{code,status:422});};
 for(const ref of input.assets||[]){
  const asset=resolveAsset(ref?.assetId);
  if(!asset){if(ref?.role==='reference_video')fail('STUDIO_VIDEO_METADATA_REQUIRED');continue;}
  if(asset.kind!=='video')continue;
  if(!asset.inspected||!Number.isFinite(asset.durationSeconds)||asset.durationSeconds<=0||!Number.isSafeInteger(asset.bytes)||asset.bytes<=0)fail('STUDIO_VIDEO_METADATA_REQUIRED');
  seconds+=asset.durationSeconds;bytes+=asset.bytes;
 }
 if(bytes>10000000)fail('STUDIO_VIDEO_TOTAL_BYTES');
 if(seconds>Math.min(Number(input.duration)||0,30))fail('STUDIO_VIDEO_TOTAL_DURATION');
 return {seconds,bytes,maxSeconds:Math.min(Number(input.duration)||0,30),maxBytes:10000000};
}
