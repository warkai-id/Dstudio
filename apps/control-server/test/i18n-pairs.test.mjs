import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';

// Tugas 6 (spec 3 Des 2026) — multi bahasa (i18n): semua label baru Tugas 1–5
// + temuan C14 punya pasangan id/en (atau videoText), tanpa duplikat, tanpa
// pasangan mati, tanpa regresi.
//
// Aturan yang ditegakkan di sini (spec §Tugas 6 + risiko R4):
// - tiap pasangan baru: id dan en tak kosong dan berbeda; id unik di seluruh
//   daftar pairs; en unik di seluruh daftar pairs (Map i18n memakai id dan
//   en sebagai kunci — duplikat menimpa pasangan lain);
// - tiap label tabel spec butir 1–20 ada sebagai pasangan ATAU pemakaian
//   videoText/txt (salah satu, bukan keduanya — asersi anti-duplikat);
// - tiap teks sumber pasangan baru muncul di sumber UI dengan jumlah yang
//   didokumentasikan (tripwire R4: bila suatu teks dipakai di tempat baru
//   dengan arti kedua, hitungannya berubah dan tes ini gagal — periksa
//   artinya dulu, jangan tambah pasangan buta-buta);
// - pasangan mati batas harian sudah tidak ada.
//
// Yang SENGAJA tidak ditegakkan di sini (kondisi lama, di luar cakupan —
// dicatat, bukan diperbaiki diam-diam):
// - 12 id duplikat yang sudah ada sebelum Tugas 6 (Proyek & Cerita, Kunci
//   API, Masuk untuk menyiapkan draf., Buat videomu, Model Seedance, Jenis
//   pembuatan, Deskripsi video, Rasio gambar, Durasi, Resolusi, Tambahkan
//   referensi, Draf video terbaru — semuanya duplikat identik kecuali
//   'Deskripsi video' yang punya dua en berbeda: 'Creative prompt' vs
//   'Video description');
// - 4 pasangan id==en yang sudah ada (DRAMASAKU STUDIO, Creative AI,
//   Video AI, Video) — menerjemahkan ke dirinya sendiri, tidak merusak;
// - label di LUAR area yang diubah (settle-form, rate-form, header tabel,
//   tombol "Muat ulang transaksi" dsb.) yang belum punya pasangan — dicatat
//   di laporan Tugas 6 sebagai kekurangan yang diketahui.

const i18nSrc = await readFile(new URL('../i18n.js', import.meta.url), 'utf8');
const uiSrc = await readFile(new URL('../ui.html', import.meta.url), 'utf8');

// Sumber UI (teks): ui.html + semua .js/.mjs di apps/control-server, kecuali
// test/ (tes ini sendiri berisi semua string itu) dan i18n.js (daftar pairs).
const srcFiles = ['ui.html'];
for (const f of await readdir(new URL('..', import.meta.url))) {
  if ((f.endsWith('.js') || f.endsWith('.mjs')) && f !== 'i18n.js') srcFiles.push(f);
}
const srcTexts = {};
for (const f of srcFiles) srcTexts[f] = await readFile(new URL('../' + f, import.meta.url), 'utf8');
const jsFiles = Object.keys(srcTexts).filter(f => f !== 'ui.html');
const jsSrc = jsFiles.map(f => srcTexts[f]).join('\n');

// Hitung kemunculan literal di sumber UI, tanpa baris komentar penuh (//).
function countOccurrences(needle) {
  let n = 0;
  for (const text of Object.values(srcTexts)) {
    const stripped = text.split('\n').filter(l => !l.trimStart().startsWith('//')).join('\n');
    n += stripped.split(needle).length - 1;
  }
  return n;
}

