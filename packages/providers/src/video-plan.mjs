// Katalog kontrak video Dramasaku (Hubmodel saja). Documentation-backed
// planning; tidak pernah melakukan network request. Model diambil dari
// profiles di video-routes.mjs (4 profil Hubmodel Seedance 2.5, 720p).
// Katalog live: GET https://huatianli.cc/v1/models (Periksa Koneksi).
import { profiles } from "./video-routes.mjs";
import { createHash } from "node:crypto";
import { isIP } from "node:net";

export const HUBMODEL_ORIGIN = "https://huatianli.cc";
export const VIDEO_MODES = Object.freeze([
  { id: "text_to_video", label: "Text → Video" },
  { id: "reference", label: "Multimodal Reference" },
]);
const ratios = ["16:9", "9:16", "1:1", "4:3", "3:4"];

export function videoCatalog() {
  const models = profiles.map((m) => ({
    id: m.id,
    label: m.label,
    family: m.provider === "888api" ? "external" : "seedance",
    modes: m.modes,
    provider: m.provider,
    minDuration: m.minDuration,
    maxDuration: m.maxDuration,
    durationStep: 1,
    supportsAutoDuration: false,
    resolutions: m.resolutions,
    ratioOptions: m.ratioOptions,
    maxImages: m.maxImages,
    maxVideos: m.maxVideos,
    maxAudios: m.maxAudios,
    maxTotalReferences: m.maxTotalReferences ?? null,
    minReferenceClipSeconds: m.minReferenceClipSeconds ?? null,
    maxReferenceClipSeconds: m.maxReferenceClipSeconds ?? null,
    maxReferenceVideoTotalSeconds: m.maxReferenceVideoTotalSeconds ?? null,
    maxReferenceAudioTotalSeconds: m.maxReferenceAudioTotalSeconds ?? null,
    maxReferenceImageBytes: m.maxReferenceImageBytes ?? null,
    maxReferenceVideoBytes: m.maxReferenceVideoBytes ?? null,
    maxReferenceAudioBytes: m.maxReferenceAudioBytes ?? null,
    referenceAudioFormats: m.referenceAudioFormats ?? ["audio/mpeg"],
    supportsAudio: m.supportsAudio,
    supportsWatermark: m.supportsWatermark,
    supportsSeed: false,
    supportsDraft: false,
    promptMaxChars: m.promptMaxChars,
    promptLimitVerified: m.promptLimitVerified === true,
    promptLimitSource: m.promptLimitSource ?? "app",
    liveVerified: m.liveVerified !== false,
    dispatchAllowed: m.dispatchAllowed !== false,
    minBillableDuration: m.minBillableDuration ?? null,
    note: m.note ?? (m.provider === "888api" ? "Profil 888API HappyWan-720p (720p)." : "Profil Hubmodel Seedance 2.5 (720p)."),
  }));
  return {
    provider: "hubmodel",
    status: "live_contract",
    paidCallsEnabled: false,
    liveVerified: false,
    verifiedAsOf: "2026-12-01",
    promptMaxChars: 20000,
    models,
    modes: VIDEO_MODES,
    aspectRatioPresets: [...ratios, "21:9"].map((id) => ({
      id,
      label: id,
      native: true,
    })),
    sourceUrls: ["https://huatianli.cc/docs/"],
    unsupportedReason:
      "Hanya model Hubmodel Seedance 2.5 (720p) yang aktif di Dramasaku.",
  };
}

const bad = (code) => {
  throw Object.assign(new Error(code), { code, status: 422 });
};
export const sha = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Store references only; never fetch a client-supplied URL. */
export function validateProviderReference(value, { allowAsset = true } = {}) {
  if (typeof value !== "string" || value.length > 2048)
    bad("VIDEO_REFERENCE_INVALID");
  const v = value.trim();
  if (allowAsset && /^(?:asset:\/\/)?mat_[A-Za-z0-9_-]{6,160}$/.test(v))
    return "asset://" + v.replace(/^asset:\/\//, "");
  let u;
  try {
    u = new URL(v);
  } catch {
    bad("VIDEO_REFERENCE_INVALID");
  }
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.port ||
    u.hash ||
    isIP(u.hostname) ||
    !u.hostname.includes(".") ||
    /(?:^|\.)(localhost|local|internal|test|invalid)$/.test(u.hostname) ||
    u.hostname === "metadata.google.internal" ||
    !/^\/[\w%/.,~+@!$&'()*;=:-]+$/i.test(u.pathname)
  )
    bad("VIDEO_REFERENCE_PUBLIC_HTTPS_REQUIRED");
  return u.href;
}

export class VideoError extends Error {
  constructor(code, status = null) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

/** Baca body JSON dari respons provider (maks 64 KB); bukan JSON = error. */
export async function responseJson(response) {
  const type = (response.headers?.get("content-type") || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (type !== "application/json")
    throw new VideoError("VIDEO_RESPONSE_NOT_JSON", response.status);
  const reader = response.body?.getReader?.();
  if (!reader) throw new VideoError("VIDEO_EMPTY_RESPONSE", response.status);
  const buffers = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 65536)
        throw new VideoError("VIDEO_RESPONSE_TOO_LARGE", response.status);
      buffers.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(buffers).toString("utf8"));
  } catch {
    throw new VideoError("VIDEO_BAD_JSON", response.status);
  }
}
