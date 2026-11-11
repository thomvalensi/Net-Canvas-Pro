# Kontrak API (`api.php`)

Base URL: `api.php?action=<nama>`
Semua respons JSON (`Content-Type: application/json; charset=utf-8`) dengan header `X-Content-Type-Options: nosniff` dan `Cache-Control: no-store`.

## Autentikasi, sesi, dan CSRF

- Cookie sesi: `NETCANVASSESSID` (dari `config.php`), `HttpOnly`, `SameSite=Lax`, `path=/`, `Secure` bila HTTPS aktif.
- Setiap request selain `GET` (kecuali `login`) wajib mengirim header `X-CSRF-Token` yang sama dengan `$_SESSION['csrf']`.
- `csrf` diterima dari respons `login` atau `me`.
- Jika `config.php` belum ada → semua endpoint mengembalikan `503`.

## Daftar endpoint

| Action | Method | Auth / Role | Deskripsi |
|---|---|---|---|
| `login` | POST | Publik | Masuk dengan username + password |
| `me` | GET | Opsional | Cek sesi aktif dan ambil profil + CSRF |
| `logout` | POST | Sesi (CSRF) | Hapus sesi server + cookie |
| `projects` | GET | Login | Daftar semua proyek |
| `project` | GET | Login | Muat satu proyek beserta `content` |
| `project-save` | POST | Admin, Editor | Buat atau perbarui proyek |
| `project-delete` | POST | Admin | Hapus proyek |
| `users` | GET | Admin | Daftar semua pengguna |
| `user-create` | POST | Admin | Buat pengguna baru |
| `user-update` | POST | Admin | Ubah `role` dan status `is_active` |
| `user-password` | POST | Admin | Reset password pengguna |

---

## Detail endpoint

### `POST api.php?action=login`
Tanpa CSRF. Pada kegagalan, server menunggu 250 ms (`usleep(250000)`).

Request: `{ "username": "admin", "password": "..." }`
Respons `200`:
```json
{
  "user": { "id": 1, "username": "admin", "display_name": "Administrator", "role": "admin" },
  "csrf": "<64-hex>"
}
```
Error: `401` bila kredensial salah atau akun nonaktif.

### `GET api.php?action=me`
Respons `200` (login): `{ "user": { ... }, "csrf": "..." }`.
Respons `200` (belum login / nonaktif): `{ "user": null }`.

### `POST api.php?action=logout`
Perlu CSRF. Hapus sesi + cookie. Respons `200`: `{ "ok": true }`.

### `GET api.php?action=projects`
Auth: semua peran. Diurutkan `updated_at DESC, id DESC`.
Respons `200`:
```json
{
  "projects": [{
    "id": 1, "name": "Office Network — Main", "description": "",
    "created_at": "2026-10-12 14:00:00", "updated_at": "2026-10-12 14:36:50",
    "updated_by": "Administrator"
  }]
}
```

### `GET api.php?action=project&id=<int>`
Auth: semua peran.
Respons `200`: `{ "project": { "id": 1, "name": "...", "description": "...", "created_at": "...", "updated_at": "...", "content": { ... } } }`.
Error: `404` bila `id` tidak ada.

### `POST api.php?action=project-save`
Auth: `admin` atau `editor` + CSRF.
Request: `{ "id": 0, "name": "...", "description": "", "content": { "nodes": [], "links": [], "zones": [], "strokes": [] } }`.
- `id = 0` → `INSERT`; `id > 0` → `UPDATE` (last-write-wins, tanpa cek versi).
Respons `200`: `{ "ok": true, "id": 1, "name": "..." }`.
Error: `422` (`name` kosong atau `content['nodes']`/`content['links']` tidak ada), `413` (JSON > 8 MB), `404` (`id > 0` tidak ada).

### `POST api.php?action=project-delete`
Auth: `admin` + CSRF. Request: `{ "id": 1 }`.
Respons `200`: `{ "ok": true }`. Error: `404`.

### `GET api.php?action=users`
Auth: `admin`. Password hash tidak pernah dikembalikan.
Respons `200`: `{ "users": [{ "id": 1, "username": "admin", "display_name": "Administrator", "role": "admin", "is_active": 1, "created_at": "..." }] }`.

### `POST api.php?action=user-create`
Auth: `admin` + CSRF.
Request: `{ "username": "budi", "display_name": "Budi", "password": "minimal12karakter", "role": "editor" }`.
Validasi: `username` `/^[a-zA-Z0-9_.-]{3,80}$/`, `display_name` wajib, `password` min 12 karakter, `role` in `admin|editor|viewer`.
Respons `200`: `{ "ok": true, "id": 2 }`. Error: `422`, `409` (username duplikat).

### `POST api.php?action=user-update`
Auth: `admin` + CSRF. Mengubah `role` dan `is_active` saja.
Request: `{ "id": 2, "role": "viewer", "is_active": 1 }`.
Respons `200`: `{ "ok": true }`. Error: `422` (role invalid atau menonaktifkan/menurunkan role diri sendiri), `404`.

### `POST api.php?action=user-password`
Auth: `admin` + CSRF. Request: `{ "id": 2, "password": "minimal12karakter" }`.
Respons `200`: `{ "ok": true }`. Error: `422` (password < 12 karakter). Catatan: tidak memverifikasi `id` ada (lihat `AUDIT.md` A-08).

## Kode status HTTP

| Kode | Arti | Kapan terjadi |
|---|---|---|
| `200` | Sukses | Permintaan valid |
| `401` | Tidak terautentikasi | Belum login, password salah, sesi habis, akun nonaktif |
| `403` | Dilarang | Role tidak mencukupi |
| `404` | Tidak ditemukan | Endpoint tak dikenal, `project`/`user` tidak ada |
| `409` | Konflik | Username duplikat saat `user-create` |
| `413` | Payload terlalu besar | `content_json` > 8 MB |
| `419` | Token CSRF tidak valid | Header `X-CSRF-Token` kosong atau salah |
| `422` | Validasi gagal | Input tidak memenuhi aturan |
| `500` | Kesalahan server | Exception tak tertangani (detail di PHP `error_log`) |
| `503` | Belum dikonfigurasi | `config.php` belum ada |
