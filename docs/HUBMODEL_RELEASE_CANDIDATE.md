# Kandidat Rilis Hubmodel-Only & Isolasi Signed-Media Sempit

> **Status:** **BUKAN rilis produksi (`productionReady: false`, `paidCallsEnabled: false`).** Jangan menandai siap produksi sebelum seluruh blocker kontrak terverifikasi dan tes berbayar (canary) disetujui Mas Ardi serta lulus.

Dokumen ini melengkapi [`COOLIFY_STAGING_DEPLOY.md`](./COOLIFY_STAGING_DEPLOY.md) dan [`RELEASE_RUNBOOK.md`](./RELEASE_RUNBOOK.md) untuk jalur produksi awal yang difokuskan pada **satu model: `seedance2.5-S（全参考）`**.

## 1. Isolasi Akses Signed-Media Sempit (`DRAMASAKU_REFERENCE_MEDIA_ORIGIN`)
Agar server Hubmodel dapat mengambil file referensi media tanpa membuka dashboard atau API ke publik:

- **Hostname Dashboard/API (`DRAMASAKU_PUBLIC_ORIGIN`, contoh `https://studio-stg.example`):**
  - Tetap dikunci penuh di balik **Cloudflare Access** (default deny, allowlist tim, MFA) + login tim + CSRF + validasi `Host`/`Origin`.
  - Ketika `DRAMASAKU_REFERENCE_MEDIA_ORIGIN` aktif, `/reference-media/...` **tidak dilayani** di hostname dashboard.
- **Hostname Signed-Media Terpisah (`DRAMASAKU_REFERENCE_MEDIA_ORIGIN`, opsional, contoh `https://media-stg.example`):**
  - Wajib `https://` persis tanpa path/trailing slash dan **berbeda** dari `DRAMASAKU_PUBLIC_ORIGIN`.
  - Server **hanya** mengizinkan `GET`/`HEAD` pada `/reference-media/<24-hex-asset-id>/<13-digit-expiry-ms>/<64-hex-hmac-sha256>` yang lolos verifikasi HMAC (`reference-delivery.mjs`, TTL maks 1 jam, retensi aset maks 72 jam).
  - Header respons dipaksa `Cache-Control: private, no-store, max-age=0` dan `X-Robots-Tag: noindex, nofollow`.
  - **Semua path dan metode lain** (`/`, `/api/*`, `/api/health`, `/api/login`, `/reference-media/`, unsigned `/reference-media/<id>`, `POST`/`PUT`/`DELETE`) di-hard-deny (`404 MEDIA_UNAVAILABLE`).

## 2. Endpoint Kesiapan Tanpa Biaya (`GET /api/hubmodel/readiness`)
Endpoint baca-saja terautentikasi (`401` bila anonim, 0 egress, tanpa secret) yang melaporkan:
- `productionReady: false` dan `paidCallsEnabled: false` (default fail-closed),
- `primaryProductionCandidate: "seedance2.5-S（全参考）"`,
- `signedMedia.mode` (`dedicated_origin` | `shared_origin` | `unconfigured`) dan `dashboardBlockedOnMediaHost`,
- `mediaHostsAllowlist` (status & jumlah host pada `DRAMASAKU_HUBMODEL_MEDIA_HOSTS`),
- `payloadShape` (`content` | `legacy`) serta daftar `blockers` eksplisit.

## 3. Blocker Kontrak Persis untuk Jalur Awal `seedance2.5-S（全参考）`
1. **API Saldo & Debit Machine-Readable (Belum Ada):**
   - Dashboard UI Hubmodel menampilkan `Current Balance`, `Usage Logs` (kolom `Cost`), dan `Task Logs` (`status`/`task ID`), namun dok publik `huatianli.cc/docs/` **belum mendokumentasikan endpoint API saldo resmi maupun korelasi `task_id` ↔ debit aktual**.
2. **Kontrak Create/Status & Bentuk Referensi untuk `seedance2.5-S（全参考）`:**
   - Dok publik `huatianli.cc/docs/` mengonfirmasi pola asinkron `POST /v1/video/generations` dan `GET /v1/video/generations/{task_id}`, tetapi **belum mengonfirmasi kontrak exact ID `seedance2.5-S（全参考）`**:
     - Perbedaan sintaks tag prompt: codebase saat ini menormalisasi ke `@Image1`/`@Video1`/`@Audio1`, sedangkan UI Model Square menampilkan `[Image 1]`/`[Video 1]`/`[Audio 1]`.
     - Bentuk field referensi live (`content` array vs `*_refs` legacy) dan dukungan durasi non-kelipatan-5 (mis. 6 detik untuk MP4 5,056 dtk tanpa trim).
     - Resolusi 480p/1080p dan batas ukuran aset (UI `/pricing` mencatat 480p/720p/1080p & tiap aset ≤ 10 MB; codebase saat ini mengunci 720p & total video ≤ 10 MB/job).
3. **Allowlist Host Hasil (`DRAMASAKU_HUBMODEL_MEDIA_HOSTS`) & Persetujuan Canary:**
   - Host exact URL MP4 hasil dari `seedance2.5-S（全参考）` belum diverifikasi.
   - Tes berbayar (mis. 1 klip 6 detik 720p ≈ ¥2,10 bila didukung) tetap terkunci sampai disetujui eksplisit Mas Ardi.
