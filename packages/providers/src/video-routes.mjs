import {studioReferenceImageReport,validateStudioVideoReferences} from './studio-video-limits.mjs';
import {
  feedbackCode,
  providerProgress,
  retryDelay,
} from "./video-feedback.mjs";
import { createHash } from "node:crypto";
import { validateProviderReference, responseJson } from "./video-plan.mjs";

const base = {
  family: "external",
  modes: ["text_to_video", "reference"],
  maxImages: 30,
  maxVideos: 10,
  maxAudios: 10,
  maxDuration: 30,
  supportsAudio: false,
  supportsWatermark: false,
};
// ID model Hubmodel = nama persis dari katalog live GET /v1/models
// (terverifikasi via Periksa Koneksi, 26 Nov 2026), BUKAN ID dari docs
// (docs memakai seedance-2-5-301010线路3 / seedance_2.5_720p(稳定) —
// nama itu tidak ada di katalog live, sehingga pencocokan key selalu 0).
const hubRoute3Id = "Seedance2.5 · 720P（全参考）";
// Lanchi B: jalur flat ¥7,5/request (katalog live huatianli.cc/api/pricing,
// 30 Nov 2026). Tarif flat dicatat di hubmodelDocsPrice (server.mjs) —
// profil di sini tidak menyimpan harga.
const hubLanchiBId = "seedance-2.5 · 720P · 澜驰B(¥7.5)";
export const HT25_OFFICIAL_CHAIN_ID = "HT-2.5（满血·官链）";
export const HT25_OFFICIAL_CHAIN_LIVE_ID = "seedance-2.5-HT（满血·官链）";
export const HAPPYWAN_888API_ID = "HappyWan-720p";
export const SEEDANCE_JM_888API_ID = "seedance2.5-720p-jm";
export const C3_SEEDANCE_FULL_888API_ID = "C3-seedance25-720-full";
export const QD_KLING45_480_888API_ID = "QD-Kling4.5";
export const QD_B_KLING45_888API_ID = "QD-B-Kling4.5";
export const QK_MAGI2_888API_ID = "QK-MAGI2";
export const profiles = [
  // Batas prompt per exact model:
  // - seedance2.5-S（全参考）: TERVERIFIKASI 8.000 karakter (bukti tes Aragi:
  //   11.054 karakter ditolak HTTP 400 batas 8.000, biaya ¥0, tanpa Task ID;
  //   6.196 karakter diterima).
  // - Route 3 & Lanchi B: batas aplikasi 20.000 (belum terverifikasi provider).
  {
    ...base,
    id: hubRoute3Id,
    label: "Seedance 2.5 Route 3",
    provider: "hubmodel",
    promptMaxChars: 20000,
    promptLimitVerified: false,
    promptLimitSource: "app",
    audioDurationEvidence: "combined-limit-observed",
    minDuration: 4,
    resolutions: ["720p"],
    ratioOptions: ["9:16", "16:9", "1:1"],
    referenceAudioFormats: ["audio/mpeg"],
  },
  // Lanchi B: 720p tetap, rasio hanya 9:16/16:9/1:1 (wajib di katalog),
  // durasi 5–30 dtk. Flat ¥7,5/request — JANGAN hitung per detik.
  {
    ...base,
    id: hubLanchiBId,
    label: "Seedance 2.5 Lanchi B 720p",
    provider: "hubmodel",
    promptMaxChars: 20000,
    promptLimitVerified: false,
    minDuration: 5,
    resolutions: ["720p"],
    ratioOptions: ["9:16", "16:9", "1:1"],
    referenceAudioFormats: ["audio/mpeg"],
  },
  // "S" eksplisit di label: bedakan dari Route 3 (keduanya Full Reference).
  {
    ...base,
    id: "seedance2.5-S（全参考）",
    label: "Seedance 2.5 Full Reference S 720p",
    provider: "hubmodel",
    promptMaxChars: 8000,
    promptLimitVerified: true,
    promptLimitSource: "provider",
    maxReferenceAssetBytes: 10_000_000,
    minDuration: 5,
    resolutions: ["720p"],
    ratioOptions: ["9:16", "16:9", "1:1", "4:3", "3:4", "21:9"],
    referenceAudioFormats: ["audio/mpeg"],
  },
  // Tepat satu rute 888API: HappyWan-720p biasa (BUKAN XD), terpisah penuh dari Hubmodel.
  // Sumber: dokumentasi resmi https://888api.xin/docs#HappyWan-720p (¥0,28/dtk, 720p,
  // 2–45 dtk, 5 rasio, maks 50 gambar / 10 video / 10 audio, klip video & audio 2–45 dtk,
  // masing-masing kategori video & audio total maks 45 dtk; batas prompt tidak tercantum di docs).
  {
    ...base,
    id: HAPPYWAN_888API_ID,
    label: "HappyWan-720p",
    provider: "888api",
    promptMaxChars: 15000,
    promptLimitVerified: false,
    promptLimitSource: "app",
    maxImages: 50,
    maxVideos: 10,
    maxAudios: 10,
    minDuration: 2,
    maxDuration: 45,
    minReferenceClipSeconds: 2,
    maxReferenceClipSeconds: 45,
    maxReferenceVideoTotalSeconds: 45,
    maxReferenceAudioTotalSeconds: 45,
    maxReferenceImageBytes: 29_999_999,
    maxReferenceVideoBytes: 200_000_000,
    maxReferenceAudioBytes: 15_000_000,
    resolutions: ["720p"],
    ratioOptions: ["16:9", "9:16", "1:1", "4:3", "3:4"],
    referenceAudioFormats: ["audio/mpeg", "audio/wav", "audio/mp4", "audio/x-m4a"],
    note: "Dokumentasi resmi: ¥0,28/dtk · 720p · 2–45 detik · rasio 16:9/9:16/1:1/4:3/3:4 · maks 50 gambar/10 video/10 audio (klip video & audio 2–45 dtk, total masing-masing maks 45 dtk). Batas prompt aplikasi 15.000 karakter (target lokal; belum limit resmi provider).",
  },
  // Model kedua 888API: Seedance 720p JM (ID persis seedance2.5-720p-jm), terpisah penuh dari Hubmodel.
  // Sumber: dokumentasi resmi https://888api.xin/docs#seedance2.5-720p-jm (¥0,33/dtk, 720p,
  // 4–30 dtk, 6 rasio, maks 30 gambar / 10 video / 10 audio, maks 30 total item, klip video & audio
  // min 2 dtk, masing-masing kategori video & audio maks total 30 dtk; ukuran maks 29,999,999 / 200,000,000 / 15,000,000 B).
  {
    ...base,
    id: SEEDANCE_JM_888API_ID,
    label: "Seedance 720p JM",
    provider: "888api",
    promptMaxChars: 15000,
    promptLimitVerified: false,
    promptLimitSource: "app",
    maxImages: 30,
    maxVideos: 10,
    maxAudios: 10,
    maxTotalReferences: 30,
    minDuration: 4,
    maxDuration: 30,
    minReferenceClipSeconds: 2,
    maxReferenceClipSeconds: 30,
    maxReferenceVideoTotalSeconds: 30,
    maxReferenceAudioTotalSeconds: 30,
    maxReferenceImageBytes: 29_999_999,
    maxReferenceVideoBytes: 200_000_000,
    maxReferenceAudioBytes: 15_000_000,
    resolutions: ["720p"],
    ratioOptions: ["16:9", "9:16", "1:1", "21:9", "4:3", "3:4"],
    referenceAudioFormats: ["audio/mpeg", "audio/wav", "audio/mp4", "audio/x-m4a"],
    note: "Dokumentasi resmi: ¥0,33/dtk · 720p · 4–30 detik · rasio 16:9/9:16/1:1/21:9/4:3/3:4 · maks 30 gambar/10 video/10 audio (maks 30 total item, klip video & audio min 2 dtk, total masing-masing maks 30 dtk). Batas prompt aplikasi 15.000 karakter (target lokal; belum limit resmi provider).",
  },
  // Model ketiga 888API: C3 Seedance 2.5 720p Full (ID persis C3-seedance25-720-full), tarif flat per request.
  // Sumber: dokumentasi resmi https://888api.xin/docs#C3-seedance25-720-full & /pricing (¥5,30/request flat,
  // 720p, 5–30 dtk, 7 rasio termasuk adaptive, maks 30 gambar / 10 video / 10 audio, maks 50 total item,
  // gabungan durasi video+audio maks 30 dtk, prompt maks 45.000 karakter).
  {
    ...base,
    id: C3_SEEDANCE_FULL_888API_ID,
    label: "C3 Seedance 2.5 720p Full",
    provider: "888api",
    promptMaxChars: 45000,
    promptLimitVerified: true,
    promptLimitSource: "provider",
    maxImages: 30,
    maxVideos: 10,
    maxAudios: 10,
    maxTotalReferences: 50,
    minDuration: 5,
    maxDuration: 30,
    minReferenceClipSeconds: 2,
    maxReferenceClipSeconds: 30,
    maxReferenceVideoTotalSeconds: 30,
    maxReferenceAudioTotalSeconds: 30,
    maxReferenceMediaCombinedSeconds: 30,
    maxReferenceImageBytes: 30 * 1024 * 1024,
    maxReferenceVideoBytes: 200 * 1024 * 1024,
    maxReferenceAudioBytes: 15 * 1024 * 1024,
    resolutions: ["720p"],
    ratioOptions: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "adaptive"],
    referenceAudioFormats: ["audio/mpeg", "audio/wav", "audio/mp4", "audio/x-m4a"],
    note: "Dokumentasi resmi: flat ¥5,30/klip (≈ Rp14.533) · 720p · 5–30 detik · rasio 16:9/9:16/1:1/4:3/3:4/21:9/adaptive · maks 30 gambar/10 video/10 audio (maks 50 total item, gabungan video+audio maks 30 dtk) · prompt maks 45.000 karakter.",
  },
  // Model keempat 888API: QD Kling 4.5 terpadu (480p -> QD-Kling4.5 ¥0,095/dtk, 1080p -> QD-B-Kling4.5 ¥0,27/dtk).
  // Sumber: dokumentasi resmi https://888api.xin/docs#QD-Kling4.5 (compat C4-kling4.5-480p)
  // dan https://888api.xin/docs#QD-B-Kling4.5 (compat C4-kling4.5-1080p).
  // 3–45 dtk, 6 rasio, Teks ke Video / Frame Awal / Frame Awal+Akhir via first_frame & last_frame,
  // maks 2 gambar, tanpa referensi video/audio, audio bawaan.
  {
    ...base,
    id: QD_B_KLING45_888API_ID,
    label: "QD Kling 4.5 (480p / 1080p)",
    provider: "888api",
    frameOnly: true,
    resolutionDispatchModels: {
      "480p": QD_KLING45_480_888API_ID,
      "1080p": QD_B_KLING45_888API_ID,
    },
    catalogAliases: ["C4-kling4.5-1080p", QD_KLING45_480_888API_ID, "C4-kling4.5-480p"],
    promptMaxChars: 20000,
    promptLimitVerified: false,
    promptLimitSource: "app",
    maxImages: 2,
    maxVideos: 0,
    maxAudios: 0,
    maxTotalReferences: 2,
    minDuration: 3,
    maxDuration: 45,
    maxReferenceImageBytes: 30 * 1024 * 1024,
    resolutions: ["480p", "1080p"],
    ratioOptions: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
    referenceAudioFormats: [],
    note: "Dokumentasi resmi: 480p ¥0,095/dtk (≈ Rp260/dtk · QD-Kling4.5) · 1080p ¥0,27/dtk (≈ Rp740/dtk · QD-B-Kling4.5) · 3–45 detik · rasio 16:9/9:16/1:1/4:3/3:4/21:9 · Teks ke Video, Frame Awal (1 gambar), atau Frame Awal + Akhir (2 gambar) · tanpa video/audio referensi · audio bawaan.",
  },
  // Model kelima 888API: QK-MAGI2 (fixed 1080p, flat ¥5,00/klip, Full Omni Reference).
  // Sumber: dokumentasi resmi https://888api.xin/docs#QK-MAGI2 (compat ID C11-Magi-2,
  // flat ¥5,00/klip termasuk referensi video, 1080p tetap tanpa field resolution, 4–30 dtk, 6 rasio,
  // maks 10 gambar / 5 video / 3 audio, total maks 18 item, klip ≥2 dtk, total video ≤30 dtk, total audio ≤30 dtk,
  // tag referensi resmi @图片1 / @视频1 / @音频1).
  {
    ...base,
    id: QK_MAGI2_888API_ID,
    label: "QK Magi 2 1080p",
    provider: "888api",
    omitResolution: true,
    tagDialect: "zh",
    catalogAliases: ["C11-Magi-2"],
    promptMaxChars: 20000,
    promptLimitVerified: false,
    promptLimitSource: "app",
    maxImages: 10,
    maxVideos: 5,
    maxAudios: 3,
    maxTotalReferences: 18,
    minDuration: 4,
    maxDuration: 30,
    minReferenceClipSeconds: 2,
    maxReferenceClipSeconds: 30,
    maxReferenceVideoTotalSeconds: 30,
    maxReferenceAudioTotalSeconds: 30,
    maxReferenceImageBytes: 30 * 1024 * 1024,
    maxReferenceVideoBytes: 200 * 1024 * 1024,
    maxReferenceAudioBytes: 15 * 1024 * 1024,
    resolutions: ["1080p"],
    ratioOptions: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
    referenceAudioFormats: ["audio/mpeg", "audio/wav", "audio/mp4", "audio/x-m4a"],
    note: "Dokumentasi resmi: flat ¥5,00/klip (≈ Rp13.710) · 1080p · 4–30 detik · rasio 16:9/9:16/1:1/4:3/3:4/21:9 · Full Reference maks 10 gambar/5 video/3 audio (total maks 18 item, klip min 2 dtk, total video ≤30 dtk, total audio ≤30 dtk) · tag @ otomatis disesuaikan ke @图片/@视频/@音频.",
  },
];

