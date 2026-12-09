import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { previzTargets, planPreviz } from "../previz-plan.mjs";
import { createPrevizService } from "../previz-service.mjs";
import { extractWorkflowDocument } from "../workflow-documents.mjs";

const story = [
  "Rani berdiri di depan pintu rumah pada pagi hari.",
  "Ia menatap jalan yang masih sepi dan mengingat janji kemarin.",
  "Di dalam rumah, ibu menyiapkan sarapan sambil memanggil namanya.",
  "Rani tersenyum, mengambil tas, lalu melangkah keluar.",
  "Di halaman, tetangga menyapa dan bertanya tentang rencana hari ini.",
  "Rani menjawab singkat sambil menutup pagar perlahan.",
  "Langit mulai cerah ketika ia berjalan menuju halte.",
  "Di halte, seorang anak kecil menunggunya dengan buku di tangan.",
  "Mereka berbincang tentang sekolah dan mimpi masing-masing.",
  "Bus datang, dan Rani naik sambil melambaikan tangan.",
].join(" ");

function firstTarget() {
  const targets = previzTargets();
  assert(targets.length > 0);
  return targets[0];
}

test("previzTargets berisi profil Hubmodel & 888API (HappyWan-720p, Seedance 720p JM) mode reference dengan maxVideos>0 dan referenceSeconds null", () => {
  const targets = previzTargets();
  assert.equal(targets.length, 5);
  for (const t of targets) {
    assert.ok(["hubmodel", "888api"].includes(t.provider));
    assert(t.maxVideoReferences > 0);
    assert.equal(t.referenceSeconds, null);
    assert(t.minSeconds >= 1 && t.maxSeconds >= t.minSeconds);
    assert(t.ratios.length > 0);
    assert(t.ratios.every((r) => ["16:9", "9:16", "4:3", "3:4", "1:1", "21:9", "48:9"].includes(r)));
  }
  const hw = targets.find((t) => t.id === "HappyWan-720p");
  assert.ok(hw);
  assert.equal(hw.provider, "888api");
  assert.equal(hw.minSeconds, 2);
  assert.equal(hw.maxSeconds, 45);
  assert.deepEqual(hw.ratios, ["16:9", "9:16", "1:1", "4:3", "3:4"]);
  const jm = targets.find((t) => t.id === "seedance2.5-720p-jm");
  assert.ok(jm);
  assert.equal(jm.provider, "888api");
  assert.equal(jm.minSeconds, 4);
  assert.equal(jm.maxSeconds, 30);
  assert.deepEqual(jm.ratios, ["16:9", "9:16", "1:1", "21:9", "4:3", "3:4"]);
});

test("planPreviz auto: cerita 180 detik model Hubmodel (maks 30 dtk) menjadi 6 klip", () => {
  const target = firstTarget();
  assert.equal(target.maxSeconds, 30);
  const plan = planPreviz({
    story,
    model: target.id,
    ratio: target.ratios[0],
    seconds: 180,
  });
  assert.equal(plan.schema, "dramasaku.previz.plan.v1");
  assert.equal(plan.fps, 24);
  assert.equal(plan.durationSeconds, 180);
  assert.equal(plan.clips.length, 6);
  assert.equal(
    plan.clips.reduce((sum, c) => sum + c.durationSeconds, 0),
    180,
  );
  const durations = plan.clips.map((c) => c.durationSeconds);
  assert.equal(Math.max(...durations) - Math.min(...durations) <= 1, true);
  assert(plan.clips.every((c) => c.durationSeconds === 30));
  for (const c of plan.clips) {
    assert.equal(c.startFrame, c.startSeconds * 24);
    assert.equal(c.endFrameExclusive, c.endSeconds * 24);
    assert(c.shotIds.length > 0);
    assert.equal(c.status, "planned");
  }
  assert(plan.shots.length > 0);
  assert(plan.shots.every((s) => /^SH\d{3}$/.test(s.id)));
  assert.match(plan.storyHash, /^[a-f0-9]{64}$/);
  assert.equal(plan.clips[0].id, "CL001");
});

