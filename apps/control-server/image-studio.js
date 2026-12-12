/** Studio Gambar Dramasaku. Received results can be recovered locally after
 * storage failure; an ambiguous provider response must never be resent.
 * Normal team startup keeps paid dispatch locked pending wallet/pricing evidence.
 */
(async () => {
  const [
    { sizes, framings, angles },
    { normalizeImageSpec, compileImagePrompt, IMAGE_STUDIO_PROMPT_MAX },
  ] = await Promise.all([
    import("/workflow-core/index.mjs"),
    import("/workflow-core/image.mjs"),
  ]);
  const DEFAULT_RATIOS = {
    "1:1": ["1024x1024"],
    "16:9": ["1536x864"],
    "9:16": ["864x1536"],
    "4:3": ["1280x960"],
    "3:4": ["960x1280"],
    "3:2": ["1536x1024"],
    "2:3": ["1024x1536"],
    "21:9": ["1680x720"],
  };
  let live = null,
    sending = false;
  let slots = [{ assetId: null }],
    projectId,
    uploading = 0;
  let lastResult = null;
  function availableModelSpecs() {
    if (Array.isArray(live?.modelSpecs) && live.modelSpecs.length) return live.modelSpecs;
    const ids = (live?.models || []).map((m) => (typeof m === "string" ? m : m.id)).filter(Boolean);
    return ids.map((id) => ({
      id,
      label: id === "gpt-image-2" ? "GPT Image 2" : id,
      sizes: Object.values(DEFAULT_RATIOS).flat(),
      ratios: DEFAULT_RATIOS,
    }));
  }
  function selectedModelSpec() {
    const specs = availableModelSpecs();
    const val = $("image-model")?.value || "";
    return specs.find((m) => m.id === val) || null;
  }
  function syncModelControls() {
    const modelEl = $("image-model"),
      ratioEl = $("image-ratio"),
      sizeEl = $("image-output-size");
    if (!modelEl || !ratioEl || !sizeEl) return;
    const specs = availableModelSpecs();
    const prevModel = modelEl.value,
      prevRatio = ratioEl.value,
      prevSize = sizeEl.value;
    modelEl.replaceChildren();
    if (!specs.length) {
      const opt = internalNode("option", "Belum ada model Foto aktif");
      opt.value = "";
      modelEl.append(opt);
      modelEl.disabled = true;
      ratioEl.replaceChildren(Object.assign(internalNode("option", "—"), { value: "" }));
      ratioEl.disabled = true;
      sizeEl.replaceChildren(Object.assign(internalNode("option", "—"), { value: "" }));
      sizeEl.disabled = true;
      return;
    }
    for (const m of specs) {
      const opt = internalNode("option", m.label || m.id);
      opt.value = m.id;
      modelEl.append(opt);
    }
    modelEl.disabled = false;
    modelEl.value = specs.some((m) => m.id === prevModel) ? prevModel : specs[0].id;
    const current = specs.find((m) => m.id === modelEl.value) || specs[0];
    const ratioMap = current.ratios && Object.keys(current.ratios).length ? current.ratios : { "1:1": current.sizes || ["1024x1024"] };
    const ratioKeys = Object.keys(ratioMap);
    ratioEl.replaceChildren();
    for (const r of ratioKeys) {
      const opt = internalNode("option", r);
      opt.value = r;
      ratioEl.append(opt);
    }
    ratioEl.disabled = ratioKeys.length < 2;
    ratioEl.value = ratioKeys.includes(prevRatio) ? prevRatio : ratioKeys[0];
    syncResolutionForRatio(current, ratioMap, prevSize);
  }
  function syncResolutionForRatio(specObj, ratioMap, prevSize) {
    const ratioEl = $("image-ratio"),
      sizeEl = $("image-output-size");
    if (!ratioEl || !sizeEl) return;
    const map = ratioMap || specObj?.ratios || { "1:1": specObj?.sizes || ["1024x1024"] };
    const sizesForRatio = map[ratioEl.value] || specObj?.sizes || ["1024x1024"];
    sizeEl.replaceChildren();
    for (const sz of sizesForRatio) {
      const opt = internalNode("option", sz.includes("@")?sz.split("@").at(-1):sz);
      opt.value = sz;
      sizeEl.append(opt);
    }
    sizeEl.disabled = sizesForRatio.length < 2;
    sizeEl.value = sizesForRatio.includes(prevSize) ? prevSize : sizesForRatio[0];
  }
  const proToggle = $("image-professional-toggle"),
    proPanel = $("image-professional-settings");
  if (proToggle && proPanel) {
    proToggle.onclick = () => {
      const opening = proPanel.hidden;
      proPanel.hidden = !opening;
      proToggle.setAttribute("aria-expanded", String(opening));
    };
  }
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
  function imagePromptLimit() {
    return live?.privateImageRoute ? (selectedModelSpec()?.maxPromptChars ?? IMAGE_STUDIO_PROMPT_MAX) : IMAGE_STUDIO_PROMPT_MAX;
  }
  function compiled() {
    return compileImagePrompt($("image-prompt").value, spec(), resolve, {
      limit: imagePromptLimit(), privateRoute: Boolean(live?.privateImageRoute),
    });
  }
  function modelAvailable() {
    return !!selectedModelSpec();
  }
  function activeReferenceLimit() {
    return live?.privateImageRoute?(selectedModelSpec()?.maxReferences??10):10;
  }
  function priceCurrentSelection() {
    const line=$("image-selected-price"), hints=$("image-reference-limits");
    if(!line||!hints)return;
    const m=selectedModelSpec(), tier=m?.tariff?.[$("image-output-size")?.value];
    const active=Boolean(live?.privateImageRoute&&tier);
    line.hidden=!active;
    hints.textContent=active?videoText("Maksimal "+activeReferenceLimit()+" referensi JPG/PNG. WebP yang diimpor di sini diubah ke PNG.","Up to "+activeReferenceLimit()+" JPG/PNG references. WebP imported here is converted to PNG."):
      videoText("Maksimal 10 gambar referensi. Format umum: JPG, PNG, WebP.","Up to 10 image references. Common formats: JPG, PNG, WebP.");
    if(!active)return;
    const refs=slots.filter(s=>s.assetId).length;
    if(refs>activeReferenceLimit()){
      line.textContent=videoText("Referensi melebihi batas model. Lepas lampiran yang tidak digunakan.","Too many references. Remove unused attachments.");
      return;
    }
    const micros=tier[refs];
    const cny=(micros/1000000).toFixed(6).replace(/0{1,4}$/,"");
    const idr=Math.round(micros*live.idrPerCny/1000000);
    line.textContent=videoText("Harga pilihan ini: ¥"+cny+" (≈ Rp"+idr+") / gambar","Selected price: ¥"+cny+" (≈ Rp"+idr+") / image");
  }
  function preview() {
    priceCurrentSelection();
    const field = $("image-prompt");
    field.dataset.promptMax = String(imagePromptLimit());
    field.removeAttribute("maxlength");
    updatePromptCount("image-prompt");
    const hasPrompt = !!$("image-prompt").value.trim();
    let error = null;
    try {
      if(live?.privateImageRoute&&slots.some(slot=>{
        const asset=slot.assetId&&resolve(slot.assetId);
        return asset&&!["image/png","image/jpeg"].includes(asset.mime);
      }))throw Error("IMAGE_PRIVATE_REFERENCE_LIMIT");
      const compiledPrompt = hasPrompt ? compiled() : null;
      $("image-compiled-prompt").textContent = compiledPrompt ?? "Isi deskripsi gambar untuk menyusun prompt.";
      if (hasPrompt && compiledPrompt === field.value && live?.privateImageRoute) {
        $("image-compiled-prompt").textContent += videoText(
          "\n\n[Info: prompt utuh dikirim. Arahan tambahan Studio tidak ditambahkan karena batas model.]",
          "\n\n[Info: the full prompt is sent. Extra Studio directions do not fit the model limit.]"
        );
      }
    } catch (e) {
      error = e;
      $("image-compiled-prompt").textContent = message(e);
    }
    $("image-generate-ai").disabled =
      !!uploading ||
      sending ||
      !live?.liveAvailable ||
      !modelAvailable() ||
      (Boolean(live?.privateImageRoute)&&slots.filter(s=>s.assetId).length>activeReferenceLimit()) ||
      !hasPrompt ||
      !!error;
    if ($("image-generate")) $("image-generate").disabled = !hasPrompt || !!uploading;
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
        IMAGE_PROMPT_TOO_LONG: videoText("Prompt melebihi batas " + imagePromptLimit() + " karakter. Teks tidak dipotong otomatis.", "Prompt exceeds the " + imagePromptLimit() + "-character limit. Text is not truncated."),
        IMAGE_REFERENCE_TAG_UNBOUND: videoText("Tag referensi tidak punya lampiran. Pakai nomor sesuai urutan gambar.", "A reference tag is missing an attachment. Use the number shown beside the image."),
        IMAGE_REFERENCE_MISSING:
          "Referensi tidak tersedia. Lampirkan ulang gambar.",
        IMAGE_PRIVATE_REFERENCE_LIMIT: videoText("Referensi untuk model ini harus PNG/JPG dan sesuai batas ukuran. Impor ulang atau perkecil gambarnya.", "References for this model must be PNG/JPG and within the size limit. Reimport or resize the image."),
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
      $("image-reference-status").textContent = file.name + ": " + message(e);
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
    $("image-add-reference").disabled = slots.length >= activeReferenceLimit() || !!uploading;
    $("image-save-draft").disabled = !internalState?.projectHash || !!uploading;
    preview();
  }
  /* __ATTACH_SLOT_BEGIN__ */
  function attachSlot(slots, id, resolve, cap=10) {
    const asset = resolve(id);
    if (!asset || asset.kind !== "image")
      return { slots, error: null, ok: false };
    if (slots.some((s) => s.assetId === id))
      return { slots, error: "Gambar sudah dilampirkan.", ok: false };
    if(slots.filter(s=>s.assetId).length>=cap)return {slots,error:"Maksimal "+cap+" gambar referensi.",ok:false};
    const next = slots.map((s) => ({ ...s }));
    const empty = next.find((s) => !s.assetId);
    if (empty) empty.assetId = id;
    else if (next.length < cap) next.push({ assetId: id });
    else
      return { slots, error: "Maksimal "+cap+" gambar referensi.", ok: false };
    return { slots: next, error: null, ok: true };
  }
  /* __ATTACH_SLOT_END__ */
  function attach(id) {
    if (uploading) return false;
    const asset=resolve(id);
    if(live?.privateImageRoute&&asset&&!["image/png","image/jpeg"].includes(asset.mime)){
      $("image-reference-status").textContent=asset.name+": "+videoText("Impor ulang lewat Studio Gambar agar diubah ke PNG, atau pilih JPG/PNG.", "Reimport through Image Studio to convert to PNG, or choose JPG/PNG.");
      return false;
    }
    const result = attachSlot(slots, id, resolve, activeReferenceLimit());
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
      const status = await api("/api/image/status",{timeoutMs:18000});
      if (owner !== projectId) return;
      live = status;
      syncModelControls();
      const history=await api('/api/images/jobs');
      if(owner!==projectId)return;
      const pending=history.jobs?.find(j=>['submission_unknown','result_received'].includes(j.state));
      if(pending)$("image-status").textContent=pending.state==='submission_unknown'?(pending.autoClosedAt?videoText('Job lama ditutup dari daftar aktif. Admin perlu cocokkan riwayat biaya.','Old job removed from the active list. Ask an admin to reconcile charges.'):'Status gambar belum pasti. Jangan kirim ulang.'):'Hasil gambar diterima; sedang memulihkan aset.';
      const latest=latestStudioResult(history.jobs,j=>j.state);
      if(latest?.state==='ready')showResult(sdAssets.find(a=>a.id===latest.assetId),latest.updatedAt);
      else if(latest?.state==='failed'&&!pending){
        lastResult=null;
        $("image-result").replaceChildren();
        const node=$("image-status"),notice="Gambar AI gagal dibuat.";
        node.textContent=notice;
        studioResultTimer('image-history-status',latest,()=>{if(node.textContent===notice)node.textContent='';});
      }else if(!pending){
        lastResult=null;
        const hint=document.createElement("p");hint.className="hint";hint.textContent="Hasil gambar tampil selama 60 menit. Hasil tersimpan dapat dilihat di Aset (72 jam).";
        $("image-result").replaceChildren(hint);
        if (!status.liveAvailable || !modelAvailable()) {
          $("image-status").textContent = "Pembuatan gambar AI belum tersedia.";
        } else {
          $("image-status").textContent = "Siap membuat gambar.";
        }
      }
      if(Array.isArray(status.catalogPriceCards)){
        const list=$("image-price-list"),note=$("image-price-note");
        if(note)note.textContent=videoText("Tarif resmi per model. Angka rupiah hasil konversi; model bertarif menurut ukuran atau referensi mengikuti pilihan.", "Official tariff per model. Rupiah values are converted; size and reference tiers follow your selections.");
        if(list){
          list.replaceChildren();
          for(const row of status.catalogPriceCards){
            const price=row.priceConflict?videoText("Tarif resmi tidak konsisten","Conflicting published prices"):row.idr===null?videoText("Tarif belum tersedia","Price unavailable"):
              (row.from?videoText("Mulai ","From "):"")+"≈ Rp"+row.idr+"/"+videoText("gambar","image");
            const detail=row.largeCny?videoText(" · gambar besar ¥0,175; tambah ¥0,0375 per referensi"," · large image ¥0.175; add ¥0.0375 per reference"):"";
            list.append(internalNode("li",row.id+" · "+price+detail));
          }
          list.hidden=!status.catalogPriceCards.length;
        }
      }
      const priceState=$("image-price-status");
      if(priceState)priceState.textContent=status.liveAvailable&&modelAvailable()
        ? videoText("Siap","Ready")
        : status.models?.length?videoText("Model terbaca · belum bisa digunakan","Model detected · not available for generation")
        : status.configured?videoText("Aktif · belum siap","On · not ready"):"Off";
      if ($("image-engine-status")) {
        $("image-engine-status").textContent = status.liveAvailable && modelAvailable()
          ? "Siap membuat gambar."
          : "Pembuatan gambar AI belum tersedia.";
      }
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
    const activeModel = selectedModelSpec();
    if (sending || uploading || !live?.liveAvailable || !activeModel) return;
    sending = true;
    paint();
    try {
      const selectedSize = $("image-output-size")?.value || activeModel.sizes?.[0] || "1024x1024";
      const input = {
        model: activeModel.id,
        prompt: compiled(),
        size: selectedSize,
        references: spec().references,
      };
      const body = { input, consent: "I_ACCEPT_PROVIDER_CHARGES" };
      if(live.privateImageRoute){
        if(input.references.length>activeModel.maxReferences){
          $("image-status").textContent=videoText("Batas model: "+activeModel.maxPromptChars+" karakter, "+activeModel.maxReferences+" referensi.","Model limits: "+activeModel.maxPromptChars+" characters, "+activeModel.maxReferences+" references.");
          return;
        }
        const {cny,idr,budgetSufficient}=await api("/api/images/quote",{method:"POST",body:input,timeoutMs:18000});
        if(!budgetSufficient){$("image-status").textContent=videoText("Saldo tidak cukup untuk pilihan ini.","Insufficient balance for this selection.");return;}
        if(!confirm(videoText("Hasilkan satu gambar: ¥"+cny+" (≈ Rp"+idr+")?","Generate one image for ¥"+cny+" (≈ Rp"+idr+")?")))return;
        body.expectedPriceCny=cny;body.expectedPriceIdr=idr;
      }
      if(live.privateImageRoute){ /* exact per-model confirmation above */ }
      else if (typeof window.dramasakuCredits?.authorize === "function") {
        await window.dramasakuCredits.authorize("/api/images/generate", body);
      } else if (
        !confirm(
          "Hasilkan SATU gambar melalui " +
            (activeModel.label || activeModel.id) +
            " (" +
            selectedSize +
            ") dengan " +
            input.references.length +
            " referensi?",
        )
      )
        return;
      const { asset, jobId, state } = await api("/api/images/generate", {
        method: "POST",
        body,
      });
      if(state==='submitting'){ $("image-status").textContent=videoText('Gambar sedang diproses. Lihat hasil di Aset; jangan kirim ulang.','Image is processing. Check Assets; do not submit again.'); return; }
      if(state==='result_storage_failed'){ $("image-status").textContent="Penyimpanan hasil gagal. Jangan kirim ulang. Job "+jobId; return; }
      if(state==='result_received'){ $("image-status").textContent="Hasil diterima; sedang memulihkan aset. Jangan kirim ulang. Job "+jobId; return; }
      showResult(asset);
      studioNotice("image-status","Gambar AI tersimpan di Aset (72 jam).");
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
    if (slots.length < activeReferenceLimit()) {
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
  $("image-model")?.addEventListener("change", () => {
    syncModelControls();
    preview();
  });
  $("image-ratio")?.addEventListener("change", () => {
    syncResolutionForRatio(selectedModelSpec(), null, $("image-output-size")?.value);
    preview();
  });
  $("image-output-size")?.addEventListener("change", preview);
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
