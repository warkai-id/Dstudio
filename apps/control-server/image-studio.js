/** Studio Gambar Dramasaku. Received results can be recovered locally after
 * storage failure; an ambiguous provider response must never be resent.
 * Normal team startup keeps paid dispatch locked pending wallet/pricing evidence.
 */
(async () => {
  const [
    { sizes, framings, angles },
    { normalizeImageSpec, compileImagePrompt },
  ] = await Promise.all([
    import("/workflow-core/index.mjs"),
    import("/workflow-core/image.mjs"),
  ]);
  const MODEL = "gpt-image-2";
  const SIZE = "1024x1024";
  const PRICE_RP = 548;
  let live = null,
    sending = false;
  let slots = [{ assetId: null }],
    projectId,
    uploading = 0;
  let lastResult = null;
  const select = (id, label, values, selected) => {
    const box = internalNode("div"),
      caption = internalNode("label", label);
    caption.htmlFor = id;
    const input = document.createElement("select");
    input.id = id;
    for (const value of values) {
      const option = internalNode("option", value);
      option.value = value;
      input.append(option);
    }
    input.value = selected;
    box.append(caption, input);
    return box;
  };
  const direction = $("image-direction");
  direction.append(
    select("image-size", "Jenis shot / ukuran", sizes, "Medium"),
    select("image-framing", "Hubungan dalam frame", framings, "Single"),
    select("image-angle", "Sudut kamera", angles, "Eye level"),
    internalNode(
      "p",
      "Pilihan mengikuti dasar sinematografi Workflow. Shot storyboard di atas menautkan gambar ke adegan proyek.",
      "hint",
    ),
  );
  const spec = () =>
    normalizeImageSpec({
      size: $("image-size").value,
      framing: $("image-framing").value,
      angle: $("image-angle").value,
      references: slots.map((s) => s.assetId).filter(Boolean),
    });
  const resolve = (id) => sdAssets.find((a) => a.id === id);
  function compiled() {
    return compileImagePrompt($("image-prompt").value, spec(), resolve);
  }
  function modelAvailable() {
    return (live?.models || []).some(
      (m) => (typeof m === "string" ? m : m.id) === MODEL,
    );
  }
  function preview() {
    const hasPrompt = !!$("image-prompt").value.trim();
    let error = null;
    try {
      $("image-compiled-prompt").textContent = hasPrompt
        ? compiled()
        : "Isi deskripsi gambar untuk menyusun prompt.";
    } catch (e) {
      error = e;
      $("image-compiled-prompt").textContent = message(e);
    }
    $("image-generate-ai").disabled =
      !!uploading ||
      sending ||
      !live?.liveAvailable ||
      !modelAvailable() ||
      !hasPrompt ||
      !!error;
  }
  function message(e) {
    return (
      {
        IMAGE_LIVE_DISABLED: "Generate gambar sedang OFF.",
        IMAGE_KEY_REQUIRED: "Pembuatan gambar belum tersedia.",
        IMAGE_NO_ACTIVE_KEY:
          "Tidak ada key gambar aktif. Periksa Kunci API.",
        IMAGE_MODEL_NOT_AVAILABLE:
          "Model gambar tidak tersedia pada key aktif.",
        IMAGE_PROVIDER_BALANCE: "Saldo provider tidak cukup untuk gambar ini.",
        IMAGE_PROVIDER_UNAVAILABLE:
          "Provider gambar tidak dapat dihubungi. Coba lagi nanti.",
        IMAGE_PROVIDER_FAILED: "Provider gambar menolak permintaan ini.",
        IMAGE_PROVIDER_INVALID:
          "Hasil dari provider gambar tidak dapat dibaca.",
        PAID_CONSENT_REQUIRED:
          "Konfirmasi biaya diperlukan sebelum generate.",
        IMAGE_DIRECTION_INVALID: "Periksa deskripsi dan pilihan shot.",
        IMAGE_REFERENCE_MISSING:
          "Referensi tidak tersedia. Lampirkan ulang gambar.",
        IMAGE_PROMPT_TOO_LONG:
          "Prompt terstruktur melebihi 20.000 karakter. Ringkas deskripsi; teks tidak dipotong.",
        IMAGE_IMPORT_MAX_20MB: "Ukuran gambar maksimal 20 MB.",
        IMAGE_FORMAT_UNSUPPORTED:
          "Format belum dapat dibaca. Coba ekspor sebagai PNG atau JPG.",
        IMAGE_DECODE_FAILED_CHECK_FFMPEG:
          "Gambar belum dapat dibaca oleh FFmpeg/FFprobe di perangkat ini. Coba ekspor sebagai PNG/JPG.",
        IMAGE_DIMENSIONS_INVALID:
          "Resolusi gambar tidak valid atau melebihi 40 megapiksel.",
        IMAGE_NORMALIZED_MAX_10MB:
          "Hasil normalisasi melebihi 10 MB. Perkecil gambar terlebih dahulu.",
      }[e.message] || studioError(e)
    );
  }
  async function svgAsPng(file) {
    const text = await file.text();
    if (/<!DOCTYPE|<!ENTITY|<script\b|<foreignObject\b/i.test(text))
      throw Error("IMAGE_FORMAT_UNSUPPORTED");
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    if (
      doc.querySelector("parsererror") ||
      doc.documentElement.localName !== "svg"
    )
      throw Error("IMAGE_FORMAT_UNSUPPORTED");
    for (const el of doc.querySelectorAll("*"))
      for (const a of el.attributes)
        if (
          /^on/i.test(a.name) ||
          (/href$/i.test(a.name) && !a.value.startsWith("#")) ||
          [...a.value.matchAll(/url\(([^)]*)\)/gi)].some(
            (m) =>
              !m[1]
                .trim()
                .replace(/^['"]|['"]$/g, "")
                .startsWith("#"),
          )
        )
          throw Error("IMAGE_FORMAT_UNSUPPORTED");
    const url = URL.createObjectURL(
      new Blob([new XMLSerializer().serializeToString(doc)], {
        type: "image/svg+xml",
      }),
    );
    try {
      const image = new Image();
      image.src = url;
      try {
        await image.decode();
      } catch {
        throw Error("IMAGE_FORMAT_UNSUPPORTED");
      }
      const width = image.naturalWidth,
        height = image.naturalHeight;
      if (!width || !height || width * height > 40_000_000)
        throw Error("IMAGE_DIMENSIONS_INVALID");
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").drawImage(image, 0, 0);
      const bytes = await new Promise((r) => canvas.toBlob(r, "image/png"));
      if (!bytes) throw Error("IMAGE_FORMAT_UNSUPPORTED");
      return new File([bytes], file.name.replace(/\.svg$/i, "") + ".png", {
        type: "image/png",
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  async function upload(file, slot) {
    if (!csrf) {
      $("image-reference-status").textContent = "Masuk terlebih dahulu.";
      return;
    }
    const owner = projectId;
    uploading++;
    paint();
    try {
      if (file.size > 20 * 1024 * 1024) throw Error("IMAGE_IMPORT_MAX_20MB");
      const normalized =
        /\.svg$/i.test(file.name) || file.type === "image/svg+xml"
          ? await svgAsPng(file)
          : file;
      const response = await fetch("/api/image-studio/import", {
        method: "POST",
        headers: {
          "content-type": "application/octet-stream",
          "x-dramasaku-csrf": csrf,
          "x-asset-name": encodeURIComponent(normalized.name),
        },
        credentials: "same-origin",
        body: normalized,
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      await sdRefresh();
      if (projectId !== owner) throw Error("PROJECT_CHANGED_RELOAD");
      if (slots.includes(slot)) slot.assetId = result.asset.id;
      $("image-reference-status").textContent = result.converted
        ? "Gambar dinormalisasi ke PNG dan disimpan lokal."
        : "Gambar siap digunakan.";
    } catch (e) {
      $("image-reference-status").textContent = message(e);
    } finally {
      uploading--;
      paint();
    }
  }
  function paint() {
    const root = $("image-reference-slots");
    root.replaceChildren();
    let count = 0;
    for (const slot of slots) {
      const file = resolve(slot.assetId),
        row = internalNode("article", undefined, "internal-media-card"),
        visual = file ? internalMedia(file) : internalNode("span", "+");
      row.append(visual);
      const body = internalNode("div");
      body.append(
        internalNode(
          "strong",
          slot.assetId ? "@Image " + ++count : "Lampiran gambar",
        ),
        internalNode(
          "small",
          file
            ? file.name
            : slot.assetId
              ? "Gambar perlu dilampirkan ulang."
              : "Pilih satu gambar.",
        ),
      );
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/*,.heic,.heif,.tif,.tiff,.avif,.bmp,.gif,.svg";
      input.setAttribute(
        "aria-label",
        "Gambar referensi " + (slots.indexOf(slot) + 1),
      );
      input.disabled = !!uploading;
      input.onchange = () => {
        if (input.files[0]) upload(input.files[0], slot);
      };
      body.append(input);
      row.append(body);
      const remove = internalButton("×", () => {
        if (slots.length === 1) slot.assetId = null;
        else slots = slots.filter((s) => s !== slot);
        paint();
      });
      remove.setAttribute(
        "aria-label",
        "Lepas lampiran gambar " + (slots.indexOf(slot) + 1),
      );
      remove.disabled = !!uploading;
      row.append(remove);
      root.append(row);
    }
    $("image-add-reference").disabled = slots.length >= 10 || !!uploading;
    $("image-save-draft").disabled = !internalState?.projectHash || !!uploading;
    preview();
  }
  /* __ATTACH_SLOT_BEGIN__ */
  function attachSlot(slots, id, resolve) {
    const asset = resolve(id);
    if (!asset || asset.kind !== "image")
      return { slots, error: null, ok: false };
    if (slots.some((s) => s.assetId === id))
      return { slots, error: "Gambar sudah dilampirkan.", ok: false };
    const next = slots.map((s) => ({ ...s }));
    const empty = next.find((s) => !s.assetId);
    if (empty) empty.assetId = id;
    else if (next.length < 10) next.push({ assetId: id });
    else
      return { slots, error: "Maksimal 10 gambar referensi.", ok: false };
    return { slots: next, error: null, ok: true };
  }
  /* __ATTACH_SLOT_END__ */
  function attach(id) {
    if (uploading) return false;
    const result = attachSlot(slots, id, resolve);
    if (!result.ok) {
      if (result.error)
        $("image-reference-status").textContent = result.error;
      return false;
    }
    slots = result.slots;
    paint();
    return true;
  }
  function restore(draft) {
    $("image-prompt").value = draft.prompt;
    $("image-shot").value = draft.shotId || "";
    const value = normalizeImageSpec(draft.imageSpec || {});
    $("image-size").value = value.size;
    $("image-framing").value = value.framing;
    $("image-angle").value = value.angle;
    slots = value.references.length
      ? value.references.map((assetId) => ({ assetId }))
      : [{ assetId: null }];
    updatePromptCount("image-prompt");
    paint();
  }
  async function toVideo() {
    try {
      const prompt = compiled()
          .replace("STILL IMAGE ·", "VIDEO START FRAME ·")
          .replace(
            "Compose a single still frame, not a camera-movement sequence.",
            "Preserve this opening composition. Animate only actions explicitly requested in the brief; invent no camera movement.",
          ),
        refs = spec().references;
      if (
        !internalSelectMode(
          refs.length > 1
            ? "reference"
            : refs.length
              ? "image_to_video"
              : "text_to_video",
          "image",
        )
      )
        return;
      sdChosen = refs.map((assetId) => ({
        assetId,
        role: refs.length > 1 ? "reference_image" : "first_frame",
      }));
      sdRevise();
      $("sd-prompt").value = prompt;
      sdRenderAssets();
      sdInvalidate();
      $("sd-plan-status").textContent =
        "Prompt gambar dan referensi dimuat. Periksa pengaturan video sebelum generate.";
    } catch (e) {
      $("image-status").textContent = message(e);
    }
  }
  function showResult(asset, finishedAt) {
    if (!asset?.id) return;
    const result={updatedAt:finishedAt||asset.createdAt||new Date().toISOString()};
    if(!latestStudioResult([{...result,status:"ready"}]))return;
    studioResultTimer('image-result',result,()=>{
      if(lastResult?.id!==asset.id)return;
      lastResult=null;
      $("image-result").replaceChildren(internalButton("Buka Aset",()=>openView("assets")));
    });
    if(lastResult?.id===asset.id&&$("image-result").querySelector("img"))return;
    lastResult = asset;
    const target = $("image-result");
    target.replaceChildren();
    const image = internalNode("img");
    image.src = "/api/seedance/assets/" + asset.id + "/media";
    image.alt = "Hasil gambar";
    image.className = "internal-media";
    const download = internalNode("a", "Unduh gambar");
    download.href = image.src;
    download.download = "dramasaku-gambar-" + asset.id + ".png";
    target.append(
      image,
      download,
      internalButton("Lampirkan hasil", () => {
        if (attach(asset.id))
          $("image-status").textContent =
            "Hasil dilampirkan untuk variasi berikutnya.";
      }),
      internalButton("Gunakan di video", () => {
        if (internalSelectMode("image_to_video", "image")) {
          sdChosen = [{ assetId: asset.id, role: "first_frame" }];
          sdRevise();
          sdRenderAssets();
        }
      }),
    );
  }
  async function loadLive() {
    if (!csrf) return;
    const owner = projectId;
    try {
      const status = await api("/api/image/status");
      if (owner !== projectId) return;
      live = status;
      const history=await api('/api/images/jobs');
      if(owner!==projectId)return;
      const pending=history.jobs?.find(j=>['submission_unknown','result_received'].includes(j.state));
      if(pending)$("image-status").textContent=pending.state==='submission_unknown'?'Status provider belum pasti. Jangan Generate ulang; penanggung jawab perlu memeriksa job '+pending.id:'Hasil provider diterima; Studio sedang memulihkan aset. Jangan Generate ulang. Job '+pending.id;
      const latest=latestStudioResult(history.jobs,j=>j.state);
      if(latest?.state==='ready')showResult(sdAssets.find(a=>a.id===latest.assetId),latest.updatedAt);
      else if(latest?.state==='failed'&&!pending){
        lastResult=null;
        $("image-result").replaceChildren();
        const node=$("image-status"),notice="Gambar AI gagal dibuat.";
        node.textContent=notice;
        studioResultTimer('image-history-status',latest,()=>{if(node.textContent===notice)node.textContent='';});
      }
      $("image-engine-status").textContent = status.liveAvailable
        ? "Generate gambar siap · " + MODEL + " · " + SIZE + " · Rp" + PRICE_RP + "/gambar."
        : status.reason==='HUBMODEL_WALLET_UNVERIFIED'
          ? "Saldo dompet dan tarif Hubmodel belum terverifikasi. Generate terkunci."
          : status.configured
          ? "Kunci gambar belum terhubung. Periksa Kunci API."
          : "Generate gambar belum tersedia. Periksa Kunci API.";
      paint();
    } catch (e) {
      $("image-engine-status").textContent = message(e);
    }
  }
  async function saveDraft() {
    if (uploading) return;
    try {
      compiled();
      await internalChange(
        "brief",
        {
          kind: "image",
          prompt: $("image-prompt").value,
          shotId: $("image-shot").value || null,
          imageSpec: spec(),
        },
        "image-status",
      );
    } catch (e) {
      $("image-status").textContent = message(e);
    }
  }
  $("image-engine-refresh").onclick = () => loadLive();
  // Tombol generate AI sinkron: authorize menahan dana + konfirmasi biaya dulu
  // (pola yang sama dengan handler lama di app.js), lalu satu POST sinkron.
  // Tidak ada polling job: server mengembalikan 201 {asset, charged} sekali jalan.
  $("image-generate-ai").onclick = async () => {
    if (sending || uploading) return;
    sending = true;
    paint();
    try {
      const input = {
        model: MODEL,
        prompt: compiled(),
        size: SIZE,
        references: spec().references,
      };
      const body = { input, consent: "I_ACCEPT_PROVIDER_CHARGES" };
      if (typeof window.dramasakuCredits?.authorize === "function") {
        await window.dramasakuCredits.authorize("/api/images/generate", body);
      } else if (
        !confirm(
          "Hasilkan SATU gambar melalui " +
            MODEL +
            " dengan " +
            input.references.length +
            " referensi? Biaya Rp" +
            PRICE_RP +
            ".",
        )
      )
        return;
      const { asset, charged, jobId, state } = await api("/api/images/generate", {
        method: "POST",
        body,
      });
      if(state==='result_storage_failed'){ $("image-status").textContent="Provider mengembalikan hasil, tetapi penyimpanan Studio gagal. Jangan Generate ulang; hubungi penanggung jawab. Job "+jobId; return; }
      if(state==='result_received'){ $("image-status").textContent="Provider sudah mengembalikan hasil. Aset menunggu pemulihan lokal; jangan Generate ulang. Job "+jobId; return; }
      showResult(asset);
      studioNotice("image-status","Gambar AI tersimpan di Aset. Biaya Rp" +
        (charged ?? PRICE_RP) +
        " tercatat di Pengelolaan Kredit.");
      await sdRefresh();
    } catch (e) {
      if(e.message==='IMAGE_SUBMISSION_UNKNOWN')$("image-status").textContent="Status provider belum dapat dipastikan. Jangan Generate ulang; minta penanggung jawab memeriksa job.";
      else {
        lastResult=null;
        $("image-result").replaceChildren();
        studioNotice("image-status","Gambar AI belum selesai: "+(window.dramasakuCredits?.error?.(e.message)||message(e)));
      }
    } finally {
      sending = false;
      paint();
    }
  };
  // Simpan draf (menggantikan handler draf sederhana di internal.js yang
  // menyimpan prompt tanpa imageSpec).
  $("image-generate").onclick = saveDraft;
  $("image-save-draft").onclick = saveDraft;
  $("image-to-video").addEventListener("click", toVideo);
  window.addEventListener("hashchange", () => {
    if (location.hash === "#image-studio") loadLive();
  });
  const imageRefreshBefore = refresh;
  refresh = async function () {
    await imageRefreshBefore();
    const current = internalState?.projectId ?? null;
    if (current !== projectId) syncProject(current);
    else if (csrf) await loadLive();
  };
  function syncProject(id) {
    if (projectId !== id) {
      projectId = id;
      slots = [{ assetId: null }];
      $("image-reference-status").textContent = "";
      lastResult = null;
      $("image-result").replaceChildren(
        internalNode("p", "Gambar hasil generate akan tampil di sini."),
      );
      loadLive();
      paint();
    }
  }
  window.DramasakuImageStudio = {
    attach,
    prepareFile: async (file) =>
      /\.svg$/i.test(file.name) || file.type === "image/svg+xml"
        ? svgAsPng(file)
        : file,
    restore,
    toVideo,
    refresh: loadLive,
    syncProject,
  };
  $("image-add-reference").onclick = () => {
    if (slots.length < 10) {
      slots.push({ assetId: null });
      paint();
    }
  };
  for (const id of [
    "image-size",
    "image-framing",
    "image-angle",
    "image-prompt",
  ])
    $(id).addEventListener("input", preview);
  $("image-from-plan").addEventListener("click", preview);
  $("image-copy-prompt").onclick = async () => {
    try {
      await navigator.clipboard.writeText(compiled());
      $("image-status").textContent = "Prompt gambar terstruktur disalin.";
    } catch (e) {
      $("image-status").textContent = message(e);
    }
  };
  window.DramasakuImageStudio.syncProject(internalState?.projectId ?? null);
  internalPaintMedia();
  paint();
  await loadLive();
})().catch(() => {
  $("image-status").textContent =
    "Pengaturan gambar belum termuat. Muat ulang halaman.";
});
