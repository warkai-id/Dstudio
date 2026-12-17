import { studioVideoModels } from '../../packages/providers/src/studio-video-limits.mjs';
import { profiles, candidateProfiles } from '../../packages/providers/src/video-routes.mjs';

const mib=1024*1024;
export const STRICT_VIDEO_UPLOAD_BYTES=15*mib;
export const STRICT_VIDEO_MIN_SECONDS=2;
export const STRICT_VIDEO_MAX_SECONDS=45;
const fail=code=>{throw Object.assign(Error(code),{code,status:422});};
const imageFormats=new Set(['image/png','image/jpeg']);
const audioSizes={'audio/mpeg':10*mib,'audio/wav':15*mib,'audio/mp4':15*mib};
export function validateVideoAttachments(input,resolveAsset){
 const model=[...profiles,...candidateProfiles].find(m=>m.id===input?.model);
 const is888=model?.provider==='888api',direct=studioVideoModels.includes(input?.model)||input?.model==='dramasaku-seedance-2.5';
 for(const ref of Array.isArray(input?.assets)?input.assets:[]){
  const a=resolveAsset(ref?.assetId);
  if(!a)continue; // Existing validation handles unknown IDs and roles.
  let limit;
  if(a.kind==='image'){
   if(a.mime&&!imageFormats.has(a.mime))fail('VIDEO_REFERENCE_IMAGE_FORMAT');
   limit=10*mib;
  }else if(a.kind==='video'){
   if(a.mime&&!['video/mp4','video/quicktime'].includes(a.mime))fail('VIDEO_REFERENCE_VIDEO_FORMAT');
   limit=direct?10_000_000:model?Math.min(STRICT_VIDEO_UPLOAD_BYTES,model.maxReferenceVideoBytes??STRICT_VIDEO_UPLOAD_BYTES):5*mib;
  }else if(a.kind==='audio'){
   if(a.mime&&(!audioSizes[a.mime]||!(model?.referenceAudioFormats??['audio/mpeg']).includes(a.mime)))fail('VIDEO_REFERENCE_AUDIO_FORMAT');
   limit=Math.min(audioSizes[a.mime]??15*mib,is888?15_000_000:model?Infinity:5*mib);
  }
  if(limit&&Number.isSafeInteger(a.bytes)&&a.bytes>limit)fail('VIDEO_REFERENCE_FILE_TOO_LARGE');
 }
}
