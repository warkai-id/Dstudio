/** Shared Hubmodel team budget store (info-only, not a provider balance or Generate gate).
 *  - Admin manually adds allocations in CNY (fen precision).
 *  - Deducts ONLY verified team usage once per jobId (idempotent; estimates are never debited).
 *  - Refunds ONLY from refund evidence for a previously recorded usage jobId (once per jobId).
 *  - When never configured, reports configured=false ("Anggaran tim belum diatur"), never a fake 0.
 */
import {readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import {IDR_PER_CNY} from './operator-view.mjs';

const fail=(code,status=422)=>Object.assign(new Error(code),{code,status});
const MAX_CENTS=100_000_000; // ¥1,000,000.00 safety ceiling

function parseCnyCents(raw){
 const str=typeof raw==='number'?String(raw):typeof raw==='string'?raw.trim().replace(',','.'):'';
 if(!/^\d+(?:\.\d{1,2})?$/.test(str))throw fail('BUDGET_AMOUNT_INVALID',422);
 const [whole,frac='']=str.split('.');
 const cents=Number(whole)*100+Number(frac.padEnd(2,'0'));
 if(!Number.isSafeInteger(cents)||cents<=0||cents>MAX_CENTS)throw fail('BUDGET_AMOUNT_INVALID',422);
 return cents;
}

function cleanId(raw,code,min=3,max=120){
 const s=typeof raw==='string'?raw.trim():'';
 if(s.length<min||s.length>max||/[\r\n]/.test(s))throw fail(code,422);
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

 const empty=()=>({version:1,configured:false,allocations:[],usages:{},refunds:{},updatedAt:null});
 function load(){
  try{
   const parsed=JSON.parse(readFileSync(filename,'utf8'));
   if(!parsed||typeof parsed!=='object'||parsed.version!==1)return empty();
   return {
    version:1,
    configured:Boolean(parsed.configured),
    allocations:Array.isArray(parsed.allocations)?parsed.allocations:[],
    usages:parsed.usages&&typeof parsed.usages==='object'?parsed.usages:{},
    refunds:parsed.refunds&&typeof parsed.refunds==='object'?parsed.refunds:{},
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

 function snapshot({canEdit=false}={}){
  if(!state.configured){
   return {
    configured:false,
    label:'Anggaran tim belum diatur',
    currency:'CNY',
    allocatedCny:null,
    spentCny:null,
    refundedCny:null,
    remainingCny:null,
    remainingIdrEstimate:null,
    updatedAt:null,
    canEdit:Boolean(canEdit),
   };
  }
  const allocatedCents=state.allocations.reduce((sum,a)=>sum+(Number(a?.amountCents)||0),0);
  const spentCents=Object.values(state.usages).reduce((sum,u)=>sum+(Number(u?.costCents)||0),0);
  const refundedCents=Object.values(state.refunds).reduce((sum,r)=>sum+(Number(r?.refundCents)||0),0);
  const remainingCents=allocatedCents-spentCents+refundedCents;
  return {
   configured:true,
   label:null,
   currency:'CNY',
   allocatedCny:fmtCny(allocatedCents),
   spentCny:fmtCny(spentCents),
   refundedCny:fmtCny(refundedCents),
   remainingCny:fmtCny(remainingCents),
   remainingIdrEstimate:Math.round((remainingCents/100)*IDR_PER_CNY),
   updatedAt:state.updatedAt,
   canEdit:Boolean(canEdit),
  };
 }

 return Object.freeze({
  snapshot,
  allocate({amountCny,note=''}={}){
   const amountCents=parseCnyCents(amountCny);
   const cleanNote=typeof note==='string'?note.trim().slice(0,120):'';
   const at=clock();
   state.allocations.push({id:randomBytes(8).toString('hex'),amountCents,note:cleanNote,at});
   state.configured=true;
   state.updatedAt=at;
   save();
   return snapshot({canEdit:true});
  },
  recordUsage({jobId,verifiedCostCny,evidenceRef}={}){
   if(!state.configured)throw fail('BUDGET_NOT_CONFIGURED',409);
   const id=cleanId(jobId,'BUDGET_JOB_ID_INVALID');
   const costCents=parseCnyCents(verifiedCostCny);
   const ref=cleanId(evidenceRef,'BUDGET_EVIDENCE_REQUIRED',3,160);
   if(state.usages[id])throw fail('BUDGET_JOB_ALREADY_RECORDED',409);
   const at=clock();
   state.usages[id]={jobId:id,costCents,evidenceRef:ref,at};
   state.updatedAt=at;
   save();
   return snapshot({canEdit:true});
  },
  recordRefund({jobId,refundCny,evidenceRef}={}){
   if(!state.configured)throw fail('BUDGET_NOT_CONFIGURED',409);
   const id=cleanId(jobId,'BUDGET_JOB_ID_INVALID');
   const refundCents=parseCnyCents(refundCny);
   const ref=cleanId(evidenceRef,'BUDGET_EVIDENCE_REQUIRED',3,160);
   const usage=state.usages[id];
   if(!usage)throw fail('BUDGET_REFUND_WITHOUT_USAGE',409);
   if(state.refunds[id])throw fail('BUDGET_REFUND_ALREADY_RECORDED',409);
   if(refundCents>usage.costCents)throw fail('BUDGET_REFUND_EXCEEDS_USAGE',422);
   const at=clock();
   state.refunds[id]={jobId:id,refundCents,evidenceRef:ref,at};
   state.updatedAt=at;
   save();
   return snapshot({canEdit:true});
  },
 });
}
