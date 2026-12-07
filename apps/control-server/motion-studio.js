/** Studio Gerak — logika klien. Port dari Studio Gerak referensi
 * (motion-studio.js) ke Dramasaku: Hubmodel saja, TTS OFF,
 * plafon Rp50.000/klip, konfirmasi biaya + dana ditahan sebelum generate.
 * Pembungkus di atas Buat Video mode `reference` — bukan engine sendiri.
 * Mode Kontrol Karakter digembok (belum ada kontrak provider terverifikasi).
 */
(async () => {
  // 45 gerakan kamera — disalin dari packages/workflow/src/index.mjs
  // (movements) sebagai cadangan bila /workflow-core belum terlayani server.
  // Dipakai hanya bila dynamic import di bawah gagal; tes memastikan daftar
  // ini identik dengan movements asli.
  const FALLBACK_MOVEMENTS = [
    "Locked camera",
    "Slow push-in",
    "Slow pull-out",
    "Pan reveal",
    "Tilt reveal",
    "Side tracking",
    "Follow shot",
    "Short arc",
    "Optical zoom",
    "Slow Dolly In",
    "Slow Dolly Out",
    "Fast Dolly In",
    "Vertigo Effect (Zolly)",
    "Extreme Macro Zoom",
    "Cosmic Hyper Zoom",
    "Reveal from Behind",
    "Through Shot",
    "Tilt Up",
    "Tilt Down",
    "Camera Truck Left",
    "Lateral Truck Right",
    "Orbit 180 (Spin)",
    "Fast 360 Orbit (Spin)",
    "Slow Cinematic Arc",
    "Pedestal Down",
    "Pedestal Up",
    "Crane Up (High Angle Reveal)",
    "Crane Down (Landing)",
    "Smooth Optical Zoom In",
    "Smooth Optical Zoom Out",
    "Snap Zoom (Crash Zoom)",
    "Drone Fly Over",
    "Epic Drone Reveal",
    "Large Scale Drone Orbit",
    "FPV Drone Aggressive (Drone Dive)",
    "Handheld Documentary Style",
    "Whip Pan",
    "Leading Shot (Backward Tracking)",
    "Following Shot (Forward Tracking)",
    "Side Tracking (Parallel)",
    "POV Walk (First Person Walk)",
    "Hyperlapse (Moving Time-Lapse)",
    "Barrel Roll (Vortex Inception Shot)",
    "Bullet Time (Frozen Moment)",
    "Worm’s Eye Tracking (Ground Level)",
  ];
  const fallbackCameraLore = {
    instruction: () =>
      "Ikuti gerakan kamera yang dipilih; jaga geometri dan kontak fisik tetap konsisten, dan animasikan hanya aksi subjek yang diminta.",
  };
  const fallbackBad = (code) =>
    Object.assign(Error(code), { code, status: 422 });
  function fallbackNormalizeMotionSpec(value = {}) {
    if (
      !value ||
      Array.isArray(value) ||
      typeof value !== "object" ||
      Object.keys(value).some(
        (k) =>
          !["mode", "imageId", "videoId", "cameraMove", "sceneSource"].includes(
            k,
          ),
      )
    )
      fallbackBad("MOTION_INPUT_INVALID");
    const s = {
      mode: value.mode || "camera",
      imageId: value.imageId || null,
      videoId: value.videoId || null,
      cameraMove: value.cameraMove || "Slow push-in",
      sceneSource: value.sceneSource || "image",
    };
    if (
      !["camera", "reference", "character"].includes(s.mode) ||
      !FALLBACK_MOVEMENTS.includes(s.cameraMove) ||
      !["image", "video"].includes(s.sceneSource) ||
      [s.imageId, s.videoId].some((id) => id && !/^[a-f0-9]{24}$/.test(id))
    )
      fallbackBad("MOTION_INPUT_INVALID");
    return s;
  }
  function fallbackCompileMotion(prompt, value, settings, resolve) {
    const s = fallbackNormalizeMotionSpec(value);
    if (s.mode === "character") fallbackBad("MOTION_CONTROL_NOT_SUPPORTED");
    if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 3000)
      fallbackBad("MOTION_PROMPT_INVALID");
    const image = resolve(s.imageId);
    if (!image || image.kind !== "image")
      fallbackBad("MOTION_CHARACTER_IMAGE_REQUIRED");
    const assets = [{ assetId: image.id, role: "reference_image" }];
    let direction;
    if (s.mode === "camera")
      direction =
        "Use @Image 1 as the opening composition and identity reference. Camera movement: " +
        s.cameraMove +
        ". " +
        fallbackCameraLore.instruction(s.cameraMove) +
        " Maintain coherent geometry and physical contacts; animate only the requested subject action.";
    else {
      const video = resolve(s.videoId);
      if (!video || video.kind !== "video")
        fallbackBad("MOTION_REFERENCE_VIDEO_REQUIRED");
      assets.push({ assetId: video.id, role: "reference_video" });
      direction =
        "Use @Image 1 for the character identity, costume and material details. Use @Video 1 to guide the requested motion rhythm, action and staging. Preserve the " +
        (s.sceneSource === "image" ? "image" : "video") +
        " environment where compatible with the brief. This is reference-guided generation; exact performance replication is not a supported parameter. Camera instruction: " +
        s.cameraMove +
        ". " +
        fallbackCameraLore.instruction(s.cameraMove);
    }
    const compiled = direction + "\n\nACTION / CONTINUITY: " + prompt.trim();
    if (compiled.length > 20000) fallbackBad("MOTION_PROMPT_TOO_LONG");
    return {
      model: settings.model,
      mode: "reference",
      prompt: compiled,
      duration: settings.duration,
      ratio: settings.ratio,
      resolution: settings.resolution,
      generateAudio: settings.generateAudio === true,
      watermark: false,
      assets,
    };
  }

  let movements;
  let cameraLore;
  let normalizeMotionSpec;
  let compileMotion;
  try {
    const [indexMod, motionMod] = await Promise.all([
      import("/workflow-core/index.mjs"),
      import("/workflow-core/motion.mjs"),
    ]);
    ({ movements, cameraLore } = indexMod);
    ({ normalizeMotionSpec, compileMotion } = motionMod);
  } catch (e) {
    // Route /workflow-core belum terpasang: pakai daftar gerakan + logika
    // cadangan di atas agar studio tetap bisa dipakai; pratinjau server
    // (POST /api/motion/preview) tetap memakai modul workflow asli.
    movements = FALLBACK_MOVEMENTS;
    cameraLore = fallbackCameraLore;
    normalizeMotionSpec = fallbackNormalizeMotionSpec;
    compileMotion = fallbackCompileMotion;
  }
  let state = null,
    projectId,
    mode = "camera",
    busy = false,
    poll = null,
    // One Gate (redesain sidebar): panel Gerbang Generate yang sama seperti
    // Buat Video, dirender di sidebar "Kesiapan Engine"; motionGateBlocked =
    // hasil terakhir panel (cek merah -> tombol Hasilkan Gerak mati,
    // dilipat di paint()).
    motionGatePanel = null,
    motionGateBlocked = false;
  const message = (e) =>
    ({
      MOTION_CONTROL_NOT_SUPPORTED: "Kontrol karakter belum tersedia.",
      MOTION_CHARACTER_IMAGE_REQUIRED: "Pilih gambar karakter / frame awal.",
      MOTION_REFERENCE_VIDEO_REQUIRED: "Pilih video referensi gerakan.",
      MOTION_PROMPT_INVALID: "Isi arahan aksi, maksimal 3.000 karakter.",
      MOTION_PROMPT_TOO_LONG:
        "Arahan terkompilasi melebihi 20.000 karakter. Ringkas arahan aksi.",
      MOTION_PUBLIC_REFERENCES_REQUIRED:
        "Simpan URL publik atau asset ID untuk setiap file yang dipilih. URL harus menunjuk ke media yang sama.",
      MOTION_INPUT_INVALID: "Pengaturan gerak tidak valid. Periksa isian.",
      VIDEO_LOCAL_ASSETS_NEED_PUBLIC_REFERENCE:
        "Simpan URL publik atau asset ID untuk setiap file yang dipilih.",
      VIDEO_REQUEST_CHANGED: "Prompt atau lampiran berubah. Periksa ulang.",
      VIDEO_QUOTE_CHANGED: "Estimasi biaya berubah. Tinjau ulang.",
      VIDEO_CLIP_BUDGET: "Total komitmen biaya klip melebihi Rp50.000.",
      VIDEO_BUDGET_REQUIRED:
        "Anggaran tersedia belum mencukupi. Periksa Provider & Kredit.",
      VIDEO_MODEL_NOT_AVAILABLE: "Key belum memiliki akses model ini.",
      VIDEO_NO_ACTIVE_KEY: "Tambahkan key video aktif untuk provider ini.",
      VIDEO_VIDEO_DISABLED: "Video belum diaktifkan.",
      VIDEO_MODEL_PROFILE_UNVERIFIED: "Model Hubmodel belum dikonfirmasi.",
      PROJECT_CHANGED_RELOAD:
        "Proyek berubah di tab lain. Muat ulang sebelum generate.",
      IMAGE_IMPORT_MAX_20MB: "Gambar maksimal 20 MB per file.",
      REFERENCE_FILE_MAX_5MB: "Audio/video maksimal 5 MB per file.",
    })[e.message] || studioError(e);
  const spec = () =>
    normalizeMotionSpec({
      mode,
      imageId: $("motion-image").value || null,
      videoId: $("motion-video").value || null,
      cameraMove: $("motion-camera").value,
      sceneSource: $("motion-scene-source").value,
    });
  const settings = () => ({
    model: $("motion-model").value,
    duration: Number($("motion-duration").value),
    ratio: $("motion-ratio").value,
    resolution: $("motion-resolution").value,
    generateAudio: $("motion-audio").checked,
  });
  const body = () => ({
    prompt: $("motion-prompt").value,
    motionSpec: spec(),
    settings: settings(),
    expectedProjectId: projectId ?? null,
  });
  const resolve = (id) => sdAssets.find((a) => a.id === id);
  // One Gate (Tugas 5.3): input Gerak = hasil compileMotion; bila kompilasi
  // gagal, kembalikan input fallback berisi pesan Indonesia di `error`
  // agar panel menampilkan pesan itu di cek 4 (model tetap dikenal cek 2).
  function motionInput() {
    try {
      return compileMotion(
        $("motion-prompt").value,
        spec(),
        settings(),
        resolve,
      );
    } catch (e) {
      const s = settings();
      return {
        model: s.model,
        mode: "reference",
        prompt: $("motion-prompt").value,
        duration: s.duration,
        ratio: s.ratio,
        resolution: s.resolution,
        assets: [],
        error: message(e),
      };
    }
  }
  function mountMotionGatePanel() {
    if (
      motionGatePanel ||
      typeof window === "undefined" ||
      !window.dramasakuVideoGatePanel ||
      !$("engine-gate-motion")
    )
      return;
    motionGatePanel = window.dramasakuVideoGatePanel.create({
      idPrefix: "motion",
      source: "motion",
      getContainer: () => $("engine-gate-motion"),
      getWarningEl: () => $("motion-gate-warning"),
      getInput: motionInput,
      preview: () =>
        api("/api/motion/preview", { method: "POST", body: body() }),
      getStatus: () => state?.live,
      focusEls: {
        prompt: () => $("motion-prompt"),
        model: () => $("motion-model"),
        duration: () => $("motion-duration"),
      },
      onBlockedChange: (blocked) => {
        motionGateBlocked = blocked;
        paint(false);
        if (
          typeof window !== "undefined" &&
          typeof window.dramasakuEngineReadinessUpdate === "function"
        )
          window.dramasakuEngineReadinessUpdate();
      },
    });
    window.dramasakuVideoGatePanel.register("motion", motionGatePanel);
    motionGatePanel.refresh(true);
  }
  sdOptions("motion-camera", movements, "Slow push-in");
  function paintFiles() {
    for (const kind of ["image", "video"]) {
      const select = $("motion-" + kind),
        value = select.value;
      sdOptions(
        "motion-" + kind,
        [
          {
            id: "",
            label:
              kind === "image"
                ? "Pilih gambar tersimpan"
                : "Pilih video tersimpan",
          },
          ...sdAssets
            .filter((a) => a.kind === kind)
            .map((a) => ({ id: a.id, label: a.name })),
        ],
        value,
      );
      const asset = resolve(select.value),
        preview = $("motion-" + kind + "-preview");
      preview.replaceChildren();
      if (asset) preview.append(internalMedia(asset));
      $("motion-" + kind + "-url").value = asset?.providerReference || "";
    }
  }
  function banner() {
    if (location.hash !== "#motion-studio") return;
    sdText(
      "engine-state",
      mode === "character"
        ? "Kontrol Karakter · belum didukung"
        : state?.live.enabled
          ? "Studio Gerak siap"
          : "Studio Gerak · API belum siap",
    );
    $("engine-matches").hidden = true;
    sdText(
      "engine-hint",
      mode === "character"
        ? "Mode ini belum tersedia."
        : "Generate satu video gerak memerlukan konfirmasi biaya.",
    );
  }
  function paint(refreshGate = true) {
    banner();
    $("motion-reference-controls").hidden = mode === "camera";
    const model = state?.catalog.models.find(
        (m) => m.id === $("motion-model").value,
      ),
      live = state?.live,
      eligible =
        live?.enabled &&
        (live.availableModels.includes(model?.id) ||
          (!live.autoActivation && live.capabilityVerified));
    $("motion-generate").disabled = busy || mode === "character" || !eligible;
    $("motion-save").disabled = busy || !internalState?.projectHash;
    $("motion-capability").textContent =
      mode === "character"
        ? "Kontrol karakter belum tersedia."
        : mode === "reference"
          ? "Gunakan gambar untuk karakter dan video untuk arah gerakan. Hasil dapat berbeda dari gerakan asli."
          : "Gerak Kamera memakai gambar awal dan arahan kamera dari dasar sinematografi Workflow. Hasil gerak dan kontinuitas tetap perlu ditinjau.";
    if (mode !== "character" && !eligible)
      $("motion-capability").textContent +=
        " Pembuatan klip sedang nonaktif.";
    $("motion-camera-guide").textContent = cameraLore.instruction(
      $("motion-camera").value,
    );
    $("motion-duration-value").textContent =
      $("motion-duration").value + " detik";
    const counter = $("motion-prompt-count");
    if (counter)
      counter.textContent = $("motion-prompt").value.length + " / 3000";
    try {
      $("motion-compiled").textContent = compileMotion(
        $("motion-prompt").value,
        spec(),
        settings(),
        resolve,
      ).prompt;
    } catch (e) {
      $("motion-compiled").textContent = message(e);
      $("motion-generate").disabled = true;
    }
    // One Gate (Tugas 5.3): panel di atas tombol; blokir panel dilipat ke
    // tombol Hasilkan Gerak (cek merah -> tombol mati). paint() dipanggil
    // tiap perubahan input, jadi panel terhitung ulang bersama UI.
    if (refreshGate) {
      mountMotionGatePanel();
      motionGatePanel?.refresh();
    }
    if (motionGateBlocked) $("motion-generate").disabled = true;
  }
  function modelOptions() {
    const current = $("motion-model").value,
      // Semua mode gerak memakai mode channel `reference` (gambar awal =
      // reference_image). Tidak ada lagi model `image_to_video` di katalog.
      profiles = (state?.catalog.models || []).filter(
        (m) =>
          m.modes.includes("reference") &&
          (mode === "camera" || m.maxVideos > 0),
      );
    const entitled = profiles.filter((m) =>
      state?.live.availableModels.includes(m.id),
    );
    const models = entitled.length ? entitled : profiles;
    sdOptions(
      "motion-model",
      models.map((m) => ({ id: m.id, label: m.label })),
      current,
    );
    const m = models.find((m) => m.id === $("motion-model").value);
    if (m) {
      sdOptions(
        "motion-ratio",
        m.ratioOptions,
        $("motion-ratio").value || "9:16",
      );
      sdOptions(
        "motion-resolution",
        m.resolutions,
        $("motion-resolution").value,
      );
      $("motion-duration").min = m.minDuration;
      $("motion-duration").max = m.maxDuration;
      $("motion-duration").value = Math.min(
        m.maxDuration,
        Math.max(
          m.minDuration,
          Number($("motion-duration").value) || m.minDuration,
        ),
      );
      // Semua profil Hubmodel memakai supportsAudio: false — checkbox
      // "Buat audio" selalu nonaktif (TTS tetap OFF).
      $("motion-audio").disabled = !m.supportsAudio;
      if (!m.supportsAudio) $("motion-audio").checked = false;
    }
    paint();
  }
  function show(job) {
    const root = $("motion-result");
    if (job?.status !== "ready") { root.replaceChildren(); return; }
    if(root.dataset.jobId===job.id&&root.querySelector("video"))return;
    root.dataset.jobId=job.id;
    root.replaceChildren();
    const video = internalNode("video");
    video.controls = true;
    video.playsInline = true;
    video.preload = "metadata";
    video.className = "internal-media";
    video.src = "/api/video/jobs/" + job.id + "/media";
    const download = internalNode("a", "Unduh video gerak");
    download.href = video.src + "?download=1";
    download.download = "dramasaku-motion-" + job.id + ".mp4";
    root.append(video, download);
  }
  function paintJobs() {
    const root = $("motion-jobs");
    root.replaceChildren();
    const jobs=(state?.live.jobs||[]).filter(j=>j.source==="motion_"+mode);
    const latest=latestStudioResult(jobs);
    studioResultTimer('motion-result',latest,paintJobs);
    show(latest);
    for (const job of jobs.filter(j=>!['ready','failed','cancelled','expired'].includes(j.status)).concat(latest?.status==='failed'?[latest]:[])) {
      const card = internalNode("article", undefined, "internal-media-card");
      card.append(
        internalNode(
          "strong",
          (job.source === "motion_camera"
            ? "Gerak Kamera"
            : "Referensi Gerak") +
            " · " +
            (state.catalog.models.find((m) => m.id === job.model)?.label ||
              "Video"),
        ),
        internalNode(
          "p",
          job.status +
            (job.errorCode ? " · " + studioError(job.errorCode) : ""),
        ),
      );
      if (state.live.managed && typeof videoProgress === "function")
        card.replaceChildren(card.firstElementChild, videoProgress(job));
      if (job.status!=="failed"&&(job.canCheck||job.providerTaskId))
        card.append(
          internalButton("Periksa task yang sama", async () => {
            try {
              await api("/api/video/jobs/" + job.id + "/check", {
                method: "POST",
                body: {},
              });
              await load();
            } catch (e) {
              $("motion-status").textContent = message(e);
            }
          }),
        );
      root.append(card);
    }
    if (!root.children.length)
      root.textContent = "Hasil gerak tampil selama 60 menit. Hasil tersimpan dapat dilihat di Aset (72 jam).";

  }
  async function load() {
    clearTimeout(poll);
    if (!csrf) return;
    const owner = projectId;
    try {
      const latest = await api("/api/motion/status");
      if (owner !== projectId) return;
      state = latest;
      modelOptions();
      paintJobs();
      if (
        location.hash === "#motion-studio" &&
        state.live.jobs.some((j) =>
          [
            "waiting",
            "sending",
            "submitted",
            "queued",
            "running",
            "download_pending",
          ].includes(j.status),
        )
      )
        poll = setTimeout(load, 3000);
    } catch (e) {
      $("motion-status").textContent = message(e);
    }
  }
  for (const kind of ["image", "video"]) {
    $("motion-" + kind).onchange = () => {
      paintFiles();
      paint();
    };
    $("motion-" + kind + "-bind").onclick = async () => {
      try {
        const id = $("motion-" + kind).value;
        if (!id)
          throw Error(
            kind === "image"
              ? "MOTION_CHARACTER_IMAGE_REQUIRED"
              : "MOTION_REFERENCE_VIDEO_REQUIRED",
          );
        await api("/api/seedance/assets/" + id + "/reference", {
          method: "POST",
          body: { reference: $("motion-" + kind + "-url").value },
        });
        await sdRefresh();
        paintFiles();
        $("motion-status").textContent =
          "Alamat referensi tersimpan untuk file yang dipilih.";
      } catch (e) {
        $("motion-status").textContent = message(e);
      }
    };
    $("motion-" + kind + "-file").onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      busy = true;
      paint();
      try {
        if (file.size > (kind === "video" ? 5 : 20) * 1024 * 1024)
          throw Error(
            kind === "video"
              ? "REFERENCE_FILE_MAX_5MB"
              : "IMAGE_IMPORT_MAX_20MB",
          );
        let upload = file;
        if (kind === "image") {
          // Studio Gambar menyiapkan file (konversi HEIC/dsb.) bila ada;
          // bila tidak ada, unggah langsung seperti video.
          const preparer = window.DramasakuImageStudio?.prepareFile;
          if (typeof preparer === "function") {
            try {
              upload = await preparer.call(
                window.DramasakuImageStudio,
                file,
              );
            } catch {
              upload = file;
            }
          }
        }
        const r = await fetch(
            kind === "image"
              ? "/api/image-studio/import"
              : "/api/seedance/assets",
            {
              method: "POST",
              headers: {
                "content-type": "application/octet-stream",
                "x-dramasaku-csrf": csrf,
                "x-asset-name": encodeURIComponent(upload.name),
              },
              body: upload,
              credentials: "same-origin",
            },
          ),
          result = await r.json();
        if (!r.ok) throw Error(result.error);
        if (result.asset.kind !== kind) throw Error("ASSET_ROLE_MISMATCH");
        await api("/api/seedance/assets/" + result.asset.id + "/inspect", {
          method: "POST",
          body: {},
        });
        await sdRefresh();
        paintFiles();
        $("motion-" + kind).value = result.asset.id;
        paintFiles();
        $("motion-status").textContent =
          "File tersimpan lokal. Pasangkan URL publik atau asset ID file yang sama.";
      } catch (error) {
        $("motion-status").textContent = message(error);
      } finally {
        busy = false;
        paint();
      }
    };
  }
  document.querySelectorAll("[name=motion-kind]").forEach(
    (r) =>
      (r.onchange = () => {
        mode = r.value;
        $("motion-result").replaceChildren(
          internalNode(
            "p",
            "Video mode ini akan tampil di sini setelah selesai.",
          ),
        );
        modelOptions();
        paintJobs();
      }),
  );
  for (const id of [
    "motion-camera",
    "motion-duration",
    "motion-prompt",
    "motion-scene-source",
  ])
    $(id).addEventListener("input", paint);
  $("motion-model").onchange = modelOptions;
  $("motion-save").onclick = async () => {
    try {
      await internalChange(
        "brief",
        {
          kind: "motion",
          prompt: $("motion-prompt").value,
          motionSpec: spec(),
        },
        "motion-status",
      );
    } catch (e) {
      $("motion-status").textContent = message(e);
    }
  };
  $("motion-preview").onclick = async () => {
    try {
      const preview = await api("/api/motion/preview", {
        method: "POST",
        body: body(),
      });
      $("motion-compiled").textContent = preview.input.prompt;
      $("motion-status").textContent = preview.missingReferences.length
        ? "Kontrak sesuai; pasangkan URL / asset ID media yang sama sebelum generate."
        : "Kontrak lokal sesuai. Belum ada generate berbayar.";
    } catch (e) {
      $("motion-status").textContent = message(e);
    }
  };
  $("motion-generate").onclick = async () => {
    if (busy) return;
    busy = true;
    paint();
    try {
      const request = body(),
        preview = await api("/api/motion/preview", {
          method: "POST",
          body: request,
        });
      window.dramasakuCredits?.quoted("motion-generate", preview.estimate ?? preview.quote, preview.estimate != null);
      if (preview.missingReferences.length)
        throw Error("MOTION_PUBLIC_REFERENCES_REQUIRED");
      if (
        !confirm(
          preview.estimate != null
            ? "Hasilkan satu klip gerak · tahan Rp" +
                Number(preview.estimate).toLocaleString("id-ID") +
                "?"
            : preview.quote != null
              ? "Hasilkan satu klip gerak · tahan hingga Rp" +
                  Number(preview.quote).toLocaleString("id-ID") +
                  "?"
              : "Hasilkan satu klip gerak?",
        )
      )
        return;
      const { job } = await api("/api/motion/generate", {
        method: "POST",
        body: {
          ...request,
          expectedRequestHash: preview.requestHash,
          expectedQuote: preview.estimate ?? preview.quote,
          consent: "I_ACCEPT_PROVIDER_CHARGES",
        },
      });
      $("motion-status").textContent =
        job.status === "submission_unknown"
          ? "Pengiriman belum pasti; cek riwayat, jangan kirim ulang."
          : "Task gerak dikirim. Hasil akan muncul di Studio Gerak.";
      await load();
    } catch (e) {
      studioNotice("motion-status",message(e));
    } finally {
      busy = false;
      paint();
    }
  };
  $("motion-refresh").onclick = load;
  window.DramasakuMotionStudio = {
    banner,
    onProject(id) {
      if (projectId !== id) {
        projectId = id;
        $("motion-image").value = "";
        $("motion-video").value = "";
        $("motion-result").replaceChildren(
          internalNode("p", "Video gerak akan tampil di sini setelah selesai."),
        );
        paintFiles();
        load();
      }
      paint();
    },
    restore(draft) {
      // Draf tersimpan saat ini hanya membawa prompt (production.brief
      // belum menyimpan motionSpec); bila motionSpec ada, pulihkan juga.
      const s = normalizeMotionSpec(draft.motionSpec || {});
      mode = s.mode;
      document.querySelector("[name=motion-kind][value=" + mode + "]").checked =
        true;
      $("motion-camera").value = s.cameraMove;
      $("motion-scene-source").value = s.sceneSource;
      paintFiles();
      $("motion-image").value = s.imageId || "";
      $("motion-video").value = s.videoId || "";
      $("motion-prompt").value = draft.prompt;
      paintFiles();
      $("motion-result").replaceChildren(
        internalNode(
          "p",
          "Video mode ini akan tampil di sini setelah selesai.",
        ),
      );
      modelOptions();
      paintJobs();
    },
  };
  const before = refresh;
  refresh = async function () {
    await before();
    if (csrf) {
      paintFiles();
      await load();
    }
  };
  window.addEventListener("hashchange", () => {
    if (location.hash === "#motion-studio") {
      paintFiles();
      load();
    } else clearTimeout(poll);
  });
  window.DramasakuMotionStudio.onProject(internalState?.projectId ?? null);
  await load();
})().catch(() => {
  $("motion-status").textContent =
    "Studio Gerak belum termuat. Muat ulang halaman.";
});
