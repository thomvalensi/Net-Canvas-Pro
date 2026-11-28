<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

// A-01: Resolve config (env -> parent dir -> webroot)
$configPath = null;
foreach ([getenv('NETPRO_CONFIG') ?: '', dirname(__DIR__) . '/netpro-config.php', __DIR__ . '/config.php'] as $p) {
    if ($p && file_exists($p)) { $configPath = $p; break; }
}
if (!$configPath) {
    http_response_code(503);
    echo json_encode(['error' => 'Aplikasi belum dikonfigurasi. Buka setup.php terlebih dahulu.']);
    exit;
}
$config = require $configPath;

// A-04: HTTPS enforcement & HSTS with Host Header validation
$isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['SERVER_PORT'] ?? '') === '443');
if (!empty($config['force_https']) && !$isHttps && PHP_SAPI !== 'cli') {
    $reqUri = (string)($_SERVER['REQUEST_URI'] ?? '/');
    if (!str_starts_with($reqUri, '/')) $reqUri = '/';
    if (!empty($config['app_url'])) {
        $base = rtrim((string)$config['app_url'], '/');
        header('Location: ' . $base . $reqUri, true, 301);
        exit;
    }
    $host = (string)($_SERVER['HTTP_HOST'] ?? '');
    if (!preg_match('/^[a-zA-Z0-9.-]+(:\d{1,5})?$/', $host)) {
        http_response_code(400);
        echo json_encode(['error' => 'Host header tidak valid.']);
        exit;
    }
    header('Location: https://' . $host . $reqUri, true, 301);
    exit;
}
if ($isHttps) header('Strict-Transport-Security: max-age=31536000');

ini_set('session.use_strict_mode', '1');
ini_set('session.cookie_httponly', '1');
ini_set('session.cookie_samesite', 'Lax');
session_name($config['session_name'] ?? 'NETCANVASSESSID');
session_set_cookie_params(['httponly' => true, 'secure' => $isHttps, 'samesite' => 'Lax', 'path' => '/']);
session_start();

function out($data, int $status = 200): never {
    if ($status === 419) header('HTTP/1.1 419 Page Expired', true, 419);
    else http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function body(): array {
    $raw = file_get_contents('php://input');
    $d = json_decode($raw ?: '{}', true);
    return is_array($d) ? $d : [];
}

function db(): PDO {
    global $config;
    static $pdo;
    if (!$pdo) {
        $dsn = 'mysql:host=' . $config['db_host'] . ';port=' . $config['db_port'] . ';dbname=' . $config['db_name'] . ';charset=utf8mb4';
        $pdo = new PDO($dsn, $config['db_user'], $config['db_pass'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
            PDO::MYSQL_ATTR_FOUND_ROWS => true,
        ]);
        // A-10: Sesi database dalam UTC
        $pdo->exec("SET time_zone = '+00:00'");
        ensureV2Schema($pdo, $config);
    }
    return $pdo;
}

function ensureV2Schema(PDO $pdo, array $config): void {
    if (!empty($_SESSION['schema_v2_ready'])) return;
    $dbName = (string)($config['db_name'] ?? '');
    if ($dbName === '') return;
    $colQ = $pdo->prepare("SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME='projects' AND COLUMN_NAME='version'");
    $colQ->execute([$dbName]);
    $tblQ = $pdo->prepare("SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=? AND TABLE_NAME='project_presence'");
    $tblQ->execute([$dbName]);
    if ((int)$colQ->fetchColumn() === 0 || (int)$tblQ->fetchColumn() === 0) {
        require_once __DIR__ . '/migrate.php';
        runNetproMigration($pdo, $dbName);
    }
    $_SESSION['schema_v2_ready'] = true;
}

function user(): ?array { return $_SESSION['user'] ?? null; }

function needLogin(): array {
    $u = user();
    if (!$u) out(['error' => 'Sesi login berakhir. Silakan masuk kembali.'], 401);
    $q = db()->prepare('SELECT id,username,display_name,role,is_active FROM users WHERE id=? LIMIT 1');
    $q->execute([(int)$u['id']]);
    $fresh = $q->fetch();
    if (!$fresh || !$fresh['is_active']) {
        $_SESSION = [];
        session_destroy();
        out(['error' => 'Akun tidak aktif atau sesi berakhir. Silakan masuk kembali.'], 401);
    }
    $_SESSION['user'] = [
        'id' => (int)$fresh['id'],
        'username' => $fresh['username'],
        'display_name' => $fresh['display_name'],
        'role' => $fresh['role'],
    ];
    return $_SESSION['user'];
}

function needRole(array $allowed): array {
    $u = needLogin();
    if (!in_array($u['role'], $allowed, true)) out(['error' => 'Anda tidak memiliki izin untuk melakukan tindakan ini.'], 403);
    return $u;
}

function csrfCheck(): void {
    if ($_SERVER['REQUEST_METHOD'] === 'GET') return;
    $token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!$token || !hash_equals($_SESSION['csrf'] ?? '', $token)) {
        out(['error' => 'Token keamanan tidak valid. Muat ulang halaman dan coba lagi.'], 419);
    }
}

