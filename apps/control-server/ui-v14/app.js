'use strict';
(function () {
 const A = window.DSApi;
 const M = window.DSMotion || null;
 const $ = (s) => document.querySelector(s);
 const main = $('#main');
 const dlg = $('#dlg');
 const fileInput = $('#file');

 const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
 const ico = (id, s = 18) => (id ? `<svg class="ico" width="${s}" height="${s}" aria-hidden="true"><use href="#i-${id}"/></svg>` : '');
 const btn = (action, icon, text = '', cls = '', title = '', disabled = false) =>
  `<button type="button" data-act="${esc(action)}" class="${cls}" ${title ? 'title="' + esc(title) + '" aria-label="' + esc(title) + '"' : ''} ${disabled ? 'disabled' : ''}>${ico(icon)}${text}</button>`;
 const rp = (n) => (Number.isFinite(Number(n)) ? 'Rp' + Math.round(Number(n)).toLocaleString('id-ID') : '—');
 const pill = (s, type = '') => `<span class="pill ${type}">${esc(s)}</span>`;
 const logo = '<svg viewBox="0 0 34 34" width="34" height="34" aria-hidden="true"><defs><linearGradient id="red" x2="1" y2="1"><stop stop-color="#ff5244"/><stop offset="1" stop-color="#ef0a32"/></linearGradient></defs><path fill="url(#red)" fill-rule="evenodd" d="M3 2h12a15 15 0 0 1 0 30H3zM12 9v16l13-8zM6 6v3h3V6zm0 6v3h3v-3zm0 6v3h3v-3zm0 6v3h3v-3z"/></svg>';

 const dirLabels = { shot: 'Jenis shot', frame: 'Komposisi', angle: 'Sudut kamera', move: 'Gerak kamera', pace: 'Tempo', end: 'Akhir gerakan', light: 'Cahaya' };
 const choices = {
  shot: ['Wide', 'Medium', 'Medium close-up', 'Close-up', 'Extreme close-up', 'Insert', 'Full body', 'Establishing', 'Medium two-shot'],
  frame: ['Single', 'Two-shot', 'Over-the-shoulder', 'Point of view', 'Insert'],
  angle: ['Eye level', 'Shoulder level', 'High angle', 'Low angle', 'Overhead', 'Dutch angle', 'Hip level', 'Ground level'],
  move: ['Kamera diam', 'Dolly in', 'Dolly out', 'Pan kiri', 'Pan kanan', 'Tracking samping', 'Ikuti subjek', 'Orbit pendek'],
  pace: ['Lambat', 'Natural', 'Cepat'],
  end: ['Tahan frame terakhir', 'Berhenti perlahan', 'Terus bergerak'],
  light: ['Cahaya alami', 'Senja keemasan', 'Neon malam', 'Kontras tinggi', 'Lembut dan merata'],
 };

 const T = {
  id: {
   heroA: 'Wujudkan', heroB: 'ceritamu.', videoStudio: 'Studio Video', imageStudio: 'Studio Gambar',
   studio: 'Studio', assets: 'Aset', history: 'Riwayat', drafts: 'Draf', admin: 'Admin', guide: 'Panduan',
   recentResults: 'Hasil terbaru', seeAll: 'Lihat semua', saveDraft: 'Simpan draf',
   infoLimits: 'Info Lampiran', inspectDraft: 'Periksa draf', createVideo: 'Buat video', createImage: 'Buat gambar',
   logout: 'Keluar', loginTitle: 'Masuk ke Studio', loginBtn: 'Masuk', budget: 'Anggaran',
  },
  en: {
   heroA: 'Bring your', heroB: 'story to life.', videoStudio: 'Video Studio', imageStudio: 'Image Studio',
   studio: 'Studio', assets: 'Assets', history: 'History', drafts: 'Drafts', admin: 'Admin', guide: 'Guide',
   recentResults: 'Recent results', seeAll: 'View all', saveDraft: 'Save draft',
   infoLimits: 'Attachment Info', inspectDraft: 'Check draft', createVideo: 'Create video', createImage: 'Create image',
   logout: 'Sign out', loginTitle: 'Sign in to Studio', loginBtn: 'Sign in', budget: 'Budget',
  },
 };

 const state = {
  lang: localStorage.getItem('ds_v14_lang') === 'en' ? 'en' : 'id',
  session: null,
  page: 'studio',
  kind: 'video',
  filter: 'all',
  historyStatus: 'all',
  q: '',
  viewLimit: 12,
  adminTab: 'route',
  busy: false,
  notice: '',
  cursor: 0,
  overlay: '',
  draftDir: {},
  activeQuote: null,
  loginTab: 'admin',

  videoCatalog: { models: [], modes: [], aspectRatioPresets: [] },
  videoStatus: { jobs: [], availableModels: [], catalogModels: [], occupied: 0, maxOpenJobs: 8 },
  imageStatus: { modelSpecs: [], catalogPriceCards: [], liveAvailable: false },
  imageJobs: [],
  assets: [],
  drafts: [],
  budgetSummary: { models: {} },
  teamBudget: null,
  adminModels: null,
  adminPublicModels: [],
  keyPools: null,
  imageProfile: null,
  videoRecovery: [],
  imageRecovery: [],
  studioStatus: null,
  health: null,
  hubReadiness: null,
  users: [],

  docs: {
   video: { model: '', mode: 'text_to_video', prompt: '', duration: 5, ratio: '16:9', refs: [], dir: {}, lang: 'id' },
   image: { model: '', mode: 'text_to_image', prompt: '', ratio: '1:1', size: '', refs: [], dir: {}, lang: 'id' },
  },
 };

 const refSizes = new WeakMap();
 let adjusting = null;
 let drag = null;
 let toastTimer = null;
 let pollTimer = null;
 let adminModule = null;

 const tr = (key) => T[state.lang]?.[key] || T.id[key] || key;
 const isAdmin = () => state.session?.role === 'admin';
 const doc = () => state.docs[state.kind];
 const isV = () => state.kind === 'video';
 const names = { video: 'Video', image: 'Gambar', audio: 'Audio' };
 const kIcon = (k) => ({ video: 'video', image: 'image', audio: 'audio-lines' }[k] || 'file');

 const videoSpec = (id) => (state.videoCatalog.models || []).find((m) => m.id === id) || null;
 const imageSpec = (id) => (state.imageStatus.modelSpecs || []).find((m) => m.id === id) || null;
 const currentSpec = () => (isV() ? videoSpec(doc().model) : imageSpec(doc().model));

 function aliasForTech(studio, techId) {
  const rowItem = state.adminPublicModels.find((m) => m.studio === studio && m.technicalModelId === techId);
  return rowItem ? rowItem.publicLabel : '';
 }

 function modelDisplayName(m) {
  if (!m) return 'Pilih model';
  return m.label || m.id;
 }

 function isModelReady(spec, isVideo) {
  if (!spec) return false;
  if (isVideo) return (state.videoStatus.availableModels || []).includes(spec.id);
  return Boolean(state.imageStatus.liveAvailable && (state.imageStatus.models || []).includes(spec.id));
 }

 function availableBudgetIdrFor(spec, isVideo) {
  if (!spec) return null;
  if (state.budgetSummary?.models) {
   const direct = state.budgetSummary.models[spec.id];
   if (direct) return direct.availableIdr;
  }
  if (state.teamBudget?.providers) {
   const key = isVideo ? (spec.provider || Object.keys(state.teamBudget.providers)[0]) : Object.keys(state.teamBudget.providers).find((k) => state.teamBudget.providers[k]?.configured);
   const p = key ? state.teamBudget.providers[key] : null;
   return p?.configured ? p.remainingIdr : 0;
  }
  return null;
 }

 function localEstimateIdr(d = doc(), isVideo = isV()) {
  const spec = isVideo ? videoSpec(d.model) : imageSpec(d.model);
  if (!spec) return null;
  if (!isVideo) {
   const sz = A.defaultSizeForImage(spec, d.ratio, d.size);
   return A.imagePriceIdrFor(spec, sz, (d.refs || []).length);
  }
  if (Number.isFinite(spec.estimateFlatIdr)) {
   return Math.round(spec.estimateFlatIdr);
  }
  const activeRes = (spec.resolutions || ['720p']).includes(d.resolution) ? d.resolution : ((spec.resolutions || ['720p'])[0] || '720p');
  const tieredPerSec = spec.estimatePerSecondIdrExactByResolution?.[activeRes] ?? spec.estimatePerSecondIdrByResolution?.[activeRes];
  const perSec = Number.isFinite(tieredPerSec)
   ? tieredPerSec
   : (Number.isFinite(spec.estimatePerSecondIdrExact) ? spec.estimatePerSecondIdrExact : spec.estimatePerSecondIdr);
  if (Number.isFinite(perSec)) {
   const extraRefSec = spec.includesReferenceVideoDurationInCost || /video referensi ikut dihitung/i.test(String(spec.shortInfo || ''))
    ? A.totals(d.refs).videoSec
    : 0;
   return Math.round(perSec * (Number(d.duration || 5) + extraRefSec));
  }
  return null;
 }

 function compiled(d = doc()) {
  const basePrompt = A.normalizePromptTags(String(d.prompt || '').trim());
  if (!d.dir || Object.keys(d.dir).length === 0) return basePrompt;
  const instructions = Object.entries(d.dir)
   .filter(([k, v]) => v && Object.hasOwn(dirLabels, k))
   .map(([k, v]) => dirLabels[k] + ' — ' + v);
  if (d.dir.move && d.dir.end) instructions.push('Pertahankan arah dan identitas subjek sepanjang shot.');
  return [basePrompt, instructions.join('. ')].filter(Boolean).join('\n\n');
 }

 function directionHints(d) {
  if (!d.dir?.move && !d.dir?.pace && !d.dir?.frame && !d.dir?.shot) return '';
  const p = String(d.prompt || '').toLowerCase();
  const hints = [];
  if (d.dir.move === 'Kamera diam' && /kamera (bergerak|mendekat|menjauh|mengikuti)|tracking|dolly/.test(p)) hints.push('Prompt menggerakkan kamera, tetapi arahan memilih kamera diam.');
  if ((d.dir.move === 'Pan kiri' && /pan (ke )?kanan/.test(p)) || (d.dir.move === 'Pan kanan' && /pan (ke )?kiri/.test(p))) hints.push('Arah pan pada prompt dan arahan berlawanan.');
  if ((d.dir.pace === 'Cepat' && /perlahan|lambat/.test(p)) || (d.dir.pace === 'Lambat' && /cepat/.test(p))) hints.push('Periksa tempo gerak subjek dan kamera.');
  if (d.dir.frame === 'Single' && /dua orang|dua tokoh|berdua/.test(p)) hints.push('Pertimbangkan Two-shot untuk dua tokoh.');
  if (d.dir.shot === 'Extreme close-up' && /seluruh tubuh|full body/.test(p)) hints.push('Ukuran shot dan permintaan seluruh tubuh berbeda.');
  return hints.join(' ');
 }

 function problem(d = doc(), editing = false, txt = compiled(d), isVideo = isV()) {
  const spec = isVideo ? videoSpec(d.model) : imageSpec(d.model);
  if (!spec) return 'Belum ada model aktif di katalog server.';
  if (!isModelReady(spec, isVideo)) return 'Model belum aktif atau saldo tidak mencukupi. Pilih model lain. Draf tetap aman di editor.';
  if (!isVideo && !A.defaultSizeForImage(spec, d.ratio, d.size)) return 'Pilih ukuran yang tersedia untuk rasio ini.';
  if (isVideo && (d.duration < spec.minDuration || d.duration > spec.maxDuration)) return 'Durasi harus antara ' + spec.minDuration + '–' + spec.maxDuration + ' detik.';
  const count = A.totals(d.refs);
  if (isVideo && spec.minDurationWithMediaOrManyImages && (count.video > 0 || count.audio > 0 || count.image > 9) && d.duration < spec.minDurationWithMediaOrManyImages) {
   return 'Durasi minimal ' + spec.minDurationWithMediaOrManyImages + ' detik saat memakai video/audio referensi atau lebih dari 9 gambar.';
  }
  const maxChars = spec.promptMaxChars || (isVideo ? 15000 : 20000);
  if ([...txt].length > maxChars) return 'Prompt melebihi batas ' + maxChars.toLocaleString('id-ID') + ' karakter untuk model ini.';
  if (String(d.prompt || '').includes('[referensi terlepas]')) return 'Ganti penanda [referensi terlepas] sebelum melanjutkan.';
  if (txt.includes('@')) {
   for (const tag of A.extractPromptTags(txt)) {
    if (tag.index < 1 || tag.index > (count[tag.kind] || 0)) {
     return 'Tag @ belum memiliki lampiran. Periksa nomor referensi.';
    }
   }
  }
  const refErr = A.checkRefs(spec, isVideo, d.refs, count);
  if (refErr) return refErr;
  if (!editing && isVideo && d.mode === 'reference' && !d.refs.length) return 'Tambahkan minimal satu referensi atau pilih Teks ke Video.';
  if (!editing && !String(d.prompt || '').trim()) return 'Isi prompt terlebih dahulu.';
  const est = localEstimateIdr(d, isVideo);
  const avail = availableBudgetIdrFor(spec, isVideo);
  if (est !== null && avail !== null && avail < est) return 'Anggaran tersedia tidak mencukupi untuk konfigurasi ini.';
  return '';
 }

 function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('up');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('up'), 4200);
 }

 function modal(title, body, wide = false) {
  dlg.className = wide ? 'wide' : '';
  dlg.innerHTML = `<div class="dialogHead"><h2 id="modalTitle">${title}</h2>${btn('close', 'x', '', 'icon', 'Tutup')}</div><section class="dialogBody">${body}</section>`;
  dlg.setAttribute('aria-labelledby', 'modalTitle');
  if (!dlg.open) dlg.showModal();
  const bodyEl = dlg.querySelector('.dialogBody');
  if (bodyEl) bodyEl.scrollTop = 0;
 }

 function close() {
  if (dlg.open) dlg.close();
  dlg.replaceChildren();
  state.overlay = '';
  state.activeQuote = null;
 }

 const option = (act, label, desc = '', on = false, disabled = false, icon = '') =>
  btn(act, icon, `<span class="grow"><strong>${esc(label)}</strong>${desc ? `<small>${esc(desc)}</small>` : ''}</span>${on ? ico('check') : ico('chevron-right', 16)}`, 'option ' + (on ? 'picked' : ''), '', disabled);
 const foot = (act, label, dis = false) => `<div class="foot">${btn('close', '', 'Batal', 'secondary')}${btn(act, '', label, 'primary', '', dis)}</div>`;
 const row = (k, v) => `<div class="kv"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`;
 const buttonLine = (act, ic, txt, css = '') => btn(act, ic, txt + ico('chevron-down', 13), 'chip ' + css);

 function statusLabel(st) {
  return ({
   waiting: 'Antrean',
   sending: 'Mengirim',
   submitted: 'Terkirim',
   queued: 'Antrean',
   running: 'Memproses',
   submitting: 'Mengirim',
   result_received: 'Menyimpan hasil',
   download_pending: 'Render selesai · mengunduh MP4',
   ready: 'Siap',
   submission_unknown: 'Perlu diperiksa Admin',
   failed: 'Gagal',
   expired: 'Kedaluwarsa',
   cancelled: 'Dibatalkan',
   draft: 'Draf',
  })[st] || st || '—';
 }

 function friendlyError(code, fallback = '') {
  const map = {
   VIDEO_ACCOUNT_FULL: 'Slot antrean penuh. Tunggu tugas berjalan selesai.',
   VIDEO_CLIP_BUDGET: 'Total komitmen biaya klip melebihi batas.',
   VIDEO_POLL_UNAVAILABLE: 'Status sementara belum terbaca. Server akan mengecek ulang.',
   VIDEO_BALANCE: 'Saldo layanan tidak mencukupi.',
   VIDEO_REFERENCE_DURATION: 'Periksa durasi video atau audio referensi.',
   VIDEO_CONTENT_POLICY: 'Konten belum dapat diproses. Tinjau prompt dan referensi.',
   VIDEO_REFERENCE_UNAVAILABLE: 'Referensi belum dapat dibaca. Periksa lampiran.',
   VIDEO_RESULT_HOST_NOT_APPROVED: 'Hasil tersedia; menunggu verifikasi host unduhan Admin.',
   VIDEO_VIDEO_FETCH_FAILED: 'Pengunduhan MP4 tertunda; server mengambil ulang tugas yang sama.',
   VIDEO_SUBMISSION_UNKNOWN: 'Status kirim belum pasti. Jangan kirim ulang.',
   VIDEO_INVALID_PARAMETER: 'Parameter ditolak. Periksa pengaturan dan referensi.',
   VIDEO_BUDGET_REQUIRED: 'Anggaran tersedia belum mencukupi.',
   VIDEO_MODEL_NOT_AVAILABLE: 'Model belum aktif pada kunci saat ini.',
   VIDEO_NO_ACTIVE_KEY: 'Kunci API aktif untuk model ini belum tersedia.',
   VIDEO_TAG_UNBOUND: 'Ada tag referensi di prompt yang belum punya lampiran.',
   VIDEO_QUOTE_CHANGED: 'Estimasi biaya berubah. Periksa ulang sebelum mengirim.',
   PILOT_BUDGET_REQUIRED: 'Saldo alokasi tidak mencukupi. Tambahkan anggaran di Dashboard Admin.',
   PILOT_PREVIOUS_RECEIPT_PENDING: 'Ada tugas sebelumnya yang menunggu pencocokan. Jangan kirim ulang.',
   IMAGE_BUDGET_REQUIRED: 'Anggaran tidak mencukupi untuk gambar ini.',
   IMAGE_CHECK_PREVIOUS_JOB: 'Ada tugas gambar serupa yang masih diproses atau perlu diperiksa.',
   IMAGE_MODEL_NOT_AVAILABLE: 'Model gambar tidak tersedia saat ini.',
   IMAGE_PROVIDER_REJECTED: 'Permintaan gambar ditolak. Tinjau prompt atau referensi.',
   IMAGE_SUBMISSION_UNKNOWN: 'Status kirim gambar belum pasti. Jangan kirim ulang.',
   QUOTE_EXPIRED: 'Konfirmasi harga sudah kedaluwarsa. Klik ulang untuk hitung harga baru.',
   QUOTE_MISMATCH: 'Parameter berubah sejak cek harga. Tinjau ulang sebelum mengirim.',
   RATE_CHANGED: 'Tarif berubah. Tinjau ulang harga terbaru.',
   DUPLICATE_IDEMPOTENCY_CONFLICT: 'Permintaan duplikat terdeteksi. Gunakan sesi baru bila ingin kirim ulang.',
   ASSET_TOO_LARGE: 'Ukuran file melebihi batas upload untuk model yang dipilih.',
   VIDEO_UPLOAD_DURATION_OUT_OF_RANGE: 'Durasi video melebihi atau kurang dari batas model yang dipilih.',
   VIDEO_REFERENCE_NOT_SUPPORTED_BY_MODEL: 'Model yang dipilih tidak mendukung lampiran video.',
   VIDEO_AUDIO_REQUIRES_IMAGE: 'Model ini mewajibkan minimal 1 gambar referensi bila memakai audio referensi.',
  };
  return (code && map[code]) || fallback || code || 'Permintaan tidak dapat diproses.';
 }

 function progressTextFor(item) {
  const st = item?.status;
  if (st === 'waiting') return item.position ? 'Antrean #' + item.position : 'Dalam antrean…';
  if (st === 'sending' || st === 'submitting') return 'Mengirim ke server…';
  if (st === 'submitted' || st === 'queued') return 'Diterima · menunggu proses…';
  if (st === 'running') {
   return Number.isFinite(item.progress) && item.progress > 0
    ? 'Memproses ' + Math.round(item.progress) + '%'
    : 'Memproses…';
  }
  if (st === 'download_pending') {
   if (item.downloadBytes > 0 && item.downloadTotalBytes > 0) {
    const pct = Math.min(99, Math.round((item.downloadBytes / item.downloadTotalBytes) * 100));
    return 'Mengunduh MP4 ' + pct + '%';
   }
   if (item.downloadBytes > 0) return 'Mengunduh MP4 · ' + (item.downloadBytes / A.MiB).toFixed(1) + ' MB';
   return 'Render selesai · mengunduh MP4…';
  }
  if (st === 'result_received') return 'Menyimpan hasil…';
  return statusLabel(st);
 }

 function isJobPending(st) {
  return ['waiting', 'sending', 'submitted', 'queued', 'running', 'download_pending', 'submitting', 'result_received'].includes(st);
 }

 async function ensureAdminModule() {
  if (!isAdmin()) return null;
  if (adminModule) return adminModule;
  if (typeof window.DSAdmin !== 'function') {
   await new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = '/v14/admin.js';
    sc.onload = resolve;
    sc.onerror = reject;
    document.head.appendChild(sc);
   });
  }
  if (typeof window.DSAdmin === 'function') {
   adminModule = window.DSAdmin({ A, state, $, esc, ico, btn, rp, pill, row, modal, foot, close, toast, paint, refreshCoreData, buildCombinedJobs, statusLabel, aliasForTech });
  }
  return adminModule;
 }

 function ensureValidDefaults() {
  const vModels = state.videoCatalog.models || [];
  const vAvail = state.videoStatus.availableModels || [];
  if (!state.docs.video.model || !videoSpec(state.docs.video.model)) {
   state.docs.video.model = vAvail[0] || vModels[0]?.id || '';
  }
  const vs = videoSpec(state.docs.video.model);
  if (vs) {
   if (state.docs.video.duration < vs.minDuration || state.docs.video.duration > vs.maxDuration) {
    state.docs.video.duration = Math.max(vs.minDuration, Math.min(vs.maxDuration, 5));
   }
   if (vs.ratioOptions?.length && !vs.ratioOptions.includes(state.docs.video.ratio)) {
    state.docs.video.ratio = vs.ratioOptions[0];
   }
   if (vs.resolutions?.length && !vs.resolutions.includes(state.docs.video.resolution)) {
    state.docs.video.resolution = vs.resolutions[0];
   }
  }
  const iModels = state.imageStatus.modelSpecs || [];
  if (!state.docs.image.model || !imageSpec(state.docs.image.model)) {
   state.docs.image.model = iModels[0]?.id || '';
  }
  const is = imageSpec(state.docs.image.model);
  if (is) {
   const ratios = A.activeRatiosForImage(is);
   const ratioKeys = Object.keys(ratios);
   if (ratioKeys.length && !ratios[state.docs.image.ratio]) {
    state.docs.image.ratio = ratioKeys[0];
   }
   state.docs.image.size = A.defaultSizeForImage(is, state.docs.image.ratio, state.docs.image.size);
  }
 }

 async function refreshCoreData({ includeAdmin = false } = {}) {
  const [vCat, vStat, iStat, iJobs, assetRes, draftRes, budgetRes, health] = await Promise.all([
   A.getVideoCatalog().catch(() => ({ models: [] })),
   A.getVideoStatus().catch(() => ({ jobs: [], availableModels: [] })),
   A.getImageStatus().catch(() => ({ modelSpecs: [], catalogPriceCards: [] })),
   A.getImageJobs().catch(() => ({ jobs: [] })),
   A.listAssets().catch(() => ({ assets: [] })),
   A.listDrafts().catch(() => ({ drafts: [] })),
   A.getBudgetSummary().catch(() => ({ models: {} })),
   A.getHealth().catch(() => null),
  ]);
  state.videoCatalog = vCat || { models: [] };
  state.videoStatus = vStat || { jobs: [], availableModels: [] };
  state.imageStatus = iStat || { modelSpecs: [], catalogPriceCards: [] };
  state.imageJobs = iJobs?.jobs || [];
  state.assets = assetRes?.assets || [];
  state.drafts = draftRes?.drafts || [];
  state.budgetSummary = budgetRes || { models: {} };
  state.health = health;

  if (includeAdmin && isAdmin()) {
   const mod = await ensureAdminModule().catch(() => null);
   if (mod) await mod.loadAdminData();
  }
  ensureValidDefaults();
  schedulePolling();
 }

 function syncLiveIndicators() {
  const authed = Boolean(state.session?.authenticated);
  if (!authed) return;
  const spec = currentSpec();
  const availIdr = availableBudgetIdrFor(spec, isV());
  const walletBtn = $('#top .wallet');
  if (walletBtn && availIdr !== null) {
   walletBtn.innerHTML = `${ico('wallet')}${esc(rp(availIdr))}`;
  }
  const slotEl = $('#slotCounter');
  if (slotEl && state.videoStatus.maxOpenJobs) {
   slotEl.textContent = `Slot aktif: ${state.videoStatus.occupied ?? 0}/${state.videoStatus.maxOpenJobs}`;
  }
 }

 function schedulePolling() {
  clearTimeout(pollTimer);
  if (!state.session?.authenticated) return;
  const hasPending = (state.videoStatus.jobs || []).some((j) => isJobPending(j.status))
   || (state.imageJobs || []).some((j) => isJobPending(j.state));
  if (!hasPending) return;
  pollTimer = setTimeout(async () => {
   try {
    await refreshCoreData({ includeAdmin: state.page === 'admin' });
    syncLiveIndicators();
    if (['studio', 'history', 'assets', 'admin'].includes(state.page) && !dlg.open) {
     if (state.page === 'studio') renderLibrary();
     else paint();
    }
   } catch {}
  }, 5000);
 }

 function renderChrome() {
  const authed = Boolean(state.session?.authenticated);
  const spec = currentSpec();
  const availIdr = authed ? availableBudgetIdrFor(spec, isV()) : null;
  const langSelect = `<select id="langSwitch" class="langPick" aria-label="Bahasa"><option value="id" ${state.lang === 'id' ? 'selected' : ''}>ID</option><option value="en" ${state.lang === 'en' ? 'selected' : ''}>EN</option></select>`;
  const roleText = isAdmin() ? 'Admin' : (state.session?.displayName || state.session?.username || 'User');
  const avatarText = isAdmin() ? 'AD' : String(roleText).slice(0, 2).toUpperCase();
  const badgeText = state.health?.paidCallsEnabled === false ? 'Staging · Paid OFF' : 'Studio Live';

  $('#top').innerHTML = `
   <button class="brand" data-act="go:studio" aria-label="Dramasaku Studio">${logo}<span>DRAMASAKU<small>STUDIO</small></span></button>
   <span class="mock">${esc(badgeText)}</span>
   <div class="grow"></div>
   ${langSelect}
   ${authed ? (state.page === 'admin'
    ? btn('section:funds', 'wallet', availIdr !== null ? rp(availIdr) : tr('budget'), 'wallet', tr('budget'))
    : btn('fund', 'wallet', availIdr !== null ? rp(availIdr) : tr('budget'), 'wallet', tr('budget'))) : ''}
   ${authed ? '<b class="sep"></b>' + btn('account', '', `<i class="avatar">${esc(avatarText)}</i> <span>${esc(roleText)}</span>${ico('chevron-down', 14)}`, 'account', 'Akun & keluar') : ''}
  `;

  if (!authed) {
   $('#rail').innerHTML = '';
   return;
  }
  const items = [
   ['studio', 'clapperboard', tr('studio')],
   ['assets', 'folder-open', tr('assets')],
   ['history', 'history', tr('history')],
   ['drafts', 'bookmark', tr('drafts')],
  ];
  if (isAdmin()) items.push(['admin', 'sliders-horizontal', tr('admin')]);
  M?.capture('rail', '#rail .navItem.current');
  $('#rail').innerHTML = items.map(([id, ic, l]) => btn('go:' + id, ic, l, 'navItem ' + (state.page === id ? 'current' : ''))).join('')
   + '<div class="grow"></div>' + btn('help', 'circle-help', tr('guide'), 'navItem help');
  M?.playFlip('rail', '#rail .navItem.current');
 }

 function renderLoginScreen() {
  const multi = Boolean(state.session?.multiUserEnabled);
  const op = !multi || state.loginTab === 'admin';
  main.innerHTML = `<div class="authGate"><section class="panel">
   <h2>${esc(tr('loginTitle'))}</h2>
   ${multi ? `<div class="switch loginSwitch">${btn('loginTab:user', 'user-round', 'User', op ? '' : 'active')}${btn('loginTab:admin', 'shield-check', 'Admin', op ? 'active' : '')}</div>` : ''}
   <p class="sub">${op ? 'Masuk dengan password tim / Admin Dramasaku Studio.' : 'Masuk menggunakan username atau email dan password akun Anda.'}</p>
   <form id="loginForm" autocomplete="off">
    ${op ? '' : '<label>Username atau email<input id="loginIdentifier" required maxlength="120" autocomplete="username"></label>'}
    <label for="loginPass">${op ? 'Password tim' : 'Password'}</label>
    <div class="passField">
     <input id="loginPass" type="password" required maxlength="256" autocomplete="current-password">
     <button type="button" data-act="eye" aria-controls="loginPass" aria-label="Tampilkan password" title="Tampilkan password">
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M2 12Q12 -4 22 12Q12 28 2 12Z"/><circle cx="12" cy="12" r="3.5"/><path class="eyeSlash off" d="M3 3L21 21"/></svg>
     </button>
    </div>
    <p class="warn" id="loginErr"></p>
    <div class="foot"><button type="submit" class="primary">${esc(tr('loginBtn'))} ${ico('arrow-right')}</button></div>
   </form>
  </section></div>`;
 }

 function pictureFor(item) {
  if (item.kind === 'image' && item.mediaUrl) {
   return `<img loading="lazy" src="${esc(item.mediaUrl)}" alt="${esc(item.name || '')}">`;
  }
  if (item.kind === 'video' && item.posterUrl) {
   return `<img loading="lazy" data-poster-fallback="video" src="${esc(item.posterUrl)}" alt="${esc(item.name || '')}">`;
  }
  return `<div class="posterFallback">${ico(kIcon(item.kind), 32)}</div>`;
 }

 function referencePanel() {
  const d = doc();
  const t = A.totals(d.refs);
  const spec = currentSpec();
  const tags = A.orderTags(d.refs);
  const n = d.refs.length;
  if (!n && d.mode !== 'reference') return '';
  const maxImg = spec?.maxImages ?? spec?.maxReferences ?? 10;
  const maxVid = spec?.maxVideos ?? 10;
  const maxAud = spec?.maxAudios ?? 10;
  const shots = d.refs.map((a, i) => `
   <div class="refTile" title="${esc(a.name)}${n > 1 ? ' · Seret untuk mengubah urutan' : ''}">
    <button data-act="tag:${i}" aria-label="Sisipkan ${tags[i]}">${pictureFor({ kind: a.kind, mediaUrl: a.kind === 'image' ? A.assetMediaUrl(a.id) : null, name: a.name })}<small>${tags[i]}</small></button>
    ${btn('remove:' + i, 'x', '', 'remove', 'Lepas ' + tags[i])}
   </div>`).join('');
  const total = `${t.image}/${maxImg} gambar`
   + (isV() ? ` · ${t.video}/${maxVid} video (${+t.videoSec.toFixed(2)} dtk) · ${t.audio}/${maxAud} audio (${+t.audioSec.toFixed(2)} dtk)` : '')
   + (isV() && spec?.maxTotalReferences ? ' · ' + n + '/' + spec.maxTotalReferences + ' total' : '');
  return `<div class="refGroup" id="refGroup">
   <div class="refs">${shots}${btn('attach', 'plus', '', 'add', 'Tambah referensi')}</div>
   <div class="totals"><span>${esc(total)}</span>${n ? '<button type="button" class="text" data-act="sort" aria-controls="refAdjust" aria-expanded="false">' + ico('settings-2') + 'Atur</button>' : ''}</div>
   ${n ? `<section id="refAdjust" aria-label="Atur referensi" hidden>
    <div class="refHead"><strong id="refName"></strong><span id="refTag"></span>${btn('undoRefs', '', 'Batalkan', 'muted')}</div>
    <div class="refControls">
     <label>Urutan<input type="range" id="refPos" min="1" max="${n}" step="1" value="1" ${n === 1 ? 'disabled' : ''}><output for="refPos"></output></label>
     <label>Ukuran<input type="range" id="refSize" min="56" max="128" step="4" value="${refSizes.get(d) || 68}"><output for="refSize"></output></label>
    </div>
    <small>${n === 1 ? 'Tambah lampiran untuk mengatur urutan.' : 'Pilih atau seret lampiran. Tag di prompt ikut berubah.'}</small>
   </section>` : ''}
  </div>`;
 }

 function studio() {
  const d = doc();
  const v = isV();
  const spec = currentSpec();
  const ref = referencePanel();
  const manual = Object.values(d.dir || {}).some(Boolean);
  const estIdr = localEstimateIdr(d, v);
  const formatText = v ? ((spec?.resolutions || ['720p']).includes(d.resolution) ? d.resolution : ((spec?.resolutions || ['720p'])[0] || '720p')) : (A.defaultSizeForImage(spec, d.ratio, d.size) || '—').replace('x', '×');
  const concBadge = v && state.videoStatus.maxOpenJobs
   ? `<small id="slotCounter">Slot aktif: ${state.videoStatus.occupied ?? 0}/${state.videoStatus.maxOpenJobs}</small>`
   : '';

  main.innerHTML = `<div class="workspace"><section class="hero"><h1>${esc(tr('heroA'))} <em>${esc(tr('heroB'))}</em></h1>
   <div class="switch">${btn('kind:video', 'video', tr('videoStudio'), v ? 'active' : '')}${btn('kind:image', 'image', tr('imageStudio'), !v ? 'active' : '')}</div>
   <div class="composer" id="box">
    ${ref}<div class="writing">${ref ? '' : btn('attach', 'image-plus', 'Referensi', 'upload', 'Tambah referensi')}
    <textarea id="prompt" spellcheck="false" aria-label="Prompt ${names[state.kind]}" placeholder="${v ? 'Deskripsikan adegan, gerakan kamera, atau ketik @ untuk referensi…' : 'Deskripsikan subjek, suasana, dan gaya visual gambar yang kamu inginkan…'}">${esc(d.prompt)}</textarea>
    <div class="vertical">${btn('expand', 'maximize-2', '', 'mini', 'Perluas prompt')}${btn('mention', 'at-sign', '', 'mini', 'Sisipkan referensi')}</div></div>
    <div class="bar"><div class="options">
     ${buttonLine('model', '', `<b class="modelDot">${ico(v ? 'aperture' : 'layers-3', 17)}</b>${esc(modelDisplayName(spec))}`, 'model')}
     ${v ? buttonLine('mode', d.mode === 'reference' ? 'images' : 'align-left', d.mode === 'reference' ? 'Multimodal' : 'Teks ke Video') : ''}
     ${buttonLine('ratio', d.ratio === '9:16' ? 'rectangle-vertical' : d.ratio === '1:1' ? 'square' : 'rectangle-horizontal', d.ratio + ' · ' + formatText)}
     ${v ? buttonLine('duration', 'clock-3', d.duration + ' dtk') : ''}
     ${btn('direction', 'sliders-horizontal', v ? 'Arahan' : 'Profesional', 'chip ' + (manual ? 'lit' : ''), 'Arahan kreatif')}
    </div><div class="checkout">${btn('price', 'coins', estIdr !== null ? rp(estIdr) : 'Cek harga', 'price', 'Info Harga')}${btn('review', 'sparkles', v ? tr('createVideo') : tr('createImage'), 'primary', 'Tinjau biaya di server')}</div></div>
    <div id="problem" role="alert"></div></div>
   <div class="under">${btn('limits', 'info', tr('infoLimits'), 'muted')} ${btn('inspect', 'scan-line', tr('inspectDraft'), 'muted')}${concBadge}<span class="grow"></span><small id="count"></small>${btn('save', 'bookmark', tr('saveDraft'), 'muted')}</div>
  </section><section id="results"></section></div>`;

  const grp = $('#refGroup');
  if (grp) grp.style.setProperty('--tile', (refSizes.get(d) || 68) + 'px');
  updateForm();
  renderLibrary();
 }

 function updateForm() {
  const d = doc();
  const spec = currentSpec();
  const txt = compiled(d);
  const err = problem(d, true, txt, isV());
  const box = $('#problem');
  const maxChars = spec?.promptMaxChars || (isV() ? 15000 : 20000);
  const hint = err || state.notice || directionHints(d) || (isV() && d.mode === 'reference' && !d.refs.length ? 'Pilih minimal satu referensi untuk mode ini.' : '');
  if (box && box.textContent !== hint) box.textContent = hint;
  if (box) box.className = err ? 'warn' : '';
  const cnt = $('#count');
  if (cnt) cnt.textContent = [...txt].length.toLocaleString('id-ID') + ' / ' + maxChars.toLocaleString('id-ID');
  const rev = $('[data-act="review"]');
  if (rev) rev.disabled = Boolean(err || !String(d.prompt || '').trim() || (isV() && d.mode === 'reference' && !d.refs.length) || state.busy);
  const sav = $('[data-act="save"]');
  if (sav) sav.disabled = !(String(d.prompt || '').trim() || d.refs.length);
 }

 function buildCombinedJobs() {
  const vJobs = (state.videoStatus.jobs || []).map((j) => ({
   id: j.id,
   kind: 'video',
   name: (j.modelLabel || j.model || 'Video') + ' · ' + (j.mode || 'video'),
   model: j.model,
   status: j.status,
   stageLabel: j.stageLabel,
   progress: j.progress ?? null,
   position: j.position ?? null,
   downloadActive: Boolean(j.downloadActive),
   downloadBytes: j.downloadBytes ?? 0,
   downloadTotalBytes: j.downloadTotalBytes ?? null,
   assetError: j.assetError || null,
   assetId: j.assetId,
   mediaUrl: j.status === 'ready' ? A.videoJobMediaUrl(j.id) : null,
   posterUrl: j.status === 'ready' ? A.videoJobPosterUrl(j.id) : null,
   downloadUrl: j.status === 'ready' ? A.videoJobMediaUrl(j.id, true) : null,
   durationSeconds: j.mediaDuration || null,
   errorCode: j.errorCode,
   createdAt: j.createdAt,
   updatedAt: j.updatedAt,
   expiresAt: j.expiresAt,
   raw: j,
  }));
  const activeAssets = new Set((state.assets || []).map((a) => a.id));
  const iJobs = (state.imageJobs || []).map((j) => ({
   id: j.id,
   kind: 'image',
   name: (j.modelLabel || j.model || 'Gambar'),
   model: j.model,
   status: j.state,
   assetId: j.assetId,
   mediaUrl: j.assetId && activeAssets.has(j.assetId) ? A.assetMediaUrl(j.assetId) : null,
   downloadUrl: j.assetId && activeAssets.has(j.assetId) ? A.assetMediaUrl(j.assetId, true) : null,
   errorCode: j.errorCode,
   createdAt: j.updatedAt,
   updatedAt: j.updatedAt,
   raw: j,
  }));
  return [...vJobs, ...iJobs].sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
 }

 function mediaList() {
  if (state.page === 'drafts') {
   return (state.drafts || [])
    .map((d) => ({ id: d.id, kind: d.studio, name: d.title, model: d.model, status: 'draft', updatedAt: d.updatedAt }))
    .filter((a) => (state.filter === 'all' || a.kind === state.filter) && (!state.q || a.name.toLowerCase().includes(state.q.toLowerCase())));
  }
  if (state.page === 'assets') {
   return (state.assets || [])
    .map((a) => ({ id: a.id, kind: a.kind, name: a.name, status: 'ready', mediaUrl: A.assetMediaUrl(a.id), posterUrl: a.kind === 'video' ? A.assetPosterUrl(a.id) : null, downloadUrl: A.assetMediaUrl(a.id, true), expiresAt: a.expiresAt, durationSeconds: a.durationSeconds }))
    .filter((a) => (state.filter === 'all' || a.kind === state.filter) && (!state.q || a.name.toLowerCase().includes(state.q.toLowerCase())));
  }
  let list = buildCombinedJobs();
  if (state.page === 'studio') {
   const cutoff = Date.now() - 60 * 60 * 1000;
   list = list.filter((j) => isJobPending(j.status) || Date.parse(j.updatedAt || j.createdAt || '') >= cutoff);
  }
  if (state.page === 'history' && state.historyStatus !== 'all') {
   list = list.filter((j) => {
    if (state.historyStatus === 'processing') return isJobPending(j.status);
    if (state.historyStatus === 'review') return ['submission_unknown', 'failed'].includes(j.status);
    return j.status === state.historyStatus;
   });
  }
  return list.filter((a) => (state.filter === 'all' || a.kind === state.filter) && (!state.q || (a.name + ' ' + (a.model || '')).toLowerCase().includes(state.q.toLowerCase())));
 }

 function renderLibrary() {
  const target = $('#results');
  if (!target) return;
  const home = state.page === 'studio';
  const titles = { studio: tr('recentResults'), assets: tr('assets'), history: tr('history'), drafts: tr('drafts') };
  const subs = {
   drafts: 'Draf tersimpan di server, dapat dibuka kembali kapan saja.',
   assets: 'Pustaka aset aktif · Masa simpan otomatis 72 jam.',
   history: 'Aktivitas tugas video & gambar pada studio.',
  };
  target.innerHTML = `<div class="titleRow"><h2>${esc(titles[state.page] || '')}</h2>${home ? btn('go:assets', '', tr('seeAll') + ' ' + ico('arrow-up-right', 16), 'muted') : ''}</div>
   ${home ? '' : `<p class="sub">${esc(subs[state.page] || '')}</p>`}
   <div class="tools"><div class="filters">${['all', 'video', 'image', ...(state.page === 'assets' ? ['audio'] : [])].map((k) => btn('filter:' + k, '', names[k] || 'Semua', state.filter === k ? 'chosen' : '')).join('')}</div><div class="grow"></div>${home ? `<small>${ico('clock-3', 14)} Hasil 60 menit terakhir</small>` : `<label class="search">${ico('search')}<input id="search" value="${esc(state.q)}" placeholder="Cari judul atau model" aria-label="Cari karya"></label>`}</div>
   ${state.page === 'history' ? `<div class="filters stateFilters">${[['all', 'Semua status'], ['ready', 'Siap'], ['processing', 'Dalam proses'], ['review', 'Perlu diperiksa / Gagal']].map(([id, title]) => btn('status:' + id, '', title, state.historyStatus === id ? 'chosen' : '')).join('')}</div>` : ''}
   <div id="cards"></div>`;
  renderCards();
 }

 function cardHTML(a) {
  const pending = isJobPending(a.status);
  const exp = a.expiresAt ? new Date(a.expiresAt).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const actKey = state.page === 'assets' ? 'assetDetail:' + a.id : state.page === 'drafts' ? 'draftDetail:' + a.id : 'jobDetail:' + a.kind + ':' + a.id;
  return `<article data-key="${esc(a.id)}">
   <button data-act="${esc(actKey)}" class="poster" aria-label="Buka ${esc(a.name)}">
    ${pictureFor(a)}
    <span class="mediaBadge">${ico(kIcon(a.kind), 14)}${esc(names[a.kind] || a.kind)}</span>
    ${pending ? `<div class="loading"><div class="loadingBox"><i class="spinner" aria-hidden="true"></i><span>${esc(progressTextFor(a))}</span></div></div>` : a.kind === 'video' && a.mediaUrl ? `<i class="play">${ico('play', 20)}</i>${a.durationSeconds ? `<time>${Math.round(a.durationSeconds)} dtk</time>` : ''}` : ''}
   </button>
   <div class="caption">
    <button class="cardLabel" data-act="${esc(actKey)}">
     <strong>${esc(a.name)}</strong>
     <small>${esc(pending ? progressTextFor(a) : statusLabel(a.status))}${exp && state.page === 'assets' ? ' · Berakhir ' + esc(exp) : ''}</small>
    </button>
    ${btn(actKey, 'ellipsis', '', 'mini', 'Detail ' + a.name)}
   </div>
  </article>`;
 }

 function renderCards() {
  const el = $('#cards');
  if (!el) return;
  const rows = mediaList();
  el.innerHTML = rows.length
   ? `<div class="cards">${rows.slice(0, state.viewLimit).map(cardHTML).join('')}</div>${rows.length > state.viewLimit ? btn('more', '', 'Tampilkan lagi', 'secondary') : ''}`
   : state.page === 'studio' && !state.q
    ? `<div class="blank">${ico('folder-open', 32)}<h3>Belum ada hasil dalam 60 menit terakhir</h3>${btn('go:assets', 'folder-open', 'Lihat semua aset', 'secondary')}</div>`
    : `<div class="blank">${ico('folder-open', 32)}<h3>${state.q ? 'Tidak ada yang cocok' : state.page === 'drafts' ? 'Belum ada draf' : 'Belum ada data'}</h3>${btn('go:studio', 'plus', 'Buka studio', 'secondary')}</div>`;
 }

 function paint() {
  adjusting = drag = null;
  renderChrome();
  if (!state.session?.authenticated) {
   renderLoginScreen();
   return;
  }
  if (state.page === 'studio') studio();
  else if (state.page === 'admin' && isAdmin() && adminModule) adminModule.renderDashboard(main);
  else {
   main.innerHTML = '<div class="workspace library" id="results"></div>';
   renderLibrary();
  }
 }

 function showModelPicker() {
  const rows = isV() ? (state.videoCatalog.models || []) : (state.imageStatus.modelSpecs || []);
  modal('Pilih model ' + names[state.kind].toLowerCase(),
   `<label class="search">${ico('search')}<input placeholder="Cari model" aria-label="Cari model" id="modelQ"></label>
    <div id="choices">${rows.map((m) => {
     const rdy = isModelReady(m, isV());
     const desc = isV()
      ? `${(m.resolutions || ['720p']).join('/')} · ${m.minDuration}–${m.maxDuration} dtk · ${m.maxImages} gambar${Number.isFinite(m.estimateFlatIdr) ? ' · flat ' + rp(m.estimateFlatIdr) + '/klip' : ''}`
      : `${m.maxReferences} ref · ${Object.keys(A.activeRatiosForImage(m)).length} rasio · mulai ${rp(A.imageMinPriceIdr(m))}`;
     return option('pickModel:' + m.id, modelDisplayName(m), (rdy ? '' : 'Belum aktif · ') + desc, m.id === doc().model, !rdy, 'aperture');
    }).join('')}</div><p id="noChoice" hidden>Model tidak ditemukan.</p>`);
  $('#modelQ')?.focus();
 }

 function showRatios() {
  const d = doc();
  const spec = currentSpec();
  if (!spec) return;
  const ratios = isV() ? (spec.ratioOptions || ['16:9', '9:16', '1:1']) : Object.keys(A.activeRatiosForImage(spec));
  const vidResList = isV() ? (spec.resolutions || ['720p']) : [];
  const activeVidRes = vidResList.includes(d.resolution) ? d.resolution : (vidResList[0] || '720p');
  const sizes = isV() ? [] : (A.activeRatiosForImage(spec)[d.ratio] || []);
  const buttons = ratios.map((r) => {
   const cls = 'ratioGlyph r-' + r.replace(':', '-');
   const hint = isV() ? activeVidRes : (A.activeRatiosForImage(spec)[r].length > 1 ? A.activeRatiosForImage(spec)[r].length + ' ukuran' : A.activeRatiosForImage(spec)[r][0]);
   return btn('ratioSet:' + r, '', `<i class="${cls}"></i>${esc(r)}<small>${esc(hint)}</small>`, r === d.ratio ? 'picked' : '');
  }).join('');
  const resList = isV()
   ? vidResList.map((res) => {
      const rate = spec.estimatePerSecondIdrByResolution?.[res];
      const sub = Number.isFinite(rate) ? rp(rate) + '/dtk' : 'Resolusi video';
      return option('vidResSet:' + res, res, sub, activeVidRes === res, false, 'ratio');
     }).join('')
   : sizes.map((sz) => {
      const p = A.imagePriceIdrFor(spec, sz, (d.refs || []).length);
      return option('resSet:' + sz, sz, rp(p) + ' · ' + (d.refs || []).length + ' referensi', A.defaultSizeForImage(spec, d.ratio, d.size) === sz, false, 'ratio');
     }).join('');
  const hasMultiRes = isV() ? vidResList.length > 1 : sizes.length > 1;
  modal('Rasio & resolusi', `<div class="ratios">${buttons}</div>${hasMultiRes ? '<h3>Resolusi · ' + esc(d.ratio) + '</h3>' + resList : '<p>Resolusi mengikuti model dan rasio terpilih.</p>'}`);
 }

 function showDuration() {
  const spec = currentSpec();
  if (!spec) return;
  const presets = [5, 10, 15, 20, 25, 30, 45].filter((x) => x >= spec.minDuration && x <= spec.maxDuration);
  modal('Durasi video', `<div class="range"><b id="sec">${doc().duration} detik</b><span>${spec.minDuration}–${spec.maxDuration} detik</span></div>
   <input type="range" aria-label="Detik" id="range" min="${spec.minDuration}" max="${spec.maxDuration}" value="${doc().duration}">
   <div class="filters">${presets.map((n) => btn('secs:' + n, '', n + 's')).join('')}</div>
   <p id="cost"></p>${foot('durationOK', 'Terapkan')}`);
  updateRangeDisplay();
 }

 function updateRangeDisplay() {
  const r = $('#range');
  if (!r) return;
  const n = +r.value;
  $('#sec').textContent = n + ' detik';
  const est = localEstimateIdr({ ...doc(), duration: n }, true);
  $('#cost').textContent = 'Estimasi awal: ' + (est !== null ? rp(est) : 'Cek di server');
 }

 function showDirection() {
  state.draftDir = { ...(isV() ? {} : { shot: 'Medium', frame: 'Single', angle: 'Eye level' }), ...(doc().dir || {}) };
  const keys = Object.keys(choices).filter((k) => isV() || !['move', 'pace', 'end'].includes(k));
  modal(isV() ? 'Arahan adegan' : 'Mode profesional',
   `<p>Opsional · Arahan kreatif ditambahkan ke prompt sebelum dikirim ke server.</p>
    <div class="pair">${keys.map((k) => `<label>${dirLabels[k]}<select data-dir="${k}"><option value="">Ikuti prompt</option>${choices[k].map((v) => `<option ${state.draftDir[k] === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`).join('')}
    ${isV() ? `<label>Bahasa prompt<select id="language"><option value="id">Indonesia</option><option value="en" ${doc().lang === 'en' ? 'selected' : ''}>Inggris</option></select></label>` : ''}</div>
    <h3>Pratinjau prompt</h3><p class="warn" id="hints">${esc(directionHints({ ...doc(), dir: state.draftDir }))}</p>
    <pre id="compiled">${esc(compiled({ ...doc(), dir: state.draftDir }) || 'Tambahkan arahan untuk melihat pratinjau.')}</pre>
    ${btn('copyPrompt', 'text', 'Salin prompt terstruktur', 'secondary')}
    ${foot('dirOK', 'Terapkan arahan')}`, true);
 }

 async function copyStructuredPrompt() {
  const value = compiled({ ...doc(), dir: state.draftDir });
  if (!value) return toast('Tulis prompt terlebih dahulu.');
  const button = $('[data-act="copyPrompt"]');
  try {
   await navigator.clipboard.writeText(value);
   if (button) button.textContent = 'Tersalin';
  } catch {
   const el = $('#compiled');
   if (el) {
    const range = document.createRange();
    range.selectNodeContents(el);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
   }
   if (button) button.textContent = 'Tekan Ctrl+C untuk menyalin';
  }
 }

 function showAttach() {
  const usedIds = new Set((doc().refs || []).map((r) => r.id));
  const candidates = (state.assets || []).filter((a) => !usedIds.has(a.id) && (isV() || a.kind === 'image'));
  modal('Tambah referensi',
   `<button data-act="upload" class="drop">${ico('cloud-upload', 30)}<strong>Pilih file dari perangkat</strong><small>${isV() ? 'JPG, PNG · MP4, MOV · MP3, WAV, M4A (WebP ditolak)' : 'JPG, PNG atau WebP (dikonversi PNG)'}</small></button>
    ${btn('limits', 'info', 'Info Lampiran', 'muted')}<h3>Dari Aset Server</h3>
    <label class="search">${ico('search')}<input id="assetQ" placeholder="Cari nama media"></label>
    <div id="choices" class="picker">${candidates.map((a) => btn('addAsset:' + a.id, '', `<div>${pictureFor({ kind: a.kind, mediaUrl: a.kind === 'image' ? A.assetMediaUrl(a.id) : null, posterUrl: a.kind === 'video' ? A.assetPosterUrl(a.id) : null, name: a.name })}${ico(kIcon(a.kind), 14)}</div><small>${esc(a.name)}</small>`)).join('')}</div>
    <p id="noChoice" ${candidates.length ? 'hidden' : ''}>Tidak ada aset yang cocok.</p>`, true);
 }

 async function handleUploadFiles(fileList) {
  if (state.busy || !fileList?.length) return;
  state.busy = true;
  close();
  updateForm();
  const spec = currentSpec();
  let okCount = 0;
  const errs = [];
  for (const file of fileList) {
   try {
    const prep = await A.prepareLocalFileForUpload(file, isV(), spec, doc().refs);
    const res = isV()
     ? await A.uploadVideoAsset(prep.blob, prep.name, prep.kind, doc().model)
     : await A.importImageAsset(prep.blob, prep.name);
    const asset = res.asset;
    if (asset) {
     state.assets.unshift(asset);
     const refErr = A.checkRefs(spec, isV(), doc().refs.concat(asset));
     if (refErr) throw new Error(refErr);
     doc().refs.push(asset);
     if (isV()) doc().mode = 'reference';
     okCount++;
    }
   } catch (e) {
    errs.push(e.message || e.code || 'Upload gagal');
   }
  }
  state.busy = false;
  state.notice = errs.length ? (errs.length + ' ditolak · ' + errs[0]) : (okCount + ' referensi diunggah ke server.');
  paint();
  toast(state.notice);
 }

 async function requestQuoteAndConfirm() {
  const err = problem();
  if (err) return toast(err);
  const d = doc();
  const spec = currentSpec();
  const promptText = compiled(d);
  const input = A.buildPayload(d, isV(), promptText, spec);
  state.busy = true;
  updateForm();
  try {
   const res = isV() ? await A.previewVideo(input) : await A.quoteImage(input);
   if (!res.budgetSufficient) {
    toast('Anggaran server tidak cukup untuk konfigurasi ini.');
    return;
   }
   const idempotencyKey = A.randomHex(16);
   state.activeQuote = { isVideo: isV(), input, res, idempotencyKey };
   const amountIdr = res.amountIdr ?? res.estimate ?? res.idr ?? res.quote;
   const expiresText = res.expiresAt ? new Date(res.expiresAt).toLocaleTimeString('id-ID') : '5 menit';
   modal('Konfirmasi biaya server',
    `<div class="notice">Harga final dihitung & dikunci server. 1 klik = 1 tugas (proteksi anti-double aktif).</div>
     ${row('Model', modelDisplayName(spec))}
     ${row('Format', d.ratio + ' · ' + (isV() ? input.resolution : input.size))}
     ${isV() ? row('Durasi', input.duration + ' detik') : ''}
     ${row('Referensi', String(d.refs.length) + ' lampiran')}
     ${res.referenceVideoSeconds ? row('Tambahan video referensi', Number(res.referenceVideoSeconds).toFixed(2) + ' detik') : ''}
     ${row('Biaya server', rp(amountIdr))}
     ${row('Berlaku hingga', expiresText)}
     <pre>${esc(input.prompt)}</pre>
     <p class="submitHint" id="submitHint" hidden>Sedang mengirim ke server, mohon tunggu dan jangan tutup halaman…</p>
     ${foot('confirmSubmit', 'Konfirmasi & Generate')}`);
  } catch (e) {
   toast('Gagal cek harga: ' + friendlyError(e.code, e.message));
  } finally {
   state.busy = false;
   updateForm();
  }
 }

 async function executeConfirmedSubmit() {
  if (!state.activeQuote || state.busy) return;
  const q = state.activeQuote;
  const submitBtn = $('[data-act="confirmSubmit"]');
  const closeBtns = [...dlg.querySelectorAll('[data-act="close"]')];
  const hintEl = $('#submitHint');
  if (submitBtn) {
   submitBtn.disabled = true;
   submitBtn.innerHTML = '<i class="spinner" aria-hidden="true"></i> Mengirim ke server…';
  }
  closeBtns.forEach((b) => { b.disabled = true; });
  if (hintEl) hintEl.hidden = false;
  state.busy = true;
  try {
   if (q.isVideo) {
    await A.submitVideo({
     input: q.input,
     quoteId: q.res.quoteId,
     idempotencyKey: q.idempotencyKey,
     expectedQuote: q.res.estimate ?? q.res.quote,
     expectedRequestHash: q.res.requestHash,
    });
   } else {
    await A.generateImage({
     input: q.input,
     quoteId: q.res.quoteId,
     idempotencyKey: q.idempotencyKey,
     expectedPriceIdr: q.res.idr ?? q.res.amountIdr,
    });
   }
   state.activeQuote = null;
   state.busy = false;
   close();
   await refreshCoreData({ includeAdmin: false });
   paint();
   toast(q.isVideo ? 'Tugas video masuk antrean server.' : 'Tugas gambar masuk proses server.');
  } catch (e) {
   state.busy = false;
   toast('Pengiriman ditolak: ' + friendlyError(e.code, e.message));
   if (submitBtn) {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Konfirmasi & Generate';
   }
   closeBtns.forEach((b) => { b.disabled = false; });
   if (hintEl) hintEl.hidden = true;
  }
 }

 async function showAssetDetail(id) {
  const asset = state.assets.find((a) => a.id === id);
  if (!asset) return;
  let genDetail = null;
  if (asset.hasGenerationDetail) genDetail = await A.getAssetDetail(id).catch(() => null);
  const url = A.assetMediaUrl(id);
  const dl = A.assetMediaUrl(id, true);
  const media = asset.kind === 'image'
   ? `<img src="${esc(url)}" alt="${esc(asset.name)}">`
   : asset.kind === 'video'
    ? `<video controls preload="metadata" poster="${esc(A.assetPosterUrl(id))}" src="${esc(url)}"></video>`
    : `<${asset.kind} controls preload="metadata" src="${esc(url)}"></${asset.kind}>`;
  modal('Detail Aset', `<div class="detail">
   <div><div class="stage">${media}</div><a class="secondary" href="${esc(dl)}" download="${esc(asset.name)}">${ico('download')} Unduh berkas</a></div>
   <div><h3>${esc(asset.name)}</h3>${row('Jenis', asset.mime)}${row('Ukuran', (asset.bytes / A.MiB).toFixed(2) + ' MiB')}
    ${asset.durationSeconds ? row('Durasi', Number(asset.durationSeconds).toFixed(2) + ' dtk') : ''}
    ${asset.expiresAt ? row('Berakhir', new Date(asset.expiresAt).toLocaleString('id-ID')) : ''}
    ${genDetail ? `<pre>${esc(genDetail.prompt)}</pre>` : ''}
    <div class="wrap">${btn('useAsset:' + id, 'plus', 'Jadikan referensi', 'primary')}${btn('delAssetConfirm:' + id, 'x', 'Hapus permanen', 'secondary')}</div>
   </div></div>`, true);
 }

 function showJobDetail(kindArg, id) {
  const job = buildCombinedJobs().find((j) => j.kind === kindArg && j.id === id);
  if (!job) return;
  const pending = isJobPending(job.status);
  const canCheckVideo = job.kind === 'video' && ['submitted', 'queued', 'running', 'download_pending'].includes(job.status);
  const canAttachVideo = job.kind === 'video' && job.status === 'ready' && !job.assetId;
  const adminExtra = isAdmin() && adminModule?.renderJobAdminRows ? adminModule.renderJobAdminRows(job.raw) : '';
  const media = job.mediaUrl
   ? (job.kind === 'video' ? `<video controls preload="metadata" poster="${esc(job.posterUrl || '')}" src="${esc(job.mediaUrl)}"></video>` : `<img src="${esc(job.mediaUrl)}" alt="${esc(job.name)}">`)
   : pending
    ? `<div class="posterFallback"><div class="loadingBox"><i class="spinner" aria-hidden="true"></i><span>${esc(progressTextFor(job))}</span></div></div>`
    : `<div class="posterFallback">${esc(statusLabel(job.status))}</div>`;
  modal('Detail Tugas', `<div class="detail">
   <div><div class="stage">${media}</div>${job.downloadUrl ? `<a class="secondary" href="${esc(job.downloadUrl)}" download>${ico('download')} Unduh hasil</a>` : ''}</div>
   <div><h3>${esc(job.name)}</h3>${pill(pending ? progressTextFor(job) : statusLabel(job.status), job.status === 'ready' ? 'green' : ['submission_unknown', 'failed'].includes(job.status) ? 'amber' : '')}
    ${row('ID Tugas', job.id)}
    ${row('Model', job.model || '—')}
    ${pending ? row('Progres', progressTextFor(job)) : ''}
    ${job.errorCode ? row('Keterangan', friendlyError(job.errorCode)) : ''}
    ${adminExtra}
    ${job.status === 'submission_unknown' ? '<p class="warn">Status kirim belum pasti. Jangan kirim ulang.</p>' : ''}
    <div class="wrap">
     ${canCheckVideo ? btn('checkJob:' + job.id, 'history', 'Cek status sekarang', 'secondary') : ''}
     ${canAttachVideo ? btn('attachJob:' + job.id, 'folder-open', 'Simpan ke Aset', 'secondary') : ''}
     ${job.assetId ? btn('useAsset:' + job.assetId, 'plus', 'Jadikan referensi', 'primary') : ''}
    </div>
   </div></div>`, true);
 }

 function showReferenceAdjust(i) {
  const d = doc();
  const strip = $('.refs');
  if (!adjusting || !strip) return;
  const tags = A.orderTags(d.refs);
  adjusting.index = i;
  $('#refName').textContent = d.refs[i]?.name || '';
  $('#refTag').textContent = tags[i] || '';
  $('#refPos').value = i + 1;
  $('[for="refPos"]').textContent = (i + 1) + ' / ' + tags.length;
  $('[for="refSize"]').textContent = $('#refSize').value + ' px';
 }

 function toggleAdjustRefs() {
  const d = doc();
  const toggle = $('[data-act="sort"]');
  if (adjusting) {
   adjusting = drag = null;
   $('#refGroup')?.classList.remove('adjusting');
   $('#refAdjust').hidden = true;
   toggle.setAttribute('aria-expanded', 'false');
   toggle.innerHTML = ico('settings-2') + 'Atur';
   return;
  }
  adjusting = { refs: d.refs.slice(), size: +$('#refSize').value, index: 0 };
  $('#refGroup')?.classList.add('adjusting');
  $('#refAdjust').hidden = false;
  toggle.setAttribute('aria-expanded', 'true');
  toggle.innerHTML = ico('check') + 'Selesai';
  showReferenceAdjust(0);
 }

 function moveTile(to) {
  const from = drag?.started ? drag.index : adjusting?.index;
  if (!Number.isInteger(from)) return;
  const d = doc();
  if (!A.moveReference(d, from, to)) return;
  paint();
  const moved = document.querySelectorAll('.refTile')[to];
  if (moved) M?.animateSpring(moved, { x: (from - to) * 28, scale: 0.94 }, { x: 0, scale: 1 }, { duration: 280 });
  if (adjusting) { toggleAdjustRefs(); showReferenceAdjust(to); }
 }

 async function handleAction(act) {
  const [action, arg = ''] = act.split(/:(.*)/s);
  const d = doc();
  const spec = currentSpec();

  if (isAdmin() && adminModule && await adminModule.handleAdminAction(action, arg, main)) return;

  switch (action) {
   case 'close': if (!state.busy) close(); return;
   case 'checkJob': {
    try {
     await A.checkVideoJob(arg);
     await refreshCoreData({ includeAdmin: isAdmin() });
     syncLiveIndicators();
     showJobDetail('video', arg);
     toast('Status tugas diperbarui.');
    } catch (e) {
     toast('Gagal cek status: ' + friendlyError(e.code, e.message));
    }
    return;
   }
   case 'attachJob': {
    try {
     await A.attachVideoJob(arg);
     await refreshCoreData({ includeAdmin: isAdmin() });
     showJobDetail('video', arg);
     toast('Hasil disimpan ke Aset.');
    } catch (e) {
     toast('Gagal simpan ke Aset: ' + friendlyError(e.code, e.message));
    }
    return;
   }
   case 'copyPrompt': await copyStructuredPrompt(); return;
   case 'loginTab': state.loginTab = arg; renderLoginScreen(); return;
   case 'eye': {
    const pass = $('#loginPass');
    if (!pass) return;
    const vis = pass.type === 'password';
    pass.type = vis ? 'text' : 'password';
    const slash = document.querySelector('.eyeSlash');
    if (slash) slash.classList.toggle('off', !vis);
    return;
   }
   case 'go':
    if (arg === 'admin' && !isAdmin()) return;
    M?.capture('rail', '#rail .navItem.current');
    state.page = arg;
    state.filter = 'all';
    state.historyStatus = 'all';
    state.q = '';
    state.viewLimit = 12;
    close();
    if (arg === 'admin') await refreshCoreData({ includeAdmin: true });
    paint();
    M?.slideEnter(main.firstElementChild, { y: 12, duration: 280 });
    M?.stagger('#cards article', main);
    window.scrollTo(0, 0);
    return;
   case 'kind': {
    const dir = arg === 'image' ? 14 : -14;
    M?.capture('switch', '.switch button.active', main);
    state.kind = arg;
    state.notice = '';
    ensureValidDefaults();
    paint();
    M?.playFlip('switch', '.switch button.active', main);
    M?.slideEnter($('#box'), { x: dir, y: 0, duration: 260 });
    return;
   }
   case 'section':
    if (!isAdmin()) return;
    M?.capture('opsNav', '.opsNav .selected', main);
    state.adminTab = arg;
    await refreshCoreData({ includeAdmin: true });
    if (adminModule) adminModule.renderDashboard(main);
    M?.playFlip('opsNav', '.opsNav .selected', main);
    M?.slideEnter($('.opsBody'), { y: 8, duration: 250 });
    window.scrollTo(0, 0);
    return;
   case 'refreshAll':
    await refreshCoreData({ includeAdmin: isAdmin() });
    paint();
    toast('Data server diperbarui.');
    return;
   case 'account':
    modal('Akun Aktif',
     row('Peran', isAdmin() ? 'Admin Tim' : 'User')
     + row('Identitas', state.session?.displayName || state.session?.username || 'Admin')
     + `<div class="foot">${btn('close', '', 'Tutup', 'secondary')}${btn('logout', '', tr('logout'), 'primary')}</div>`);
    return;
   case 'logout':
    await A.logout().catch(() => {});
    adminModule = null;
    state.session = await A.getSession().catch(() => ({ authenticated: false }));
    close();
    paint();
    return;
   case 'fund':
    modal('Anggaran Tersedia',
     row('Model aktif', modelDisplayName(spec))
     + row('Sisa anggaran', rp(availableBudgetIdrFor(spec, isV())))
     + (isAdmin() ? '<div class="foot">' + btn('go:admin', 'sliders-horizontal', 'Kelola di Admin', 'secondary') + '</div>' : ''));
    return;
   case 'model': showModelPicker(); return;
   case 'pickModel':
    d.model = arg;
    ensureValidDefaults();
    state.notice = '';
    close(); paint(); return;
   case 'ratio': showRatios(); return;
   case 'ratioSet':
    d.ratio = arg;
    if (!isV()) {
     d.size = A.defaultSizeForImage(spec, arg, d.size);
     if ((A.activeRatiosForImage(spec)[arg] || []).length > 1) { paint(); showRatios(); return; }
    } else if ((spec?.resolutions || []).length > 1) {
     paint(); showRatios(); return;
    }
    close(); paint(); return;
   case 'vidResSet': d.resolution = arg; close(); paint(); return;
   case 'resSet': d.size = arg; close(); paint(); return;
   case 'duration': showDuration(); return;
   case 'secs': { const r = $('#range'); if (r) { r.value = arg; updateRangeDisplay(); } return; }
   case 'durationOK': { const r = $('#range'); if (r) d.duration = +r.value; close(); paint(); return; }
   case 'mode':
    modal('Mode video', option('modeSet:text_to_video', 'Teks ke Video', 'Hanya deskripsi adegan', d.mode === 'text_to_video', false, 'align-left')
     + option('modeSet:reference', spec?.frameOnly ? 'Frame Awal / Akhir' : 'Multimodal Reference', spec?.frameOnly ? '1 gambar Frame Awal atau 2 gambar Frame Awal + Akhir' : 'Gambar, video, dan audio identitas', d.mode === 'reference', false, 'images'));
    return;
   case 'modeSet':
    if (d.refs.length && arg === 'text_to_video') {
     modal('Lepas referensi?', '<p>Mode teks tidak memakai lampiran. Media tetap ada di Aset.</p>' + foot('clearRefs', 'Lepas dan beralih'));
     return;
    }
    d.mode = arg; close(); paint(); return;
   case 'clearRefs':
    d.prompt = A.remap(d.prompt, d.refs, []);
    d.refs = [];
    d.mode = 'text_to_video';
    close(); paint(); return;
   case 'direction': showDirection(); return;
   case 'dirOK':
    d.dir = { ...state.draftDir };
    if ($('#language')) d.lang = $('#language').value;
    close(); paint(); return;
   case 'attach': showAttach(); return;
   case 'upload':
    fileInput.accept = isV()
     ? (spec?.maxVideos === 0 && spec?.maxAudios === 0 ? '.jpg,.jpeg,.png' : '.jpg,.jpeg,.png,.mp4,.mov,.wav,.mp3,.m4a')
     : '.jpg,.jpeg,.png,.webp';
    fileInput.value = '';
    fileInput.click();
    return;
   case 'addAsset': {
    const asset = state.assets.find((a) => a.id === arg);
    if (!asset) return;
    if (d.refs.some((r) => r.id === asset.id)) return toast('Aset sudah ada di referensi.');
    const err = A.checkRefs(spec, isV(), d.refs.concat(asset));
    if (err) return toast(err);
    d.refs.push(asset);
    if (isV()) d.mode = 'reference';
    close(); paint(); return;
   }
   case 'remove': {
    const i = Number(arg);
    const old = d.refs.slice();
    d.refs.splice(i, 1);
    d.prompt = A.remap(d.prompt, old, d.refs);
    paint(); return;
   }
   case 'mention': {
    if (!d.refs.length) return showAttach();
    const tags = A.orderTags(d.refs);
    modal('Sisipkan tag', '<p>Pilih tag untuk menyisipkan referensi ke prompt.</p>' + d.refs.map((a, i) =>
     `<div class="sort"><span class="grow">${esc(a.name)}<br>${btn('tag:' + i, '', tags[i], 'text')}</span></div>`).join(''));
    return;
   }
   case 'tag': {
    const i = Number(arg);
    if (adjusting && !dlg.open) { showReferenceAdjust(i); return; }
    const pos = Math.min(state.cursor, d.prompt.length);
    const tail = d.prompt.length - pos;
    d.prompt = d.prompt.slice(0, pos).replace(/@$/, '') + A.orderTags(d.refs)[i] + ' ' + d.prompt.slice(pos);
    state.cursor = d.prompt.length - tail;
    close(); paint();
    const field = $('#prompt');
    if (field) { field.focus(); field.setSelectionRange(state.cursor, state.cursor); }
    return;
   }
   case 'sort': toggleAdjustRefs(); return;
   case 'undoRefs':
    if (!adjusting) return;
    d.prompt = A.remap(d.prompt, d.refs, adjusting.refs);
    d.refs = adjusting.refs.slice();
    refSizes.set(d, adjusting.size);
    paint(); return;
   case 'expand':
    modal('Editor prompt', `<textarea id="largePrompt" aria-label="Editor prompt">${esc(d.prompt)}</textarea>${foot('saveText', 'Terapkan')}`, true);
    $('#largePrompt')?.focus();
    return;
   case 'saveText': {
    const rawText = $('#largePrompt')?.value ?? d.prompt;
    const normalizedText = A.normalizePromptTags(rawText);
    d.prompt = normalizedText;
    close(); paint();
    if (normalizedText !== rawText) toast('Tag @ referensi otomatis disesuaikan ke format studio.');
    return;
   }
   case 'limits':
    if (!spec) return;
    modal('Info Lampiran',
     `<div class="notice">${esc(modelDisplayName(spec))}</div>`
     + row('Batas prompt', (spec.promptMaxChars || 15000).toLocaleString('id-ID') + ' karakter')
     + row('Gambar', (isV() ? 'JPG, PNG · maks 10 MiB' : 'JPG, PNG, WebP · maks ' + Math.round((spec.maxSingleReferenceBytes || 10485760) / A.MiB) + ' MiB'))
     + row('Maks. gambar', String(spec.maxImages ?? spec.maxReferences ?? 10))
     + (isV() ? row('Video', `MP4, MOV · maks 15 MiB · ${spec.minReferenceClipSeconds ?? 2}–${spec.maxReferenceClipSeconds ?? spec.maxDuration ?? 30} dtk`) : '')
     + (isV() ? row('Maks. video / audio', `${spec.maxVideos ?? 10} video · ${spec.maxAudios ?? 10} audio`) : '')
     + (spec.maxTotalReferences ? row('Maks. total item', String(spec.maxTotalReferences)) : ''));
    return;
   case 'price':
    modal('Info Harga',
     row('Model', modelDisplayName(spec))
     + row('Estimasi awal', rp(localEstimateIdr()))
     + row('Sisa anggaran', rp(availableBudgetIdrFor(spec, isV())))
     + '<p>Harga final selalu diverifikasi & dikunci server saat klik tombol Buat.</p>');
    return;
   case 'inspect':
    modal('Periksa draf',
     row('Model', modelDisplayName(spec))
     + row('Panjang prompt', [...compiled()].length.toLocaleString('id-ID') + ' karakter')
     + `<pre>${esc(compiled() || 'Belum ada prompt.')}</pre><div class="notice">${esc(problem() || 'Lolos validasi lokal. Siap cek harga server.')}</div>`);
    return;
   case 'review': await requestQuoteAndConfirm(); return;
   case 'confirmSubmit': await executeConfirmedSubmit(); return;
   case 'save': {
    const title = String(d.prompt || '').trim().slice(0, 60) || ('Draf ' + names[state.kind]);
    await A.createDraft({ studio: state.kind, title, model: d.model, config: { ...d, refs: d.refs.map((r) => r.id) } });
    await refreshCoreData({ includeAdmin: false });
    toast('Draf tersimpan di server.');
    return;
   }
   case 'filter':
    M?.capture('filter', '.filters:not(.stateFilters) .chosen', main);
    state.filter = arg;
    state.viewLimit = 12;
    renderLibrary();
    M?.playFlip('filter', '.filters:not(.stateFilters) .chosen', main, { iconBounce: false });
    M?.stagger('#cards article', main, { y: 8 });
    return;
   case 'status':
    M?.capture('status', '.stateFilters .chosen', main);
    state.historyStatus = arg;
    state.viewLimit = 12;
    renderLibrary();
    M?.playFlip('status', '.stateFilters .chosen', main, { iconBounce: false });
    M?.stagger('#cards article', main, { y: 8 });
    return;
   case 'more': state.viewLimit += 12; renderCards(); return;
   case 'assetDetail': await showAssetDetail(arg); return;
   case 'jobDetail': { const [k, id] = arg.split(':'); showJobDetail(k, id); return; }
   case 'draftDetail': {
    const dr = state.drafts.find((x) => x.id === arg);
    if (!dr) return;
    modal('Detail Draf', row('Judul', dr.title) + row('Studio', names[dr.studio] || dr.studio) + row('Model', dr.model)
     + `<pre>${esc(dr.config?.prompt || '')}</pre><div class="wrap">${btn('loadDraft:' + dr.id, 'pencil-line', 'Buka di Studio', 'primary')}${btn('delDraft:' + dr.id, 'x', 'Hapus draf', 'secondary')}</div>`);
    return;
   }
   case 'loadDraft': {
    const dr = state.drafts.find((x) => x.id === arg);
    if (!dr) return;
    state.kind = dr.studio;
    const refs = (dr.config?.refs || []).map((id) => state.assets.find((a) => a.id === id)).filter(Boolean);
    state.docs[state.kind] = { ...state.docs[state.kind], ...(dr.config || {}), model: dr.model, refs };
    state.page = 'studio';
    ensureValidDefaults();
    close(); paint(); return;
   }
   case 'delDraft':
    await A.deleteDraft(arg);
    await refreshCoreData({ includeAdmin: false });
    close(); paint(); toast('Draf dihapus.'); return;
   case 'useAsset': {
    const asset = state.assets.find((a) => a.id === arg);
    if (!asset) return;
    if (asset.kind !== 'image') state.kind = 'video';
    const target = doc();
    const targetSpec = currentSpec();
    if (!target.refs.some((r) => r.id === asset.id)) {
     const err = A.checkRefs(targetSpec, isV(), target.refs.concat(asset));
     if (err) { close(); return toast(err); }
     target.refs.push(asset);
     if (isV()) target.mode = 'reference';
    }
    state.page = 'studio';
    close(); paint(); toast('Referensi ditambahkan ke Studio.'); return;
   }
   case 'delAssetConfirm':
    modal('Hapus permanen?', '<p>Aset ini akan dihapus dari server.</p>' + foot('delAsset:' + arg, 'Hapus permanen'));
    return;
   case 'delAsset':
    await A.deleteAsset(arg);
    await refreshCoreData({ includeAdmin: false });
    close(); paint(); toast('Aset dihapus dari server.'); return;
   case 'help':
    modal('Panduan Studio', '<p>Pilih Studio Video atau Studio Gambar, tulis prompt, tambahkan referensi, lalu klik tombol Buat untuk memeriksa harga final di server sebelum mengirim 1 tugas.</p><p>Setiap pengiriman dilindungi kunci idempotency persisten di server untuk mencegah tugas ganda.</p>');
    return;
   default: return;
  }
 }

 document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b && !b.disabled) {
   handleAction(b.dataset.act).catch((err) => toast(err.code || err.message || 'Terjadi kesalahan.'));
  }
 });

 document.addEventListener('change', (e) => {
  if (e.target.id === 'langSwitch') {
   state.lang = e.target.value === 'en' ? 'en' : 'id';
   localStorage.setItem('ds_v14_lang', state.lang);
   paint();
  }
 });

 fileInput.addEventListener('change', () => {
  handleUploadFiles(fileInput.files);
 });

 document.addEventListener('paste', (e) => {
  const x = e.target;
  if (x?.id !== 'prompt') return;
  setTimeout(() => {
   const current = x.value;
   const normalized = A.normalizePromptTags(current);
   if (normalized === current) return;
   const pos = Math.min(x.selectionStart ?? normalized.length, normalized.length);
   x.value = normalized;
   doc().prompt = normalized;
   state.cursor = pos;
   try { x.setSelectionRange(pos, pos); } catch {}
   updateForm();
   toast('Tag @ referensi otomatis disesuaikan ke format studio.');
  }, 0);
 });

 document.addEventListener('input', (e) => {
  const x = e.target;
  if (x.id === 'prompt') {
   doc().prompt = x.value;
   state.cursor = x.selectionStart;
   state.notice = '';
   updateForm();
   if (e.data === '@' && doc().refs.length) handleAction('mention');
  }
  if (x.id === 'search') { state.q = x.value; renderCards(); }
  if (x.id === 'range') updateRangeDisplay();
  if (x.id === 'refPos') moveTile(+x.value - 1);
  if (x.id === 'refSize') {
   refSizes.set(doc(), +x.value);
   $('#refGroup')?.style.setProperty('--tile', x.value + 'px');
   if (adjusting) showReferenceAdjust(adjusting.index);
  }
  if (x.id === 'modelQ' || x.id === 'assetQ') {
   const list = [...($('#choices')?.children || [])];
   for (const item of list) item.hidden = !item.textContent.toLowerCase().includes(x.value.toLowerCase());
   const no = $('#noChoice');
   if (no) no.hidden = list.some((item) => !item.hidden);
  }
  if (x.id === 'catalogSearch') {
   const list = [...($('#specs')?.children || [])];
   for (const item of list) item.hidden = !item.textContent.toLowerCase().includes(x.value.toLowerCase());
   const no = $('#noSpecs');
   if (no) no.hidden = list.some((item) => !item.hidden);
  }
  if (x.dataset?.dir) {
   state.draftDir[x.dataset.dir] = x.value;
   $('#hints').textContent = directionHints({ ...doc(), dir: state.draftDir });
   $('#compiled').textContent = compiled({ ...doc(), dir: state.draftDir });
  }
 });

 document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = e.target.id;
  try {
   if (id === 'loginForm') {
    const multi = Boolean(state.session?.multiUserEnabled);
    const isAdminLogin = !multi || state.loginTab === 'admin';
    const pass = $('#loginPass').value;
    const payload = isAdminLogin
     ? { token: pass }
     : { mode: 'user', identifier: $('#loginIdentifier').value.trim(), password: pass };
    await A.login(payload);
    state.session = await A.getSession();
    state.page = 'studio';
    await refreshCoreData({ includeAdmin: isAdmin() });
    paint();
    return;
   }
   if (isAdmin() && adminModule && await adminModule.handleAdminSubmit(e.target, main)) return;
  } catch (err) {
   const errBox = $('#loginErr');
   if (id === 'loginForm' && errBox) errBox.textContent = err.code || err.message || 'Login gagal.';
   else toast(err.code || err.message || 'Operasi gagal.');
  }
 });

 // Direct pointer drag-and-drop reordering on reference tiles (tap still inserts tag)
 main.addEventListener('pointerdown', (e) => {
  const tile = e.target.closest('.refTile');
  if (!tile || e.target.closest('.remove') || !e.isPrimary || e.button !== 0 || doc().refs.length < 2 || state.busy) return;
  const strip = tile.parentElement;
  const tiles = [...strip.querySelectorAll('.refTile')];
  const index = tiles.indexOf(tile);
  if (index < 0) return;
  const rect = tile.getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(strip).columnGap || getComputedStyle(strip).gap || '10') || 10;
  drag = { strip, tile, id: e.pointerId, start: e.clientX, x: e.clientX, started: false, index, step: rect.width + gap };
 });

 window.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.start;
  if (!drag.started && Math.abs(dx) < 8) return;
  if (!drag.started) {
   drag.started = true;
   drag.tile.setPointerCapture?.(drag.id);
   drag.tile.classList.add('dragging');
  }
  e.preventDefault();
  drag.x = e.clientX;
  const shift = Math.round((e.clientX - drag.start) / Math.max(24, drag.step));
  const nextIndex = Math.max(0, Math.min(doc().refs.length - 1, drag.index + shift));
  drag.tile.style.transform = `translateX(${e.clientX - drag.start}px)`;
  if (nextIndex !== drag.index) {
   if (A.moveReference(doc(), drag.index, nextIndex)) {
    drag.index = nextIndex;
    drag.start = e.clientX;
    drag.tile.style.transform = '';
    const field = $('#prompt');
    if (field && field.value !== doc().prompt) field.value = doc().prompt;
   }
  }
 });

 function finishTileDrag(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const wasStarted = drag.started;
  drag.tile.classList.remove('dragging');
  drag.tile.style.transform = '';
  drag = null;
  if (wasStarted) {
   paint();
  }
 }
 window.addEventListener('pointerup', finishTileDrag);
 window.addEventListener('pointercancel', finishTileDrag);
 document.addEventListener('error', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.dataset.posterFallback) return;
  const kind = img.dataset.posterFallback;
  const box = document.createElement('div');
  box.className = 'posterFallback';
  box.innerHTML = ico(kIcon(kind), 32);
  img.replaceWith(box);
 }, true);

 async function boot() {
  try {
   state.session = await A.getSession();
   if (state.session?.authenticated) {
    await refreshCoreData({ includeAdmin: isAdmin() });
   }
  } catch {
   state.session = { authenticated: false };
  }
  paint();
 }
 boot();
})();
