'use strict';
/**
 * Dramasaku Studio V1.4 Live Backend Adapter (User + Admin shared core).
 * - Strictly provider-blind: zero upstream provider names, technical model IDs, or foreign currency units.
 * - Handles CSRF header, binary asset uploads, full image size IDs (no `ratio` in image payload),
 *   dynamic per-reference-count Rupiah tariffs, per-model maxSingleReferenceBytes, persistent quoteId,
 *   and cryptographic idempotencyKey per submission.
 */
(function () {
 const MiB = 1048576;
 const STRICT_VIDEO_UPLOAD_BYTES = 15 * MiB;
 let csrfToken = null;
 const apiTrace = [];

 function recordTrace(method, path, status) {
  apiTrace.unshift({ cmd: method + ' ' + path, status, time: new Date().toLocaleTimeString('id-ID') });
  if (apiTrace.length > 60) apiTrace.pop();
 }

 function randomHex(bytes = 16) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => b.toString(16).padStart(2, '0')).join('');
 }

 async function request(path, { method = 'GET', json, binary, headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (csrfToken && method !== 'GET' && method !== 'HEAD') {
   reqHeaders['x-dramasaku-csrf'] = csrfToken;
  }
  let body;
  if (json !== undefined) {
   reqHeaders['content-type'] = 'application/json';
   body = JSON.stringify(json);
  } else if (binary !== undefined) {
   reqHeaders['content-type'] = 'application/octet-stream';
   body = binary;
  }
  const res = await fetch(path, { method, credentials: 'same-origin', headers: reqHeaders, body });
  recordTrace(method, path, res.status);
  let data = null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
   data = await res.json().catch(() => null);
  }
  if (!res.ok) {
   const err = new Error(data?.error || ('HTTP_' + res.status));
   err.code = data?.error || ('HTTP_' + res.status);
   err.status = res.status;
   err.data = data;
   throw err;
  }
  return data;
 }

 const REF_TAG_RE = /(?<![\w@])@(image|img|pic|picture|gambar|foto|图片|video|vid|clip|视频|audio|aud|sound|suara|音频)(?:[ \t_-]|#)*(\d+)(?!\w)/giu;
 const TAG_KIND_ALIAS = Object.freeze({
  image: 'image', img: 'image', pic: 'image', picture: 'image', gambar: 'image', foto: 'image', '图片': 'image',
  video: 'video', vid: 'video', clip: 'video', '视频': 'video',
  audio: 'audio', aud: 'audio', sound: 'audio', suara: 'audio', '音频': 'audio',
 });

 function canonicalTagKind(raw) {
  return TAG_KIND_ALIAS[String(raw || '').toLowerCase()] || null;
 }

 function normalizePromptTags(prompt) {
  return String(prompt || '').replace(REF_TAG_RE, (full, rawKind, rawNum) => {
   const kind = canonicalTagKind(rawKind);
   const num = Number(rawNum);
   if (!kind || !Number.isInteger(num) || num < 1) return full;
   return '@' + kind + num;
  });
 }

 function extractPromptTags(prompt) {
  const out = [];
  const text = String(prompt || '');
  for (const m of text.matchAll(REF_TAG_RE)) {
   const kind = canonicalTagKind(m[1]);
   const num = Number(m[2]);
   if (!kind) continue;
   out.push({ raw: m[0], kind, index: num, canonical: num >= 1 ? ('@' + kind + num) : m[0] });
  }
  return out;
 }

 function orderTags(refs) {
  const n = { audio: 0, video: 0, image: 0 };
  return (refs || []).map((a) => '@' + a.kind + (++n[a.kind]));
 }

 function remap(prompt, before, after) {
  const next = orderTags(after);
  const ids = new Map(after.map((x, i) => [x.id, next[i]]));
  const change = new Map(orderTags(before).map((k, i) => [k, ids.get(before[i].id) || '[referensi terlepas]']));
  return String(prompt || '').replace(REF_TAG_RE, (full, rawKind, rawNum) => {
   const kind = canonicalTagKind(rawKind);
   const num = Number(rawNum);
   if (!kind || !Number.isInteger(num) || num < 1) return full;
   const canonical = '@' + kind + num;
   return change.get(canonical) || canonical;
  });
 }

 function moveReference(draft, from, to) {
  if (![from, to].every((i) => Number.isInteger(i) && i >= 0 && i < draft.refs.length) || from === to) return false;
  const next = draft.refs.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  draft.prompt = remap(draft.prompt, draft.refs, next);
  draft.refs = next;
  return true;
 }

 function totals(refs) {
  const n = { video: 0, audio: 0, image: 0, videoSec: 0, audioSec: 0 };
  for (const a of refs || []) {
   if (n[a.kind] !== undefined) n[a.kind]++;
   if (a.kind !== 'image') n[a.kind + 'Sec'] += Number(a.durationSeconds || 0);
  }
  return n;
 }

 function activeRatiosForImage(spec) {
  if (!spec?.ratios) return {};
  return Object.fromEntries(Object.entries(spec.ratios).filter(([, list]) => Array.isArray(list) && list.length > 0));
 }

 function defaultSizeForImage(spec, ratio, currentSize) {
  const ratios = activeRatiosForImage(spec);
  const options = ratios[ratio] || Object.values(ratios)[0] || [];
  return options.includes(currentSize) ? currentSize : (options[0] || '');
 }

 function imagePriceIdrFor(spec, size, refCount) {
  if (!spec || !size || !spec.tariffIdr?.[size]) return null;
  const arr = spec.tariffIdr[size];
  const idx = Math.max(0, Math.min(arr.length - 1, refCount || 0));
  return arr[idx] ?? null;
 }

 function imageMinPriceIdr(spec) {
  if (!spec) return null;
  const sizes = Array.isArray(spec.sizes) ? spec.sizes : [];
  let min = Infinity;
  for (const sz of sizes) {
   const p = imagePriceIdrFor(spec, sz, 0);
   if (Number.isFinite(p) && p < min) min = p;
  }
  return Number.isFinite(min) ? min : null;
 }

 function fileProblem(asset, isVideo, spec) {
  if (asset.kind === 'image') {
   if (isVideo && !['image/jpeg', 'image/png'].includes(asset.mime)) {
    return 'Gunakan JPG atau PNG. WebP tidak diterima di Studio Video.';
   }
   const maxSingle = isVideo ? 10 * MiB : (spec?.maxSingleReferenceBytes || 10 * MiB);
   if (Number(asset.bytes || 0) > maxSingle) {
    return 'Gambar melebihi ' + Math.round(maxSingle / MiB) + ' MiB untuk model ini.';
   }
  } else if (!isVideo) {
   return 'Studio Gambar hanya menerima gambar.';
  } else if (asset.kind === 'video') {
   const maxVideo = Math.min(STRICT_VIDEO_UPLOAD_BYTES, spec?.maxReferenceVideoBytes || STRICT_VIDEO_UPLOAD_BYTES);
   if (!['video/mp4', 'video/quicktime'].includes(asset.mime) || Number(asset.bytes || 0) > maxVideo) {
    return 'Pilih MP4 atau MOV hingga ' + Math.round(maxVideo / MiB) + ' MiB.';
   }
  } else if (asset.kind === 'audio') {
   const allowedAudio = spec?.referenceAudioFormats || ['audio/mpeg', 'audio/mp4', 'audio/wav'];
   const limit = asset.mime === 'audio/mpeg' ? 10 * MiB : 15000000;
   if (!allowedAudio.includes(asset.mime) || Number(asset.bytes || 0) > limit) {
    return 'Format atau ukuran audio tidak didukung model ini.';
   }
  } else {
   return 'Jenis media tidak didukung.';
  }
  return '';
 }

 function checkRefs(spec, isVideo, refs, count = totals(refs)) {
  if (!spec) return 'Model belum dipilih.';
  const maxImg = spec.maxImages ?? spec.maxReferences ?? 10;
  const maxVid = spec.maxVideos ?? 10;
  const maxAud = spec.maxAudios ?? 10;
  if (isVideo && spec.maxTotalReferences && refs.length > spec.maxTotalReferences) {
   return 'Model ini menerima maks. ' + spec.maxTotalReferences + ' item gabungan. Lepas ' + (refs.length - spec.maxTotalReferences) + ' lampiran.';
  }
  if (count.image > maxImg || (isVideo && (count.video > maxVid || count.audio > maxAud))) {
   return 'Maksimal ' + maxImg + ' gambar' + (isVideo ? ', ' + maxVid + ' video dan ' + maxAud + ' audio.' : '.');
  }
  let totalBytes = 0;
  const minClip = spec.minReferenceClipSeconds ?? 2;
  const maxClip = spec.maxReferenceClipSeconds ?? spec.maxDuration ?? 30;
  const maxVidTotal = spec.maxReferenceVideoTotalSeconds ?? spec.maxDuration ?? 30;
  const maxAudTotal = spec.maxReferenceAudioTotalSeconds ?? spec.maxDuration ?? 30;
  for (const a of refs) {
   totalBytes += Number(a.bytes || 0);
   const err = fileProblem(a, isVideo, spec);
   if (err) return err;
   if (a.kind !== 'image') {
    const dur = Number(a.durationSeconds || 0);
    if (!(dur >= minClip && dur <= maxClip)) return 'Tiap klip harus ' + minClip + '–' + maxClip + ' detik.';
   }
  }
  if (!isVideo && spec.maxReferenceBytes && totalBytes > spec.maxReferenceBytes) {
   return 'Total ukuran referensi melebihi ' + Math.round(spec.maxReferenceBytes / MiB) + ' MiB.';
  }
  if (isVideo && (count.videoSec > maxVidTotal || count.audioSec > maxAudTotal)) {
   return 'Total durasi ' + (count.videoSec > maxVidTotal ? 'video' : 'audio') + ' melebihi ' + (count.videoSec > maxVidTotal ? maxVidTotal : maxAudTotal) + ' detik.';
  }
  if (isVideo && spec.maxReferenceMediaCombinedSeconds && (count.videoSec + count.audioSec) > spec.maxReferenceMediaCombinedSeconds) {
   return 'Gabungan durasi video + audio referensi melebihi ' + spec.maxReferenceMediaCombinedSeconds + ' detik untuk model ini.';
  }
  if (isVideo && spec.audioRequiresImage && count.audio > 0 && count.image < 1) {
   return 'Model ini mewajibkan minimal 1 gambar referensi bila memakai audio referensi.';
  }
  return '';
 }

 function buildPayload(draft, isVideo, promptText, spec) {
  if (isVideo) {
   const allowedRes = spec?.resolutions || ['720p'];
   const resolution = allowedRes.includes(draft.resolution) ? draft.resolution : (allowedRes[0] || '720p');
   return {
    model: draft.model,
    mode: draft.mode,
    prompt: promptText,
    promptLanguage: draft.lang || 'id',
    ratio: draft.ratio,
    resolution,
    duration: Number(draft.duration),
    generateAudio: false,
    watermark: false,
    draft: false,
    assets: (draft.refs || []).map((a) => ({ assetId: a.id, role: 'reference_' + a.kind })),
   };
  }
  const size = defaultSizeForImage(spec, draft.ratio, draft.size);
  return {
   model: draft.model,
   prompt: promptText,
   size,
   references: (draft.refs || []).map((a) => a.id),
  };
 }

 function probeLocalMediaDuration(file, kind) {
  if (!['video', 'audio'].includes(kind)) return Promise.resolve(null);
  return new Promise((resolve) => {
   const url = URL.createObjectURL(file);
   const el = document.createElement(kind === 'video' ? 'video' : 'audio');
   let settled = false;
   const done = (val) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    el.removeAttribute('src');
    el.load?.();
    URL.revokeObjectURL(url);
    resolve(val);
   };
   const timer = setTimeout(() => done(null), 5000);
   el.preload = 'metadata';
   el.onloadedmetadata = () => done(Number.isFinite(el.duration) ? el.duration : null);
   el.onerror = () => done(null);
   el.src = url;
  });
 }

 async function prepareLocalFileForUpload(file, isVideo, spec, existingRefs = []) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const mime = ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp4: 'video/mp4', mov: 'video/quicktime', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav' })[ext];
  if (!mime) throw new Error('Format file tidak didukung.');
  const kind = mime.split('/')[0];
  const raw = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const sig = String.fromCharCode(...raw);
  const isWebp = sig.slice(8, 12) === 'WEBP';
  if (isVideo && (ext === 'webp' || isWebp || file.type === 'image/webp')) {
   throw new Error('WebP ditolak sebelum submit. Gunakan JPG atau PNG di Studio Video.');
  }
  if ((ext === 'webp') !== isWebp || (mime === 'image/jpeg' && raw[0] !== 255) || (mime === 'image/png' && sig.slice(1, 4) !== 'PNG')) {
   throw new Error('Isi file tidak sesuai format ekstensi.');
  }
  let uploadBlob = file;
  let uploadName = file.name;
  let finalMime = mime;
  if (!isVideo && isWebp) {
   const url = URL.createObjectURL(file);
   try {
    const im = new Image();
    im.src = url;
    await im.decode();
    if (im.naturalWidth * im.naturalHeight > 16000000) throw new Error('Resolusi WebP terlalu besar untuk konversi lokal.');
    const canvas = document.createElement('canvas');
    canvas.width = im.naturalWidth;
    canvas.height = im.naturalHeight;
    canvas.getContext('2d').drawImage(im, 0, 0);
    uploadBlob = await new Promise((ok, bad) => canvas.toBlob((b) => (b ? ok(b) : bad(new Error('Konversi WebP gagal.'))), 'image/png'));
    uploadName = file.name.replace(/\.webp$/i, '.png');
    finalMime = 'image/png';
   } finally {
    URL.revokeObjectURL(url);
   }
  }
  const checkErr = fileProblem({ kind, mime: finalMime, bytes: uploadBlob.size }, isVideo, spec);
  if (checkErr) throw new Error(checkErr);
  let durationSeconds = null;
  if (isVideo && (kind === 'video' || kind === 'audio')) {
   const maxSlots = kind === 'video' ? (spec?.maxVideos ?? 10) : (spec?.maxAudios ?? 10);
   if (maxSlots <= 0) throw new Error('Model aktif tidak menerima lampiran ' + kind + '.');
   durationSeconds = await probeLocalMediaDuration(uploadBlob, kind);
   if (kind === 'video' && durationSeconds === null) {
    throw new Error('Metadata durasi video tidak terbaca. Gunakan MP4/MOV standar (2–45 detik).');
   }
   if (durationSeconds !== null) {
    const candidate = { kind, mime: finalMime, bytes: uploadBlob.size, durationSeconds };
    const preErr = checkRefs(spec, true, (existingRefs || []).concat(candidate));
    if (preErr) throw new Error(preErr);
   }
  } else if (spec) {
   const preErr = checkRefs(spec, isVideo, (existingRefs || []).concat({ kind, mime: finalMime, bytes: uploadBlob.size }));
   if (preErr) throw new Error(preErr);
  }
  return { blob: uploadBlob, name: uploadName, kind, mime: finalMime, durationSeconds };
 }

 window.DSApi = Object.freeze({
  MiB,
  apiTrace,
  randomHex,
  request,
  setCsrf(t) { csrfToken = t || null; },
  orderTags,
  remap,
  normalizePromptTags,
  extractPromptTags,
  moveReference,
  totals,
  activeRatiosForImage,
  defaultSizeForImage,
  imagePriceIdrFor,
  imageMinPriceIdr,
  fileProblem,
  checkRefs,
  buildPayload,
  prepareLocalFileForUpload,

  async getSession() {
   const s = await request('/api/session');
   if (s?.csrf) csrfToken = s.csrf;
   return s;
  },
  async login(payload) {
   const res = await request('/api/login', { method: 'POST', json: payload });
   if (res?.csrf) csrfToken = res.csrf;
   return res;
  },
  async logout() {
   const res = await request('/api/logout', { method: 'POST', json: {} });
   csrfToken = null;
   return res;
  },
  changeUserPassword: (currentPassword, newPassword) => request('/api/account/password', { method: 'POST', json: { currentPassword, newPassword } }),

  getVideoCatalog: () => request('/api/video/catalog'),
  getVideoStatus: () => request('/api/video/status'),
  previewVideo: (input) => request('/api/video/preview', { method: 'POST', json: input }),
  submitVideo: ({ input, quoteId, idempotencyKey, expectedQuote, expectedRequestHash }) => request('/api/video/submit', {
   method: 'POST',
   json: {
    input,
    consent: 'I_ACCEPT_PROVIDER_CHARGES',
    quoteId,
    idempotencyKey,
    actionId: idempotencyKey,
    expectedQuote,
    expectedRequestHash,
   },
  }),
  checkVideoJob: (id) => request('/api/video/jobs/' + id + '/check', { method: 'POST', json: {} }),
  attachVideoJob: (id) => request('/api/video/jobs/' + id + '/attach', { method: 'POST', json: {} }),
  videoJobMediaUrl: (id, download = false) => '/api/video/jobs/' + id + '/media' + (download ? '?download=1' : ''),
  videoJobPosterUrl: (id) => '/api/video/jobs/' + id + '/media?poster=1',

  getImageStatus: () => request('/api/image/status'),
  quoteImage: (input) => request('/api/images/quote', { method: 'POST', json: input }),
  generateImage: ({ input, quoteId, idempotencyKey, expectedPriceIdr }) => request('/api/images/generate', {
   method: 'POST',
   json: {
    input,
    consent: 'I_ACCEPT_PROVIDER_CHARGES',
    quoteId,
    idempotencyKey,
    ...(expectedPriceIdr !== undefined ? { expectedPriceIdr } : {}),
   },
  }),
  getImageJobs: () => request('/api/images/jobs'),

  listAssets: () => request('/api/assets'),
  assetMediaUrl: (id, download = false) => '/api/assets/' + id + '/media' + (download ? '?download=1' : ''),
  assetPosterUrl: (id) => '/api/assets/' + id + '/media?poster=1',
  deleteAsset: (id) => request('/api/assets/' + id, { method: 'DELETE' }),
  getAssetDetail: (id) => request('/api/assets/' + id + '/generation-detail'),
  uploadVideoAsset: async (blob, name, kind, modelId = '') => {
   const buf = await blob.arrayBuffer();
   return request('/api/assets', {
    method: 'POST',
    binary: buf,
    headers: {
     'x-asset-name': encodeURIComponent(name),
     'x-attachment-kind': kind,
     ...(modelId ? { 'x-video-model': encodeURIComponent(modelId) } : {}),
    },
   });
  },
  importImageAsset: async (blob, name) => {
   const buf = await blob.arrayBuffer();
   return request('/api/image-studio/import', {
    method: 'POST',
    binary: buf,
    headers: { 'x-asset-name': encodeURIComponent(name) },
   });
  },

  listDrafts: () => request('/api/drafts'),
  createDraft: (payload) => request('/api/drafts', { method: 'POST', json: payload }),
  deleteDraft: (id) => request('/api/drafts/' + id, { method: 'DELETE' }),

  getBudgetSummary: () => request('/api/budget/summary'),
  getHealth: () => request('/api/health'),
 });
})();
