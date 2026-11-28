# NetCanvas (Netpro) — Network Topology Studio v2.0

Editor topologi jaringan berbasis web (HTML/CSS/ES Modules) dengan backend PHP 8.1+ & MySQL/MariaDB untuk kolaborasi tim IT melalui LAN, tanpa ketergantungan CDN atau build step eksternal.

## Fitur Utama v2.0

- **20+ Katalog Perangkat Enterprise:** ISP/Cloud, VPN Gateway, Firewall, Router, L3 Core Switch, L2 Switch, Load Balancer, Server, Hypervisor, NAS/SAN Storage, NVR, Access Point, PC/Workstation, IP Phone/PBX, IP Camera, Printer, Patch Panel, UPS/PDU.
- **Model Jaringan L1/L2/L3:** Multi-interface/port per perangkat, dukungan multi-link antar 2 perangkat (LACP/Dual-WAN/HA) dengan pemisahan garis paralel otomatis, jenis media kabel (*Copper, Fiber SMF/MMF, Wireless, VPN, LAG, Console*), kecepatan (`10M`–`100G`), mode Access/Trunk/Routed, VLAN tag, dan badge IP/VLAN langsung di kanvas.
- **Topology Linter (Validasi Otomatis):** Deteksi IP/CIDR tidak valid, konflik IP duplikat, konflik port fisik, ketidakcocokan subnet, perangkat terisolasi, serta analisis *Single Point of Failure* (SPOF).
- **Tata Letak & Produktivitas:** Hierarchical Auto-Layout, 5 template arsitektur standar industri, multi-select Align & Distribute, Layer Toggle, Search & Jump (`Ctrl+F`), Minimap interaktif, dan Lock posisi.
- **Kolaborasi & Governance:** Optimistic locking berbasis integer `version`, indikator kolaborator aktif (*presence*), riwayat versi & snapshot (`project_versions`) dengan *Restore*, pengelompokan folder/tag, ganti password mandiri, dan UI Log Audit Admin.
- **Ekspor Standar Industri:** SVG bersih + Legend, PNG resolusi 2×, Cetak/PDF Laporan lengkap dengan tabel inventaris, BOM Perangkat CSV, Jadwal Kabel CSV, Draw.io XML (`.drawio`), Mermaid (`.mmd`), dan JSON.

## Persyaratan Sistem

- Apache + PHP 8.1+ (ekstensi `pdo_mysql` aktif).
- MySQL 8.0+ / MariaDB 10.4+.
- Browser modern (Chrome, Edge, Firefox, Safari).

## Pemasangan & Upgrade di XAMPP

### Instalasi Baru
1. Letakkan folder ini di `C:\xampp\htdocs\netpro`.
2. Nyalakan modul **Apache** dan **MySQL** dari XAMPP Control Panel.
3. Buka `http://localhost/netpro/setup.php` di browser.
4. Isi data database dan akun admin pertama (password minimal 12 karakter).
5. Setelah instalasi sukses, **hapus file `setup.php`** dari web root.

### Upgrade dari v1.x ke v2.0
Jalankan skrip migrasi idempoten dari CLI (atau akses dari localhost):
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
│  └─ test_frontend.mjs      # Unit test modul ES frontend (Node.js)
└─ docs/
   ├─ AUDIT.md               # Laporan audit & riwayat perbaikan
   ├─ ARSITEKTUR.md          # Arsitektur sistem & format data v2
   ├─ API.md                 # Kontrak lengkap 18 endpoint JSON
   ├─ DATABASE.md            # Skema ERD, 6 tabel, indeks, backup
   └─ PENGEMBANGAN.md        # Panduan dev lokal, shortcut, checklist rilis
```