// Ekstrak semua pasangan ['id','en'] dari i18n.js.
const pairRe = /\['((?:[^'\\]|\\.)*)','((?:[^'\\]|\\.)*)'\]/g;
const pairs = [...i18nSrc.matchAll(pairRe)].map(m => [m[1], m[2]]);
const pairById = new Map();
for (const [id, en] of pairs) {
  if (!pairById.has(id)) pairById.set(id, []);
  pairById.get(id).push(en);
}
const pairByEn = new Map();
for (const [id, en] of pairs) {
  if (!pairByEn.has(en)) pairByEn.set(en, []);
  pairByEn.get(en).push(id);
}

// Pasangan baru Tugas 6: 12 fund-form + 7 lot-form + 1 tombol settle + 2 Top-up.
// Pasangan baru redesain sidebar: 4 (Kesiapan Produksi).
const NEW_PAIRS = [
  ['Penerima', 'Recipient'],
  ['Jenis transaksi', 'Transaction type'],
  ['Top-up pribadi', 'Personal top-up'],
  ['Alokasi tim', 'Team allocation'],
  ['Koreksi', 'Correction'],
  ['Jumlah (Rp)', 'Amount (Rp)'],
  ['Referensi transaksi unik', 'Unique transaction reference'],
  ['ID permintaan atau transaksi terkait', 'Related request or transaction ID'],
  ['Alasan koreksi', 'Correction reason'],
  ['Sumber saldo provider', 'Provider balance source'],
  ['Saldo manual (tanpa lot)', 'Manual balance (no lot)'],
  ['Catat kredit', 'Record credit'],
  ['Pembelian saldo provider dan kurs', 'Provider balance purchase and exchange rate'],
  ['Satuan', 'Unit'],
  ['Unit yang diterima', 'Units received'],
  ['Harga pembelian tanpa biaya transfer (Rp)', 'Purchase price excluding transfer fee (Rp)'],
  ['Biaya transfer admin (Rp)', 'Admin transfer fee (Rp)'],
  ['Referensi pembelian', 'Purchase reference'],
  ['Simpan pembelian', 'Save purchase'],
  ['Verifikasi biaya', 'Verify cost'],
  ['Top-up otomatis: Nyala', 'Auto top-up: On'],
  ['Top-up otomatis: Mati', 'Auto top-up: Off'],
  // Redesain sidebar (Kesiapan Produksi).
  ['◈  Kesiapan Produksi', '◈  Production readiness'],
  ['Kesiapan Produksi', 'Production readiness'],
  ['Cek model, anggaran, dan perlengkapan sebelum membuat video.', 'Check your model, budget, and inputs before generating a video.'],
  ['Memeriksa kesiapan…', 'Checking readiness…'],
];

// Jumlah kemunculan teks sumber pasangan baru di sumber UI (tanpa baris
// komentar penuh) — didokumentasikan dari grep sebelum edit.
const EXPECTED_COUNT = {
  'Penerima': 2, // label fund-form + kata dalam paragraf "Berbagi dengan tim"
  'Jenis transaksi': 1,
  'Top-up pribadi': 2, // option fund-form + types map credits.js
  'Alokasi tim': 4, // option + types map + 2 template videoText (pesan saldo)
  'Koreksi': 3, // option + types map + header 'Koreksi terkait / alasan'
  'Jumlah (Rp)': 1,
  'Referensi transaksi unik': 1,
  'ID permintaan atau transaksi terkait': 1,
  'Alasan koreksi': 1,
  'Sumber saldo provider': 1,
  'Saldo manual (tanpa lot)': 2, // option fund-form + options credits.js
  'Catat kredit': 1,
  'Pembelian saldo provider dan kurs': 1,
  'Satuan': 2, // label lot-form + substring 'Satuan estimasi' (rate-form)
  'Unit yang diterima': 1,
  'Harga pembelian tanpa biaya transfer (Rp)': 1,
  'Biaya transfer admin (Rp)': 1,
  'Referensi pembelian': 1,
  'Simpan pembelian': 1,
  // 3 situs aksi (tombol settle ui.html, aksi tabel credits.js, tombol kartu
  // provider-cards.mjs) + substring 'Verifikasi biaya otomatis' (rate-form);
  // komentar provider-cards.mjs:15 tidak dihitung (baris komentar penuh).
  'Verifikasi biaya': 4,
  // 'Top-up otomatis: Nyala/Mati' dibangun dengan konkatenasi di
  // provider-cards.mjs — literal lengkapnya tidak ada di sumber; lihat
  // asersi konstruksi di tes hitungan, bukan hitungan literal.
  // Redesain sidebar (Kesiapan Produksi): hitungan dari grep sebelum edit.
  '◈  Kesiapan Produksi': 1, // entri sidebar ui.html
  // Entri sidebar (berawalan ◈) + h2 section + pageMeta app.js + substring
  // videoText 'Lihat di Kesiapan Produksi' (video-gate-panel.js).
  'Kesiapan Produksi': 4,
  'Cek model, anggaran, dan perlengkapan sebelum membuat video.': 2, // hint section + subtitle pageMeta
  'Memeriksa kesiapan…': 1, // teks awal ringkasan ui.html
};

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
// Apakah ada pemakaian videoText('id',...) atau txt('id',...) di sumber JS?
// Spasi/baris baru setelah '(' diizinkan — beberapa pemakaian terbentang
// di beberapa baris (mis. videoText(\n  "Konfirmasi ...",\n ...)).
function hasVideoTextCall(src, id) {
  return new RegExp(`(?:videoText|txt)\\(\\s*(['"])${escapeRe(id)}\\1`).test(src);
}

test('Tugas 6: pasangan baru ada, tak kosong, id/en berbeda, tanpa duplikat', () => {
  assert.ok(pairs.length > 0, 'tidak ada pasangan yang terekstrak dari i18n.js');
  for (const [id, en] of NEW_PAIRS) {
    assert.ok(id && en, `pasangan kosong: ${id} / ${en}`);
    assert.notEqual(id, en, `pasangan id==en (tidak berguna): ${id}`);
    assert.ok(pairById.has(id), `pasangan baru hilang dari i18n.js: ${id}`);
    assert.deepEqual(pairById.get(id), [en], `pasangan ${id} harus tepat satu dengan en ${en}`);
    assert.deepEqual(pairByEn.get(en), [id], `en ${en} dipakai pasangan lain — tabrakan kunci Map`);
  }
});

test('Tugas 6: pasangan mati batas harian sudah tidak ada', () => {
  assert.doesNotMatch(i18nSrc, /Batas generate harian tercapai/, 'pasangan mati batas harian masih ada');
  assert.doesNotMatch(i18nSrc, /Daily generation limit reached/, 'pasangan mati batas harian masih ada');
});

test('Tugas 6: label tabel spec butir 1–20 — pasangan ATAU videoText, bukan keduanya', () => {
  // Butir yang memakai pasangan (termasuk butir 6 Top-up dan 12–14).
  const pairItems = [
    ['Review Karya', 'Work Review'],
    ['Provider & Kredit', 'Provider & Credit'],
    ['Pemakaian dan verifikasi biaya', 'Usage and cost verification'],
    ['Setujui otomatis permintaan top-up (maks. Rp50.000)', 'Auto-approve top-up requests (max. Rp50,000)'],
    ['Generate tetap minta konfirmasi biaya tiap kali.', 'Generation still asks for cost confirmation every time.'],
    ['Top-up otomatis: Nyala', 'Auto top-up: On'],
    ['Top-up otomatis: Mati', 'Auto top-up: Off'],
    ['profil cocok', 'matching profiles'],
    ['+ Otomatis', '+ Automatic'],
    ['Simpan pembelian', 'Save purchase'],
    ['Catat kredit', 'Record credit'],
    ['Verifikasi biaya', 'Verify cost'],
    ['Siapkan Paket', 'Prepare Package'],
  ];
  for (const [id, en] of pairItems) {
    assert.deepEqual(pairById.get(id), [en], `pasangan hilang atau duplikat: ${id}`);
    assert.ok(!hasVideoTextCall(jsSrc, id), `label ${id} punya pasangan DAN videoText — anti-duplikat dilanggar`);
  }
  // Butir yang memakai videoText/txt (teks dinamis atau tombol yang dibuat JS).
  const videoTextItems = [
    ['Buka rekonsiliasi', ['admin-keys.js', 'credits.js']],
    ['Konfirmasi tidak dibuat dan tidak ditagih', ['admin-keys.js']],
    ['Tautkan task yang ditemukan', ['admin-keys.js']],
    ['Gerbang Generate', ['video-gate-panel.js']],
    ['Belum direview QC', ['internal.js']],
    ['Belum ada jalur yang diperiksa — buka Buat Video, Studio Gerak, atau Alur Produksi untuk memeriksa.', ['app.js']],
    ['Semua jalur siap.', ['app.js']],
    ['Lihat di Kesiapan Produksi', ['video-gate-panel.js']],
  ];
  for (const [id, files] of videoTextItems) {
    assert.ok(!pairById.has(id), `label ${id} punya videoText DAN pasangan — anti-duplikat dilanggar`);
    for (const f of files) {
      assert.ok(hasVideoTextCall(srcTexts[f], id), `videoText('${id}') hilang dari ${f}`);
    }
  }
  // Butir template (dinamis — tidak ada literal lengkapnya di sumber):
  // 15 stempel jam, 16 teks kosong rekonsiliasi.
  assert.ok(srcTexts['admin-keys.js'].includes('Data per ${time}'), 'stempel jam rekonsiliasi hilang dari admin-keys.js');
  assert.ok(srcTexts['admin-keys.js'].includes('Tidak ada job yang pengirimannya belum jelas (data per ${time}).'), 'teks kosong rekonsiliasi hilang dari admin-keys.js');
  // Redesain sidebar Tugas 3: status agregat pindah ke app.js
  // (updateEngineReadinessStatus(), videoText); lencana header tetap
  // hilang dari video-gate-panel.js.
  assert.ok(hasVideoTextCall(srcTexts['app.js'], 'Gerbang: siap'), 'status "Gerbang: siap" hilang dari app.js');
  assert.ok(srcTexts['app.js'].includes('cek belum lolos'), 'status "Gerbang: N cek belum lolos" hilang dari app.js');
  assert.ok(!srcTexts['video-gate-panel.js'].includes('Gerbang: siap'), 'lencana "Gerbang: siap" harus hilang dari video-gate-panel.js');
  assert.ok(!srcTexts['video-gate-panel.js'].includes('cek belum lolos'), 'lencana "Gerbang: N cek belum lolos" harus hilang dari video-gate-panel.js');
  assert.ok(!pairById.has('Gerbang Generate'), 'pasangan mati "Gerbang Generate" tidak boleh ada (judul panel via videoText)');
});

test('Tugas 6: tiap teks sumber pasangan baru muncul di sumber UI dengan jumlah yang didokumentasikan', () => {
  for (const [id] of NEW_PAIRS) {
    if (id.startsWith('Top-up otomatis: ')) {
      // Dibangun dengan konkatenasi — asersi konstruksinya, bukan hitungan.
      assert.match(
        srcTexts['provider-cards.mjs'],
        /"Top-up otomatis: " \+ \(card\.autoApprove \? "Nyala" : "Mati"\)/,
        'konstruksi "Top-up otomatis: Nyala/Mati" hilang dari provider-cards.mjs',
      );
      assert.match(
        srcTexts['provider-cards.mjs'],
        /el\(\s*"small",\s*"Top-up otomatis: "/,
        '"Top-up otomatis" harus node teks sendiri (baris <small> sendiri) supaya pasangan cocok',
      );
      continue;
    }
    assert.equal(
      countOccurrences(id), EXPECTED_COUNT[id],
      `teks '${id}' muncul ${countOccurrences(id)}x, diduga ${EXPECTED_COUNT[id]}x — periksa arti pemakaian barunya (R4) sebelum menambah/mengubah pasangan`,
    );
  }
});
