# Aturan kerja Dramasaku Studio

## Pembagian konfigurasi
- **Repo:** kode dan konfigurasi aplikasi nonrahasia, termasuk sakelar fitur, aturan model, serta konfigurasi build. Simpan perubahan staging di jalur rilis staging, dengan batas lingkungan yang eksplisit. Jangan aktifkan fitur staging di produksi.
- **Coolify:** konfigurasi server dan resource, seperti domain, volume, port/bind, limit CPU/RAM, runtime environment yang sudah dikelola server, dan secret. Jangan duplikasi nilai yang dikelola Coolify ke repo. Perubahan di area ini ditangani admin Coolify; jangan mengakali batas izin akun.
- **Vault aplikasi:** key provider dan kredensial. Jangan taruh key, token, kata sandi, data pengguna, saldo, atau informasi integrasi rahasia di Git, log, tes, atau UI anggota tim. Cek visibilitas repo sebelum push. Contoh dan tes wajib pakai data tiruan.

## Rilis staging
1. Cek commit yang benar-benar berjalan di staging, buat perubahan dari baseline itu, dan pastikan ruang lingkup rilis disetujui Mas Ardi.
2. Jalankan tes lokal. Untuk perubahan berbayar, uji pakai provider tiruan: hak akses, biaya, saldo, submit sekali, dan hasil kembali ke Aset. Uji juga bahwa alur studio yang tidak diubah tetap berjalan. Jangan mengandalkan laporan agen tanpa bukti.
3. Sebelum push, pastikan perubahan tidak membuka rahasia dan cek lagi bahwa HEAD staging belum bergeser. Satu deploy pada satu waktu. Jangan mulai cutover saat ada job yang bisa terganggu. Catat commit sebelumnya untuk rollback.
4. Setelah deploy, verifikasi commit, health, serta tampilan Admin dan anggota tim di desktop dan HP. Periksa harga, status kesiapan, dan bahwa UI anggota tidak membocorkan nama provider. Jangan klik Generate berbayar tanpa izin uji terpisah.
5. Kalau gagal, hentikan rilis lanjutan dan rollback bila perlu. Jangan kirim ulang job yang status submit-nya belum jelas. Catat commit, hasil verifikasi, hambatan, dan langkah berikutnya.

Panduan teknis: [Deploy staging di Coolify](docs/COOLIFY_STAGING_DEPLOY.md).
