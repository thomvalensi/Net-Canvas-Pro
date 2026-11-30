# NetCanvas (Netpro) — Network Topology Studio v2.0

NetCanvas adalah editor web untuk menggambar, mendokumentasikan, dan meninjau topologi jaringan bersama tim IT. Antarmuka memakai HTML, CSS, dan JavaScript ES Modules tanpa bundler atau CDN. API PHP menyimpan proyek di MySQL/MariaDB. NetCanvas memvalidasi data diagram; aplikasi ini tidak memindai jaringan atau memantau perangkat secara langsung.

## Tampilan aplikasi

![Editor NetCanvas dengan palet perangkat, kanvas topologi kantor kecil, dan minimap](docs/images/netcanvas-editor.png)

Kanvas di atas menampilkan enam perangkat dan lima koneksi dari template bawaan **Kantor Kecil**. Tangkapan layar diambil pada database sementara; tidak menampilkan proyek atau akun internal.

<details>
<summary>Lihat halaman login</summary>

![Halaman login NetCanvas dengan formulir kosong](docs/images/netcanvas-login.png)

</details>

## Fitur Utama v2.0

- **20+ Katalog Perangkat Enterprise:** ISP/Cloud, VPN Gateway, Firewall, Router, L3 Core Switch, L2 Switch, Load Balancer, Server, Hypervisor, NAS/SAN Storage, NVR, Access Point, PC/Workstation, IP Phone/PBX, IP Camera, Printer, Patch Panel, UPS/PDU.
- **Model Jaringan L1/L2/L3:** Multi-interface/port per perangkat, dukungan multi-link antar 2 perangkat (LACP/Dual-WAN/HA) dengan pemisahan garis paralel otomatis, jenis media kabel (*Copper, Fiber SMF/MMF, Wireless, VPN, LAG, Console*), kecepatan (`10M`–`100G`), mode Access/Trunk/Routed, VLAN tag, dan badge IP/VLAN langsung di kanvas.
- **Topology Linter (Validasi Otomatis):** Deteksi IP/CIDR tidak valid, konflik IP duplikat, konflik port fisik, ketidakcocokan subnet, perangkat terisolasi, serta analisis *Single Point of Failure* (SPOF).
- **Tata Letak & Produktivitas:** Hierarchical Auto-Layout, 5 template arsitektur standar industri, multi-select Align & Distribute, Layer Toggle, Search & Jump (`Ctrl+F`), Minimap interaktif, dan Lock posisi.
- **Kolaborasi & Governance:** Autosave, optimistic locking untuk mendeteksi konflik penyimpanan, indikator kolaborator aktif (*presence*), riwayat versi dan snapshot dengan pemulihan, folder/tag, ganti sandi sendiri, serta log audit admin. Presence bukan sinkronisasi edit langsung antar pengguna.
- **Ekspor Standar Industri:** SVG bersih + Legend, PNG resolusi 2×, Cetak/PDF Laporan lengkap dengan tabel inventaris, BOM Perangkat CSV, Jadwal Kabel CSV, Draw.io XML (`.drawio`), Mermaid (`.mmd`), dan JSON.

## Persyaratan Sistem

- Apache + PHP 8.1+ dengan ekstensi `pdo_mysql` dan `mbstring` aktif.
- MySQL 8.0+ / MariaDB 10.4+.
- Browser modern (Chrome, Edge, Firefox, Safari).
- Node.js hanya diperlukan untuk pengujian frontend, bukan untuk menjalankan aplikasi.

## Pemasangan & Upgrade di XAMPP

### Instalasi Baru
1. Letakkan folder ini di `C:\xampp\htdocs\netpro`.
2. Nyalakan **Apache** dan **MySQL/MariaDB** dari XAMPP Control Panel. Pastikan Apache memproses `.htaccess`.
3. Apache sengaja memblokir `setup.php`; jangan longgarkan aturan Apache untuk menjalankan wizard. Dari Command Prompt, nyalakan server PHP sementara yang hanya mendengarkan loopback:

   ```bat
   cd /d C:\xampp\htdocs\netpro
   C:\xampp\php\php.exe -S 127.0.0.1:8089 -t .
   ```

4. Buka `http://127.0.0.1:8089/setup.php`. Gunakan akun database yang dapat membuat database dan tabel. Wizard memerlukan izin tulis untuk menyimpan `config.php`; sandi admin pertama minimal 12 karakter.
5. Setelah setup berhasil, hentikan server PHP sementara dengan `Ctrl+C`. Hapus `setup.php` dari salinan yang di-deploy, lalu buka `http://localhost/netpro/` melalui Apache. Jangan gunakan server PHP bawaan untuk LAN atau produksi.
6. Masuk, lalu pilih **Buat dari Template** atau buat topologi baru. Tinjau hasil linter sebelum mengekspor diagram.

