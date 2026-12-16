import {mkdir,readFile,writeFile,rename,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const STALE_UNCONFIRMED_MS=6*60*60*1000;
const valid=/^[a-f0-9]{24}$/;
const failure=code=>Object.assign(Error(code),{code,status:409});

// Private result journal; never contains credentials. Recovery only saves
// an already received result and repeats the idempotent ledger operation.
export function createImageResults({root,saveAsset,settle,loadMedia,onRecoveryIssue=()=>{},onHoldReleased=()=>{}}){
 let chain=Promise.resolve();
 const serial=fn=>{const next=chain.then(fn);chain=next.catch(()=>{});return next;};
 const path=id=>{if(!valid.test(id))throw failure('IMAGE_JOB_INVALID');return join(root,id+'.json');};
 async function put(record){
  await mkdir(root,{recursive:true,mode:0o700});
  const tmp=path(record.id)+'.'+randomBytes(6).toString('hex')+'.tmp';
  await writeFile(tmp,JSON.stringify(record),{mode:0o600,flag:'wx'});await rename(tmp,path(record.id));
 }
 async function get(id){const record=JSON.parse(await readFile(path(id),'utf8'));if(record.id!==id)throw failure('IMAGE_RESULT_CORRUPT');return record;}
 const publicJob=r=>({id:r.id,projectId:r.projectId,...(r.ownerId?{ownerId:r.ownerId}:{}),state:r.state,assetId:r.assetId||null,errorCode:r.errorCode||null,updatedAt:r.updatedAt,...(r.model?{model:r.model}:{}),...(r.autoClosedAt?{autoClosedAt:r.autoClosedAt}:{}),...(r.submitDiagnostics?{submitDiagnostics:r.submitDiagnostics}:{})});
 async function recover(record){
  if(record.state!=='result_received')return publicJob(record);
  let stage='media';
  try{
   let bytes,name='dramasaku-gambar.png';
   if(record.receipt){
    const media=await loadMedia(record);
    bytes=media.bytes;if(media.mime==='image/jpeg')name='dramasaku-gambar.jpg';
   }else{
    bytes=Buffer.from(record.bytes,'base64');
    if(digest(bytes)!==record.sha256)throw failure('IMAGE_RESULT_CORRUPT');
   }
   stage='ledger';
   await settle(record);
   stage='asset';
   const asset=await saveAsset(bytes,name,{projectId:record.projectId,ownerId:record.ownerId||null,generatedJobId:record.id,generationDetail:record.generationDetail??null});
   const next={...record,state:'ready',assetId:asset.id,errorCode:null,updatedAt:new Date().toISOString()};delete next.bytes;delete next.receipt;delete next.generationDetail;
   stage='journal';
   delete next.recoveryIssue;
   await put(next);return {...publicJob(next),asset,charged:record.charged};
  }catch(error){
   const raw=error?.code??error?.message;
   const reason=typeof raw==='string'&&/^[A-Z][A-Z_0-9]{2,79}$/.test(raw)?raw:'UNCLASSIFIED';
   const recoveryIssue=stage+':'+reason;
   if(record.recoveryIssue!==recoveryIssue){
    await put({...record,recoveryIssue,errorCode:'IMAGE_ASSET_RECOVERY_PENDING',updatedAt:new Date().toISOString()});
    onRecoveryIssue({jobId:record.id,stage,reason});
   }
   throw failure('IMAGE_ASSET_RECOVERY_PENDING');
  }
 }
 return {
  getJob:id=>serial(async()=>{try{return publicJob(await get(id));}catch{return null;}}),
  begin:record=>serial(()=>{const at=new Date().toISOString();return put({...record,state:'submitting',submittedAt:at,updatedAt:at});}),
  receive:(id,receipt,submitDiagnostics=null)=>serial(async()=>{
   const record=await get(id);
   if(record.state!=='submitting')throw failure('IMAGE_JOB_STATE_INVALID');
   await put({...record,receipt,state:'result_received',...(submitDiagnostics?{submitDiagnostics}:{}),updatedAt:new Date().toISOString()});
  }),
  tryRecover:id=>serial(async()=>recover(await get(id))),
  recoverVerifiedPng:(id,{bytes,evidenceRef,chargedMicros})=>serial(async()=>{
   const record=await get(id);
   if(record.state==='ready'&&record.verifiedArtifactTask===evidenceRef)return publicJob(record);
   if(!record.provider||record.state!=='result_received'||record.costMicros!==chargedMicros)
    throw failure('IMAGE_RECOVERY_CONFIRMATION_MISMATCH');
   if(!/^[A-Za-z0-9_.:-]{6,120}$/.test(evidenceRef)||!Buffer.isBuffer(bytes)||bytes.length<64||bytes.length>20*1024*1024||
    !bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||
    !bytes.subarray(12,16).equals(Buffer.from('IHDR'))||!bytes.subarray(-8,-4).equals(Buffer.from('IEND')))
    throw failure('IMAGE_RECOVERY_EVIDENCE_INVALID');
   if(record.verifiedArtifactTask&&record.verifiedArtifactTask!==evidenceRef)throw failure('IMAGE_RECOVERY_EVIDENCE_INVALID');
   for(const name of await readdir(root)){
    if(!/^[a-f0-9]{24}\.json$/.test(name)||name===id+'.json')continue;
    if((await get(name.slice(0,24))).verifiedArtifactTask===evidenceRef)throw failure('IMAGE_RECOVERY_EVIDENCE_USED');
   }
   const next={...record,verifiedArtifactTask:evidenceRef,bytes:bytes.toString('base64'),sha256:digest(bytes),updatedAt:new Date().toISOString()};
   delete next.receipt;
   await put(next);
   return recover(next);
  }),
  listUnknown:()=>serial(async()=>{
   await mkdir(root,{recursive:true,mode:0o700});const rows=[];
   for(const name of await readdir(root)){
    if(!/^[a-f0-9]{24}\.json$/.test(name))continue;
    const r=await get(name.slice(0,24));
    if(r.state==='submission_unknown'){
     rows.push({
      id:r.id,provider:r.provider||null,model:r.model||null,
      submittedAt:r.submittedAt||r.updatedAt,updatedAt:r.updatedAt,
      charged:r.charged??null,costMicros:r.costMicros??null,
      autoClosedAt:r.autoClosedAt||null,
      ...(r.submitDiagnostics?{submitDiagnostics:r.submitDiagnostics}:{}),
     });
    }
   }
   return rows.sort((a,b)=>String(b.submittedAt||'').localeCompare(String(a.submittedAt||'')));
  }),
  confirmNotCreated:(id,{evidenceRef}={})=>serial(async()=>{
   if(!/^[A-Za-z0-9][A-Za-z0-9._-]{4,79}$/.test(evidenceRef??''))throw Object.assign(Error('IMAGE_CONFIRMATION_REQUIRED'),{code:'IMAGE_CONFIRMATION_REQUIRED',status:422});
   const record=await get(id);
   if(record.state!=='submission_unknown')throw failure('IMAGE_RECONCILE_INVALID');
   const nowIso=new Date().toISOString();
   const next={...record,state:'failed',errorCode:'IMAGE_NOT_CREATED',updatedAt:nowIso,recovery:{at:nowIso,outcome:'confirmed_not_created',evidenceRef}};
   delete next.generationDetail;
   await put(next);
   onHoldReleased(id);
   return publicJob(next);
  }),
  teamHolds:()=>serial(async()=>{
   await mkdir(root,{recursive:true,mode:0o700});const rows=[];
   for(const name of await readdir(root)){
    if(!/^[a-f0-9]{24}\.json$/.test(name))continue;
    const r=await get(name.slice(0,24));
    if(typeof r.provider==='string'&&Number.isSafeInteger(r.costMicros)&&['submitting','submission_unknown','result_received'].includes(r.state)&&!r.autoClosedAt)rows.push(r);
   }
   return rows;
  }),
  finish:(id,result)=>serial(async()=>{
   const record=await get(id);
   const received={...record,state:'result_received',bytes:result.bytes.toString('base64'),sha256:digest(result.bytes),requestHash:result.requestHash,updatedAt:new Date().toISOString()};
   try{await put(received);}catch{throw failure('IMAGE_RESULT_PERSIST_FAILED');}return recover(received);
  }),
  failed:(id,ambiguous,submitDiagnostics=null)=>serial(async()=>{const record=await get(id);if(record.state==='submitting')await put({...record,state:ambiguous?'submission_unknown':'failed',errorCode:ambiguous?'IMAGE_SUBMISSION_UNKNOWN':'IMAGE_PROVIDER_REJECTED',...(submitDiagnostics?{submitDiagnostics}:{}),...(ambiguous?{}:{generationDetail:undefined}),updatedAt:new Date().toISOString()});}),
  list:()=>serial(async()=>{
   await mkdir(root,{recursive:true,mode:0o700});const jobs=[];
   for(const name of await readdir(root)){if(!/^[a-f0-9]{24}\.json$/.test(name))continue;jobs.push(publicJob(await get(name.slice(0,24))));}return jobs;
  }),
  recoverAll:({startup=false,skipRemote=false,projectId,ownerId=null,now=Date.now()}={})=>serial(async()=>{
   await mkdir(root,{recursive:true,mode:0o700});const jobs=[];
   for(const name of await readdir(root)){
    if(!/^[a-f0-9]{24}\.json$/.test(name))continue;
    const record=await get(name.slice(0,24));
    if(projectId!==undefined&&record.projectId&&record.projectId!==projectId)continue;
    if(ownerId!==null&&(record.ownerId||'legacy-admin')!==ownerId)continue;
    if(startup&&record.state==='submitting'){record.state='submission_unknown';record.errorCode='IMAGE_SUBMISSION_UNKNOWN';await put(record);}
    const since=Date.parse(record.submittedAt||record.updatedAt||'');
    if(record.state==='submission_unknown'&&!record.autoClosedAt&&Number.isFinite(since)&&since<=now-STALE_UNCONFIRMED_MS){
     record.autoClosedAt=new Date(now).toISOString();await put(record);
     onHoldReleased(record.id);
    }
    if(skipRemote&&record.receipt){jobs.push(publicJob(record));continue;}
    try{jobs.push(await recover(record));}catch{jobs.push({...publicJob(record),errorCode:'IMAGE_ASSET_RECOVERY_PENDING'});}
   }
   return jobs;
  })
 };
}
