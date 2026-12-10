/** Per-provider team budget store (Hubmodel & 888API strictly separated; zero cross-provider sharing).
 *  - Admin allocates positive amounts OR applies signed (+/-) corrections with a mandatory reason.
 *  - Every allocation, correction, verified usage, and refund is recorded in persistent history.
 *  - Deducts ONLY verified usage once per jobId (idempotent; zero double debit).
 *  - Team (non-Admin) sees remaining budget summaries only (canEdit=false).
 */
import {readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import {IDR_PER_CNY} from './operator-view.mjs';

const fail=(code,status=422)=>Object.assign(new Error(code),{code,status});
const MAX_CENTS=100_000_000; // ¥1,000,000.00 safety ceiling
const MICROS_PER_CENT=10000;
const usageMicros=u=>Number.isSafeInteger(u?.costMicros)?u.costMicros:(Number(u?.costCents)||0)*MICROS_PER_CENT;
const fmtMicros=n=>(n/1e6).toFixed(6).replace(/0{1,4}$/,'');
const MAX_IDR=1_000_000_000;
export const BUDGET_PROVIDERS=['hubmodel','888api'];

function cleanProvider(raw){
 const p=raw===undefined||raw===null||raw===''?'hubmodel':String(raw).trim().toLowerCase();
 if(!BUDGET_PROVIDERS.includes(p))throw fail('BUDGET_PROVIDER_INVALID',422);
 return p;
}

function parseIdr(raw,{allowNegative=false}={}){
 const rawStr=typeof raw==='number'?String(Math.round(raw)):typeof raw==='string'?raw.trim():'';
 const neg=allowNegative&&rawStr.startsWith('-');
 const cleaned=rawStr.replace(/^[+-]/,'').replace(/[Rp\s.,]/gi,'');
 if(!/^\d+$/.test(cleaned))throw fail('BUDGET_AMOUNT_INVALID',422);
 const abs=Number(cleaned);
 if(!Number.isSafeInteger(abs)||abs<=0||abs>MAX_IDR)throw fail('BUDGET_AMOUNT_INVALID',422);
 return neg?-abs:abs;
}

function parseCnyCents(raw,{allowNegative=false}={}){
 const rawStr=typeof raw==='number'?String(raw):typeof raw==='string'?raw.trim().replace(',','.'):'';
 const neg=allowNegative&&rawStr.startsWith('-');
 const cleaned=rawStr.replace(/^[+-]/,'');
 if(!/^\d+(?:\.\d{1,2})?$/.test(cleaned))throw fail('BUDGET_AMOUNT_INVALID',422);
 const [whole,frac='']=cleaned.split('.');
 const abs=Number(whole)*100+Number(frac.padEnd(2,'0'));
 if(!Number.isSafeInteger(abs)||abs<=0||abs>MAX_CENTS)throw fail('BUDGET_AMOUNT_INVALID',422);
 return neg?-abs:abs;
}

function cleanId(raw,code,min=3,max=120){
 const s=typeof raw==='string'?raw.trim():'';
 if(s.length<min||s.length>max||/[\r\n]/.test(s))throw fail(code,422);
 return s;
}

function cleanReason(raw,{required=false}={}){
 const s=typeof raw==='string'?raw.trim().replace(/[\r\n]+/g,' ').slice(0,200):'';
 if(required&&s.length<3)throw fail('BUDGET_REASON_REQUIRED',422);
 return s;
}

function fmtCny(cents){
 const sign=cents<0?'-':'';
 const abs=Math.abs(cents);
 return `${sign}${Math.floor(abs/100)}.${String(abs%100).padStart(2,'0')}`;
}

export function createTeamBudgetStore({file,clock=()=>new Date().toISOString()}={}){
 if(typeof file!=='string'||!file.trim())throw fail('BUDGET_FILE_REQUIRED',500);
 const filename=resolve(file);
 mkdirSync(dirname(filename),{recursive:true,mode:0o700});

 const empty=()=>({version:2,configured:false,allocations:[],adjustments:[],usages:{},refunds:{},history:[],updatedAt:null});
 function load(){
  try{
   const parsed=JSON.parse(readFileSync(filename,'utf8'));
   if(!parsed||typeof parsed!=='object'||![1,2].includes(parsed.version))return empty();
   const allocations=(Array.isArray(parsed.allocations)?parsed.allocations:[]).map(a=>({...a,provider:BUDGET_PROVIDERS.includes(a?.provider)?a.provider:'hubmodel'}));
   const adjustments=(Array.isArray(parsed.adjustments)?parsed.adjustments:[]).map(a=>({...a,provider:BUDGET_PROVIDERS.includes(a?.provider)?a.provider:'hubmodel'}));
   const usages=parsed.usages&&typeof parsed.usages==='object'?Object.fromEntries(Object.entries(parsed.usages).map(([k,v])=>[k,{...v,provider:BUDGET_PROVIDERS.includes(v?.provider)?v.provider:'hubmodel'}])):{};
   const refunds=parsed.refunds&&typeof parsed.refunds==='object'?Object.fromEntries(Object.entries(parsed.refunds).map(([k,v])=>[k,{...v,provider:BUDGET_PROVIDERS.includes(v?.provider)?v.provider:'hubmodel'}])):{};
   let history=Array.isArray(parsed.history)?parsed.history:null;
   if(!history){
    history=[
     ...allocations.map(a=>({id:a.id,provider:a.provider,kind:'allocation',deltaIdr:Number.isSafeInteger(a.amountIdr)?a.amountIdr:Math.round(((Number(a.amountCents)||0)/100)*IDR_PER_CNY),deltaCents:Number(a.amountCents)||0,reason:a.reason||a.note||'',at:a.at})),
     ...adjustments.map(a=>({id:a.id,provider:a.provider,kind:'correction',deltaIdr:Number(a.amountIdr)||0,deltaCents:Number(a.amountCents)||0,reason:a.reason||'',at:a.at})),
     ...Object.values(usages).map(u=>({id:'use-'+u.jobId,provider:u.provider,kind:'usage',deltaIdr:-Math.round(((Number(u.costCents)||0)/100)*IDR_PER_CNY),deltaCents:-(Number(u.costCents)||0),reason:u.evidenceRef||'',jobId:u.jobId,evidenceRef:u.evidenceRef,at:u.at})),
     ...Object.values(refunds).map(r=>({id:'ref-'+r.jobId,provider:r.provider,kind:'refund',deltaIdr:Math.round(((Number(r.refundCents)||0)/100)*IDR_PER_CNY),deltaCents:Number(r.refundCents)||0,reason:r.evidenceRef||'',jobId:r.jobId,evidenceRef:r.evidenceRef,at:r.at})),
    ].sort((a,b)=>String(b.at||'').localeCompare(String(a.at||'')));
   }
   return {
    version:2,
    configured:Boolean(parsed.configured||allocations.length||adjustments.length),
    allocations,
    adjustments,
    usages,
    refunds,
    history,
    updatedAt:typeof parsed.updatedAt==='string'?parsed.updatedAt:null,
   };
  }catch(e){
   if(e?.code==='ENOENT')return empty();
   throw fail('BUDGET_STORE_CORRUPT',500);
  }
 }

 let state=load();
 function save(){
  const tmp=`${filename}.${randomBytes(6).toString('hex')}.tmp`;
  writeFileSync(tmp,JSON.stringify(state,null,2),{mode:0o600});
  renameSync(tmp,filename);
 }

 function providerSnapshot(provider){
  const allocs=state.allocations.filter(a=>(a.provider||'hubmodel')===provider);
  const adjs=state.adjustments.filter(a=>(a.provider||'hubmodel')===provider);
  const uses=Object.values(state.usages).filter(u=>(u.provider||'hubmodel')===provider);
  const refs=Object.values(state.refunds).filter(r=>(r.provider||'hubmodel')===provider);
  const hasAny=allocs.length>0||adjs.length>0||uses.length>0||refs.length>0;
  if(!hasAny){
   return {
    provider,
    configured:false,
    label:'Anggaran belum diatur',
    currency:'IDR',
    idrPerCny:IDR_PER_CNY,
    allocatedIdr:0,
    correctionIdr:0,
    spentIdr:0,
    refundedIdr:0,
    remainingIdr:0,
    allocatedCny:'0.00',
    correctionCny:'0.00',
    spentCny:'0.00',
    refundedCny:'0.00',
    remainingCny:'0.00',
    remainingCents:0,
    remainingMicros:0,
    updatedAt:null,
   };
  }
  const allocatedCents=allocs.reduce((s,a)=>s+(Number(a?.amountCents)||0),0);
  const allocatedIdr=allocs.reduce((s,a)=>s+(Number.isSafeInteger(a?.amountIdr)?a.amountIdr:Math.round(((Number(a?.amountCents)||0)/100)*IDR_PER_CNY)),0);
  const correctionCents=adjs.reduce((s,a)=>s+(Number(a?.amountCents)||0),0);
  const correctionIdr=adjs.reduce((s,a)=>s+(Number.isSafeInteger(a?.amountIdr)?a.amountIdr:Math.round(((Number(a?.amountCents)||0)/100)*IDR_PER_CNY)),0);
  const spentMicros=uses.reduce((s,u)=>s+usageMicros(u),0);
  const spentIdr=uses.reduce((s,u)=>s+(Number.isSafeInteger(u?.costIdr)?u.costIdr:Math.round(((Number(u?.costCents)||0)/100)*IDR_PER_CNY)),0);
  const refundedCents=refs.reduce((s,r)=>s+(Number(r?.refundCents)||0),0);
  const refundedIdr=Math.round((refundedCents/100)*IDR_PER_CNY);
  const remainingMicros=(allocatedCents+correctionCents+refundedCents)*MICROS_PER_CENT-spentMicros;
  const remainingCents=Math.floor(remainingMicros/MICROS_PER_CENT);
  const remainingIdr=allocatedIdr+correctionIdr-spentIdr+refundedIdr;
  const latestAt=[...allocs,...adjs,...uses,...refs].map(x=>x.at).filter(Boolean).sort().at(-1)??state.updatedAt;
  return {
   provider,
   configured:true,
   label:null,
   currency:'IDR',
   idrPerCny:IDR_PER_CNY,
   allocatedIdr,
   correctionIdr,
   spentIdr,
   refundedIdr,
   remainingIdr,
   allocatedCny:fmtCny(allocatedCents),
   correctionCny:fmtCny(correctionCents),
   spentCny:fmtMicros(spentMicros),
   refundedCny:fmtCny(refundedCents),
   remainingCny:fmtMicros(remainingMicros),
   remainingCents,
   remainingMicros,
   updatedAt:latestAt,
  };
 }

 function snapshot({canEdit=false}={}){
  const providers=Object.fromEntries(BUDGET_PROVIDERS.map(p=>[p,providerSnapshot(p)]));
  const history=canEdit?state.history.slice(0,100):[];
  if(!state.configured){
   return {
    configured:false,
    label:'Anggaran tim belum diatur',
    currency:'IDR',
    idrPerCny:IDR_PER_CNY,
    allocatedIdr:null,
    correctionIdr:null,
    spentIdr:null,
    refundedIdr:null,
    remainingIdr:null,
    allocatedCny:null,
    spentCny:null,
    refundedCny:null,
    remainingCny:null,
    remainingIdrEstimate:null,
    providers,
    history,
    updatedAt:null,
    canEdit:Boolean(canEdit),
   };
  }
  const hub=providers.hubmodel;
  const allAllocatedIdr=BUDGET_PROVIDERS.reduce((s,p)=>s+providers[p].allocatedIdr,0);
  const allCorrectionIdr=BUDGET_PROVIDERS.reduce((s,p)=>s+providers[p].correctionIdr,0);
  const allSpentIdr=BUDGET_PROVIDERS.reduce((s,p)=>s+providers[p].spentIdr,0);
  const allRefundedIdr=BUDGET_PROVIDERS.reduce((s,p)=>s+providers[p].refundedIdr,0);
  const allRemainingIdr=BUDGET_PROVIDERS.reduce((s,p)=>s+providers[p].remainingIdr,0);
  const allAllocatedCents=state.allocations.reduce((s,a)=>s+(Number(a?.amountCents)||0),0);
  const allCorrectionCents=state.adjustments.reduce((s,a)=>s+(Number(a?.amountCents)||0),0);
  const allSpentMicros=Object.values(state.usages).reduce((s,u)=>s+usageMicros(u),0);
  const allRefundedCents=Object.values(state.refunds).reduce((s,r)=>s+(Number(r?.refundCents)||0),0);
  const allRemainingMicros=(allAllocatedCents+allCorrectionCents+allRefundedCents)*MICROS_PER_CENT-allSpentMicros;
  return {
   configured:true,
   label:null,
   currency:'IDR',
   idrPerCny:IDR_PER_CNY,
   allocatedIdr:allAllocatedIdr,
   correctionIdr:allCorrectionIdr,
   spentIdr:allSpentIdr,
   refundedIdr:allRefundedIdr,
   remainingIdr:allRemainingIdr,
   allocatedCny:fmtCny(allAllocatedCents),
   spentCny:fmtMicros(allSpentMicros),
   refundedCny:fmtCny(allRefundedCents),
   remainingCny:fmtMicros(allRemainingMicros),
   remainingIdrEstimate:allRemainingIdr,
   hubmodelRemainingIdr:hub.remainingIdr,
   providers,
   history,
   updatedAt:state.updatedAt,
   canEdit:Boolean(canEdit),
  };
 }

 return Object.freeze({
  snapshot,
  providerSnapshot,
  allocate({provider='hubmodel',amountIdr,amountCny,reason='',note=''}={}){
   const prov=cleanProvider(provider);
   let idr,amountCents;
   if(amountIdr!==undefined&&amountIdr!==null&&String(amountIdr).trim()!==''){
    idr=parseIdr(amountIdr);
    amountCents=Math.max(1,Math.round((idr/IDR_PER_CNY)*100));
   }else{
    amountCents=parseCnyCents(amountCny);
    idr=Math.round((amountCents/100)*IDR_PER_CNY);
   }
   const cleanNote=cleanReason(reason||note,{required:false});
   const at=clock();
   const id=randomBytes(8).toString('hex');
   state.allocations.push({id,provider:prov,amountIdr:idr,amountCents,note:cleanNote,reason:cleanNote,at});
   state.history.unshift({id,provider:prov,kind:'allocation',deltaIdr:idr,deltaCents:amountCents,reason:cleanNote||'Alokasi awal / tambah saldo',at});
   state.configured=true;
   state.updatedAt=at;
   save();
   return snapshot({canEdit:true});
  },
  adjust({provider='hubmodel',amountIdr,amountCny,reason}={}){
   const prov=cleanProvider(provider);
   const why=cleanReason(reason,{required:true});
   let idr,amountCents;
   if(amountIdr!==undefined&&amountIdr!==null&&String(amountIdr).trim()!==''){
    idr=parseIdr(amountIdr,{allowNegative:true});
    const sign=idr<0?-1:1;
    amountCents=sign*Math.max(1,Math.round((Math.abs(idr)/IDR_PER_CNY)*100));
   }else{
    amountCents=parseCnyCents(amountCny,{allowNegative:true});
    idr=Math.round((amountCents/100)*IDR_PER_CNY);
   }
   const at=clock();
   const id=randomBytes(8).toString('hex');
   state.adjustments.push({id,provider:prov,amountIdr:idr,amountCents,reason:why,at});
   state.history.unshift({id,provider:prov,kind:'correction',deltaIdr:idr,deltaCents:amountCents,reason:why,at});
   state.configured=true;
   state.updatedAt=at;
   save();
   return snapshot({canEdit:true});
  },
  usageFor(jobId){const usage=state.usages[jobId];return usage?{...usage}:null;},
  recordUsage({provider='hubmodel',jobId,verifiedCostCny,verifiedCostIdr,verifiedCostMicros,evidenceRef}={}){
   const prov=cleanProvider(provider);
   if(!state.configured||!providerSnapshot(prov).configured)throw fail('BUDGET_NOT_CONFIGURED',409);
   const id=cleanId(jobId,'BUDGET_JOB_ID_INVALID');
   let costCents,costIdr,costMicros;
   if(verifiedCostMicros!==undefined){
    if(!Number.isSafeInteger(verifiedCostMicros)||verifiedCostMicros<=0||verifiedCostMicros>MAX_CENTS*MICROS_PER_CENT)
     throw fail('BUDGET_AMOUNT_INVALID',422);
    costMicros=verifiedCostMicros;costCents=costMicros/MICROS_PER_CENT;
    costIdr=Math.round(costMicros*IDR_PER_CNY/1e6);
   }else if(verifiedCostIdr!==undefined&&verifiedCostIdr!==null&&String(verifiedCostIdr).trim()!==''){
    costIdr=parseIdr(verifiedCostIdr);
    costCents=Math.max(1,Math.round((costIdr/IDR_PER_CNY)*100));
   }else{
    costCents=parseCnyCents(verifiedCostCny);
    costIdr=Math.round((costCents/100)*IDR_PER_CNY);
   }
   const ref=cleanId(evidenceRef,'BUDGET_EVIDENCE_REQUIRED',3,160);
   if(state.usages[id])throw fail('BUDGET_JOB_ALREADY_RECORDED',409);
   const at=clock();
   const previousUpdatedAt=state.updatedAt;
   state.usages[id]={jobId:id,provider:prov,costCents,costIdr,...(costMicros!==undefined?{costMicros}:{}),evidenceRef:ref,at};
   state.history.unshift({id:'use-'+id,provider:prov,kind:'usage',deltaIdr:-costIdr,deltaCents:-costCents,reason:ref,jobId:id,evidenceRef:ref,at});
   state.updatedAt=at;
   try{save();}catch(e){delete state.usages[id];state.history.shift();state.updatedAt=previousUpdatedAt;throw e;}
   return snapshot({canEdit:true});
  },
  recordRefund({provider,jobId,refundCny,evidenceRef}={}){
   if(!state.configured)throw fail('BUDGET_NOT_CONFIGURED',409);
   const id=cleanId(jobId,'BUDGET_JOB_ID_INVALID');
   const refundCents=parseCnyCents(refundCny);
   const ref=cleanId(evidenceRef,'BUDGET_EVIDENCE_REQUIRED',3,160);
   const usage=state.usages[id];
   if(!usage)throw fail('BUDGET_REFUND_WITHOUT_USAGE',409);
   const prov=provider?cleanProvider(provider):(usage.provider||'hubmodel');
   if(prov!==(usage.provider||'hubmodel'))throw fail('BUDGET_PROVIDER_MISMATCH',422);
   if(state.refunds[id])throw fail('BUDGET_REFUND_ALREADY_RECORDED',409);
   if(refundCents>usage.costCents)throw fail('BUDGET_REFUND_EXCEEDS_USAGE',422);
   const at=clock();
   const refundIdr=Math.round((refundCents/100)*IDR_PER_CNY);
   state.refunds[id]={jobId:id,provider:prov,refundCents,refundIdr,evidenceRef:ref,at};
   state.history.unshift({id:'ref-'+id,provider:prov,kind:'refund',deltaIdr:refundIdr,deltaCents:refundCents,reason:ref,jobId:id,evidenceRef:ref,at});
   state.updatedAt=at;
   save();
   return snapshot({canEdit:true});
  },
 });
}