// Kandidat profil belum terverifikasi live (terpisah dari `profiles` agar tidak
// pernah masuk switch routing admin, matchingVideoModels, atau Auto fallback).
// HT-2.5（满血·官链）: kartu resmi https://huatianli.cc/pricing (4–30 dtk, min tagih
// 4 dtk, 9:16, maks 30 gambar/10 video/10 audio — mendukung referensi video;
// 480p ¥0.30 / 720p ¥0.45 / 1080p ¥1.20 / 4K ¥3.00). Gate dispatch tetap tertutup.
export const candidateProfiles = Object.freeze([
  Object.freeze({
    ...base,
    id: HT25_OFFICIAL_CHAIN_ID,
    label: "HT 2.5 Full Reference 720p",
    provider: "hubmodel",
    hubmodelGroup: "图像视频",
    liveVerified: false,
    dispatchAllowed: false,
    promptMaxChars: 20000,
    promptLimitVerified: false,
    minDuration: 4,
    minBillableDuration: 4,
    resolutions: ["480p", "720p"],
    ratioOptions: ["9:16"],
    referenceAudioFormats: ["audio/mpeg"],
    note: "Kartu /pricing resmi (belum terverifikasi live): 4–30 dtk (min tagih 4 dtk), 9:16, maks 30 gambar/10 video/10 audio (mendukung referensi video), 480p ¥0,30/dtk (5 dtk ¥1,50) · 720p ¥0,45/dtk (5 dtk ¥2,25). Gate terkunci.",
  }),
  Object.freeze({
    ...base,
    id: HT25_OFFICIAL_CHAIN_LIVE_ID,
    label: "HT 2.5 Full Reference 720p",
    provider: "hubmodel",
    hubmodelGroup: "图像视频",
    liveVerified: false,
    dispatchAllowed: false,
    promptMaxChars: 20000,
    promptLimitVerified: false,
    minDuration: 4,
    minBillableDuration: 4,
    resolutions: ["480p", "720p"],
    ratioOptions: ["9:16"],
    referenceAudioFormats: ["audio/mpeg"],
    note: "Exact ID katalog live /v1/models (grup 图像视频, belum terverifikasi live): 4–30 dtk (min tagih 4 dtk), 9:16, maks 30 gambar/10 video/10 audio, 480p ¥0,30/dtk (5 dtk ¥1,50 · 4 dtk ¥1,20) · 720p ¥0,45/dtk (4 dtk ¥1,80). Bukan HT(按次). Gate terkunci.",
  }),
]);
export function routedModelId(provider) {
  return profiles.find(model => model.provider === provider)?.id;
}
export const origins = {
  hubmodel: "https://huatianli.cc",
  "888api": "https://888api.xin",
};
export const routeNames = {
  hubmodel: "Seedance 2.5 Route 3",
  "888api": "HappyWan-720p",
};
export function videoError(code, status = 422) {
  return Object.assign(new Error(code), { code, status });
}
// Pengalih bentuk payload referensi video (tes kontrol legacy).
// Urutan: options.payloadShape eksplisit dulu, lalu env var
// DRAMASAKU_PAYLOAD_SHAPE, lalu default "content". Nilai env yang tidak
// dikenal DITOLAK dengan pesan jelas (bukan fallback diam-diam) supaya
// salah ketik tidak mengirim bentuk yang tidak diinginkan. Karena semua
// pemanggil compileVideo (preview, dispatch, workflow) memakai resolver
// yang sama, requestHash preview dan dispatch selalu konsisten.
export function resolveVideoPayloadShape(options = {}) {
  const raw =
    options.payloadShape ??
    (typeof process !== "undefined" ? process.env?.DRAMASAKU_PAYLOAD_SHAPE : undefined);
  const value = typeof raw === "string" ? raw.trim().toLowerCase() : raw;
  if (value === undefined || value === "") return "content";
  if (value === "content" || value === "legacy") return value;
  throw new Error(
    `DRAMASAKU_PAYLOAD_SHAPE tidak valid: ${JSON.stringify(raw)} — harus "content" atau "legacy"`,
  );
}
const REF_TAG_VARIANT_RE =
  /(?<![\w@])@(image|img|pic|picture|gambar|foto|图片|video|vid|clip|视频|audio|aud|sound|suara|音频)(?:[ \t_-]|#)*(\d+)(?!\w)/giu;
const REF_TAG_KIND_ALIAS = Object.freeze({
  image: "image",
  img: "image",
  pic: "image",
  picture: "image",
  gambar: "image",
  foto: "image",
  "图片": "image",
  video: "video",
  vid: "video",
  clip: "video",
  "视频": "video",
  audio: "audio",
  aud: "audio",
  sound: "audio",
  suara: "audio",
  "音频": "audio",
});
const ZH_TAG_KIND = Object.freeze({
  image: "图片",
  video: "视频",
  audio: "音频",
});

export function normalizeProviderPromptTags(prompt, provider = "888api", tagDialect = null) {
  const text = String(prompt ?? "");
  return text.replace(REF_TAG_VARIANT_RE, (full, rawKind, rawNum) => {
    const kind = REF_TAG_KIND_ALIAS[String(rawKind || "").toLowerCase()];
    const num = Number(rawNum);
    if (!kind || !Number.isInteger(num) || num < 1) return full;
    if (tagDialect === "zh") {
      return "@" + ZH_TAG_KIND[kind] + num;
    }
    if (provider === "hubmodel") {
      return "@" + kind[0].toUpperCase() + kind.slice(1) + num;
    }
    return "@" + kind + num;
  });
}

export function compileVideo(input, resolveAsset, options = {}) {
  const model =
    profiles.find((m) => m.id === input?.model) ??
    candidateProfiles.find((m) => m.id === input?.model);
  const rawPrompt = String(input?.prompt ?? "");
  if (
    rawPrompt.includes("[missing-reference:") ||
    rawPrompt.includes("[referensi terlepas]")
  )
    throw videoError("VIDEO_TAG_UNBOUND");
  const counts = { image: 0, audio: 0, video: 0 };
  const refs = input?.assets ?? [];
  if (!Array.isArray(refs)) throw videoError("INVALID_ASSETS");
  for (const ref of refs) {
    const a = resolveAsset(ref?.assetId);
    if (a) counts[a.kind]++;
  }
  for (const m of rawPrompt.matchAll(REF_TAG_VARIANT_RE)) {
    const kind = REF_TAG_KIND_ALIAS[String(m[1] || "").toLowerCase()];
    const num = Number(m[2]);
    if (!kind || num < 1 || num > counts[kind])
      throw videoError("VIDEO_TAG_UNBOUND");
  }
  if (!model) throw videoError("VIDEO_MODEL_NOT_DOCUMENTED");
  if (
    options.forDispatch &&
    model.dispatchAllowed === false &&
    !(
      options.allowHtPilot === true &&
      model.id === HT25_OFFICIAL_CHAIN_LIVE_ID &&
      input?.resolution === "480p" &&
      input?.duration === 5
    )
  )
    throw videoError("VIDEO_MODEL_UNVERIFIED_LIVE", 403);
  validateStudioVideoReferences(input,resolveAsset);
  // Batas prompt per-profil; default 20000 karakter (Hubmodel).
  // (Hubmodel/upstream). Profil tanpa promptMaxChars -> 20000.
  if (
    typeof input.prompt !== "string" ||
    !input.prompt.trim() ||
    [...input.prompt].length > (model.promptMaxChars ?? 20000)
  )
    throw videoError("INVALID_PROMPT");
  if (!["id", "en"].includes(input.promptLanguage ?? "id"))
    throw videoError("INVALID_PROMPT_LANGUAGE");
  if (
    !model.ratioOptions.includes(input.ratio) ||
    !model.resolutions.includes(input.resolution) ||
    !Number.isInteger(input.duration) ||
    input.duration < model.minDuration ||
    input.duration > (model.maxDuration ?? 30)
  )
    throw videoError("VIDEO_SETTINGS_UNSUPPORTED");
  if (
    !model.modes.includes(input.mode) ||
    (input.mode === "reference") !== Boolean(refs.length) ||
    input.generateAudio ||
    input.watermark ||
    input.draft ||
    input.seed != null
  )
    throw videoError("VIDEO_SETTINGS_UNSUPPORTED");
  if (
    counts.image > model.maxImages ||
    counts.video > model.maxVideos ||
    counts.audio > model.maxAudios ||
    (model.maxTotalReferences && refs.length > model.maxTotalReferences)
  )
    throw videoError("REF_LIMIT");
  const seen = new Set(),
    bindings = [],
    missingReferences = [],
    media = { images: [], videos: [], audios: [] },
    frames = { first_frame: null, last_frame: null };
  if (model.frameOnly && refs.some((r) => r?.role === "last_frame") && !refs.some((r) => r?.role === "first_frame")) {
    throw videoError("ASSET_ROLE_MISMATCH");
  }
  for (const ref of refs) {
    const a = resolveAsset(ref.assetId);
    const validRole = model.frameOnly
      ? (a?.kind === "image" && ["first_frame", "last_frame", "reference_image"].includes(ref.role))
      : ref.role === "reference_" + a?.kind;
    if (!a || !validRole || seen.has(a.id))
      throw videoError("ASSET_ROLE_MISMATCH");
    if (a.kind === "audio" && model.referenceAudioFormats && !model.referenceAudioFormats.includes(a.mime))
      throw videoError("REFERENCE_AUDIO_MP3_REQUIRED");
    seen.add(a.id);
    const key = a.kind + "s",
      // Nama token mengikuti konvensi aggregator Seedance: @image1/@audio1
      // (kecil, tanpa spasi, sesuai urutan array) — BUKAN "@Image 1".
      name = "@" + a.kind + (media[key].length + 1);
    const url = a.providerReference
      ? validateProviderReference(a.providerReference, { allowAsset: false })
      : null;
    if (!url) missingReferences.push(a.id);
    bindings.push({ id: a.id, sha: a.sha256, name });
    media[key].push(url);
    if (model.frameOnly) {
      if (ref.role === "first_frame") {
        if (frames.first_frame) throw videoError("ASSET_ROLE_MISMATCH");
        frames.first_frame = url;
      } else if (ref.role === "last_frame") {
        if (frames.last_frame) throw videoError("ASSET_ROLE_MISMATCH");
        frames.last_frame = url;
      } else if (!frames.first_frame) {
        frames.first_frame = url;
      } else if (!frames.last_frame) {
        frames.last_frame = url;
      }
    }
  }
  if (options.forDispatch && missingReferences.length)
    throw videoError("VIDEO_LOCAL_ASSETS_NEED_PUBLIC_REFERENCE");
  // Normalisasi varian tag @ dari berbagai LLM sesuai dialek provider/model:
  // - QK-MAGI2 (tagDialect: "zh") -> @图片1/@视频1/@音频1
  // - Hubmodel -> @Image1/@Video1/@Audio1 (TitleCase, tanpa spasi)
  // - 888API lain -> @image1/@video1/@audio1 (lowercase, tanpa spasi)
  const prompt = normalizeProviderPromptTags(input.prompt, model.provider, model.tagDialect ?? null);
  const dispatchModelId = model.resolutionDispatchModels?.[input.resolution] || model.id;
  const payload =
    model.provider === "888api"
      ? {
          model: dispatchModelId,
          prompt,
          seconds: input.duration,
          ...(model.omitResolution ? {} : { resolution: input.resolution }),
          ratio: input.ratio,
        }
      : {
          model: model.id,
          prompt,
          ...(model.id === hubRoute3Id ? {} : { resolution: input.resolution }),
          duration: input.duration,
          aspect_ratio: input.ratio,
        };
  // Bentuk payload referensi Hubmodel: content array (default) atau legacy.
  // content = kontrak yang didokumentasikan Hubmodel/Doubao ("画布 content 数组"):
  // tiap referensi bertipe + berperan, URL di dalam { url }, urutan item =
  // urutan penomoran tag (pool gambar/video/audio dihitung terpisah).
  // Teks prompt SELURUHNYA tetap di top-level `prompt` — JANGAN sertakan
  // item text di content (aturan preseden Hubmodel: bila keduanya ada,
  // `prompt` yang dipakai). Flag options.payloadShape ("content" | "legacy"):
  // "legacy" mengembalikan persis bentuk Tes 02 v2 (image_refs/audio_refs
  // array URL polos) untuk rollback tanpa deploy ulang.
  const payloadShape =
    model.provider === "hubmodel" ? resolveVideoPayloadShape(options) : "legacy";
  if (model.frameOnly) {
    if (frames.first_frame) payload.first_frame = frames.first_frame;
    if (frames.last_frame) payload.last_frame = frames.last_frame;
  } else if (model.provider === "hubmodel" && payloadShape === "content") {
    const contentKinds = {
      images: ["image_url", "reference_image"],
      videos: ["video_url", "reference_video"],
      audios: ["audio_url", "reference_audio"],
    };
    const content = [];
    for (const [kind, values] of Object.entries(media)) {
      if (!values.length) continue;
      const [type, role] = contentKinds[kind];
      for (const url of values) content.push({ type, role, [type]: { url } });
    }
    if (content.length) payload.content = content;
  } else {
    const hubFields = {
      images: model.id === hubRoute3Id ? "images" : "image_refs",
      videos: "video_refs",
      audios: "audio_refs",
    };
    for (const [kind, values] of Object.entries(media)) {
      // Bentuk legacy: *_refs (dipakai bila payloadShape "legacy").
      if (values.length) payload[model.provider === "hubmodel" ? hubFields[kind] : kind] = values;
    }
  }
  const requestHash = createHash("sha256")
    .update(
      JSON.stringify([
        model.provider,
        payload,
        bindings,
        input.promptLanguage ?? "id",
      ]),
    )
    .digest("hex");
  const normalized = {
    model: model.id,
    mode: input.mode,
    prompt: input.prompt,
    promptLanguage: input.promptLanguage ?? "id",
    resolution: input.resolution,
    ratio: input.ratio,
    duration: input.duration,
    generateAudio: false,
    watermark: false,
    draft: false,
    assets: refs.map((r) => ({ assetId: r.assetId, role: r.role })),
  };
  const referenceVideoSeconds=model.id===HAPPYWAN_888API_ID&&counts.video
    ? refs.filter(r=>r.role==="reference_video")
        .reduce((sum,r)=>sum+resolveAsset(r.assetId).durationSeconds,0) : 0;
  const imageReport=studioReferenceImageReport(input,resolveAsset);
  return {
    input: normalized,
    status: "prepared_local",
    warnings: imageReport.warnings,
    referenceImageDimensions: imageReport.images,
    ...(referenceVideoSeconds>0 ? {referenceVideoSeconds} : {}),
    attachmentCount: refs.length,
    model: model.id,
    mode: input.mode,
    provider: model.provider,
    requestHash,
    payload,
    missingReferences,
  };
}

const LIVE_TASK_STATES = new Set([
  "queued",
  "submitted",
  "pending",
  "not_start",
  "running",
  "processing",
  "in_progress",
  "succeeded",
  "completed",
  "success",
]);

function findAnyTaskId(value, depth = 0) {
  if (!value || typeof value !== "object" || depth > 4) return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findAnyTaskId(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  for (const key of ["task_id", "taskId", "id"]) {
    const v = value[key];
    if ((typeof v === "string" && v.trim()) || (typeof v === "number" && Number.isFinite(v))) {
      return String(v);
    }
  }
  for (const v of Object.values(value)) {
    const found = findAnyTaskId(v, depth + 1);
    if (found) return found;
  }
  return null;
}

function isDefinitiveHubmodelPromptLimitRejection(provider, status, data, prompt) {
  if (provider !== "hubmodel" || status !== 400) return false;
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  if (findAnyTaskId(data)) return false;
  const topStatus = String(data.status ?? data.data?.status ?? "").toLowerCase();
  if (LIVE_TASK_STATES.has(topStatus)) return false;
  const err = data.error;
  if (!err || typeof err !== "object" || Array.isArray(err)) return false;
  if (err.type !== "invalid_request_error" || err.code !== "upstream_error") return false;
  if (typeof err.message !== "string") return false;
  // Match the confirmed Hubmodel rejection, not arbitrary numbers in error text.
  const m = /^当前视频模型提示词最多\s*([1-9]\d*)\s*个字符[，,]\s*完整提示词为\s*([1-9]\d*)\s*个字符[。.]\s*系统不会自动截断[，,]\s*请精简当前输入、连线内容或技能上下文后重试[。.]?$/u.exec(err.message.trim());
  if (!m) return false;
  const max = Number(m[1]);
  const actual = Number(m[2]);
  const sentLen = [...String(prompt ?? "")].length;
  return Number.isSafeInteger(max) && Number.isSafeInteger(actual)
    && actual === sentLen && actual > max;
}

export const SUBMIT_TIMEOUT_MS = 90_000;
export const JM_SUBMIT_TIMEOUT_MS = 180_000;
export const MIN_SUBMIT_TIMEOUT_MS = 15_000;
export const MAX_SUBMIT_TIMEOUT_MS = 600_000;
export const POLL_TIMEOUT_MS = 30_000;
export const CONTENT_TIMEOUT_MS = 120_000;
export const SHANGHAI_COS_TIMEOUT_MS = 120_000;
export const SHANGHAI_TICKET_TIMEOUT_MS = 10_000;
export const SHANGHAI_EDGE_TASK_RE = /^task_[A-Za-z0-9]{1,100}$/;
export const SHANGHAI_COS_URL_RE =
  /^https:\/\/47\.116\.72\.61:8443\/cos-video\/(task_[A-Za-z0-9]{1,100})\/[a-f0-9]{64}$/;

export function validateShanghaiCosUrl(raw, expectedTaskId = null) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const match = SHANGHAI_COS_URL_RE.exec(trimmed);
  if (!match) return null;
  if (expectedTaskId && match[1] !== expectedTaskId) return null;
  return trimmed;
}

function parseBoundedTimeoutMs(raw) {
  if (raw === undefined || raw === null || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.max(MIN_SUBMIT_TIMEOUT_MS, Math.min(MAX_SUBMIT_TIMEOUT_MS, Math.round(n)));
}

/**
 * Adaptive submit timeout per model & provider (extensible for future providers).
 * Priority: explicit override -> model-specific env -> provider-specific env
 * (`DRAMASAKU_SUBMIT_TIMEOUT_<PROVIDER>_MS`) -> global env (`DRAMASAKU_VIDEO_SUBMIT_TIMEOUT_MS`)
 * -> built-in default (180s for seedance2.5-720p-jm, 90s for others).
 */
export function resolveSubmitTimeoutMs({ provider = "", model = "", env = process.env, overrideMs = null } = {}) {
  if (Number.isFinite(overrideMs) && overrideMs > 0) return Math.round(overrideMs);
  const src = env && typeof env === "object" ? env : {};
  if (model === SEEDANCE_JM_888API_ID) {
    const jmEnv = parseBoundedTimeoutMs(src.DRAMASAKU_JM_SUBMIT_TIMEOUT_MS);
    if (jmEnv !== null) return jmEnv;
  }
  const modelKey = String(model || "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").toUpperCase();
  if (modelKey) {
    const mEnv = parseBoundedTimeoutMs(src[`DRAMASAKU_SUBMIT_TIMEOUT_MODEL_${modelKey}_MS`]);
    if (mEnv !== null) return mEnv;
  }
  const provKey = String(provider || "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").toUpperCase();
  if (provKey) {
    const pEnv = parseBoundedTimeoutMs(src[`DRAMASAKU_SUBMIT_TIMEOUT_${provKey}_MS`]);
    if (pEnv !== null) return pEnv;
  }
  const globalEnv = parseBoundedTimeoutMs(src.DRAMASAKU_VIDEO_SUBMIT_TIMEOUT_MS);
  if (globalEnv !== null) return globalEnv;
  return provider === "888api" && (model === SEEDANCE_JM_888API_ID || model === C3_SEEDANCE_FULL_888API_ID || model === QK_MAGI2_888API_ID) ? JM_SUBMIT_TIMEOUT_MS : SUBMIT_TIMEOUT_MS;
}

function resolveStatusVideoUrl(candidates, origin) {
  const expectedOrigin = origin ? new URL(origin).origin : null;
  for (const raw of candidates) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
      if (!expectedOrigin) continue;
      try {
        const u = new URL(trimmed, expectedOrigin);
        if (u.origin === expectedOrigin) return u.href;
      } catch {}
      continue;
    }
    try {
      return new URL(trimmed).href;
    } catch {}
  }
  return undefined;
}

