import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import vm from 'node:vm';
import {createLocalConsole} from '../server.mjs';
import {createTeamBudgetStore} from '../team-budget.mjs';

test('team-budget store: unconfigured state, 5 + 2 - 1 = 6, restart persistence, duplicate job & refund guards',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dramasaku-budget-unit-'));
 try{
  const file=join(root,'team-budget.json');
  const s1=createTeamBudgetStore({file});

  // Belum diatur -> bukan nol palsu.
  const init=s1.snapshot({canEdit:true});
  assert.equal(init.configured,false);
  assert.equal(init.label,'Anggaran tim belum diatur');
  assert.equal(init.remainingCny,null);
  assert.equal(init.allocatedCny,null);

  // Alokasi 5 + tambahan 2 - biaya terverifikasi 1 = sisa 6.
  const a1=s1.allocate({amountCny:5,note:'Alokasi awal QC'});
  assert.equal(a1.configured,true);
  assert.equal(a1.allocatedCny,'5.00');
  assert.equal(a1.remainingCny,'5.00');

  const a2=s1.allocate({amountCny:'2',note:'Tambahan QC'});
  assert.equal(a2.allocatedCny,'7.00');
  assert.equal(a2.remainingCny,'7.00');

  const u1=s1.recordUsage({jobId:'job-qc-001',verifiedCostCny:'1',evidenceRef:'usage-log-qc-001'});
  assert.equal(u1.spentCny,'1.00');
  assert.equal(u1.remainingCny,'6.00');

  // Duplikat job tidak terhitung dua kali.
  assert.throws(()=>s1.recordUsage({jobId:'job-qc-001',verifiedCostCny:'1',evidenceRef:'usage-log-qc-dup'}),{code:'BUDGET_JOB_ALREADY_RECORDED'});
  assert.equal(s1.snapshot().remainingCny,'6.00');

  // Restart/refresh: baca ulang dari disk -> tetap sisa 6.00.
  const s2=createTeamBudgetStore({file});
  const afterRestart=s2.snapshot({canEdit:false});
  assert.equal(afterRestart.configured,true);
  assert.equal(afterRestart.allocatedCny,'7.00');
  assert.equal(afterRestart.spentCny,'1.00');
  assert.equal(afterRestart.remainingCny,'6.00');
  assert.equal(afterRestart.canEdit,false);

  // Refund hanya dari bukti refund untuk job yang pernah tercatat debit, sekali saja.
  assert.throws(()=>s2.recordRefund({jobId:'job-never-debited',refundCny:'1',evidenceRef:'ref-1'}),{code:'BUDGET_REFUND_WITHOUT_USAGE'});
  assert.throws(()=>s2.recordRefund({jobId:'job-qc-001',refundCny:'1.50',evidenceRef:'ref-over'}),{code:'BUDGET_REFUND_EXCEEDS_USAGE'});
  const r1=s2.recordRefund({jobId:'job-qc-001',refundCny:'1',evidenceRef:'refund-log-qc-001'});
  assert.equal(r1.refundedCny,'1.00');
  assert.equal(r1.remainingCny,'7.00');
  assert.throws(()=>s2.recordRefund({jobId:'job-qc-001',refundCny:'1',evidenceRef:'refund-log-qc-dup'}),{code:'BUDGET_REFUND_ALREADY_RECORDED'});
 }finally{
  await rm(root,{recursive:true,force:true});
 }
});

