# Checkpoint Dramasaku Studio | 10 Desember 2026

| Area | Status terverifikasi |
|---|---|
| Staging | Commit `bbecf78` selesai terpasang dari `deploy/studio-stg`. |
| Studio Gambar | Profil privat berhasil disimpan lewat Dashboard Admin. Katalog aktual memuat 24 model; harga berubah menurut pilihan, dan tombol aktif saat prompt valid serta anggaran cukup. |
| Studio Video | Panel Video kembali dibuka dan pilihan model tampil. Tidak ada perubahan routing, kunci, saldo, atau job berbayar dari QC ini. |
| QC browser | Desktop dan tampilan 390 px diverifikasi. Generate berbayar sampai Aset dan debit aktual Gambar belum diuji. |

## Operasional
- Anggota tim membuka Studio Gambar, memilih model, rasio, resolusi, dan referensi sesuai batas model, lalu memeriksa harga sebelum mengonfirmasi.
- Admin mengimpor profil sekali melalui Dashboard Admin → Konfigurasi privat Studio Gambar. Logout tidak menghapus profil. Simpan ulang hanya bila konfigurasi memang berubah. Profil tidak dimasukkan ke Git atau dokumen tim.
- Perubahan aplikasi mengikuti `AGENTS.md` dan jalur repo staging. Coolify tetap untuk infrastruktur server. Jangan ubah routing Video untuk membuka Gambar.
- Sebelum pilot berbayar, cocokkan harga dan saldo. Setelah satu job disetujui, verifikasi hasil di Aset dan satu debit. Jika status kirim belum pasti, jangan kirim ulang.
- Bila perlu rollback, pilih build staging terakhir yang terverifikasi dan pastikan tidak ada job yang bisa terganggu. Jangan menghapus profil, aset, atau catatan anggaran sebagai bagian dari rollback kode.

Panduan tim dikelola di dokumen operasional terpisah; checkpoint ini tidak memuat detail integrasi privat.
