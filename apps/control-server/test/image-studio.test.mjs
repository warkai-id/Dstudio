import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { normalizeImageSpec, compileImagePrompt } from "../../../packages/workflow/src/image.mjs";
import { importImage } from "../image-import.mjs";

const execFileAsync = promisify(execFile);
const pngB64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const pngBytes = Buffer.from(pngB64, "base64");
const id = (c) => c.repeat(24);
const imageAsset = (name) => ({ id: id("b"), kind: "image", name });
const resolveOf = (assets) => (assetId) =>
  assets.find((a) => a.id === assetId) || null;

// compileImagePrompt: struktur prompt terstruktur Dramasaku.
test("compile: prompt terstruktur tanpa referensi dan tanpa grade", () => {
  const prompt = compileImagePrompt("Kinan di dapur pagi hari", {}, resolveOf([]));
  assert.match(prompt, /^STILL IMAGE · Medium; framing Single; angle Eye level\./);
  assert.match(prompt, /Compose a single still frame, not a camera-movement sequence\./);
  assert.match(prompt, /VISUAL BRIEF: Kinan di dapur pagi hari/);
  assert.doesNotMatch(prompt, /REFERENCE ORDER/);
  assert.doesNotMatch(prompt, /COLOR GRADING/);
  assert.ok(prompt.length <= 20000);
});

test("compile: referensi memakai tag @Image N kapital + spasi, berurutan", () => {
  const assets = [imageAsset("kinan.png"), { id: id("c"), kind: "image", name: "dapur.png" }];
  const prompt = compileImagePrompt("Kinan di dapur", { references: [id("b"), id("c")] }, resolveOf(assets));
  assert.match(prompt, /REFERENCE ORDER: @Image 1 = kinan\.png; @Image 2 = dapur\.png\./);
  assert.doesNotMatch(prompt, /@image1|@Image1/);
});

test("compile: kunci grade lama diterima tapi diabaikan (daftar grade dihapus)", () => {
  // Keputusan Mas 2 Des 2026: daftar grade dihapus — tidak ada lagi baris
  // COLOR GRADING; kunci grade dari draf lama tidak ditolak, hanya dibuang.
  const prompt = compileImagePrompt("Potret", { grade: "" }, resolveOf([]));
  assert.doesNotMatch(prompt, /COLOR GRADING/);
  const spec = normalizeImageSpec({ grade: "Tidak ada" });
  assert.equal(spec.grade, undefined);
  assert.equal(spec.size, "Medium");
});

test("compile: referensi maks 10, duplikat ditolak", () => {
  const ten = Array.from({ length: 10 }, (_, i) => (i + 1).toString(16).padStart(24, "a"));
  assert.equal(normalizeImageSpec({ references: ten }).references.length, 10);
  const eleven = [...ten, "f".repeat(24)];
  assert.throws(
    () => normalizeImageSpec({ references: eleven }),
    (e) => e.code === "IMAGE_DIRECTION_INVALID",
  );
  assert.throws(
    () => normalizeImageSpec({ references: [id("b"), id("b")] }),
    (e) => e.code === "IMAGE_DIRECTION_INVALID",
  );
  // Referensi bukan id 24-hex ditolak.
  assert.throws(
    () => normalizeImageSpec({ references: ["kinan"] }),
    (e) => e.code === "IMAGE_DIRECTION_INVALID",
  );
});

test("compile: prompt >20000 ditolak, bukan dipotong", () => {
  // Brief tepat 20000 karakter lolos validasi brief, tapi prompt terstruktur
  // (header + VISUAL BRIEF) melewati 20000 -> IMAGE_PROMPT_TOO_LONG.
  assert.throws(
    () => compileImagePrompt("x".repeat(20000), {}, resolveOf([])),
    (e) => e.code === "IMAGE_PROMPT_TOO_LONG",
  );
  // Brief lebih dari 20000 karakter ditolak di awal.
  assert.throws(
    () => compileImagePrompt("x".repeat(20001), {}, resolveOf([])),
    (e) => e.code === "IMAGE_DIRECTION_INVALID",
  );
  // Brief kosong ditolak.
  assert.throws(
    () => compileImagePrompt("   ", {}, resolveOf([])),
    (e) => e.code === "IMAGE_DIRECTION_INVALID",
  );
});

