# Skema Database & Migrasi

Database aktif: `netgram` (MySQL/MariaDB, default port 3306).
Karakter set: `utf8mb4` COLLATE `utf8mb4_unicode_ci`, engine `InnoDB`.

## Diagram ER

```
users (id)
  │
  ├─◄ projects.created_by   (ON DELETE SET NULL)
  ├─◄ projects.updated_by   (ON DELETE SET NULL)
  └─◄ audit_logs.user_id    (ON DELETE SET NULL)
```

Menghapus user tidak menghapus proyek atau audit log; foreign key disetel ke `NULL`.

---

## Definisi tabel

### 1. `users`
Menyimpan akun pengguna, hash password, dan peran.

```sql
CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(80) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  display_name VARCHAR(120) NOT NULL,
  role ENUM('admin','editor','viewer') NOT NULL DEFAULT 'viewer',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 2. `projects`
Menyimpan seluruh data topologi dalam satu kolom JSON.

```sql
CREATE TABLE IF NOT EXISTS projects (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(180) NOT NULL,
  description TEXT NULL,
  content_json LONGTEXT NOT NULL,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_projects_updated (updated_at, id),
  CONSTRAINT fk_projects_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_projects_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 3. `audit_logs`
Catatan riwayat tindakan pengguna.

```sql
CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NULL,
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(80) NOT NULL,
  entity_id BIGINT UNSIGNED NULL,
  details_json TEXT NULL,
  ip_address VARCHAR(45) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_audit_created_at (created_at),
  INDEX idx_audit_user_created (user_id, created_at),
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 4. `login_attempts`
Mencatat percobaan login gagal untuk rate-limiting per IP (A-03).

```sql
CREATE TABLE IF NOT EXISTS login_attempts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  ip_address VARCHAR(45) NOT NULL,
  username VARCHAR(80) NOT NULL DEFAULT '',
  attempted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_login_ip_time (ip_address, attempted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

- Nilai `action` saat ini: `login`, `logout`, `create`, `update`, `delete`, `reset_password`.
- Nilai `entity_type`: `user`, `project`.
- `ip_address`: `VARCHAR(45)` cukup untuk IPv6 mapped.

---

## Indeks yang ada vs yang disarankan (Temuan A-11)

Saat ini hanya ada:
- `users`: PRIMARY(id), UNIQUE(username)
- `projects`: PRIMARY(id), FK(created_by), FK(updated_by)
- `audit_logs`: PRIMARY(id), INDEX(created_at), FK(user_id)

Index tambahan yang disarankan saat data membesar:

```sql
-- Mempercepat api.php:25: ORDER BY p.updated_at DESC, p.id DESC
ALTER TABLE projects ADD INDEX idx_projects_updated (updated_at, id);

-- Mempercepat filter audit per pengguna
ALTER TABLE audit_logs ADD INDEX idx_audit_user_action (user_id, created_at);
```

---

## Retensi `audit_logs`

Tabel ini bertambah ~1 baris per login/logout dan setiap simpan proyek manual/auto. Pembersihan berkala (jalankan manual atau via Task Scheduler Windows):

```sql
-- Hapus log yang lebih tua dari 180 hari
DELETE FROM audit_logs WHERE created_at < NOW() - INTERVAL 180 DAY;
```

---

## Backup & restore

Dari Command Prompt Windows (asumsi XAMPP di `C:\xampp`):

```bat
:: Backup struktur + data
C:\xampp\mysql\bin\mysqldump.exe -u root -p netgram > netgram_backup_%DATE:~-4%%DATE:~3,2%%DATE:~0,2%.sql

:: Restore
C:\xampp\mysql\bin\mysql.exe -u root -p netgram < netgram_backup_20261111.sql
```

## Prosedur migrasi manual tanpa wizard

1. Buka MySQL CLI / phpMyAdmin.
2. Buat database:
   ```sql
   CREATE DATABASE IF NOT EXISTS netgram CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   USE netgram;
   ```
3. Impor `schema.sql`:
   ```bat
   C:\xampp\mysql\bin\mysql.exe -u root -p netgram < schema.sql
   ```
4. Tambah admin pertama (ganti password sesuai kebutuhan, minimal 12 karakter):
   ```php
   // Jalankan via php -r
   // $h = password_hash('GantiDenganPasswordKuat123', PASSWORD_DEFAULT);
   // echo $h;
   ```
   ```sql
   INSERT INTO users (username, password_hash, display_name, role)
   VALUES ('admin', '<hash_dari_php>', 'Administrator', 'admin');
   ```
5. Buat file `config.php`:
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
