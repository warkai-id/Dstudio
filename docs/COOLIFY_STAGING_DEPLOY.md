# Coolify Linux Staging Deployment & Rollback Runbook (Baseline `f14f694`)

Dokumen ini mendampingi [`VPS_TEAM_HANDOFF.md`](./VPS_TEAM_HANDOFF.md) untuk membangun dan menjalankan **Dramasaku Studio** di Linux melalui **Coolify** dari baseline `dramaku-studio/Dstudio` (`sync/aragi-e7a3b729` @ `f14f694`), **bukan** repo lama AIIDE (`1ee494a`) dan **tanpa** patch tes berbayar (`b3a46b0`).

## 1. Ringkasan Build & Isolasi
- **Dockerfile:** [`Dockerfile`](../Dockerfile) (`node:22-bookworm-slim`, `ffmpeg`/`ffprobe`, `curl`, non-root user `node` UID 1000).
- **Entrypoint:** `node scripts/start-staging-console.mjs` (menggunakan [`staging-console-lib.mjs`](../scripts/staging-console-lib.mjs)).
- **Mode:** `internalTeam: true`, `teamLogin: true`, `managedVideo: true`, Hubmodel-only, **paid OFF** (`paidCallsEnabled: false`, `HUBMODEL_WALLET_UNVERIFIED`).
- **Volume data persisten:** `/data` (terpisah dari `/app` yang immutable), dipaksa mode POSIX `0700` dan file sensitif (`team-password.json`, `credentials.enc.json`, `key-pools.enc.json`, `.console.lock`) mode `0600`.
- **Single-instance lock:** `.console.lock` di `/data` menolak instance kedua yang memakai volume/SQLite yang sama. **Selalu set replicas = 1** di Coolify.

## 2. Konfigurasi Coolify (Nama Env — Tanpa Nilai)
Set di Coolify Environment Variables (jangan pernah commit nilai rahasia ke Git):
- `PORT`: `4184` (internal container port untuk Traefik/Coolify)
- `STUDIO_OFFLINE`: `1` (paid tetap terkunci meski diubah karena `internalTeam: true`)
- `DRAMASAKU_DATA_DIR`: `/data`
- `DRAMASAKU_CONTAINER_BIND`: `1` (mengizinkan bind `0.0.0.0` di dalam jaringan internal container; `Host`/`Origin` tetap divalidasi ketat terhadap `DRAMASAKU_PUBLIC_ORIGIN`)
- `DRAMASAKU_PUBLIC_ORIGIN`: exact `https://<hostname-staging>` (tanpa path atau `/` di akhir)
- `DRAMASAKU_LOCAL_ADMIN_TOKEN`: secret acak ≥ 20 karakter (dari secret manager)
- `DRAMASAKU_VAULT_KEY_B64`: secret acak 32-byte base64 (mis. `openssl rand -base64 32`)
- `DRAMASAKU_INITIAL_TEAM_PASSWORD`: password admin unik (≥ 12 karakter, huruf + angka + simbol, **bukan** `654321`). Digunakan **hanya pada boot pertama** untuk menulis `/data/team-password.json` (mode `0600`) sebelum server listen. **Hapus env ini dari Coolify segera setelah boot pertama sukses.**
- `DRAMASAKU_PAYLOAD_SHAPE`: `content` (opsional, default `content`)
- `DRAMASAKU_HUBMODEL_MEDIA_HOSTS`: kosongkan dulu sampai kontrak host hasil diverifikasi

### Persistent Storage di Coolify
- Mount 1 persistent volume ke **`/data`** (pastikan kepemilikan UID `1000:1000` / `node:node`, mode `0700`).
- Jangan me-mount 2 container ke volume `/data` yang sama (SQLite `internal-credit.sqlite` + `video-jobs.json` adalah single-writer).

## 3. Healthcheck & Verifikasi Pasca-Deploy (Tanpa Key Asli)
Container memiliki built-in `HEALTHCHECK` ke `http://127.0.0.1:4184/api/health` yang memverifikasi:
- `"ok":true`
- `"paidCallsEnabled":false`

Cek smoke no-cost setelah container `healthy`:
1. Buka `DRAMASAKU_PUBLIC_ORIGIN` (di balik Cloudflare Access): pastikan halaman login Dramasaku tampil (bukan AIIDE).
2. Pastikan password bootstrap `654321` **ditolak (`401`)**, sedangkan password admin unik berhasil masuk.
3. Di **Dashboard Admin**: pastikan hanya Hubmodel, status dompet `Saldo CNY belum terverifikasi`, dan tidak ada menu top-up/alokasi internal.
4. Di **Kunci API**: pastikan provider selain `hubmodel` ditolak (`422 KEY_PROVIDER_UNSUPPORTED`).
5. Di **Buat Video**: unggah 1 referensi lokal, pastikan validasi berjalan dan tombol **Generate tetap terkunci** (`HUBMODEL_WALLET_UNVERIFIED`, 0 paid call).

