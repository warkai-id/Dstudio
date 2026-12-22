/** Local disk content-addressed store for DEVELOPMENT and single-node staging ONLY.
 * Production requires durable private S3-compatible object storage.
 */
import {mkdir,open,rename,unlink,stat,readdir,readFile,writeFile} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
export class AssetIntegrityError extends Error {constructor(message){super(message);this.name='AssetIntegrityError';}}
const MAX_DEFAULT=30*1024*1024;
const PART_KEY_RE=/^[a-f0-9]{24}$/;
const STRONG_ETAG_RE=/^"[!#-~]{1,256}"$/;
const validPartKey=k=>typeof k==='string'&&PART_KEY_RE.test(k);
const isStrongEtag=v=>typeof v==='string'&&STRONG_ETAG_RE.test(v.trim());
async function hashAndCheckMp4(filePath){
  const hash=createHash('sha256');
  let header=Buffer.alloc(0);
  let bytes=0;
  for await (const chunk of createReadStream(filePath)){
    const buf=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
    bytes+=buf.length;
    if(header.length<16)header=Buffer.concat([header,buf.subarray(0,16-header.length)]);
    hash.update(buf);
  }
  if(bytes===0||header.length<12||header.toString('latin1',4,8)!=='ftyp'){
    throw new AssetIntegrityError('Not an ISO BMFF/MP4 file');
  }
  return {digest:hash.digest('hex'),bytes};
}
// Retensi hasil video: 72 jam (keputusan Mas Ardi 2 Des 2026; teks UI
// "Unduh MP4 sebelum terhapus"). Satu-satunya tempat angka ini hidup di
// store; engine memakai konstanta yang sama (video-engine.mjs).
export const RESULT_TTL_MS=72*60*60*1000;
export function createLocalVideoStore({root,maxBytes=MAX_DEFAULT,requireFfprobe=true}={}){
  if(typeof root!=='string'||!root.trim())throw new Error('Private storage root required');
  if(!Number.isSafeInteger(maxBytes)||maxBytes<1024||maxBytes>512*1024*1024)throw new Error('Invalid media maxBytes');
  const folder=resolve(root);
  const partialPaths=partKey=>({data:join(folder,`.partial-${partKey}`),meta:join(folder,`.partial-${partKey}.json`)});
  const removePartial=async(partKey)=>{
    if(!validPartKey(partKey))return;
    const {data,meta}=partialPaths(partKey);
    await unlink(data).catch(()=>{});
    await unlink(meta).catch(()=>{});
  };
  const probeMp4=async(filePath)=>{
    let media={durationSeconds:null,width:null,height:null};
    if(!requireFfprobe)return media;
    let data;
    try{
      const result=await exec('ffprobe',['-v','error','-show_streams','-show_format','-of','json',filePath],{timeout:12000,maxBuffer:1024*1024});
      data=JSON.parse(result.stdout);
    }catch{throw new AssetIntegrityError('ffprobe failed: unplayable or unsupported MP4');}
    const video=data.streams?.find(s=>s.codec_type==='video');
    const duration=Number(data.format?.duration);
    if(!video||!Number.isFinite(duration)||duration<=0||duration>3600||!Number.isSafeInteger(video.width)||!Number.isSafeInteger(video.height)||video.width<=0||video.height<=0)throw new AssetIntegrityError('Invalid video duration/dimensions');
    return {durationSeconds:duration,width:video.width,height:video.height};
  };
  const makeChunkReader=(stream,idleTimeoutMs)=>{
    const reader=stream.getReader();
    const readChunk=()=>{
      if(!Number.isFinite(idleTimeoutMs)||idleTimeoutMs<=0)return reader.read();
      return new Promise((resolveChunk,rejectChunk)=>{
        const timer=setTimeout(()=>{
          const err=Object.assign(new AssetIntegrityError('Video download stalled (no bytes received within idle timeout)'),{code:'VIDEO_DOWNLOAD_IDLE_TIMEOUT'});
          reader.cancel(err).catch(()=>{});
          rejectChunk(err);
        },idleTimeoutMs);
        reader.read().then(v=>{clearTimeout(timer);resolveChunk(v);},e=>{clearTimeout(timer);rejectChunk(e);});
      });
    };
    return {reader,readChunk};
  };
  return {storageType:'local-development-only',
    async readPartial(partKey){
      if(!validPartKey(partKey))return null;
      const {data,meta}=partialPaths(partKey);
      try{
        const s=await stat(data);
        if(!s.isFile()||s.size<=0)return null;
        const parsed=JSON.parse(await readFile(meta,'utf8'));
        const etag=typeof parsed?.etag==='string'?parsed.etag.trim():'';
        const totalBytes=parsed?.totalBytes;
        const source=parsed?.source;
        if(!isStrongEtag(etag)||!Number.isSafeInteger(totalBytes)||totalBytes>maxBytes||s.size>=totalBytes||source!=='origin')return null;
        return {partKey,offset:s.size,etag,totalBytes,source};
      }catch{return null;}
    },
    async clearPartial(partKey){await removePartial(partKey);},
    // Hapus file hasil yang sudah kedaluwarsa (> olderThanMs dari `now`).
    // Hanya menyentuh file yang dikenali store ini: <sha256>.mp4 (hasil),
    // <sha256>.mp4.preview.mp4 (turunan preview yang bisa dibuat ulang),
    // dan .partial-* basi (sisa ingest yang gagal/crash). File lain tidak
    // disentuh. `keep` = sha hasil yang masih hidup (job ready dalam
    // jendela retensi) — file itu dipertahankan berapa pun umurnya.
    // Best-effort per file; kembalikan nama file yang berhasil dihapus.
    async pruneExpired({olderThanMs=RESULT_TTL_MS,keep=new Set(),now=Date.now()}={}){
      let entries;
      try{entries=await readdir(folder);}catch(e){if(e.code==='ENOENT')return {removed:[]};throw e;}
      const cutoff=now-olderThanMs,removed=[];
      for(const name of entries){
        let sha=null;
        const result=/^([a-f0-9]{64})\.mp4$/.exec(name);
        const preview=/^([a-f0-9]{64})\.mp4\.preview\.mp4$/.exec(name);
        if(result)sha=result[1];
        else if(preview)sha=preview[1];
        else if(!name.startsWith('.partial-'))continue;
        if(sha&&keep.has(sha))continue;
        let s;try{s=await stat(join(folder,name));}catch{continue;}
        if(!s.isFile()||s.mtimeMs>cutoff)continue;
        try{await unlink(join(folder,name));removed.push(name);}catch{}
      }
      return {removed};
    },
    async ingest({stream,length=null,idleTimeoutMs=60000,onProgress=null,resume=null,savePartial=null}={}) {
      if(!stream?.getReader)throw new AssetIntegrityError('Web ReadableStream required');
      if(resume){
        if(!validPartKey(resume.partKey)||!isStrongEtag(resume.etag)||!Number.isSafeInteger(resume.offset)||resume.offset<=0||!Number.isSafeInteger(resume.totalBytes)||resume.totalBytes>maxBytes||resume.offset>=resume.totalBytes){
          throw new AssetIntegrityError('Invalid resume state');
        }
        if(length!==null&&(!Number.isSafeInteger(length)||length<1||resume.offset+length!==resume.totalBytes)){
          throw new AssetIntegrityError('Declared resume length mismatch');
        }
        await mkdir(folder,{recursive:true,mode:0o700});
        const {data:tmp}=partialPaths(resume.partKey);
        const pre=await stat(tmp).catch(()=>null);
        if(!pre?.isFile()||pre.size!==resume.offset)throw new AssetIntegrityError('Partial file size mismatch');
        const f=await open(tmp,'a',0o600);
        let size=resume.offset;let closed=false;let destroyPartial=false;
        try{
          const {reader,readChunk}=makeChunkReader(stream,idleTimeoutMs);
          try{for(;;){
            const {done,value}=await readChunk();if(done)break;
            if(!(value instanceof Uint8Array))throw new AssetIntegrityError('Malformed stream chunk');
            size+=value.byteLength;
            if(size>maxBytes||size>resume.totalBytes){
              destroyPartial=true;
              await reader.cancel().catch(()=>{});
              throw new AssetIntegrityError(size>maxBytes?'MP4 exceeds size limit':'Incomplete video download');
            }
            await f.writeFile(value);
            onProgress?.({bytes:size,totalBytes:resume.totalBytes});
          }}finally{reader.releaseLock();}
          if(size<resume.totalBytes){
            throw Object.assign(new AssetIntegrityError('Incomplete video download'),{code:'VIDEO_DOWNLOAD_INCOMPLETE'});
          }
          await f.sync();await f.close();closed=true;
          let digest,media;
          try{
            const checked=await hashAndCheckMp4(tmp);
            digest=checked.digest;
            media=await probeMp4(tmp);
          }catch(verifyErr){
            destroyPartial=true;
            throw verifyErr;
          }
          const path=join(folder,`${digest}.mp4`);
          try{await rename(tmp,path);}catch(e){if(e.code==='EEXIST')await unlink(tmp);else throw e;}
          await unlink(partialPaths(resume.partKey).meta).catch(()=>{});
          const saved=await stat(path);
          if(saved.size!==size)throw new AssetIntegrityError('Stored media length mismatch');
          return {sha256:digest,bytes:size,path,...media};
        }catch(e){
          if(!closed)await f.close().catch(()=>{});
          if(destroyPartial)await removePartial(resume.partKey);
          throw e;
        }
      }
      if(length!==null && (!Number.isSafeInteger(length)||length<1||length>maxBytes))throw new AssetIntegrityError('Declared file size invalid or too large');
      await mkdir(folder,{recursive:true,mode:0o700});
      const persistPart=Boolean(savePartial&&validPartKey(savePartial.partKey)&&isStrongEtag(savePartial.etag)&&Number.isSafeInteger(savePartial.totalBytes)&&savePartial.totalBytes>0&&savePartial.totalBytes<=maxBytes);
      const tmp=persistPart?partialPaths(savePartial.partKey).data:join(folder,`.partial-${randomUUID()}`);
      const metaPath=persistPart?partialPaths(savePartial.partKey).meta:null;
      const f=await open(tmp,persistPart?'w':'wx',0o600);
      if(persistPart){
        await writeFile(metaPath,JSON.stringify({etag:savePartial.etag.trim(),totalBytes:savePartial.totalBytes,source:savePartial.source||'origin'}),{mode:0o600});
      }
      const sha=createHash('sha256');
      let size=0;let header=Buffer.alloc(0);let closed=false;
      const {reader,readChunk}=makeChunkReader(stream,idleTimeoutMs);
      try {
        try {for (;;) {
          const {done,value}=await readChunk();if(done)break;
          if(!(value instanceof Uint8Array))throw new AssetIntegrityError('Malformed stream chunk');
          size+=value.byteLength;
          if(size>maxBytes) {await reader.cancel().catch(()=>{});throw new AssetIntegrityError('MP4 exceeds size limit');}
          if(header.length<16)header=Buffer.concat([header,Buffer.from(value).subarray(0,16-header.length)]);
          sha.update(value);await f.writeFile(value);
          onProgress?.({bytes:size,totalBytes:length});
        }} finally {reader.releaseLock();}
        if(size===0||header.length<12||header.toString('latin1',4,8)!=='ftyp')throw new AssetIntegrityError('Not an ISO BMFF/MP4 file');
        if(length!==null && size!==length)throw Object.assign(new AssetIntegrityError('Incomplete video download'),{code:'VIDEO_DOWNLOAD_INCOMPLETE'});
        await f.sync();await f.close();closed=true;
        const media=await probeMp4(tmp);
        const digest=sha.digest('hex');const path=join(folder,`${digest}.mp4`);
        try{await rename(tmp,path);}catch(e){if(e.code==='EEXIST')await unlink(tmp);else throw e;}
        if(persistPart)await unlink(metaPath).catch(()=>{});
        const saved=await stat(path);
        if(saved.size!==size)throw new AssetIntegrityError('Stored media length mismatch');
        return {sha256:digest,bytes:size,path,...media};
      } catch(e) {
        if(!closed)await f.close().catch(()=>{});
        const canKeepPartial=persistPart&&size>=12&&header.toString('latin1',4,8)==='ftyp'&&size<savePartial.totalBytes&&(e.code==='VIDEO_DOWNLOAD_IDLE_TIMEOUT'||e.code==='VIDEO_DOWNLOAD_INCOMPLETE'||!(e instanceof AssetIntegrityError));
        if(!canKeepPartial){
          await unlink(tmp).catch(()=>{});
          if(metaPath)await unlink(metaPath).catch(()=>{});
        }
        throw e;
      }
    }
  };
}
