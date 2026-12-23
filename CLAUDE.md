# Aturan Project Ocean Rider

## 1. Cara mengubah file

- Semua perubahan kode WAJIB memakai tool Edit (mengubah file) dan Write/Create (membuat file).
- DILARANG mengubah isi file lewat skrip Python, `sed`, `awk`, heredoc, redirect shell, codemod, formatter otomatis, atau perintah lain.
- Terminal hanya untuk membaca, mencari, menjalankan `npm run build`, `npm test`, `npx tsc --noEmit`, dan menghapus file yang memang diminta dihapus.

## 2. Kode wajib bersih

- DILARANG menulis komentar di file kode: `//`, `/* */`, JSDoc, `#`, `<!-- -->`, termasuk di dalam string GLSL.
- Kode harus menjelaskan dirinya sendiri lewat nama variabel, fungsi, dan tipe yang jelas.
- Satu pernyataan per baris, fungsi pendek, tanpa kode mati, tanpa file yang tidak terpakai.
- Penjelasan ditulis di `README.md`, bukan di kode.

## 3. Batasan project

- Cuaca hanya 3 mode: `perfect` (waktu pas untuk surfing), `rain` (hujan), `storm` (hujan dan badai).
- Pantai dibuat simpel dan indah seperti di Bali: pasir, pohon kelapa, bukit hijau. Jangan menambah objek yang tidak perlu.
- Bentuk ombak dihitung di dua tempat, `src/waves/WaveField.ts` (CPU) dan `src/ocean/oceanShaders.ts` (GPU). Keduanya harus selalu diubah bersamaan.
- Setiap aset baru wajib berlisensi bebas pakai dan dicatat di `ASSETS.md`.

## 4. Alur kerja

- Playtest dilakukan manual oleh pemilik project. Jangan menjalankan playtest di browser kecuali diminta.
- Setelah mengubah kode, jalankan `npx tsc --noEmit`, `npm test`, dan `npm run build`.
- Kalau diminta saran atau solusi, berikan sarannya dulu dan jangan dikerjakan sebelum disetujui.
