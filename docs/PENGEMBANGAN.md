# Panduan Pengembangan NetCanvas v2.0

## Setup Lokal

1. Pastikan folder berada di `C:\xampp\htdocs\netpro`.
2. Jalankan Apache & MySQL dari XAMPP Control Panel.
3. Untuk instalasi baru gunakan `setup.php`; untuk upgrade database v1 ke v2 jalankan:
   ```bat
   C:\xampp\php\php.exe migrate.php
   ```

## Pintasan Keyboard

| Tombol | Aksi |
|---|---|
| `V` / `C` / `D` / `E` | Alat Pilih / Hubungkan / Oret bebas / Penghapus |
| `Space` + seret | Geser kanvas (pan), atau klik tengah/kanan seret |
| `Ctrl+F` | Cari perangkat / IP / VLAN / model dan lompat ke objek |
| `Ctrl+0` / `Ctrl++` / `Ctrl+-` | Fit kanvas / Perbesar / Perkecil |
| `Ctrl+Z` / `Ctrl+Shift+Z` / `Ctrl+Y` | Undo / Redo |
| `Ctrl+C` / `Ctrl+V` / `Ctrl+D` | Salin / Tempel / Duplikasi |
| `Ctrl+S` | Simpan langsung ke database |
| `Delete` / `Backspace` | Hapus objek terpilih |
| `Esc` | Tutup modal/menu, kembali ke alat Pilih |
| `Alt+Klik` / Dobel-klik garis | Tambah titik belok koneksi |
| Dobel-klik label koneksi | Edit label langsung di kanvas |

## Pengujian Otomatis

Jalankan suite pengujian PHP & keamanan serta unit test modul frontend ES:

```bat
C:\xampp\php\php.exe tests/run_tests.php
C:\xampp\php\php.exe tests/test_api_http.php
node tests/test_frontend.mjs
```
