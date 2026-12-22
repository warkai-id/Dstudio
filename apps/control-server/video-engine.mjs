import {validateVideoAttachments} from './video-attachment-policy.mjs';
import {makeGenerationDetail} from '../../packages/media/src/generation-detail.mjs';
import {happyWanVideoQuote} from './happywan-video-price.mjs';
import {validateStudioVideoReferences} from '../../packages/providers/src/studio-video-limits.mjs';
import {browserVideo} from '../../packages/media/src/browser-video.mjs';
import {openVideoLedger} from './video-ledger.mjs';
// Dramasaku video engine (Hubmodel saja). Manual paid submission with
// durable intent before dispatch. Kontrak model Hubmodel terverifikasi
// 2026-12-01; hanya rute Hubmodel yang aktif.
import {mkdir,readFile,writeFile,rename,stat,lstat} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomBytes,createHash} from 'node:crypto';
import {isIP} from 'node:net';
import {compileVideo,channelAdapter,origins,videoError,profiles,SHANGHAI_COS_TIMEOUT_MS,SHANGHAI_TICKET_TIMEOUT_MS,SHANGHAI_EDGE_TASK_RE} from '../../packages/providers/src/video-routes.mjs';
import {retryDelay} from '../../packages/providers/src/video-feedback.mjs';
import {createProviderConnectionTester} from './provider-connection.mjs';
import {IDR_PER_CNY} from './operator-view.mjs';
import {terminal,ownerOf,providerOf,openJob,usesSlot,initialControl,settingsUpdate,routeSummary,queueInfo,modelProvider,normalizeControl,modelEnabled,enabledRouteModels,clipLimit} from './video-control.mjs';
import {createVideoGate} from './video-gate.mjs';
import {createLocalVideoStore,RESULT_TTL_MS} from '../../packages/media/src/local-store.mjs';
const bad=(code,status=422)=>Object.assign(new Error(code),{code,status});
const jobId=/^[a-f0-9]{24}$/;
const done=new Set(['ready','failed','expired','cancelled']);
const STALE_UNCONFIRMED_MS=6*60*60*1000;
const importedTaskId=/^[a-zA-Z0-9][a-zA-Z0-9._-]{3,180}$/;
const accepted=new Set(['waiting','submission_unknown','submitted','queued','running','download_pending','ready','failed','expired','cancelled']);
export function approvedVideoResultUrl(value,hosts=[]){
 let u;try{u=new URL(value);}catch{throw bad('VIDEO_RESULT_URL_INVALID',502);}
 const known=hosts.filter(h=>/^[a-z0-9.-]+$/i.test(h)&&!h.startsWith('.')&&!h.endsWith('.'));
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||isIP(u.hostname)||u.hostname==='localhost'||u.hostname.endsWith('.local')||u.hostname.endsWith('.internal')||!known.includes(u.hostname.toLowerCase())||!/^\/[\w%/.,~+@!$&'()*;=:-]+$/i.test(u.pathname))throw bad('VIDEO_RESULT_HOST_NOT_APPROVED',409);
 return u;
}
export function createVideoEngine({root,keyPool,creditLedger=null,fetchImpl=fetch,enabled=false,capabilityVerified=false,readOnlyEnabled=false,allowedMediaHosts=[],archiveVideo=null,resolveAsset=()=>null,dispatchAsset=null,prepareDeliveryAssets=null,managed=false,channelFetch=fetchImpl,channelMediaHosts={},catalogFetch=fetchImpl,priceVideo=null,downloadIdleTimeoutMs=60000,downloadTotalTimeoutMs=900000,shanghaiCosFallback=process.env.DRAMASAKU_888API_SHANGHAI_FALLBACK!=='0',teamPilot=null,allowHtPilot=false,staging888Models=null,staging888Budget=null,maxOpenJobs=2,maxConcurrentSubmits=1,maxConcurrentDownloads=1,onJobReady=null}={}){
 const openJobLimit=Number.isInteger(maxOpenJobs)&&maxOpenJobs>=1?Math.min(50,maxOpenJobs):2;
 const submitLimit=Number.isInteger(maxConcurrentSubmits)&&maxConcurrentSubmits>=1?Math.min(10,maxConcurrentSubmits):1;
 const downloadLimit=Number.isInteger(maxConcurrentDownloads)&&maxConcurrentDownloads>=1?Math.min(10,maxConcurrentDownloads):1;
 if(typeof root!=='string'||!root||!keyPool||typeof fetchImpl!=='function')throw bad('VIDEO_ENGINE_CONFIG_INVALID');
 if(priceVideo!==null&&typeof priceVideo!=='function')throw bad('VIDEO_ENGINE_CONFIG_INVALID');
 const folder=resolve(root),index=join(folder,'video-jobs.json');let jobs=[],initialized=false,chain=Promise.resolve();
 const serial=fn=>{const r=chain.then(fn);chain=r.catch(()=>{});return r;};
 const preparePreview=browserVideo();
 const storage=createLocalVideoStore({root:join(folder,'mp4'),maxBytes:120*1024*1024,requireFfprobe:true});
 // Host hasil tambahan yang diizinkan admin (di luar host Hubmodel).
 const mediaHosts=[...allowedMediaHosts];
 let ledger=null;let control=initialControl(),revision=0;const sending=new Set(),polling=new Map(),outbound=new Set(),transfers=new Map();let closing=false;
 const tester=createProviderConnectionTester({keyPools:keyPool,fetchImpl:catalogFetch,cooldownMs:0});
 const catalogs=new Map();
async function channelCatalog(key,fresh=false){
  const cached=catalogs.get(key.id);
  if(cached?.pending)return cached.pending;
  if(!fresh&&cached&&Date.now()-cached.checked<30000)return cached;
  const pending=tester.test({keyId:key.id}).then(result=>({models:result.matchingVideoModels??[],candidates:result.catalogCandidates??[],connected:result.state==='connected',checked:Date.now()}),()=>({models:[],candidates:[],connected:false,checked:Date.now()}));
  catalogs.set(key.id,{pending});
  const entry=await pending;catalogs.set(key.id,entry);return entry;
 }
 async function channelModels(key,fresh=false){return (await channelCatalog(key,fresh)).models;}
 // Batas waktu hasil: 72 jam sejak job berstatus ready (jangkar updatedAt —
 // download() mengisinya tepat saat transisi ke ready, dan init() sudah
 // memakai jangkar yang sama untuk arsip ulang). Setelah itu file MP4
 // dihapus sweeper dan job berstatus 'expired'.
 const resultExpiresAt=j=>{if(j.status!=='ready')return null;const t=Date.parse(j.updatedAt||'');return Number.isFinite(t)?new Date(t+RESULT_TTL_MS).toISOString():null;};
 const stagingJobs=()=>jobs.filter(j=>j.teamBudgetMode&&providerOf(j)==='888api');
 const stagingDispatchBlock=(j,teamJobs=stagingJobs())=>{
  if(teamJobs.some(x=>(x.submitCooldownUntil??0)>Date.now()))return 'provider_busy';
  const committed=teamJobs.filter(x=>x.status!=='waiting'&&(openJob(x)||(x.status==='ready'&&!x.settledAt)))
   .reduce((sum,x)=>sum+(x.stagingReservedCents??Infinity),0);
  if(!Number.isSafeInteger(j.stagingReservedCents)||j.stagingReservedCents<=0||
     committed+j.stagingReservedCents>(staging888Budget?.()??0))return 'budget';
  return null;
 };
 const pub=j=>({id:j.id,...(j.autoClosedAt?{autoClosedAt:j.autoClosedAt}:{}),provider:providerOf(j),ownerId:ownerOf(j),progress:j.progress??null,downloadActive:transfers.has(j.id),downloadBytes:j.downloadBytes??0,downloadTotalBytes:j.downloadTotalBytes??null,stageLabel:j.status==='download_pending'?'render_completed_downloading':j.status==='ready'?'media_ready':j.status,httpStatus:j.httpStatus??null,feedback:j.feedback??j.pollError??null,sentAt:j.sentAt??null,...(j.teamBudgetMode&&staging888Models&&j.status==='waiting'?{position:stagingJobs().filter(x=>x.status==='waiting').indexOf(j)+1,etaSeconds:null,routePaused:false,dispatchBlock:stagingDispatchBlock(j)}:queueInfo(j,jobs,control.routes[providerOf(j)])),source:j.source||'local_generation',model:j.model,mode:j.mode||null,...(j.inputSummary?{inputSummary:j.inputSummary}:{}),...(j.submitDiagnostics?{submitDiagnostics:j.submitDiagnostics}:{}),createdAt:j.createdAt,updatedAt:j.updatedAt,expiresAt:resultExpiresAt(j),status:sending.has(j.id)?'sending':j.status,providerTaskId:j.providerTaskId||null,mediaSha256:j.mediaSha256||null,mediaBytes:j.mediaBytes||null,mediaDuration:j.mediaDuration||null,assetId:j.assetId&&resolveAsset(j.assetId)?j.assetId:null,assetError:j.assetError||null,previewError:j.previewError??null,errorCode:j.errorCode||null,resultHost:j.resultHost||null,needsSettlement:j.needsSettlement===true,settleError:j.settleError||null});
 const ready=()=>{if(!initialized)throw bad('VIDEO_NOT_INITIALIZED',503);};
 const find=id=>{if(!jobId.test(id||''))throw bad('VIDEO_JOB_NOT_FOUND',404);const j=jobs.find(x=>x.id===id);if(!j)throw bad('VIDEO_JOB_NOT_FOUND',404);return j;};
 async function save(){if(ledger){ledger.write(jobs,{control,revision});return;}const tmp=join(folder,`.video-${randomBytes(8).toString('hex')}.tmp`);await writeFile(tmp,JSON.stringify({version:1,jobs,control,revision}),{flag:'wx',mode:0o600});await rename(tmp,index);}
 async function adapter(j){const provider=providerOf(j);const secret=await keyPool.getForInternalTask(j.keyId,'video',provider);return channelAdapter(provider,secret,channelFetch);}
 async function accounts(provider=null){const pool=await keyPool.list();const allowed=provider?[provider]:['hubmodel','888api'];return pool.pools.find(p=>p.id==='video')?.keys.filter(k=>allowed.includes(k.provider)&&k.enabled)||[];}
 // Tanpa batas harian (perintah Mas 3 Des 2026 08:54 WIB): yang membatasi
 // hanyalah saldo user. checkDispatch kini hanya mencegah duplikat —
 // request yang sama dengan job yang belum selesai tidak dikirim dua kali.
 function checkDispatch(hash){
  if(jobs.some(j=>j.requestHash===hash&&!done.has(j.status)))throw bad('VIDEO_DUPLICATE_JOB',409);
 }
 async function archive(j){
  if(!archiveVideo||j.assetId)return;
  try{
   const path=join(folder,'mp4',j.mediaSha256+'.mp4');
   const asset=await archiveVideo(path,j.id,j.projectId??null,j.generationDetail??null,j.ownerId??null);
   j.assetId=asset.id;j.assetError=null;delete j.generationDetail;
  }catch(e){j.assetError=e.code==='LOCAL_STORAGE_QUOTA'?e.code:'VIDEO_ASSET_SAVE_FAILED';}
  await save();
 }
 function snapshotPrice(provider,model,resolution=null){
  // Snapshot tarif yang dipakai saat hold: dicatat di job agar settle memakai
  // versi harga yang sama, bukan harga katalog yang mungkin sudah berubah.
  // Resolver yang rusak/tidak ada -> null (bukan gagal submit).
  if(typeof priceVideo!=='function')return null;
  try{
   const price=priceVideo({provider,model,resolution});
   if(!price||typeof price!=='object')return null;
   const unitPrice=String(price.unitPrice||'');
   if(!/^\d{1,9}(\.\d{1,6})?$/.test(unitPrice))return null;
   if(!Number.isSafeInteger(price.blockSize)||price.blockSize<1)return null;
   if(!['per-second','per-submit'].includes(price.basis))return null;
   return {unitPrice,blockSize:price.blockSize,basis:price.basis,source:String(price.source||'provider-catalog')};
  }catch{return null;}
 }
 // Estimasi live (hold) dari tarif snapshot yang SAMA dengan yang dipakai
 // settle: per-detik x durasi ter-clamp 1-30 (rumus dan pembulatan sama
 // dengan researchPrice di operator-view.mjs); flat = tarif flat apa pun
 // durasinya. null bila model tidak punya tarif terverifikasi — pemanggil
 // jatuh kembali ke quote (plafon) seperti sebelum patch ini (D6).
 function estimateFor(provider,model,seconds,referenceVideoSeconds,resolution=null){
  const price=snapshotPrice(provider,model,resolution);
  if(!price)return null;
  const cny=Number(price.unitPrice);
  const hw=provider==='888api'&&model==='HappyWan-720p'?happyWanVideoQuote(seconds,referenceVideoSeconds,cny):null;
  if(hw)return Math.round(hw.costMicros*IDR_PER_CNY/1e6);
  if(!Number.isFinite(cny)||cny<=0)return null;
  if(price.basis==='per-submit')return Math.round(cny*IDR_PER_CNY);
  const maxSec=profiles.find(p=>p.id===model)?.maxDuration??30;
  const s=Math.min(maxSec,Math.max(1,Math.floor(Number(seconds)||5)));
  return Math.round(cny*s*IDR_PER_CNY);
 }
 // Estimasi termurah job apa pun yang bisa jalan di route ini: model aktif
 // termurah pada durasi minimumnya. Gate status/submit memakai ini —
 // bukan quote — supaya kredit di bawah plafon tetap bisa generate model
 // murah (data nyata Mas 2 Des 2026: kredit route Rp22.261 < plafon
 // Rp50.000, tapi estimasi Tes A S 10 dtk hanya Rp9.597).
 function routeMinEstimate(provider){
  const route=control.routes[provider];
  if(!route)return null;
  let min=null;
  for(const id of enabledRouteModels(provider,route)){
   const m=profiles.find(p=>p.id===id);
   if(!m)continue;
   const e=estimateFor(provider,id,m.minDuration);
   if(e!=null&&(min==null||e<min))min=e;
  }
  return min;
 }
 async function autoSettle(j){
  if(j.settledAt)return;
  if(j.teamBudgetMode){
   if(typeof onJobReady==='function'){
    try{
     await onJobReady(j);
     j.needsSettlement=false;j.settleError=null;j.settledAt=new Date().toISOString();
    }catch(e){
     j.needsSettlement=true;j.settleError=e.code||'VIDEO_AUTO_SETTLE_FAILED';
    }
    await save();
   }
   return;
  }
  if(j.teamPaidPilot){j.needsSettlement=true;j.settleError='PILOT_RECEIPT_UNMATCHED';await save();return;}
  // Auto-settle hanya untuk job yang masih menahan dana user (usage 'pending').
  // Job impor tidak pernah hold; baris settled/overrun/released adalah
  // wilayah admin. MP4 yang sudah terverifikasi TIDAK PERNAH hilang hanya
  // karena settle gagal: hold ditandai needs_settlement untuk settle manual.
  if(!creditLedger?.settle)return;
  if(typeof creditLedger.canSend==='function'&&!creditLedger.canSend(j.id))return;
  const price=j.price||null;
  const lot=typeof creditLedger.lotForOwner==='function'?creditLedger.lotForOwner(ownerOf(j),providerOf(j)):null;
  const seconds=Number.isFinite(j.mediaDuration)?Math.max(0,Math.round(j.mediaDuration)):null;
  const quantity=price?.basis==='per-submit'?1:seconds;
  if(!price||!lot||quantity===null||!j.providerTaskId){
   j.needsSettlement=true;
   j.settleError=!price?'VIDEO_PRICE_UNAVAILABLE':!lot?'VIDEO_LOT_UNAVAILABLE':!j.providerTaskId?'VIDEO_TASK_ID_MISSING':'VIDEO_DURATION_UNKNOWN';
   await save();return;
  }
  try{
   // evidence = providerTaskId (unik per provider): settle idempotent,
   // pemanggilan kedua dengan bukti yang sama adalah no-op di ledger.
   creditLedger.settle({job:j.id,method:'measured',evidence:j.providerTaskId,lot,quantity,unitPrice:price.unitPrice,blockSize:price.blockSize});
   j.needsSettlement=false;j.settleError=null;j.settledAt=new Date().toISOString();
  }catch(e){
   j.needsSettlement=true;j.settleError=e.code||'VIDEO_AUTO_SETTLE_FAILED';
  }
  await save();
 }
 const STRONG_ETAG_RE=/^"[!#-~]{1,256}"$/;
 const isStrongEtag=v=>typeof v==='string'&&STRONG_ETAG_RE.test(v.trim());
 const parseContentRange=(header)=>{
  const m=/^bytes\s+(\d+)-(\d+)\/(\d+)$/i.exec(String(header||'').trim());
  if(!m)return null;
  const start=Number(m[1]),end=Number(m[2]),total=Number(m[3]);
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||!Number.isSafeInteger(total))return null;
  if(start<0||end<start||end>=total||total<=0)return null;
  return {start,end,total};
 };
 const assertIdentityEncoding=(res)=>{
  const enc=String(res.headers.get('content-encoding')||'').trim().toLowerCase();
  if(enc&&enc!=='identity')throw bad('VIDEO_CONTENT_ENCODING_UNSUPPORTED',502);
 };
 const isValidVideoContentType=(res)=>['video/mp4','application/octet-stream','binary/octet-stream'].includes((res.headers.get('content-type')||'').split(';')[0].trim().toLowerCase());
 const isRetryableForShanghai=(err)=>{
  if(closing||!err)return false;
  if(err.permanent===true)return false;
  if(['VIDEO_RESULT_HOST_NOT_APPROVED','VIDEO_RESULT_URL_INVALID','VIDEO_TASK_ID_MISSING','VIDEO_ACCESS','VIDEO_RESULT_EXPIRED','VIDEO_CONTENT_ENCODING_UNSUPPORTED'].includes(err.code))return false;
  return true;
 };
 async function finalizeDownload(j,media,route){
  if(managed){try{await preparePreview(join(folder,'mp4',media.sha256+'.mp4'));j.previewError=null;}
  catch{j.previewError='VIDEO_PREVIEW_CONVERSION_FAILED';}}
  j.status='ready';j.progress=100;j.downloadBytes=media.bytes;j.downloadTotalBytes=media.bytes;j.mediaSha256=media.sha256;j.mediaBytes=media.bytes;j.mediaDuration=media.durationSeconds;j.downloadRoute=route;j.httpStatus=null;j.errorCode=null;j.retryAt=0;
 }
 async function download(j,url){
  if(j.status==='ready')return pub(j);
  if(closing||transfers.size>=downloadLimit)return pub(j);
  const transfer=new AbortController();transfers.set(j.id,transfer);
  try{
   const provider=providerOf(j);
   const providerOrigin=origins[provider]?new URL(origins[provider]).origin:null;
   const providerHost=providerOrigin?new URL(providerOrigin).hostname.toLowerCase():null;
   const hosts=[...(providerHost?[providerHost]:[]),...(channelMediaHosts[provider]??[]),...mediaHosts];
   const transport=channelFetch;
   const signal=AbortSignal.any([transfer.signal,AbortSignal.timeout(downloadTotalTimeoutMs)]);
   const parseDownloadUrl=(raw)=>{
    if(typeof raw!=='string')return null;
    const trimmed=raw.trim();
    if(!trimmed)return null;
    if(trimmed.startsWith('/')&&!trimmed.startsWith('//')){
     if(!providerOrigin)return null;
     try{const u=new URL(trimmed,providerOrigin);return u.origin===providerOrigin?u:null;}catch{return null;}
    }
    try{return new URL(trimmed);}catch{return null;}
   };
   const attemptOrigin=async()=>{
    const parsed=parseDownloadUrl(url);
    const partial=typeof storage.readPartial==='function'?await storage.readPartial(j.id):null;
    let r;
    if(parsed){
     const rawHost=parsed.hostname.toLowerCase();j.resultHost=rawHost;
     const safe=approvedVideoResultUrl(parsed.href,hosts);
     // Auth header HANYA bila URL persis di origin provider resmi (tidak pernah bocor ke CDN pihak ketiga).
     const headers={accept:'video/mp4','accept-encoding':'identity'};
     const isOriginContent=Boolean(providerOrigin&&safe.origin===providerOrigin&&/\/content(?:$|\?)/.test(safe.pathname));
     if(isOriginContent&&j.keyId){
      const secret=await keyPool.getForInternalTask(j.keyId,'video',provider);
      headers.authorization='Bearer '+secret;
     }
     if(isOriginContent&&partial){
      headers.range='bytes='+partial.offset+'-';
      headers['if-range']=partial.etag;
     }
     r=await transport(safe.href,{method:'GET',headers,redirect:'manual',signal});
    }else{
     // Jalur resmi GET .../content dengan Task ID yang sama (tanpa re-POST; auth hanya ke origin provider).
     if(!j.providerTaskId)throw url?bad('VIDEO_RESULT_URL_INVALID',502):bad('VIDEO_TASK_ID_MISSING',409);
     const a=await adapter(j);
     j.resultHost=providerHost;
     r=await a.content(j.providerTaskId,{
      signal,
      ...(partial?{range:'bytes='+partial.offset+'-',ifRange:partial.etag}:{}),
     });
    }
    for(let redirects=0;r.status>=300&&r.status<400&&redirects<3;redirects++){
     const location=r.headers.get('location');await r.body?.cancel();
     if(!location)throw bad('VIDEO_RESULT_URL_INVALID',502);
     const resolved=new URL(location,providerOrigin||undefined).href;
     try{j.resultHost=new URL(resolved).hostname.toLowerCase();}catch{}
     const next=approvedVideoResultUrl(resolved,hosts);
     // Redirect TIDAK pernah membawa header Authorization ke host lain.
     r=await transport(next.href,{method:'GET',headers:{accept:'video/mp4','accept-encoding':'identity'},redirect:'manual',signal});
    }
    if(r.status===429){
     const ms=retryDelay(r.headers);await r.body?.cancel();
     throw Object.assign(bad('VIDEO_DOWNLOAD_RATE_LIMITED',429),{httpStatus:429,retryMs:ms});
    }
    if(r.status===401||r.status===403){
     await r.body?.cancel();
     throw Object.assign(bad('VIDEO_ACCESS',r.status),{httpStatus:r.status,permanent:true});
    }
    if(r.status===404||r.status===410){
     await r.body?.cancel();
     throw Object.assign(bad('VIDEO_RESULT_EXPIRED',r.status),{httpStatus:r.status,permanent:r.status===410});
    }
    if((r.status!==200&&r.status!==206)||!r.body){
     await r.body?.cancel();
     throw Object.assign(bad('VIDEO_VIDEO_FETCH_FAILED',502),{httpStatus:r.status});
    }
    assertIdentityEncoding(r);
    if(!isValidVideoContentType(r)){await r.body?.cancel();throw bad('VIDEO_VIDEO_FETCH_FAILED',502);}
    const length=r.headers.get('content-length');const size=length===null?null:Number(length);
    const rawEtag=(r.headers.get('etag')||'').trim();
    const strongEtag=isStrongEtag(rawEtag)?rawEtag:null;
    if(r.status===206){
     const range=parseContentRange(r.headers.get('content-range'));
     if(!partial||!range||range.start!==partial.offset||range.end!==range.total-1||range.total!==partial.totalBytes||(strongEtag&&strongEtag!==partial.etag)||(size!==null&&size!==range.total-partial.offset)){
      await r.body?.cancel();
      await storage.clearPartial?.(j.id);
      throw bad('VIDEO_RESUME_MISMATCH',502);
     }
     j.downloadBytes=partial.offset;j.downloadTotalBytes=partial.totalBytes;
     const media=await storage.ingest({stream:r.body,length:size,idleTimeoutMs:downloadIdleTimeoutMs,resume:partial,onProgress:({bytes,totalBytes})=>{j.downloadBytes=bytes;if(totalBytes)j.downloadTotalBytes=totalBytes;}});
     await finalizeDownload(j,media,'origin');
     return;
    }
    j.downloadBytes=0;j.downloadTotalBytes=Number.isSafeInteger(size)&&size>0?size:null;
    const savePartial=strongEtag&&Number.isSafeInteger(size)&&size>0?{partKey:j.id,etag:strongEtag,totalBytes:size,source:'origin'}:null;
    const media=await storage.ingest({stream:r.body,length:size,idleTimeoutMs:downloadIdleTimeoutMs,savePartial,onProgress:({bytes,totalBytes})=>{j.downloadBytes=bytes;if(totalBytes)j.downloadTotalBytes=totalBytes;}});
    await finalizeDownload(j,media,'origin');
   };
   const attemptShanghaiFallback=async()=>{
    const a=await adapter(j);
    if(typeof a.shanghaiCosTicket!=='function')return false;
    const ticketSignal=AbortSignal.any([transfer.signal,AbortSignal.timeout(SHANGHAI_TICKET_TIMEOUT_MS)]);
    const ticket=await a.shanghaiCosTicket(j.providerTaskId,{signal:ticketSignal});
    if(!ticket?.url)return false;
    const shRes=await transport(ticket.url,{
     method:'GET',
     headers:{accept:'video/mp4','accept-encoding':'identity'},
     redirect:'manual',
     signal,
    });
    if(shRes.status!==200||!shRes.body){await shRes.body?.cancel();return false;}
    assertIdentityEncoding(shRes);
    if(!isValidVideoContentType(shRes)){await shRes.body?.cancel();return false;}
    const length=shRes.headers.get('content-length');const size=length===null?null:Number(length);
    j.downloadBytes=0;j.downloadTotalBytes=Number.isSafeInteger(size)&&size>0?size:null;
    const media=await storage.ingest({
     stream:shRes.body,
     length:size,
     idleTimeoutMs:Math.max(downloadIdleTimeoutMs,SHANGHAI_COS_TIMEOUT_MS),
     onProgress:({bytes,totalBytes})=>{j.downloadBytes=bytes;if(totalBytes)j.downloadTotalBytes=totalBytes;},
    });
    await storage.clearPartial?.(j.id);
    j.resultHost='47.116.72.61';
    await finalizeDownload(j,media,'sh-cos-v1');
    return true;
   };
   try{
    await attemptOrigin();
   }catch(primaryErr){
    let recovered=false;
    if(provider==='888api'&&shanghaiCosFallback&&j.providerTaskId&&SHANGHAI_EDGE_TASK_RE.test(j.providerTaskId)&&isRetryableForShanghai(primaryErr)){
     try{recovered=await attemptShanghaiFallback();}catch{recovered=false;}
    }
    if(!recovered)throw primaryErr;
   }
  }catch(e){
   j.status='download_pending';
   j.httpStatus=Number.isInteger(e.httpStatus)?e.httpStatus:null;
   j.errorCode=e.code||(e.name==='TimeoutError'||e.name==='AbortError'?'VIDEO_DOWNLOAD_TIMEOUT':'VIDEO_DOWNLOAD_FAILED');
   if(e.permanent===true){
    j.retryAt=Date.now()+24*60*60*1000;
   }else if(j.errorCode==='VIDEO_DOWNLOAD_RATE_LIMITED'){
    j.retryAt=Date.now()+Math.max(60000,Math.min(300000,Number(e.retryMs)||0));
   }else if(j.errorCode==='VIDEO_RESULT_HOST_NOT_APPROVED'){
    j.retryAt=Date.now()+300000;
   }else{
    j.retryAt=Date.now()+60000;
   }
  }finally{transfers.delete(j.id);}
  j.updatedAt=new Date().toISOString();await save();if(j.status==='ready'){await archive(j);await autoSettle(j);}return pub(j);
 }
 function releaseWaiting(j){
  if(j.teamPaidPilot)j.released=true;
  else if(j.quote){control.routes[providerOf(j)].credit+=j.quote;j.released=true;revision++;}
  delete j.input;delete j.generationDetail;
 }
 async function claim(j){
  const provider=providerOf(j);
  let plan,reserved;
  try{
   if(j.teamPaidPilot&&!teamPilot.canSend(j.id))throw bad('PILOT_DISPATCH_REVOKED',409);
   if(creditLedger&&!creditLedger.canSend(j.id))throw bad('CREDIT_APPROVAL_REQUIRED',409);
   validateVideoAttachments(j.input,resolveAsset);
   plan=compileVideo(j.input,resolveAsset,{forDispatch:true,allowHtPilot});
   if(plan.requestHash!==j.requestHash)throw bad('VIDEO_REQUEST_CHANGED',409);
   if(dispatchAsset)plan=compileVideo(j.input,dispatchAsset,{forDispatch:true,allowHtPilot});
   reserved=await keyPool.reserveForInternalDispatch('video',provider,{authorize:async key=>{
    const htAllowed=allowHtPilot&&j.model==='seedance-2.5-HT（满血·官链）';
    // Model yang sakelar admin-nya OFF tidak dipakai dispatch (§5.3).
    if(!modelEnabled(control.routes[provider],j.model))throw bad('VIDEO_MODEL_NOT_AVAILABLE',409);
    // Model harus ada di katalog live key (Periksa Koneksi) dan sakelar
    // admin-nya ON — tidak ada fallback diam-diam ke model lain.
    const cat=await channelCatalog(key,true);
    const verified=htAllowed?(cat.candidates||[]).map(c=>c.id):cat.models;
    if(!verified.includes(j.model))throw bad('VIDEO_MODEL_NOT_AVAILABLE',409);
   }});
  }catch(e){releaseWaiting(j);if(!managed)jobs.splice(jobs.indexOf(j),1);j.status='failed';j.errorCode=e.code??'VIDEO_PREFLIGHT_FAILED';await save();if(j.teamPaidPilot)teamPilot.release(j.id);else creditLedger?.release(j.id);if(!managed)throw e;return;}
  const refAssets=(j.input?.assets||[]).map(ref=>resolveAsset(ref?.assetId)).filter(Boolean);
  const localRefAssets=refAssets.filter(a=>!a.providerReference||a.providerReference.includes('/reference-media/'));
  const refStats={
   originalBytes:refAssets.reduce((sum,a)=>sum+(Number.isSafeInteger(a?.bytes)?a.bytes:0),0),
   deliveryBytes:refAssets.reduce((sum,a)=>sum+(Number.isSafeInteger(a?.bytes)?a.bytes:0),0),
   optimizedCount:0,
  };
  if(typeof prepareDeliveryAssets==='function'&&localRefAssets.length){
   try{
    const prepared=await prepareDeliveryAssets(localRefAssets);
    if(prepared&&Number.isSafeInteger(prepared.deliveryBytes)){
     const extBytes=refAssets.filter(a=>!localRefAssets.includes(a)).reduce((sum,a)=>sum+(Number.isSafeInteger(a?.bytes)?a.bytes:0),0);
     refStats.originalBytes=prepared.originalBytes+extBytes;
     refStats.deliveryBytes=prepared.deliveryBytes+extBytes;
     refStats.optimizedCount=prepared.optimizedCount??0;
    }
   }catch{/* non-fatal: fall back to original files */}
  }
  j.sentAt=new Date().toISOString();j.keyId=reserved.keyId;j.status='submission_unknown';delete j.input;
  await save();
  sending.add(j.id);
  return async()=>{
  let shouldReleaseLedger=false;
  const a=channelAdapter(provider,reserved.secret,channelFetch);
  const timeoutMs=typeof a.submitTimeoutFor==='function'?a.submitTimeoutFor(plan):null;
  const submitStart=Date.now();
  try{
   if(j.teamPaidPilot)teamPilot.beginSend(j.id,reserved.keyId);
   const r=await a.submit(plan);j.providerTaskId=r.providerTaskId;j.status='submitted';j.errorCode=null;
   j.submitDiagnostics={
    durationMs:Math.max(0,Date.now()-submitStart),
    timeoutMs,
    errorName:null,
    networkCode:null,
    httpStatus:200,
    referenceBytesOriginal:refStats.originalBytes,
    referenceBytesDelivery:refStats.deliveryBytes,
    referenceOptimizedCount:refStats.optimizedCount,
    outcome:'accepted',
   };
   if(j.happyWanBilling&&Number.isSafeInteger(j.stagingReservedCents))j.stagingReservedCents=j.happyWanBilling.settlementCents;
  }catch(e){
   const durationMs=Math.max(0,Date.now()-submitStart);
   const status=Number.isInteger(e.status)&&e.status>=400&&e.status<=599?e.status:null;
   const errorName=typeof e?.name==='string'&&e.name?e.name:null;
   const networkCode=typeof e?.cause?.code==='string'?e.cause.code:(typeof e?.code==='string'&&!/^VIDEO_/.test(e.code)?e.code:null);
   const isTimeout=errorName==='TimeoutError'||errorName==='AbortError'||networkCode==='UND_ERR_HEADERS_TIMEOUT'||networkCode==='UND_ERR_CONNECT_TIMEOUT'||networkCode==='ETIMEDOUT';
   if((e.definitelyNotAccepted===true||e.notSent===true)&&!j.providerTaskId){
    j.status='failed';j.errorCode=e.feedback||'VIDEO_PROMPT_TOO_LONG';j.feedback=e.feedback??null;j.httpStatus=status;
    j.submitDiagnostics={durationMs,timeoutMs,errorName,networkCode,httpStatus:status,referenceBytesOriginal:refStats.originalBytes,referenceBytesDelivery:refStats.deliveryBytes,referenceOptimizedCount:refStats.optimizedCount,outcome:'rejected'};
    if(!j.released)releaseWaiting(j);
    if(creditLedger||j.teamPaidPilot){j.ledgerReleasePending=true;shouldReleaseLedger=true;}
   }else{
    j.errorCode='VIDEO_SUBMISSION_UNKNOWN';j.feedback=e.feedback??null;j.httpStatus=status;
    j.submitDiagnostics={durationMs,timeoutMs,errorName,networkCode,httpStatus:status,referenceBytesOriginal:refStats.originalBytes,referenceBytesDelivery:refStats.deliveryBytes,referenceOptimizedCount:refStats.optimizedCount,outcome:isTimeout?'timeout':status?'http_error':networkCode?'network_error':'unknown'};
    if(j.teamBudgetMode&&staging888Models&&status===429)
     j.submitCooldownUntil=Date.now()+Math.max(60_000,Number.isFinite(e.retryMs)?e.retryMs:0);
   }
  }finally{sending.delete(j.id);}
  // Persist terminal decision BEFORE releasing ledger so crash between steps recovers idempotently.
  j.updatedAt=new Date().toISOString();await save();
  if(shouldReleaseLedger&&j.ledgerReleasePending){
   if(j.teamPaidPilot)teamPilot.release(j.id);else creditLedger?.release(j.id);
   j.ledgerReleasePending=false;
   j.updatedAt=new Date().toISOString();
   await save();
  }
  };
 }
 const engine=Object.freeze({
  async init(){
   await mkdir(folder,{recursive:true,mode:0o700});
   if(managed)ledger=await openVideoLedger(folder);
   const stored=ledger?.read();
   if(stored){jobs=stored.jobs;control=normalizeControl(stored.control);revision=stored.revision;}
   else try{
    const s=await lstat(index);if(!s.isFile()||s.isSymbolicLink()||s.size>64000000)throw bad('VIDEO_HISTORY_CORRUPT');
    const d=JSON.parse(await readFile(index,'utf8'));
    if(d.version!==1||!Array.isArray(d.jobs)||d.jobs.length>500||d.jobs.some(j=>!j||!jobId.test(j.id)||(!accepted.has(j.status)&&j.status!=='succeeded')))throw bad('VIDEO_HISTORY_CORRUPT');
    control=normalizeControl(d.control??initialControl());revision=d.revision??0;
    // Older imports could stop between provider success and download_pending.
    // Recover by polling/downloading the SAME task; never send a new paid POST.
    const recovered=d.jobs.some(j=>j.status==='succeeded');
    jobs=d.jobs.map(j=>j.status==='succeeded'?{...j,status:'download_pending',errorCode:null}:j);
    if(recovered||managed)await save();
   }catch(e){if(e.code!=='ENOENT')throw e;await save();}
   let recoveredReleases=false;
   for(const j of jobs.filter(j=>j.status==='failed'&&j.released===true&&j.ledgerReleasePending===true&&!j.providerTaskId)){
    if(j.teamPaidPilot)teamPilot?.release(j.id);else creditLedger?.release(j.id);
    j.ledgerReleasePending=false;
    recoveredReleases=true;
   }
   if(recoveredReleases)await save();
   for(const j of jobs.filter(j=>j.status==='ready'&&!j.assetId&&!j.assetError&&Date.now()-Date.parse(j.updatedAt)<72*3600000))await archive(j);
   initialized=true;
  },
  // Only known provider task IDs are polled. A restart must never resubmit a job.
  async close(){closing=true;for(const transfer of transfers.values())transfer.abort();await chain;await Promise.allSettled([...outbound,...polling.values()]);ledger?.close();ledger=null;},
  // Auto-reset 72 jam (spec dramasaku-auto-reset-spec.md): job `ready`
  // yang umurnya > 72 jam sejak selesai (jangkar updatedAt) berubah jadi
  // 'expired', lalu file MP4-nya dihapus dari disk. Baris job + catatan
  // settle/kredit TIDAK dihapus — hanya file hasil. File dipertahankan
  // bila sha-nya milik job ready yang masih dalam jendela (keep-set),
  // jadi unduhan/attach yang sedang berjalan tidak terganggu. Urutan
  // aman: tandai expired + simpan DULU, baru hapus file. `now` bisa
  // diinjeksi supaya tes deterministik (tanpa sleep). No-op bila engine
  // belum init — sweeper latar tidak boleh menggagalkan start konsol.
  async closeStaleStagingJobs({now=Date.now()}={}){
   if(!initialized||!staging888Models)return {unsent:0,unverified:0};
   return serial(async()=>{
    const cutoff=now-STALE_UNCONFIRMED_MS,at=new Date(now).toISOString(),changes=[];
    let unsent=0,unverified=0;
    for(const j of stagingJobs()){
     const since=Date.parse(j.sentAt||j.createdAt||'');
     if(!Number.isFinite(since)||since>cutoff||j.providerTaskId||sending.has(j.id)||j.autoClosedAt)continue;
     if(j.status==='waiting'&&!j.sentAt){
      changes.push([j,{...j}]);releaseWaiting(j);j.status='cancelled';j.errorCode='VIDEO_QUEUE_TIMEOUT_NOT_SENT';j.updatedAt=at;unsent++;
     }else if(j.status==='submission_unknown'){
      changes.push([j,{...j}]);j.autoClosedAt=at;unverified++;
     }
    }
    if(changes.length)try{await save();}catch(e){for(const [j,old] of changes){for(const k of Object.keys(j))delete j[k];Object.assign(j,old);}throw e;}
    return {unsent,unverified};
   });
  },
  async expireResults({now=Date.now()}={}){
    if(!initialized)return {expired:[],removed:[]};
    return serial(async()=>{
      const cutoff=now-RESULT_TTL_MS,expired=[];
      for(const j of jobs){
        if(j.status!=='ready'||!j.mediaSha256)continue;
        const readyAt=Date.parse(j.updatedAt||'');
        if(!Number.isFinite(readyAt)||readyAt>cutoff)continue;
        j.status='expired';j.updatedAt=new Date(now).toISOString();expired.push(j.id);
      }
      const live=new Set(jobs.filter(j=>j.status==='ready'&&j.mediaSha256).map(j=>j.mediaSha256));
      const {removed}=await storage.pruneExpired({olderThanMs:RESULT_TTL_MS,keep:live,now});
      if(expired.length)await save();
      return {expired,removed};
    });
  },
  usesAsset(id){return jobs.some(j=>j.status==='waiting'&&j.input?.assets?.some(ref=>ref.assetId===id));},
  removeKey(id){return serial(async()=>{
   const blocker=jobs.find(j=>j.keyId===id&&!terminal.has(j.status));
   if(blocker)return {deleted:false,reason:'KEY_IN_USE_BY_JOB',jobId:blocker.id};
   try{await keyPool.remove(id);}catch(e){return {deleted:false,reason:e?.code==='KEY_NOT_FOUND'||e?.code==='INVALID_KEY_ID'?'KEY_NOT_FOUND':'VAULT_WRITE_FAILED'};}
   const after=await keyPool.list();
   if(after.pools.some(p=>p.keys.some(k=>k.id===id)))return {deleted:false,reason:'VAULT_WRITE_FAILED'};
   return {deleted:true,id};
  });},
  job(id){ready();return pub(find(id));},
  projectAllowsJob(id,projectId){ready();const j=find(id);return !j.projectId||j.projectId===projectId;},
  byAction(actionId,projectId){const j=jobs.find(x=>x.actionId===actionId&&x.projectId===projectId&&x.source==='workflow');return j?pub(j):null;},
  async channelRawCatalog(provider){
   const {selected}=await keyPool.preview('video',provider);
   if(!selected)return {keyConfigured:false,keyChecked:false,models:[],candidates:[]};
   const entry=await channelCatalog(selected);
   const keyChecked=entry?.connected===true;
   return {keyConfigured:true,keyChecked,models:keyChecked?entry.models:[],candidates:keyChecked?entry.candidates.map(c=>c?.id).filter(Boolean):[]};
  },
  async channelModelIds(provider){
   const {selected}=await keyPool.preview('video',provider);
   if(!selected)return [];
   // Routing per-key (§5.4): cek kunci terpilih dulu; bila kunci pertama hanya
   // berisi model gambar (0 model video), periksa kunci aktif lain di pool
   // Hubmodel agar key Gambar tidak menutupi key Video di katalog Studio.
   const selectedLive=(await channelModels(selected)).filter((id)=>modelEnabled(control.routes[provider],id));
   if(selectedLive.length||provider!=='hubmodel')return selectedLive;
   const seen=new Set();
   for(const key of await accounts(provider)){
    if(key.id===selected.id)continue;
    for(const id of await channelModels(key)){
     if(modelEnabled(control.routes[provider],id))seen.add(id);
    }
   }
   return [...seen];
  },
  async channelCandidateModels(provider){
   if(provider!=='hubmodel')return [];
   const {selected}=await keyPool.preview('video',provider);
   if(!selected)return [];
   const found=new Map();
   for(const key of await accounts('hubmodel')){
    const entry=await channelCatalog(key);
    for(const c of entry.candidates||[]){
     if(c?.id&&!found.has(c.id))found.set(c.id,{id:c.id,label:c.label||'HT 2.5 Full Reference',state:'catalog_only',liveVerified:false,dispatchAllowed:false,supportsVideoReference:c.supportsVideoReference!==false});
    }
   }
   return [...found.values()];
  },
  async prepare(input,resolver=resolveAsset,options={}){
   validateVideoAttachments(input,resolver);
   validateStudioVideoReferences(input,resolver);
   if(input?.model!=='dramasaku-seedance-2.5'){
    // Model yang sakelar admin-nya OFF tidak bisa dipakai (§5.3) — sama
    // seperti model yang tidak ada di katalog live key.
    if(!modelEnabled(control.routes[modelProvider(input.model)],input.model))throw bad('VIDEO_MODEL_NOT_AVAILABLE',409);
    return compileVideo(input,resolver,{...options,allowHtPilot});
   }
   // Auto (dramasaku-seedance-2.5) HANYA untuk Hubmodel — tidak ada fallback antar-provider.
   const eligible=routeSummary(control,jobs).filter(r=>r.id==='hubmodel'&&r.enabled&&r.contractReady&&r.credit>=(routeMinEstimate(r.id)??r.quote)&&(control.mode==='auto'||r.id===control.manual))
    .sort((a,b)=>Number(a.running>=a.limit)-Number(b.running>=b.limit)||a.priority-b.priority);
   let last;
   for(const r of eligible){
    const key=await keyPool.preview('video',r.id);if(!key.selected)continue;
    const live=await channelModels(key.selected);
    // Hanya model Hubmodel yang sakelar admin-nya ON dan ada di katalog
    // live key, sesuai urutan profil.
    const candidates=enabledRouteModels(r.id,r).filter((id)=>live.includes(id));
    for(const model of candidates){
     try{const candidate={...input,model};validateVideoAttachments(candidate,resolver);return compileVideo(candidate,resolver,options);}catch(e){last=e;}
    }
   }
   throw last??bad('VIDEO_NO_ROUTE',409);
  },
  control(){return {mode:control.mode,manual:control.manual,revision,routes:routeSummary(control,jobs),managed,unknown:jobs.filter(j=>j.status==='submission_unknown'&&!sending.has(j.id)).map(pub)};},
  // Estimasi live model+durasi (hold) dan estimasi termurah route (gate).
  // Dipakai server.mjs (videoStatus, preview) — sumber tarifnya sama
  // dengan settle (priceVideo), bukan tabel kedua.
  estimateFor(provider,model,seconds,referenceVideoSeconds,resolution=null){return estimateFor(provider,model,seconds,referenceVideoSeconds,resolution);},
  minEstimate(provider){return routeMinEstimate(provider);},
  async configure(input){return serial(async()=>{
   if(input.revision!==revision)throw bad('VIDEO_CONTROL_CHANGED',409);
   const next=settingsUpdate(control,input);
   if(next.routes[input.provider].enabled){
    const key=(await keyPool.preview('video',input.provider)).selected;
    if(!key)throw bad('VIDEO_NO_ACTIVE_KEY',409);
    if(!(await channelModels(key,true)).length)throw bad('VIDEO_MODEL_NOT_AVAILABLE',409);
   }
   control=next;revision++;await save();return this.control();
  });},
  listTeam888Unknown(){
   return jobs.filter(j=>j.teamBudgetMode&&providerOf(j)==='888api'&&j.status==='submission_unknown'&&!j.providerTaskId&&!sending.has(j.id))
    .map(j=>({id:j.id,model:j.model,sentAt:j.sentAt??j.createdAt,autoClosedAt:j.autoClosedAt??null}));
  },
  async recoverTeam888({id,providerTaskId,evidenceRef}){
   return serial(async()=>{
    const j=find(id);
    if(!j.teamBudgetMode||providerOf(j)!=='888api'||j.status!=='submission_unknown'||j.providerTaskId||sending.has(id))
     throw bad('VIDEO_RECONCILE_INVALID',409);
    if(providerTaskId){
     if(!importedTaskId.test(providerTaskId)||jobs.some(x=>providerOf(x)==='888api'&&x.providerTaskId===providerTaskId))
      throw bad('VIDEO_TASK_ID_INVALID',409);
     await (await adapter(j)).getStatus(providerTaskId);
    }else if(!/^[A-Za-z0-9][A-Za-z0-9._-]{4,79}$/.test(evidenceRef??'')){
     throw bad('VIDEO_CONFIRMATION_REQUIRED',422);
    }
    const previous={...j};
    j.status=providerTaskId?'submitted':'failed';
    j.providerTaskId=providerTaskId||null;
    j.errorCode=providerTaskId?null:'VIDEO_NOT_CREATED';
    j.feedback=null;delete j.autoClosedAt;if(!providerTaskId)delete j.generationDetail;
    if(providerTaskId&&j.happyWanBilling&&Number.isSafeInteger(j.stagingReservedCents))j.stagingReservedCents=j.happyWanBilling.settlementCents;
    j.updatedAt=new Date().toISOString();
    j.recovery={at:j.updatedAt,outcome:providerTaskId?'attached':'confirmed_not_created',...(evidenceRef?{evidenceRef}:{})};
    try{await save();}catch(err){for(const key of Object.keys(j))delete j[key];Object.assign(j,previous);throw err;}
    return {id:j.id,status:j.status,providerTaskId:j.providerTaskId};
   });
  },
  async reconcile({id,providerTaskId,outcome}){
   return serial(async()=>{
    const j=find(id);if(j.status!=='submission_unknown'||sending.has(id))throw bad('VIDEO_RECONCILE_INVALID',409);
    if(outcome==='confirmed_not_created'){
     j.status='failed';j.errorCode='VIDEO_NOT_CREATED';releaseWaiting(j);
    }else{
     if(!importedTaskId.test(providerTaskId??'')||jobs.some(x=>providerOf(x)===providerOf(j)&&x.providerTaskId===providerTaskId))throw bad('VIDEO_TASK_ID_INVALID');
     await (await adapter(j)).getStatus(providerTaskId);
     j.providerTaskId=providerTaskId;j.status='submitted';j.errorCode=null;j.feedback=null;
    }
    delete j.autoClosedAt;j.updatedAt=new Date().toISOString();await save();if(j.released)creditLedger?.release(j.id);return pub(j);
   });
  },
  async cancel(id,owner){return serial(async()=>{const j=find(id);if(ownerOf(j)!==owner)throw bad('VIDEO_JOB_NOT_FOUND',404);
   if(j.status!=='waiting')throw bad('VIDEO_ALREADY_SENT',409);
   releaseWaiting(j);j.status='cancelled';j.updatedAt=new Date().toISOString();await save();creditLedger?.release(j.id);return pub(j);
  });},
  async pump(){
   if(!managed||closing||!enabled)return;
   const active=[];
   for(const id of jobs.filter(x=>x.status==='waiting').map(j=>j.id)){
    let stagingDispatch;
    await serial(async()=>{
     if(closing)return;
     const j=find(id),provider=providerOf(j),route=control.routes[provider];
     if(j.status!=='waiting'||(teamPilot&&!j.teamPaidPilot&&!j.teamBudgetMode)||(!j.teamPaidPilot&&!j.teamBudgetMode&&!route.enabled))return;
     const stagingDispatchOnly=Boolean(staging888Models&&provider==='888api'&&j.teamBudgetMode);
     if(stagingDispatchOnly){
      const teamJobs=stagingJobs();
      const activeSending=teamJobs.filter(x=>sending.has(x.id)).length;
      if(teamJobs.find(x=>x.status==='waiting')?.id!==id||activeSending>=submitLimit||stagingDispatchBlock(j,teamJobs))return;
     }else if(jobs.filter(x=>providerOf(x)===provider&&usesSlot(x)).length>=route.limit)return;
     const send=await claim(j);if(!send)return;
     const work=send().finally(()=>outbound.delete(work));outbound.add(work);
     if(stagingDispatchOnly&&submitLimit===1)stagingDispatch=work;else active.push(work);
    });
    if(stagingDispatch)await stagingDispatch;
   }
   await Promise.all(active);
  },
  creditJob(id){const job=jobs.find(j=>j.id===id);return job?{id:job.id,released:job.released===true,state:sending.has(id)?'sending':job.status,taskId:job.providerTaskId}:null;},
  pendingIds(){return jobs.filter(j=>!(transfers.size>=downloadLimit&&j.status==='download_pending')&&j.providerTaskId&&['submitted','queued','running','download_pending'].includes(j.status)&&Date.now()>=(j.retryAt??0)).map(j=>j.id);},
  motionJobs(projectId){ready();return jobs.filter(j=>j.projectId===projectId&&['motion_camera','motion_reference'].includes(j.source)).slice(-30).reverse().map(pub);},
  async list(owner=null){ready();const keys=await accounts();const [hubModels,api888Models]=await Promise.all([this.channelModelIds('hubmodel'),this.channelModelIds('888api')]);return {provider:'hubmodel',enabled,readOnlyEnabled,capabilityVerified,credentialVerified:keys.length>0,activationState:'manual',availableModels:[...new Set([...hubModels,...api888Models])],availableModelsByProvider:{hubmodel:hubModels,'888api':api888Models},candidateModels:await this.channelCandidateModels('hubmodel'),autoActivation:false,configured:keys.length>0,autoRetry:false,costEstimate:'provider_quote_required',modelCompatibility:'Hubmodel Seedance 2.5 & 888API (HappyWan-720p & Seedance 720p JM) · katalog live per provider, tanpa fallback silang',availableAccounts:keys.map(k=>({id:k.id,label:k.label,provider:k.provider})),managed,occupied:jobs.filter(j=>ownerOf(j)===(owner??'local-admin')&&openJob(j)&&!j.autoClosedAt).length,maxOpenJobs:openJobLimit,maxConcurrentSubmits:submitLimit,maxConcurrentDownloads:downloadLimit,jobs:[...new Set([...jobs.filter(j=>(!owner||ownerOf(j)===owner)&&openJob(j)),...jobs.filter(j=>!owner||ownerOf(j)===owner).slice(-30)])].filter(j=>j.status!=='expired').sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).map(pub)};},
  // Import a task already created on Hubmodel or 888API. Only GET status and GET media/content; no billable POST.
  async importTask({providerTaskId,keyId}={},projectId=null){ready();if(!readOnlyEnabled)throw bad('VIDEO_READ_ONLY_IMPORT_DISABLED',403);
   if(typeof providerTaskId!=='string'||!importedTaskId.test(providerTaskId))throw bad('VIDEO_TASK_ID_INVALID',422);
   return serial(async()=>{
    const candidates=await accounts();const selected=keyId?candidates.find(k=>k.id===keyId):(candidates.length===1?candidates[0]:null);
    if(!selected)throw bad(candidates.length>1?'VIDEO_SELECT_MATCHING_ACCOUNT':'VIDEO_ACCOUNT_NOT_AVAILABLE',409);
    const provider=selected.provider;
    const existing=jobs.find(j=>providerOf(j)===provider&&j.providerTaskId===providerTaskId);if(existing)return pub(existing);
    if(!managed&&jobs.length>=500)throw bad('VIDEO_HISTORY_FULL',409);
    const secret=await keyPool.getForInternalTask(selected.id,'video',provider);
    const a=channelAdapter(provider,secret,channelFetch);
    // Verify visibility with the selected account before registering this task.
    const result=await a.getStatus(providerTaskId);
    const now=new Date().toISOString();const j={id:randomBytes(12).toString('hex'),provider,model:'Video yang sudah ada',source:'imported',projectId,providerTaskId,keyId:selected.id,createdAt:now,updatedAt:now,status:result.state==='succeeded'?'download_pending':result.state,errorCode:result.errorCode||null};
    jobs.push(j);await save();
    if(result.state==='succeeded'){return download(j,result.videoUrl||null);}
    return pub(j);
   });
  },
  staging888ReservedCents(){
   const unresolved=jobs.filter(j=>j.teamBudgetMode&&providerOf(j)==='888api'&&
     (openJob(j)||j.status==='submission_unknown'||(j.status==='ready'&&!j.settledAt)));
   return unresolved.reduce((sum,j)=>sum+(j.stagingReservedCents??Infinity),0);
  },
  staging888AvailableCents(){return Math.max(0,(staging888Budget?.()??0)-this.staging888ReservedCents());},
  async submit({input,consent,expectedRequestHash,expectedQuote,actionId}={},projectId=null,source='local_generation',ownerId='local-admin',holdCents=undefined){
   ready();
   // One Gate (Tugas 5.1): seluruh gerbang submit jalan di videoGate.check()
   // (video-gate.mjs) — pre-serial di sini, lalu diulang di dalam serial
   // sebagai penjaga TOCTOU sebelum job dibuat. Urutan + kode error sama
   // persis dengan gate inline sebelumnya; sisanya (hold → dispatch →
   // polling) tidak berubah.
   const request={input,consent,expectedRequestHash,expectedQuote,actionId,projectId,source,ownerId};
   const first=await videoGate.check(request);
   if(first.duplicate)return pub(first.duplicate);
   return serial(async()=>{
    const gated=await videoGate.check({...request,plan:first.plan});
    if(gated.duplicate)return pub(gated.duplicate);
    const {plan,provider,route,quote,estimate,clipKey,intentHash}=gated;
    let stagingReservedCents=null;
    const price=snapshotPrice(provider,plan.model,plan.input.resolution);
    const happyWanBilling=provider==='888api'&&plan.model==='HappyWan-720p'?happyWanVideoQuote(plan.input.duration,plan.referenceVideoSeconds,price?.unitPrice):null;
    if(staging888Models){
     if(provider!=='888api'||!staging888Models.includes(plan.model))throw bad('VIDEO_MODEL_NOT_AVAILABLE',409);
     const duplicate=jobs.find(j=>j.teamBudgetMode&&providerOf(j)==='888api'&&ownerOf(j)===ownerId&&j.projectId===projectId&&openJob(j)
      &&(j.requestHash===plan.requestHash||j.intentHash===intentHash));
     if(duplicate)return pub(duplicate);
     stagingReservedCents=happyWanBilling?.reserveCents??Math.round(Number(price?.unitPrice)*100*(price?.basis==='per-submit'?1:plan.input.duration));
     if(!Number.isSafeInteger(stagingReservedCents)||stagingReservedCents<=0||stagingReservedCents>this.staging888AvailableCents())throw bad('PILOT_BUDGET_REQUIRED',409);
    }
    const now=new Date().toISOString();
    const usesTeamPilot=Boolean(teamPilot&&provider==='hubmodel');
    const teamBudgetMode=Boolean(teamPilot&&provider==='888api');
    const referenceCounts={image:0,video:0,audio:0};
    for(const asset of plan.input.assets??[]){
     const kind=['first_frame','last_frame'].includes(asset.role)?'image':asset.role?.replace(/^reference_/,'');
     if(Object.hasOwn(referenceCounts,kind))referenceCounts[kind]++;
    }
    const inputSummary={promptChars:[...plan.input.prompt].length,referenceCounts};
    const generationDetail=makeGenerationDetail(plan.input.prompt,(plan.input.assets??[]).map(({assetId,role})=>({assetId,role})));
    const j={id:randomBytes(12).toString('hex'),ownerId,projectId,generationDetail,source,clipKey,intentHash,provider,model:plan.model,mode:plan.mode,resolution:plan.input.resolution,duration:plan.input.duration,actionId,requestHash:plan.requestHash,input:plan.input,inputSummary,teamPaidPilot:usesTeamPilot,teamBudgetMode,quote:managed&&!usesTeamPilot&&!teamBudgetMode?quote:0,createdAt:now,updatedAt:now,status:'waiting'};
    // Dana yang ditahan = estimasi (videoCap di ledger = jumlah hold; ambang
    // overrun di settle ikut estimasi ini, bukan plafon — selisih biaya
    // aktual di atas estimasi masuk jalur approveOverrun admin yang sudah ada).
    if(usesTeamPilot)teamPilot.hold(j.id,holdCents);else if(!teamBudgetMode)creditLedger?.hold(j.id,ownerId,{studio:source.startsWith('motion_')?'motion':'video',provider,model:j.model,videoCap:quote},expectedQuote??quote);
    if(stagingReservedCents!==null)j.stagingReservedCents=stagingReservedCents;
    if(happyWanBilling&&teamBudgetMode)j.happyWanBilling=happyWanBilling;
    if(price)j.price={...price,at:now};
    if(managed&&!usesTeamPilot&&!teamBudgetMode){route.credit-=quote;revision++;}
    jobs.push(j);
    try{await save();}catch(error){jobs.pop();releaseWaiting(j);if(usesTeamPilot)teamPilot.release(j.id);else if(!teamBudgetMode)creditLedger?.release(j.id);throw error;}
    if(!managed){const send=await claim(j);if(send)await send();}
    return pub(j);
   });
  },
  async check(id){ready();if(closing||(!enabled&&!readOnlyEnabled))throw bad('VIDEO_STATUS_CHECK_DISABLED',403);
   if(polling.has(id))return polling.get(id);
   const poll=async()=>{
   const j=find(id);if(j.status==='submission_unknown')throw bad('VIDEO_MANUAL_RECONCILIATION_REQUIRED',409);
   if(done.has(j.status)&&!(j.status==='failed'&&!j.errorCode))throw bad('VIDEO_JOB_NOT_POLLABLE',409);
   if(!j.providerTaskId)throw bad('VIDEO_TASK_ID_MISSING',409);
   let result;
   try{const a=await adapter(j);result=await a.getStatus(j.providerTaskId);j.pollError=null;j.retryAt=0;j.pollFailures=0;}
   catch(e){j.pollError=e.code??'VIDEO_POLL_UNAVAILABLE';j.pollFailures=(j.pollFailures??0)+1;j.retryAt=Date.now()+Math.max(e.retryMs||0,Math.min(300000,10000*2**Math.min(j.pollFailures,5)));await save();throw e;}
   j.updatedAt=new Date().toISOString();
   if(result.state==='succeeded'){
     j.progress=100;
     j.status='download_pending';await save();
     return download(j,result.videoUrl||null);
   }
   j.status=result.state;if(result.progress!=null)j.progress=result.progress;j.errorCode=result.errorCode||null;
   if(result.state==='failed'){if(j.teamPaidPilot){j.needsSettlement=true;j.settleError='PILOT_RECEIPT_UNMATCHED';}else{releaseWaiting(j);creditLedger?.release(j.id);}}
   await save();return pub(j);
   };
   const work=(managed?poll():serial(poll)).finally(()=>polling.delete(id));polling.set(id,work);return work;
  },
  async attach(id,projectId){ready();return serial(async()=>{
   const j=find(id);
   if(!archiveVideo||j.status!=='ready')throw bad('VIDEO_MEDIA_NOT_READY',404);
   const media=await this.mediaPath(id);media.stream.destroy();
   const asset=await archiveVideo(media.path,id,projectId,projectId===(j.projectId??null)?j.generationDetail??null:null);
   if(projectId===(j.projectId??null)){j.assetId=asset.id;j.assetError=null;delete j.generationDetail;await save();}
   return asset;
  });},
  async mediaPath(id,{preview=false}={}){ready();const j=find(id);if(j.status!=='ready'||!/^[a-f0-9]{64}$/.test(j.mediaSha256||''))throw bad('VIDEO_MEDIA_NOT_READY',404);
   const path=join(folder,'mp4',j.mediaSha256+'.mp4'),s=await stat(path);if(!s.isFile()||s.size!==j.mediaBytes)throw bad('VIDEO_MEDIA_INVALID',409);
   if(managed&&preview){
    let playable;try{playable=await preparePreview(path);}catch{throw bad('VIDEO_PREVIEW_CONVERSION_FAILED',503);}
    if(playable!==path)return {path:playable,size:(await stat(playable)).size,stream:createReadStream(playable)};
   }
   return {path,size:s.size,stream:createReadStream(path)};
  }
 });
 // One Gate (Tugas 5.1): satu fungsi bernama untuk gerbang submit.
 // Dibuat di sini supaya deps-nya (prepare, estimateFor, checkDispatch,
 // control/jobs live) diambil dari closure yang sama dengan submit().
 const videoGate=createVideoGate({
  prepare:(input,opts)=>engine.prepare(input,resolveAsset,opts),
  keyPool,creditLedger,estimateFor,checkDispatch,
  enabled,capabilityVerified,managed,teamPilot:!!teamPilot,maxOpenJobs:openJobLimit,
  control:()=>control,jobs:()=>jobs,
 });
 return engine;
}
