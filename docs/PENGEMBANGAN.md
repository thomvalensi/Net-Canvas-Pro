# Panduan Pengembangan NetCanvas

Panduan praktis untuk menjalankan, memodifikasi, dan menguji proyek ini secara lokal di Windows/XAMPP.

## Setup lingkungan lokal

1. Pastikan folder berada di `C:\xampp\htdocs\netpro`.
2. Jalankan **Apache** dan **MySQL** dari XAMPP Control Panel.
3. Pastikan PHP 8.1+ dengan ekstensi `pdo_mysql` aktif (`php -m`).
4. Akses `http://localhost/netpro/`:
   - Jika `config.php` belum ada → buka `http://localhost/netpro/setup.php` untuk membuat DB dan admin pertama, lalu hapus `setup.php`.
   - Jika `config.php` sudah ada → langsung masuk ke layar login.

### Konfigurasi `config.php`

File ini mengembalikan associative array PHP. Contoh:

```php
<?php
return [
  'db_host' => '127.0.0.1',
  'db_port' => 3306,
  'db_name' => 'netgram',
  'db_user' => 'root',
  'db_pass' => '',
  'session_name' => 'NETCANVASSESSID',
];
```

**Jangan** commit file ini ke repositori. Pastikan `.htaccess` memblokir akses langsung (Apache dengan `AllowOverride All` atau `AllowOverride Limit`).

---

## Pintasan keyboard di editor

| Tombol | Aksi |
|---|---|
| `V` / `C` / `D` / `E` | Alat Pilih / Hubungkan / Oret bebas / Penghapus |
| `Space` + seret | Geser kanvas (pan), juga klik tengah/kanan seret |
| Scroll roda | Zoom ke posisi kursor |
| `Ctrl+0` / `Ctrl++` / `Ctrl+-` | Fit kanvas / Perbesar / Perkecil |
| `Ctrl+Z` / `Ctrl+Shift+Z` / `Ctrl+Y` | Undo / Redo |
| `Ctrl+C` / `Ctrl+V` / `Ctrl+D` | Salin / Tempel / Duplikasi |
| `Ctrl+S` | Simpan langsung ke database |
| `Delete` / `Backspace` | Hapus objek terpilih |
| `Esc` | Kembali ke alat Pilih, batalkan koneksi/menu |
| `Alt+Klik` atau dobel-klik garis | Tambah titik belok pada koneksi |

---

## Konvensi perubahan kode

### 1. Keamanan wajib

- **Escape HTML:** semua teks milik pengguna (`title`, `subtitle`, `ip`, `note`, `label`, `zone.title`, nama proyek) yang dimasukkan ke template literal `innerHTML` **wajib** dibungkus `esc()` (`index.html:252`). Lebih disarankan memakai `textContent` dan `createElement`.
- **Jangan** kirim input dinamis ke `icon()`.
- **Otorisasi di server:** setiap endpoint tulis atau sensitif di `api.php` **wajib** memanggil `needRole([...])`. Jangan mengandalkan penyembunyian UI.
- **CSRF:** semua endpoint yang mengubah data wajib menggunakan method `POST` (atau bukan `GET`) dan ditempatkan **setelah** baris `csrfCheck();` di `api.php:23`.
- **SQL:** selalu gunakan PDO prepared statement (`?` atau named parameter). Jangan pernah menyisipkan variabel langsung ke string SQL.

### 2. Menambah field baru pada node/link/zona

1. Tambah nilai default di `newNode()` (`index.html:165`) dan `loadContent()` bila perlu.
2. Pastikan `serialize()` (`index.html:344`) dan `contentSnapshot()` (`index.html:170`) ikut menyimpannya.
3. Tambah input di `renderProperties()` (`index.html:299`), pastikan memanggil `markDirty()` saat berubah.
4. Catat di `docs/ARSITEKTUR.md` bagian "Format data topologi".

### 3. Menambah endpoint baru di `api.php`

1. Tambahkan cabang `if ($action === 'nama-baru' && $_SERVER['REQUEST_METHOD'] === 'POST')` **setelah** `csrfCheck()`.
2. Panggil `needLogin()` atau `needRole([...])`.
3. Validasi seluruh input sebelum query DB; kembalikan `422` jika tidak valid.
4. Catat aksi penting via `audit($pdo, ...)`.
5. Dokumentasikan di `docs/API.md`.

### 4. Gaya CSS di `index.html`

Hindari menambah `!important` baru atau blok `<style>` setelah `</body>`. Saat ini sudah ada dua blok orphan (`index.html:541-570`) — jika menyentuh style toggle panel, lebur dulu ke `<style>` utama.

### 5. Kontrol versi (disarankan)

Proyek saat ini belum memakai git. Sebelum refactor:

```bat
cd C:\xampp\htdocs\netpro
git init
```

Buat `.gitignore` minimal berisi:

```gitignore
config.php
*.log
```

---

## Checklist verifikasi manual

Jalankan setiap kali mengubah kode, karena belum ada test otomatis:

1. **Sintaks PHP:**
   ```bat
   C:\xampp\php\php.exe -l api.php
   C:\xampp\php\php.exe -l setup.php
   ```
2. **Alur Admin:** login → buat proyek → tambah perangkat + koneksi + zona → reload halaman → pastikan tersimpan di DB → buka Manajemen Pengguna → buat user Editor & Viewer → ganti role → reset password.
3. **Alur Editor:** login → tidak melihat menu Pengguna → bisa edit & simpan proyek → tidak bisa hapus proyek (`project-delete` ditolak `403`).
4. **Alur Viewer:** login → tidak bisa drag/hapus/save → tombol edit tersembunyi → bisa pan/zoom/ekspor JSON/Mermaid/SVG.
5. **Keamanan:** cek di DevTools Network bahwa `POST project-save` tanpa `X-CSRF-Token` mengembalikan `419`, dan akses langsung `http://localhost/netpro/config.php` mengembalikan `403`.
6. **Konsol browser:** buka `index.html` tanpa error JavaScript atau warning HTML fatal.
