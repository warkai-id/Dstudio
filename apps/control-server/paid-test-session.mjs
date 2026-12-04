// Opt-in paid test session budget & automatic CNY debit reconciliation.
// NEVER represents a top-up, internal credit wallet, or actual Hubmodel balance.
// Uses explicit "batas tes manual" cap (e.g. ¥33.82 CNY) until live provider wallet
// read is verified. Only verified reference-capable Hubmodel routes are permitted.
import {mkdir,readFile,rename,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {randomBytes} from 'node:crypto';

export const PAID_TEST_ROUTES=Object.freeze({
 'seedance2.5-S（全参考）':Object.freeze({
  id:'seedance2.5-S（全参考）',
  label:'Seedance 2.5 Full Reference S 720p',
  unitPriceCny:0.35,
  basis:'per-second',
  source:'hubmodel-catalog-live',
 }),
 'Seedance2.5 · 720P（全参考）':Object.freeze({
  id:'Seedance2.5 · 720P（全参考）',
  label:'Seedance 2.5 Route 3',
  unitPriceCny:0.468,
  basis:'per-second',
  source:'hubmodel-catalog-live',
 }),
});

export const ALLOWED_PAID_TEST_MODELS=Object.freeze(Object.keys(PAID_TEST_ROUTES));

const bad=(code,status=409)=>Object.assign(new Error(code),{code,status});

export function toMcny(cny){
 const n=Number(cny);
 if(!Number.isFinite(n)||n<0)return null;
 return Math.round(n*1000);
}

export function fromMcny(mcny){
 if(!Number.isSafeInteger(mcny))return 0;
 return Number((mcny/1000).toFixed(3));
}

export function formatCny(cny){
 const n=Number(cny);
 if(!Number.isFinite(n))return '—';
 const fixed=Math.abs(n*100-Math.round(n*100))>0.0001?n.toFixed(3):n.toFixed(2);
 return '¥'+fixed.replace('.',',');
}

export function verifiedTestRoutePrice(modelId){
 return Object.hasOwn(PAID_TEST_ROUTES,modelId)?PAID_TEST_ROUTES[modelId]:null;
}

export function estimatePaidTestCostCny(modelId,seconds){
 const route=verifiedTestRoutePrice(modelId);
 if(!route)return null;
 const s=Math.min(30,Math.max(1,Math.floor(Number(seconds)||0)));
 if(!Number.isFinite(Number(seconds))||Number(seconds)<1)return null;
 const costMcny=Math.round(route.unitPriceCny*s*1000);
 return {
  model:route.id,
  unitPriceCny:route.unitPriceCny,
  basis:route.basis,
  source:route.source,
  seconds:s,
  costMcny,
  costCny:fromMcny(costMcny),
 };
}

export function createPaidTestSession({file,manualCapCny}={}){
 const capMcny=toMcny(manualCapCny);
 if(!file||typeof file!=='string')throw bad('PAID_TEST_SESSION_FILE_INVALID',500);
 if(capMcny===null||capMcny<=0)throw bad('PAID_TEST_CAP_INVALID',422);
 let jobs={};
 let initialized=false;

 async function save(){
  await mkdir(dirname(file),{recursive:true,mode:0o700});
  const tmp=join(dirname(file),`.paid-test-${randomBytes(8).toString('hex')}.tmp`);
  await writeFile(tmp,JSON.stringify({version:1,manualCapCny:fromMcny(capMcny),jobs},null,2),{flag:'wx',mode:0o600});
  await rename(tmp,file);
 }

 function totals(){
  let spentMcny=0,heldMcny=0,unknownCount=0,unverifiedDebitCount=0,settledCount=0;
  for(const entry of Object.values(jobs)){
   if(entry.status==='settled'){spentMcny+=entry.actualMcny||0;settledCount++;}
   else if(entry.status==='held'||entry.status==='unknown'||entry.status==='debit_unverified'){
    heldMcny+=entry.heldMcny||0;
    if(entry.status==='unknown')unknownCount++;
    if(entry.status==='debit_unverified')unverifiedDebitCount++;
   }
  }
  const availableMcny=Math.max(0,capMcny-spentMcny-heldMcny);
  return {capMcny,spentMcny,heldMcny,availableMcny,unknownCount,unverifiedDebitCount,settledCount};
 }

 return Object.freeze({
  allowedModels:ALLOWED_PAID_TEST_MODELS,
  isAllowedModel(modelId){return Boolean(verifiedTestRoutePrice(modelId));},
  priceFor(modelId){return verifiedTestRoutePrice(modelId);},
  estimate(modelId,seconds){return estimatePaidTestCostCny(modelId,seconds);},
  async init(){
   try{
    const raw=JSON.parse(await readFile(file,'utf8'));
    if(raw?.version===1&&raw.jobs&&typeof raw.jobs==='object'&&!Array.isArray(raw.jobs)){
     jobs=raw.jobs;
    }
   }catch(e){if(e.code!=='ENOENT')throw e;}
   initialized=true;
   await save();
  },
  totals(){return totals();},
  hasUnverifiedDebit(){
   const t=totals();
   return t.unverifiedDebitCount>0||t.unknownCount>0;
  },
  canAfford(costMcny){
   if(!Number.isSafeInteger(costMcny)||costMcny<=0)return false;
   return totals().availableMcny>=costMcny;
  },
  walletStatus(){
   const t=totals();
   const availableCny=fromMcny(t.availableMcny);
   const manualCap=fromMcny(t.capMcny);
   const spentCny=fromMcny(t.spentMcny);
   const heldCny=fromMcny(t.heldMcny);
   const blocked=t.unverifiedDebitCount>0||t.unknownCount>0;
   return {
    provider:'hubmodel',
    currency:'CNY',
    state:'manual_test_cap',
    label:'batas tes manual',
    isLiveBalance:false,
    balance:null,
    manualCapCny:manualCap,
    spentCny,
    heldCny,
    availableCny,
    unknownCount:t.unknownCount,
    unverifiedDebitCount:t.unverifiedDebitCount,
    debitStatus:t.unverifiedDebitCount>0?'debit belum terverifikasi':t.unknownCount>0?'status belum jelas':'clear',
    nextJobBlocked:blocked,
    nextJobBlockReason:t.unverifiedDebitCount>0?'PAID_TEST_DEBIT_UNVERIFIED':t.unknownCount>0?'VIDEO_SUBMISSION_UNKNOWN':null,
    settledCount:t.settledCount,
    checkedAt:null,
    source:'manual_test_cap',
    paidDispatchAllowed:true,
    reason:null,
    message:t.unverifiedDebitCount>0
     ?`Debit belum terverifikasi (${t.unverifiedDebitCount} job) · cadangan ${formatCny(heldCny)} ditahan; jangan lanjut ke job berikutnya sampai jelas.`
     :`Batas tes manual: sisa ${formatCny(availableCny)} dari ${formatCny(manualCap)} CNY (bukan saldo aktual Hubmodel).`,
   };
  },
  async hold(jobId,{model,duration,costMcny,unitPriceCny,basis}={}){
   if(!initialized)throw bad('PAID_TEST_NOT_INITIALIZED',503);
   if(jobs[jobId])return jobs[jobId];
   if(totals().unverifiedDebitCount>0)throw bad('PAID_TEST_DEBIT_UNVERIFIED',409);
   if(totals().unknownCount>0)throw bad('VIDEO_SUBMISSION_UNKNOWN',409);
   if(!Number.isSafeInteger(costMcny)||costMcny<=0)throw bad('VIDEO_PRICE_UNVERIFIED',409);
   if(totals().availableMcny<costMcny)throw bad('PAID_TEST_BUDGET_INSUFFICIENT',409);
   const entry={
    jobId,model,duration,unitPriceCny,basis,
    estimatedMcny:costMcny,
    heldMcny:costMcny,
    actualMcny:null,
    status:'held',
    debitMessage:null,
    providerTaskId:null,
    reconciliationSource:null,
    createdAt:new Date().toISOString(),
    settledAt:null,
   };
   jobs[jobId]=entry;
   await save();
   return entry;
  },
  async markUnknown(jobId){
   const entry=jobs[jobId];
   if(!entry||entry.status==='settled'||entry.status==='released')return entry??null;
   entry.status='unknown';
   entry.debitMessage='status pengiriman belum jelas; jangan retry otomatis';
   await save();
   return entry;
  },
  async release(jobId){
   const entry=jobs[jobId];
   if(!entry||entry.status==='settled'||entry.status==='released')return entry??null;
   entry.heldMcny=0;
   entry.actualMcny=0;
   entry.status='released';
   entry.debitMessage=null;
   entry.settledAt=new Date().toISOString();
   await save();
   return entry;
  },
  async settle(jobId,{providerTaskId=null,actualDurationSeconds=null,providerCostCny=null}={}){
   const entry=jobs[jobId];
   if(!entry)return null;
   if(entry.status==='settled')return entry;
   const providerMcny=providerCostCny!==null&&providerCostCny!==undefined?toMcny(providerCostCny):null;
   if(providerMcny===null){
    // Official provider debit evidence unavailable: keep hold locked, show
    // "debit belum terverifikasi", and block next job until clarified.
    entry.status='debit_unverified';
    entry.debitMessage='debit belum terverifikasi';
    entry.providerTaskId=providerTaskId||entry.providerTaskId;
    entry.actualDurationSeconds=Number.isFinite(actualDurationSeconds)?actualDurationSeconds:null;
    entry.reconciliationSource=null;
    await save();
    return entry;
   }
   entry.heldMcny=0;
   entry.actualMcny=providerMcny;
   entry.status='settled';
   entry.debitMessage=null;
   entry.providerTaskId=providerTaskId||entry.providerTaskId;
   entry.reconciliationSource='provider_receipt';
   entry.settledAt=new Date().toISOString();
   await save();
   return entry;
  },
  jobRecord(jobId){
   const entry=jobs[jobId];
   if(!entry)return null;
   return {
    status:entry.status,
    debitMessage:entry.debitMessage||null,
    estimatedCny:fromMcny(entry.estimatedMcny),
    heldCny:fromMcny(entry.heldMcny),
    actualCny:entry.actualMcny===null?null:fromMcny(entry.actualMcny),
    reconciliationSource:entry.reconciliationSource,
    settledAt:entry.settledAt,
   };
  },
 });
}
