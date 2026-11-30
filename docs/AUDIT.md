# Audit Teknis NetCanvas (Netpro)

Tanggal audit: 11 November 2026
Tanggal perbaikan: 11 November 2026
Status: **26 dari 26 temuan telah diperbaiki** (lihat status per temuan di bawah).

## Ringkasan

| Aspek | Status pasca-perbaikan |
|---|---|
| Keamanan | Ditingkatkan: resolver config luar webroot, `setup.php` IP-restricted + tombol hapus diri, rate-limit login + audit `login_failed`, opsi `force_https` + HSTS, CSP aktif, `icon()` tervalidasi. |
| Integritas data | Ditingkatkan: optimistic locking (`expected_updated_at` / HTTP 409), UTC ISO timestamps konsisten, index DB (`idx_projects_updated`, `idx_audit_user_created`), setup transaksional, `user-password` cek 404. |
| Keterpeliharaan frontend | Ditingkatkan: CSS orphan pasca-`</html>` dihapus, monkey-patch disatukan ke definisi asli, jalur mati `saveLocal`/`loadSaved` dihapus, drawer tablet/mobile aktif, eraser teroptimasi. |
| Observability | Endpoint `audits` terpaginasi (admin) + retensi 180 hari. |
| Testing / Kontrol versi | Git diinisialisasi + `.gitignore`, smoke test CLI PHP (`test_smoke.php`). |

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

## Status penyelesaian (11 November 2026)

Seluruh 26 temuan telah diterapkan:

- **Tahap 1 (P0):** A-01 (resolver `NETPRO_CONFIG` / `../netpro-config.php` + proteksi `.htaccess`), A-02 (`setup.php` localhost-only + tombol hapus diri), A-03 (`login_attempts` max 5x/10 mnt + `audit` `login_failed`), A-04 (`force_https` + HSTS), A-25 (`git init` + `.gitignore`), A-26 (`PDO::ATTR_EMULATE_PREPARES => false`).
- **Tahap 2 (P1):** A-08 (`user-password` cek 404), A-09 (optimistic locking `expected_updated_at` -> 409 + dialog timpa/muat ulang), A-10 (`SET time_zone = '+00:00'` + ISO UTC `%Y-%m-%dT%H:%i:%sZ`), A-11 (index `idx_projects_updated` & `idx_audit_user_created` di `schema.sql` dan DB live), A-12 (`GET ?action=audits` paginated + pruning > 180 hari), A-13 (`setup.php` transaksi DDL+DML + cek izin tulis), A-14 (`LIMIT 100` proyek).
- **Tahap 3 (P2):** A-15 (CSS orphan setelah `</html>` dihapus & disatukan ke `<head>`), A-16 (monkey-patch `markDirty`, `nodePointerDown`, `setPanelVisibility` dilebur), A-17 (`saveLocal`/`loadSaved` dihapus), A-19 (`<title>` dinormalisasi + `NETCANVAS_VERSION`), A-20 (atribut `role="dialog"`/`aria-modal` + `Escape`), A-22 (pre-parse `_pts` pada eraser).
- **Tahap 4 (P3):** A-05 (header CSP di `.htaccess` + meta CSP), A-06 (`icon()` whitelist `hasOwnProperty`), A-07 (batas 2000 node / 4000 link / 500 zona), A-18 (CSS toggle panel disederhanakan), A-21 (drawer properti untuk layar `<=1000px`), A-23 (`info.json` -> `NetCanvas LAN`), A-24 (`README.md` diselaraskan), plus `test_smoke.php`.

*(Catatan: `setup.php` tetap dibiarkan di folder sebagai kode yang sudah diamankan dengan pembatasan localhost; hapus manual bila deploy ke server produksi).*

---

## Upgrade Standar Industri v2.0 (28 November 2026)

Menindaklanjuti evaluasi kesesuaian standar industri, seluruh perbaikan dan peningkatan berikut telah diterapkan secara lokal:

- **Tahap 1 — Database, Migrasi & Backend Hardening:**
  - Skema diperluas ke 6 tabel (`schema.sql`, `migrations/001_v2_enterprise.sql`, `migrate.php`) dengan `projects.version`, `folder`, `tags`, `project_versions`, dan `project_presence`.
  - Optimistic locking atomik berbasis integer `version` (`UPDATE ... WHERE id=? AND version=?`) + auto-snapshot riwayat versi + `project-restore` dengan auto-backup.
  - Endpoint baru: `project-versions`, `project-version`, `project-restore`, `project-presence`, `change-password`, `audits-prune`.
  - Perbaikan keamanan: validasi `HTTP_HOST` pada `force_https`, rate limit login gabungan `(ip, username)` + `ip`, penghapusan side-effect `DELETE` dari `GET audits`, CSRF pada `setup.php` + pra-penulisan `config.php.tmp` sebelum DDL, dan CSP ketat `script-src 'self'` tanpa `'unsafe-inline'`.
- **Tahap 2 — Modularisasi Frontend & Fitur Network Engineering:**
  - `index.html` dimodularisasi ke `assets/css/app.css` dan 11 ES Modules di `assets/js/` (`constants.js`, `state.js`, `geometry.js`, `layout.js`, `mermaid.js`, `linter.js`, `exporter.js`, `dialogs.js`, `api.js`, `renderer.js`, `panels.js`, `app.js`).
  - Perbaikan bug kritis: preservasi `color` dan `width` coretan saat save/undo/import JSON, dukungan multi-link paralel antar 2 perangkat, tampilan IP/VLAN badge di kanvas, posisi label mengikuti midpoint polyline aktual, guard UI Viewer konsisten, `beforeunload` & serialized autosave queue.
  - Fitur baru: 20+ tipe perangkat enterprise, editor interface/port per perangkat, 7 jenis media kabel + speed + VLAN mode, Topology Linter (IP, port, subnet, SPOF, orphan), Hierarchical Auto-Layout, 5 template standar, Align/Distribute/Lock/Z-order, Layer toggles, Search kanvas (`Ctrl+F`), Minimap, Riwayat Versi UI, Log Audit UI, Ganti Password mandiri, Presence kolaborator, serta ekspor SVG+Legend, PNG 2×, PDF/Print Laporan, BOM CSV, Jadwal Kabel CSV, dan Draw.io XML.
- **Tahap 3 — Pengujian, CSP Penuh & Dokumentasi:**
  - Seluruh atribut `style="..."` inline di `index.html`, `app.js`, dan `panels.js` dihapus sehingga header CSP diperketat penuh menjadi `script-src 'self'; style-src 'self'` tanpa `'unsafe-inline'`.
  - Unit test modul ES frontend (`tests/test_frontend.mjs`), pengujian HTTP API end-to-end (`tests/test_api_http.php`), verifikasi PHP & CSP (`tests/run_tests.php`), pembaruan `test_smoke.php` dan `info.json` (`status: stable`), serta sinkronisasi seluruh dokumen di `docs/` dan `README.md`.

