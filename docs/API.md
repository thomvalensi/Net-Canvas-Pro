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
| `login` | POST | Publik | Masuk dengan username + password (rate limit 5x / 10 menit) |
| `me` | GET | Opsional | Cek sesi aktif dan ambil profil + CSRF |
| `logout` | POST | Sesi (CSRF) | Hapus sesi server + cookie |
| `projects` | GET | Login | Daftar semua proyek (opsional `limit`, `offset`) |
| `project` | GET | Login | Muat satu proyek beserta `content` |
| `project-save` | POST | Admin, Editor | Buat/perbarui proyek (optimistic locking `expected_updated_at`) |
| `project-delete` | POST | Admin | Hapus proyek |
| `users` | GET | Admin | Daftar semua pengguna |
| `user-create` | POST | Admin | Buat pengguna baru |
| `user-update` | POST | Admin | Ubah `role` dan status `is_active` |
| `user-password` | POST | Admin | Reset password pengguna |
| `audits` | GET | Admin | Daftar log audit terpaginasi (`page`, `limit`) |

---

## Detail endpoint

### `POST api.php?action=login`
Tanpa CSRF. Rate limit 5 kegagalan per 10 menit per IP (`429`); login gagal dicatat di `audit_logs` + `usleep(250000)`.

Request: `{ "username": "admin", "password": "..." }`
Respons `200`:
```json
{
  "user": { "id": 1, "username": "admin", "display_name": "Administrator", "role": "admin" },
  "csrf": "<64-hex>"
}
```
Error: `401` bila kredensial salah/nonaktif; `429` bila rate limit terlampaui.

### `GET api.php?action=me`
Respons `200` (login): `{ "user": { ... }, "csrf": "..." }`.
Respons `200` (belum login / nonaktif): `{ "user": null }`.

### `POST api.php?action=logout`
Perlu CSRF. Hapus sesi + cookie. Respons `200`: `{ "ok": true }`.

### `GET api.php?action=projects`
Auth: semua peran. Diurutkan `updated_at DESC, id DESC`. Mendukung `?limit=100&offset=0` (maks `limit` 200). Timestamp dalam ISO 8601 UTC.
Respons `200`:
```json
{
  "projects": [{
    "id": 1, "name": "Office Network — Main", "description": "",
    "created_at": "2026-10-12T14:00:00Z", "updated_at": "2026-10-12T14:36:50Z",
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
Request: `{ "id": 0, "name": "...", "description": "", "expected_updated_at": "...", "force": false, "content": { "nodes": [], "links": [], "zones": [], "strokes": [] } }`.
- `id = 0` → `INSERT`; `id > 0` → `UPDATE` dengan optimistic locking terhadap `expected_updated_at` (dilewati bila `force: true`).
Respons `200`: `{ "ok": true, "id": 1, "name": "...", "updated_at": "2026-11-11T09:20:00Z" }`.
Error: `422` (`name` kosong, format invalid, atau `nodes > 2000` / `links > 4000` / `zones > 500`), `409` (konflik versi server), `413` (JSON > 8 MB), `404` (`id > 0` tidak ada).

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
Respons `200`: `{ "ok": true }`. Error: `422` (password < 12 karakter), `404` (pengguna tidak ditemukan).

### `GET api.php?action=audits`
Auth: `admin`. Query: `?page=1&limit=50` (maks 100). Otomatis memangkas log > 180 hari.
Respons `200`: `{ "total": 372, "page": 1, "limit": 50, "audits": [{ "id": 1, "user_id": 1, "display_name": "...", "action": "login", "entity_type": "user", "entity_id": 1, "details_json": "[]", "ip_address": "127.0.0.1", "created_at": "..." }] }`.

## Kode status HTTP

| Kode | Arti | Kapan terjadi |
|---|---|---|
| `200` | Sukses | Permintaan valid |
| `401` | Tidak terautentikasi | Belum login, password salah, sesi habis, akun nonaktif |
| `403` | Dilarang | Role tidak mencukupi |
| `404` | Tidak ditemukan | Endpoint tak dikenal, `project`/`user` tidak ada |
| `409` | Konflik | Username duplikat atau konflik versi simpan proyek |
| `413` | Payload terlalu besar | `content_json` > 8 MB |
| `419` | Token CSRF tidak valid | Header `X-CSRF-Token` kosong atau salah |
| `422` | Validasi gagal | Input tidak memenuhi aturan atau batas elemen terlampaui |
| `429` | Terlalu banyak permintaan | Rate limit percobaan login terlampaui |
| `500` | Kesalahan server | Exception tak tertangani (detail di PHP `error_log`) |
| `503` | Belum dikonfigurasi | `config.php` belum ada |
