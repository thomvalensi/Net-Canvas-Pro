# Audit Teknis NetCanvas (Netpro)

Tanggal audit: 11 November 2026
Cakupan: 8 file di `c:\xampp\htdocs\netpro` (191 KB), database `netgram` live.
Sifat dokumen: **deskriptif**. Temuan dicatat apa adanya; perbaikan belum dilakukan.

## Ringkasan

| Aspek | Status |
|---|---|
| Keamanan | Perlu perbaikan. Kredensial di web root, tanpa HTTPS wajib, login tanpa rate-limit. |
| Integritas data | Berisiko. Simpan proyek last-write-wins tanpa deteksi konflik. |
| Keterpeliharaan frontend | Rendah. Satu file 553 baris dengan patch bertumpuk dan CSS setelah `</html>`. |
| Backend | Cukup rapi untuk ukuran 36 baris: prepared statement, role check, CSRF, audit log. |
| Observability | Minimal. Error ke `error_log`, audit log tanpa retensi/pagination. |
| Testing / CI | Tidak ada. Tidak ada git, test, maupun pipeline. |

## Inventaris file

| File | Ukuran | Baris | Peran |
|---|---:|---:|---|
| `index.html` | 169 KB | 553 | Seluruh frontend: markup, 5 blok CSS, 4 blok JS |
| `api.php` | 9,7 KB | 36 | 11 endpoint JSON, helper auth/CSRF/audit |
| `schema.sql` | 1,8 KB | 36 | DDL `users`, `projects`, `audit_logs` |
| `setup.php` | 5,0 KB | 37 | Wizard DB + admin pertama |
| `config.php` | 180 B | 9 | Kredensial DB (generated oleh setup) |
| `.htaccess` | 126 B | 4 | Blokir `config.php`, `schema.sql`, `README.md` |
| `README.md` | 4,9 KB | 62 | Dokumentasi lama (sebagian usang) |
| `info.json` | 174 B | 7 | Metadata katalog (`status: dev`) |

## Temuan

Severity: **K** = kritis, **T** = tinggi, **S** = sedang, **R** = rendah.

### Keamanan

| ID | Sev | Lokasi | Temuan | Dampak | Rekomendasi |
|---|---|---|---|---|---|
| A-01 | K | `config.php` | Kredensial DB plaintext di web root; proteksi hanya `.htaccess`. | `AllowOverride None`, nginx, atau PHP built-in server → kredensial terbaca lewat HTTP. | Pindahkan ke luar document root, atau `.env` + `getenv()`. Jangan commit. |
| A-02 | T | `setup.php` | Masih ada setelah instalasi; hanya menolak jika `config.php` ada. | Siapa pun yang menghapus `config.php` bisa menjalankan ulang wizard dan membuat admin baru. | Hapus setelah setup; atau tambah token file + cek `127.0.0.1`. |
| A-03 | T | `api.php:21` | Login tanpa rate-limit/lockout, hanya `usleep(250000)`. Login gagal tidak diaudit. | Brute force password tetap murah (~4 percobaan/detik/worker). | Throttle per IP+username (tabel `login_attempts`), audit `login_failed`. |
| A-04 | T | `api.php:9-10` | Cookie `secure` hanya jika `$_SERVER['HTTPS']` terdeteksi; tidak ada redirect paksa ke HTTPS. | Kredensial dan cookie sesi lewat LAN tanpa enkripsi. | Tegakkan HTTPS di Apache atau batasi akses LAN + dokumentasikan. |
| A-05 | S | `index.html:6,395,455,541,558` | Tidak ada header CSP; semua CSS/JS inline. | Tidak ada lapisan mitigasi XSS kedua. | Tambah CSP `default-src 'self'` setelah inline dipindah ke file terpisah. |
| A-06 | S | `index.html:125-127` | `ICONS` diinjeksi via `innerHTML` (data statis, aman saat ini). | Jika `icon()` kelak menerima input pengguna, jadi jalur XSS. | Beri komentar larangan input dinamis pada `icon()`. |
| A-07 | R | `api.php:27` | Validasi hanya total 8 MB; tidak ada batas jumlah node/link/zona. | Satu proyek besar bisa memperlambat render semua klien. | Batasi `count(nodes)`/`count(links)` (mis. 2000/4000). |
| A-08 | R | `api.php:34` | `user-password` tidak cek user ada; `rowCount()` diabaikan. | Respons `ok` untuk ID tidak valid, menyulitkan debugging. | Cek `rowCount()` → 404. |

Catatan XSS stored: `draw()` memakai `esc()` untuk `title`/`subtitle` (`index.html:233-234`) dan label koneksi. Pola ini benar — **pertahankan**. Dua tempat memakai `${n.title}` mentah (`index.html:304`, area `addConnectionBtn`) tetapi hanya masuk `uiPrompt` sebagai teks, bukan HTML.

### Integritas data

