# Kontrak API (`api.php`)

Base URL: `api.php?action=<nama>`
Semua respons JSON (`Content-Type: application/json; charset=utf-8`) dengan `X-Content-Type-Options: nosniff` dan `Cache-Control: no-store`.

## Autentikasi, Sesi, dan CSRF

- Cookie sesi: `NETCANVASSESSID` (dari `config.php`), `HttpOnly`, `SameSite=Lax`, `path=/`, `Secure` bila HTTPS aktif.
- Setiap request selain `GET` (kecuali `login`) wajib mengirim header `X-CSRF-Token` yang sama dengan `$_SESSION['csrf']`.
- Jika `config.php` belum ada → semua endpoint mengembalikan `503`.

## Daftar Endpoint

| Action | Method | Auth / Role | Deskripsi |
|---|---|---|---|
| `login` | POST | Publik | Masuk dengan username + password (rate limit 5x/IP+user & 20x/IP per 10 mnt) |
| `me` | GET | Opsional | Cek sesi aktif dan ambil profil + CSRF |
| `logout` | POST | Sesi (CSRF) | Hapus sesi server, bersihkan presence & cookie |
| `change-password` | POST | Login | Ganti password akun sendiri & rotasi sesi/CSRF |
| `projects` | GET | Login | Daftar proyek (`?q=`, `?folder=`, `?limit=`, `?offset=`) |
| `project` | GET | Login | Muat satu proyek beserta `version`, `folder`, `tags`, dan `content` |
| `project-save` | POST | Admin, Editor | Buat/perbarui proyek (atomic integer `expected_version` lock + auto-snapshot) |
| `project-delete` | POST | Admin | Hapus proyek |
| `project-versions` | GET | Login | Daftar riwayat versi / snapshot proyek (`?id=<pid>`) |
| `project-version` | GET | Login | Detail satu snapshot termasuk `content` (`?id=<vid>`) |
| `project-restore` | POST | Admin, Editor | Pulihkan proyek ke snapshot tertentu (dengan auto-backup pra-restore) |
| `project-presence` | POST | Login | Heartbeat kehadiran kolaborator pada proyek (`{ project_id, is_editing }`) |
| `users` | GET | Admin | Daftar semua pengguna |
| `user-create` | POST | Admin | Buat pengguna baru |
| `user-update` | POST | Admin | Ubah `role` dan status `is_active` |
| `user-password` | POST | Admin | Reset password pengguna |
| `audits` | GET | Admin | Daftar log audit terpaginasi (`page`, `limit`, `filter_action`, `entity_type`, `user_id`) |
| `audits-prune` | POST | Admin | Bersihkan log audit lebih tua dari `days` hari (default 180, min 30) |

---

## Detail Endpoint Baru & Diperbarui (v2.0)

### `POST api.php?action=project-save`
Auth: `admin` atau `editor` + CSRF.
Request:
```json
{
  "id": 1,
  "name": "Office Network — Main",
  "description": "Topologi gedung pusat",
  "folder": "HQ Jakarta",
  "tags": "core, vlan, production",
  "expected_version": 4,
  "expected_updated_at": "2026-11-28T03:00:00Z",
  "force": false,
  "create_snapshot": false,
  "snapshot_label": "",
  "content": { "format": "NetCanvas", "version": 2, "nodes": [], "links": [], "zones": [], "strokes": [] }
}
```
Respons `200`:
```json
{ "ok": true, "id": 1, "name": "Office Network — Main", "description": "...", "folder": "HQ Jakarta", "tags": "...", "version": 5, "updated_at": "2026-11-28T03:05:00Z" }
```
Konflik `409`:
```json
{ "error": "...", "conflict": true, "server_version": 6, "server_updated_at": "...", "server_updated_by": "Budi" }
```

### `GET api.php?action=project-versions&id=<pid>`
Respons `200`: `{ "versions": [{ "id": 12, "project_id": 1, "version_num": 5, "label": "Sebelum migrasi", "created_at": "...", "created_by_name": "Administrator" }] }`.

### `GET api.php?action=project-version&id=<vid>`
Respons `200`: `{ "version": { "id": 12, "project_id": 1, "version_num": 5, "label": "...", "created_at": "...", "created_by_name": "...", "content": { ... } } }`.

### `POST api.php?action=project-restore`
Request: `{ "project_id": 1, "version_id": 12 }`.
Respons `200`: `{ "ok": true, "id": 1, "name": "...", "description": "...", "folder": "...", "tags": "...", "version": 7, "updated_at": "...", "content": { ... } }`.

### `POST api.php?action=project-presence`
Request: `{ "project_id": 1, "is_editing": true }`.
Respons `200`: `{ "active": [{ "user_id": 2, "display_name": "Budi", "role": "editor", "is_editing": true, "last_seen": "..." }] }`.

### `POST api.php?action=change-password`
Request: `{ "current_password": "...", "new_password": "minimal12karakter" }`.
Respons `200`: `{ "ok": true, "csrf": "<new-64-hex>" }`.

### `POST api.php?action=audits-prune`
Auth: `admin` + CSRF. Request: `{ "days": 180 }`.
Respons `200`: `{ "ok": true, "deleted": 42, "days": 180 }`.
