import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { createStudioCapabilities } from "../studio-capabilities.mjs";
import { createEncryptedKeyPools } from "../../../packages/security/src/key-pools.mjs";
test("image capability uses image-only catalog on Creative key, refuses revoked/unsupported catalog and never generates", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "studio-cap-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const pools = createEncryptedKeyPools({
    file: join(root, "keys"),
    key: randomBytes(32).toString("base64"),
  });
  const key = await pools.add({
    group: "creative",
    provider: "hubmodel",
    label: "Image-only fixture",
    secret: "studio-capabilities-fixture-not-real",
    dailyLimit: 2,
  });
  let catalog = ["gpt-image-2"],
    calls = 0;
  const cap = createStudioCapabilities({
    keyPools: pools,
    fetchImpl: async (url, opts) => {
      calls++;
      assert.equal(opts.method, "GET");
      assert(url.endsWith("/v1/models"));
      return Response.json({ data: catalog.map((id) => ({ id })) });
    },
  });
  const status = await cap.status();
  assert.deepEqual(status.models, ["gpt-image-2"]);
  assert.equal(status.group, "creative");
  assert.equal((await cap.select()).id, key.id);
  assert.equal(calls, 1);
  await cap.status();
  assert.equal(calls, 1);
  await cap.authorize(key, "gpt-image-2");
  assert.equal(calls, 2);
  catalog = ["unrelated-chat-model"];
  await assert.rejects(cap.authorize(key, "gpt-image-2"), {
    code: "IMAGE_MODEL_NOT_AVAILABLE",
  });
  await pools.update({ id: key.id, enabled: false });
  assert.equal((await cap.status()).configured, false);
});

// Router A Fase 1: kelompok Creative/Video digabung; pemilihan mengikuti
// urutan route video; fallback hanya ke key yang katalog live-nya punya
// model untuk layanan itu; tanpa key bermodel -> no_available_key.
// Dramasaku: HANYA Hubmodel. Katalog dibedakan per key lewat secret
// (Authorization Bearer) karena semua key memakai endpoint yang sama.
async function fixturePools(t) {
  const root = await mkdtemp(join(tmpdir(), "studio-cap-router-a-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return createEncryptedKeyPools({
    file: join(root, "keys"),
    key: randomBytes(32).toString("base64"),
  });
}
function catalogFetch(catalogsBySecret) {
  return async (url, opts) => {
    const secret = String(opts?.headers?.authorization || "").replace(
      /^Bearer /,
      "",
    );
    const ids = catalogsBySecret[secret] || [];
    return Response.json({ data: ids.map((id) => ({ id })) });
  };
}

test("Isolasi kunci Foto: tanpa key Creative, layanan gambar TIDAK fallback ke key Video", async (t) => {
  const pools = await fixturePools(t);
  await pools.add({
    group: "video",
    provider: "hubmodel",
    label: "Video-only fixture",
    secret: "router-a-video-only-fixture-not-real",
    dailyLimit: 5,
  });
  const cap = createStudioCapabilities({
    keyPools: pools,
    fetchImpl: catalogFetch({
      "router-a-video-only-fixture-not-real": ["gpt-image-2"],
    }),
    routeProviders: () => ["hubmodel"],
  });
  const status = await cap.status();
  assert.equal(status.configured, false);
  assert.equal(status.provider, null);
  assert.deepEqual(status.models, []);
  assert.equal(await cap.select({ service: "image" }), null);
});