test("planPreviz auto membagi sisa detik ke klip pertama", () => {
  const target = firstTarget();
  const plan = planPreviz({
    story,
    model: target.id,
    ratio: target.ratios[0],
    seconds: 100,
  });
  // count = ceil(100/30) = 4; base = 25, extra = 0 -> 4 x 25
  assert.deepEqual(
    plan.clips.map((c) => c.durationSeconds),
    [25, 25, 25, 25],
  );
  const plan2 = planPreviz({
    story,
    model: target.id,
    ratio: target.ratios[0],
    seconds: 101,
  });
  // count = 4; base = 25, extra = 1 -> klip pertama 26 detik
  assert.deepEqual(
    plan2.clips.map((c) => c.durationSeconds),
    [26, 25, 25, 25],
  );
});

test("planPreviz menolak durasi yang tidak dapat dibagi sesuai batas model", () => {
  const target = previzTargets().find((t) => t.minSeconds === 5);
  assert(target);
  assert.throws(
    () =>
      planPreviz({
        story,
        model: target.id,
        ratio: target.ratios[0],
        seconds: 4,
      }),
    (e) => e.code === "PREVIZ_DURATION_UNREPRESENTABLE" && e.status === 422,
  );
});

test("planPreviz manual: total harus persis sama dengan durasi cerita", () => {
  const target = firstTarget();
  assert.throws(
    () =>
      planPreviz({
        story,
        model: target.id,
        ratio: target.ratios[0],
        seconds: 180,
        mode: "manual",
        manualClips: [
          { seconds: 30, direction: "Pembuka" },
          { seconds: 30, direction: "Tengah" },
          { seconds: 30, direction: "Akhir" },
        ],
      }),
    (e) => e.code === "PREVIZ_MANUAL",
  );
  const plan = planPreviz({
    story,
    model: target.id,
    ratio: target.ratios[0],
    seconds: 60,
    mode: "manual",
    manualClips: [
      { seconds: 30, direction: "Pembuka pagi" },
      { seconds: 30, direction: "Berangkat" },
    ],
  });
  assert.equal(plan.mode, "manual");
  assert.equal(plan.clips.length, 2);
  assert.equal(plan.clips[0].direction, "Pembuka pagi");
  assert.equal(plan.clips[1].direction, "Berangkat");
  assert.equal(
    plan.clips.reduce((sum, c) => sum + c.durationSeconds, 0),
    60,
  );
});

test("planPreviz menolak cerita lebih dari 24.000 karakter", () => {
  const target = firstTarget();
  assert.throws(
    () =>
      planPreviz({
        story: "x".repeat(24001),
        model: target.id,
        ratio: target.ratios[0],
        seconds: 180,
      }),
    (e) => e.code === "PREVIZ_STORY",
  );
});

test("previz service: targets selalu local_only; document TXT lolos; plan standalone", async () => {
  const service = createPrevizService({ workspace: { read: async () => null } });
  const targets = service.targets();
  assert.equal(targets.renderer, "local_only");
  assert.equal(targets.targets.length, 5);
  const doc = await service.document(Buffer.from(story, "utf8"), "txt");
  assert.equal(doc.text, story);
  const target = firstTarget();
  const plan = await service.plan({
    story,
    model: target.id,
    ratio: target.ratios[0],
    seconds: 60,
  });
  assert.deepEqual(plan.source, { kind: "standalone" });
});

test("previz service: document DOCX minimal lolos via extractWorkflowDocument", async () => {
  const xml =
    '<w:document><w:body><w:p><w:r><w:t>Rani berdiri di depan pintu.</w:t></w:r></w:p>' +
    "<w:p><w:r><w:t>Ia melangkah keluar.</w:t></w:r></w:p></w:body></w:document>";
  const service = createPrevizService({ workspace: { read: async () => null } });
  const doc = await service.document(makeDocx(xml), "docx");
  assert.equal(doc.text, "Rani berdiri di depan pintu.\nIa melangkah keluar.");
});

