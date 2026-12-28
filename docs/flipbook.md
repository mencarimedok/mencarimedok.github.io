---
title: Pemeliharaan flipbook
sitemap: false
---
# Flipbook Mencari Medok

Reader menggunakan HTML, CSS, JavaScript, dan gambar WebP. Tidak ada paket JavaScript eksternal atau layanan hosting flipbook. Halaman publikasi berada di `/publikasi/<slug>/` dan memakai layout `flipbook`.

## Menambah publikasi

1. Ekspor PDF final menjadi satu WebP per halaman (sampul depan, isi, sampul belakang). Pertahankan rasio halaman asli. Untuk contoh Pasar Atom: 1440 × 2330 px.
2. Tempatkan gambar ke `assets/publications/<slug>/pages/001.webp`, dst.
3. Salin struktur manifest Pasar Atom: `id`, `title`, `count`, `width`, `height`, `sections` (nomor halaman fisik, id, judul) dan `pages` (number, image, text opsional untuk transkripsi).
4. Buat `publikasi/<slug>/index.html` dengan front matter seperti contoh Pasar Atom.
5. Tambahkan kartu publikasi ke katalog `publikasi/index.html`.

Link: `/publikasi/<slug>/?page=18` atau `/publikasi/<slug>/?section=golden-indulgence`. Parameter tambahan `utm_source` atau `source` dapat membedakan asal scan. Nomor halaman berbasis satu dan menghitung sampul.

## Analytics

Bila pemilik situs ingin GA4, buat properti Web di GA4 dan isi ID Measurement milik sendiri dalam `_config.yml` dengan `ga_measurement_id: "G-..." `. Sebelum diisi, tidak ada permintaan eksternal ke GA4. Lakukan pengujian pada DebugView atau Realtime.

Event: `zine_open`, `zine_page_view`, `zine_section_view`, `zine_share`.
Parameter: `publication_id`, `entry_page`, `entry_source`, `page_number`, `section_id`, `view_mode`, `navigation`. Daftarkan parameter yang diperlukan sebagai custom dimensions. Dua halaman pada spread desktop dihitung sebagai halaman terlihat; pramuat tidak dihitung. Preview dan swipe tidak menjamin pembacaan utuh. Perhatikan persetujuan privasi yang diperlukan sebelum menyalakan analytics.

## Pemeriksaan lokal

Jalankan `node _tests/flipbook.test.cjs` dari root repository untuk mengetes logika navigasi dan event secara terisolasi. Tes ini memakai DOM tiruan, bukan browser sungguhan. Uji kembali animasi, layout, fullscreen, swipe, dan penyalinan tautan di browser sebelum rilis.
