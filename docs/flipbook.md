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

Properti **Mencari Medok Website** (Web, zona Jakarta, IDR) memakai Measurement ID di `_config.yml`. Tag Google dimuat hanya dalam layout flipbook, setelah pembaca memilih Izinkan atau memiliki persetujuan yang belum kedaluwarsa. Sebelum persetujuan, jika pembaca menolak, atau ketika ID kosong, reader tidak memuat Google Analytics. Pilihan disimpan lokal selama 180 hari; tombol Privasi dapat mengubah/menarik izin dan pembaca tetap bisa membaca. Setelah izin dicabut, pengiriman event dihentikan dan cookie GA stream dihapus dari path root. Pengukuran menggunakan basic consent mode, tanpa penyimpanan iklan atau personalisasi iklan. Enhanced Measurement pada web stream dinonaktifkan supaya pergantian URL oleh reader tidak menghasilkan page view otomatis ganda. Untuk pembaca yang mengizinkan analitik, reader mengirim satu `page_view` standar per pembukaan publikasi, dan event khusus berikut:

| Event | Makna |
|---|---|
| `zine_open` | Satu pembukaan reader yang mengizinkan analitik, dengan halaman dan link masuk yang diminta. |
| `zine_page_view` | Satu event per halaman PDF yang baru ditampilkan; spread desktop bisa menampilkan dua halaman. |
| `zine_section_view` | Satu event saat suatu bab baru terlihat. |
| `zine_share` | Pengguna berhasil menyalin link halaman. |

Parameter bawaan: `page_location` (URL tepat halaman yang dilaporkan). Custom dimensions scope Event: `publication_id`, `entry_page`, `entry_section_id`, `entry_source`, `entry_type`, `entry_link_id`, `page_number`, `section_id`, `view_mode`, `navigation`. Semua sudah didaftarkan dalam Admin → Data display → Custom definitions. Data custom dimensions memerlukan waktu pemrosesan dan tidak berlaku surut.

### Link spesifik

- Halaman 7: `/publikasi/pasar-atom/?page=7`
- Bab Bubur Ikan Singkawang: `/publikasi/pasar-atom/?section=bubur-ikan`
- QR bubur ikan: `/publikasi/pasar-atom/?section=bubur-ikan&utm_source=qr&utm_medium=print&utm_campaign=pasar_atom&utm_content=qr_bubur_ikan`
- Link IG: `/publikasi/pasar-atom/?page=7&utm_source=instagram&utm_medium=organic_social&utm_campaign=pasar_atom&utm_content=ig_tahu_ronde`

UTM content menjadi kode `entry_link_id`. Gunakan slug kategori seperti `qr_golden_indulgence`, bukan nama, nomor HP, email atau pengenal orang. Asal masuk tetap tersimpan selama pembaca membalik halaman. URL disalin dari tombol Tautan tanpa UTM agar tidak mewarisi atribusi link pengirim.

### Pelaporan

1. Admin → Data display → DebugView: uji URL dengan tambahan `&ga_debug=1` (atau `?ga_debug=1` jika belum punya parameter); hanya untuk QA.
2. Explore → Free form: impor dimensi Zine publication, Zine entry link, Zine entry page, Zine entry section, Zine page number, Zine section. Tambahkan metrics Event count dan Total users.
3. Untuk pintu masuk QR/link, filter Event name = `zine_open`; rows Zine entry link dan Zine entry page. Untuk paparan halaman, filter Event name = `zine_page_view`; rows Zine page number. Untuk bab, filter Event name = `zine_section_view`; rows Zine section. Jangan menjumlahkan seluruh event untuk menghitung pembaca.
4. Paparan halaman tidak berarti pembacaan tuntas, sedangkan akses lewat QR tidak sama dengan jumlah scan kamera. Perhitungkan ad blocker, persetujuan, sesi uji dan pembukaan berulang. Halaman yang dibalik sebelum persetujuan tidak dikirim secara retroaktif. Pemilik situs perlu meninjau pemberitahuan privasi dan praktik pemrosesan aktual sebelum rilis publik.

## Pemeriksaan lokal

Jalankan `node _tests/flipbook.test.cjs` dari root repository untuk mengetes logika navigasi dan event secara terisolasi. Tes ini memakai DOM tiruan, bukan browser sungguhan. Uji kembali animasi, layout, fullscreen, swipe, penyalinan tautan serta persetujuan, penolakan, pencabutan izin dan persistensi pilihan di browser sebelum rilis.