test("previz service: workflow cocok memberi source workflow; cerita berubah ditolak 409", async () => {
  const saved = {
    projectId: "proj-1",
    workspace: {
      input: { projectName: "Film Uji", screenplay: story },
    },
  };
  const service = createPrevizService({
    workspace: { read: async () => saved },
  });
  const target = firstTarget();
  const base = {
    story,
    model: target.id,
    ratio: target.ratios[0],
    seconds: 60,
  };
  const plan = await service.plan({
    ...base,
    workflow: { projectId: "proj-1", revision: 3 },
  });
  assert.deepEqual(plan.source, {
    kind: "workflow",
    projectId: "proj-1",
    revision: 3,
    title: "Film Uji",
  });
  await assert.rejects(
    service.plan({
      ...base,
      story: story + " Kalimat tambahan yang mengubah cerita.",
      workflow: { projectId: "proj-1", revision: 3 },
    }),
    (e) => e.code === "PREVIZ_WORKFLOW_CHANGED" && e.status === 409,
  );
  await assert.rejects(
    service.plan({
      ...base,
      workflow: { projectId: "proj-lain", revision: 3 },
    }),
    (e) => e.code === "PREVIZ_WORKFLOW_CHANGED" && e.status === 409,
  );
});

test("previz service: workflow store (bila diberikan) memverifikasi revisi", async () => {
  const state = {
    projectId: "wf-1",
    revision: 7,
    data: { title: "Alur Film", brief: story },
  };
  const service = createPrevizService({
    workspace: { read: async () => null },
    workflow: { state: async () => state },
  });
  const target = firstTarget();
  const plan = await service.plan({
    story,
    model: target.id,
    ratio: target.ratios[0],
    seconds: 60,
    workflow: { projectId: "wf-1", revision: 7 },
  });
  assert.deepEqual(plan.source, {
    kind: "workflow",
    projectId: "wf-1",
    revision: 7,
    title: "Alur Film",
  });
  await assert.rejects(
    service.plan({
      story,
      model: target.id,
      ratio: target.ratios[0],
      seconds: 60,
      workflow: { projectId: "wf-1", revision: 6 },
    }),
    (e) => e.code === "PREVIZ_WORKFLOW_CHANGED" && e.status === 409,
  );
});

test("extractWorkflowDocument langsung: TXT lolos, DOCX minimal lolos", async () => {
  const text = await extractWorkflowDocument(
    Buffer.from(story, "utf8"),
    "story.txt",
  );
  assert.equal(text, story);
  const xml =
    "<w:document><w:body><w:p><w:r><w:t>Halo dunia.</w:t></w:r></w:p></w:body></w:document>";
  assert.equal(
    await extractWorkflowDocument(makeDocx(xml), "story.docx"),
    "Halo dunia.",
  );
});

test("tidak ada string terlarang di file produk previz; UI studio dihapus", async () => {
  // Keputusan Mas 2 Des 2026: Previz dihapus dari menu Studio — klien
  // previz.js ikut dihapus; yang tersisa hanya backend rencana + ekspor JSON.
  for (const file of ["previz-plan.mjs", "previz-service.mjs"]) {
    const content = await readFile(new URL("../" + file, import.meta.url), "utf8");
    assert(!content.includes("Aragi"), file + " mengandung Aragi");
    assert(!content.includes("Warkai"), file + " mengandung Warkai");
    assert(!content.includes("4318"), file + " mengandung 4318");
  }
  await assert.rejects(readFile(new URL("../previz.js", import.meta.url), "utf8"));
  const ui = await readFile(new URL("../ui.html", import.meta.url), "utf8");
  assert(!ui.includes("previz"), "ui.html masih memuat Previz");
  assert(!ui.includes("Perencana Klip"), "panel Previz masih ada di UI");
});

// DOCX minimal (ZIP method stored, satu entri word/document.xml) supaya
// extractWorkflowDocument bisa diuji tanpa file fixture besar.
function makeDocx(xml) {
  const name = Buffer.from("word/document.xml", "utf8");
  const data = Buffer.from(xml, "utf8");
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0, 6);
  local.writeUInt16LE(0, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  const localPart = Buffer.concat([local, name, data]);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt32LE(0, 42);
  const centralPart = Buffer.concat([central, name]);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(centralPart.length, 12);
  eocd.writeUInt32LE(localPart.length, 16);
  return Buffer.concat([localPart, centralPart, eocd]);
}
