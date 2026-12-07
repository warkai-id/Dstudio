/** Regresi: skrip klien 404 (2 Des 2026, PC Mas 15:03 WIB).
 *  ui.html memuat /video-mentions.js dan /video-control-client.js, tapi
 *  server.mjs TIDAK punya route untuk keduanya (server hanya melayani
 *  daftar eksplisit per file) — browser menerima 404 JSON, skrip tidak
 *  jalan, `sdPromptPaint is not defined` di app.js:268 mematikan rantai
 *  refresh, banner mentok "Status Hubmodel belum dimuat" dan tombol
 *  Hasilkan terkunci — di Mac maupun PC, sejak alignment (video-mentions
 *  baru) dan reset (video-control-client.js ganti nama dari video-control.js).
 *  Aragi punya route /video-mentions.js (server.mjs:289); Dramasaku
 *  kehilangan keduanya saat porting. Tes ini mengunci: setiap <script src>
 *  di ui.html + setiap import() dinamis di klien harus punya route dan
 *  benar-benar terlayani 200 oleh server yang sedang jalan. */
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createLocalConsole } from "../server.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const load = (name) => readFile(join(root, name), "utf8");

// Skrip operator (routing/kredit) hanya dilayani setelah login — sama
// seperti admin-keys.js dan credits.js.
const POST_AUTH = new Set([
  "/admin-keys.js",
  "/provider-cards.mjs",
  "/credits.js",
  "/video-control-client.js",
  "/video-gate-panel.js",
]);

async function clientScripts() {
  const ui = await load("ui.html");
  const srcs = [...ui.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(srcs.length >= 10, `ui.html harus memuat >=10 skrip, dapat ${srcs.length}`);
  // Import dinamis di klien (bukan di test/server).
  const files = (await readdir(root)).filter((f) => f.endsWith(".js"));
  const dynamic = new Set();
  for (const f of files) {
    for (const m of (await load(f)).matchAll(/import\(["']([^"']+)["']\)/g)) dynamic.add(m[1]);
  }
  return { srcs, dynamic: [...dynamic] };
}

test("statis: seluruh skrip klien .js bebas SyntaxError", async () => {
  const files = (await readdir(root)).filter((f) => f.endsWith(".js"));
  assert.ok(files.includes("workflow.js"));
  for (const f of files) {
    const code = await load(f);
    assert.doesNotThrow(() => new vm.Script(code, { filename: f }), `SyntaxError di ${f}`);
  }
});

test("statis: setiap skrip ui.html + import dinamis punya route di server.mjs", async () => {
  const server = await load("server.mjs");
  const { srcs, dynamic } = await clientScripts();
  assert.ok(srcs.includes("/video-mentions.js"), "ui.html harus memuat video-mentions.js");
  assert.ok(srcs.includes("/video-control-client.js"), "ui.html harus memuat video-control-client.js");
  for (const src of [...srcs, ...dynamic]) {
    if (src === "/dramasaku-logo.png") {
      assert.ok(server.includes(`p==='${src}'`), `${src} harus punya route`);
      continue;
    }
    if (src.startsWith("/workflow-core/")) {
      assert.match(server, /workflow-core.*\.mjs/, `${src} harus dilayani route workflow-core`);
      continue;
    }
    assert.ok(server.includes(`p==='${src}'`), `${src} dimuat klien tapi TIDAK punya route di server.mjs`);
  }
});

async function harness() {
  const dir = await mkdtemp(join(tmpdir(), "dramasaku-client-scripts-"));
  const provider = async (url) => {
    if (new URL(url).pathname.endsWith("/models")) return Response.json({ data: [] });
    return Response.json({ status: "completed" });
  };
  const app = createLocalConsole({
    port: 44000 + Math.floor(Math.random() * 9000), managedVideo: true,
    adminToken: "test-client-scripts-admin-token-12345", vaultKey: randomBytes(32).toString("base64"),
    vaultFile: join(dir, "secret.enc.json"), videoEnabled: true, videoCapabilityVerified: true,
    videoFetchImpl: provider, videoMediaHosts: [], channelFetch: provider,
    keyTestFetchImpl: provider, channelMediaHosts: { hubmodel: [] },
  });
  await app.listen();
  const base = `http://127.0.0.1:${app.server.address().port}`;
  let cookie = "";
  async function get(path, withCookie = false) {
    const r = await fetch(base + path, { headers: { ...(withCookie && cookie ? { cookie } : {}), origin: base } });
    return { status: r.status, type: r.headers.get("content-type") };
  }
  async function login() {
    const r = await fetch(base + "/api/login", { method: "POST",
      headers: { origin: base, "content-type": "application/json" },
      body: JSON.stringify({ token: "test-client-scripts-admin-token-12345" }) });
    assert.equal(r.status, 200, "login harness harus berhasil");
    const set = r.headers.get("set-cookie");
    if (set?.startsWith("ds_session=")) cookie = set.split(";")[0];
    assert.ok(cookie, "login harus memberi cookie sesi");
  }
  const close = async () => {
    await new Promise((resolve) => app.server.close(resolve));
    await app.videoEngine.close();
    await rm(dir, { recursive: true, force: true });
  };
  return { get, login, close };
}

test("live: semua skrip ui.html terlayani 200 (publik tanpa login, operator setelah login)", async (t) => {
  const h = await harness();
  t.after(h.close);
  const { srcs, dynamic } = await clientScripts();
  const js = [...srcs, ...dynamic].filter((s) => s.endsWith(".js") || s.endsWith(".mjs"));
  // Tanpa login: skrip publik 200, skrip operator 401 (bukan 404).
  for (const src of js) {
    const r = await h.get(src);
    if (POST_AUTH.has(src)) {
      assert.equal(r.status, 401, `${src} tanpa login harus 401, dapat ${r.status}`);
    } else {
      assert.equal(r.status, 200, `${src} tanpa login harus 200, dapat ${r.status}`);
      assert.match(r.type || "", /javascript/, `${src} harus text/javascript`);
    }
  }
  // Setelah login: SEMUA skrip 200 + text/javascript.
  await h.login();
  for (const src of js) {
    const r = await h.get(src, true);
    assert.equal(r.status, 200, `${src} setelah login harus 200, dapat ${r.status}`);
    assert.match(r.type || "", /javascript/, `${src} harus text/javascript`);
  }
});
