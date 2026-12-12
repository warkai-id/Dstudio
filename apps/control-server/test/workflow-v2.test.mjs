import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createWorkflowStore,
  validateWorkflow,
} from "../workflow-store.mjs";
import { createWorkspaceStore } from "../workspace.mjs";
import { createProductionStore } from "../production.mjs";
import { createProjectPackages } from "../project-package.mjs";
import { createSeedanceLocalStore } from "../../../packages/media/src/seedance-local-store.mjs";
import { createLocalTtsEngine } from "../tts-engine.mjs";

const fixture = new URL(
  "../../../examples/workflow-romcom.json",
  import.meta.url,
);
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVXsAAAAASUVORK5CYII=",
  "base64",
);
const video = await readFile(
  new URL("../../../fixtures/fixture-video.mp4", import.meta.url),
);

async function setupWorkflow(t) {
  const root = await mkdtemp(join(tmpdir(), "workflow-v2-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  let pins = 0;
  const files = new Map([
    [
      "a".repeat(24),
      {
        id: "a".repeat(24),
        kind: "image",
        projectId: "project-a",
        sha256: "b".repeat(64),
      },
    ],
  ]);
  const assets = {
    resolveAsset: (id) => files.get(id),
    inspectAsset: async (id) => files.get(id),
    pinMaster: async () => {
      pins++;
    },
  };
  const workspace = {
    read: async () => ({
      projectId: "project-a",
      workspace: { input: { projectName: "project-a" } },
    }),
  };
  const submitVideo = {
    prepare: async () => ({}),
    send: async () => ({ id: "job-fixture", status: "submitted" }),
  };
  const store = createWorkflowStore({ root, workspace, assets, submitVideo });
  const save = async (data) => {
    const r = await store.state();
    return store.save({
      projectId: r.projectId,
      expectedRevision: r.revision,
      data,
    });
  };
  return { store, save, files, pins: () => pins };
}

async function ready(x) {
  let data = JSON.parse(await readFile(fixture, "utf8"));
  for (const a of data.assets) {
    a.assetId = "a".repeat(24);
    a.sha256 = "b".repeat(64);
    a.choice = "existing";
  }
  for (const s of data.shots) s.storyboardAssetId = "a".repeat(24);
  data.rubric = Array.from({ length: 10 }, (_, i) => ({
    id: "QC" + i,
    text: "User criterion " + i,
  }));
  await x.save(data);
  data = (await x.store.state()).data;
  data.scores = data.rubric.map((r) => ({
    id: r.id,
    score: 8.5,
    evidence: "SC03-SH03 · approved storyboard evidence.",
  }));
  data.hardChecks = data.hardGoals.map((g) => ({
    id: g.id,
    pass: true,
    evidence: "Reviewed storyboard snapshot.",
  }));
  data.qcSource = "operator";
  return x.save(data);
}

test("workflow v2 draft defaults, clip validation and explicit field return", async (t) => {
  const x = await setupWorkflow(t);
  const d = (await x.store.state()).data;
  assert.equal(d.workflowVersion, 2);
  assert.equal(d.clipFormat, "single");
  assert.equal(d.clipLimit, 30);
  assert.deepEqual(d.referenceLibrary, []);
  assert.deepEqual(d.environmentGeometry, {
    layout: "",
    scale: "",
    anchors: "",
    axis: "",
  });
  assert.throws(() => validateWorkflow({ ...d, clipLimit: 3 }), {
    code: "WORKFLOW_CLIP_INVALID",
  });
  assert.throws(() => validateWorkflow({ ...d, clipLimit: 31 }), {
    code: "WORKFLOW_CLIP_INVALID",
  });
  assert.throws(() => validateWorkflow({ ...d, clipFormat: "bad" }), {
    code: "WORKFLOW_CLIP_INVALID",
  });
  const kept = validateWorkflow({ ...d, clipFormat: "multi", clipLimit: 4 });
  assert.equal(kept.clipFormat, "multi");
  assert.equal(kept.clipLimit, 4);
  assert.equal(kept.unknownField, undefined);
  const saved = await x.save({ ...d, strayField: "drop me" });
  assert.equal(saved.data.strayField, undefined);
  assert.equal(saved.data.workflowVersion, 2);
});

test("workflow v2 state publishes clips per shot with provider prompts", async (t) => {
  const x = await setupWorkflow(t);
  const r = await ready(x);
  // Fixture romcom adalah data v1 lama: versinya dipertahankan, tapi field
  // v2 tetap terisi default dan clip tetap diterbitkan.
  assert.equal(r.data.workflowVersion, 1);
  assert.equal(r.data.clipFormat, "single");
  assert.equal(r.clips.length, r.data.shots.length);
  assert.equal(r.clips[0].id, "CLIP-001");
  assert.deepEqual(r.clips[0].shotIds, [r.data.shots[0].id]);
  assert.equal(typeof r.clips[0].providerPrompt, "string");
  assert.ok(r.clips[0].providerPrompt.length > 0);
  assert.deepEqual(r.clips[0].issues, []);
  assert.equal(r.readiness.ready, true);
});

test("workflow v2 reference library add, remove and missing-asset readiness", async (t) => {
  const x = await setupWorkflow(t);
  let r = await x.store.state();
  r = await x.store.reference({
    projectId: r.projectId,
    expectedRevision: r.revision,
    assetId: "a".repeat(24),
  });
  assert.equal(r.data.referenceLibrary.length, 1);
  assert.equal(r.data.referenceLibrary[0].role, "prop");
  assert.equal(r.data.referenceLibrary[0].scope, "project");
  assert.equal(x.pins(), 1);
  const entryId = r.data.referenceLibrary[0].id;
  r = await x.store.removeReference({
    projectId: r.projectId,
    expectedRevision: r.revision,
    id: entryId,
  });
  assert.equal(r.data.referenceLibrary.length, 0);
  // Entry whose asset is gone blocks save and readiness.
  let d = (await x.store.state()).data;
  d.referenceLibrary = [
    {
      id: "R1",
      assetId: "a".repeat(24),
      sha256: "b".repeat(64),
      name: "gone.png",
      requirementId: null,
      role: "prop",
      scope: "project",
      sceneId: null,
      shotId: null,
    },
  ];
  x.files.delete("a".repeat(24));
  await assert.rejects(x.save(d), { code: "WORKFLOW_MASTER_MISSING" });
});

test("workflow v2 locked shot direction cannot change, importState clears QC", async (t) => {
  const x = await setupWorkflow(t);
  let r = await ready(x);
  let d = r.data;
  d.shots[0].direction = { locked: true };
  r = await x.save(d);
  assert.ok(r.data.shots[0].profileSnapshot);
  d = r.data;
  d.shots[0].direction = { ...d.shots[0].direction, move: "Slow Dolly In" };
  await assert.rejects(x.save(d), { code: "WORKFLOW_SHOT_LOCKED" });
  // importState memakai projectId hex 32-64 seperti paket tim asli.
  const hexProject = "a".repeat(32);
  const imported = await x.store.importState(hexProject, {
    ...r.data,
    title: "Imported copy",
  });
  assert.equal(imported.data.title, "Imported copy");
  assert.deepEqual(imported.data.scores, []);
  assert.equal(imported.data.qcSource, null);
  assert.equal(imported.data.reviewer, "");
  const importedAgain = await x.store.importState(hexProject, {
    ...imported.data,
    title: "Second copy",
  });
  assert.equal(importedAgain.history[0].note, "Sebelum impor workflow");
  assert.equal(importedAgain.revision, imported.revision + 1);
});

test("workflow v2 dispatch records clip id and shot ids", async (t) => {
  const x = await setupWorkflow(t);
  let r = await ready(x);
  r = await x.store.approve({
    projectId: r.projectId,
    expectedRevision: r.revision,
    reviewer: "Reviewer",
  });
  const firstClip = r.clips[0];
  r = await x.store.dispatch({
    projectId: r.projectId,
    expectedRevision: r.revision,
    shotId: firstClip.shotIds[0],
    token: "e".repeat(24),
    settings: {},
    consent: "I_ACCEPT_PROVIDER_CHARGES",
  });
  assert.equal(r.dispatches[0].clipId, firstClip.id);
  assert.deepEqual(r.dispatches[0].shotIds, firstClip.shotIds);
});

const creative = {
  projectName: "Workflow v2 QA",
  screenplay: "INT. STUDIO - DAY\nRANI\nAku pulang.\nRani masuk ke studio.",
  visualStyle: "Cinematic warm light",
  characters: [
    {
      name: "RANI",
      appearance: "Adult with dark hair",
      wardrobe: "Red jacket",
    },
  ],
  shotsPerScene: 1,
  durationSec: 5,
};

async function harness() {
  const root = await mkdtemp(join(tmpdir(), "studio-v2-"));
  const workspace = createWorkspaceStore({ file: join(root, "workspace.json") });
  const assets = createSeedanceLocalStore({ root: join(root, "assets") });
  await assets.init();
  const production = createProductionStore({
    root: join(root, "production"),
    workspace,
    assets,
  });
  await production.init();
  const tts = createLocalTtsEngine({
    root: join(root, "voice"),
    loadApiKey: async () => null,
  });
  await tts.init();
  const workflow = createWorkflowStore({
    root: join(root, "workflow"),
    workspace,
    assets,
    submitVideo: {
      prepare: async () => ({}),
      send: async () => ({ id: "job-fixture", status: "submitted" }),
    },
  });
  const packages = createProjectPackages({
    root,
    workspace,
    assets,
    production,
    tts,
    workflow,
  });
  await workspace.save(creative);
  const projectId = (await workspace.read()).projectId;
  return {
    root,
    workspace,
    assets,
    production,
    tts,
    workflow,
    packages,
    projectId,
    expected: async () => {
      const s = await production.state();
      return {
        expectedProjectHash: s.projectHash,
        expectedRevision: s.revision,
      };
    },
    close: () => rm(root, { recursive: true, force: true }),
  };
}

test("production brief stores imageSpec and motionSpec, pins masters, prunes deleted refs", async () => {
  const h = await harness();
  try {
    const img = await h.assets.addAsset(png, "frame.png", {
      projectId: h.projectId,
    });
    await h.assets.inspectAsset(img.id);
    const clip = await h.assets.addAsset(video, "move.mp4", {
      projectId: h.projectId,
    });
    await h.assets.inspectAsset(clip.id);
    let s = await h.production.brief({
      ...(await h.expected()),
      kind: "image",
      prompt: "A warm room.",
      imageSpec: { references: [img.id] },
    });
    assert.equal(s.briefs[0].imageSpec.references[0], img.id);
    assert.equal(
      h.assets.resolveAsset(img.id).retention,
      "project_master",
    );
    s = await h.production.brief({
      ...(await h.expected()),
      kind: "motion",
      prompt: "Slow push towards the door.",
      motionSpec: {
        mode: "reference",
        imageId: img.id,
        videoId: clip.id,
        cameraMove: "Slow push-in",
      },
    });
    assert.equal(s.briefs[0].motionSpec.imageId, img.id);
    assert.equal(s.briefs[0].motionSpec.videoId, clip.id);
    await assert.rejects(
      h.production.brief({
        ...(await h.expected()),
        kind: "motion",
        prompt: "Wrong kind.",
        imageSpec: { references: [img.id] },
      }),
      { code: "IMAGE_DIRECTION_INVALID" },
    );
    await assert.rejects(
      h.production.brief({
        ...(await h.expected()),
        kind: "image",
        prompt: "Wrong kind.",
        motionSpec: { mode: "camera", imageId: img.id },
      }),
      { code: "MOTION_INPUT_INVALID" },
    );
    await h.assets.removeAsset(img.id, h.projectId);
    await h.production.pruneMissingAssets();
    s = await h.production.state();
    const imageBrief = s.briefs.find((b) => b.kind === "image");
    assert.deepEqual(imageBrief.imageSpec.references, []);
    const motionBrief = s.briefs.find((b) => b.kind === "motion");
    assert.equal(motionBrief.motionSpec.imageId, null);
    assert.equal(motionBrief.motionSpec.videoId, clip.id);
  } finally {
    await h.close();
  }
});

test("team package v2 round-trip carries workflow and remaps brief references", async () => {
  const source = await harness();
  const target = await harness();
  try {
    const img = await source.assets.addAsset(png, "board.png", {
      projectId: source.projectId,
    });
    await source.assets.inspectAsset(img.id);
    await source.production.brief({
      ...(await source.expected()),
      kind: "image",
      prompt: "Storyboard frame.",
      imageSpec: { references: [img.id] },
    });
    let w = await source.workflow.state();
    const d = w.data;
    d.brief = "INT. ROOM - DAY\nAn adult woman waits by the door.";
    d.target.duration = 5;
    d.scenes = [{ id: "SC1", title: "Waiting", summary: "She waits." }];
    d.shots = [
      {
        id: "SH1",
        sceneId: "SC1",
        title: "Waiting",
        description: "An adult woman waits by the door.",
        duration: 5,
        dialogue: "",
        camera: "Locked medium shot.",
        audio: "Room ambience.",
        assetIds: [],
        storyboardAssetId: img.id,
        prompt: "",
      },
    ];
    w = await source.workflow.save({
      projectId: w.projectId,
      expectedRevision: w.revision,
      data: d,
    });
    assert.equal(w.data.workflowVersion, 2);
    const bundle = await source.packages.export();
    assert.equal(bundle.version, 2);
    assert.equal(bundle.payload.workflow.workflowVersion, 2);
    assert.deepEqual(bundle.payload.workflow.scores, []);
    assert.equal(bundle.payload.workflow.qcSource, null);
    assert.equal(bundle.payload.workflow.shots[0].storyboardAssetId, img.id);
    const state = await target.production.state();
    await target.packages.import({
      bundle,
      replace: true,
      expectedCurrentInputHash: state.projectHash,
      expectedProductionRevision: state.revision,
    });
    const result = await target.production.state();
    assert.equal(result.briefs[0].prompt, "Storyboard frame.");
    assert.notEqual(result.briefs[0].imageSpec.references[0], img.id);
    assert.deepEqual(
      (await target.assets.readAsset(result.briefs[0].imageSpec.references[0]))
        .bytes,
      png,
    );
    const imported = await target.workflow.state();
    assert.equal(imported.data.shots[0].id, "SH1");
    assert.equal(imported.data.workflowVersion, 2);
    assert.notEqual(imported.data.shots[0].storyboardAssetId, img.id);
    assert.deepEqual(
      (await target.assets.readAsset(imported.data.shots[0].storyboardAssetId))
        .bytes,
      png,
    );
    assert.equal(imported.data.scores.length, 0);
    const originalPrompt = "🎬".repeat(20000);
    const makeDetail = (prompt) => ({prompt,references:[{assetId:img.id,role:'reference_image'},{assetId:'f'.repeat(24),role:'reference_image'}]});
    await source.assets.addAsset(png,'render-one.png',{projectId:w.projectId,generationDetail:makeDetail(originalPrompt)});
    await source.assets.addAsset(png,'render-two.png',{projectId:w.projectId,generationDetail:makeDetail('Berbeda meski gambar sama.')});
    const v3=await source.packages.export();
    assert.equal(v3.version,3);
    const exported=v3.payload.assets.filter(a=>a.generationDetail);
    assert.equal(exported.length,2);
    assert.ok(exported.every(a=>a.generationDetail.references[1].assetId===null));
    const targetBefore=await target.production.state();
    await target.packages.import({bundle:v3,replace:true,expectedCurrentInputHash:targetBefore.projectHash,expectedProductionRevision:targetBefore.revision});
    const results=target.assets.listAssets().filter(a=>a.hasGenerationDetail).map(a=>target.assets.resolveAsset(a.id));
    assert.equal(results.length,2);
    assert.equal(results[0].sha256,results[1].sha256);
    const rendered=results.find(a=>a.generationDetail.prompt===originalPrompt);
    assert.ok(rendered);
    assert.notEqual(rendered.generationDetail.references[0].assetId,img.id);
    assert.equal(target.assets.resolveAsset(rendered.generationDetail.references[0].assetId).kind,'image');
    assert.equal(rendered.generationDetail.references[1].assetId,null);

  } finally {
    await source.close();
    await target.close();
  }
});

test("team package v1 without workflow still exports version 1", async () => {
  const root = await mkdtemp(join(tmpdir(), "studio-v2-v1-"));
  try {
    const workspace = createWorkspaceStore({
      file: join(root, "workspace.json"),
    });
    const assets = createSeedanceLocalStore({ root: join(root, "assets") });
    await assets.init();
    const production = createProductionStore({
      root: join(root, "production"),
      workspace,
      assets,
    });
    await production.init();
    const tts = createLocalTtsEngine({
      root: join(root, "voice"),
      loadApiKey: async () => null,
    });
    await tts.init();
    const packages = createProjectPackages({
      root,
      workspace,
      assets,
      production,
      tts,
    });
    await workspace.save(creative);
    const bundle = await packages.export();
    assert.equal(bundle.version, 1);
    assert.equal(bundle.payload.workflow, undefined);
    assert.equal(packages.preview(bundle).assets, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
