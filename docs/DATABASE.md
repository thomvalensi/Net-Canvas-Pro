# Skema Database & Migrasi (v2.0)

Database aktif menggunakan `utf8mb4` COLLATE `utf8mb4_unicode_ci` dengan engine `InnoDB`. Semua sesi PDO diatur ke UTC (`SET time_zone = '+00:00'`).

## Diagram ER

```text
users (id)
  │
  ├─◄ projects.created_by       (ON DELETE SET NULL)
  ├─◄ projects.updated_by       (ON DELETE SET NULL)
  ├─◄ project_versions.created_by (ON DELETE SET NULL)
  ├─◄ project_presence.user_id  (ON DELETE CASCADE)
  └─◄ audit_logs.user_id        (ON DELETE SET NULL)

projects (id)
  ├─◄ project_versions.project_id (ON DELETE CASCADE)
  └─◄ project_presence.project_id (ON DELETE CASCADE)
```

## Tabel

1. **`users`** — akun pengguna, hash password (`password_hash`), peran (`admin`, `editor`, `viewer`), status `is_active`.
2. **`projects`** — proyek topologi (`name`, `description`, `folder`, `tags`, `content_json`, `version` integer optimistic lock, `created_by`, `updated_by`). Indeks: `idx_projects_updated (updated_at, id)` dan `idx_projects_folder (folder, updated_at)`.
3. **`project_versions`** — riwayat snapshot proyek (`project_id`, `version_num`, `label`, `content_json`, `created_by`, `created_at`). Indeks: `idx_pv_project_ver (project_id, version_num DESC)`.
4. **`project_presence`** — status kolaborator aktif per proyek (`project_id`, `user_id`, `is_editing`, `last_seen`). Primary key gabungan `(project_id, user_id)`.
5. **`audit_logs`** — catatan aktivitas keamanan & operasional. Indeks: `idx_audit_created_at`, `idx_audit_user_created`.
6. **`login_attempts`** — penyimpanan throttle login gagal. Indeks: `idx_login_ip_time` dan `idx_login_ip_user_time`.

## Migrasi dari v1.x ke v2.0

Jalankan skrip idempoten dari root proyek:
```bat
C:\xampp\php\php.exe migrate.php
```
Referensi DDL manual tersedia di [001_v2_enterprise.sql](file:///c:/xampp/htdocs/netpro/migrations/001_v2_enterprise.sql).

## Backup & Restore

```bat
C:\xampp\mysql\bin\mysqldump.exe -u root -p netgram > netgram_backup.sql
C:\xampp\mysql\bin\mysql.exe -u root -p netgram < netgram_backup.sql
```
