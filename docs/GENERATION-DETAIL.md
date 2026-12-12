# Hasil Generate di Aset
Job Video dan Gambar baru menyimpan prompt yang dikirim serta referensi lokal sesuai urutan. Buka **Detail Generate** di kartu Aset untuk membaca atau menyalin prompt. Gambar dan video acuan ditampilkan sebagai pratinjau; audio ditampilkan dengan nama berkas. Referensi yang telah dihapus atau kedaluwarsa tetap tercatat posisinya, tanpa salinan media tersembunyi. Job lama tanpa catatan tetap dapat dibuka seperti biasa, tanpa detail yang direka ulang.

Detail hanya dibaca dalam proyek aktif setelah login. Detail tidak menyimpan key, saldo, ID task provider, tautan referensi bertanda tangan, atau kuitansi provider. Prompt dan referensi tetap mengikuti masa simpan aset; ekspor secara sengaja memasukkannya ke paket proyek saat tersedia. Paket yang memuat detail menggunakan versi 3; versi 1 dan 2 tetap bisa dibuka. Versi aplikasi lama tidak dapat mengimpor paket versi 3.

Pemulihan tetap menggunakan hasil job yang sama. Gangguan unduh atau arsip bukan alasan mengirim ulang Generate; jangan kirim ulang jika penerimaan job belum dipastikan. Perubahan ini tidak mengubah rute, tarif, sakelar, atau batas lama proyek.

## Kontrol dan lampiran Studio
- Studio Video menunjukkan centang audio keluaran dan tanda air hanya jika model menawarkan pengaturan masing-masing. Kontrol audio keluaran tidak sama dengan kolom lampiran audio karakter; dukungan lampiran tetap mengikuti batas model.
- Unggahan referensi Video memeriksa jenis media dari isi berkas lalu membacanya sebelum diterima. File yang gagal tidak ikut request; file valid dalam pilihan yang sama tetap diproses. File valid yang tersimpan tetapi tidak memenuhi batas lampiran ditandai belum terlampir.
- Impor di Studio Gambar mengubah WebP menjadi PNG ketika jalur gambar berbayar memerlukan PNG/JPG. WebP yang sudah ada di Aset perlu diimpor ulang untuk jalur tersebut. Harga awal generik diganti petunjuk agar pengguna melihat harga berdasarkan pilihan model, rasio/resolusi, dan referensi.
- Media dan detail Aset yang terikat proyek hanya dilayani pada proyek aktif. Mekanisme penyerahan referensi yang berlaku untuk job tidak berubah.

## Job lama dan penanganan deposit
- Batas antrian staging video adalah 6 jam untuk job yang belum pernah dikirim. Job itu dibatalkan secara lokal dan cadangannya tidak digunakan.
- Timeout pengiriman tanpa Task ID ditandai keluar dari proses aktif setelah 6 jam, tetapi tetap dapat diperiksa dan tidak membuka kembali biaya yang belum terkonfirmasi. Jangan mengulang permintaan yang sama. Admin memeriksa log tugas dan riwayat pemakaian; konfirmasi tidak dibuat atau sambungkan Task ID asli melalui pemulihan video.
- Hasil yang sudah diterima atau memiliki Task ID tidak dinyatakan gagal hanya karena umur atau gangguan unduh. Status provider yang jelas dan bukti pembayaran/refund tetap menjadi dasar penyelesaian.
- Hasil Video yang ada di Aset diputar/diunduh dari arsip proyek, bukan dari riwayat job. Riwayat Video sendiri memakai batas proyek aktif.

## Info Lampiran Studio Video
Satu kartu lipat menjelaskan aturan model/mode yang dipilih. JPG/JPEG dan PNG diterima hingga 10 MiB; WebP tetap boleh tersimpan untuk kegunaan lain, tetapi tidak dapat dipakai sebagai referensi Video. Isi berkas dicek saat upload dan aset lama dicek kembali sebelum submit. Untuk MP4/MOV, UI menunjukkan batas lokal yang benar, bukan batas upstream yang lebih besar. MP3/WAV/M4A hanya ditampilkan jika didukung model dan mengikuti batas ukuran masing-masing format. Durasi video/audio diperiksa terpisah; tidak ada pemotongan otomatis.
