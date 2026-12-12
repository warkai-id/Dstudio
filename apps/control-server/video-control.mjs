import {
  profiles,
  routeNames,
  videoError,
  HT25_OFFICIAL_CHAIN_LIVE_ID,
} from "../../packages/providers/src/video-routes.mjs";
export const terminal = new Set(["ready", "failed", "expired", "cancelled"]);
export const ownerOf = (job) => job.ownerId ?? "local-admin";
export const providerOf = (job) => job.provider ?? "hubmodel";
export const openJob = (job) =>
  job.source !== "imported" && !terminal.has(job.status);
export const usesSlot = (job) =>
  openJob(job) && !job.autoClosedAt && !["waiting", "download_pending"].includes(job.status);
// Plafon per klip (Rp50.000, diputuskan 30 Nov 2026; sebelumnya Rp30.000).
export const clipLimit = 50000;

// Routing per-key (spec 1 Des 2026): model yang bisa dipakai dari satu
// provider = daftar statis di bawah; admin mengontrol On/Off per model
// (route.models, default ON). Model yang tidak ada di katalog live key
// tetap tidak akan tampil — penyaringan live ada di channelModelIds.
export function routeModelIds(provider) {
  return profiles.filter((m) => m.provider === provider).map((m) => m.id);
}
export function modelEnabled(route, modelId) {
  // Tanpa entri = ON (kompatibel dengan control lama sebelum ada sakelar).
  return route?.models?.[modelId]?.enabled !== false;
}
export function enabledRouteModels(provider, route) {
  return routeModelIds(provider).filter((id) => modelEnabled(route, id));
}
// Metadata model per rute untuk UI admin (form Pengaturan provider +
// kartu provider): label + spesifikasi + status sakelar saat ini.
export function routeModels(provider, route) {
  const source = profiles.filter((m) => m.provider === provider);
  return source.map((m) => ({
    id: m.id,
    label: m.label,
    resolutions: m.resolutions,
    minDuration: m.minDuration,
    maxDuration: m.maxDuration,
    maxImages: m.maxImages,
    maxVideos: m.maxVideos,
    maxAudios: m.maxAudios,
    enabled: modelEnabled(route, m.id),
  }));
}
function defaultRoute(priority) {
  return {
    enabled: false,
    limit: 1,
    priority,
    quote: null,
    credit: null,
    // Auto-approve (Mode Go-Live): sakelar per-route, default MATI.
    autoApprove: false,
  };
}
// Stored control lama bisa berisi rute yang sudah dihapus
// atau belum berisi rute baru (hubmodel). Normalisasi: tambah rute yang
// hilang (default), buang rute yang tidak ada di routeNames, perbaiki
// mode/manual yang tidak valid — tanpa mengubah pilihan admin yang lain.
export function normalizeControl(control) {
  const input = control && typeof control === "object" ? control : {};
  const routes = {};
  for (const [index, id] of Object.keys(routeNames).entries()) {
    const kept = input.routes?.[id];
    routes[id] = {
      ...defaultRoute(index + 1),
      ...(kept && typeof kept === "object" ? kept : {}),
      priority:
        Number.isInteger(kept?.priority) &&
        kept.priority >= 1 &&
        kept.priority <= 10
          ? kept.priority
          : index + 1,
    };
  }
  return {
    mode: ["auto", "manual"].includes(input.mode) ? input.mode : "manual",
    manual: Object.hasOwn(routeNames, input.manual) ? input.manual : "hubmodel",
    routes,
  };
}
export function initialControl() {
  return normalizeControl({ mode: "manual", manual: "hubmodel", routes: {} });
}
export function settingsUpdate(current, input) {
  if (!input || !Object.hasOwn(routeNames, input.provider))
    throw videoError("VIDEO_ROUTE_INVALID");
  const {
    provider,
    enabled,
    limit,
    priority,
    quote,
    credit,
    mode,
    manual,
    autoApprove,
    models,
  } = input;
  if (autoApprove !== undefined && typeof autoApprove !== "boolean")
    throw videoError("VIDEO_ROUTE_INVALID");
  // Sakelar On/Off per model: kuncinya harus model provider itu, nilainya
  // {enabled:boolean}. Tanpa models = pertahankan yang tersimpan (klien
  // lama tidak boleh mematikan sakelar yang sudah dinyalakan admin).
  let nextModels;
  if (models !== undefined) {
    if (!models || typeof models !== "object" || Array.isArray(models))
      throw videoError("VIDEO_ROUTE_INVALID");
    const known = new Set(routeModelIds(provider));
    if (provider === "hubmodel") known.add(HT25_OFFICIAL_CHAIN_LIVE_ID);
    nextModels = {};
    for (const [id, value] of Object.entries(models)) {
      if (
        !known.has(id) ||
        !value ||
        typeof value !== "object" ||
        typeof value.enabled !== "boolean"
      )
        throw videoError("VIDEO_ROUTE_INVALID");
      nextModels[id] = { enabled: value.enabled };
    }
  }
  if (
    !["auto", "manual"].includes(mode) ||
    !Object.hasOwn(routeNames, manual) ||
    typeof enabled !== "boolean" ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 10 ||
    !Number.isInteger(priority) ||
    priority < 1 ||
    priority > 10 ||
    (quote !== null &&
      (!Number.isSafeInteger(quote) || quote <= 0 || quote > clipLimit)) ||
    (credit !== null &&
      (!Number.isSafeInteger(credit) || credit < 0 || credit > 1e10))
  )
    throw videoError("VIDEO_ROUTE_INVALID");
  if (enabled && (!quote || credit === null))
    throw videoError("VIDEO_BUDGET_REQUIRED");
  // shareCreative dari klien lama diabaikan diam-diam (A4): field ini tidak
  // lagi berpengaruh sejak Router A, dan tab lama tidak boleh gagal simpan.
  const currentRoute = current.routes[provider] ?? {};
  return normalizeControl({
    ...current,
    mode,
    manual,
    routes: {
      ...current.routes,
      // Klien lama yang tidak mengirim autoApprove tidak boleh mematikan
      // sakelar yang sudah dinyalakan admin: pertahankan nilai sekarang.
      [provider]: {
        enabled,
        limit,
        priority,
        quote,
        credit,
        autoApprove: autoApprove ?? currentRoute.autoApprove ?? false,
        ...(nextModels !== undefined
          ? { models: nextModels }
          : currentRoute.models !== undefined
            ? { models: currentRoute.models }
            : {}),
      },
    },
  });
}
export function routeSummary(control, jobs) {
  return Object.entries(control.routes).map(([id, route]) => ({
    id,
    label: routeNames[id],
    catalogModel: profiles.find((m) => m.provider === id)?.id ?? null,
    ...route,
    // Semua model OFF = rute tidak siap (spec §5.3).
    contractReady:
      profiles.some((m) => m.provider === id) &&
      enabledRouteModels(id, route).length > 0,
    modelList: routeModels(id, route),
    pending: jobs.filter((j) => providerOf(j) === id && j.status === "waiting")
      .length,
    running: jobs.filter((j) => providerOf(j) === id && usesSlot(j)).length,
  }));
}
export function queueInfo(j, jobs, route) {
  if (j.status !== "waiting") return {};
  const channel = jobs.filter((other) => providerOf(other) === providerOf(j));
  const position =
    channel.filter((other) => other.status === "waiting").indexOf(j) + 1;
  const samples = channel
    .filter((x) => x.model === j.model && x.status === "ready" && x.sentAt)
    .slice(-20)
    .map((x) => Date.parse(x.updatedAt) - Date.parse(x.sentAt))
    .filter((n) => n > 0)
    .sort((a, b) => a - b);
  const etaSeconds =
    samples.length >= 3
      ? Math.ceil(
          (samples[Math.floor(samples.length / 2)] *
            Math.ceil(position / route.limit)) /
            1000,
        )
      : null;
  return {
    position,
    etaSeconds: route.enabled ? etaSeconds : null,
    routePaused: !route.enabled,
  };
}
export function modelProvider(id) {
  return profiles.find((m) => m.id === id)?.provider ?? "hubmodel";
}