export function channelAdapter(provider, secret, fetchImpl, options = {}) {
  const origin = origins[provider];
  if (!profiles.some((model) => model.provider === provider))
    throw videoError("VIDEO_CONTRACT_PENDING");
  const path = provider === "888api" ? "/v1/videos" : "/v1/video/generations";
  const endpoint = origin + path;
  const submitTimeoutFor = (plan) =>
    resolveSubmitTimeoutMs({
      provider,
      model: plan?.payload?.model ?? "",
      env: options.env ?? process.env,
      overrideMs: options.submitTimeoutMs ?? null,
    });
  const pollTimeoutMs = options.pollTimeoutMs ?? POLL_TIMEOUT_MS;
  const contentTimeoutMs = options.contentTimeoutMs ?? CONTENT_TIMEOUT_MS;
  const headers = {
    authorization: "Bearer " + secret,
    "content-type": "application/json",
    accept: "application/json",
  };
  const taskPath = (id) => {
    if (!/^[A-Za-z0-9][\w.-]{0,180}$/.test(id) || [".", ".."].includes(id))
      throw videoError("VIDEO_TASK_ID_INVALID");
    return endpoint + "/" + encodeURIComponent(id);
  };
  const call = (url, opts = {}) =>
    fetchImpl(url, {
      headers,
      redirect: "manual",
      ...opts,
      signal: opts.signal ?? AbortSignal.timeout(pollTimeoutMs),
    });
  return {
    submitTimeoutFor,
    async submit(plan) {
      const timeoutMs = submitTimeoutFor(plan);
      const res = await call(endpoint, {
          method: "POST",
          body: JSON.stringify(plan.payload),
          signal: AbortSignal.timeout(timeoutMs),
        }),
        data = await responseJson(res);
      const id = data.task_id || data.id || data.data?.task_id || data.data?.id;
      if (isDefinitiveHubmodelPromptLimitRejection(provider, res.status, data, plan.payload?.prompt)) {
        const e = videoError("VIDEO_PROVIDER_REJECTED", res.status);
        e.definitelyNotAccepted = true;
        e.feedback = "VIDEO_PROMPT_TOO_LONG";
        throw e;
      }
      if (!res.ok || !id) {
        const e = videoError("VIDEO_SUBMISSION_UNKNOWN", res.ok ? 502 : res.status);
        e.definitelyNotAccepted = false;
        e.feedback = feedbackCode(data, res.status);
        if(res.status===429)e.retryMs=retryDelay(res.headers);
        throw e;
      }
      taskPath(id);
      return { providerTaskId: id };
    },
    async getStatus(id) {
      const res = await call(taskPath(id), { method: "GET" }),
        d = await responseJson(res);
      if (!res.ok)
        throw Object.assign(videoError(feedbackCode(d, res.status), 502), {
          retryMs: retryDelay(res.headers),
        });
      const body = Array.isArray(d.data) ? d : (d.data ?? d),
        state = String(body.status ?? d.status ?? "").toLowerCase();
      const progress = providerProgress(body.progress);
      if (["completed", "succeeded", "success"].includes(state))
        return {
          state: "succeeded",
          videoUrl: resolveStatusVideoUrl(
            provider === "hubmodel"
              ? [body.url, d.url, body.metadata?.url, d.metadata?.url, body.data?.[0]?.url, d.data?.[0]?.url]
              : [
                  body.url,
                  d.url,
                  body.metadata?.url,
                  d.metadata?.url,
                  body.result_url,
                  body.video_url,
                  body.data?.video_url,
                  body.output?.video_url,
                  body.data?.[0]?.url,
                  d.data?.[0]?.url,
                ],
            origin,
          ),
        };
      if (["failed", "failure", "cancelled", "expired"].includes(state))
        return { state: "failed", errorCode: feedbackCode(body) };
      if (
        [
          "queued",
          "submitted",
          "pending",
          "not_start",
          "running",
          "processing",
          "in_progress",
        ].includes(state)
      )
        return {
          state: ["running", "processing", "in_progress"].includes(state)
            ? "running"
            : "queued",
          progress,
        };
      throw videoError("VIDEO_STATUS_UNRECOGNIZED", 502);
    },
    contentUrl: (id) => {
      taskPath(id);
      return `${origin}/v1/videos/${encodeURIComponent(id)}/content`;
    },
    content: async (id, opts = {}) => {
      taskPath(id);
      const expectedOrigin = new URL(origin).origin;
      const primary = `${origin}/v1/videos/${encodeURIComponent(id)}/content`;
      if (new URL(primary).origin !== expectedOrigin)
        throw videoError("VIDEO_RESULT_HOST_NOT_APPROVED", 409);
      const reqOpts = {
        method: "GET",
        headers: {
          authorization: "Bearer " + secret,
          accept: "video/mp4",
          "accept-encoding": "identity",
          ...(opts.range ? { range: opts.range } : {}),
          ...(opts.ifRange ? { "if-range": opts.ifRange } : {}),
        },
        redirect: "manual",
        signal: opts.signal ?? AbortSignal.timeout(contentTimeoutMs),
      };
      const first = await call(primary, reqOpts);
      if (provider === "888api" || (first.status !== 404 && first.status !== 405)) return first;
      await first.body?.cancel();
      const alt = taskPath(id) + "/content";
      if (new URL(alt).origin !== expectedOrigin)
        throw videoError("VIDEO_RESULT_HOST_NOT_APPROVED", 409);
      return call(alt, reqOpts);
    },
    shanghaiCosTicket: async (id, opts = {}) => {
      if (provider !== "888api" || !SHANGHAI_EDGE_TASK_RE.test(String(id || "")))
        return null;
      const expectedOrigin = new URL(origin).origin;
      const ticketUrl = `${origin}/api/plugin/video-download/${encodeURIComponent(id)}`;
      if (new URL(ticketUrl).origin !== expectedOrigin)
        throw videoError("VIDEO_RESULT_HOST_NOT_APPROVED", 409);
      const res = await call(ticketUrl, {
        method: "GET",
        headers: {
          authorization: "Bearer " + secret,
          accept: "application/json",
          "accept-encoding": "identity",
          "x-video-delivery": "sh-cos-v1",
        },
        redirect: "manual",
        signal: opts.signal ?? AbortSignal.timeout(SHANGHAI_TICKET_TIMEOUT_MS),
      });
      if (!res.ok) {
        await res.body?.cancel();
        throw Object.assign(videoError("VIDEO_SHANGHAI_TICKET_FAILED", res.status), {
          httpStatus: res.status,
          retryMs: retryDelay(res.headers),
        });
      }
      let rawText = "";
      if (res.body?.getReader) {
        const reader = res.body.getReader();
        const chunks = [];
        let total = 0;
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            const buf = Buffer.from(value);
            total += buf.length;
            if (total > 2048) {
              await reader.cancel().catch(() => {});
              return null;
            }
            chunks.push(buf);
          }
        } finally {
          reader.releaseLock();
        }
        rawText = Buffer.concat(chunks).toString("utf8");
      } else {
        rawText = await res.text();
        if (Buffer.byteLength(rawText, "utf8") > 2048) return null;
      }
      let data = null;
      try {
        data = JSON.parse(rawText);
      } catch {
        return null;
      }
      const validUrl = validateShanghaiCosUrl(data?.url, id);
      return validUrl ? { url: validUrl } : null;
    },
  };
}
