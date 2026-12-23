import {openStudioCore,IDEMPOTENCY_KEY_RE,QUOTE_ID_RE} from './studio-core.mjs';
import {sanitizeErrorCodeForUser,sanitizeVideoCatalogForUser,sanitizeVideoJobForUser,sanitizeVideoStatusForUser,sanitizeImageStatusForUser,sanitizeImageJobForUser,sanitizeVideoPreviewForUser,sanitizeImageQuoteForUser} from './provider-privacy.mjs';
import {validateVideoAttachments,STRICT_VIDEO_UPLOAD_BYTES,STRICT_VIDEO_MIN_SECONDS,STRICT_VIDEO_MAX_SECONDS} from './video-attachment-policy.mjs';
import {studioVideoModels} from '../../packages/providers/src/studio-video-limits.mjs';
import {makeGenerationDetail,generationReferenceKind} from '../../packages/media/src/generation-detail.mjs';
import {createVideoPollScheduler} from './video-poll-scheduler.mjs';
import {openTeamPaidPilot,PILOT_MODEL,PILOT_CENTS,HT_PILOT_MODEL,HT_PILOT_CENTS} from './team-paid-pilot.mjs';
import {createImageResults} from './image-results.mjs';
import {createTeamBudgetStore} from './team-budget.mjs';
import {hubmodelWalletStatus,hubmodelPaidControl,teamMutationError,retiredVideoModels} from './internal-team.mjs';
import {createWorkflowStore,localWorkflowPlan,validateWorkflow,workflowTimeline} from './workflow-store.mjs';
import {extractWorkflowDocument} from './workflow-documents.mjs';
import {runWorkflowLlm} from './workflow-llm.mjs';
import {teamPassword,validTeamPassword} from './team-password.mjs';
/** Dramasaku local operator console. Loopback-only; paid video/TTS requires explicit opt-in. */
import http from 'node:http';
import {createReadStream} from 'node:fs';
import {readFile,mkdir,writeFile,lstat} from 'node:fs/promises';
import {randomBytes,timingSafeEqual,createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {dirname,join,resolve} from 'node:path';
import {createEncryptedVault} from '../../packages/security/src/vault.mjs';
import {createEncryptedKeyPools} from '../../packages/security/src/key-pools.mjs';
import {createOfflineDemo} from './demo-engine.mjs';
import {createWorkspaceStore,portableHash} from './workspace.mjs';
import {createSeedanceLocalStore} from '../../packages/media/src/seedance-local-store.mjs';
import {createVideoEngine} from './video-engine.mjs';
import {happyWanVideoQuote} from './happywan-video-price.mjs';
import {createLocalTtsEngine} from './tts-engine.mjs';
import {keyOnboardingInput} from './key-onboarding.mjs';
import {createProviderConnectionTester} from './provider-connection.mjs';
import {referenceDelivery} from './reference-delivery.mjs';
import {createReferenceDeliveryMedia} from './reference-delivery-media.mjs';
import {createVideoPosterCache} from './video-poster.mjs';
import {profiles,candidateProfiles,routedModelId,compileVideo,resolveVideoPayloadShape,HAPPYWAN_888API_ID,SEEDANCE_JM_888API_ID,C3_SEEDANCE_FULL_888API_ID,QD_B_KLING45_888API_ID,QK_MAGI2_888API_ID} from '../../packages/providers/src/video-routes.mjs';
import {modelProvider} from './video-control.mjs';
import {createStudioCapabilities,isLlmModel} from './studio-capabilities.mjs';
import {openCredits} from './credit-ledger.mjs';
import {evaluateAutoApprove,autoApproveReasonText,autoApproveFundReason} from './auto-approve.mjs';
import {videoCatalog} from '../../packages/providers/src/video-plan.mjs';
import {modelShortInfo,hubmodelVideoPrice,hubmodelPricingContract,hubmodelPricingCardEstimate,IDR_PER_CNY} from './operator-view.mjs';
import {IMAGE_MODELS} from '../../packages/providers/src/image-plan.mjs';
import {createImageEngine} from './image-engine.mjs';
import {testVideoLocally} from './video-local-test.mjs';
import {createProductionStore} from './production.mjs';
import {createProjectPackages} from './project-package.mjs';
import {createPrevizService} from './previz-service.mjs';
import {createPrivateImageAdapter,compileImageProfileRequest} from './image-private-adapter.mjs';
import {imageProfileStore} from './image-private-profile.mjs';
import {origins as approvedImageOrigins} from '../../packages/providers/src/video-routes.mjs';
import {createMotionService} from './motion-service.mjs';
import {importImage} from './image-import.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const dir=dirname(fileURLToPath(import.meta.url));
export function createLocalConsole({host='127.0.0.1',port=4184,allowContainerBind=false,internalTeam=false,teamPilotEnabled=false,htPilotEnabled=false,staging888Paid=false,staging888Models=[SEEDANCE_JM_888API_ID,C3_SEEDANCE_FULL_888API_ID,QD_B_KLING45_888API_ID,QK_MAGI2_888API_ID],stagingImagePaid=false,teamLogin=false,uiV14Enabled=process.env.DRAMASAKU_UI_V14==='1',multiUserEnabled=process.env.DRAMASAKU_MULTI_USER==='1',teamGalleryEnabled=process.env.DRAMASAKU_TEAM_GALLERY==='1',adminToken=process.env.DRAMASAKU_LOCAL_ADMIN_TOKEN,teamMemberToken=process.env.DRAMASAKU_TEAM_MEMBER_TOKEN||null,vaultKey=process.env.DRAMASAKU_VAULT_KEY_B64,vaultFile=process.env.DRAMASAKU_VAULT_FILE||resolve(dir,'../../.local-private/credentials.enc.json'),demo=null,assetRoot,videoEnabled=false,videoCapabilityVerified=false,readOnlyEnabled=false,videoFetchImpl=fetch,videoMediaHosts=[],ttsEnabled=false,ttsCapabilityVerified=false,ttsFetchImpl=fetch,keyTestFetchImpl=fetch,workflowLlmFetchImpl=fetch,imageFetchImpl=fetch,publicOrigin=null,referenceMediaOrigin=null,managedVideo=false,channelFetch=videoFetchImpl,channelMediaHosts={}}={}){
 const activePilotModel=htPilotEnabled?HT_PILOT_MODEL:PILOT_MODEL;
 const activePilotCents=htPilotEnabled?HT_PILOT_CENTS:PILOT_CENTS;
 const activePilotResolution=htPilotEnabled?'480p':'720p';
 const activePilotEstimateCny=htPilotEnabled?'1.50':'1.75';
 const paid888Configured=Boolean(internalTeam&&managedVideo&&staging888Paid&&publicOrigin&&referenceMediaOrigin&&publicOrigin!==referenceMediaOrigin&&channelMediaHosts['888api']?.includes('888api.xin'));
 const imageEnabled=Boolean(internalTeam&&managedVideo&&stagingImagePaid);
 let imageProfile=null;
 const profileStore=imageEnabled?imageProfileStore(join(dirname(vaultFile),'image-profile.enc'),vaultKey,approvedImageOrigins):null;
 const rawImageFetch=imageFetchImpl;
 const imageHolds=new Map();
 const imageHeld=provider=>[...imageHolds.values()].filter(x=>x.provider===provider).reduce((a,x)=>a+x.micros,0);
 const pilotConfigured=internalTeam&&managedVideo&&(paid888Configured||(teamPilotEnabled===true&&Boolean(publicOrigin&&referenceMediaOrigin&&publicOrigin!==referenceMediaOrigin&&channelMediaHosts.hubmodel?.length))||(htPilotEnabled===true&&Boolean(publicOrigin&&(channelMediaHosts.hubmodel?.length||channelMediaHosts['888api']?.length))));
 if(internalTeam){
  videoEnabled=pilotConfigured;videoCapabilityVerified=pilotConfigured;ttsEnabled=false;ttsCapabilityVerified=false;readOnlyEnabled=false;
  const deny=async()=>{throw Object.assign(Error('HUBMODEL_WALLET_UNVERIFIED'),{code:'HUBMODEL_WALLET_UNVERIFIED',status:409});};
  if(!pilotConfigured)channelFetch=deny;videoFetchImpl=deny;ttsFetchImpl=deny;workflowLlmFetchImpl=deny;imageFetchImpl=deny;
 }
 const allowedHosts=allowContainerBind?['127.0.0.1','::1','0.0.0.0']:['127.0.0.1','::1'];
 if(!allowedHosts.includes(host))throw Error('Local operator console refuses public bind');
 if(typeof adminToken!=='string'||adminToken.length<20)throw Error('Set DRAMASAKU_LOCAL_ADMIN_TOKEN (20+ chars); not committed to repository');
 let external=null;
 if(publicOrigin){
  external=new URL(publicOrigin);
  const originProblems=[];
  if(external.protocol!=='https:')originProblems.push('origin harus https');
  if(external.origin!==publicOrigin)originProblems.push('origin harus sama persis dengan DRAMASAKU_PUBLIC_ORIGIN (tanpa path atau / di akhir)');
  if(!managedVideo)originProblems.push('managedVideo mati');
  if(originProblems.length)throw Error('PUBLIC_ORIGIN_INVALID: '+originProblems.join('; '));
 }
 let mediaExternal=null;
 if(referenceMediaOrigin){
  mediaExternal=new URL(referenceMediaOrigin);
  const mediaProblems=[];
  if(mediaExternal.protocol!=='https:')mediaProblems.push('origin harus https');
  if(mediaExternal.origin!==referenceMediaOrigin)mediaProblems.push('origin harus sama persis dengan DRAMASAKU_REFERENCE_MEDIA_ORIGIN (tanpa path atau / di akhir)');
  if(!managedVideo)mediaProblems.push('managedVideo mati');
  if(mediaProblems.length)throw Error('REFERENCE_MEDIA_ORIGIN_INVALID: '+mediaProblems.join('; '));
 }
 const deliveryOrigin=mediaExternal??external;
 const dedicatedMediaHost=Boolean(mediaExternal&&(!external||mediaExternal.host!==external.host));
 // admin mengisi lewat Sync Deposit. Tanpa managedVideo, billing null
 // dan engine video berjalan seperti sebelumnya (mode lama).
 let credits;
 const billing=managedVideo?{
   canSend:id=>credits.canSend(id),hold:(...args)=>credits.hold(...args),release:id=>credits.release(id),
   settle:input=>credits.settle(input),lotForOwner:(owner,provider)=>credits.lotForOwner(owner,provider)
 }:null;
 const password=teamLogin?teamPassword(join(dirname(vaultFile),'team-password.json')):null;
 const vault=createEncryptedVault({file:vaultFile,key:vaultKey});
 const keyPools=createEncryptedKeyPools({file:resolve(dirname(vaultFile),'key-pools.enc.json'),key:vaultKey});
 const keyConnection=createProviderConnectionTester({keyPools,fetchImpl:keyTestFetchImpl});
 let paidPilot=null;
 const pilotApi={hold:(id,centsRequired)=>paidPilot.hold(id,centsRequired),canSend:id=>paidPilot.canSend(id),beginSend:(id,keyId)=>paidPilot.beginSend(id,keyId),release:id=>paidPilot.release(id)};
 const api888Price={
  [HAPPYWAN_888API_ID]:{cny:0.28,perSecond:true,note:'Dokumentasi resmi 888API HappyWan-720p: ¥0,28/dtk × (durasi output + total durasi video referensi). Tanpa video referensi: 2–45 dtk.'},
  [SEEDANCE_JM_888API_ID]:{cny:0.33,perSecond:true,note:'Dokumentasi resmi 888API Seedance 720p JM: ¥0,33/dtk · 4–30 dtk (4 dtk ¥1,32 ≈ Rp3.619 · 30 dtk ¥9,90 ≈ Rp27.146)'},
  [C3_SEEDANCE_FULL_888API_ID]:{cny:5.30,perSecond:false,note:'Dokumentasi resmi 888API C3-seedance25-720-full: flat ¥5,30/klip (≈ Rp14.533) · 5–30 dtk · 720p · gabungan video+audio maks 30 dtk'},
  [QD_B_KLING45_888API_ID]:{cny:0.095,tiersCny:{'480p':0.095,'1080p':0.27},perSecond:true,note:'Dokumentasi resmi 888API QD Kling 4.5: 480p ¥0,095/dtk (≈ Rp260/dtk · QD-Kling4.5) · 1080p ¥0,27/dtk (≈ Rp740/dtk · QD-B-Kling4.5) · 3–45 dtk · Teks / Frame Awal / Frame Awal+Akhir (maks 2 gambar)'},
  [QK_MAGI2_888API_ID]:{cny:5.00,perSecond:false,note:'Dokumentasi resmi 888API QK-MAGI2: flat ¥5,00/klip (≈ Rp13.710) · 1080p · 4–30 dtk · Full Ref maks 10 gambar/5 video/3 audio (total 18 item, klip ≥2 dtk, video ≤30 dtk, audio ≤30 dtk)'},
 };
 const priceEntryFor=(model,resolution=null)=>{
  const entry=hubmodelDocsPrice[model]??api888Price[model]??null;
  if(!entry)return null;
  if(entry.tiersCny&&resolution&&entry.tiersCny[resolution]!=null)return {...entry,cny:entry.tiersCny[resolution]};
  return entry;
 };
 const modelCostCents=(model,seconds,resolution=null)=>{
  const entry=priceEntryFor(model,resolution);if(!entry)return null;
  const maxSec=profiles.find(p=>p.id===model)?.maxDuration??30;
  const secs=Math.max(1,Math.min(maxSec,Number(seconds)||5));
  return Math.round(entry.cny*(entry.perSecond?secs:1)*100);
 };
 const activeKeyModels=async(key,provider='hubmodel')=>{
  if(!key)return [];
  const priceTable=provider==='888api'?api888Price:hubmodelDocsPrice;
  const check=keyConnection.lastResult(key.id);
  const age=check?Date.now()-Date.parse(check.checkedAt):Infinity;
  const found=new Set();
  if(check?.state==='connected'&&age>=0&&age<=300_000){
   for(const id of check.matchingVideoModels||[])if(priceTable[id]&&!retiredVideoModels.has(id))found.add(id);
   if(provider==='hubmodel')for(const c of check.catalogCandidates||[])if(c?.id&&priceTable[c.id])found.add(c.id);
   for(const id of check.modelIds||[])if(priceTable[id]&&!retiredVideoModels.has(id))found.add(id);
  }
  if(!found.size&&(htPilotEnabled||provider==='888api')){
   const liveModels=await videoEngine.channelModelIds(provider).catch(()=>[]);
   const liveCands=provider==='hubmodel'?await videoEngine.channelCandidateModels('hubmodel').catch(()=>[]):[];
   for(const id of liveModels)if(priceTable[id]&&!retiredVideoModels.has(id))found.add(id);
   for(const c of liveCands)if(c?.id&&priceTable[c.id])found.add(c.id);
  }
  const route=videoEngine.control().routes.find(r=>r.id===provider);
  const disabled=new Set([
   ...(route?.modelList||[]).filter(m=>m.enabled===false).map(m=>m.id),
   ...Object.entries(route?.models||{}).filter(([,v])=>v?.enabled===false).map(([id])=>id),
  ]);
  return [...found].filter(id=>!disabled.has(id));
 };
 const hasPilotModelInCheck=check=>htPilotEnabled?(check?.catalogCandidates?.some(c=>c.id===activePilotModel)||check?.modelIds?.includes(activePilotModel)):check?.matchingVideoModels?.includes(activePilotModel);
 const paidControlStatus=async()=>{
  const hubKey=(await keyPools.preview('video','hubmodel')).selected;
  const api888Key=(await keyPools.preview('video','888api')).selected;
  const check=hubKey&&keyConnection.lastResult(hubKey.id);
  const age=check?Date.now()-Date.parse(check.checkedAt):Infinity;
  const hubModels=await activeKeyModels(hubKey,'hubmodel');
  const api888Models=await activeKeyModels(api888Key,'888api');
  const hubCandidates=hubKey?(await videoEngine.channelCandidateModels('hubmodel').catch(()=>[])).map(c=>c.id):[];
  const htCatalogPresent=hubCandidates.includes(HT_PILOT_MODEL);
  const supportedModels=[...new Set([...hubModels,...api888Models])];
  const api888CatalogReady=Boolean(api888Key&&api888Models.length>0);
  const catalogReady=htPilotEnabled?Boolean((hubKey&&hubModels.length>0)||api888CatalogReady):Boolean(check?.state==='connected'&&age>=0&&age<=300_000&&hasPilotModelInCheck(check));
  const base=hubmodelPaidControl({catalogReady,mediaHostsReady:Boolean(channelMediaHosts.hubmodel?.length||channelMediaHosts['888api']?.length),separateMediaOrigin:dedicatedMediaHost||htPilotEnabled});
  if(!paidPilot)return {...base,configured:false,api888CatalogReady,htCatalogPresent,candidateModels:hubCandidates,availableModelsByProvider:{hubmodel:hubModels,'888api':api888Models}};
  const allocation=paidPilot.snapshot();
  const blockers=base.blockers.filter(code=>!['HUBMODEL_WALLET_UNVERIFIED','HUBMODEL_PRICING_CONTRACT_PENDING','HUBMODEL_DEBIT_CONTRACT_UNVERIFIED','OWNER_CANARY_APPROVAL_PENDING'].includes(code));
  const minHubCents=htPilotEnabled&&hubModels.length?Math.min(...hubModels.map(id=>modelCostCents(id,5)??activePilotCents)):activePilotCents;
  const api888Snap=teamBudget.providerSnapshot('888api');
  const hubBudgetOk=paidPilot.available()>=minHubCents;
  const min888Cents=api888Models.length?Math.min(...api888Models.map(id=>modelCostCents(id,profiles.find(p=>p.id===id)?.minDuration??4)??132)):56;
  const api888BudgetOk=htPilotEnabled&&api888Models.length>0&&api888Snap.configured&&api888Snap.remainingCents>=min888Cents;
  if(!(hubBudgetOk||api888BudgetOk))blockers.push('PILOT_BUDGET_REQUIRED');
  if(allocation.pending)blockers.push('PILOT_PREVIOUS_RECEIPT_PENDING');
  const enabled=htPilotEnabled?Boolean(!blockers.length&&(hubKey||api888Key)):Boolean(catalogReady&&hubKey?.id===paidPilot.armKey());
  return {...base,...allocation,enabled,autoArmed:htPilotEnabled,api888CatalogReady,htCatalogPresent,candidateModels:hubCandidates,availableModels:supportedModels,availableModelsByProvider:{hubmodel:hubModels,'888api':api888Models},configured:true,canEnable:!blockers.length,blockers,receipt:paidPilot.latestReceipt(),walletVerified:false};
 };

 const assetFolder=assetRoot||resolve(dirname(vaultFile),'seedance-assets');
 const seedance=createSeedanceLocalStore({root:assetFolder});
 const delivery=referenceDelivery(deliveryOrigin?.origin??null,vaultKey,seedance);
 const deliveryMedia=createReferenceDeliveryMedia({cacheDir:join(assetFolder,'delivery-cache'),localPathFor:id=>seedance.localPath(id)});
 const videoPosters=createVideoPosterCache({cacheDir:join(assetFolder,'poster-cache')});
 const videoAsset=id=>delivery.resolve(seedance.resolveAsset(id));
 const studioCore=openStudioCore({file:resolve(dirname(vaultFile),'studio-core.sqlite')});
 const workspace=createWorkspaceStore({file:resolve(dirname(vaultFile),'creative-workspace.json')});
 const teamBudget=createTeamBudgetStore({file:resolve(dirname(vaultFile),'team-budget.json')});
 // Harga docs Hubmodel (https://huatianli.cc/docs/, dibaca 25 Nov 2026), kurs ¥1=Rp2.742.
 // Flat per-submit; konflik flat vs per-detik katalog ditampilkan sebagai catatan.
 const hubmodelDocsPrice={
  // ID katalog live /v1/models (Periksa Koneksi 26 Nov 2026); tarif per-detik.
  // Total 30 dtk: S TERBUKTI tagihan Tes 02 (¥10,5, 26 Nov 2026); Route 3
  // tarif/dtk TERBUKTI Tes 01 (5 dtk = ¥2,34). Stable DIHAPUS 2 Des 2026
  // (ID "Seedance 2.5 · 720P稳定（301按秒）" tidak ada lagi di katalog live;
  // tarif lama ¥0,43/dtk). Lanchi B: FLAT per request (bukan per detik) —
  // perSecond:false -> priceBasis 'docs-flat' di panel + 'per-submit' di
  // priceVideo (auto-settle quantity=1, bukan durasi).
  'Seedance2.5 · 720P（全参考）':{cny:0.468,perSecond:true,note:'Katalog live: ¥0,468/dtk · 30 dtk ¥14,04 ≈ Rp38.498 (di bawah batas Rp50.000/klip; tarif/dtk terbukti Tes 01)'},
  'seedance2.5-S（全参考）':{cny:0.35,perSecond:true,note:'Katalog live: ¥0,35/dtk · 30 dtk ¥10,50 ≈ Rp28.791 (terbukti Tes 02)'},
  'seedance-2.5 · 720P · 澜驰B(¥7.5)':{cny:7.5,perSecond:false,note:'Katalog live: flat ¥7,5/request · 30 dtk ¥7,50 ≈ Rp20.565 (di bawah batas Rp50.000/klip; belum terbukti job live)'},
  ...(htPilotEnabled?{[HT_PILOT_MODEL]:{cny:0.30,perSecond:true,note:'HT 2.5 480p pilot terkendali: ¥0,30/dtk · 5 dtk ¥1,50'}}:{}),
 };
 const boundedInt=(raw,fallback,min,max)=>{const n=Number(raw);return raw!==undefined&&raw!==''&&Number.isInteger(n)?Math.max(min,Math.min(max,n)):fallback;};
 const maxOpenVideoJobs=boundedInt(process.env.DRAMASAKU_MAX_OPEN_VIDEO_JOBS,internalTeam?8:2,1,50);
 const maxConcurrentVideoSubmits=boundedInt(process.env.DRAMASAKU_MAX_CONCURRENT_SUBMITS,paid888Configured?3:1,1,10);
 const maxConcurrentVideoDownloads=boundedInt(process.env.DRAMASAKU_MAX_CONCURRENT_DOWNLOADS,internalTeam?3:1,1,10);
 const videoEngine=createVideoEngine({
  staging888Models:paid888Configured?staging888Models:null,
  staging888Budget:paid888Configured?()=>Math.max(0,Math.floor((teamBudget.providerSnapshot('888api').remainingMicros-imageHeld('888api'))/10000)):null,
  maxOpenJobs:maxOpenVideoJobs,
  maxConcurrentSubmits:maxConcurrentVideoSubmits,
  maxConcurrentDownloads:maxConcurrentVideoDownloads,
  creditLedger:pilotConfigured?null:billing,teamPilot:pilotConfigured?pilotApi:null,allowHtPilot:htPilotEnabled&&pilotConfigured,priceVideo:({provider,model,resolution=null})=>{
  // Tarif per provider (Hubmodel vs 888API — terpisah penuh, tanpa fallback silang).
  if(provider==='hubmodel'){
   const hub=hubmodelDocsPrice[model];
   if(!hub)return null;
   return {unitPrice:String(hub.cny),blockSize:1,basis:hub.perSecond?'per-second':'per-submit',source:hub.perSecond?'hubmodel-catalog-live':'hubmodel-docs-flat'};
  }
  if(provider==='888api'){
   const p888=priceEntryFor(model,resolution);
   if(!p888)return null;
   return {unitPrice:String(p888.cny),blockSize:1,basis:p888.perSecond?'per-second':'per-submit',source:'888api-contract-estimate'};
  }
  return null;
 },onJobReady:async j=>{
  if(j.provider!=='888api')return;
  if(j.happyWanBilling){
   const prior=teamBudget.usageFor(j.id);
   if(prior?.provider==='888api'&&prior.evidenceRef===j.providerTaskId)return;
   teamBudget.recordUsage({provider:'888api',jobId:j.id,verifiedCostMicros:j.happyWanBilling.costMicros,evidenceRef:j.providerTaskId});
   return;
  }
  const price=j.price||null;
  const maxSec=profiles.find(p=>p.id===j.model)?.maxDuration??45;
  const submittedSec=Number.isFinite(Number(j.duration))&&Number(j.duration)>0?Math.round(Number(j.duration)):null;
  const mediaSec=Number.isFinite(j.mediaDuration)&&j.mediaDuration>0?Math.round(j.mediaDuration):null;
  const rawSec=(j.model===SEEDANCE_JM_888API_ID||j.model===QD_B_KLING45_888API_ID)?(submittedSec??mediaSec??4):(mediaSec??submittedSec??5);
  const secs=Math.max(1,Math.min(maxSec,rawSec));
  const fallbackCny=priceEntryFor(j.model,j.resolution)?.cny||0.28;
  const cny=price?Number(price.unitPrice)*(price.basis==='per-submit'?1:secs):fallbackCny*secs;
  teamBudget.recordUsage({provider:'888api',jobId:j.id,verifiedCostCny:cny.toFixed(2),evidenceRef:j.providerTaskId||('job-'+j.id)});
 },root:resolve(dirname(vaultFile),'video'),managed:managedVideo,catalogFetch:keyTestFetchImpl,channelFetch,channelMediaHosts,keyPool:keyPools,fetchImpl:videoFetchImpl,enabled:videoEnabled,capabilityVerified:videoCapabilityVerified,readOnlyEnabled:readOnlyEnabled,allowedMediaHosts:videoMediaHosts,archiveVideo:async(path,id,projectId,generationDetail,ownerId)=>seedance.addAsset(await readFile(path),'dramasaku-'+id+'.mp4',{projectId,ownerId:ownerId||null,generatedJobId:id,generationDetail}),resolveAsset:videoAsset,dispatchAsset:deliveryOrigin?id=>delivery.resolve(seedance.resolveAsset(id),true):null,prepareDeliveryAssets:deliveryOrigin?assets=>deliveryMedia.prepareMany(assets):null});
 // Router A Fase 1: layanan kreatif mengikuti urutan route video yang aktif
 // (Aktif + contractReady + mode auto/manual, urut prioritas). Kalau tidak
 // ada route aktif, dipakai provider manual yang dipilih admin.
 const creativeRouteProviders=()=>{const policy=videoEngine.control();const ordered=policy.routes.filter(r=>r.enabled&&r.contractReady&&(policy.mode==='auto'||r.id===policy.manual)).sort((a,b)=>a.priority-b.priority).map(r=>r.id);return ordered.length?ordered:[policy.manual??'hubmodel'];};
 const studioCapabilities=createStudioCapabilities({keyPools,fetchImpl:keyTestFetchImpl,routeProviders:creativeRouteProviders,sharedImageKey:internalTeam});
 const profileAdapter=p=>createPrivateImageAdapter({profile:p,fetchImpl:rawImageFetch,mediaHosts:[new URL(p.origin).hostname,...(channelMediaHosts[p.provider]||[])]});
 const profileAvailable=p=>Math.max(0,teamBudget.providerSnapshot(p.provider).remainingMicros-imageHeld(p.provider)-
  (paid888Configured&&p.provider===modelProvider(staging888Models[0])?videoEngine.staging888ReservedCents()*10000:0));
 const imageResults=createImageResults({
  root:join(dirname(vaultFile),'image-results'),saveAsset:(...args)=>seedance.addAsset(...args),
  onRecoveryIssue:detail=>console.warn('IMAGE_RECOVERY_PENDING',JSON.stringify(detail)),
  onHoldReleased:id=>imageHolds.delete(id),
  loadMedia:async rec=>{
   if(!imageProfile||rec.provider!==imageProfile.provider)throw Error('IMAGE_PROFILE_REQUIRED');
   return profileAdapter(imageProfile).recover(rec.receipt,{secret:await keyPools.getForInternalTask(rec.keyId,'video',rec.provider)});
  },
  settle:record=>{
   if(!Number.isSafeInteger(record.costMicros))return credits.settle({job:record.id,method:'invoice',evidence:record.requestHash,rupiah:record.charged});
   const existing=teamBudget.usageFor(record.id);
   if(existing&&(existing.provider!==record.provider||(existing.costMicros??existing.costCents*10000)!==record.costMicros))throw Error('IMAGE_SETTLEMENT_MISMATCH');
   if(!existing)teamBudget.recordUsage({provider:record.provider,jobId:record.id,
    verifiedCostMicros:record.costMicros,evidenceRef:record.verifiedArtifactTask||record.receipt?.requestId||('image-contract-'+record.id)});
   imageHolds.delete(record.id);
  },
 });
 const imageEngine=createImageEngine({keyPools,capabilities:studioCapabilities,fetchImpl:imageFetchImpl});
 const tts=createLocalTtsEngine({root:resolve(dirname(vaultFile),'tts-audio'),loadApiKey:slot=>vault.getForServerOnly(slot),fetchImpl:ttsFetchImpl,enabled:ttsEnabled,capabilityVerified:ttsCapabilityVerified,maxDaily:1});
 const production=createProductionStore({root:resolve(dirname(vaultFile),'production'),workspace,assets:seedance});
 const workflow=createWorkflowStore({root:resolve(dirname(vaultFile),'workflow'),workspace,assets:seedance,submitVideo:{
  extendedReferences:managedVideo,extendedModel:model=>managedVideo&&(profiles.some(m=>m.id===model)||model==='dramasaku-seedance-2.5'),
  prepare:async(shot,data,settings)=>{
   if(!settings||typeof settings!=='object')throw Object.assign(Error('WORKFLOW_VIDEO_SETTINGS'),{code:'WORKFLOW_VIDEO_SETTINGS',status:422});
   for(const ref of shot.assetIds){const a=data.assets.find(a=>a.id===ref);if(a?.assetId)await seedance.inspectAsset(a.assetId);}
   if(shot.assetIds.length&&settings.mode==='text_to_video')throw Object.assign(Error('WORKFLOW_REFERENCES_REQUIRED'),{code:'WORKFLOW_REFERENCES_REQUIRED',status:422});
   const input={model:settings.model,mode:settings.mode,prompt:shot.prompt||workflow.promptFor(shot,data),duration:shot.duration,ratio:settings.ratio||data.target.ratio,resolution:settings.resolution,generateAudio:settings.generateAudio===true,watermark:false,assets:settings.mode==='text_to_video'?[]:shot.assetIds.map(ref=>data.assets.find(a=>a.id===ref)).filter(a=>a?.assetId).map(a=>{const f=seedance.resolveAsset(a.assetId);return {assetId:a.assetId,role:settings.mode==='image_to_video'?'first_frame':'reference_'+f.kind};})};
   compileVideo(input,id=>seedance.resolveAsset(id),{forDispatch:true});return {input,consent:'I_ACCEPT_PROVIDER_CHARGES'};
  },
  send:(request,projectId)=>videoEngine.submit(request,projectId),
  status:id=>{try{return videoEngine.job(id);}catch{return null;}}
 }});
 const packages=createProjectPackages({root:dirname(vaultFile),workspace,assets:seedance,production,tts,workflow});
 const previz=createPrevizService({workspace,workflow});
 let edits=Promise.resolve();const edit=fn=>{const p=edits.then(fn);edits=p.catch(()=>{});return p;};
 const currentProject=async()=>(await workspace.read())?.projectId||null;
 const inspectInput=async(input,{ownerId=null,isAdmin=true}={})=>{if(internalTeam&&retiredVideoModels.has(input?.model))throw Object.assign(Error('MODEL_RETIRED'),{code:'MODEL_RETIRED',status:422});const projectId=await currentProject();
 const refs=Array.isArray(input?.assets)?input.assets:[];
 const resolve=id=>seedance.resolveAsset(id);
 for(const ref of refs){const a=resolve(ref?.assetId);if(!a||(a.projectId&&a.projectId!==projectId)||(!isAdmin&&(a.ownerId||'legacy-admin')!==ownerId))throw Object.assign(Error('ASSET_NOT_FOUND'),{code:'ASSET_NOT_FOUND',status:404});}
 validateVideoAttachments(input,resolve);
 for(const ref of refs)await seedance.inspectAsset(ref.assetId);return input;};
 const rateVersionFor=(studio,provider,model,unit)=>createHash('sha256').update(JSON.stringify([IDR_PER_CNY,studio,provider,model,unit])).digest('hex').slice(0,24);
 const resolveVideoInputModel=(rawInput)=>{
  if(!rawInput||typeof rawInput!=='object'||Array.isArray(rawInput))return {input:rawInput,publicModelId:null};
  const resolved=studioCore.resolveModelInput('video',rawInput.model);
  if(!resolved)return {input:rawInput,publicModelId:null};
  return {input:{...rawInput,model:resolved.technicalModelId},publicModelId:resolved.publicId};
 };
 const resolveImageInputModel=(rawInput)=>{
  if(!rawInput||typeof rawInput!=='object'||Array.isArray(rawInput))return {input:rawInput,publicModelId:null};
  const resolved=studioCore.resolveModelInput('image',rawInput.model);
  if(!resolved)return {input:rawInput,publicModelId:null};
  return {input:{...rawInput,model:resolved.technicalModelId},publicModelId:resolved.publicId};
 };
 // Katalog video + shortInfo per model (dukungan + harga, Bahasa Indonesia)
 // untuk dropdown Buat Video. shortInfo dihitung server dari profil +
 // tabel harga terverifikasi; model tanpa tarif terverifikasi tidak
 // mendapat shortInfo (UI menyembunyikan baris info bila <2 model aktif).
 const catalogWithShortInfo=()=>{const c=videoCatalog();return {...c,models:c.models.filter(m=>(!internalTeam||!retiredVideoModels.has(m.id))&&!(paid888Configured&&m.provider==='888api'&&!staging888Models.includes(m.id))).map(m=>{const contract=hubmodelPricingContract(m);const pEntry=priceEntryFor(m.id);const estimatePerSecondIdr=pEntry?.perSecond?Math.round(pEntry.cny*IDR_PER_CNY):null;const estimatePerSecondIdrExact=pEntry?.perSecond?Number((pEntry.cny*IDR_PER_CNY).toFixed(4)):null;const estimatePerSecondIdrByResolution=pEntry?.perSecond&&pEntry.tiersCny?Object.fromEntries(Object.entries(pEntry.tiersCny).map(([r,v])=>[r,Math.round(v*IDR_PER_CNY)])):null;const estimatePerSecondIdrExactByResolution=pEntry?.perSecond&&pEntry.tiersCny?Object.fromEntries(Object.entries(pEntry.tiersCny).map(([r,v])=>[r,Number((v*IDR_PER_CNY).toFixed(4))])):null;const estimateFlatIdr=pEntry&&!pEntry.perSecond?Math.round(pEntry.cny*IDR_PER_CNY):null;const s=(internalTeam&&!htPilotEnabled)?(m.id===HAPPYWAN_888API_ID?`${m.label||m.name||m.id} — 720p · ${m.minDuration??2}–${m.maxDuration??45} detik · rasio ${(m.ratioOptions||[]).join('/')} · ref ${m.maxImages??50} gambar/${m.maxVideos??10} video/${m.maxAudios??10} audio (klip 2–45 dtk, total maks 45 dtk/kategori) · video referensi ikut dihitung dalam biaya · batas aplikasi ${(m.promptMaxChars??15000).toLocaleString('id-ID')} karakter (target lokal, belum limit resmi provider) · Harga belum terverifikasi.`:m.id===SEEDANCE_JM_888API_ID?`${m.label||m.name||m.id} — 720p · ${m.minDuration??4}–${m.maxDuration??30} detik · rasio ${(m.ratioOptions||[]).join('/')} · ref ${m.maxImages??30} gambar/${m.maxVideos??10} video/${m.maxAudios??10} audio (maks 30 total item, klip min 2 dtk, total maks 30 dtk/kategori) · batas aplikasi ${(m.promptMaxChars??15000).toLocaleString('id-ID')} karakter (target lokal, belum limit resmi provider) · Harga belum terverifikasi.`:m.id===C3_SEEDANCE_FULL_888API_ID?`${m.label||m.name||m.id} — flat ¥5,30/klip (≈ Rp${Math.round(5.30*IDR_PER_CNY).toLocaleString('id-ID')}) · 720p · ${m.minDuration??5}–${m.maxDuration??30} detik · rasio ${(m.ratioOptions||[]).join('/')} · ref ${m.maxImages??30} gambar/${m.maxVideos??10} video/${m.maxAudios??10} audio (maks 50 total item, gabungan video+audio maks 30 dtk) · prompt maks ${(m.promptMaxChars??45000).toLocaleString('id-ID')} karakter.`:m.id===QD_B_KLING45_888API_ID?`${m.label||m.name||m.id} — 480p ¥0,095/dtk (≈ Rp${Math.round(0.095*IDR_PER_CNY).toLocaleString('id-ID')}/dtk) · 1080p ¥0,27/dtk (≈ Rp${Math.round(0.27*IDR_PER_CNY).toLocaleString('id-ID')}/dtk) · ${m.minDuration??3}–${m.maxDuration??45} detik · rasio ${(m.ratioOptions||[]).join('/')} · Teks / Frame Awal / Frame Awal+Akhir (maks 2 gambar, tanpa video/audio ref) · audio bawaan.`:m.id===QK_MAGI2_888API_ID?`${m.label||m.name||m.id} — flat ¥5,00/klip (≈ Rp${Math.round(5.00*IDR_PER_CNY).toLocaleString('id-ID')}) · 1080p · ${m.minDuration??4}–${m.maxDuration??30} detik · rasio ${(m.ratioOptions||[]).join('/')} · Full Ref maks 10 gambar/5 video/3 audio (total 18 item, klip ≥2 dtk, video ≤30 dtk, audio ≤30 dtk).`:`${m.label||m.name||m.id} — ${(m.resolutions||['720p']).join('/')} · ${m.minDuration??4}–${m.maxDuration??30} detik · rasio ${(m.ratioOptions||[]).join('/')} · maks. ${(m.promptMaxChars??20000).toLocaleString('id-ID')} karakter · maks. ${m.maxImages??0} gambar, ${m.maxVideos??0} video, ${m.maxAudios??0} audio (MP3) · Harga belum terverifikasi.`):modelShortInfo(m);return {...m,pricingContract:contract,...(estimatePerSecondIdr!==null?{estimatePerSecondIdr,estimatePerSecondIdrExact}:{}),...(estimatePerSecondIdrByResolution?{estimatePerSecondIdrByResolution,estimatePerSecondIdrExactByResolution}:{}),...(estimateFlatIdr!==null?{estimateFlatIdr}:{}),...(s?{shortInfo:s}:{})};})};};
 const motion=createMotionService({videoEngine,seedance,currentProject,catalog:catalogWithShortInfo});
 async function videoStatus(owner,member=false){
    const data=await videoEngine.list(owner),policy=videoEngine.control(),projectId=await currentProject();
    data.jobs=data.jobs.filter(j=>videoEngine.projectAllowsJob(j.id,projectId));
    const visibility=member?{availableAccounts:[],readOnlyEnabled:false}:{};
    if(internalTeam){
     const paid=await paidControlStatus();
     const jobs=data.jobs.map(j=>{const receipt=paidPilot?.receiptFor(j.id);return receipt?{...j,needsSettlement:false,settleError:null,receipt}:j;});
     const [hubKeyPrev,api888KeyPrev]=await Promise.all([keyPools.preview('video','hubmodel'),keyPools.preview('video','888api')]);
     const configuredByProvider={hubmodel:Boolean(hubKeyPrev.selected),'888api':Boolean(api888KeyPrev.selected)};
     const disabledSet=new Set(policy.routes.flatMap(r=>[...(r.modelList||[]).filter(m=>m.enabled===false).map(m=>m.id),...Object.entries(r.models||{}).filter(([,v])=>v?.enabled===false).map(([id])=>id)]));
     const hubCatalogAll=[...new Set([...(data.availableModelsByProvider?.hubmodel||[]).filter(id=>!retiredVideoModels.has(id)),...(data.candidateModels||[]).map(c=>c.id).filter(id=>id===HT_PILOT_MODEL)])].filter(id=>!disabledSet.has(id));
     const api888CatalogAll=(data.availableModelsByProvider?.['888api']||[]).filter(id=>!retiredVideoModels.has(id)&&!disabledSet.has(id));
     const catalogModelsByProvider={hubmodel:hubCatalogAll,'888api':api888CatalogAll};
     const budgetSnap=teamBudget.snapshot({canEdit:false});
     const budgetByProvider=Object.fromEntries(['hubmodel','888api'].map(provider=>{
      const b=budgetSnap.providers?.[provider];
      return [provider,{configured:Boolean(b?.configured),remainingIdr:b?.remainingIdr??0,remainingCny:b?.remainingCny??'0.00',remainingCents:b?.remainingCents??0}];
     }));
     const stagingPaidOff=!pilotConfigured;
     if(paid888Configured){
      const models=api888CatalogAll.filter(id=>staging888Models.includes(id));
      const available=models.filter(id=>{
       const profile=profiles.find(p=>p.id===id);
       return profile&&budgetByProvider['888api'].configured&&videoEngine.staging888AvailableCents()>=(modelCostCents(id,profile.minDuration)??Infinity);
      });
      const reason=!configuredByProvider['888api']?'VIDEO_NO_ACTIVE_KEY':!models.length?'VIDEO_CATALOG_CHECK_REQUIRED':!available.length?'API888_BUDGET_REQUIRED':null;
      return {...data,...visibility,jobs,catalogModels:[...hubCatalogAll,...models],catalogModelsByProvider,configuredByProvider,budgetByProvider,stagingPaidOff:false,paidBlockReasonByProvider:{hubmodel:'HUBMODEL_WALLET_UNVERIFIED','888api':reason},availableModels:available,enabled:available.length>0,autoArmed:true,paidBlockReason:reason,wallet:hubmodelWalletStatus(),teamPaidPilot:true,serialVideoSubmit:true,serverPolling:true};
     }
     if(htPilotEnabled){
      const keyModels=[...new Set([...data.availableModels.filter(id=>!retiredVideoModels.has(id)&&priceEntryFor(id)),...(data.candidateModels||[]).map(c=>c.id).filter(id=>id===HT_PILOT_MODEL&&hubmodelDocsPrice[id])])].filter(id=>!disabledSet.has(id));
      const enabled=paid.enabled&&keyModels.length>0;
      const pilotBlockReason=!data.configured?'VIDEO_NO_ACTIVE_KEY':paid.blockers?.includes('PILOT_PREVIOUS_RECEIPT_PENDING')?'PILOT_PREVIOUS_RECEIPT_PENDING':paid.blockers?.includes('PILOT_BUDGET_REQUIRED')?'PILOT_BUDGET_REQUIRED':paid.blockers?.includes('HUBMODEL_MEDIA_HOSTS_UNCONFIGURED')?'HUBMODEL_MEDIA_HOSTS_UNCONFIGURED':!keyModels.length?'HUBMODEL_CATALOG_CHECK_REQUIRED':null;
      const min888Cents=api888CatalogAll.length?Math.min(...api888CatalogAll.map(id=>modelCostCents(id,profiles.find(p=>p.id===id)?.minDuration??4)??132)):56;
      const api888BlockReason=!configuredByProvider['888api']?'VIDEO_NO_ACTIVE_KEY':!api888CatalogAll.length?'VIDEO_CATALOG_CHECK_REQUIRED':!(channelMediaHosts['888api']?.length||channelMediaHosts.hubmodel?.length)?'API888_MEDIA_HOSTS_UNCONFIGURED':!(budgetByProvider['888api'].configured&&budgetByProvider['888api'].remainingCents>=min888Cents)?'API888_BUDGET_REQUIRED':null;
      const hubBlockReason=!configuredByProvider.hubmodel?'VIDEO_NO_ACTIVE_KEY':paid.blockers?.includes('PILOT_PREVIOUS_RECEIPT_PENDING')?'PILOT_PREVIOUS_RECEIPT_PENDING':!hubCatalogAll.length?'HUBMODEL_CATALOG_CHECK_REQUIRED':paid.blockers?.includes('PILOT_BUDGET_REQUIRED')?'PILOT_BUDGET_REQUIRED':paid.blockers?.includes('HUBMODEL_MEDIA_HOSTS_UNCONFIGURED')?'HUBMODEL_MEDIA_HOSTS_UNCONFIGURED':null;
      return {...data,...visibility,jobs,catalogModels:keyModels,catalogModelsByProvider,configuredByProvider,budgetByProvider,stagingPaidOff,paidBlockReasonByProvider:{hubmodel:enabled?null:hubBlockReason,'888api':enabled?null:api888BlockReason},availableModels:enabled?keyModels:[],enabled,autoArmed:true,paidBlockReason:enabled?null:pilotBlockReason,wallet:hubmodelWalletStatus(),teamPaidPilot:paid.configured,serverPolling:pilotConfigured};
     }
     const hasTarget=data.availableModels.includes(activePilotModel);
     const enabled=paid.enabled&&hasTarget;
     const catalogModels=[...new Set([...hubCatalogAll,...api888CatalogAll])];
     const paidBlockReasonByProvider={
      hubmodel:enabled?null:pilotConfigured?'PILOT_NOT_ARMED':'HUBMODEL_WALLET_UNVERIFIED',
      '888api':pilotConfigured?'PILOT_NOT_ARMED':'STAGING_PAID_DISABLED',
     };
     return {...data,...visibility,jobs,catalogModels,catalogModelsByProvider,configuredByProvider,budgetByProvider,stagingPaidOff,paidBlockReasonByProvider,availableModels:enabled?[activePilotModel]:[],enabled,paidBlockReason:enabled?null:pilotConfigured?'PILOT_NOT_ARMED':'HUBMODEL_WALLET_UNVERIFIED',wallet:hubmodelWalletStatus(),teamPaidPilot:paid.configured,serverPolling:pilotConfigured};
    }
    if(!managedVideo)return {...data,...visibility,catalogModels:data.availableModels,serverPolling:true};
    const routes=policy.routes.filter(r=>r.enabled&&r.contractReady&&(policy.mode==='auto'||r.id===policy.manual)&&r.credit>=(videoEngine.minEstimate(r.id)??r.quote))
      .sort((a,b)=>a.priority-b.priority);
    const ids=await Promise.all(routes.map(r=>videoEngine.channelModelIds(r.id)));
    const availableModels=ids.flat();
    const models=videoCatalog().models;
    const variants=routes.map((r,i)=>models.find(m=>m.id===routedModelId(r.id)&&ids[i].includes(m.id))).filter(Boolean);
    const automaticFormat=variants.length?{...variants[0],id:'dramasaku-seedance-2.5',label:'Seedance 2.5 · Admin routing',
      resolutions:[...new Set(variants.flatMap(m=>m.resolutions))],variants,shortInfo:modelShortInfo({id:'dramasaku-seedance-2.5'})}:null;
    if(automaticFormat)availableModels.push(automaticFormat.id);
    return {...data,...visibility,catalogModels:data.availableModels,availableModels,automaticFormat,activeProvider:routes[0]?.id??policy.manual,enabled:Boolean(videoEnabled&&availableModels.length),credentialVerified:data.availableModels.length>0,configured:data.configured,serverPolling:true};
 }
 const localTools=()=>Promise.all(['ffmpeg','ffprobe'].map(async command=>{
  try{
   const args=command==='ffmpeg'?['-hide_banner','-encoders']:['-version'];
   const {stdout}=await promisify(execFile)(command,args,{timeout:5000,maxBuffer:200000});
   if(command==='ffmpeg'){
    const missing=['libx264','aac'].filter(codec=>!stdout.split('\n').some(line=>line.trim().split(/\s+/)[1]===codec));
    if(missing.length)return {name:command,available:false,detail:'FFmpeg dengan encoder '+missing.join(', ')};
   }
   return {name:command,available:true};
  }catch{return {name:command,available:false};}
 }));
 demo??=createOfflineDemo({getCreativeInput:async()=>(await workspace.read())?.workspace?.input});
 const workflowOperations=new Set();
 const originSet=new Set([`http://127.0.0.1:${port}`,`http://localhost:${port}`,`http://[::1]:${port}`,external?.origin].filter(Boolean));
 const denyKey=(a,b)=>{const h1=createHash('sha256').update(String(a)).digest(),h2=createHash('sha256').update(String(b)).digest();return !timingSafeEqual(h1,h2);};
 const clientIp=(req)=>{
  const raw=req.headers['cf-connecting-ip']||String(req.headers['x-forwarded-for']||'').split(',')[0].trim()||req.socket?.remoteAddress||'local';
  return String(raw).replace(/[^a-zA-Z0-9.:_-]/g,'').slice(0,64)||'local';
 };
 function session(req){const cookie=req.headers.cookie||'';const m=/(?:^|;\s*)ds_session=([a-f0-9]{64})(?:;|$)/.exec(cookie);if(!m)return null;return studioCore.getSession(m[1]);}
 const security={ 'cache-control':'no-store, max-age=0','x-content-type-options':'nosniff','x-frame-options':'DENY','referrer-policy':'no-referrer','permissions-policy':'camera=(), microphone=(), geolocation=()', 'content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; media-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
 const securityV14={...security,'content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' blob:; media-src 'self' blob:; font-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
 const serveLegacyIndex=async(res)=>{res.writeHead(200,{'content-type':'text/html; charset=utf-8',...security});const html=await readFile(join(dir,'ui.html'),'utf8');res.end(internalTeam?html.replace('<body','<body data-team-dashboard="true"'):html);};
 const serveV14Index=async(res)=>{res.writeHead(200,{'content-type':'text/html; charset=utf-8',...securityV14});res.end(await readFile(join(dir,'ui-v14','index.html'),'utf8'));};
 const serveVideoPoster=async(res,srcPath,cacheKey)=>{
  const poster=await videoPosters.getPoster(srcPath,cacheKey);
  if(!poster){res.writeHead(404,{'content-type':'application/json; charset=utf-8',...security});res.end(JSON.stringify({error:'POSTER_UNAVAILABLE'}));return;}
  const stream=createReadStream(poster.path);
  res.writeHead(200,{...security,'cache-control':'private, max-age=3600','content-type':'image/jpeg','content-length':poster.size});
  res.once('close',()=>stream.destroy());stream.on('error',()=>res.destroy());stream.pipe(res);
 };
 const serveReferenceMedia=async(req,res,asset)=>{
  const info=await deliveryMedia.resolve(asset);
  const headers={...security,'cache-control':'private, no-store, max-age=0','x-robots-tag':'noindex, nofollow','accept-ranges':'bytes','content-type':info.mime};
  if(req.method==='HEAD'){
   res.writeHead(200,{...headers,'content-length':info.size});
   res.end();return;
  }
  let start=0,end=info.size-1,statusCode=200;
  if(req.headers.range){
   const match=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
   start=match?.[1]?Number(match[1]):Math.max(0,info.size-Number(match?.[2]));
   end=match?.[1]&&match[2]?Math.min(info.size-1,Number(match[2])):info.size-1;
   if(!match||(!match[1]&&!match[2])||!Number.isSafeInteger(start)||start>end||start>=info.size){
    res.writeHead(416,{...headers,'content-range':'bytes */'+info.size});
    res.end();return;
   }
   statusCode=206;
   headers['content-range']=`bytes ${start}-${end}/${info.size}`;
  }
  const stream=createReadStream(info.path,{start,end});
  res.writeHead(statusCode,{...headers,'content-length':end-start+1});
  res.once('close',()=>stream.destroy());
  stream.on('error',()=>res.destroy());
  stream.pipe(res);
 };
 const server=http.createServer(async(req,res)=>{
  const send=(status,payload,extra={})=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8',...security,...extra});res.end(JSON.stringify(payload));};
  const fail=(status,code)=>send(status,{error:code});
  try{
   const u=new URL(req.url,'http://localhost');const p=u.pathname;
   const hostHeader=req.headers.host??'';
   const mediaRequest=Boolean(dedicatedMediaHost&&hostHeader===mediaExternal.host);
   if(mediaRequest){
    // Origin signed-media terpisah: HANYA GET/HEAD /reference-media/<id>/<until>/<sig>.
    // Dashboard, API, listing, dan metode tulis ditutup total pada host ini.
    if(p.startsWith('/reference-media/')&&['HEAD','GET'].includes(req.method)){
     const asset=delivery.authorize(p);
     if(!asset)return fail(404,'MEDIA_UNAVAILABLE');
     await serveReferenceMedia(req,res,asset);return;
    }
    return fail(404,'MEDIA_UNAVAILABLE');
   }
   const publicRequest=external&&hostHeader===external.host;if(!publicRequest&&!originSet.has(`http://${hostHeader}`))return fail(403,'HOST_DENIED');
   if(req.method!=='GET'&&req.method!=='HEAD'){
     if(!req.headers.origin||!originSet.has(req.headers.origin)||(publicRequest?req.headers.origin!==external.origin:req.headers.origin===external?.origin)||!['same-origin','none',undefined].includes(req.headers['sec-fetch-site']))return fail(403,'ORIGIN_DENIED');
   }
   // Pengiriman referensi publik: hanya lewat host signed-media (atau public origin bila belum dipisah),
   // hanya URL bertanda tangan (maks 1 jam) yang lolos authorize().
   if(publicRequest&&!dedicatedMediaHost&&p.startsWith('/reference-media/')&&['HEAD','GET'].includes(req.method)){
    const asset=delivery.authorize(p);
    if(!asset)return fail(404,'MEDIA_UNAVAILABLE');
    await serveReferenceMedia(req,res,asset);return;
   }
   const readBinary=async(maxBytes=20*1024*1024)=>{
     if(req.headers['content-type']!=='application/octet-stream')throw Object.assign(Error('BAD_CONTENT_TYPE'),{code:'BAD_CONTENT_TYPE',status:415});
     const contentLength=Number(req.headers['content-length']||0);if(contentLength>maxBytes)throw Object.assign(Error('ASSET_TOO_LARGE'),{code:'ASSET_TOO_LARGE',status:413});
     const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.byteLength;if(bytes>maxBytes)throw Object.assign(Error('ASSET_TOO_LARGE'),{code:'ASSET_TOO_LARGE',status:413});chunks.push(chunk);}
     return Buffer.concat(chunks);
   };
   const readJson=async(maxBytes=12_000)=>{
     if(!req.headers['content-type']?.startsWith('application/json'))throw Object.assign(Error('BAD_CONTENT_TYPE'),{status:415});
     const arr=[];let size=0;for await(const c of req){size+=c.length;if(size>maxBytes)throw Object.assign(Error('BODY_TOO_LARGE'),{status:413});arr.push(c);}
     try {return JSON.parse(Buffer.concat(arr).toString('utf8'));}catch{throw Object.assign(Error('BAD_JSON'),{status:400});}
   };
   if(req.method==='GET'&&p==='/'){if(uiV14Enabled)await serveV14Index(res);else await serveLegacyIndex(res);return;}
   if(req.method==='GET'&&p==='/legacy'){await serveLegacyIndex(res);return;}
   if(req.method==='GET'&&(p==='/v14'||p==='/v14/')){if(uiV14Enabled){res.writeHead(302,{location:'/',...securityV14});res.end();return;}await serveV14Index(res);return;}
   if(req.method==='GET'&&p==='/v14/style.css'){res.writeHead(200,{'content-type':'text/css; charset=utf-8',...securityV14});res.end(await readFile(join(dir,'ui-v14','style.css')));return;}
   if(req.method==='GET'&&p==='/v14/motion.js'){res.writeHead(200,{'content-type':'text/javascript; charset=utf-8',...securityV14});res.end(await readFile(join(dir,'ui-v14','motion.js')));return;}
   if(req.method==='GET'&&p==='/v14/api-adapter.js'){res.writeHead(200,{'content-type':'text/javascript; charset=utf-8',...securityV14});res.end(await readFile(join(dir,'ui-v14','api-adapter.js')));return;}
   if(req.method==='GET'&&p==='/v14/app.js'){res.writeHead(200,{'content-type':'text/javascript; charset=utf-8',...securityV14});res.end(await readFile(join(dir,'ui-v14','app.js')));return;}
   if(req.method==='GET'&&p==='/v14/jakarta.woff2'){res.writeHead(200,{'content-type':'font/woff2',...securityV14});res.end(await readFile(join(dir,'ui-v14','jakarta.woff2')));return;}
   if(req.method==='GET'&&p==='/dramasaku-logo.png'){res.writeHead(200,{'content-type':'image/png',...security});res.end(await readFile(resolve(dir,'../web/public/dramasaku-logo.png')));return;}
   if(req.method==='GET'&&p==='/app.css'){res.writeHead(200,{'content-type':'text/css; charset=utf-8',...security});res.end(await readFile(join(dir,'app.css')));return;}
   if(req.method==='GET'&&p==='/i18n.js'){res.writeHead(200,{'content-type':'text/javascript; charset=utf-8',...security});res.end(await readFile(join(dir,'i18n.js')));return;}
   if(req.method==='GET'&&p==='/internal.js'){res.writeHead(200,{'content-type':'text/javascript; charset=utf-8',...security});res.end(await readFile(join(dir,'internal.js')));return;}
   if(req.method==='GET'&&p==='/app.js'){res.writeHead(200,{'content-type':'text/javascript; charset=utf-8',...security});res.end(await readFile(join(dir,'app.js')));return;}
   if(req.method==='GET'&&p==='/video-mentions.js'){res.writeHead(200,{'content-type':'text/javascript; charset=utf-8',...security});res.end(await readFile(join(dir,'video-mentions.js')));return;}
   if(req.method==='GET'&&p==='/api/health')return send(200,{ok:true,mode:'local_operator',production:false,paidCallsEnabled:internalTeam?Boolean(paid888Configured||paidPilot?.armKey()):managedVideo?Boolean(videoEnabled&&videoEngine.control().routes.some(r=>r.enabled&&r.contractReady&&r.quote&&r.credit>=(videoEngine.minEstimate(r.id)??r.quote))):(videoEnabled&&videoCapabilityVerified)||(ttsEnabled&&ttsCapabilityVerified)});
   if(req.method==='GET'&&p==='/workflow.js'){res.writeHead(200,{'content-type':'text/javascript; charset=utf-8',...security});res.end(await readFile(join(dir,'workflow.js')));return;}
   if(req.method==='GET'&&p==='/image-studio.js'){res.writeHead(200,{'content-type':'text/javascript; charset=utf-8',...security});res.end(await readFile(join(dir,'image-studio.js')));return;}
   if(req.method==='GET'&&p==='/motion-studio.js'){res.writeHead(200,{'content-type':'text/javascript; charset=utf-8',...security});res.end(await readFile(join(dir,'motion-studio.js')));return;}
   if(req.method==='GET'&&/^\/workflow-core\/(index|profile|intent|camera|image|motion)\.mjs$/.test(p)){res.writeHead(200,{'content-type':'text/javascript; charset=utf-8',...security});res.end(await readFile(resolve(dir,'../../packages/workflow/src',p.split('/').at(-1))));return;}
   const s=session(req);
   if(req.method==='GET'&&p==='/api/session'){
    return send(200,{authenticated:!!s,userId:s?.userId??null,username:s?.username??null,displayName:s?.displayName??null,creditEnabled:internalTeam?false:!!credits,internalTeam,role:s?'admin':null,interfaceMode:s?'admin':null,...(s?.role&&s.role!=='admin'?{role:s.role,interfaceMode:s.role}:{}),uiV14Enabled,multiUserEnabled,teamGalleryEnabled,csrf:s?.csrf??null,offlineOnly:!videoEnabled&&!ttsEnabled});
   }
   if(req.method==='POST'&&p==='/api/login'){
     const body=await readJson();
     const ip=clientIp(req);
     const wantsUser=body?.mode==='user'||(typeof body?.identifier==='string'&&body.identifier.trim()!==''&&typeof body?.password==='string');
     if(wantsUser){
      if(!multiUserEnabled)return fail(403,'MULTI_USER_DISABLED');
      const identifier=String(body?.identifier||'').trim().toLowerCase();
      const bucket='user:'+ip+':'+identifier;
      return await edit(async()=>{
       if(studioCore.checkLoginRateLimit(bucket).limited)return fail(429,'RATE_LIMITED');
       const user=await studioCore.verifyUserCredentials(identifier,body?.password);
       if(!user){studioCore.recordLoginFailure(bucket);return fail(401,'INVALID_CREDENTIALS');}
       studioCore.clearLoginFailures(bucket);
       const created=studioCore.createSession({userId:user.id,role:'user'});
       return send(200,{authenticated:true,role:'user',userId:user.id,username:user.username,displayName:user.displayName,csrf:created.csrf},{'set-cookie':`ds_session=${created.sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${publicRequest?'; Secure':''}`});
      });
     }
     if(publicRequest&&(!password||!await password.configured()))return fail(403,'PUBLIC_PASSWORD_SETUP_REQUIRED');
     const rawToken=typeof body?.token==='string'?body.token:(typeof body?.password==='string'?body.password:null);
     const bucket='admin:'+ip;
     return await edit(async()=>{
     if(studioCore.checkLoginRateLimit(bucket).limited)return fail(429,'RATE_LIMITED');
     const isMember=typeof rawToken==='string'&&typeof teamMemberToken==='string'&&teamMemberToken.length>=6&&!denyKey(rawToken,teamMemberToken);
     const isAdmin=!isMember&&typeof rawToken==='string'&&(password?await password.verify(rawToken):!denyKey(rawToken,adminToken));
     if(!isAdmin&&!isMember){
       studioCore.recordLoginFailure(bucket);return fail(401,'INVALID_CREDENTIALS');
     }
     studioCore.clearLoginFailures(bucket);
     const role=isAdmin?'admin':'member';
     const created=studioCore.createSession({userId:isAdmin?'local-admin':'team-member',role});
     return send(200,{authenticated:true,role,userId:created.userId,csrf:created.csrf},{'set-cookie':`ds_session=${created.sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${publicRequest?'; Secure':''}`});
     });
   }
   if(!s)return fail(401,'AUTH_REQUIRED');
   const isAdmin=(s.role||'admin')==='admin';
   const isUserRole=s.role==='user';
   const actorOwnerId=isUserRole?s.userId:'local-admin';
   const failForActor=(status,code)=>fail(status,isUserRole?sanitizeErrorCodeForUser(code):code);
   // Modul browser admin/operator — ditutup untuk peran user/non-admin.
   if(req.method==='GET'&&p==='/v14/admin.js'){if(!isAdmin)return fail(403,'ADMIN_REQUIRED');res.writeHead(200,{'content-type':'text/javascript; charset=utf-8',...securityV14});res.end(await readFile(join(dir,'ui-v14','admin.js')));return;}
   if(req.method==='GET'&&p==='/admin-keys.js'){if(!isAdmin)return fail(403,'ADMIN_REQUIRED');res.writeHead(200,{'content-type':'text/javascript; charset=utf-8',...security});res.end(await readFile(join(dir,'admin-keys.js')));return;}
   if(req.method==='GET'&&p==='/provider-cards.mjs'){if(!isAdmin)return fail(403,'ADMIN_REQUIRED');res.writeHead(200,{'content-type':'text/javascript; charset=utf-8',...security});res.end(await readFile(join(dir,'provider-cards.mjs')));return;}
   if(req.method==='GET'&&p==='/credits.js'){if(!isAdmin)return fail(403,'ADMIN_REQUIRED');res.writeHead(200,{'content-type':'text/javascript; charset=utf-8',...security});res.end(await readFile(join(dir,internalTeam?'team-dashboard.js':'credits.js')));return;}
   if(req.method==='GET'&&p==='/video-control-client.js'){if(isUserRole)return fail(403,'ADMIN_REQUIRED');res.writeHead(200,{'content-type':'text/javascript; charset=utf-8',...security});res.end(await readFile(join(dir,'video-control-client.js')));return;}
   if(req.method==='GET'&&p==='/video-gate-panel.js'){if(isUserRole)return fail(403,'ADMIN_REQUIRED');res.writeHead(200,{'content-type':'text/javascript; charset=utf-8',...security});res.end(await readFile(join(dir,'video-gate-panel.js')));return;}
   if(req.method==='POST'||req.method==='DELETE'||req.method==='PATCH'){
     if(!req.headers['x-dramasaku-csrf']||denyKey(req.headers['x-dramasaku-csrf'],s.csrf))return fail(403,'CSRF_DENIED');
   }
   if(p==='/api/admin/users'){
    if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
    if(req.method==='GET')return send(200,{multiUserEnabled,users:studioCore.listUsers()});
    if(req.method==='POST'){
     const body=await readJson(4096);
     return await edit(async()=>send(201,{user:await studioCore.createUser(body)}));
    }
   }
   const adminUserMatch=p.match(/^\/api\/admin\/users\/([a-f0-9]{24})(?:\/(reset-password))?$/);
   if(adminUserMatch){
    if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
    const targetId=adminUserMatch[1],sub=adminUserMatch[2]||null;
    if(!sub&&req.method==='PATCH'){
     const body=await readJson(2048);
     return await edit(async()=>send(200,{user:studioCore.updateUser(targetId,body)}));
    }
    if(sub==='reset-password'&&req.method==='POST'){
     const body=await readJson(2048);
     return await edit(async()=>{await studioCore.setUserPassword(targetId,body?.newPassword);return send(200,{reset:true});});
    }
   }
   if(req.method==='POST'&&p==='/api/account/password'){
    if(!isUserRole)return fail(403,'USER_ACCOUNT_REQUIRED');
    const body=await readJson(4096);
    return await edit(async()=>{
     const ok=await studioCore.verifyUserCredentials(s.username,body?.currentPassword);
     if(!ok||ok.id!==s.userId)return fail(403,'WRONG_PASSWORD');
     await studioCore.setUserPassword(s.userId,body?.newPassword);
     return send(200,{changed:true});
    });
   }
   if(p==='/api/drafts'){
    if(req.method==='GET'){
     const studio=u.searchParams.get('studio');
     return send(200,{drafts:studioCore.listDrafts({ownerId:isAdmin?null:actorOwnerId,isAdmin,studio:['video','image'].includes(studio)?studio:null})});
    }
    if(req.method==='POST'){
     const body=await readJson(90_000);
     return await edit(async()=>send(201,{draft:studioCore.createDraft({ownerId:actorOwnerId,studio:body?.studio,title:body?.title,modelId:body?.model,config:body?.config})}));
    }
   }
   const draftIdMatch=p.match(/^\/api\/drafts\/([a-f0-9]{24})$/);
   if(draftIdMatch){
    if(req.method==='GET'){
     const d=studioCore.getDraft(draftIdMatch[1]);
     if(!d||(!isAdmin&&d.ownerId!==actorOwnerId))return fail(404,'DRAFT_NOT_FOUND');
     return send(200,{draft:d});
    }
    if(req.method==='DELETE'){
     return await edit(async()=>send(200,studioCore.deleteDraft(draftIdMatch[1],{ownerId:actorOwnerId,isAdmin})));
    }
   }
   if(req.method==='GET'&&p==='/api/budget/summary'){
    const snap=teamBudget.snapshot({canEdit:false});
    const models={};
    for(const m of catalogWithShortInfo().models){
     const prov=m.provider||'hubmodel';
     const pub=studioCore.ensurePublicModel({studio:'video',provider:prov,technicalModelId:m.id});
     const b=snap.providers?.[prov];
     const entry={configured:Boolean(b?.configured),availableIdr:b?.remainingIdr??0};
     models[pub.publicId]=entry;
     if(isAdmin)models[m.id]=entry;
    }
    if(imageProfile){
     const provSnap=snap.providers?.[imageProfile.provider];
     const heldMicros=imageHeld(imageProfile.provider)+(paid888Configured&&imageProfile.provider===modelProvider(staging888Models[0])?videoEngine.staging888ReservedCents()*10000:0);
     const imgAvailIdr=heldMicros===0?(provSnap?.remainingIdr??0):Math.round((profileAvailable(imageProfile)*IDR_PER_CNY)/1e6);
     const imgConf=Boolean(provSnap?.configured);
     const imgEntry={configured:imgConf,availableIdr:imgAvailIdr};
     for(const techId of imageProfile.models.keys()){
      const pub=studioCore.ensurePublicModel({studio:'image',provider:'image_private',technicalModelId:techId});
      models[pub.publicId]=imgEntry;
      if(isAdmin)models[techId]=imgEntry;
     }
    }
    return send(200,{currency:'IDR',models});
   }
   if(internalTeam&&p==='/api/admin/image-recovery'){
    if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
    if(req.method==='GET')return send(200,{jobs:await imageResults.listUnknown()});
    if(req.method==='POST'){
     const body=await readJson(1024);
     const id=body?.id,evidenceRef=body?.evidenceRef;
     if(typeof id!=='string'||!/^[a-f0-9]{24}$/.test(id)||typeof evidenceRef!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{4,79}$/.test(evidenceRef))
      return fail(422,'IMAGE_RECOVERY_INVALID');
     return await edit(async()=>{
      const updated=await imageResults.confirmNotCreated(id,{evidenceRef});
      imageHolds.delete(id);
      return send(200,updated);
     });
    }
   }
   const imageRecovery=p.match(/^\/api\/admin\/image-recovery\/([a-f0-9]{24})$/);
   if(imageRecovery&&req.method==='POST'){
    if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
    if(!internalTeam||!imageProfile)return fail(404,'IMAGE_PROFILE_DISABLED');
    const evidenceRef=req.headers['x-image-task-evidence'];
    const chargedMicros=Number(req.headers['x-image-cost-micros']);
    if(typeof evidenceRef!=='string'||!Number.isSafeInteger(chargedMicros)||chargedMicros<=0)
     return fail(422,'IMAGE_RECOVERY_EVIDENCE_INVALID');
    const bytes=await readBinary();
    return await edit(async()=>send(200,await imageResults.recoverVerifiedPng(imageRecovery[1],{bytes,evidenceRef,chargedMicros})));
   }
   if(p==='/api/admin/image-profile'){
    if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
    if(!profileStore)return fail(404,'IMAGE_PROFILE_DISABLED');
    if(req.method==='GET')return send(200,{configured:Boolean(imageProfile),modelCount:imageProfile?.models.size??0},{'cache-control':'no-store'});
    if(req.method==='POST'){
     const input=await readJson(240000);
     return await edit(async()=>{
      if((await imageResults.teamHolds()).length)return fail(409,'IMAGE_JOBS_UNRESOLVED');
      imageProfile=await profileStore.save(input);
      studioCore.invalidateQuotes({studio:'image'});
      return send(200,{configured:true,modelCount:imageProfile.models.size},{'cache-control':'no-store'});
     });
    }
   }
   if(internalTeam&&staging888Paid&&p==='/api/admin/video-recovery'){
     if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
     if(req.method==='GET')return send(200,{jobs:videoEngine.listTeam888Unknown()});
     if(req.method==='POST'){
       const body=await readJson(1024);
       const id=body?.id, task=body?.providerTaskId, evidence=body?.evidenceRef;
       const attach=typeof task==='string'&&task.length>0&&task.length<=200&&evidence===undefined;
       const close=task===undefined&&typeof evidence==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{4,79}$/.test(evidence);
       if(typeof id!=='string'||!/^[a-f0-9]{24}$/.test(id)||(!attach&&!close))return fail(422,'VIDEO_RECOVERY_INVALID');
       return await edit(async()=>send(200,await videoEngine.recoverTeam888({id,providerTaskId:task,evidenceRef:evidence})));
     }
   }
   if(req.method==='GET'&&p==='/api/team-budget'){
     if(isUserRole)return fail(403,'ADMIN_REQUIRED');
     const snap=teamBudget.snapshot({canEdit:isAdmin});
     if(!snap.providers?.hubmodel?.configured&&paidPilot&&paidPilot.available()>0){
       const cents=paidPilot.available();
       const idr=Math.round((cents/100)*IDR_PER_CNY);
       const cny=(cents/100).toFixed(2);
       const hubOverlay={...snap.providers.hubmodel,configured:true,label:null,allocatedIdr:idr,remainingIdr:idr,allocatedCny:cny,remainingCny:cny,remainingCents:cents};
       const providers={...snap.providers,hubmodel:hubOverlay};
       if(!snap.configured){
         return send(200,{...snap,configured:true,label:null,allocatedIdr:idr,spentIdr:0,refundedIdr:0,remainingIdr:idr,allocatedCny:cny,spentCny:'0.00',refundedCny:'0.00',remainingCny:cny,remainingIdrEstimate:idr,providers});
       }
       return send(200,{...snap,providers});
     }
     return send(200,snap);
   }
   if(req.method==='POST'&&p==='/api/team-budget/allocate'){
     if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
     const body=await readJson(1024);
     return await edit(async()=>send(200,teamBudget.allocate({provider:body?.provider,amountIdr:body?.amountIdr,amountCny:body?.amountCny,reason:body?.reason,note:body?.note})));
   }
   if(req.method==='POST'&&p==='/api/team-budget/adjust'){
     if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
     const body=await readJson(1024);
     return await edit(async()=>send(200,teamBudget.adjust({provider:body?.provider,amountIdr:body?.amountIdr,amountCny:body?.amountCny,reason:body?.reason})));
   }
   if(req.method==='POST'&&p==='/api/team-budget/usage'){
     if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
     const body=await readJson(1024);
     return await edit(async()=>send(200,teamBudget.recordUsage({provider:body?.provider,jobId:body?.jobId,verifiedCostCny:body?.verifiedCostCny,verifiedCostIdr:body?.verifiedCostIdr,evidenceRef:body?.evidenceRef})));
   }
   if(req.method==='POST'&&p==='/api/team-budget/refund'){
     if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
     const body=await readJson(1024);
     return await edit(async()=>send(200,teamBudget.recordRefund({provider:body?.provider,jobId:body?.jobId,refundCny:body?.refundCny,evidenceRef:body?.evidenceRef})));
   }
   const adminReleaseModelsFor=(route)=>{
    const baseList=(route.modelList||[]).filter(m=>!internalTeam||!retiredVideoModels.has(m.id));
    if(internalTeam&&route.id==='hubmodel'){
     const htProfile=candidateProfiles.find(c=>c.id===HT_PILOT_MODEL);
     if(htProfile&&!baseList.some(m=>m.id===HT_PILOT_MODEL)){
      baseList.push({
       id:htProfile.id,
       label:htProfile.label||'HT 2.5 Full Reference 720p',
       resolutions:htProfile.resolutions||['480p','720p'],
       minDuration:htProfile.minDuration??4,
       maxDuration:htProfile.maxDuration??30,
       maxImages:htProfile.maxImages??30,
       maxVideos:htProfile.maxVideos??10,
       maxAudios:htProfile.maxAudios??10,
       enabled:route.models?.[HT_PILOT_MODEL]?.enabled!==false,
      });
     }
    }
    return baseList;
   };
   const buildAdminModelsResponse=async(ctrl,canEditFlag)=>{
    const paidCallsEnabled=internalTeam?Boolean(paid888Configured||paidPilot?.armKey()):managedVideo?Boolean(videoEnabled&&ctrl.routes.some(r=>r.enabled&&r.contractReady&&r.quote&&r.credit>=(videoEngine.minEstimate(r.id)??r.quote))):Boolean(videoEnabled&&videoCapabilityVerified);
    const stagingPaidOff=Boolean(internalTeam&&!pilotConfigured);
    const routes=await Promise.all(ctrl.routes.map(async r=>{
     const raw=await videoEngine.channelRawCatalog(r.id).catch(()=>({keyConfigured:false,keyChecked:false,models:[],candidates:[]}));
     const keyPrev=await keyPools.preview('video',r.id).catch(()=>({selected:null}));
     const keyConn=keyPrev.selected?keyConnection.lastResult(keyPrev.selected.id):null;
     const checkedAt=keyConn?Date.parse(keyConn.checkedAt):NaN;
     const checkAge=Date.now()-checkedAt;
     const connOk=keyConn?.state==='connected'&&checkAge>=0&&checkAge<=300_000;
     const catalogSet=new Set([
      ...(raw.models||[]),
      ...(r.id==='hubmodel'?(raw.candidates||[]):[]),
      ...(connOk?(keyConn.matchingVideoModels||[]):[]),
      ...(connOk&&r.id==='hubmodel'?(keyConn.catalogCandidates||[]).map(c=>c?.id).filter(Boolean):[]),
      ...(connOk?(keyConn.modelIds||[]):[]),
     ]);
     const keyConfigured=Boolean(raw.keyConfigured||keyPrev.selected);
     const keyChecked=Boolean(keyConfigured&&(raw.keyChecked||connOk));
     const models=adminReleaseModelsFor(r).map(m=>{
      const adminAllowed=m.enabled!==false;
      const inKeyCatalog=keyConfigured&&catalogSet.has(m.id);
      const catalogReady=Boolean(keyConfigured&&inKeyCatalog);
      const ready=Boolean(adminAllowed&&catalogReady);
      const readinessState=!keyConfigured?'no_key':!keyChecked?'key_not_checked':!inKeyCatalog?'not_in_key_catalog':!adminAllowed?'disabled_by_admin':'ready';
      return {...m,enabled:adminAllowed,adminAllowed,keyConfigured,keyChecked,inKeyCatalog,catalogReady,ready,readinessState};
     });
     return {
      provider:r.id,
      label:r.label,
      enabled:r.enabled,
      keyConfigured,
      keyChecked,
      matchedCount:models.filter(m=>m.catalogReady).length,
      readyCount:models.filter(m=>m.ready).length,
      models,
     };
    }));
    return {canEdit:canEditFlag,revision:ctrl.revision,paidCallsEnabled,stagingPaidOff,routes};
   };
   if(req.method==='GET'&&p==='/api/admin/public-models'){
    if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
    return send(200,{models:studioCore.listPublicModels()});
   }
   if(req.method==='GET'&&p==='/api/admin/models'){
     if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
     return send(200,await buildAdminModelsResponse(videoEngine.control(),true));
   }
   if(req.method==='POST'&&p==='/api/admin/models'){
     if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
     const body=await readJson(1024);
     if(!body||!['hubmodel','888api'].includes(body.provider)||typeof body.model!=='string'||typeof body.enabled!=='boolean')return fail(422,'VIDEO_MODEL_CONTROL_INVALID');
     return await edit(async()=>{
      const ctrl=videoEngine.control();
      const route=ctrl.routes.find(r=>r.id===body.provider);
      const releaseList=route?adminReleaseModelsFor(route):[];
      if(!route||!releaseList.some(m=>m.id===body.model))return fail(422,'VIDEO_MODEL_NOT_DOCUMENTED');
      const fullIds=[...new Set([...(route.modelList||[]).map(m=>m.id),...releaseList.map(m=>m.id)])];
      const nextModels=Object.fromEntries(fullIds.map(id=>{
       const prevEnabled=id===HT_PILOT_MODEL?(route.models?.[id]?.enabled!==false):(route.modelList||[]).find(m=>m.id===id)?.enabled!==false;
       return [id,{enabled:id===body.model?body.enabled:prevEnabled}];
      }));
      const updated=await videoEngine.configure({provider:body.provider,enabled:route.enabled,limit:route.limit,priority:route.priority,quote:route.quote,credit:route.credit,models:nextModels,mode:ctrl.mode,manual:ctrl.manual,revision:ctrl.revision});
      studioCore.invalidateQuotes({studio:'video',technicalModelId:body.model});
      return send(200,await buildAdminModelsResponse(updated,true));
     });
   }
   if(internalTeam){
    if(req.method==='GET'&&p==='/api/hubmodel/wallet'){if(!isAdmin)return fail(403,'ADMIN_REQUIRED');return send(200,hubmodelWalletStatus());}
    if(p==='/api/hubmodel/paid-control'){
     if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
     if(req.method==='GET')return send(200,await paidControlStatus());
     if(req.method==='POST'){
      const body=await readJson(256);
      if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).join(',')!=='enabled'||typeof body.enabled!=='boolean')return fail(422,'HUBMODEL_PAID_CONTROL_BAD_INPUT');
      return await edit(async()=>{
       if(!session(req))return fail(401,'AUTH_REQUIRED');
       if(!body.enabled){paidPilot?.disable();return send(200,await paidControlStatus());}
       const control=await paidControlStatus();
       if(!control.canEnable)return send(409,{error:'HUBMODEL_PAID_NOT_READY',...control});
       const key=(await keyPools.preview('video','hubmodel')).selected;
       const checked=key&&keyConnection.lastResult(key.id);
       if(!checked||checked.state!=='connected'||!hasPilotModelInCheck(checked)||Date.now()-Date.parse(checked.checkedAt)>300_000)return fail(409,'HUBMODEL_CATALOG_CHECK_REQUIRED');
       paidPilot.arm(key.id);return send(200,await paidControlStatus());
      });
     }
    }
    if(req.method==='POST'&&p==='/api/hubmodel/paid-allocation'){
     if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
     if(!paidPilot)return fail(409,'PILOT_NOT_CONFIGURED');
     const body=await readJson(350);
     return await edit(async()=>{
      if(!session(req))return fail(401,'AUTH_REQUIRED');
      if(!body||Object.keys(body).sort().join(',')!=='amountCny,topupRef')return fail(422,'PILOT_DEPOSIT_INVALID');
      paidPilot.deposit(body);
      if(teamBudget.snapshot().configured)teamBudget.allocate({amountCny:body.amountCny,note:body.topupRef});
      return send(200,await paidControlStatus());
     });
    }
    if(req.method==='POST'&&p==='/api/hubmodel/paid-receipt'){
     if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
     if(!paidPilot)return fail(409,'PILOT_NOT_CONFIGURED');
     const body=await readJson(600);
     return await edit(async()=>{
      if(!session(req))return fail(401,'AUTH_REQUIRED');
      if(!body||Object.keys(body).sort().join(',')!=='actualCny,evidenceRef,jobId,outcome,taskId')return fail(422,'PILOT_RECEIPT_INPUT_INVALID');
      paidPilot.reconcile(videoEngine.creditJob(body.jobId),body);
      return send(200,await paidControlStatus());
     });
    }
    if(paidPilot&&req.method==='POST'&&['/api/video/preview','/api/video/submit'].includes(p)){
     const body=await readJson(200000);
     return await edit(async()=>{
      if(!session(req))return fail(401,'AUTH_REQUIRED');
      const control=await paidControlStatus();
      const rawInput=p.endsWith('/submit')?body?.input:body;
      const resolvedModel=resolveVideoInputModel(rawInput);
      const input=resolvedModel.input;
      if(htPilotEnabled||paid888Configured){
       const targetProvider=modelProvider(input?.model)||'hubmodel';
       if(paid888Configured&&(targetProvider!=='888api'||!staging888Models.includes(input?.model)))return failForActor(409,'VIDEO_MODEL_NOT_AVAILABLE');
       const key=(await keyPools.preview('video',targetProvider)).selected;
       if(!key)return failForActor(409,'VIDEO_NO_ACTIVE_KEY');
       const availableOnKey=control.availableModelsByProvider?.[targetProvider]||[];
       if(!availableOnKey.includes(input?.model))return failForActor(409,'VIDEO_MODEL_NOT_AVAILABLE');
       if(input?.model===HT_PILOT_MODEL&&(input.resolution!=='480p'||input.duration!==5))return failForActor(422,'PILOT_ONE_MODEL_FIVE_SECONDS');
       await inspectInput(input,{ownerId:actorOwnerId,isAdmin:!isUserRole});
       const plan=await videoEngine.prepare(input,videoAsset,{forDispatch:true});
       if(plan.provider!==targetProvider)return failForActor(409,'VIDEO_MODEL_NOT_AVAILABLE');
       const estimate=videoEngine.estimateFor(targetProvider,plan.model,plan.input.duration,plan.referenceVideoSeconds,plan.input.resolution);
       const happyWan=plan.model===HAPPYWAN_888API_ID
        ?happyWanVideoQuote(plan.input.duration,plan.referenceVideoSeconds,api888Price[plan.model].cny):null;
       const requiredCents=happyWan?.reserveCents??modelCostCents(plan.model,plan.input.duration,plan.input.resolution);
       if(!estimate||!requiredCents)return failForActor(409,'HUBMODEL_PRICING_CONTRACT_PENDING');
       const costMicros=happyWan?.costMicros??(requiredCents*10000);
       const rateVersion=rateVersionFor('video',targetProvider,plan.model,{resolution:plan.input.resolution,cny:priceEntryFor(plan.model,plan.input.resolution)?.cny??null,perSecond:priceEntryFor(plan.model,plan.input.resolution)?.perSecond??true});
       const estimateCny=happyWan?(happyWan.costMicros/1e6).toLocaleString('en-US',{useGrouping:false,minimumFractionDigits:2,maximumFractionDigits:6}):(requiredCents/100).toFixed(2);
       const availableCents=targetProvider==='888api'?(paid888Configured?videoEngine.staging888AvailableCents():teamBudget.providerSnapshot('888api').remainingCents):paidPilot.available();
       const budgetSufficient=availableCents>=requiredCents;
       const pubModel=studioCore.ensurePublicModel({studio:'video',provider:targetProvider,technicalModelId:plan.model});
       if(p.endsWith('/preview')){
        if(targetProvider==='hubmodel'&&control.pending)return failForActor(409,'PILOT_PREVIOUS_RECEIPT_PENDING');
        const persistedQuote=studioCore.createQuote({ownerId:actorOwnerId,studio:'video',publicModelId:pubModel.publicId,provider:targetProvider,technicalModelId:plan.model,requestHash:plan.requestHash,rateVersion,amountIdr:estimate,costMicros});
        const full={...plan,quoteId:persistedQuote.quoteId,rateVersion,expiresAt:persistedQuote.expiresAtIso,publicModelId:pubModel.publicId,provider:targetProvider,quote:estimate,estimate,estimateCny,requiredCents,...(happyWan?{reserveCny:(requiredCents/100).toFixed(2)}:{}),availableCny:(availableCents/100).toFixed(2),budgetSufficient};
        return send(200,isUserRole?sanitizeVideoPreviewForUser(full,studioCore):full);
       }
       const idempotencyKey=body?.idempotencyKey||body?.actionId||null;
       const quoteId=body?.quoteId||null;
       if(idempotencyKey&&!IDEMPOTENCY_KEY_RE.test(idempotencyKey))return failForActor(422,'VIDEO_ACTION_INVALID');
       if(!quoteId&&(!body.actionId||body.expectedQuote!==estimate||body.expectedRequestHash!==plan.requestHash))return failForActor(409,'PILOT_PREVIEW_REQUIRED');
       if(targetProvider==='hubmodel'&&control.pending)return failForActor(409,'PILOT_PREVIOUS_RECEIPT_PENDING');
       if(!budgetSufficient)return failForActor(409,'PILOT_BUDGET_REQUIRED');
       if(targetProvider==='hubmodel'&&!control.enabled)return failForActor(409,control.blockers?.[0]||'HUBMODEL_CATALOG_CHECK_REQUIRED');
       if(targetProvider==='888api'&&control.blockers?.includes('HUBMODEL_MEDIA_HOSTS_UNCONFIGURED'))return failForActor(409,'HUBMODEL_MEDIA_HOSTS_UNCONFIGURED');
       const claim=studioCore.claimSubmission({ownerId:actorOwnerId,studio:'video',idempotencyKey,payloadHash:plan.requestHash,quoteId,expectedRateVersion:rateVersion,currentAmountIdr:estimate,currentCostMicros:costMicros,candidateJobId:'pending'});
       if(claim.duplicate&&claim.jobId&&claim.jobId!=='pending'){
        try{
         const existingJob=videoEngine.job(claim.jobId);
         return send(200,{job:isUserRole?sanitizeVideoJobForUser(existingJob,studioCore):existingJob,duplicate:true});
        }catch{}
       }
       if(targetProvider==='hubmodel'&&!paidPilot.armKey())paidPilot.arm(key.id,requiredCents);
       const submitBody={...body,input,actionId:idempotencyKey||body.actionId,expectedQuote:estimate,expectedRequestHash:plan.requestHash};
       let job;
       try{
        job=await videoEngine.submit(submitBody,await currentProject(),'local_generation',actorOwnerId,targetProvider==='888api'?0:requiredCents);
        studioCore.commitIdempotency({ownerId:actorOwnerId,studio:'video',idempotencyKey,jobId:job.id});
       }catch(e){
        studioCore.releaseUnsentIdempotency({ownerId:actorOwnerId,studio:'video',idempotencyKey,quoteId});
        throw e;
       }
       void videoEngine.pump().catch(()=>{});
       return send(201,{job:isUserRole?sanitizeVideoJobForUser(job,studioCore):job});
      }
      if(!control.enabled)return failForActor(409,'PILOT_NOT_ARMED');
      if(input?.model!==activePilotModel||input.resolution!==activePilotResolution||input.duration!==5)return failForActor(422,'PILOT_ONE_MODEL_FIVE_SECONDS');
      await inspectInput(input,{ownerId:actorOwnerId,isAdmin:!isUserRole});
      const plan=await videoEngine.prepare(input,videoAsset,{forDispatch:true});
      const estimate=videoEngine.estimateFor('hubmodel',activePilotModel,5);
      if(!estimate)return failForActor(409,'HUBMODEL_PRICING_CONTRACT_PENDING');
      if(p.endsWith('/preview'))return send(200,{...plan,quote:estimate,estimate,estimateCny:activePilotEstimateCny});
      if(!body.actionId||body.expectedQuote!==estimate||body.expectedRequestHash!==plan.requestHash)return failForActor(409,'PILOT_PREVIEW_REQUIRED');
      const job=await videoEngine.submit({...body,input},await currentProject(),'local_generation',actorOwnerId);
      void videoEngine.pump().catch(()=>{});
      return send(201,{job:isUserRole?sanitizeVideoJobForUser(job,studioCore):job});
     });
    }
    if(req.method==='POST'&&p==='/api/images/quote'&&imageProfile){
     const profile=imageProfile;
     const rawInput=await readJson(128*1024);
     const resolvedModel=resolveImageInputModel(rawInput);
     const input=resolvedModel.input;
     const projectId=await currentProject();
     const resolveImage=id=>{const asset=seedance.resolveAsset(id);return asset&&asset.projectId===projectId&&(!isUserRole||(asset.ownerId||'legacy-admin')===actorOwnerId)?asset:null;};
     const plan=compileImageProfileRequest(input,resolveImage,profile);
     const catalog=await studioCapabilities.readProviderCatalog(profile.provider);
     const quote=profile.quote(plan.input,IDR_PER_CNY);
     if(!quote||!catalog.modelIds.includes(plan.input?.model))return failForActor(409,'IMAGE_MODEL_NOT_AVAILABLE');
     const pubModel=studioCore.ensurePublicModel({studio:'image',provider:'image_private',technicalModelId:plan.input.model});
     const rateVersion=rateVersionFor('image',profile.provider,plan.input.model,{size:plan.input.size,refCount:plan.input.references.length,micros:quote.micros});
     const persistedQuote=studioCore.createQuote({ownerId:actorOwnerId,studio:'image',publicModelId:pubModel.publicId,provider:profile.provider,technicalModelId:plan.input.model,requestHash:plan.requestHash,rateVersion,amountIdr:quote.idr,costMicros:quote.micros});
     const payload={quoteId:persistedQuote.quoteId,requestHash:plan.requestHash,rateVersion,expiresAt:persistedQuote.expiresAtIso,cny:quote.cny,idr:quote.idr,amountIdr:quote.idr,budgetSufficient:profileAvailable(profile)>=quote.micros};
     return send(200,isUserRole?sanitizeImageQuoteForUser(payload,studioCore,plan.input.model):payload);
    }
    if(req.method==='POST'&&p==='/api/images/generate'&&imageProfile){
     const profile=imageProfile;
     const body=await readJson(128*1024);
     if(body?.consent!=='I_ACCEPT_PROVIDER_CHARGES')return failForActor(403,'PAID_CONSENT_REQUIRED');
     const resolvedModel=resolveImageInputModel(body?.input);
     const rawInput=resolvedModel.input;
     const quoteId=body?.quoteId||null;
     const idempotencyKey=body?.idempotencyKey||body?.actionId||null;
     if(idempotencyKey&&!IDEMPOTENCY_KEY_RE.test(idempotencyKey))return failForActor(422,'IDEMPOTENCY_KEY_INVALID');
     const quote=profile.quote(rawInput,IDR_PER_CNY);
     if(!quote)return failForActor(409,'IMAGE_PRICE_CONFIRMATION_REQUIRED');
     if(!quoteId&&(body?.expectedPriceIdr!==quote.idr||body?.expectedPriceCny!==quote.cny))return failForActor(409,'IMAGE_PRICE_CONFIRMATION_REQUIRED');
     const catalog=await studioCapabilities.readProviderCatalog(profile.provider,{fresh:true});
     if(!catalog.modelIds.includes(rawInput?.model))return failForActor(409,'IMAGE_MODEL_NOT_AVAILABLE');
     const projectId=await currentProject();
     const resolveImage=id=>{const asset=seedance.resolveAsset(id);return asset&&asset.projectId===projectId&&(!isUserRole||(asset.ownerId||'legacy-admin')===actorOwnerId)?asset:null;};
     const plan=compileImageProfileRequest(rawInput,resolveImage,profile);
     const rateVersion=rateVersionFor('image',profile.provider,plan.input.model,{size:plan.input.size,refCount:plan.input.references.length,micros:quote.micros});
     const secret=await keyPools.getForInternalTask(catalog.keyId,'video',profile.provider);
     const claimed=await edit(async()=>{
      if(!session(req))throw Object.assign(Error('AUTH_REQUIRED'),{code:'AUTH_REQUIRED',status:401});
      const candidateId=randomBytes(12).toString('hex');
      const claim=studioCore.claimSubmission({ownerId:actorOwnerId,studio:'image',idempotencyKey,payloadHash:plan.requestHash,quoteId,expectedRateVersion:rateVersion,currentAmountIdr:quote.idr,currentCostMicros:quote.micros,candidateJobId:candidateId});
      if(claim.duplicate){
       const existing=await imageResults.getJob(claim.jobId);
       return {duplicate:true,jobId:claim.jobId,state:existing?.state||'submitting',assetId:existing?.assetId||null};
      }
      const previous=(await imageResults.teamHolds()).find(r=>r.projectId===projectId&&(r.ownerId||'local-admin')===actorOwnerId&&r.requestHash===plan.requestHash);
      if(previous){
       studioCore.releaseUnsentIdempotency({ownerId:actorOwnerId,studio:'image',idempotencyKey,quoteId});
       throw Object.assign(Error('IMAGE_CHECK_PREVIOUS_JOB'),{code:'IMAGE_CHECK_PREVIOUS_JOB',status:409});
      }
      if(profile!==imageProfile){
       studioCore.releaseUnsentIdempotency({ownerId:actorOwnerId,studio:'image',idempotencyKey,quoteId});
       throw Object.assign(Error('IMAGE_PRICE_CONFIRMATION_REQUIRED'),{code:'IMAGE_PRICE_CONFIRMATION_REQUIRED',status:409});
      }
      if(profileAvailable(profile)<quote.micros){
       studioCore.releaseUnsentIdempotency({ownerId:actorOwnerId,studio:'image',idempotencyKey,quoteId});
       throw Object.assign(Error('IMAGE_BUDGET_REQUIRED'),{code:'IMAGE_BUDGET_REQUIRED',status:409});
      }
      const id=claim.jobId;imageHolds.set(id,{provider:profile.provider,micros:quote.micros});
      try{
       await imageResults.begin({id,ownerId:actorOwnerId,provider:profile.provider,model:plan.input.model,projectId,keyId:catalog.keyId,charged:quote.idr,costMicros:quote.micros,requestHash:plan.requestHash,generationDetail:makeGenerationDetail(plan.input.prompt,plan.input.references.map(assetId=>({assetId,role:'reference_image'})))});
       studioCore.commitIdempotency({ownerId:actorOwnerId,studio:'image',idempotencyKey,jobId:id});
      }catch(e){
       imageHolds.delete(id);
       studioCore.releaseUnsentIdempotency({ownerId:actorOwnerId,studio:'image',idempotencyKey,quoteId});
       throw e;
      }
      return {duplicate:false,jobId:id,state:'submitting'};
     });
     if(claimed.duplicate)return send(200,{jobId:claimed.jobId,state:claimed.state,assetId:claimed.assetId,duplicate:true});
     const job=claimed.jobId;
     void (async()=>{
      const submitStart=Date.now();
      const refCount=plan.files.length;
      const refBytes=plan.files.reduce((sum,f)=>sum+(Number.isSafeInteger(f?.bytes)?f.bytes:0),0);
      let receipt;
      try{receipt=await profileAdapter(profile).submit({input:plan.input,resolveAsset:resolveImage,readAsset:id=>seedance.readAsset(id),secret,consent:body.consent});}
      catch(e){
       const durationMs=Math.max(0,Date.now()-submitStart);
       const rejected=['IMAGE_PROVIDER_REJECTED','IMAGE_REFERENCE_MISSING','IMAGE_REFERENCE_LIMIT','IMAGE_PRIVATE_REFERENCE_LIMIT'].includes(e.code);
       const errorName=typeof e?.errorName==='string'?e.errorName:(typeof e?.name==='string'&&e.name!=='Error'?e.name:null);
       const networkCode=typeof e?.networkCode==='string'?e.networkCode:null;
       const httpStatus=Number.isInteger(e?.httpStatus)?e.httpStatus:(rejected&&Number.isInteger(e?.status)?e.status:null);
       const isTimeout=errorName==='TimeoutError'||errorName==='AbortError'||networkCode==='UND_ERR_HEADERS_TIMEOUT'||networkCode==='UND_ERR_CONNECT_TIMEOUT'||networkCode==='ETIMEDOUT';
       const diag={
        durationMs,
        timeoutMs:Number.isFinite(e?.timeoutMs)?e.timeoutMs:null,
        errorName,
        networkCode,
        httpStatus,
        referenceCount:refCount,
        referenceBytes:refBytes,
        outcome:rejected?'rejected':isTimeout?'timeout':httpStatus?'http_error':networkCode?'network_error':'unknown',
       };
       await imageResults.failed(job,!rejected,diag).then(()=>{if(rejected)imageHolds.delete(job);}).catch(()=>{});
       return;
      }
      const okDiag={
       durationMs:Math.max(0,Date.now()-submitStart),
       timeoutMs:Number.isFinite(receipt?.timeoutMs)?receipt.timeoutMs:null,
       errorName:null,
       networkCode:null,
       httpStatus:Number.isInteger(receipt?.httpStatus)?receipt.httpStatus:200,
       referenceCount:refCount,
       referenceBytes:refBytes,
       outcome:'accepted',
      };
      try{await imageResults.receive(job,receipt,okDiag);await imageResults.tryRecover(job);}catch{}
     })().catch(()=>{});
     return send(202,{jobId:job,state:'submitting'});
    }
    const error=teamMutationError(req.method,p);if(error)return fail(409,error);

   }
   if(req.method==='GET'&&p==='/api/hubmodel/readiness'){
    if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
    const mediaHosts=channelMediaHosts?.hubmodel??[];
    const paidCallsEnabled=internalTeam?Boolean(paidPilot?.armKey()):managedVideo?Boolean(videoEnabled&&videoEngine.control().routes.some(r=>r.enabled&&r.contractReady&&r.quote&&r.credit>=(videoEngine.minEstimate(r.id)??r.quote))):(videoEnabled&&videoCapabilityVerified)||(ttsEnabled&&ttsCapabilityVerified);
    const blockers=[];
    if(internalTeam)blockers.push('HUBMODEL_WALLET_UNVERIFIED');
    blockers.push('HUBMODEL_PRICING_CONTRACT_PENDING');
    if(!mediaHosts.length)blockers.push('HUBMODEL_MEDIA_HOSTS_UNCONFIGURED');
    if(!dedicatedMediaHost)blockers.push('SIGNED_MEDIA_ORIGIN_NOT_SEPARATED');
    blockers.push('OWNER_CANARY_APPROVAL_PENDING');
    return send(200,{
     provider:'hubmodel',
     productionReady:false,
     paidCallsEnabled,
     internalTeam,
     primaryProductionCandidate:'seedance2.5-S（全参考）',
     wallet:hubmodelWalletStatus(),
     signedMedia:{
      mode:dedicatedMediaHost?'dedicated_origin':external?'shared_origin':'unconfigured',
      dashboardBlockedOnMediaHost:dedicatedMediaHost,
      maxTtlSeconds:3600,
      maxRetentionHours:72,
     },
     mediaHostsAllowlist:{configured:mediaHosts.length>0,count:mediaHosts.length},
     payloadShape:resolveVideoPayloadShape(),
     models:{
      verifiedProfiles:profiles.filter(m=>!retiredVideoModels.has(m.id)&&m.dispatchAllowed!==false).map(m=>m.id),
      retired:[...retiredVideoModels],
      catalogCandidates:['HT2.5-480p','HT2.5-720p','HT2.5-1080p','HT-2.5（满血·官链）'],
     },
     blockers,
    });
   }
   if(req.method==='POST'&&p==='/api/team/password'){
     if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
     if(!password)return fail(409,'TEAM_LOGIN_DISABLED');
     const body=await readJson(4096);
     return await edit(async()=>{
       if(!session(req))return fail(401,'AUTH_REQUIRED');
       if(!await password.verify(body?.currentPassword))return fail(403,'WRONG_PASSWORD');
       if(!validTeamPassword(body?.newPassword))return fail(422,'PASSWORD_POLICY');
       await password.replace(body.newPassword);
       studioCore.revokeUserSessions('local-admin');
       return send(200,{changed:true});
     });
   }
   if(req.method==='POST'&&p==='/api/logout'){
     const m=/(?:^|;\s*)ds_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'');if(m)studioCore.revokeSession(m[1]);return send(200,{ok:true},{'set-cookie':`ds_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${publicRequest?'; Secure':''}`});
   }
   // Fondasi routing per-key + ledger. Dramasaku satu operator: pemilik
   // saldo selalu 'local-admin' (tidak ada akun pengguna terpisah).
   // S1 (di-port 1 Des 2026): /api/credits/prices + /api/credits/estimate —
   // tarif dari tabel rates ledger (seedRates) + tarif video Hubmodel.
   // Penawaran harga untuk kartu harga di Pengelolaan Kredit + tombol
   // generate (credits.js): video per model Hubmodel (per-detik/flat CNY),
   // gambar + workflow dari rates ledger. TTS tidak punya penawaran: tidak
   // ada model TTS Hubmodel terverifikasi.
   function creditOffers(){
    const offers=[];
    for(const m of videoCatalog().models){
     if(m.provider!=='hubmodel')continue;
     const price=hubmodelVideoPrice(m.id);
     if(!price)continue;
     offers.push({studio:'video',provider:'hubmodel',model:m.id,priceBasis:price.perSecond?'per-second':'per-submit',estimateCny:price.cny,idrPerCny:IDR_PER_CNY,estimate:price.perSecond?Math.round(price.cny*30*IDR_PER_CNY):Math.round(price.cny*IDR_PER_CNY),cap:50000,minSeconds:m.minDuration,maxSeconds:m.maxDuration,resolutions:m.resolutions,ratios:m.ratioOptions,maxImages:m.maxImages,maxVideos:m.maxVideos,maxAudios:m.maxAudios,referenceSeconds:15});
    }
    for(const r of credits.rates()){
     if(r.studio==='image')offers.push({studio:'image',provider:r.provider,model:r.model,priceBasis:'per-request',estimate:r.cap,cap:r.cap,size:'1024x1024'});
     else if(r.studio==='workflow')offers.push({studio:'workflow',provider:r.provider,model:r.model,priceBasis:'per-request',estimate:r.cap,cap:r.cap});
    }
    return offers;
   }
   async function syncRouteCredit(provider){
    try{
      const balances=credits.lotBalances().filter(l=>l.provider===provider);
      if(!balances.length)return;
      const remainingRp=balances.reduce((n,l)=>n+l.remainingRp,0);
      const control=videoEngine.control();
      const route=control.routes.find(r=>r.id===provider);
      if(!route)return false;
      // Tanpa perubahan angka, jangan panggil configure(): tiap configure()
      // menaikkan revision + menulis ulang — sinkron di tiap buka halaman
      // tidak boleh membuat tab lain gagal simpan karena revision basi.
      if(route.credit===remainingRp)return true;
      await videoEngine.configure({provider,enabled:route.enabled,limit:route.limit,priority:route.priority,quote:route.quote,credit:remainingRp,mode:control.mode,manual:control.manual,revision:control.revision});
      return true;
    }catch(e){console.error('syncRouteCredit failed',provider,e?.message);return false;}
  }
  // Auto-approve (Mode Go-Live): setelah request tercatat sebagai
  // 'requested', coba konfirmasi otomatis. fund() yang dipakai SAMA dengan
  // ACC manual (kind 'topup', related = id request, lot draw, ledger identik)
  // ditambah penanda otomatis di reason. Gagal apa pun -> request tetap
  // pending untuk ACC manual.
  async function tryAutoApprove(owner,body){
    try{
      const control=videoEngine.control();
      const routes=creativeRouteProviders().map(id=>control.routes.find(r=>r.id===id)).filter(Boolean);
      const decision=evaluateAutoApprove({amount:body.amount,routes,lots:credits.lotBalances()});
      if(!decision.approved)return {autoApproved:false,reason:decision.reason,reasonText:autoApproveReasonText(decision.reason)};
      credits.fund({owner,kind:'topup',amount:body.amount,reference:`auto-approve:${body.id}`,related:body.id,reason:autoApproveFundReason(decision.provider),lot:decision.lotId});
      await syncRouteCredit(decision.provider);
      return {autoApproved:true,provider:decision.provider};
    }catch(e){console.error('auto-approve failed',e?.message);return {autoApproved:false,reason:'AUTO_APPROVE_FUND_FAILED',reasonText:autoApproveReasonText('AUTO_APPROVE_FUND_FAILED')};}
  }
   if(p.startsWith('/api/credits/')){
     if(!credits)return fail(409,'CREDIT_UNAVAILABLE');
     if(req.method==='GET'&&p==='/api/credits/me')return send(200,credits.statement('local-admin'));
     if(req.method==='GET'&&p==='/api/credits/prices')return send(200,{offers:creditOffers()});
     if(req.method==='POST'&&p==='/api/credits/estimate'){
       const body=await readJson(5000);
       if(!body||typeof body!=='object'||!['image','workflow'].includes(body.studio))return fail(422,'CREDIT_INVALID');
       if(body.provider&&body.provider!=='hubmodel')return fail(422,'CREDIT_PROVIDER_UNSUPPORTED');
       let model=body.model||body.input?.model||null;
       let quantity=1;
       // Fallback workflow ke deepseek-v4-flash bila model yang diminta
       // belum punya tarif di ledger (tarif bawaan seedRates).
       let rateModel=model;
       if(body.studio==='workflow'&&model&&!credits.rates().some(r=>r.studio==='workflow'&&r.provider==='hubmodel'&&r.model===model))rateModel='deepseek-v4-flash';
       const cap=credits.estimate({studio:body.studio,provider:'hubmodel',model:rateModel,quantity});
       return send(200,{studio:body.studio,provider:'hubmodel',model:rateModel,cap,available:credits.balance('local-admin').available});
     }
     if(req.method==='POST'&&p==='/api/credits/request'){const body=await readJson(1024);credits.request('local-admin',body);return send(201,{ok:true,...await tryAutoApprove('local-admin',body)});}
     if(req.method==='GET'&&p==='/api/credits/admin'){
       const data=credits.admin();
       for(const u of data.usage)if(['video','motion'].includes(u.studio)){
         try{const job=videoEngine.job(u.job);u.taskId=job.providerTaskId;u.jobState=job.status;u.needsSettlement=job.needsSettlement===true;u.settleError=job.settleError||null;}catch{}
       }
       return send(200,{...data,users:[{id:'local-admin',label:'Admin'}]});
     }
     if(req.method==='GET'&&p==='/api/credits/lots')return send(200,{lots:credits.lotBalances()});
     if(req.method==='POST'){
       const body=await readJson(5000);
       if(p==='/api/credits/fund'){
         if(body.owner!=='local-admin')return fail(404,'ACCOUNT_NOT_FOUND');
         credits.fund(body);
        if(body.lot){const lot=credits.lotBalances().find(l=>l.id===body.lot);if(lot)await syncRouteCredit(lot.provider);}
       }else if(p==='/api/credits/settle'){
         if(['waiting','sending'].includes(videoEngine.creditJob(body.job)?.state))return fail(409,'CREDIT_NOT_SENT');
         credits.settle(body);
         const row=credits.admin().usage.find(u=>u.job===body.job);
         // Settle mengurangi sisa lot -> sinkronkan sisa anggaran rute
         // provider itu (fund/lot sudah memanggil syncRouteCredit).
         if(row?.provider)await syncRouteCredit(row.provider);
         return send(200,{ok:true,job:body.job,...(row?{state:row.state,actual:row.actual,charged:row.charged,balance:credits.balance(row.owner)}:{})});
       }
       else if(p==='/api/credits/lot'){if(!['hubmodel','888api'].includes(body.provider))return fail(422,'CREDIT_PROVIDER_UNSUPPORTED');credits.lot(body);await syncRouteCredit(body.provider);}
      else if(p==='/api/credits/sync-route-credit'){const providers=body.provider?[body.provider]:[...new Set(credits.lotBalances().map(l=>l.provider))];const synced=[],failed=[];for(const provider of providers){if(await syncRouteCredit(provider))synced.push(provider);else failed.push(provider);}return send(200,{ok:true,synced,failed});}
       else if(p==='/api/credits/rate')credits.rate(body);
       else return fail(404,'UNKNOWN_ACTION');
       return send(200,{ok:true});
     }
     return fail(404,'UNKNOWN_ACTION');
   }
   if(req.method==='POST'&&p==='/api/video-control/reconcile')return send(200,await videoEngine.reconcile(await readJson()));
   if(req.method==='GET'&&p==='/api/video-control')return send(200,{...videoEngine.control(),accounts:[],jobs:(await videoEngine.list()).jobs});
   if(req.method==='POST'&&p==='/api/video-control'){const data=await readJson();return send(200,await videoEngine.configure(data));}
   if(req.method==='GET'&&p==='/api/workflow'){
    const state=await workflow.state(),live=await videoEngine.list();
    state.dispatches=state.dispatches.map(d=>{if(!d.jobId)return d;try{return {...d,job:videoEngine.job(d.jobId)};}catch{return d;}});
    let llmModels=[],llmProvider=null;const creative=await studioCapabilities.status({service:'llm'});llmProvider=creative.provider??null;llmModels=(creative.catalogModels||[]).filter(isLlmModel);
    return send(200,{...state,live,llmModels,llmProvider});
   }
   if(req.method==='GET'&&p==='/api/workflow/example')return send(200,JSON.parse(await readFile(resolve(dir,'../../examples/workflow-romcom.json'),'utf8')));
   if(req.method==='POST'&&p==='/api/workflow/save'){const body=await readJson(700000);return send(200,await edit(()=>workflow.save(body)));}
   if(req.method==='POST'&&p==='/api/workflow/approve'){const body=await readJson();return send(200,await edit(()=>workflow.approve(body)));}
   if(req.method==='POST'&&p==='/api/workflow/rollback'){const body=await readJson();return send(200,await edit(()=>workflow.rollback(body)));}
   if(req.method==='POST'&&p==='/api/workflow/master'){const body=await readJson();return send(200,await edit(()=>workflow.attachMaster(body)));}
   if(req.method==='POST'&&p==='/api/workflow/storyboard'){const body=await readJson();return send(200,await edit(()=>workflow.setStoryboard(body)));}
   if(req.method==='POST'&&p==='/api/workflow/dispatch'){const body=await readJson();return send(200,await edit(()=>workflow.dispatch(body)));}
   if(req.method==='POST'&&p==='/api/workflow/analyse'){
    const body=await readJson(10000),before=await workflow.state();
    if(body.expectedRevision!==before.revision||body.projectId!==before.projectId)return fail(409,'WORKFLOW_CHANGED_RELOAD');
    const operationKey=before.projectId+':'+before.revision;
    if(workflowOperations.has(operationKey))return fail(409,'WORKFLOW_OPERATION_RUNNING');
    workflowOperations.add(operationKey);
    try{
    let data=before.data;
    if(body.operation==='qc'){
     if(data.rubric.length!==10)return fail(422,'WORKFLOW_RUBRIC_REQUIRED');
     const result=await runWorkflowLlm({data,operation:'qc',model:body.model,keyPools,fetchImpl:workflowLlmFetchImpl,consent:body.consent});
     data=validateWorkflow({...data,scores:result.scores,hardChecks:result.hardChecks,qcSource:'hubmodel'});
    }else if(body.mode==='hubmodel'){
     const result=await runWorkflowLlm({data,operation:'analyse',model:body.model,keyPools,fetchImpl:workflowLlmFetchImpl,consent:body.consent});
     data=validateWorkflow({...data,assets:result.assets,scenes:result.scenes,shots:result.shots,hardGoals:result.hardGoals,scores:[],hardChecks:[],qcSource:null});
    }else data=validateWorkflow(localWorkflowPlan(data));
    if(!workflowTimeline(data).valid)return fail(422,'WORKFLOW_DURATION_MISMATCH');
    return send(200,await edit(()=>workflow.save({...body,data,note:body.operation==='qc'?'Review QC Hubmodel':body.mode==='hubmodel'?'Mapping Hubmodel':'Kerangka mapping lokal'})));
    }finally{workflowOperations.delete(operationKey);}

   }
   if(req.method==='GET'&&/^\/api\/workflow\/documents\/[a-f0-9]{24}$/.test(p)){
    const state=await workflow.state(),item=state.data.documents.find(d=>d.id===p.split('/')[4]);
    if(!item)return fail(404,'DOCUMENT_NOT_FOUND');
    const bytes=await readFile(resolve(dirname(vaultFile),'workflow','documents',item.id+'.source'));
    return send(200,{text:await extractWorkflowDocument(bytes,item.name)});
   }
   if(req.method==='POST'&&p==='/api/workflow/documents'){
    const body=await readJson(7100000);
    if(typeof body.name!=='string'||body.name.length>180||typeof body.base64!=='string'||body.base64.length>7000000)return fail(422,'DOCUMENT_MAX_5MB');
    const bytes=Buffer.from(body.base64,'base64');if(bytes.toString('base64')!==body.base64)return fail(422,'DOCUMENT_INVALID');
    const text=await extractWorkflowDocument(bytes,body.name),state=await workflow.state(),documentId=randomBytes(12).toString('hex');
    if(body.expectedRevision!==state.revision||body.projectId!==state.projectId)return fail(409,'WORKFLOW_CHANGED_RELOAD');
    const folder=resolve(dirname(vaultFile),'workflow','documents');await mkdir(folder,{recursive:true,mode:0o700});
    await writeFile(join(folder,documentId+'.source'),bytes,{mode:0o600,flag:'wx'});
    const data={...state.data,documents:[...state.data.documents,{id:documentId,name:body.name,sha256:createHash('sha256').update(bytes).digest('hex')}]};
    return send(201,{state:await edit(()=>workflow.save({...body,data,note:'Lampiran dokumen'})),text});
   }
   if(req.method==='GET'&&p==='/api/workflow/export'){
    const data=await workflow.state(),body=JSON.stringify({kind:'studio.workflow-draft',version:1,project:data.data},null,2);
    res.writeHead(200,{'content-type':'application/json; charset=utf-8','content-disposition':'attachment; filename="workflow-draft.json"',...security});res.end(body);return;
   }
   if(req.method==='GET'&&p==='/api/previz/targets')return send(200,previz.targets());
   if(req.method==='POST'&&p==='/api/previz/document')return send(200,await previz.document(await readBinary(),String(req.headers['x-previz-format']||'')));
   if(req.method==='POST'&&p==='/api/previz/plan')return send(200,await previz.plan(await readJson(512000)));
   if(req.method==='GET'&&p==='/api/motion/status')return send(200,await motion.status());
   if(req.method==='POST'&&p==='/api/motion/preview')return send(200,await motion.preview(await readJson(12000)));
   if(req.method==='POST'&&p==='/api/motion/generate')return send(202,await motion.generate(await readJson(12000)));
   if(req.method==='GET'&&p==='/api/workspace'){const saved=await workspace.read();return send(200,{saved,currentInputHash:saved?.workspace?.input?portableHash(saved.workspace.input):null});}
   if(req.method==='POST'&&p==='/api/workspace/preview')return send(200,workspace.preview(await readJson(40_000)));
   if(req.method==='POST'&&p==='/api/workspace/save'){
     const {expectedCurrentInputHash=null,...input}=await readJson(40_000);
     const saved=await edit(()=>workspace.save(input,{expectedCurrentInputHash}));
     return send(200,{workspace:saved,currentInputHash:portableHash(saved.input)});
   }
   if(req.method==='GET'&&p==='/api/workspace/export'){
     const data=await workspace.exportPortable();const body=JSON.stringify(data);
     res.writeHead(200,{'content-type':'application/json; charset=utf-8','content-disposition':'attachment; filename="dramasaku-proyek.json"','content-length':Buffer.byteLength(body),...security});res.end(body);return;
   }
   if(req.method==='POST'&&p==='/api/workspace/import'){
     const input=await readJson(90_000);if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['project','replace','expectedCurrentInputHash'].includes(k)))return fail(422,'PROJECT_IMPORT_INVALID');
     const imported=await edit(()=>workspace.importPortable(input.project,{replace:input.replace===true,expectedCurrentInputHash:input.expectedCurrentInputHash??null}));return send(200,{workspace:imported});
   }
   if(req.method==='GET'&&p==='/api/image/status'&&internalTeam){
     const profile=imageProfile;
     if(!profile){
      const empty={liveAvailable:false,configured:false,models:[],modelSpecs:[],catalogPriceCards:[],paidCalls:false,reason:'IMAGE_ACCOUNT_RATE_UNVERIFIED'};
      return send(200,isUserRole?sanitizeImageStatusForUser(empty,studioCore):empty);
     }
     const cat=await studioCapabilities.readProviderCatalog(profile.provider);
     const specs=cat.modelIds.map(profile.spec).filter(Boolean).map(m=>({...m,
      maxReferences:Math.min(m.maxReferences,10),
      tariff:Object.fromEntries(m.sizes.map(size=>[size,profile.models.get(m.id).choices.get(size).priceMicrosByReferenceCount.slice(0,11)])),
      tariffIdr:Object.fromEntries(m.sizes.map(size=>[size,profile.models.get(m.id).choices.get(size).priceMicrosByReferenceCount.slice(0,11).map(v=>Math.round((v*IDR_PER_CNY)/1e6))])),
     }));
     const active=specs.length>0;
     const sufficient=specs.some(m=>m.sizes.some(size=>profile.quote({model:m.id,size},IDR_PER_CNY).micros<=profileAvailable(profile)));
     const cards=specs.map(m=>{
       const price=m.sizes.reduce((min,size)=>Math.min(min,profile.quote({model:m.id,size},IDR_PER_CNY).micros),Infinity);
       return {id:m.id,cny:price/1000000,idr:Math.round(price*IDR_PER_CNY/1000000),from:true};
     });
     for(const id of profile.catalogOnly)if(cat.modelIds.includes(id))cards.push({id,cny:null,idr:null,priceConflict:true});
     const full={liveAvailable:active&&sufficient,configured:cat.configured,models:specs.map(m=>m.id),modelSpecs:specs,
       catalogPriceCards:cards,catalogState:cat.state,privateImageRoute:active,idrPerCny:IDR_PER_CNY,
       paidCalls:active&&sufficient,reason:active?(sufficient?'':'IMAGE_BUDGET_REQUIRED'):'IMAGE_ACCOUNT_RATE_UNVERIFIED'};
     return send(200,isUserRole?sanitizeImageStatusForUser(full,studioCore):full);
   }
   if(req.method==='GET'&&p==='/api/image/status'){const st=await studioCapabilities.status({service:'image'});const live=st.configured&&st.state==='connected'&&st.models.length>0;const modelSpecs=IMAGE_MODELS.filter(m=>st.models.includes(m.id)).map(m=>({id:m.id,label:m.label,sizes:m.sizes,ratios:m.ratios||{'1:1':m.sizes},maxReferences:m.maxReferences}));const full={liveAvailable:!internalTeam&&live,configured:st.configured,provider:st.provider,models:st.models,modelSpecs,paidCalls:!!(!internalTeam&&managedVideo&&live),reason:internalTeam?'HUBMODEL_WALLET_UNVERIFIED':live?'':st.configured?'IMAGE_MODEL_NOT_AVAILABLE':'IMAGE_NO_ACTIVE_KEY'};return send(200,isUserRole?sanitizeImageStatusForUser(full,studioCore):full);}
   if(req.method==='GET'&&p==='/api/images/jobs'){
    const projectId=await currentProject();
    const list=await imageResults.recoverAll({projectId,ownerId:isUserRole?actorOwnerId:null});
    return send(200,{jobs:isUserRole?list.map(j=>sanitizeImageJobForUser(j,studioCore)):list});
   }
   if(req.method==='POST'&&p==='/api/images/generate'){
     if(internalTeam)return fail(409,'HUBMODEL_WALLET_UNVERIFIED');
     if(!credits)return fail(409,'CREDIT_UNAVAILABLE');
     const body=await readJson(16000);
     if(body?.consent!=='I_ACCEPT_PROVIDER_CHARGES')return fail(403,'PAID_CONSENT_REQUIRED');
     const jobId=randomBytes(12).toString('hex');
     const spec={studio:'image',provider:'hubmodel',model:'gpt-image-2'};
     const cap=credits.estimate(spec);
     credits.hold(jobId,'local-admin',spec,cap);
     let providerSucceeded=false;
     try{
       await imageResults.begin({id:jobId,projectId:await currentProject(),charged:cap});
       const result=await imageEngine.generate({input:body.input,consent:body.consent,resolveAsset:id=>seedance.resolveAsset(id),readAsset:id=>seedance.readAsset(id)});
       providerSucceeded=true;
       const saved=await imageResults.finish(jobId,result);
       return send(201,{asset:saved.asset,charged:cap,jobId});
     }catch(e){
       if(providerSucceeded)return send(202,{jobId,state:e.code==='IMAGE_RESULT_PERSIST_FAILED'?'result_storage_failed':'result_received',error:e.code==='IMAGE_RESULT_PERSIST_FAILED'?e.code:'IMAGE_ASSET_RECOVERY_PENDING'});
       const ambiguous=['IMAGE_SUBMISSION_UNKNOWN','IMAGE_PROVIDER_INVALID'].includes(e.code);
       await imageResults.failed(jobId,ambiguous).catch(()=>{});
       if(!ambiguous)credits.release(jobId);
       throw e;
     }
   }
   if(req.method==='GET'&&p==='/api/seedance/catalog')return send(200,catalogWithShortInfo());
   if(req.method==='GET'&&p==='/api/tts/status'){const state=await tts.list(),projectId=await currentProject();state.jobs=state.jobs.filter(j=>!j.projectId||j.projectId===projectId);return send(200,state);}
   if(req.method==='POST'&&p==='/api/tts/preview')return send(200,tts.preview(await readJson(16000)));
   if(req.method==='POST'&&p==='/api/tts/draft')return send(201,{job:await tts.draft(await readJson(16000),{projectId:await currentProject()})});
   if(req.method==='GET'&&/^\/api\/tts\/jobs\/[a-f0-9]{24}\/draft$/.test(p))return send(200,{draft:await tts.readDraft(p.split('/')[4])});
   if(req.method==='POST'&&p==='/api/tts/generate')return send(201,{job:await tts.generate(await readJson(16000))});
   if(req.method==='GET'&&/^\/api\/tts\/jobs\/[a-f0-9]{24}\/audio$/.test(p)){
     const audio=await tts.audio(p.split('/')[4]);res.writeHead(200,{'content-type':'audio/mpeg','content-length':audio.size,'content-disposition':'inline; filename="dramasaku-narration.mp3"',...security});audio.stream.pipe(res);return;
   }
   if(req.method==='POST'&&/^\/api\/tts\/jobs\/[a-f0-9]{24}\/attach$/.test(p)){
     const audio=await tts.audio(p.split('/')[4]);const asset=await seedance.addAsset(audio.bytes,'dramasaku-voiceover.mp3',{projectId:await currentProject()});return send(201,{asset});
   }
   if(req.method==='GET'&&p==='/api/video/catalog'){const cat=catalogWithShortInfo();return send(200,isUserRole?sanitizeVideoCatalogForUser(cat,studioCore):cat);}
   if(req.method==='POST'&&p==='/api/video/preview'){const raw=await readJson(200000);const input=await inspectInput(resolveVideoInputModel(raw).input,{ownerId:actorOwnerId,isAdmin:!isUserRole});if(managedVideo){const plan=await videoEngine.prepare(input,videoAsset);const out={...plan,quote:videoEngine.control().routes.find(r=>r.id===plan.provider)?.quote,estimate:videoEngine.estimateFor(plan.provider,plan.model,plan.input.duration,plan.referenceVideoSeconds)};return send(200,isUserRole?sanitizeVideoPreviewForUser(out,studioCore):out);}return send(200,compileVideo(input,id=>seedance.resolveAsset(id)));}
   if(req.method==='POST'&&p==='/api/video/test'){const raw=await readJson(200000);const input=await inspectInput(resolveVideoInputModel(raw).input,{ownerId:actorOwnerId,isAdmin:!isUserRole});if(internalTeam){const plan=compileVideo(input,id=>seedance.resolveAsset(id),{payloadShape:resolveVideoPayloadShape()});const profile=profiles.find(m=>m.id===plan.model)??candidateProfiles.find(m=>m.id===plan.model);const cardEst=hubmodelPricingCardEstimate(plan.model,plan.input.resolution,plan.input.duration);const estimate=videoEngine.estimateFor(plan.provider,plan.model,plan.input.duration,plan.referenceVideoSeconds,plan.input.resolution)??cardEst?.idrEstimate??null;const estCents=modelCostCents(plan.model,plan.input.duration,plan.input.resolution);const estimateCny=plan.referenceVideoSeconds?(happyWanVideoQuote(plan.input.duration,plan.referenceVideoSeconds,api888Price[plan.model].cny).costMicros/1e6).toLocaleString('en-US',{useGrouping:false,minimumFractionDigits:2,maximumFractionDigits:6}):estCents!=null?(estCents/100).toFixed(2):(cardEst?cardEst.cny.toFixed(2):null);const testedBounds=plan.model===HT_PILOT_MODEL?{resolution:'480p',duration:5,ratio:'9:16',verifiedDebitCny:'1.50',withinVerifiedBound:plan.input.resolution==='480p'&&plan.input.duration===5&&plan.input.ratio==='9:16'}:null;return send(200,{plan:{mode:plan.mode,model:plan.model,provider:plan.provider,duration:plan.input.duration,ratio:plan.input.ratio,resolution:plan.input.resolution,missingReferences:plan.missingReferences},estimate,estimateCny,promptChars:[...plan.input.prompt].length,promptMaxChars:profile?.promptMaxChars??20000,testedBounds,checks:['Prompt, pengaturan dan referensi lokal valid'],outboundRequests:0,paidCalls:0,liveVerified:false});}if(managedVideo&&(profiles.some(m=>m.id===input.model)||input.model==='dramasaku-seedance-2.5')){const plan=await videoEngine.prepare(input,videoAsset);return send(200,{plan,checks:['contract'],outboundRequests:0});}return send(200,await testVideoLocally(input,seedance));}
   if(req.method==='GET'&&p==='/api/video/drafts'){const projectId=await currentProject(),jobs=seedance.listJobs().filter(j=>(!j.projectId||j.projectId===projectId)&&(!isUserRole||(j.ownerId||'legacy-admin')===actorOwnerId));return send(200,{jobs:jobs.filter(j=>j.provider==='hubmodel'),legacyJobs:jobs.filter(j=>j.provider!=='hubmodel')});}
   if(req.method==='POST'&&p==='/api/video/drafts'){const raw=await readJson(200000);const input=await inspectInput(resolveVideoInputModel(raw).input,{ownerId:actorOwnerId,isAdmin:!isUserRole});return send(201,await seedance.createJob(input,{provider:'hubmodel',projectId:await currentProject(),ownerId:actorOwnerId}));}
   if(req.method==='GET'&&/^\/api\/video\/drafts\/[a-f0-9]{24}$/.test(p)){const job=await seedance.getJob(p.split('/')[4]);if(job.provider!=='hubmodel'||(isUserRole&&(job.ownerId||'legacy-admin')!==actorOwnerId))return fail(404,'JOB_NOT_FOUND');return send(200,{job});}
   if(req.method==='GET'&&p==='/api/production')return send(200,await production.state());
   if(req.method==='POST'&&/^\/api\/production\/(brief|review|timeline|render)$/.test(p)){const input=await readJson(30000);return send(p.endsWith('/render')?202:200,await edit(()=>production[p.split('/')[3]](input)));}
   if(req.method==='GET'&&/^\/api\/production\/renders\/[a-f0-9]{24}\/media$/.test(p)){const media=await production.media(p.split('/')[4]);res.writeHead(200,{'content-type':'video/mp4','content-length':media.size,'content-disposition':'inline; filename=dramasaku-film-lokal.mp4',...security});media.stream.pipe(res);return;}
   if(req.method==='GET'&&p==='/api/project-package/export'){let skipped=0;const data=await edit(()=>packages.export({onMissingDrafts:n=>{skipped=n;}}));const body=JSON.stringify(data);res.writeHead(200,{'content-type':'application/json; charset=utf-8','content-disposition':'attachment; filename=dramasaku-project.studio.json','x-skipped-video-drafts':String(skipped),'content-length':Buffer.byteLength(body),...security});res.end(body);return;}
   if(req.method==='POST'&&p==='/api/project-package/preview')return send(200,packages.preview(await readJson(95_000_000)));
   if(req.method==='POST'&&p==='/api/project-package/import'){const input=await readJson(95_000_000);return send(200,await edit(()=>packages.import(input)));}
   if(req.method==='GET'&&p==='/api/studio/status'){const img=internalTeam?null:await studioCapabilities.status({service:'image'}).catch(()=>null);return send(200,{version:'0.8.0',mode:'local_internal',tools:await localTools(),paidVideoEnabled:videoEnabled&&videoCapabilityVerified,paidTtsEnabled:false,paidImageEnabled:!!(!internalTeam&&img&&img.configured&&img.state==='connected'&&img.models.length),readOnlyVideo:readOnlyEnabled,modelCount:videoCatalog().models.length,sharing:'portable_package',maxPackageMediaBytes:64*1024*1024,multiUser:multiUserEnabled,uiV14Enabled,teamGalleryEnabled});}
   if(req.method==='GET'&&p==='/api/video/status'){
    const state=await videoStatus(isUserRole?actorOwnerId:null,!isAdmin), policy=videoEngine.control();
    if(isUserRole)return send(200,sanitizeVideoStatusForUser(state,studioCore));
    const ready=new Set(state.availableModels??[]);
    const pricingStatusByModel=Object.fromEntries(profiles.filter(m=>priceEntryFor(m.id)&&!retiredVideoModels.has(m.id)).map(m=>{
     const route=policy.routes.find(r=>r.id===m.provider);
     const off=route?.models?.[m.id]?.enabled===false||route?.modelList?.some(x=>x.id===m.id&&x.enabled===false);
     const enabled=(m.provider==='888api'&&paid888Configured&&staging888Models.includes(m.id))||Boolean(route?.enabled&&(policy.mode==='auto'||policy.manual===route.id));
     return [m.id,off?'off':ready.has(m.id)?'ready':enabled?'waiting':'off'];
    }));
    return send(200,{...state,pricingStatusByModel});
   }
   if(req.method==='POST'&&p==='/api/video/import'){if(!isAdmin)return fail(403,'ADMIN_REQUIRED');return send(201,{job:await videoEngine.importTask(await readJson(3000),await currentProject())});}
   if(req.method==='POST'&&p==='/api/video/submit'){const body=await readJson(200000);const input=resolveVideoInputModel(body?.input).input;await inspectInput(input,{ownerId:actorOwnerId,isAdmin:!isUserRole});const job=await videoEngine.submit({...body,input},await currentProject(),'local_generation',actorOwnerId);return send(201,{job:isUserRole?sanitizeVideoJobForUser(job,studioCore):job});}
   const scopedVideoJob=p.match(/^\/api\/video\/jobs\/([a-f0-9]{24})\/(check|attach|media)$/);
   if(scopedVideoJob){
    if(!await videoEngine.projectAllowsJob(scopedVideoJob[1],await currentProject()))return fail(404,'VIDEO_JOB_NOT_FOUND');
    if(isUserRole){
     const j=videoEngine.job(scopedVideoJob[1]);
     if((j.ownerId||'local-admin')!==actorOwnerId)return fail(404,'VIDEO_JOB_NOT_FOUND');
    }
   }
   if(req.method==='POST'&&/^\/api\/video\/jobs\/[a-f0-9]{24}\/check$/.test(p)){const job=managedVideo?videoEngine.job(p.split('/')[4]):await videoEngine.check(p.split('/')[4]);return send(200,{job:isUserRole?sanitizeVideoJobForUser(job,studioCore):job});}
   if(req.method==='POST'&&/^\/api\/video\/jobs\/[a-f0-9]{24}\/attach$/.test(p)){
     return await edit(async()=>{
      const asset=await videoEngine.attach(p.split('/')[4],await currentProject());
      return send(201,{asset});
     });
   }
   if(req.method==='GET'&&/^\/api\/video\/jobs\/[a-f0-9]{24}\/media$/.test(p)){
     const info=await videoEngine.mediaPath(p.split('/')[4]);
     if(u.searchParams.get('poster')==='1'){
      info.stream.destroy();
      await serveVideoPoster(res,info.path,'job-'+p.split('/')[4]);return;
     }
     const disposition=u.searchParams.get('download')==='1'?'attachment':'inline';
     const headers={...security,'accept-ranges':'bytes','content-type':'video/mp4','content-disposition':disposition+'; filename="dramasaku-'+p.split('/')[4]+'.mp4"'};
     let stream=info.stream;
     if(req.headers.range){
      const match=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      const start=match?.[1]?Number(match[1]):Math.max(0,info.size-Number(match?.[2]));
      const end=match?.[1]&&match[2]?Math.min(info.size-1,Number(match[2])):info.size-1;
      stream.destroy();
      if(!match||(!match[1]&&!match[2])||!Number.isSafeInteger(start)||start>end){
       res.writeHead(416,{...headers,'content-range':'bytes */'+info.size});res.end();return;
      }
      stream=createReadStream(info.path,{start,end});
      res.writeHead(206,{...headers,'content-range':'bytes '+start+'-'+end+'/'+info.size,'content-length':end-start+1});
     }else res.writeHead(200,{...headers,'content-length':info.size});
     res.once('close',()=>stream.destroy());stream.on('error',()=>res.destroy());stream.pipe(res);return;
   }
   const ap=p.startsWith('/api/assets')?'/api/seedance/assets'+p.slice('/api/assets'.length):p;
   const selectedLibraryAsset=async id=>{const a=seedance.resolveAsset(id);return a&&(!a.projectId||a.projectId===await currentProject())&&(!isUserRole||(a.ownerId||'legacy-admin')===actorOwnerId)?a:null;};
   if(req.method==='DELETE'&&/^\/api\/seedance\/assets\/[a-f0-9]{24}$/.test(ap)){
    return await edit(async()=>{
     const id=ap.split('/')[4];
     if(!await selectedLibraryAsset(id))return fail(404,'ASSET_NOT_FOUND');
     if(production.isRenderSource(id))return fail(409,'RENDER_BUSY');
     await seedance.removeAsset(id,await currentProject(),{ownerId:actorOwnerId,isAdmin:!isUserRole});
     await production.pruneMissingAssets();
     return send(200,{deleted:true});
    });
   }
   const detailMatch=ap.match(/^\/api\/seedance\/assets\/([a-f0-9]{24})\/generation-detail$/);
   if(req.method==='GET'&&detailMatch){
    const projectId=await currentProject(),asset=seedance.resolveAsset(detailMatch[1]);
    if(!asset||asset.projectId!==projectId||(isUserRole&&(asset.ownerId||'legacy-admin')!==actorOwnerId)||!asset.generationDetail)return fail(404,'ASSET_DETAIL_NOT_FOUND');
    const {prompt,references}=asset.generationDetail;
    return send(200,{prompt,references:references.map(({assetId,role})=>{
     const ref=assetId&&seedance.resolveAsset(assetId),kind=generationReferenceKind(role);
     return ref&&ref.projectId===projectId&&(!isUserRole||(ref.ownerId||'legacy-admin')===actorOwnerId)&&ref.kind===kind
      ?{role,kind,assetId:ref.id,name:ref.name}:{role,kind,assetId:null};
    })});
   }
   if(req.method==='GET'&&ap==='/api/seedance/assets'){const projectId=await currentProject();return send(200,{assets:seedance.listAssets().filter(a=>(!a.projectId||a.projectId===projectId)&&(!isUserRole||(a.ownerId||'legacy-admin')===actorOwnerId))});}
   if(req.method==='POST'&&/^\/api\/seedance\/assets\/[a-f0-9]{24}\/reference$/.test(ap)){const id=ap.split('/')[4];if(!await selectedLibraryAsset(id))return fail(404,'ASSET_NOT_FOUND');const {reference}=await readJson(3000);return send(200,{asset:await seedance.bindReference(id,reference)});}
   if(req.method==='POST'&&/^\/api\/seedance\/assets\/[a-f0-9]{24}\/inspect$/.test(ap)){const id=ap.split('/')[4];if(!await selectedLibraryAsset(id))return fail(404,'ASSET_NOT_FOUND');return send(200,{asset:await seedance.inspectAsset(id)});}
   if(req.method==='POST'&&ap==='/api/seedance/assets'){
      const encoded=req.headers['x-asset-name']||'attachment';let name;try{name=decodeURIComponent(encoded);}catch{ return fail(422,'INVALID_ASSET_NAME');}
      const expectedKind=req.headers['x-attachment-kind']??null;
      if(expectedKind&&!['image','video','audio'].includes(expectedKind))return fail(422,'ATTACHMENT_KIND_MISMATCH');
      let selectedModel=null;
      const rawModelHeader=req.headers['x-video-model'];
      if(typeof rawModelHeader==='string'&&rawModelHeader.trim()){
       let decodedModel;try{decodedModel=decodeURIComponent(rawModelHeader.trim());}catch{return fail(422,'INVALID_MODEL_HEADER');}
       const resolved=studioCore.resolveModelInput('video',decodedModel);
       const techId=resolved?.technicalModelId||decodedModel;
       selectedModel=[...profiles,...candidateProfiles].find(m=>m.id===techId)||null;
      }
      if(expectedKind==='video'&&selectedModel&&(selectedModel.maxVideos??10)<=0){
       return fail(422,'VIDEO_REFERENCE_NOT_SUPPORTED_BY_MODEL');
      }
      const projectId=await currentProject();
      const isDirectHub=selectedModel&&(studioVideoModels.includes(selectedModel.id)||selectedModel.id==='dramasaku-seedance-2.5');
      const maxUploadBytes=expectedKind==='video'
       ?(isDirectHub?10_000_000:Math.min(STRICT_VIDEO_UPLOAD_BYTES,selectedModel?.maxReferenceVideoBytes??STRICT_VIDEO_UPLOAD_BYTES))
       :20*1024*1024;
      let asset=await seedance.addAsset(await readBinary(maxUploadBytes),name,{projectId,ownerId:actorOwnerId,expectedKind});
      if(expectedKind){
       try{
        asset=await seedance.inspectAsset(asset.id);
        if(asset.kind==='video'){
         const minDur=selectedModel?.minReferenceClipSeconds??STRICT_VIDEO_MIN_SECONDS;
         const maxDur=selectedModel?.maxReferenceClipSeconds??selectedModel?.maxDuration??STRICT_VIDEO_MAX_SECONDS;
         const dur=Number(asset.durationSeconds);
         if(!Number.isFinite(dur)||dur<minDur||dur>maxDur){
          throw Object.assign(Error('VIDEO_UPLOAD_DURATION_OUT_OF_RANGE'),{code:'VIDEO_UPLOAD_DURATION_OUT_OF_RANGE',status:422});
         }
        }
       }catch(e){
        await seedance.removeAsset(asset.id,projectId,{ownerId:actorOwnerId,isAdmin:true});
        throw e;
       }
      }
      return send(201,{asset});
   }
   if(req.method==='POST'&&p==='/api/image-studio/import'){
     const encoded=req.headers['x-asset-name']||'reference';let name;try{name=decodeURIComponent(encoded);}catch{return fail(422,'INVALID_ASSET_NAME');}
     const maxImgBytes=imageProfile?32*1024*1024:20*1024*1024;
     const result=await importImage(await readBinary(maxImgBytes),name,{normalizeWebp:Boolean(imageProfile)});
     const asset=await seedance.addAsset(result.bytes,result.name,{projectId:await currentProject(),ownerId:actorOwnerId,maxImageBytes:maxImgBytes});
     return send(201,{asset:await seedance.inspectAsset(asset.id),converted:result.converted});
   }
   if(req.method==='GET'&&/^\/api\/seedance\/assets\/[a-f0-9]{24}\/media$/.test(ap)){
      const id=ap.split('/')[4],asset=await selectedLibraryAsset(id);if(!asset)return fail(404,'ASSET_NOT_FOUND');
      const download=u.searchParams.get('download')==='1';
      const headers={'content-type':asset.mime,'content-disposition':download?'attachment':'inline',...security};
      if(asset.kind==='video'){
       const path=seedance.localPath(id),st=await lstat(path);
       if(!st.isFile()||st.size!==asset.bytes)return fail(409,'ASSET_INTEGRITY_FAILED');
       if(u.searchParams.get('poster')==='1'){
        await serveVideoPoster(res,path,'asset-'+id+'-'+String(asset.sha256||'').slice(0,12));return;
       }
       let begin=0,end=st.size-1;
       if(req.headers.range){
        const m=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
        begin=m?.[1]?Number(m[1]):Math.max(0,st.size-Number(m?.[2]));
        end=m?.[1]&&m?.[2]?Math.min(st.size-1,Number(m[2])):st.size-1;
        if(!m||(!m[1]&&!m[2])||!Number.isSafeInteger(begin)||begin>end){res.writeHead(416,{...headers,'content-range':'bytes */'+st.size});res.end();return;}
       }
       const stream=createReadStream(path,{start:begin,end});
       res.writeHead(req.headers.range?206:200,{...headers,'accept-ranges':'bytes','content-length':end-begin+1,...(req.headers.range?{'content-range':'bytes '+begin+'-'+end+'/'+st.size}:{})});
       res.once('close',()=>stream.destroy());stream.on('error',()=>res.destroy());stream.pipe(res);return;
      }
      const {bytes}=await seedance.readAsset(id);
      res.writeHead(200,{...headers,'content-length':bytes.length});res.end(bytes);return;
   }
   if(req.method==='GET'&&p==='/api/seedance/jobs')return send(200,{jobs:seedance.listJobs()});
   if(req.method==='GET'&&/^\/api\/seedance\/jobs\/[a-f0-9]{24}$/.test(p))return send(200,{job:await seedance.getJob(p.split('/')[4])});
   if(req.method==='POST'&&p==='/api/seedance/preview'){
      const input=await readJson(100000);const plan=compileVideo(input,id=>seedance.resolveAsset(id));return send(200,plan);
   }
   if(req.method==='POST'&&p==='/api/seedance/jobs'){
      const input=await readJson(100000);const created=await seedance.createJob(input);return send(201,created);
   }
   if(req.method==='GET'&&p==='/api/key-pools'){if(!isAdmin)return fail(403,'ADMIN_REQUIRED');return send(200,await keyPools.list());}
   if(req.method==='POST'&&p==='/api/key-pools'){
     if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
     const input=await readJson();
     if(internalTeam){
       const reqGroup=input.group==='creative'?'creative':'video';
       const allowedProviders=reqGroup==='creative'?['hubmodel']:['hubmodel','888api'];
       if(!allowedProviders.includes(input.provider))return fail(422,'KEY_PROVIDER_UNSUPPORTED');
       const key=await keyPools.add(keyOnboardingInput({...input,group:reqGroup,provider:input.provider,dailyLimit:reqGroup==='video'?null:(input.dailyLimit??100)}));
       return send(201,{key,connection:null});
     }
     const key=await keyPools.add(keyOnboardingInput(input));
     let connection=null;
     if(!input.group&&['hubmodel','888api'].includes(key.provider)){
       try{connection=await keyConnection.test({keyId:key.id});}
       catch(e){connection={state:'unavailable',errorCode:e.code||'KEY_CHECK_UNAVAILABLE',matchingVideoModels:[]};}
     }
     return send(201,{key,connection});
   }
   if(req.method==='POST'&&p==='/api/key-pools/test'){
     if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
     const body=await readJson(1000);if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).join(',')!=='keyId')return fail(422,'KEY_CHECK_INPUT_INVALID');
     return send(200,await keyConnection.test(body));
   }
   if(req.method==='POST'&&p==='/api/key-pools/move-to-video'){
     if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
     const body=await readJson(1000);if(!body||Object.keys(body).join(',')!=='keyId')return fail(422,'KEY_CHECK_INPUT_INVALID');
     const key=await keyPools.moveToVideo(body.keyId);return send(200,{key,connection:null});
   }
   if(req.method==='POST'&&p==='/api/key-pools/policy'){
      if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
      const {group,strategy}=await readJson();return send(200,await keyPools.setPolicy(group,strategy));
   }
   if(req.method==='POST'&&p==='/api/key-pools/preview'){
      if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
      const {group,provider}=await readJson();return send(200,await keyPools.preview(group,provider));
   }
   if(req.method==='POST'&&p==='/api/key-pools/update'){
    if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
    const body=await readJson();
    if(internalTeam){const key=(await keyPools.list()).pools.flatMap(p=>p.keys).find(k=>k.id===body.id);if(key&&!['hubmodel','888api'].includes(key.provider))return fail(422,'KEY_PROVIDER_UNSUPPORTED');}
    return send(200,{key:await keyPools.update(body)});
   }
   if(req.method==='DELETE'&&/^\/api\/key-pools\/[a-f0-9]{24}$/.test(p)){
    if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
    return send(200,await keyPools.remove(p.split('/')[3]));
   }
   if(req.method==='GET'&&p==='/api/keys'){if(!isAdmin)return fail(403,'ADMIN_REQUIRED');return send(200,{slots:await vault.list(),usage:'encrypted-local-only; actual paid integrations disabled'});}
   if(req.method==='POST'&&p==='/api/keys'){
      if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
      const {slot,secret}=await readJson();await vault.put(slot,secret);return send(200,{slot,configured:true,secretReturned:false});
   }
   if(req.method==='DELETE'&&p.startsWith('/api/keys/')){
     if(!isAdmin)return fail(403,'ADMIN_REQUIRED');
     const slot=p.slice('/api/keys/'.length);await vault.remove(slot);return send(200,{slot,configured:false});
   }
   if(req.method==='GET'&&p==='/api/demo/state'){
     const {selectedTakes, ...state}=demo.getState();return send(200,{...state,selectedTakes:selectedTakes?.map(t=>({shotId:t.shotId,decision:t.decision}))??[]});
   }
   if(req.method==='POST'&&p.startsWith('/api/demo/')){
     const step=p.slice('/api/demo/'.length);if(step==='reset'){demo.reset();return send(200,{ok:true});}
     const allowed=['plan','approve','review','export','render','publish'];if(!allowed.includes(step))return fail(404,'UNKNOWN_ACTION');
     await demo.advance(step);return send(200,{step:demo.getState().step,ok:true});
   }
   if(req.method==='GET'&&p==='/api/demo/final.mp4'){
     const bytes=await demo.readOutput();res.writeHead(200,{'content-type':'video/mp4','content-length':bytes.length,...security});res.end(bytes);return;
   }
   return fail(404,'NOT_FOUND');
  }catch(e){const expected=['SECRET_INVALID','INVALID_PROVIDER_SLOT','INVALID_STATE','INVALID_ACTION','VAULT_FORMAT_INVALID'];const rawCode=e.code||'SERVER_ERROR';const sNow=session(req);const outCode=sNow?.role==='user'?sanitizeErrorCodeForUser(rawCode):rawCode;return fail(e.status||(e.name==='DomainError'||expected.includes(e.code||e.message)?422:500),outCode);}
 });
 async function cleanAssets(){
  if(managedVideo)await imageResults.recoverAll({skipRemote:true});
  await seedance.expireAssets(production.isRenderSource);
  await deliveryMedia.prune(seedance.listAssets().map(a=>a.id));
  await videoEngine.closeStaleStagingJobs();
  await videoEngine.expireResults();
  await production.expireRenders();
  await production.pruneMissingAssets();
 }
 return {server,vault,keyPools,studioCore,demo,seedance,workspace,videoEngine,tts,production,packages,workflow,listen:async()=>{await seedance.init();if(pilotConfigured){paidPilot=openTeamPaidPilot(join(dirname(vaultFile),'team-paid-pilot.sqlite'),{pilotCents:activePilotCents,estimateCny:activePilotEstimateCny});paidPilot.releaseUnsentAtBoot();}await videoEngine.init();await tts.init();await production.init();
  if(managedVideo){
   credits=openCredits(join(dirname(vaultFile),'internal-credit.sqlite'));
   credits.seedRates();
   for(const u of credits.pendingVideo()){
    const job=videoEngine.creditJob(u.job);
    if(!job||job.released)credits.release(u.job);
   }
  }
  if(managedVideo){
   imageProfile=await profileStore?.load()??null;
   for(const row of await imageResults.teamHolds())if(!teamBudget.usageFor(row.id))imageHolds.set(row.id,{provider:row.provider,micros:row.costMicros});
   await imageResults.recoverAll({startup:true,skipRemote:true});
  }
  await cleanAssets();
  await new Promise(resolve=>server.listen(port,host,resolve));
  let timer;
  function schedule(){
   if(!server.listening)return;
   const deadlines=seedance.listAssets().filter(a=>a.expiresAt&&!production.isRenderSource(a.id)).map(a=>Date.parse(a.expiresAt)-Date.now());
   const delay=Math.max(1000,Math.min(60_000,...deadlines));
   timer=setTimeout(async()=>{
    try{await edit(cleanAssets);}catch{console.error('Pembersihan aset gagal. Akan dicoba kembali.');}
    schedule();
   },delay);
   timer.unref();
  }
  schedule();
  const resultPoll=createVideoPollScheduler({
   pump:()=>managedVideo?videoEngine.pump():undefined,
   pendingIds:()=>videoEngine.pendingIds(),
   check:id=>videoEngine.check(id),
  },{maxChecks:managedVideo?Math.max(4,Math.min(12,maxOpenVideoJobs)):1});
  if(videoEnabled||readOnlyEnabled)resultPoll.start();
  server.once('close',()=>{
   clearTimeout(timer);resultPoll.stop();
   void videoEngine.close().catch(()=>{}).finally(()=>{paidPilot?.close();credits?.close();studioCore?.close();});
  });
 }};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const port=Number(process.env.PORT||4184);const app=createLocalConsole({port,internalTeam:true});await app.listen();console.log(`Dramasaku offline operator console: http://127.0.0.1:${port} (local only; paid APIs disabled)`);}catch(e){console.error(`Cannot start local console: ${e.message}`);process.exitCode=1;}
}
