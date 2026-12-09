const feedbackMessages = {
  STUDIO_UNAVAILABLE: ["Fitur sedang tidak tersedia. Coba lagi nanti atau hubungi admin.", "This feature is unavailable. Try again later or contact your admin."],
  STUDIO_REFERENCE_INVALID: ["Periksa format dan alamat lampiran.", "Check the attachment format and URL."],
  STUDIO_SETTINGS_CHANGED: ["Pengaturan berubah. Periksa kembali sebelum melanjutkan.", "Settings changed. Review them before continuing."],
  VIDEO_ACCOUNT_FULL: [
    "Dua slot akun sedang dipakai.",
    "Both account slots are in use.",
  ],
  VIDEO_CLIP_BUDGET: [
    "Total komitmen biaya klip melebihi Rp50.000.",
    "Total committed clip cost exceeds Rp50,000.",
  ],
  VIDEO_POLL_UNAVAILABLE: [
    "Status sementara belum dapat dibaca. Engine akan mengecek kembali.",
    "Status is temporarily unavailable. The engine will check again.",
  ],
  VIDEO_BALANCE: [
    "Saldo provider tidak cukup.",
    "The provider reported insufficient credit.",
  ],
  VIDEO_REFERENCE_DURATION: [
    "Periksa durasi video atau audio referensi.",
    "Check the reference video or audio duration.",
  ],
  VIDEO_CONTENT_POLICY: [
    "Konten belum dapat diproses. Tinjau prompt dan referensi.",
    "This content could not be processed. Review the prompt and references.",
  ],
  VIDEO_REFERENCE_UNAVAILABLE: [
    "Referensi belum dapat dibaca. Periksa URL dan masa berlaku.",
    "The reference could not be read. Check the URL and expiry.",
  ],
  VIDEO_RESULT_HOST_NOT_APPROVED: [
    "Hasil tersedia. Admin perlu memverifikasi host unduhan.",
    "Result available. The admin needs to verify the download host.",
  ],
  VIDEO_VIDEO_FETCH_FAILED: [
    "Pengambilan MP4 tertunda. Engine mengambil ulang task yang sama.",
    "MP4 retrieval is pending. The engine will fetch the same task again.",
  ],
  VIDEO_SUBMISSION_UNKNOWN: [
    "Pengiriman sedang direkonsiliasi.",
    "Submission is awaiting reconciliation.",
  ],
  VIDEO_ACCESS: [
    "Provider menolak akses akun.",
    "The provider denied account access.",
  ],
  VIDEO_RATE_LIMIT: [
    "Provider membatasi permintaan.",
    "The provider rate-limited the request.",
  ],
  VIDEO_PROVIDER_FAILED: [
    "Provider melaporkan kegagalan tanpa rincian yang dikenali.",
    "The provider reported a failure without a recognized reason.",
  ],
  VIDEO_PROVIDER_FAILED: [
    "Provider melaporkan kegagalan.",
    "The provider reported a failure.",
  ],
  VIDEO_INVALID_PARAMETER: [
    "Provider menolak parameter. Periksa pengaturan dan referensi.",
    "The provider rejected a parameter. Review settings and references.",
  ],
  VIDEO_BUDGET_REQUIRED: [
    "Anggaran tersedia belum mencukupi. Periksa Provider & Kredit.",
    "Insufficient available budget. Check Providers & Credit.",
  ],
  VIDEO_CONTROL_CHANGED: [
    "Anggaran berubah. Muat ulang sebelum menyimpan.",
    "The budget changed. Reload before saving.",
  ],
  VIDEO_ROUTE_DISABLED: [
    "Jalur ini belum diaktifkan admin.",
    "This route has not been enabled by the admin.",
  ],
  VIDEO_NO_ROUTE: [
    "Belum ada jalur aktif yang cocok.",
    "No compatible route is available.",
  ],
  VIDEO_CONTRACT_PENDING: [
    "Kontrak model belum dikonfirmasi.",
    "The model contract still needs confirmation.",
  ],
  VIDEO_TAG_UNBOUND: [
    "Ada tag prompt yang belum memiliki lampiran.",
    "A prompt reference tag has no matching attachment.",
  ],
  VIDEO_REQUEST_CHANGED: [
    "Prompt atau lampiran berubah. Periksa ulang.",
    "The prompt or attachments changed. Review again.",
  ],
  VIDEO_NOT_CREATED: [
    "Admin telah memastikan task tidak dibuat.",
    "The admin confirmed the task was never created.",
  ],
  VIDEO_MODEL_NOT_AVAILABLE: [
    "Key belum memiliki akses model ini.",
    "The key does not have access to this model.",
  ],
  VIDEO_NO_ACTIVE_KEY: [
    "Tambahkan key video aktif untuk provider ini.",
    "Add an active video key for this provider.",
  ],
  VIDEO_ROUTE_INVALID: [
    "Periksa harga, saldo, dan kapasitas. Maksimum Rp50.000 per klip.",
    "Check price, balance and capacity. The clip limit is Rp50,000.",
  ],
  VIDEO_QUOTE_CHANGED: [
    "Estimasi biaya berubah. Tinjau ulang.",
    "The cost estimate changed. Review again.",
  ],
  STUDIO_VIDEO_METADATA_REQUIRED: ['Metadata video belum terverifikasi. Unggah video melalui Studio.','Upload video through Studio to verify metadata.'],
  STUDIO_VIDEO_TOTAL_BYTES: ['Gabungan video melebihi 10 MB (10.000.000 byte). Ganti atau lepas lampiran.','Combined videos exceed 10,000,000 bytes.'],
  STUDIO_VIDEO_TOTAL_DURATION: ['Total durasi video sumber melebihi durasi hasil (maksimum 30 detik). Ubah durasi atau lampiran; tidak dipotong otomatis.','Combined source duration exceeds output duration (maximum 30 seconds).'],
  VIDEO_SETTINGS_UNSUPPORTED: [
    "Pengaturan tidak cocok dengan kontrak model.",
    "These settings are incompatible with the model.",
  ],
  // Kode gerbang One Gate (Tugas 5.1) — tanpa entri ini videoMessage()
  // mengembalikan kode mentahnya, dan panel Gerbang menampilkan kode,
  // bukan alasan Bahasa Indonesia.
  VIDEO_SOURCE_INVALID: [
    "Sumber permintaan video tidak dikenal.",
    "Unknown video request source.",
  ],
  VIDEO_VIDEO_DISABLED: [
    "Video belum diaktifkan. Jalankan konsol dengan STUDIO_OFFLINE=0.",
    "Video is not enabled. Start the console with STUDIO_OFFLINE=0.",
  ],
  VIDEO_MODEL_PROFILE_UNVERIFIED: [
    "Profil model belum terverifikasi. Jalankan Periksa Koneksi.",
    "The model profile is not verified. Run Check Connection.",
  ],
  VIDEO_COST_CONSENT_REQUIRED: [
    "Konfirmasi biaya diperlukan sebelum generate.",
    "Cost confirmation is required before generating.",
  ],
  VIDEO_ACTION_INVALID: [
    "Permintaan tidak valid. Muat ulang halaman lalu ulangi.",
    "Invalid request. Reload the page and try again.",
  ],
  VIDEO_MODEL_NOT_DOCUMENTED: [
    "Model ini belum punya profil Hubmodel yang didokumentasikan.",
    "This model has no documented Hubmodel profile.",
  ],
  PILOT_ONE_MODEL_FIVE_SECONDS: [
    "Mode tes pilot 1x hanya untuk model pilot (HT 2.5 · 480p · 5 detik).",
    "1x pilot test mode only allows the configured pilot model (HT 2.5 · 480p · 5s).",
  ],
  PILOT_NOT_ARMED: [
    "Aktifkan sakelar tes 1x di Dashboard Admin terlebih dahulu.",
    "Enable the 1x test switch in Dashboard Admin first.",
  ],
  PILOT_BUDGET_REQUIRED: [
    "Saldo alokasi tidak mencukupi. Tambahkan alokasi di Dashboard Admin terlebih dahulu.",
    "Team allocation balance is insufficient. Add allocation in Dashboard Admin first.",
  ],
  PILOT_PREVIOUS_RECEIPT_PENDING: [
    "Satu tugas video sebelumnya masih menunggu pencocokan hasil. Jangan Generate ulang.",
    "A previous video job is still pending receipt reconciliation. Do not Generate again.",
  ],
  HUBMODEL_CATALOG_CHECK_REQUIRED: [
    "Jalankan Periksa Koneksi pada kunci Video Hubmodel di menu Kunci API terlebih dahulu.",
    "Run Check Connection on the Hubmodel Video key in API Keys first.",
  ],
  INVALID_PROMPT: [
    "Prompt wajib diisi, maksimal 20.000 karakter.",
    "The prompt is required, max 20,000 characters.",
  ],
  REF_LIMIT: [
    "Jumlah referensi melebihi batas model.",
    "Too many references for this model.",
  ],
  VIDEO_LOCAL_ASSETS_NEED_PUBLIC_REFERENCE: [
    "Lampiran lokal butuh URL publik. Kosongkan kolom URL publik aset — staging dibuat otomatis.",
    "Local attachments need a public URL. Leave the asset public-URL field empty — staging is created automatically.",
  ],
  VIDEO_HISTORY_FULL: [
    "Riwayat video penuh. Hubungi admin.",
    "Video history is full. Contact the admin.",
  ],
  VIDEO_DUPLICATE_JOB: [
    "Video yang sama sedang dibuat. Tunggu selesai atau ubah input.",
    "The same video is already being generated. Wait for it or change the input.",
  ],
  CREDIT_INSUFFICIENT: [
    "Saldo operator tidak cukup. Isi lewat Pengelolaan Kredit → Alokasi tim.",
    "Operator balance is insufficient. Top up via Credit Management → Team allocation.",
  ],
};
function videoMessage(code) {
  return feedbackMessages[code] ? videoText(...feedbackMessages[code]) : code;
}
function videoProgress(job) {
  const id = job.status,
    minutes = Math.floor(
      Math.max(0, Date.now() - Date.parse(job.sentAt || job.createdAt)) / 60000,
    );
  const stages = {
    waiting:
      (job.routePaused
        ? videoText("Pembuatan dijeda · ", "Creation paused · ")
        : "") +
      videoText("Posisi antrean ", "Queue position ") +
      (job.position || "…") +
      " · " +
      (job.etaSeconds
        ? videoText("sekitar ", "about ") +
          Math.ceil(job.etaSeconds / 60) +
          videoText(" menit", " min")
        : videoText("estimasi belum tersedia", "estimate pending")),
    sending: videoText("Mengirim pekerjaan…", "Submitting job…"),
    submitted: videoText("Pekerjaan diterima", "Job accepted"),
    queued: videoText("Dalam antrean", "Queued"),
    running:
      videoText("Sedang render video", "Rendering video") +
      " · " +
      (job.progress != null
        ? job.progress + "%"
        : minutes + videoText(" menit", " min")),
    download_pending: videoText(
      "Render selesai · mengambil file MP4",
      "Render complete · downloading MP4 file",
    ),
    submission_unknown: videoText(
      "Status kirim belum pasti · cek Task Logs (jangan kirim ulang)",
      "Submission status unclear · check Task Logs (do not resend)",
    ),
    cancelled: videoText("Dibatalkan", "Cancelled"),
    ready: videoText("File MP4 siap diputar & diunduh", "MP4 file ready to play & download"),
    failed: videoText("Gagal", "Failed"),
    expired: videoText("Kedaluwarsa", "Expired"),
  };
  const group = document.createElement("div");
  group.className = "job-progress";
  const label = document.createElement("span");
  label.textContent = stages[id] || id;
  group.append(label);
  if (
    [
      "waiting",
      "sending",
      "submitted",
      "queued",
      "running",
      "download_pending",
    ].includes(id)
  ) {
    const bar = document.createElement("progress");
    bar.max = 100;
    bar.setAttribute("aria-label", label.textContent);
    if (["running", "queued", "submitted"].includes(id) && job.progress != null)
      bar.value = job.progress;
    group.append(bar);
  }
  if (job.feedback || job.errorCode) {
    const reason = document.createElement("small");
    const code = job.feedback || job.errorCode;
    reason.textContent = feedbackMessages[code]
      ? videoMessage(code)
      : videoText("Perlu pemeriksaan admin", "Admin review needed") +
        (adminView()?" · "+code:"");
    group.append(reason);
  }
  if (id === "waiting")
    group.append(
      internalButton(videoText("Batalkan", "Cancel"), async () => {
        try {
          await api("/api/video/jobs/" + job.id + "/cancel", {
            method: "POST",
            body: {},
          });
          await sdRenderLiveJobs();
        } catch (e) {
          sdText("sd-live-status", videoMessage(e.message));
        }
      }),
    );
  return group;
}
$("language-switch").addEventListener("change", () => {
  if (csrf && location.hash === "#video-studio")
    sdRenderLiveJobs().catch(() => {});
});
