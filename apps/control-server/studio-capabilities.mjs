/** Reuse an eligible key from the merged Creative/Video pool, following the
 * active video route order (Router A Fase 1). Catalog reads never generate.
 * Image/LLM models are only ever taken from a provider's live /v1/models
 * catalog (Periksa Koneksi); a provider with no known model for a service
 * is skipped for that service, never silently replaced by another provider. */
import { createProviderConnectionTester } from "./provider-connection.mjs";
import { IMAGE_MODELS } from "../../packages/providers/src/image-plan.mjs";
// Model gambar yang diketahui per provider — HANYA dari katalog live yang
// sudah diverifikasi. Provider tanpa entri di sini dianggap tidak punya
// model gambar sampai Fase 0 mencatat katalognya (lihat spec Router A).
const IMAGE_MODELS_BY_PROVIDER = Object.freeze({ hubmodel: IMAGE_MODELS });
const CREATIVE_GROUPS = ["creative", "video"];
const IMAGE_ONLY_GROUPS = ["creative"];
export function isLlmModel(model) {
  return (
    typeof model === "string" &&
    /(deepseek|claude|gpt-|gemini|kimi|glm)/i.test(model) &&
    !/(image|audio|video|veo|sora)/i.test(model)
  );
}
export function createStudioCapabilities({
  keyPools,
  fetchImpl = fetch,
  clock = Date.now,
  // Urutan provider aktif, mengikuti route video (prioritas tertinggi dulu).
  // Default ["hubmodel"]: hanya Hubmodel yang aktif di Dramasaku.
  // allowVideoKey dihapus (Router A): kelompok Creative/Video tidak lagi
  // menggerbang routing — parameter lama diabaikan bila masih dikirim.
  routeProviders = () => ["hubmodel"],
  sharedImageKey = false,
} = {}) {
  const tester = createProviderConnectionTester({
      keyPools,
      fetchImpl,
      cooldownMs: 0,
    }),
    cache = new Map(),
    pending = new Map();
  async function candidates(service) {
    if (service === "image" && sharedImageKey) {
      // The current Image adapter belongs to Hubmodel. Never reuse a key across providers.
      const found = new Map();
      for (const group of CREATIVE_GROUPS) {
        const { selected } = await keyPools.preview(group, "hubmodel");
        if (selected) found.set(selected.id, { ...selected, group, provider: "hubmodel" });
      }
      const { pools } = await keyPools.list();
      for (const pool of pools)
        for (const key of pool.keys)
          if (CREATIVE_GROUPS.includes(pool.id) && key.provider === "hubmodel" &&
              key.enabled && (key.dailyLimit === null || key.remaining > 0) && !found.has(key.id))
            found.set(key.id, key);
      return [...found.values()];
    }
    let providers = routeProviders() || [];
    providers = [...new Set(providers.filter((p) => typeof p === "string"))];
    if (!providers.length) providers = ["hubmodel"];
    const groups = service === "image" ? IMAGE_ONLY_GROUPS : CREATIVE_GROUPS;
    const collect = async (list) => {
      const out = [];
      for (const provider of list)
        for (const group of groups) {
          const { selected } = await keyPools.preview(group, provider);
          if (selected) out.push({ ...selected, group, provider });
        }
      return out;
    };
    const list = await collect(providers);
    if (list.length) return list;
    // Tidak ada key untuk provider rute aktif — kembali ke Hubmodel
    // supaya layanan gambar/LLM tetap bisa memakai key yang sudah ada.
    if (!providers.includes("hubmodel")) return collect(["hubmodel"]);
    return list;
  }
  // service: "image" | "llm" | undefined. Dengan service, hanya key yang
  // katalog live-nya berisi model untuk layanan itu yang dikembalikan
  // (fallback antar provider per A3); tanpa service, key pertama yang ada.
  async function select({ service } = {}) {
    const list = await candidates(service);
    if (!service) return list[0] ?? null;
    for (const key of list) {
      const result = await check(key);
      if (result.state !== "connected") continue;
      const ids = result.modelIds || [];
      if (
        service === "image" &&
        (IMAGE_MODELS_BY_PROVIDER[key.provider] || []).some((m) =>
          ids.includes(m.id),
        )
      )
        return key;
      if (service === "llm" && ids.some(isLlmModel)) return key;
    }
    return null;
  }
  async function check(key, { fresh = false } = {}) {
    if (!fresh && cache.has(key.id) && clock() - cache.get(key.id).at < 30000)
      return cache.get(key.id).value;
    if (pending.has(key.id)) return pending.get(key.id);
    const promise = (async () => {
      let value;
      try {
        value = await tester.test({ keyId: key.id });
      } catch (e) {
        value = {
          state: "unavailable",
          errorCode: e.code || "KEY_CHECK_UNAVAILABLE",
          modelIds: [],
        };
      }
      cache.set(key.id, { at: clock(), value });
      return value;
    })();
    pending.set(key.id, promise);
    try {
      return await promise;
    } finally {
      pending.delete(key.id);
    }
  }
  async function status({ service = "image" } = {}) {
    const key = await select({ service });
    if (!key)
      return {
        configured: false,
        state: "no_available_key",
        provider: null,
        models: [],
        catalogModels: [],
      };
    const result = await check(key);
    const known = IMAGE_MODELS_BY_PROVIDER[key.provider] || [];
    return {
      configured: true,
      state: result.state,
      provider: key.provider,
      keyId: key.id,
      keyLabel: key.label,
      group: key.group,
      models:
        result.state === "connected"
          ? known
              .filter((m) => (result.modelIds || []).includes(m.id))
              .map((m) => m.id)
          : [],
      catalogModels: result.modelIds || [],
    };
  }
  async function authorize(key, model, { service = "image" } = {}) {
    const result = await check(key, { fresh: true });
    const code =
      service === "llm"
        ? "WORKFLOW_LLM_MODEL_NOT_AVAILABLE"
        : "IMAGE_MODEL_NOT_AVAILABLE";
    if (
      result.state !== "connected" ||
      !(result.modelIds || []).includes(model)
    )
      throw Object.assign(Error(code), { code, status: 403 });
    if (
      service === "image" &&
      (IMAGE_MODELS_BY_PROVIDER[key.provider] || []).length &&
      !(IMAGE_MODELS_BY_PROVIDER[key.provider] || []).some(
        (m) => m.id === model,
      )
    )
      throw Object.assign(Error("IMAGE_MODEL_NOT_AVAILABLE"), {
        code: "IMAGE_MODEL_NOT_AVAILABLE",
        status: 403,
      });
    if (service === "llm" && !isLlmModel(model))
      throw Object.assign(Error("WORKFLOW_LLM_MODEL"), {
        code: "WORKFLOW_LLM_MODEL",
        status: 422,
      });
  }
  async function readProviderCatalog(provider,{fresh=false}={}) {
    const {selected}=await keyPools.preview("video",provider);
    if(!selected)return {configured:false,state:"no_available_key",modelIds:[]};
    const result=await check({...selected,group:"video",provider},{fresh});
    return {configured:true,keyId:selected.id,state:result.state,modelIds:result.state==="connected"?(result.modelIds||[]):[]};
  }
  return { select, status, authorize, readProviderCatalog };
}
