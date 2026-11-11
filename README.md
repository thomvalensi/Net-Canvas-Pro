# NetCanvas (Netpro) — Network Topology Studio

Editor topologi jaringan single-page (HTML/CSS/JS) dengan backend PHP + MySQL/MariaDB untuk digunakan bersama oleh tim kantor melalui LAN.

## Persyaratan sistem

- Apache + PHP 8.1+ (dengan modul `pdo_mysql` aktif).
- MySQL / MariaDB 10.4+.
- Browser modern (Chrome, Edge, Firefox, Safari).

## Pemasangan cepat di XAMPP

1. Letakkan folder ini di `C:\xampp\htdocs\netpro`.
2. Nyalakan modul **Apache** dan **MySQL** dari XAMPP Control Panel.
3. Buka `http://localhost/netpro/setup.php` di browser.
4. Isi data database (host, user, password, nama DB) dan akun admin pertama (password minimal 12 karakter).
5. Setelah instalasi sukses, **segera hapus atau pindahkan file `setup.php`** ke luar web root.
6. Dari PC lain di jaringan kantor, buka `http://<IP-SERVER-LAN>/netpro/`.
7. Masuk sebagai admin untuk mengelola proyek dan menambahkan pengguna dari menu **Pengguna**.

Jika firewall Windows memblokir akses dari PC lain, izinkan Apache hanya pada profil jaringan **Private**. Disarankan menggunakan IP statis / DHCP reservation untuk PC server.

## Hak akses pengguna

| Kemampuan | Admin | Editor | Viewer |
|---|:---:|:---:|:---:|
| Melihat, pan, zoom, dan ekspor proyek | Ya | Ya | Ya |
| Menambah/mengedit perangkat, koneksi, zona | Ya | Ya | Tidak |
| Import Mermaid / JSON | Ya | Ya | Tidak |
| Simpan perubahan ke database | Ya | Ya | Tidak |
| Hapus proyek | Ya | Tidak | Tidak |
| Kelola pengguna (buat, ubah role, reset password) | Ya | Tidak | Tidak |

Perubahan oleh Admin/Editor tersimpan otomatis ke database server kantor (autosave 1,8 detik). Tombol **Simpan** dan shortcut `Ctrl+S` juga menyimpan langsung. Browser `localStorage` hanya dipakai untuk preferensi UI (tema, snap, panel), bukan data proyek.

## Struktur berkas

```
netpro/
├─ index.html      # Frontend SPA tunggal
├─ api.php         # REST JSON endpoint (11 aksi)
├─ config.php      # Kredensial DB (jangan di-commit)
├─ schema.sql      # Skema 3 tabel: users, projects, audit_logs
├─ setup.php       # Wizard instalasi (hapus setelah setup)
├─ .htaccess       # Proteksi file sensitif & cegah index direktori
├─ info.json       # Metadata katalog
├─ README.md       # Berkas ini
└─ docs/           # Dokumentasi teknis lengkap
    ├─ AUDIT.md        # Laporan audit lengkap (temuan K/T/S/R & prioritas)
    ├─ ARSITEKTUR.md   # Arsitektur sistem, render pipeline, format data
    ├─ API.md          # Kontrak lengkap 11 endpoint JSON
    ├─ DATABASE.md     # Skema ERD, tabel, indeks, retensi, backup
    └─ PENGEMBANGAN.md # Panduan dev lokal, shortcut, checklist rilis
```

## Dokumentasi teknis

Untuk memahami dan mengembangkan aplikasi ini lebih lanjut, pelajari berkas di folder `docs/`:

- [Audit Teknis & Roadmap](docs/AUDIT.md) — daftar kerentanan, hutang teknis, dan rencana prioritas perbaikan (P0 s/d P3).
- [Arsitektur Sistem](docs/ARSITEKTUR.md) — alur request, dua lapisan JS di `index.html`, cara kerja render `draw()`, snapping, geometri kabel, dan struktur JSON.
- [Kontrak API](docs/API.md) — detail 11 endpoint, payload request/response, aturan CSRF, dan kode status HTTP.
- [Database](docs/DATABASE.md) — skema DDL, relasi tabel, indeks yang disarankan, retensi audit, dan backup/restore via CLI.
- [Panduan Pengembangan](docs/PENGEMBANGAN.md) — setup dev, daftar shortcut keyboard, konvensi kode, dan checklist pengujian manual.

## Pemecahan masalah

- **"Aplikasi belum dikonfigurasi":** `config.php` belum ada. Jalankan `setup.php` terlebih dahulu.
- **Setup gagal terhubung:** periksa MySQL sudah berjalan dan ekstensi `pdo_mysql` aktif di `php.ini`.
- **PC lain tidak bisa membuka:** periksa alamat IP LAN server, profil Windows Firewall (Private), dan pastikan kedua PC satu subnet.
- **Gagal menyimpan:** cek koneksi ke database dan lihat detail error teknis pada log PHP Apache (`C:\xampp\apache\logs\error.log`).