test("Router A: key aktif tanpa model gambar jatuh ke key berikut yang punya", async (t) => {
  const pools = await fixturePools(t);
  const hubKey = await pools.add({
    group: "video",
    provider: "hubmodel",
    label: "Hubmodel video fixture",
    secret: "router-a-hubmodel-fixture-not-real",
    dailyLimit: 5,
  });
  const creativeKey = await pools.add({
    group: "creative",
    provider: "hubmodel",
    label: "Hubmodel creative fixture",
    secret: "router-a-hubmodel-creative-fixture-not-real",
    dailyLimit: 5,
  });
  const cap = createStudioCapabilities({
    keyPools: pools,
    fetchImpl: catalogFetch({
      "router-a-hubmodel-fixture-not-real": [
        "deepseek-chat",
        "Seedance2.5 · 720P（全参考）",
      ],
      "router-a-hubmodel-creative-fixture-not-real": ["gpt-image-2"],
    }),
    routeProviders: () => ["hubmodel"],
  });
  // Gambar: key video tidak punya model gambar -> jatuh ke key Creative.
  const image = await cap.status();
  assert.equal(image.provider, "hubmodel");
  assert.deepEqual(image.models, ["gpt-image-2"]);
  assert.equal((await cap.select({ service: "image" })).id, creativeKey.id);
  // LLM: key video punya deepseek-chat -> tetap key video.
  const llm = await cap.status({ service: "llm" });
  assert.equal(llm.provider, "hubmodel");
  assert.deepEqual(llm.models, []);
  assert.ok(llm.catalogModels.includes("deepseek-chat"));
  assert.equal((await cap.select({ service: "llm" })).id, hubKey.id);
  await cap.authorize(hubKey, "deepseek-chat", { service: "llm" });
});

test("Router A: tidak ada key bermodel -> no_available_key, bukan diam-diam provider lain", async (t) => {
  const pools = await fixturePools(t);
  await pools.add({
    group: "video",
    provider: "hubmodel",
    label: "Hubmodel video fixture",
    secret: "router-a-hubmodel-nomodel-not-real",
    dailyLimit: 5,
  });
  const cap = createStudioCapabilities({
    keyPools: pools,
    fetchImpl: catalogFetch({
      "router-a-hubmodel-nomodel-not-real": ["Seedance2.5 · 720P（全参考）"],
    }),
    routeProviders: () => ["hubmodel"],
  });
  const image = await cap.status();
  assert.equal(image.configured, false);
  assert.equal(image.state, "no_available_key");
  assert.equal(image.provider, null);
  assert.equal(await cap.select({ service: "image" }), null);
});

test("Routing per-key: provider rute tanpa key jatuh kembali ke hubmodel (key Foto/creative)", async (t) => {
  const pools = await fixturePools(t);
  const hubKey = await pools.add({
    group: "creative",
    provider: "hubmodel",
    label: "Hubmodel photo fixture",
    secret: "router-a-hubmodel-fallback-fixture-not-real",
    dailyLimit: 5,
  });
  // Konsol baru: route aktif menunjuk provider tanpa key — hanya ada key Hubmodel.
  // Layanan gambar tidak boleh mati hanya karena provider rute tidak punya key.
  const cap = createStudioCapabilities({
    keyPools: pools,
    fetchImpl: catalogFetch({
      "router-a-hubmodel-fallback-fixture-not-real": ["gpt-image-2"],
    }),
    routeProviders: () => ["openai"],
  });
  const image = await cap.status();
  assert.equal(image.provider, "hubmodel");
  assert.deepEqual(image.models, ["gpt-image-2"]);
  assert.equal((await cap.select({ service: "image" })).id, hubKey.id);
});

test("Dramasaku detects a shared Hubmodel key without treating a different provider as image routing", async (t) => {
  const pools = await fixturePools(t);
  const key = await pools.add({group:"video",provider:"hubmodel",label:"Shared Hubmodel",secret:"shared-fixture-hubmodel-not-real",dailyLimit:null});
  await pools.add({group:"video",provider:"888api",label:"Separate 888API",secret:"shared-fixture-888-not-real",dailyLimit:null});
  const calls=[];
  const cap=createStudioCapabilities({keyPools:pools,sharedImageKey:true,routeProviders:()=>["888api"],
    fetchImpl:async(url,opts)=>{calls.push([url,opts.method]);return Response.json({data:[{id:"gpt-image-2"},{id:"some-video-model"}]});}});
  assert.deepEqual((await cap.status()).models, ["gpt-image-2"]);
  assert.equal((await cap.select({service:"image"})).id,key.id);
  assert.deepEqual(calls,[["https://huatianli.cc/v1/models","GET"]]);
  await pools.update({id:key.id,enabled:false});
  assert.equal((await cap.status()).configured,false);
  assert.equal(calls.length,1);
});
