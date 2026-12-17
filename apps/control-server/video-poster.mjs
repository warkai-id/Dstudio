/**
 * Lightweight cached JPEG poster extraction for video jobs & video assets (?poster=1).
 * - Uses FFmpeg via execFile (no shell interpolation), atomic temp-file + rename,
 *   deduplicated in-flight extraction, and bounded concurrency.
 * - Never modifies original video files; returns null cleanly if FFmpeg fails.
 */
import {execFile} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {chmod,mkdir,rename,rm,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {promisify} from 'node:util';

const execFileAsync=promisify(execFile);
const VALID_KEY=/^[a-zA-Z0-9_-]{8,80}$/;

export function createVideoPosterCache({
 cacheDir,
 execImpl=execFileAsync,
 maxConcurrency=3,
 timeoutMs=15_000,
 maxSide=640,
}={}){
 const dir=cacheDir?resolve(cacheDir):null;
 const inFlight=new Map();
 const queue=[];
 let active=0;
 let dirReady=false;

 async function ensureDir(){
  if(!dir||dirReady)return;
  await mkdir(dir,{recursive:true,mode:0o700});
  dirReady=true;
 }

 function runQueued(fn){
  return new Promise((ok,bad)=>{
   const run=()=>{
    active++;
    Promise.resolve().then(fn).then(ok,bad).finally(()=>{
     active--;
     const next=queue.shift();
     if(next)next();
    });
   };
   if(active<maxConcurrency)run();
   else queue.push(run);
  });
 }

 async function extractFrame(srcPath,outPath){
  const tmp=`${outPath}.${randomBytes(6).toString('hex')}.tmp`;
  const scale=`scale='min(${maxSide},iw)':'min(${maxSide},ih)':force_original_aspect_ratio=decrease`;
  const attempts=[
   ['-v','error','-nostdin','-y','-ss','0.1','-i',srcPath,'-frames:v','1','-vf',scale,'-q:v','4','-f','image2',tmp],
   ['-v','error','-nostdin','-y','-i',srcPath,'-frames:v','1','-vf',scale,'-q:v','4','-f','image2',tmp],
  ];
  try{
   for(const args of attempts){
    await rm(tmp,{force:true}).catch(()=>{});
    try{
     await execImpl('ffmpeg',args,{timeout:timeoutMs,windowsHide:true});
     const st=await stat(tmp).catch(()=>null);
     if(st&&st.isFile()&&st.size>0){
      await chmod(tmp,0o600).catch(()=>{});
      await rename(tmp,outPath);
      return {path:outPath,size:st.size,cached:false};
     }
    }catch{}
   }
   await rm(tmp,{force:true}).catch(()=>{});
   return null;
  }catch{
   await rm(tmp,{force:true}).catch(()=>{});
   return null;
  }
 }

 return {
  async getPoster(srcPath,cacheKey){
   if(!dir||!srcPath||!VALID_KEY.test(String(cacheKey||'')))return null;
   await ensureDir();
   const outPath=join(dir,`${cacheKey}.jpg`);
   const existing=await stat(outPath).catch(()=>null);
   if(existing&&existing.isFile()&&existing.size>0){
    return {path:outPath,size:existing.size,cached:true};
   }
   if(inFlight.has(cacheKey))return inFlight.get(cacheKey);
   const promise=runQueued(()=>extractFrame(srcPath,outPath)).finally(()=>inFlight.delete(cacheKey));
   inFlight.set(cacheKey,promise);
   return promise;
  },
 };
}