test('team-budget HTTP: server enforces Admin-only writes, member read-only, 5+2-1=6 persists across restart, info-only not Generate gate',async t=>{
 const root=await mkdtemp(join(tmpdir(),'dramasaku-budget-http-'));
 const vaultFile=join(root,'secret.enc.json');
 const vaultKey=randomBytes(32).toString('base64');
 const adminToken='admin-budget-test-token-123456';
 const teamMemberToken='member-budget-test-token-654321';

 async function start(){
  const port=43000+Math.floor(Math.random()*9000);
  const app=createLocalConsole({port,internalTeam:true,adminToken,teamMemberToken,vaultKey,vaultFile});
  await app.listen();
  return {app,base:`http://127.0.0.1:${port}`};
 }

 async function loginAs(base,token){
  const r=await fetch(base+'/api/login',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({token})});
  assert.equal(r.status,200);
  const cookie=r.headers.get('set-cookie').split(';')[0];
  const data=await r.json();
  return {cookie,csrf:data.csrf,role:data.role};
 }

 async function call(base,auth,path,method='GET',body){
  const r=await fetch(base+path,{
   method,
   headers:{cookie:auth.cookie,origin:base,...(method!=='GET'?{'x-dramasaku-csrf':auth.csrf,'content-type':'application/json'}:{})},
   body:method==='GET'?undefined:JSON.stringify(body||{}),
  });
  return {status:r.status,data:await r.json().catch(()=>({}))};
 }

 let run1=await start();
 t.after(async()=>{await new Promise(r=>run1?.app?.server?.close(r));await rm(root,{recursive:true,force:true});});

 const admin=await loginAs(run1.base,adminToken);
 const member=await loginAs(run1.base,teamMemberToken);
 assert.equal(admin.role,'admin');
 assert.equal(member.role,'member');

 // Awal: belum diatur.
 const initial=await call(run1.base,member,'/api/team-budget');
 assert.equal(initial.status,200);
 assert.equal(initial.data.configured,false);
 assert.equal(initial.data.label,'Anggaran tim belum diatur');
 assert.equal(initial.data.canEdit,false);
 assert.equal('balance' in initial.data,false);
 assert.equal('apiKey' in initial.data,false);

 // Member ditolak oleh server saat mencoba edit (bukan sekadar sembunyikan tombol).
 assert.equal((await call(run1.base,member,'/api/team-budget/allocate','POST',{amountCny:5})).status,403);
 assert.equal((await call(run1.base,member,'/api/team-budget/usage','POST',{jobId:'job-m-1',verifiedCostCny:1,evidenceRef:'ev-1'})).status,403);
 assert.equal((await call(run1.base,member,'/api/team-budget/refund','POST',{jobId:'job-m-1',refundCny:1,evidenceRef:'ev-2'})).status,403);

 // Admin input 5 + 2 - 1 = 6.
 assert.equal((await call(run1.base,admin,'/api/team-budget/allocate','POST',{amountCny:5})).data.remainingCny,'5.00');
 assert.equal((await call(run1.base,admin,'/api/team-budget/allocate','POST',{amountCny:2})).data.remainingCny,'7.00');
 assert.equal((await call(run1.base,admin,'/api/team-budget/usage','POST',{jobId:'job-qc-http-1',verifiedCostCny:1,evidenceRef:'usage-qc-1'})).data.remainingCny,'6.00');

 // Duplikat job ditolak (409) dan tidak mengurangi sisa.
 const dup=await call(run1.base,admin,'/api/team-budget/usage','POST',{jobId:'job-qc-http-1',verifiedCostCny:1,evidenceRef:'usage-qc-dup'});
 assert.equal(dup.status,409);
 assert.equal(dup.data.error,'BUDGET_JOB_ALREADY_RECORDED');

 // Info anggaran saja, bukan gate baru / tidak membuka paid.
 const health=await (await fetch(run1.base+'/api/health')).json();
 assert.equal(health.paidCallsEnabled,false);

 // Restart server -> sisa tetap 6.00 untuk member & admin.
 await new Promise(r=>run1.app.server.close(r));
 run1=await start();
 const member2=await loginAs(run1.base,teamMemberToken);
 const persisted=await call(run1.base,member2,'/api/team-budget');
 assert.equal(persisted.status,200);
 assert.equal(persisted.data.configured,true);
 assert.equal(persisted.data.allocatedCny,'7.00');
 assert.equal(persisted.data.spentCny,'1.00');
 assert.equal(persisted.data.remainingCny,'6.00');
 assert.equal(persisted.data.canEdit,false);
});

test('team-budget UI: renders unconfigured text, Rupiah + auto Yuan for team, and hides edit form for non-admin',async()=>{
 const uiHtml=await readFile(new URL('../ui.html',import.meta.url),'utf8');
 assert.match(uiHtml,/id="team-budget-card"/);
 assert.match(uiHtml,/Sisa anggaran tim/);
 assert.match(uiHtml,/Anggaran tim belum diatur/);
 assert.match(uiHtml,/Tambah alokasi \(Rp\)/);

 // Rupiah input Rp10.000 -> otomatis ≈ ¥3,65 (kurs ¥1 = Rp2.742).
 const root=await mkdtemp(join(tmpdir(),'dramasaku-budget-idr-'));
 try{
  const s=createTeamBudgetStore({file:join(root,'team-budget.json')});
  const snap=s.allocate({amountIdr:10000});
  assert.equal(snap.remainingIdr,10000);
  assert.equal(snap.remainingCny,'3.65');
 }finally{await rm(root,{recursive:true,force:true});}

 const appSrc=await readFile(new URL('../app.js',import.meta.url),'utf8');
 const start=appSrc.indexOf('function formatBudgetCny');
 const end=appSrc.indexOf('$(\'team-budget-input\')');
 assert.ok(start>0&&end>start);
 const els={
  'team-budget-value':{textContent:''},
  'team-budget-detail':{textContent:''},
  'team-budget-form':{hidden:true},
  'sd-budget-pill':{textContent:'',title:''},
  'sd-budget-popover':{textContent:''},
 };
 const ctx={$:(id)=>els[id]||null};
 vm.runInNewContext(appSrc.slice(start,end)+' this.renderTeamBudget=renderTeamBudget;',ctx);

 ctx.renderTeamBudget({configured:false,canEdit:false});
 assert.equal(els['team-budget-value'].textContent,'Anggaran tim belum diatur');
 assert.equal(els['sd-budget-pill'].textContent,'Sisa anggaran tim: Belum diatur');
 assert.equal(els['team-budget-form'].hidden,true);

 ctx.renderTeamBudget({configured:true,allocatedIdr:10000,spentIdr:0,remainingIdr:10000,allocatedCny:'3.65',spentCny:'0.00',remainingCny:'3.65',canEdit:false});
 assert.equal(els['team-budget-value'].textContent,'Rp10.000');
 assert.match(els['team-budget-detail'].textContent,/≈ ¥3,65/);
 assert.equal(els['sd-budget-pill'].textContent,'Sisa anggaran tim: Rp10.000 (≈ ¥3,65)');
 assert.equal(els['team-budget-form'].hidden,true);

 ctx.renderTeamBudget({configured:true,allocatedIdr:10000,spentIdr:0,remainingIdr:10000,allocatedCny:'3.65',spentCny:'0.00',remainingCny:'3.65',canEdit:true});
 assert.equal(els['team-budget-form'].hidden,false);
});
