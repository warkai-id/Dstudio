/**
 * Automatic delivery-copy optimization for signed /reference-media/ transfers.
 *
 * - Original assets in seedance-assets/ are NEVER modified (integrity & sha256 stay intact).
 * - Creates lightweight, cached delivery copies for large reference images (>600 KB or >2048px)
 *   and large reference videos (>6 MB) so upstream providers (888API, Hubmodel, or future
 *   providers) can pull multi-reference sets well within synchronous submit timeout windows.
 * - Always falls back safely to the original file if FFmpeg is unavailable, fails, or does
 *   not achieve meaningful bandwidth savings.
 */
import {execFile} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {chmod,lstat,mkdir,readdir,rename,rm,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {promisify} from 'node:util';

const execFileAsync=promisify(execFile);
const VALID_ID=/^[a-f0-9]{24}$/;
const VALID_SHA=/^[a-f0-9]{64}$/;

export const DELIVERY_IMAGE_MIN_BYTES=600_000;
export const DELIVERY_IMAGE_MAX_SIDE=2048;
export const DELIVERY_IMAGE_MIN_SAVINGS_RATIO=0.85;
export const DELIVERY_VIDEO_MIN_BYTES=6_000_000;
export const DELIVERY_VIDEO_MAX_SIDE=1280;
export const DELIVERY_VIDEO_MIN_SAVINGS_RATIO=0.80;

function shouldOptimizeImage(asset){
 if(asset?.kind!=='image')return false;
 if(!['image/png','image/jpeg'].includes(asset.mime))return false;
 const oversizedDims=(Number.isSafeInteger(asset.width)&&asset.width>DELIVERY_IMAGE_MAX_SIDE)
  ||(Number.isSafeInteger(asset.height)&&asset.height>DELIVERY_IMAGE_MAX_SIDE);
 return (Number.isSafeInteger(asset.bytes)&&asset.bytes>DELIVERY_IMAGE_MIN_BYTES)||oversizedDims;
}

function shouldOptimizeVideo(asset){
 if(asset?.kind!=='video')return false;
 if(asset.mime!=='video/mp4')return false;
 return Number.isSafeInteger(asset.bytes)&&asset.bytes>DELIVERY_VIDEO_MIN_BYTES;
}

export function createReferenceDeliveryMedia({
 cacheDir,
 localPathFor,
 enabled=true,
 execImpl=execFileAsync,
 maxConcurrency=3,
 imageTimeoutMs=20_000,
 videoTimeoutMs=45_000,
}={}){
 if(typeof localPathFor!=='function')throw Error('DELIVERY_MEDIA_LOCAL_PATH_REQUIRED');
 const dir=cacheDir?resolve(cacheDir):null;
 const inFlight=new Map();
 let dirReady=false;

 async function ensureDir(){
  if(!dir||dirReady)return;
  await mkdir(dir,{recursive:true,mode:0o700});
  dirReady=true;
 }

 async function originalFile(asset){
  const srcPath=localPathFor(asset.id);
  const st=await lstat(srcPath);
  if(!st.isFile()||st.isSymbolicLink()||st.size!==asset.bytes){
   throw Object.assign(Error('ASSET_INTEGRITY_FAILED'),{code:'ASSET_INTEGRITY_FAILED',status:409});
  }
  return {path:srcPath,mime:asset.mime,size:st.size,optimized:false,originalBytes:asset.bytes};
 }

 function cacheMeta(asset){
  if(!dir||!VALID_ID.test(String(asset?.id||''))||!VALID_SHA.test(String(asset?.sha256||'')))return null;
  const key=`${asset.id}-${asset.sha256.slice(0,12)}`;
  if(shouldOptimizeImage(asset)){
   return {
    key,
    outPath:join(dir,`${key}.jpg`),
    mime:'image/jpeg',
    minRatio:DELIVERY_IMAGE_MIN_SAVINGS_RATIO,
    timeoutMs:imageTimeoutMs,
    buildArgs:(src,tmp)=>[
     '-v','error','-nostdin','-y','-i',src,
     '-frames:v','1',
     '-vf',`scale='min(${DELIVERY_IMAGE_MAX_SIDE},iw)':'min(${DELIVERY_IMAGE_MAX_SIDE},ih)':force_original_aspect_ratio=decrease`,
     '-q:v','3','-f','image2',tmp,
    ],
   };
  }
  if(shouldOptimizeVideo(asset)){
   return {
    key,
    outPath:join(dir,`${key}.mp4`),
    mime:'video/mp4',
    minRatio:DELIVERY_VIDEO_MIN_SAVINGS_RATIO,
    timeoutMs:videoTimeoutMs,
    buildArgs:(src,tmp)=>[
     '-v','error','-nostdin','-y','-i',src,
     '-vf',`scale='min(${DELIVERY_VIDEO_MAX_SIDE},iw)':'min(${DELIVERY_VIDEO_MAX_SIDE},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`,
     '-c:v','libx264','-preset','veryfast','-crf','26','-pix_fmt','yuv420p',
     '-c:a','aac','-b:a','96k','-movflags','+faststart','-f','mp4',tmp,
    ],
   };
  }
  return null;
 }

 async function resolveDelivery(asset){
  const orig=await originalFile(asset);
  if(!enabled||!dir)return orig;
  const meta=cacheMeta(asset);
  if(!meta)return orig;
  try{
   const existing=await stat(meta.outPath);
   if(existing.isFile()&&existing.size>0&&existing.size<orig.size*meta.minRatio){
    return {path:meta.outPath,mime:meta.mime,size:existing.size,optimized:true,originalBytes:orig.size};
   }
  }catch{/* cache miss */}

  if(inFlight.has(meta.key))return inFlight.get(meta.key);
  const work=(async()=>{
   const tmp=`${meta.outPath}.${randomBytes(6).toString('hex')}.tmp`;
   try{
    await ensureDir();
    await execImpl('ffmpeg',meta.buildArgs(orig.path,tmp),{timeout:meta.timeoutMs,maxBuffer:256*1024});
    const out=await stat(tmp);
    if(out.isFile()&&out.size>0&&out.size<orig.size*meta.minRatio){
     if(process.platform!=='win32')await chmod(tmp,0o600).catch(()=>{});
     await rename(tmp,meta.outPath);
     return {path:meta.outPath,mime:meta.mime,size:out.size,optimized:true,originalBytes:orig.size};
    }
    await rm(tmp,{force:true}).catch(()=>{});
    return orig;
   }catch{
    await rm(tmp,{force:true}).catch(()=>{});
    return orig;
   }
  })().finally(()=>inFlight.delete(meta.key));

  inFlight.set(meta.key,work);
  return work;
 }

 async function prepareMany(assets){
  const list=Array.isArray(assets)?assets.filter(Boolean):[];
  let originalBytes=0,deliveryBytes=0,optimizedCount=0;
  const queue=[...list];
  const workers=Array.from({length:Math.min(Math.max(1,maxConcurrency),Math.max(1,queue.length))},async()=>{
   while(queue.length){
    const asset=queue.shift();
    if(!asset)continue;
    try{
     const info=await resolveDelivery(asset);
     originalBytes+=info.originalBytes;
     deliveryBytes+=info.size;
     if(info.optimized)optimizedCount++;
    }catch{
     if(Number.isSafeInteger(asset.bytes)&&asset.bytes>0){
      originalBytes+=asset.bytes;
      deliveryBytes+=asset.bytes;
     }
    }
   }
  });
  await Promise.all(workers);
  return {originalBytes,deliveryBytes,optimizedCount};
 }

 async function prune(validAssetIds){
  if(!dir)return {removed:0};
  const keep=new Set(validAssetIds||[]);
  let removed=0;
  try{
   const names=await readdir(dir);
   for(const name of names){
    const m=/^([a-f0-9]{24})-[a-f0-9]{12}\.(?:jpg|mp4)$/.exec(name);
    if(!m||!keep.has(m[1])){
     await rm(join(dir,name),{force:true}).catch(()=>{});
     removed++;
    }
   }
  }catch{/* dir may not exist yet */}
  return {removed};
 }

 return Object.freeze({resolve:resolveDelivery,prepareMany,prune});
}