function clientIp(): string { return substr($_SERVER['REMOTE_ADDR'] ?? '', 0, 45); }

function audit(PDO $pdo, ?int $uid, string $action, string $type, ?int $id, array $details = []): void {
    $s = $pdo->prepare('INSERT INTO audit_logs(user_id,action,entity_type,entity_id,details_json,ip_address) VALUES(?,?,?,?,?,?)');
    $s->execute([$uid, $action, $type, $id, json_encode($details, JSON_UNESCAPED_UNICODE), clientIp()]);
}

function createProjectSnapshot(PDO $pdo, int $projectId, int $versionNum, string $label, string $contentJson, ?int $userId): void {
    $ins = $pdo->prepare('INSERT INTO project_versions(project_id, version_num, label, content_json, created_by) VALUES(?,?,?,?,?)');
    $ins->execute([$projectId, $versionNum, mb_substr($label, 0, 180), $contentJson, $userId]);
}

function pruneAutoSnapshots(PDO $pdo, int $projectId, int $keep = 50): void {
    $s = $pdo->prepare("SELECT id FROM project_versions WHERE project_id=? AND label='' ORDER BY id DESC LIMIT 1000 OFFSET ?");
    $s->bindValue(1, $projectId, PDO::PARAM_INT);
    $s->bindValue(2, $keep, PDO::PARAM_INT);
    $s->execute();
    $oldIds = $s->fetchAll(PDO::FETCH_COLUMN);
    if ($oldIds) {
        $placeholders = implode(',', array_fill(0, count($oldIds), '?'));
        $del = $pdo->prepare("DELETE FROM project_versions WHERE id IN ($placeholders)");
        foreach ($oldIds as $idx => $vid) {
            $del->bindValue($idx + 1, (int)$vid, PDO::PARAM_INT);
        }
        $del->execute();
    }
}