test("compile: referensi bukan gambar atau hilang ditolak", () => {
  assert.throws(
    () => compileImagePrompt("Kinan", { references: [id("b")] }, () => ({ id: id("b"), kind: "video", name: "klip.mp4" })),
    (e) => e.code === "IMAGE_REFERENCE_MISSING",
  );
  assert.throws(
    () => compileImagePrompt("Kinan", { references: [id("b")] }, resolveOf([])),
    (e) => e.code === "IMAGE_REFERENCE_MISSING",
  );
});

// importImage: normalisasi referensi di server.
test("importImage: PNG kecil 1x1 lolos apa adanya, nama dipertahankan", async () => {
  const result = await importImage(pngBytes, "kinan.png");
  assert.equal(result.converted, false);
  assert.equal(result.name, "kinan.png");
  assert.deepEqual(result.bytes, pngBytes);
});

test("live image import normalizes a valid WebP to PNG; general import preserves it", async (t) => {
  const {execFileSync}=await import('node:child_process');
  try{execFileSync("ffmpeg",["-version"]);}catch{t.skip("FFmpeg unavailable");return;}
  const bytes=execFileSync("ffmpeg",["-v","error","-f","image2pipe","-i","pipe:0","-frames:v","1","-c:v","libwebp","-f","webp","pipe:1"],{input:pngBytes});
  assert.equal((await importImage(bytes,"ref.webp")).converted,false);
  const result=await importImage(bytes,"ref.webp",{normalizeWebp:true});
  assert.equal(result.converted,true);assert.equal(result.name,"ref.png");
  assert.equal(result.bytes.toString("ascii",1,4),"PNG");
});

test("importImage: buffer bukan gambar ditolak", async () => {
  await assert.rejects(
    importImage(Buffer.from("bukan gambar sama sekali...."), "catatan.txt"),
    (e) => e.code === "IMAGE_FORMAT_UNSUPPORTED",
  );
  await assert.rejects(
    importImage(Buffer.alloc(5), "kecil.png"),
    (e) => e.code === "IMAGE_IMPORT_MAX_20MB",
  );
});

test("importImage: BMP 12 MB dinormalisasi ke PNG kecil", async (t) => {
  let bmp;
  try {
    const { stdout } = await execFileAsync("ffmpeg", [
      "-v", "error",
      "-f", "lavfi", "-i", "color=c=red:s=2000x2000",
      "-frames:v", "1", "-f", "image2pipe", "-vcodec", "bmp", "-",
    ], { maxBuffer: 64 * 1024 * 1024, encoding: "buffer" });
    bmp = stdout;
  } catch {
    t.skip("ffmpeg tidak tersedia untuk membuat BMP uji");
    return;
  }
  assert.ok(bmp.length > 10 * 1024 * 1024, `BMP uji ${bmp.length} byte`);
  const result = await importImage(bmp, "bidang-merah.bmp");
  assert.equal(result.converted, true);
  assert.equal(result.name, "bidang-merah.png");
  assert.ok(result.bytes.length <= 10 * 1024 * 1024);
  assert.ok(result.bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));
});

