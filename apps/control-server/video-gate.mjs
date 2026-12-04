// One Gate server — gerbang submit video (Tugas 5.1).
// Satu fungsi bernama yang menjalankan gerbang `videoEngine.submit()`
// berurutan dan mengembalikan kegagalan PERTAMA. HANYA memeriksa: tidak
// membuat job, tidak hold, tidak memanggil provider — kecuali `prepare()`
// untuk model 'dramasaku-seedance-2.5' (Otomatis) yang memilih model dari
// katalog live, sama seperti hari ini.
//
// URUTAN (R3 — mitigasi risiko konsolidasi): urutan cek dan kode error di
// sini SAMA PERSIS dengan gate inline di `video-engine.mjs:358` hari ini.
// Tabel 8 cek di spec (§5.1) adalah URUTAN TAMPIL panel, bukan urutan
// eksekusi — eksekusi hari ini menempatkan konfirmasi (cek 8 tabel) SEBELUM
// prepare (cek 4 tabel), dan menempatkan route/kunci/saldo (cek 2/3/6
// tabel) SESUDAH prepare, di dalam serial. Mengubah urutan itu akan
// mengubah perilaku untuk kegagalan gabungan (regresi) — jadi urutan
// eksekusi dipertahankan, dan panel menampilkan 8 cek dalam urutan tabel.
//
// Pemakaian: `submit()` memanggil `check()` PERTAMA (pre-serial, gerbang
// penuh), lalu memanggilnya LAGI di dalam serial sebelum job dibuat
// (penjaga TOCTOU — saldo/route/slot bisa berubah di antara keduanya).
// Panggilan kedua memakai `plan` yang sudah dihitung supaya `prepare()`
// tidak jalan dua kali. Hold dana yang sebenarnya tetap di `submit()`
// (check ini hanya membaca saldo lewat `balance()` — tanpa hold).
import {createHash} from 'node:crypto';
import {clipLimit,openJob,ownerOf,providerOf} from './video-control.mjs';

const bad=(code,status=422)=>Object.assign(new Error(code),{code,status});
const SOURCES=new Set(['local_generation','motion_camera','motion_reference','workflow']);
const ACTION_ID=/^[a-zA-Z0-9_-]{16,80}$/;

const intentHashFor=(input)=>createHash('sha256').update(JSON.stringify([
 input?.model,input?.mode,input?.prompt,input?.promptLanguage??'id',
 input?.resolution,input?.ratio,input?.duration,input?.generateAudio,
 input?.watermark,input?.draft,input?.seed,
 input?.assets?.map(r=>[r.assetId,r.role]),
])).digest('hex');
const clipKeyFor=(ownerId,projectId,plan)=>createHash('sha256').update(JSON.stringify([
 ownerId,projectId,plan.input.prompt,plan.input.duration,
 plan.input.assets.map(r=>[r.assetId,r.role]),
])).digest('hex');