try {
    $pdo = db();
    $action = $_GET['action'] ?? '';
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

    if ($action === 'login' && $method === 'POST') {
        $d = body();
        $name = trim((string)($d['username'] ?? ''));
        $pass = (string)($d['password'] ?? '');
        $ip = clientIp();
        $unameKey = mb_substr($name, 0, 80);

        // Probabilistic cleanup of expired login attempts
        if (random_int(1, 20) === 1) {
            $pdo->exec('DELETE FROM login_attempts WHERE attempted_at < NOW() - INTERVAL 1 HOUR');
        }

        // Combined rate limit: 5 failures per (IP, username) OR 20 failures per IP in 10 minutes
        $cntUser = $pdo->prepare('SELECT COUNT(*) FROM login_attempts WHERE ip_address=? AND username=? AND attempted_at >= NOW() - INTERVAL 10 MINUTE');
        $cntUser->execute([$ip, $unameKey]);
        $cntIp = $pdo->prepare('SELECT COUNT(*) FROM login_attempts WHERE ip_address=? AND attempted_at >= NOW() - INTERVAL 10 MINUTE');
        $cntIp->execute([$ip]);
        if ((int)$cntUser->fetchColumn() >= 5 || (int)$cntIp->fetchColumn() >= 20) {
            out(['error' => 'Terlalu banyak percobaan login gagal. Coba lagi dalam 10 menit.'], 429);
        }

        $q = $pdo->prepare('SELECT id,username,password_hash,display_name,role,is_active FROM users WHERE username=? LIMIT 1');
        $q->execute([$name]);
        $u = $q->fetch();
        if (!$u || !$u['is_active'] || !password_verify($pass, $u['password_hash'])) {
            $pdo->prepare('INSERT INTO login_attempts(ip_address,username) VALUES(?,?)')->execute([$ip, $unameKey]);
            audit($pdo, null, 'login_failed', 'user', null, ['username' => $unameKey]);
            usleep(250000);
            out(['error' => 'Username atau password tidak sesuai.'], 401);
        }

        $pdo->prepare('DELETE FROM login_attempts WHERE ip_address=? AND username=?')->execute([$ip, $unameKey]);
        session_regenerate_id(true);
        $_SESSION['user'] = ['id' => (int)$u['id'], 'username' => $u['username'], 'display_name' => $u['display_name'], 'role' => $u['role']];
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        audit($pdo, (int)$u['id'], 'login', 'user', (int)$u['id']);
        out(['user' => $_SESSION['user'], 'csrf' => $_SESSION['csrf']]);
    }

    if ($action === 'me' && $method === 'GET') {
        $u = user();
        if (!$u) out(['user' => null]);
        $q = $pdo->prepare('SELECT id,username,display_name,role,is_active FROM users WHERE id=? LIMIT 1');
        $q->execute([(int)$u['id']]);
        $fresh = $q->fetch();
        if (!$fresh || !$fresh['is_active']) {
            $_SESSION = [];
            session_destroy();
            out(['user' => null]);
        }
        $_SESSION['user'] = ['id' => (int)$fresh['id'], 'username' => $fresh['username'], 'display_name' => $fresh['display_name'], 'role' => $fresh['role']];
        if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(32));
        out(['user' => $_SESSION['user'], 'csrf' => $_SESSION['csrf']]);
    }

    csrfCheck();

    if ($action === 'logout' && $method === 'POST') {
        $u = user();
        if ($u) {
            $pdo->prepare('DELETE FROM project_presence WHERE user_id=?')->execute([(int)$u['id']]);
            audit($pdo, (int)$u['id'], 'logout', 'user', (int)$u['id']);
        }
        $_SESSION = [];
        if (ini_get('session.use_cookies')) {
            $p = session_get_cookie_params();
            setcookie(session_name(), '', time() - 42000, $p['path'], $p['domain'] ?? '', $p['secure'], $p['httponly']);
        }
        session_destroy();
        out(['ok' => true]);
    }

    if ($action === 'change-password' && $method === 'POST') {
        $u = needLogin();
        $d = body();
        $current = (string)($d['current_password'] ?? '');
        $next = (string)($d['new_password'] ?? '');
        if ($current === '') out(['error' => 'Password saat ini wajib diisi.'], 422);
        if (mb_strlen($next) < 12) out(['error' => 'Password baru minimal 12 karakter.'], 422);

        $q = $pdo->prepare('SELECT password_hash FROM users WHERE id=? LIMIT 1');
        $q->execute([(int)$u['id']]);
        $hash = (string)$q->fetchColumn();
        if (!$hash || !password_verify($current, $hash)) {
            out(['error' => 'Password saat ini tidak sesuai.'], 422);
        }

        $pdo->prepare('UPDATE users SET password_hash=? WHERE id=?')->execute([password_hash($next, PASSWORD_DEFAULT), (int)$u['id']]);
        session_regenerate_id(true);
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        audit($pdo, (int)$u['id'], 'change_password', 'user', (int)$u['id']);
        out(['ok' => true, 'csrf' => $_SESSION['csrf']]);
    }

    if ($action === 'projects' && $method === 'GET') {
        needLogin();
        $limit = max(1, min(200, (int)($_GET['limit'] ?? 100)));
        $offset = max(0, (int)($_GET['offset'] ?? 0));
        $q = trim((string)($_GET['q'] ?? ''));
        $folder = trim((string)($_GET['folder'] ?? ''));

        $where = [];
        $params = [];
        if ($q !== '') {
            $where[] = '(p.name LIKE ? OR p.description LIKE ? OR p.tags LIKE ? OR p.folder LIKE ?)';
            $like = '%' . $q . '%';
            array_push($params, $like, $like, $like, $like);
        }
        if ($folder !== '') {
            $where[] = 'p.folder = ?';
            $params[] = $folder;
        }
        $whereSql = $where ? ('WHERE ' . implode(' AND ', $where)) : '';

        $sql = "SELECT p.id, p.name, p.description, p.folder, p.tags, p.version,
                       DATE_FORMAT(p.created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at,
                       DATE_FORMAT(p.updated_at, '%Y-%m-%dT%H:%i:%sZ') AS updated_at,
                       u.display_name AS updated_by
                FROM projects p
                LEFT JOIN users u ON u.id=p.updated_by
                {$whereSql}
                ORDER BY p.updated_at DESC, p.id DESC
                LIMIT ? OFFSET ?";
        $s = $pdo->prepare($sql);
        $i = 1;
        foreach ($params as $val) {
            $s->bindValue($i++, $val, PDO::PARAM_STR);
        }
        $s->bindValue($i++, $limit, PDO::PARAM_INT);
        $s->bindValue($i++, $offset, PDO::PARAM_INT);
        $s->execute();
        out(['projects' => $s->fetchAll()]);
    }

    if ($action === 'project' && $method === 'GET') {
        needLogin();
        $id = (int)($_GET['id'] ?? 0);
        $s = $pdo->prepare("SELECT id, name, description, folder, tags, version, content_json,
                                   DATE_FORMAT(created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at,
                                   DATE_FORMAT(updated_at, '%Y-%m-%dT%H:%i:%sZ') AS updated_at
                            FROM projects WHERE id=?");
        $s->execute([$id]);
        $p = $s->fetch();
        if (!$p) out(['error' => 'Proyek tidak ditemukan.'], 404);
        $p['version'] = (int)$p['version'];
        $p['content'] = json_decode($p['content_json'], true) ?? [];
        unset($p['content_json']);
        out(['project' => $p]);
    }

    if ($action === 'project-save' && $method === 'POST') {
        $u = needRole(['admin', 'editor']);
        $d = body();
        $id = (int)($d['id'] ?? 0);
        $content = $d['content'] ?? null;
        $name = mb_substr(trim((string)($d['name'] ?? '')), 0, 180);
        $description = mb_substr(trim((string)($d['description'] ?? '')), 0, 2000);
        $folder = mb_substr(trim((string)($d['folder'] ?? '')), 0, 120);
        $tags = mb_substr(trim((string)($d['tags'] ?? '')), 0, 255);
        $force = !empty($d['force']);
        $expectedVersion = (int)($d['expected_version'] ?? 0);
        $expectedUpdatedAt = trim((string)($d['expected_updated_at'] ?? ''));
        $createSnapshot = !empty($d['create_snapshot']);
        $snapshotLabel = mb_substr(trim((string)($d['snapshot_label'] ?? '')), 0, 180);

        if ($name === '') out(['error' => 'Nama proyek wajib diisi.'], 422);
        if (!is_array($content) || !isset($content['nodes'], $content['links']) || !is_array($content['nodes']) || !is_array($content['links'])) {
            out(['error' => 'Data topologi tidak valid.'], 422);
        }
        if (count($content['nodes']) > 2000) out(['error' => 'Jumlah perangkat melebihi batas 2.000.'], 422);
        if (count($content['links']) > 4000) out(['error' => 'Jumlah koneksi melebihi batas 4.000.'], 422);
        if (isset($content['zones']) && is_array($content['zones']) && count($content['zones']) > 500) {
            out(['error' => 'Jumlah area melebihi batas 500.'], 422);
        }

        $json = json_encode($content, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($json === false) out(['error' => 'Gagal menyandikan data topologi.'], 422);
        if (strlen($json) > 8 * 1024 * 1024) out(['error' => 'Data proyek melebihi batas 8 MB.'], 413);

        $pdo->beginTransaction();
        try {
            if ($id > 0) {
                $didUpdate = false;
                if (!$force && $expectedVersion > 0) {
                    $s = $pdo->prepare('UPDATE projects SET name=?, description=?, folder=?, tags=?, content_json=?, version=version+1, updated_by=? WHERE id=? AND version=?');
                    $s->execute([$name, $description, $folder, $tags, $json, $u['id'], $id, $expectedVersion]);
                    $didUpdate = $s->rowCount() > 0;
                } elseif (!$force && $expectedVersion === 0 && $expectedUpdatedAt !== '') {
                    $check = $pdo->prepare("SELECT id, version, DATE_FORMAT(updated_at, '%Y-%m-%dT%H:%i:%sZ') AS updated_at FROM projects WHERE id=? FOR UPDATE");
                    $check->execute([$id]);
                    $curr = $check->fetch();
                    if (!$curr) {
                        $pdo->rollBack();
                        out(['error' => 'Proyek tidak ditemukan.'], 404);
                    }
                    if ($curr['updated_at'] === $expectedUpdatedAt) {
                        $s = $pdo->prepare('UPDATE projects SET name=?, description=?, folder=?, tags=?, content_json=?, version=version+1, updated_by=? WHERE id=?');
                        $s->execute([$name, $description, $folder, $tags, $json, $u['id'], $id]);
                        $didUpdate = true;
                    }
                } else {
                    $s = $pdo->prepare('UPDATE projects SET name=?, description=?, folder=?, tags=?, content_json=?, version=version+1, updated_by=? WHERE id=?');
                    $s->execute([$name, $description, $folder, $tags, $json, $u['id'], $id]);
                    if ($s->rowCount() === 0) {
                        $exists = $pdo->prepare('SELECT id FROM projects WHERE id=?');
                        $exists->execute([$id]);
                        if (!$exists->fetch()) {
                            $pdo->rollBack();
                            out(['error' => 'Proyek tidak ditemukan.'], 404);
                        }
                    }
                    $didUpdate = true;
                }

                if (!$didUpdate) {
                    $check = $pdo->prepare("SELECT p.id, p.version, DATE_FORMAT(p.updated_at, '%Y-%m-%dT%H:%i:%sZ') AS updated_at, u.display_name AS updated_by FROM projects p LEFT JOIN users u ON u.id=p.updated_by WHERE p.id=?");
                    $check->execute([$id]);
                    $curr = $check->fetch();
                    $pdo->rollBack();
                    if (!$curr) out(['error' => 'Proyek tidak ditemukan.'], 404);
                    out([
                        'error' => 'Proyek telah diubah oleh ' . ($curr['updated_by'] ?: 'pengguna lain') . ' di server (versi v' . $curr['version'] . ').',
                        'conflict' => true,
                        'server_version' => (int)$curr['version'],
                        'server_updated_at' => $curr['updated_at'],
                        'server_updated_by' => $curr['updated_by'],
                    ], 409);
                }

                $freshQ = $pdo->prepare("SELECT version, DATE_FORMAT(updated_at, '%Y-%m-%dT%H:%i:%sZ') AS updated_at FROM projects WHERE id=?");
                $freshQ->execute([$id]);
                $fresh = $freshQ->fetch();
                $newVersion = (int)$fresh['version'];
                $updatedAt = (string)$fresh['updated_at'];

                // Auto snapshot if requested or none exists or latest snapshot >= 5 minutes old
                $lastSnapQ = $pdo->prepare('SELECT TIMESTAMPDIFF(SECOND, created_at, UTC_TIMESTAMP()) AS age_sec FROM project_versions WHERE project_id=? ORDER BY id DESC LIMIT 1');
                $lastSnapQ->execute([$id]);
                $lastAge = $lastSnapQ->fetchColumn();
                if ($createSnapshot || $lastAge === false || (int)$lastAge >= 300) {
                    createProjectSnapshot($pdo, $id, $newVersion, $snapshotLabel, $json, (int)$u['id']);
                    if ($snapshotLabel === '') {
                        pruneAutoSnapshots($pdo, $id, 50);
                    }
                }
                audit($pdo, (int)$u['id'], $createSnapshot ? 'snapshot' : 'update', 'project', $id, ['name' => $name, 'version' => $newVersion]);
            } else {
                $s = $pdo->prepare('INSERT INTO projects(name, description, folder, tags, content_json, version, created_by, updated_by) VALUES(?,?,?,?,?,1,?,?)');
                $s->execute([$name, $description, $folder, $tags, $json, $u['id'], $u['id']]);
                $id = (int)$pdo->lastInsertId();
                $freshQ = $pdo->prepare("SELECT version, DATE_FORMAT(updated_at, '%Y-%m-%dT%H:%i:%sZ') AS updated_at FROM projects WHERE id=?");
                $freshQ->execute([$id]);
                $fresh = $freshQ->fetch();
                $newVersion = (int)$fresh['version'];
                $updatedAt = (string)$fresh['updated_at'];

                createProjectSnapshot($pdo, $id, $newVersion, $snapshotLabel ?: 'Versi awal', $json, (int)$u['id']);
                audit($pdo, (int)$u['id'], 'create', 'project', $id, ['name' => $name, 'version' => $newVersion]);
            }
            $pdo->commit();
            out([
                'ok' => true,
                'id' => $id,
                'name' => $name,
                'description' => $description,
                'folder' => $folder,
                'tags' => $tags,
                'version' => $newVersion,
                'updated_at' => $updatedAt,
            ]);
        } catch (Throwable $txErr) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $txErr;
        }
    }

    if ($action === 'project-delete' && $method === 'POST') {
        $u = needRole(['admin']);
        $id = (int)(body()['id'] ?? 0);
        $s = $pdo->prepare('DELETE FROM projects WHERE id=?');
        $s->execute([$id]);
        if (!$s->rowCount()) out(['error' => 'Proyek tidak ditemukan.'], 404);
        audit($pdo, (int)$u['id'], 'delete', 'project', $id);
        out(['ok' => true]);
    }

    if ($action === 'project-versions' && $method === 'GET') {
        needLogin();
        $pid = (int)($_GET['id'] ?? 0);
        $chk = $pdo->prepare('SELECT id FROM projects WHERE id=?');
        $chk->execute([$pid]);
        if (!$chk->fetch()) out(['error' => 'Proyek tidak ditemukan.'], 404);

        $s = $pdo->prepare("SELECT pv.id, pv.project_id, pv.version_num, pv.label,
                                   DATE_FORMAT(pv.created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at,
                                   u.display_name AS created_by_name
                            FROM project_versions pv
                            LEFT JOIN users u ON u.id=pv.created_by
                            WHERE pv.project_id=?
                            ORDER BY pv.version_num DESC, pv.id DESC
                            LIMIT 100");
        $s->execute([$pid]);
        $rows = $s->fetchAll();
        foreach ($rows as &$r) {
            $r['id'] = (int)$r['id'];
            $r['project_id'] = (int)$r['project_id'];
            $r['version_num'] = (int)$r['version_num'];
        }
        out(['versions' => $rows]);
    }

    if ($action === 'project-version' && $method === 'GET') {
        needLogin();
        $vid = (int)($_GET['id'] ?? 0);
        $s = $pdo->prepare("SELECT pv.id, pv.project_id, pv.version_num, pv.label, pv.content_json,
                                   DATE_FORMAT(pv.created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at,
                                   u.display_name AS created_by_name
                            FROM project_versions pv
                            LEFT JOIN users u ON u.id=pv.created_by
                            WHERE pv.id=?");
        $s->execute([$vid]);
        $v = $s->fetch();
        if (!$v) out(['error' => 'Versi tidak ditemukan.'], 404);
        $v['id'] = (int)$v['id'];
        $v['project_id'] = (int)$v['project_id'];
        $v['version_num'] = (int)$v['version_num'];
        $v['content'] = json_decode($v['content_json'], true) ?? [];
        unset($v['content_json']);
        out(['version' => $v]);
    }

    if ($action === 'project-restore' && $method === 'POST') {
        $u = needRole(['admin', 'editor']);
        $d = body();
        $pid = (int)($d['project_id'] ?? 0);
        $vid = (int)($d['version_id'] ?? 0);
        if ($pid <= 0 || $vid <= 0) out(['error' => 'Parameter project_id dan version_id wajib valid.'], 422);

        $pdo->beginTransaction();
        try {
            $pq = $pdo->prepare('SELECT id, name, description, folder, tags, content_json, version FROM projects WHERE id=? FOR UPDATE');
            $pq->execute([$pid]);
            $proj = $pq->fetch();
            if (!$proj) {
                $pdo->rollBack();
                out(['error' => 'Proyek tidak ditemukan.'], 404);
            }
            $vq = $pdo->prepare('SELECT id, version_num, label, content_json FROM project_versions WHERE id=? AND project_id=?');
            $vq->execute([$vid, $pid]);
            $ver = $vq->fetch();
            if (!$ver) {
                $pdo->rollBack();
                out(['error' => 'Versi proyek tidak ditemukan.'], 404);
            }

            // Safety backup before restoring
            createProjectSnapshot($pdo, $pid, (int)$proj['version'], 'Auto-backup sebelum restore v' . $ver['version_num'], (string)$proj['content_json'], (int)$u['id']);

            $up = $pdo->prepare('UPDATE projects SET content_json=?, version=version+1, updated_by=? WHERE id=?');
            $up->execute([$ver['content_json'], $u['id'], $pid]);

            $freshQ = $pdo->prepare("SELECT version, DATE_FORMAT(updated_at, '%Y-%m-%dT%H:%i:%sZ') AS updated_at FROM projects WHERE id=?");
            $freshQ->execute([$pid]);
            $fresh = $freshQ->fetch();
            $newVersion = (int)$fresh['version'];

            createProjectSnapshot($pdo, $pid, $newVersion, 'Dipulihkan dari v' . $ver['version_num'], (string)$ver['content_json'], (int)$u['id']);
            audit($pdo, (int)$u['id'], 'restore', 'project', $pid, ['from_version' => (int)$ver['version_num'], 'to_version' => $newVersion]);
            $pdo->commit();

            out([
                'ok' => true,
                'id' => $pid,
                'name' => $proj['name'],
                'description' => $proj['description'],
                'folder' => $proj['folder'],
                'tags' => $proj['tags'],
                'version' => $newVersion,
                'updated_at' => (string)$fresh['updated_at'],
                'content' => json_decode((string)$ver['content_json'], true) ?? [],
            ]);
        } catch (Throwable $txErr) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $txErr;
        }
    }

    if ($action === 'project-presence' && $method === 'POST') {
        $u = needLogin();
        $d = body();
        $pid = (int)($d['project_id'] ?? 0);
        $isEditing = !empty($d['is_editing']) ? 1 : 0;
        if ($pid <= 0) out(['active' => []]);

        $chk = $pdo->prepare('SELECT id FROM projects WHERE id=?');
        $chk->execute([$pid]);
        if (!$chk->fetch()) out(['active' => []]);

        $pdo->exec('DELETE FROM project_presence WHERE last_seen < NOW() - INTERVAL 90 SECOND');
        $up = $pdo->prepare('INSERT INTO project_presence(project_id, user_id, is_editing, last_seen) VALUES(?,?,?,NOW()) ON DUPLICATE KEY UPDATE is_editing=VALUES(is_editing), last_seen=NOW()');
        $up->execute([$pid, (int)$u['id'], $isEditing]);

        $s = $pdo->prepare("SELECT pp.user_id, u.display_name, u.role, pp.is_editing, DATE_FORMAT(pp.last_seen, '%Y-%m-%dT%H:%i:%sZ') AS last_seen
                            FROM project_presence pp
                            JOIN users u ON u.id=pp.user_id
                            WHERE pp.project_id=? AND pp.user_id<>? AND pp.last_seen >= NOW() - INTERVAL 90 SECOND
                            ORDER BY pp.last_seen DESC");
        $s->execute([$pid, (int)$u['id']]);
        $active = $s->fetchAll();
        foreach ($active as &$row) {
            $row['user_id'] = (int)$row['user_id'];
            $row['is_editing'] = (bool)$row['is_editing'];
        }
        out(['active' => $active]);
    }

    if ($action === 'users' && $method === 'GET') {
        needRole(['admin']);
        $rows = $pdo->query("SELECT id, username, display_name, role, is_active, DATE_FORMAT(created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at FROM users ORDER BY id")->fetchAll();
        out(['users' => $rows]);
    }

    if ($action === 'user-create' && $method === 'POST') {
        $u = needRole(['admin']);
        $d = body();
        $username = trim((string)($d['username'] ?? ''));
        $display = trim((string)($d['display_name'] ?? ''));
        $password = (string)($d['password'] ?? '');
        $role = (string)($d['role'] ?? 'viewer');
        if (!preg_match('/^[a-zA-Z0-9_.-]{3,80}$/', $username)) out(['error' => 'Format username tidak valid.'], 422);
        if ($display === '') out(['error' => 'Nama tampilan wajib diisi.'], 422);
        if (mb_strlen($password) < 12) out(['error' => 'Password minimal 12 karakter.'], 422);
        if (!in_array($role, ['admin', 'editor', 'viewer'], true)) out(['error' => 'Role tidak valid.'], 422);
        try {
            $s = $pdo->prepare('INSERT INTO users(username, password_hash, display_name, role) VALUES(?,?,?,?)');
            $s->execute([$username, password_hash($password, PASSWORD_DEFAULT), $display, $role]);
            $id = (int)$pdo->lastInsertId();
            audit($pdo, (int)$u['id'], 'create', 'user', $id, ['username' => $username, 'role' => $role]);
            out(['ok' => true, 'id' => $id]);
        } catch (PDOException $e) {
            if ($e->getCode() === '23000') out(['error' => 'Username sudah digunakan.'], 409);
            throw $e;
        }
    }

    if ($action === 'user-update' && $method === 'POST') {
        $u = needRole(['admin']);
        $d = body();
        $id = (int)($d['id'] ?? 0);
        $role = (string)($d['role'] ?? 'viewer');
        $active = (int)!!($d['is_active'] ?? 0);
        if (!in_array($role, ['admin', 'editor', 'viewer'], true)) out(['error' => 'Role tidak valid.'], 422);
        if ($id === (int)$u['id'] && (!$active || $role !== 'admin')) {
            out(['error' => 'Anda tidak dapat menonaktifkan atau menurunkan role akun sendiri.'], 422);
        }
        $s = $pdo->prepare('UPDATE users SET role=?, is_active=? WHERE id=?');
        $s->execute([$role, $active, $id]);
        if (!$s->rowCount()) {
            $q = $pdo->prepare('SELECT id FROM users WHERE id=?');
            $q->execute([$id]);
            if (!$q->fetch()) out(['error' => 'Pengguna tidak ditemukan.'], 404);
        }
        audit($pdo, (int)$u['id'], 'update', 'user', $id, ['role' => $role, 'is_active' => $active]);
        out(['ok' => true]);
    }

    if ($action === 'user-password' && $method === 'POST') {
        $u = needRole(['admin']);
        $d = body();
        $id = (int)($d['id'] ?? 0);
        $password = (string)($d['password'] ?? '');
        if (mb_strlen($password) < 12) out(['error' => 'Password minimal 12 karakter.'], 422);
        $chk = $pdo->prepare('SELECT id FROM users WHERE id=?');
        $chk->execute([$id]);
        if (!$chk->fetch()) out(['error' => 'Pengguna tidak ditemukan.'], 404);
        $s = $pdo->prepare('UPDATE users SET password_hash=? WHERE id=?');
        $s->execute([password_hash($password, PASSWORD_DEFAULT), $id]);
        audit($pdo, (int)$u['id'], 'reset_password', 'user', $id);
        out(['ok' => true]);
    }

    if ($action === 'audits' && $method === 'GET') {
        needRole(['admin']);
        $page = max(1, (int)($_GET['page'] ?? 1));
        $limit = max(1, min(100, (int)($_GET['limit'] ?? 50)));
        $offset = ($page - 1) * $limit;

        $where = [];
        $params = [];
        $filterAction = trim((string)($_GET['filter_action'] ?? ''));
        $entityType = trim((string)($_GET['entity_type'] ?? ''));
        $userId = (int)($_GET['user_id'] ?? 0);
        if ($filterAction !== '') { $where[] = 'a.action = ?'; $params[] = $filterAction; }
        if ($entityType !== '') { $where[] = 'a.entity_type = ?'; $params[] = $entityType; }
        if ($userId > 0) { $where[] = 'a.user_id = ?'; $params[] = $userId; }
        $whereSql = $where ? ('WHERE ' . implode(' AND ', $where)) : '';

        $cntQ = $pdo->prepare("SELECT COUNT(*) FROM audit_logs a {$whereSql}");
        $cntQ->execute($params);
        $total = (int)$cntQ->fetchColumn();

        $s = $pdo->prepare("SELECT a.id, a.user_id, u.display_name, a.action, a.entity_type, a.entity_id, a.details_json, a.ip_address,
                                   DATE_FORMAT(a.created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at
                            FROM audit_logs a
                            LEFT JOIN users u ON u.id=a.user_id
                            {$whereSql}
                            ORDER BY a.id DESC
                            LIMIT ? OFFSET ?");
        $idx = 1;
        foreach ($params as $val) {
            $s->bindValue($idx++, $val, is_int($val) ? PDO::PARAM_INT : PDO::PARAM_STR);
        }
        $s->bindValue($idx++, $limit, PDO::PARAM_INT);
        $s->bindValue($idx++, $offset, PDO::PARAM_INT);
        $s->execute();
        out(['total' => $total, 'page' => $page, 'limit' => $limit, 'audits' => $s->fetchAll()]);
    }

    if ($action === 'audits-prune' && $method === 'POST') {
        $u = needRole(['admin']);
        $d = body();
        $days = max(30, min(3650, (int)($d['days'] ?? 180)));
        $stmt = $pdo->prepare('DELETE FROM audit_logs WHERE created_at < NOW() - INTERVAL ? DAY');
        $stmt->bindValue(1, $days, PDO::PARAM_INT);
        $stmt->execute();
        $deleted = $stmt->rowCount();
        audit($pdo, (int)$u['id'], 'prune_audits', 'audit_logs', null, ['days' => $days, 'deleted' => $deleted]);
        out(['ok' => true, 'deleted' => $deleted, 'days' => $days]);
    }

    out(['error' => 'Endpoint tidak ditemukan.'], 404);
} catch (Throwable $e) {
    error_log('[NetCanvas] ' . $e->getMessage());
    out(['error' => 'Terjadi kesalahan server. Periksa log PHP untuk detail.'], 500);
}