test("importImage: PNG >10 MB yang tak termampatkan ditolak", async (t) => {
  let noisy;
  try {
    const { stdout } = await execFileAsync("ffmpeg", [
      "-v", "error",
      "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "2000x2000",
      "-i", "/dev/urandom",
      "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-",
    ], { maxBuffer: 64 * 1024 * 1024, encoding: "buffer" });
    noisy = stdout;
  } catch {
    t.skip("ffmpeg tidak tersedia untuk membuat PNG uji");
    return;
  }
  assert.ok(noisy.length > 10 * 1024 * 1024, `PNG uji ${noisy.length} byte`);
  await assert.rejects(
    importImage(noisy, "acak.png"),
    (e) => e.code === "IMAGE_NORMALIZED_MAX_10MB",
  );
});

// Aturan slot attach (maks 10): diekstrak langsung dari image-studio.js
// (penanda __ATTACH_SLOT_BEGIN__/__ATTACH_SLOT_END__) supaya yang diuji
// adalah kode yang dikirim, bukan salinan di tes.
async function loadAttachSlot() {
  const source = await readFile(new URL("../image-studio.js", import.meta.url), "utf8");
  const begin = source.indexOf("/* __ATTACH_SLOT_BEGIN__ */");
  const end = source.indexOf("/* __ATTACH_SLOT_END__ */");
  assert.ok(begin !== -1 && end > begin, "penanda attachSlot tidak ditemukan");
  const fnSource = source.slice(begin, end);
  return new Function(`${fnSource}; return attachSlot;`)();
}

test("slot attach: isi slot kosong, duplikat ditolak, maks 10", async () => {
  const attachSlot = await loadAttachSlot();
  const resolve = (assetId) => ({ id: assetId, kind: "image", name: assetId + ".png" });
  let slots = [{ assetId: null }];
  let r = attachSlot(slots, id("a"), resolve);
  assert.equal(r.ok, true);
  assert.deepEqual(r.slots, [{ assetId: id("a") }]);
  slots = r.slots;
  r = attachSlot(slots, id("a"), resolve);
  assert.equal(r.ok, false);
  assert.equal(r.error, "Gambar sudah dilampirkan.");
  assert.deepEqual(r.slots, slots);
  // Bukan gambar ditolak tanpa pesan (tombol lampirkan tidak tampil untuk non-gambar).
  r = attachSlot(slots, id("b"), () => ({ id: id("b"), kind: "video", name: "klip.mp4" }));
  assert.equal(r.ok, false);
  assert.equal(r.error, null);
  // Isi sampai 10, gambar ke-11 ditolak.
  slots = [{ assetId: null }];
  for (let i = 0; i < 10; i++) {
    r = attachSlot(slots, (i + 1).toString(16).padStart(24, "0"), resolve);
    assert.equal(r.ok, true, `slot ${i + 1} harus diterima`);
    slots = r.slots;
  }
  assert.equal(slots.length, 10);
  r = attachSlot(slots, "f".repeat(24), resolve);
  assert.equal(r.ok, false);
  assert.equal(r.error, "Maksimal 10 gambar referensi.");
});

// Kebersihan porting: tidak ada jejak brand/provider lain di file produk.
test("porting: tidak ada string Aragi/888api di file gambar", async () => {
  for (const file of ["../image-studio.js", "../image-import.mjs"]) {
    const source = await readFile(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /Aragi/i, file);
    assert.doesNotMatch(source, /888api/i, file);
    assert.doesNotMatch(source, /888API/, file);
    assert.doesNotMatch(source, /aiide/i, file);
    assert.doesNotMatch(source, /openai/i, file);
  }
  const studio = await readFile(new URL("../image-studio.js", import.meta.url), "utf8");
  assert.match(studio, /window\.DramasakuImageStudio/);
  assert.doesNotMatch(studio, /window\.AragiImageStudio/);
  assert.doesNotMatch(studio, /\/api\/images\/preview/);
  assert.match(studio, /\/api\/images\/jobs/);
  assert.match(studio, /dramasaku-gambar-/);
  assert.match(studio, /\/api\/images\/generate/);
  assert.match(studio, /\/api\/image-studio\/import/);
  assert.match(studio, /\/workflow-core\/image\.mjs/);
});
