import { DatabaseSync } from 'node:sqlite';
import { closeSync, openSync } from 'node:fs';
export const PILOT_MODEL='seedance2.5-S（全参考）';
export const PILOT_CENTS=175;
export const HT_PILOT_MODEL='seedance-2.5-HT（满血·官链）';
export const HT_PILOT_CENTS=150;
const fail=(code,status=409)=>Object.assign(Error(code),{code,status});
function cents(value){
 if(typeof value!=='string'||!/^\d{1,6}(?:\.\d{1,2})?$/.test(value))throw fail('PILOT_CNY_INVALID',422);
 const [whole,decimal='']=value.split('.');
 return Number(whole)*100+Number(decimal.padEnd(2,'0'));
}
export function openTeamPaidPilot(file,{pilotCents=PILOT_CENTS,estimateCny='1.75'}={}){
 closeSync(openSync(file,'a',0o600));
 const db=new DatabaseSync(file);
 db.exec(`PRAGMA busy_timeout=3000;
 CREATE TABLE IF NOT EXISTS deposits(ref TEXT PRIMARY KEY, cents INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS usage(id TEXT PRIMARY KEY, state TEXT NOT NULL, cents INTEGER NOT NULL, actual INTEGER, task TEXT UNIQUE);`);
 const columns=db.prepare("PRAGMA table_info(usage)").all().map(x=>x.name);
 if(!columns.includes('evidence_ref'))db.exec('ALTER TABLE usage ADD COLUMN evidence_ref TEXT');
 if(!columns.includes('outcome'))db.exec('ALTER TABLE usage ADD COLUMN outcome TEXT');
 db.exec('CREATE UNIQUE INDEX IF NOT EXISTS pilot_evidence_unique ON usage(evidence_ref) WHERE evidence_ref IS NOT NULL');
 let permission=null;
 const pending=()=>db.prepare("SELECT id,state,cents FROM usage WHERE state IN ('held','sent') LIMIT 1").get()??null;
 const available=()=>db.prepare("SELECT (SELECT coalesce(sum(cents),0) FROM deposits)-(SELECT coalesce(sum(CASE WHEN state='matched' THEN actual WHEN state IN ('held','sent') THEN cents ELSE 0 END),0) FROM usage) AS n").get().n;
 const receipt=row=>row?{jobId:row.id,taskId:row.task,actualCny:(row.actual/100).toFixed(2),outcome:row.outcome??'legacy_unclassified',evidenceRef:row.evidence_ref??null,source:'admin_matched_hubmodel_log'}:null;
 const armKey=()=>permission&&!permission.job&&permission.until>Date.now()?permission.keyId:null;
 return {
  pending,available,armKey,
  snapshot(){return {availableCny:(available()/100).toFixed(2),allocationSource:'admin_manual',estimateCny,pending:pending(),enabled:!!armKey()};},
  deposit({amountCny,topupRef}={}){
   const n=cents(amountCny);
   if(!n||typeof topupRef!=='string'||! /^[a-zA-Z0-9._-]{5,80}$/.test(topupRef))throw fail('PILOT_DEPOSIT_INVALID',422);
   const old=db.prepare('SELECT cents FROM deposits WHERE ref=?').get(topupRef);
   if(old&&old.cents!==n)throw fail('PILOT_DEPOSIT_CONFLICT');
   if(!old)db.prepare('INSERT INTO deposits(ref,cents) VALUES(?,?)').run(topupRef,n);
  },
  arm(keyId,centsRequired=pilotCents){const need=Number.isSafeInteger(centsRequired)&&centsRequired>=0?centsRequired:pilotCents;if(pending()||available()<need)throw fail('PILOT_BUDGET_OR_PENDING'); permission={keyId,until:Date.now()+10*60_000,job:null,cents:need};},
  disable(){permission=null;},
  hold(id,centsRequired=pilotCents){
   const need=Number.isSafeInteger(centsRequired)&&centsRequired>=0?centsRequired:(permission?.cents??pilotCents);
   if(!armKey()||pending()||available()<need)throw fail('PILOT_BUDGET_OR_PENDING');
   db.prepare("INSERT INTO usage(id,state,cents) VALUES(?,'held',?)").run(id,need);
   permission.job=id;
  },
  canSend(id){return permission?.job===id&&permission.until>Date.now()&&pending()?.state==='held';},
  beginSend(id,keyId){
   if(!this.canSend(id)||permission.keyId!==keyId)throw Object.assign(fail('PILOT_DISPATCH_REVOKED'),{notSent:true});
   if(db.prepare("UPDATE usage SET state='sent' WHERE id=? AND state='held'").run(id).changes!==1)throw fail('PILOT_DISPATCH_ALREADY_CLAIMED');
   permission=null;
  },
  release(id){db.prepare("UPDATE usage SET state='released' WHERE id=? AND state IN ('held','sent')").run(id);if(permission?.job===id)permission=null;},
  releaseUnsentAtBoot(){db.prepare("UPDATE usage SET state='released' WHERE state='held'").run();},
  reconcile(job,{taskId,actualCny,evidenceRef,outcome}={}){
   const actual=cents(actualCny);
   if(!job||!['ready','expired','failed','download_pending'].includes(job.state)||!job.taskId||taskId!==job.taskId)throw fail('PILOT_RECEIPT_TASK_MISMATCH');
   if(typeof evidenceRef!=='string'||!/^[-a-zA-Z0-9._:]{5,128}$/.test(evidenceRef))throw fail('PILOT_RECEIPT_EVIDENCE_REQUIRED',422);
   if(outcome==='charged'?actual===0:(!['refunded','no_charge'].includes(outcome)||actual!==0||job.state!=='failed'))throw fail('PILOT_RECEIPT_OUTCOME_INVALID',422);
   const old=db.prepare('SELECT * FROM usage WHERE id=?').get(job.id);
   if(old?.state==='matched'&&old.task===taskId&&old.actual===actual&&old.evidence_ref===evidenceRef&&old.outcome===outcome)return;
   if(old?.state!=='sent')throw fail('PILOT_RECEIPT_CONFLICT');
   if(db.prepare('SELECT id FROM usage WHERE task=? OR evidence_ref=?').get(taskId,evidenceRef))throw fail('PILOT_RECEIPT_ALREADY_USED');
   db.prepare("UPDATE usage SET state='matched',task=?,actual=?,evidence_ref=?,outcome=? WHERE id=? AND state='sent'").run(taskId,actual,evidenceRef,outcome,job.id);
  },
  receiptFor(id){return receipt(db.prepare("SELECT id,task,actual,evidence_ref,outcome FROM usage WHERE id=? AND state='matched'").get(id));},
  latestReceipt(){return receipt(db.prepare("SELECT id,task,actual,evidence_ref,outcome FROM usage WHERE state='matched' ORDER BY rowid DESC LIMIT 1").get());},
  close(){db.close();},
 };
}