## 4. Backup Terkoordinasi & Prosedur Rollback
### Backup
Cadangkan seluruh isi `/data` secara konsisten (hentikan container singkat atau gunakan snapshot filesystem agar SQLite + WAL/SHM, vault terenkripsi, `team-password.json`, `seedance-assets`, `video`, `production`, `workflow` sinkron). Simpan `DRAMASAKU_VAULT_KEY_B64` terpisah di secret manager.

### Rollback
1. **Blokir perubahan baru** dan catat SHA/tag yang bermasalah beserta log error.
2. Di Coolify, **redeploy image/commit SHA sebelumnya** yang kompatibel dengan skema `/data` (mis. tag release sebelumnya).
3. **Jangan menimpa `/data` (SQLite/ledger/riwayat terbaru) dengan backup lama** kecuali atas instruksi eksplisit pemilik data melalui prosedur recovery terpisah.
4. Setelah container rollback berstatus `healthy`, verifikasi ulang:
   - `GET /api/health` → `ok: true`, `paidCallsEnabled: false`
   - Login admin tetap bekerja dengan `/data/team-password.json` yang ada
   - Riwayat/aset sebelumnya tetap terbaca tanpa duplikasi.

## Tes berbayar terbatas, jika diminta pemilik
Build staging tetap mati saat boot. Untuk menyiapkan kemampuan tes **tanpa mengirim job saat deploy**, set `DRAMASAKU_TEAM_PAID_CANARY=1` dan `STUDIO_OFFLINE=0` pada deployment kandidat. Konfigurasi memerlukan origin HTTPS dashboard dan origin HTTPS signed-media yang berbeda, plus allowlist hostname hasil Hubmodel yang sudah diverifikasi. Jika tidak ada, tetap mati. Tidak ada sakelar produksi umum atau rute paid lain yang dibuka. Cek health menunjukkan `ok: true` dan `paidCallsEnabled: false` sebelum Admin menyalakan sesi.

1. Admin gunakan **Kunci API → Periksa Koneksi** dan pastikan key Video Hubmodel yang dipilih memuat Seedance S.
2. Admin masukkan nominal CNY yang benar-benar masuk dan referensi top-up unik pada **Alokasi tes**. Ini anggaran lokal, **bukan** saldo provider live. Pencatatan referensi yang sama tidak menggandakan alokasi.
3. Admin nyalakan sakelar dan konfirmasi preview satu video **Seedance S 720p, 5 detik, estimasi ¥1,75**. Menyalakan sakelar tidak mengirim job. Switch terpakai satu kali, kedaluwarsa, dan kembali mati jika server restart. Tidak ada batas tarif keras di sisi provider yang dibuktikan; pastikan juga batas kuota token Hubmodel sesuai anggaran tes.
4. Setelah konfirmasi biaya, Dramasaku menahan alokasi dan mengirim satu permintaan Hubmodel. Jika sudah ada Task ID, aplikasi cek dan unduh hasil dari ID sama. Jika belum jelas, jangan Generate ulang. Penolakan definitif tanpa charge dilepas; kegagalan setelah Task ID tidak diasumsikan refund.
5. Untuk menyelesaikan biaya pilot, cocokkan Task ID dan debit bersih dari Hubmodel Task Logs di panel Admin (0 hanya bila refund penuh tercatat), tanpa membebankan estimasi sebagai debit aktual. Sumber dicatat sebagai pencocokan Admin, bukan bukti API otomatis. Jika submit ambigu tanpa Task ID, alokasi tetap tertahan; jangan reset data atau mengirim ulang. Laporkan ke penanggung jawab untuk verifikasi provider.

Gunakan **Uji Mode Lokal** di Buat Video untuk validasi prompt dan referensi tanpa request provider atau debit. Tes ini tidak membuktikan kontrak live. Tidak ada klip nyata atau perubahan produksi pada handoff ini.

### Antrean unduh dan pencocokan biaya
- Dalam pemantauan otomatis, satu transfer MP4 berjalan sekaligus; pengecekan status job lain tetap jalan. Status render selesai tidak berarti MP4 sudah siap. Saat MP4 belum siap, ambil ulang hasil dari Task ID yang sama, bukan Generate ulang.
- Di Dashboard Admin, alokasi tes CNY adalah jatah internal Dramasaku, bukan saldo live Hubmodel. Jika dompet yang sama dipakai produk lain, pisahkan jatah masing-masing; jangan membukukan seluruh saldo dua kali. Tidak ada dompet pengguna.
- Cocokkan hanya dengan bukti di Hubmodel: Task ID yang sudah tertaut, hasil debit/refund/tanpa debit, debit bersih, dan referensi unik transaksi atau log. Refund penuh/tanpa debit hanya untuk job gagal dengan bukti. Status ambigu tetap menahan alokasi. Estimasi katalog bukan laporan debit. Data lama tanpa jenis bukti diberi label pencocokan lama.
- Uji tanpa biaya: pastikan dashboard menyebut alokasi, Generate Berbayar tetap OFF saat boot, dan jangan submit job nyata saat menyiapkan staging. Retry unduh bukan submit.
