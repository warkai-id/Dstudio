/** Studio Gerak — logika server (modul mandiri, tanpa route HTTP).
 * Port dari route motion referensi (server.mjs:605-613) ke
 * Dramasaku: Hubmodel saja, TTS OFF, plafon Rp50.000/klip, dana ditahan
 * sebelum generate (lewat videoEngine.submit). Route HTTP
 * (GET /api/motion/status, POST /api/motion/preview, POST /api/motion/generate)
 * dipasang di server.mjs oleh parent — modul ini hanya mengekspor
 * {status, preview, generate} (fungsi async biasa).
 */
import {
  compileMotion,
  normalizeMotionSpec,
} from "../../packages/workflow/src/motion.mjs";

const bad = (code, status = 422) =>
  Object.assign(new Error(code), { code, status });

export function createMotionService({
  videoEngine,
  seedance,
  currentProject,
  catalog,
} = {}) {
  if (
    !videoEngine ||
    typeof videoEngine.prepare !== "function" ||
    typeof videoEngine.submit !== "function" ||
    typeof videoEngine.motionJobs !== "function" ||
    typeof videoEngine.list !== "function" ||
    !seedance ||
    typeof seedance.resolveAsset !== "function" ||
    typeof currentProject !== "function"
  )
    throw bad("MOTION_SERVICE_CONFIG_INVALID", 500);
  const catalogValue = () =>
    typeof catalog === "function" ? catalog() : (catalog ?? null);
  const resolve = (id) => seedance.resolveAsset(id);

  async function status() {
    const projectId = await currentProject();
    const live = await videoEngine.list();
    const jobs = videoEngine.motionJobs(projectId);
    return {
      live: { ...live, jobs },
      catalog: catalogValue(),
      dedicatedMotionControl: false,
      dedicatedState: "MOTION_CONTROL_NOT_SUPPORTED",
      jobs,
    };
  }

  async function preview(body) {
    const projectId = await currentProject();
    const input = compileMotion(
      body?.prompt,
      body?.motionSpec,
      body?.settings ?? {},
      resolve,
    );
    // prepare TANPA forDispatch dan TANPA resolver sendiri:
    // - compileVideo hanya mengembalikan missingReferences bila forDispatch
    //   tidak di-set; dengan forDispatch ia melempar
    //   VIDEO_LOCAL_ASSETS_NEED_PUBLIC_REFERENCE sebelum sempat
    //   mengembalikan daftar itu. requestHash tidak terpengaruh forDispatch
    //   (hash dihitung dari payload + bindings yang sama).
    // - Resolver bawaan engine (delivery.resolve) harus dipakai agar
    //   requestHash sama persis dengan yang dihitung submit() nanti;
    //   resolver seedance mentah menghasilkan hash berbeda bila public
    //   origin aktif (URL referensi publik ikut masuk payload).
    const plan = await videoEngine.prepare(input, undefined, {});
    const route =
      typeof videoEngine.control === "function"
        ? videoEngine.control().routes?.find((r) => r.id === plan.provider)
        : null;
    return {
      input: plan.input,
      requestHash: plan.requestHash,
      missingReferences: plan.missingReferences ?? [],
      quote: route?.quote ?? null,
      estimate: typeof videoEngine.estimateFor==='function'?videoEngine.estimateFor(plan.provider, plan.model, plan.input.duration, plan.referenceVideoSeconds):null,
      projectId,
      paidCalls: 0,
    };
  }

  async function generate(body) {
    const projectId = await currentProject();
    if (body?.expectedProjectId !== projectId)
      throw bad("PROJECT_CHANGED_RELOAD", 409);
    if (body?.consent !== "I_ACCEPT_PROVIDER_CHARGES")
      throw bad("VIDEO_COST_CONSENT_REQUIRED", 403);
    if (
      typeof body?.expectedRequestHash !== "string" ||
      !body.expectedRequestHash
    )
      throw bad("VIDEO_REQUEST_CHANGED", 409);
    const spec = normalizeMotionSpec(body?.motionSpec ?? {});
    const input = compileMotion(
      body?.prompt,
      spec,
      body?.settings ?? {},
      resolve,
    );
    const source =
      spec.mode === "reference" ? "motion_reference" : "motion_camera";
    const job = await videoEngine.submit(
      {
        input,
        consent: body.consent,
        expectedRequestHash: body.expectedRequestHash,
        expectedQuote: body?.expectedQuote,
      },
      projectId,
      source,
    );
    return { job };
  }

  return { status, preview, generate };
}
