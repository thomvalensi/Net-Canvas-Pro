<?php
declare(strict_types=1);

function resolveNetproConfigPath(): ?string {
    foreach ([getenv('NETPRO_CONFIG') ?: '', dirname(__DIR__) . '/netpro-config.php', __DIR__ . '/config.php'] as $p) {
        if ($p && file_exists($p)) return $p;
    }
    return null;
}

function runNetproMigration(PDO $pdo, string $dbName): array {
    $log = [];
    $hasCol = static function (string $table, string $col) use ($pdo, $dbName): bool {
        $q = $pdo->prepare('SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND COLUMN_NAME=?');
        $q->execute([$dbName, $table, $col]);
        return (int)$q->fetchColumn() > 0;
    };
    $hasIdx = static function (string $table, string $idx) use ($pdo, $dbName): bool {
        $q = $pdo->prepare('SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND INDEX_NAME=?');
        $q->execute([$dbName, $table, $idx]);
        return (int)$q->fetchColumn() > 0;
    };

    if (!$hasCol('projects', 'folder')) {
        $pdo->exec("ALTER TABLE projects ADD COLUMN folder VARCHAR(120) NOT NULL DEFAULT '' AFTER description");
        $log[] = '[+] Added projects.folder';
    }
    if (!$hasCol('projects', 'tags')) {
        $pdo->exec("ALTER TABLE projects ADD COLUMN tags VARCHAR(255) NOT NULL DEFAULT '' AFTER folder");
        $log[] = '[+] Added projects.tags';
    }
    if (!$hasCol('projects', 'version')) {
        $pdo->exec('ALTER TABLE projects ADD COLUMN version INT UNSIGNED NOT NULL DEFAULT 1 AFTER content_json');
        $log[] = '[+] Added projects.version';
    }
    if (!$hasIdx('projects', 'idx_projects_folder')) {
        $pdo->exec('ALTER TABLE projects ADD INDEX idx_projects_folder (folder, updated_at)');
        $log[] = '[+] Added index idx_projects_folder';
    }
    if (!$hasIdx('projects', 'idx_projects_updated')) {
        $pdo->exec('ALTER TABLE projects ADD INDEX idx_projects_updated (updated_at, id)');
        $log[] = '[+] Added index idx_projects_updated';
    }

    $pdo->exec("CREATE TABLE IF NOT EXISTS project_versions (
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $log[] = '[OK] Verified table project_versions';

    $pdo->exec("CREATE TABLE IF NOT EXISTS project_presence (
      project_id BIGINT UNSIGNED NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      is_editing TINYINT(1) NOT NULL DEFAULT 0,
      last_seen TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (project_id, user_id),
      INDEX idx_presence_seen (project_id, last_seen),
      CONSTRAINT fk_presence_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      CONSTRAINT fk_presence_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $log[] = '[OK] Verified table project_presence';

    if (!$hasIdx('audit_logs', 'idx_audit_user_created')) {
        $pdo->exec('ALTER TABLE audit_logs ADD INDEX idx_audit_user_created (user_id, created_at)');
        $log[] = '[+] Added index idx_audit_user_created';
    }
    if (!$hasIdx('login_attempts', 'idx_login_ip_user_time')) {
        $pdo->exec('ALTER TABLE login_attempts ADD INDEX idx_login_ip_user_time (ip_address, username, attempted_at)');
        $log[] = '[+] Added index idx_login_ip_user_time';
    }

    // Seed initial version snapshot for existing projects without history
    $seeded = $pdo->exec("INSERT INTO project_versions (project_id, version_num, label, content_json, created_by)
      SELECT p.id, p.version, 'Initial v2 migration snapshot', p.content_json, COALESCE(p.updated_by, p.created_by)
      FROM projects p
      WHERE NOT EXISTS (SELECT 1 FROM project_versions pv WHERE pv.project_id = p.id)");
    if ($seeded > 0) {
        $log[] = "[+] Seeded initial version snapshot for {$seeded} project(s)";
    }

    return $log;
}

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    if (PHP_SAPI !== 'cli') {
        $remoteIp = $_SERVER['REMOTE_ADDR'] ?? '';
        if (!in_array($remoteIp, ['127.0.0.1', '::1'], true)) {
            http_response_code(403);
            exit('Akses ditolak. migrate.php hanya dapat dijalankan via CLI atau localhost.');
        }
        header('Content-Type: text/plain; charset=utf-8');
    }
    $cfgPath = resolveNetproConfigPath();
    if (!$cfgPath) {
        fwrite(STDERR, "config.php tidak ditemukan. Jalankan setup.php terlebih dahulu.\n");
        exit(1);
    }
    $config = require $cfgPath;
    $dsn = 'mysql:host=' . $config['db_host'] . ';port=' . $config['db_port'] . ';dbname=' . $config['db_name'] . ';charset=utf8mb4';
    $pdo = new PDO($dsn, $config['db_user'], $config['db_pass'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    $pdo->exec("SET time_zone = '+00:00'");
    $logs = runNetproMigration($pdo, (string)$config['db_name']);
    echo implode("\n", $logs) . "\nMigration completed.\n";
}