Jika aplikasi sudah terkonfigurasi, langsung buka `http://localhost/netpro/`; jangan jalankan ulang wizard untuk pembaruan kode.

### Upgrade dari v1.x ke v2.0
Cadangkan database dan konfigurasi, lalu jalankan migrasi idempoten dari direktori proyek:
```bat
C:\xampp\php\php.exe migrate.php
```

## Hak Akses Pengguna

| Kemampuan | Admin | Editor | Viewer |
|---|:---:|:---:|:---:|
| Melihat, pan, zoom, cari, filter layer, ekspor | Ya | Ya | Ya |
| Edit perangkat, interface, link, zona, coretan | Ya | Ya | Tidak |
| Auto-layout, snapshot & pulihkan versi | Ya | Ya | Tidak |
| Ganti password akun sendiri | Ya | Ya | Ya |
| Hapus proyek | Ya | Tidak | Tidak |
| Kelola pengguna & lihat/prune log audit | Ya | Tidak | Tidak |

## Struktur Berkas

```text
netpro/
├─ index.html                # Shell SPA (CSP ketat script-src 'self')
├─ api.php                   # REST JSON endpoint (18 aksi)
├─ migrate.php               # Skrip migrasi idempoten v1 -> v2
├─ schema.sql                # Skema 6 tabel Enterprise
├─ setup.php                 # Wizard instalasi (hapus setelah setup)
├─ .htaccess                 # Proteksi file sensitif & header CSP
├─ test_smoke.php            # Smoke test CLI PHP & DB
├─ assets/
│  ├─ css/app.css            # Stylesheet tema gelap/terang & layout
│  └─ js/                    # ES Modules frontend (tanpa bundler)
│     ├─ app.js              # Bootstrap, auth, autosave queue, modal
│     ├─ api.js              # Klien REST JSON + CSRF header
│     ├─ constants.js        # 20+ perangkat, media kabel, 5 template
│     ├─ dialogs.js          # Dialog aksesibel + focus-trap + toast
│     ├─ exporter.js         # SVG, PNG, PDF/Print, CSV BOM/Cable, Draw.io
│     ├─ geometry.js         # Routing paralel, polyline midpoint, bbox
│     ├─ layout.js           # Hierarchical auto-layout, align, distribute
│     ├─ linter.js           # Validator IP, port, subnet, SPOF, orphan
│     ├─ mermaid.js          # Parser & eksportir Mermaid
│     ├─ panels.js           # Palet, inspector, linter UI, search kanvas
│     ├─ renderer.js         # Render kanvas, interaksi, minimap, context menu
│     └─ state.js            # State terpusat, undo/redo, clipboard
├─ migrations/
│  └─ 001_v2_enterprise.sql  # Referensi SQL migrasi v2.0
├─ tests/
│  ├─ run_tests.php          # Pengujian sintaks PHP, CSP, dan skema
│  ├─ test_frontend.mjs      # Unit test modul ES frontend (Node.js)
│  └─ test_api_http.php       # Tes integrasi API HTTP dengan database uji
└─ docs/
   ├─ AUDIT.md               # Laporan audit & riwayat perbaikan
   ├─ ARSITEKTUR.md          # Arsitektur sistem & format data v2
   ├─ API.md                 # Kontrak lengkap 18 endpoint JSON
   ├─ DATABASE.md            # Skema ERD, 6 tabel, indeks, backup
   ├─ PENGEMBANGAN.md        # Panduan dev lokal, shortcut, checklist rilis
   └─ images/                # Screenshot editor dan login
```

Dokumentasi: [Arsitektur](docs/ARSITEKTUR.md) · [API](docs/API.md) · [Database](docs/DATABASE.md) · [Pengembangan](docs/PENGEMBANGAN.md) · [Audit](docs/AUDIT.md).

## Pengujian lokal

Gunakan database khusus pengujian. Pemeriksaan PHP dapat menjalankan migrasi, dan tes integrasi membuat serta menghapus data uji.

```text
php -d zend.assertions=1 -d assert.exception=1 tests/run_tests.php
node tests/test_frontend.mjs
php -d zend.assertions=1 -d assert.exception=1 tests/test_api_http.php
```

## Catatan deployment

- Aplikasi mencari konfigurasi dalam urutan `NETPRO_CONFIG`, `netpro-config.php` di direktori induk, lalu `config.php` di direktori proyek. Untuk deployment, utamakan berkas konfigurasi di luar document root.
- Jangan commit kredensial, konfigurasi aktif, dump database, atau ekspor yang berisi topologi internal. Gunakan HTTPS dan batasi akses jaringan bila aplikasi dipakai melalui LAN.