// deps — semua diambil dari closure `createVideoEngine` (video-engine.mjs):
//   prepare(input, opts) — engine.prepare dengan resolver aset bawaan.
//   keyPool, creditLedger — seperti di constructor (creditLedger boleh null).
//   estimateFor(provider, model, seconds) — estimasi live (hold).
//   checkDispatch(requestHash) — duplikat jalur unmanaged.
//   enabled, capabilityVerified, managed — konfigurasi engine.
//   control() — objek control live; jobs() — array job live.
export function createVideoGate({
  prepare,keyPool,creditLedger=null,testBudget=null,estimateFor,checkDispatch,
  enabled,capabilityVerified,managed,control,jobs,
}={}){
  if(typeof prepare!=='function'||!keyPool||typeof estimateFor!=='function'
    ||typeof checkDispatch!=='function'||typeof control!=='function'
    ||typeof jobs!=='function')
    throw bad('VIDEO_GATE_CONFIG_INVALID',500);

  // request: {input, consent, expectedRequestHash, expectedQuote, expectedCostCny, actionId,
  //   projectId, source, ownerId, plan?}
  // Kembali {ok:true, plan, provider, route, quote, estimate, costEstimate, clipKey,
  //   intentHash} bila lolos; {ok:true, duplicate:<job mentah>} bila
  //   request yang sama sudah punya job terbuka (idempotent — submit()
  //   mengembalikan pub(job) itu).
  // Melempar bad(kode) pada cek pertama yang gagal (kode + status sama
  // persis seperti gate inline hari ini).
  async function check(request={}){
    const {input,consent,expectedRequestHash,expectedQuote,expectedCostCny,actionId,
      projectId=null,source='local_generation',ownerId='local-admin'}=request;
    const live=jobs(),ctrl=control();
    // 1. Sumber request dikenal (Buat Video / Gerak / Alur Produksi).
    if(!SOURCES.has(source))throw bad('VIDEO_SOURCE_INVALID');
    // 2. Video diaktifkan (STUDIO_OFFLINE=0).
    if(!enabled)throw bad('VIDEO_VIDEO_DISABLED',403);
    // 3. Profil model terverifikasi.
    if(!capabilityVerified)throw bad('VIDEO_MODEL_PROFILE_UNVERIFIED',403);
    // 4. Konfirmasi biaya manusia (cek 8 tabel — di sini SEBELUM prepare).
    if(consent!=='I_ACCEPT_PROVIDER_CHARGES')throw bad('VIDEO_COST_CONSENT_REQUIRED',403);
    // 5. Bentuk actionId (anti replay).
    if(actionId!=null&&!ACTION_ID.test(actionId))throw bad('VIDEO_ACTION_INVALID');
    // 6. Replay: actionId yang sama dengan input yang sama = job lama.
    const intentHash=intentHashFor(input);
    const replay=actionId&&live.find(j=>ownerOf(j)===ownerId&&j.actionId===actionId);
    if(replay?.intentHash){
      if(replay.intentHash!==intentHash||replay.projectId!==projectId)
        throw bad('VIDEO_REQUEST_CHANGED',409);
      return {ok:true,duplicate:replay};
    }
    // 7. prepare() — validasi input + referensi (cek 4/5 tabel):
    //    INVALID_PROMPT, VIDEO_TAG_UNBOUND, VIDEO_SETTINGS_UNSUPPORTED,
    //    REF_LIMIT, VIDEO_LOCAL_ASSETS_NEED_PUBLIC_REFERENCE,
    //    VIDEO_MODEL_NOT_AVAILABLE, VIDEO_MODEL_NOT_DOCUMENTED, VIDEO_NO_ROUTE.
    const plan=request.plan??await prepare(input,{forDispatch:true});
    // 8. Request tidak berubah sejak preview.
    if(expectedRequestHash!==undefined&&expectedRequestHash!==plan.requestHash)
      throw bad('VIDEO_REQUEST_CHANGED',409);
    // 9. Prior (actionId yang sama muncul di antara dua panggilan check).
    const prior=actionId&&live.find(j=>ownerOf(j)===ownerId&&j.actionId===actionId);
    if(prior){
      if(prior.requestHash!==plan.requestHash||prior.projectId!==projectId)
        throw bad('VIDEO_REQUEST_CHANGED',409);
      return {ok:true,duplicate:prior};
    }
    // 10. Kapasitas riwayat (unmanaged saja).
    if(!managed&&live.length>=500)throw bad('VIDEO_HISTORY_FULL',409);
    // 11. Route provider ada.
    const provider=plan.provider,route=ctrl.routes[provider];
    if(!route)throw bad('VIDEO_ROUTE_DISABLED',409);
    // 12. Estimasi live + quote (hold = estimasi, bukan plafon).
    const clipKey=clipKeyFor(ownerId,projectId,plan);
    const estimate=estimateFor(provider,plan.model,plan.input.duration);
    const quote=estimate??route.quote;
    let costEstimate=null;
    if(testBudget){
      if(!testBudget.isAllowedModel(plan.model))throw bad('VIDEO_MODEL_NOT_AVAILABLE',409);
      costEstimate=testBudget.estimate(plan.model,plan.input.duration);
      if(!costEstimate)throw bad('VIDEO_PRICE_UNVERIFIED',409);
      if(expectedCostCny!==undefined&&Number(expectedCostCny)!==costEstimate.costCny)
        throw bad('VIDEO_QUOTE_CHANGED',409);
    }else if(expectedQuote!==undefined&&expectedQuote!==quote){
      // 13. Quote tidak berubah sejak preview.
      throw bad('VIDEO_QUOTE_CHANGED',409);
    }
    // 14. Route aktif + mode manual/auto cocok.
    if(managed&&!testBudget&&(!route.enabled||(ctrl.mode==='manual'&&provider!==ctrl.manual)))
      throw bad('VIDEO_ROUTE_DISABLED',409);
    // 15. Hanya Hubmodel.
    if(provider!=='hubmodel')throw bad('VIDEO_ROUTE_DISABLED',409);
    // 16. Ada key video aktif.
    const {selected}=await keyPool.preview('video',provider);
    if(!selected)throw bad('VIDEO_NO_ACTIVE_KEY',409);
    // 17. Duplikat (unmanaged saja — managed memakai cek 18).
    if(!managed)checkDispatch(plan.requestHash);
    if(managed){
      // 18a. Duplikat terbuka = job yang sama (idempotent).
      const dup=live.find(j=>ownerOf(j)===ownerId&&j.projectId===projectId
        &&j.requestHash===plan.requestHash&&openJob(j));
      if(dup)return {ok:true,duplicate:dup};
      // 18b. Slot akun (< 2 job terbuka).
      if(live.filter(j=>ownerOf(j)===ownerId&&openJob(j)).length>=2)
        throw bad('VIDEO_ACCOUNT_FULL',429);
      if(testBudget){
        if(testBudget.hasUnverifiedDebit()){
          const reason=testBudget.walletStatus().nextJobBlockReason||'PAID_TEST_DEBIT_UNVERIFIED';
          throw bad(reason,409);
        }
        // 18c-test. Dana batas tes manual CNY cukup (tanpa batas jumlah klip buatan).
        if(!testBudget.canAfford(costEstimate.costMcny))
          throw bad('PAID_TEST_BUDGET_INSUFFICIENT',409);
      }else{
        // 18c. Kredit route ≥ estimasi.
        if(!quote||route.credit<quote)throw bad('VIDEO_BUDGET_REQUIRED',409);
        // 18d. Komitmen klip ≤ plafon Rp50.000.
        const committed=live.filter(j=>j.clipKey===clipKey&&!j.released)
          .reduce((sum,j)=>sum+j.quote,0);
        if(committed+quote>clipLimit)throw bad('VIDEO_CLIP_BUDGET',409);
      }
    }
    // 19. Saldo operator ≥ estimasi — BACA SAJA (hold sebenarnya tetap di
    //     submit(); di sini tanpa hold, tanpa baris usage). Dilewati bila
    //     ledger tidak ada / tidak punya balance() (stub tes unmanaged) —
    //     sama seperti hari ini (hold() dilewati bila creditLedger null).
    if(!testBudget&&creditLedger&&typeof creditLedger.balance==='function'){
      if(creditLedger.balance(ownerId).available<quote)
        throw bad('CREDIT_INSUFFICIENT',409);
    }
    return {ok:true,plan,provider,route,quote,estimate,costEstimate,clipKey,intentHash};
  }
  return {check};
}