| ID | Sev | Lokasi | Temuan | Dampak | Rekomendasi |
|---|---|---|---|---|---|
| A-09 | T | `api.php:27-29`, `index.html:432` | Simpan proyek tanpa cek versi/`updated_at`. Autosave 1800 ms. | Dua editor bersamaan → tulisan terakhir menang, pekerjaan lain hilang tanpa peringatan. | Kirim `updated_at` klien; tolak 409 jika beda. Tampilkan pilihan muat ulang. |
| A-10 | S | `index.html:427` | `new Date(p.updated_at.replace(' ','T')+'Z')` memaksa UTC. | Jam "Diperbarui" bergeser bila MySQL memakai zona lokal. | Simpan/ambil UTC eksplisit, atau kirim epoch dari API. |
| A-11 | S | `schema.sql:12-23` | Tidak ada index pada `projects.updated_at` (dipakai `ORDER BY`), `projects.created_by`, `audit_logs.user_id`. | Scan tabel saat proyek/log membesar. | Tambah 3 index (lihat `DATABASE.md`). |
| A-12 | S | `schema.sql:25-36` | `audit_logs` tumbuh tanpa retensi, tanpa endpoint baca, tanpa pagination. | Tabel membengkak; audit tidak bisa dipakai operasional. | Endpoint `audit` (admin, paginated) + job hapus > 180 hari. |
| A-13 | S | `setup.php:26-31` | `schema.sql` dipecah per `;`, tanpa transaksi, `config.php` ditulis terakhir. | Gagal tulis `config.php` → DB + admin sudah dibuat, setup buntu. | Bungkus DDL+DML dalam transaksi; tulis `config.php` ke file sementara lebih dulu. |
| A-14 | R | `api.php:25` | `projects` mengembalikan seluruh baris tanpa limit. | Lambat jika proyek ratusan. | Tambah `LIMIT`/pagination. |

### Frontend / keterpeliharaan

| ID | Sev | Lokasi | Temuan | Dampak | Rekomendasi |
|---|---|---|---|---|---|
| A-15 | S | `index.html:539-570` | Dua blok `<style>` berada **setelah** `</body></html>` (1.755 karakter). | Markup invalid; browser memindahkannya ke body; sulit dilacak. | Pindahkan ke dalam `<head>`; hapus blok yang sudah tidak relevan. |
| A-16 | S | `index.html:166,342,345,432-433,435` | Patch runtime menimpa fungsi: `markDirty`, `nodePointerDown`, `setPanelVisibility`, `#saveBtn`, `Ctrl+S`. | Perilaku bergantung urutan blok script; sulit ditalusuri. | Gabungkan ke definisi asli, hapus override. |
| A-17 | S | `index.html:345,391-392` | `saveLocal()` dan `loadSaved()` masih ada; boot memuat proyek dari localStorage sebelum DB. | Proyek lokal lama bisa tampil sesaat; membingungkan setelah DB jadi sumber kebenaran. | Hapus kedua fungsi; boot langsung dari `api('me')`. |
| A-18 | S | `index.html` | 142 `!important`, 5 blok `<style>`, 4 blok `<script>`, ~120 fungsi dalam satu file. | Perubahan CSS/JS berisiko regresi tak terlihat. | Pecah ke `app.css` + modul JS; baru setelah A-15/A-16. |
| A-19 | R | `index.html:5` | `<title>` memuat versi patch: "NetCanvas LAN v1.21.10 — Panel Toggle Precise Align". | Judul tab tidak profesional; versi tersebar di 4 tempat. | Satu konstanta versi; judul "NetCanvas — Network Topology Studio". |
| A-20 | R | `index.html:120-121,484-493` | Dialog baru punya `role=dialog`/`aria-modal`; modal lama tanpa focus-trap. | Navigasi keyboard keluar dari modal. | Pakai `uiConfirm`/`uiPrompt` untuk semua modal, atau tambah focus-trap. |
| A-21 | R | `index.html:401` | `rightbar` disembunyikan pada `<1000px` tanpa jalur akses properti. | Edit properti tidak mungkin di tablet/mobile. | Tambah tombol buka properti sebagai drawer. |
| A-22 | R | `index.html:330-331` | `strokeHit()` mem-parse `stroke.d` dengan regex setiap pointermove. | Eraser berat pada banyak coretan. | Pre-parse koordinat saat load. |

### Konsistensi & operasional

| ID | Sev | Lokasi | Temuan | Rekomendasi |
|---|---|---|---|---|
| A-23 | R | seluruh proyek | Nama bercabang: folder `netpro`, `info.json` = "Netpro", UI/README = "NetCanvas LAN", DB = `netgram`. | Tetapkan satu nama produk + satu nama DB, catat di `README.md`. |
| A-24 | R | `README.md` | README menyebut folder `netcanvas-lan` dan DB `netcanvas`. | Perbaiki (sudah dilakukan pada pembaruan README). |
| A-25 | R | — | Tidak ada `.gitignore`, test, CI, changelog. | `git init` + `.gitignore` (`config.php`, `*.log`), satu test smoke PHP, changelog manual. |
| A-26 | R | `api.php:13` | `PDO::ATTR_EMULATE_PREPARES` tidak di-set. | Set `false` untuk prepared statement native MySQL. |

## Urutan perbaikan yang disarankan

1. **P0 — keamanan (A-01, A-02, A-03, A-04).** Pindahkan `config.php`, hapus `setup.php`, tambah throttle login, tegakkan HTTPS. Dampak langsung ke eksposur kredensial.
2. **P1 — integritas data (A-09, A-13, A-11).** Deteksi konflik simpan, transaksi setup, index DB. Mencegah kehilangan pekerjaan.
3. **P2 — struktur frontend (A-15, A-16, A-17).** Pindahkan CSS orphan, lebur monkey-patch, hapus jalur localStorage. Prasyarat sebelum refactor besar.
4. **P3 — pemecahan file (A-18) dan sisanya.** Baru lakukan setelah P2 stabil dan ada test smoke.

Estimasi kasar: P0 ± 1 hari, P1 ± 1 hari, P2 ± 1 hari, P3 ± 2–3 hari. Tidak ada item yang memerlukan dependency baru.
