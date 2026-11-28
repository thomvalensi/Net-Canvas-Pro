-- NetCanvas v2.0 Enterprise Migration Reference
-- For automated idempotent execution on existing MySQL/MariaDB databases, run:
--   php migrate.php

ALTER TABLE projects
  ADD COLUMN folder VARCHAR(120) NOT NULL DEFAULT '' AFTER description,
  ADD COLUMN tags VARCHAR(255) NOT NULL DEFAULT '' AFTER folder,
  ADD COLUMN version INT UNSIGNED NOT NULL DEFAULT 1 AFTER content_json,
  ADD INDEX idx_projects_folder (folder, updated_at);

CREATE TABLE IF NOT EXISTS project_versions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  project_id BIGINT UNSIGNED NOT NULL,
  version_num INT UNSIGNED NOT NULL,
  label VARCHAR(180) NOT NULL DEFAULT '',
  content_json LONGTEXT NOT NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_pv_project_ver (project_id, version_num DESC),
  CONSTRAINT fk_pv_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_pv_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS project_presence (
  project_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  is_editing TINYINT(1) NOT NULL DEFAULT 0,
  last_seen TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (project_id, user_id),
  INDEX idx_presence_seen (project_id, last_seen),
  CONSTRAINT fk_presence_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_presence_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE login_attempts
  ADD INDEX idx_login_ip_user_time (ip_address, username, attempted_at);
