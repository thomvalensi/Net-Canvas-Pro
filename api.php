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

// A-04: HTTPS enforcement & HSTS
$isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['SERVER_PORT'] ?? '') === '443');
if (!empty($config['force_https']) && !$isHttps && PHP_SAPI !== 'cli') {
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
    header('Location: https://' . $host . ($_SERVER['REQUEST_URI'] ?? '/'), true, 301);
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
    }
    return $pdo;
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
    $_SESSION['user'] = ['id' => (int)$fresh['id'], 'username' => $fresh['username'], 'display_name' => $fresh['display_name'], 'role' => $fresh['role']];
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
    if (!$token || !hash_equals($_SESSION['csrf'] ?? '', $token)) out(['error' => 'Token keamanan tidak valid. Muat ulang halaman dan coba lagi.'], 419);
}
function clientIp(): string { return substr($_SERVER['REMOTE_ADDR'] ?? '', 0, 45); }
function audit(PDO $pdo, ?int $uid, string $action, string $type, ?int $id, array $details = []): void {
    $s = $pdo->prepare('INSERT INTO audit_logs(user_id,action,entity_type,entity_id,details_json,ip_address) VALUES(?,?,?,?,?,?)');
    $s->execute([$uid, $action, $type, $id, json_encode($details, JSON_UNESCAPED_UNICODE), clientIp()]);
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

        // A-03: Rate limit 5 kegagalan per 10 menit
        $pdo->exec('DELETE FROM login_attempts WHERE attempted_at < NOW() - INTERVAL 1 HOUR');
        $cnt = $pdo->prepare('SELECT COUNT(*) FROM login_attempts WHERE ip_address=? AND attempted_at >= NOW() - INTERVAL 10 MINUTE');
        $cnt->execute([$ip]);
        if ((int)$cnt->fetchColumn() >= 5) {
            out(['error' => 'Terlalu banyak percobaan login gagal. Coba lagi dalam 10 menit.'], 429);
        }

        $q = $pdo->prepare('SELECT id,username,password_hash,display_name,role,is_active FROM users WHERE username=? LIMIT 1');
        $q->execute([$name]);
        $u = $q->fetch();
        if (!$u || !$u['is_active'] || !password_verify($pass, $u['password_hash'])) {
            $pdo->prepare('INSERT INTO login_attempts(ip_address,username) VALUES(?,?)')->execute([$ip, substr($name, 0, 80)]);
            audit($pdo, null, 'login_failed', 'user', null, ['username' => $name]);
            usleep(250000);
            out(['error' => 'Username atau password tidak sesuai.'], 401);
        }

        $pdo->prepare('DELETE FROM login_attempts WHERE ip_address=?')->execute([$ip]);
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
        if ($u) audit($pdo, (int)$u['id'], 'logout', 'user', (int)$u['id']);
        $_SESSION = [];
        if (ini_get('session.use_cookies')) {
            $p = session_get_cookie_params();
            setcookie(session_name(), '', time() - 42000, $p['path'], $p['domain'] ?? '', $p['secure'], $p['httponly']);
        }
        session_destroy();
        out(['ok' => true]);
    }

    if ($action === 'projects' && $method === 'GET') {
        needLogin();
        $limit = max(1, min(200, (int)($_GET['limit'] ?? 100)));
        $offset = max(0, (int)($_GET['offset'] ?? 0));
        $s = $pdo->prepare("SELECT p.id, p.name, p.description, DATE_FORMAT(p.created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at, DATE_FORMAT(p.updated_at, '%Y-%m-%dT%H:%i:%sZ') AS updated_at, u.display_name AS updated_by FROM projects p LEFT JOIN users u ON u.id=p.updated_by ORDER BY p.updated_at DESC, p.id DESC LIMIT ? OFFSET ?");
        $s->bindValue(1, $limit, PDO::PARAM_INT);
        $s->bindValue(2, $offset, PDO::PARAM_INT);
        $s->execute();
        out(['projects' => $s->fetchAll()]);
    }

    if ($action === 'project' && $method === 'GET') {
        needLogin();
        $id = (int)($_GET['id'] ?? 0);
        $s = $pdo->prepare("SELECT id, name, description, content_json, DATE_FORMAT(created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at, DATE_FORMAT(updated_at, '%Y-%m-%dT%H:%i:%sZ') AS updated_at FROM projects WHERE id=?");
        $s->execute([$id]);
        $p = $s->fetch();
        if (!$p) out(['error' => 'Proyek tidak ditemukan.'], 404);
        $p['content'] = json_decode($p['content_json'], true) ?? [];
        unset($p['content_json']);
        out(['project' => $p]);
    }

    if ($action === 'project-save' && $method === 'POST') {
        $u = needRole(['admin', 'editor']);
        $d = body();
        $id = (int)($d['id'] ?? 0);
        $content = $d['content'] ?? null;
        $name = trim((string)($d['name'] ?? ''));
        $force = !empty($d['force']);
        $expectedUpdatedAt = trim((string)($d['expected_updated_at'] ?? ''));

        if ($name === '') out(['error' => 'Nama proyek wajib diisi.'], 422);
        if (!is_array($content) || !isset($content['nodes'], $content['links'])) out(['error' => 'Data topologi tidak valid.'], 422);
        if (count($content['nodes']) > 2000) out(['error' => 'Jumlah perangkat melebihi batas 2.000.'], 422);
        if (count($content['links']) > 4000) out(['error' => 'Jumlah koneksi melebihi batas 4.000.'], 422);
        if (isset($content['zones']) && is_array($content['zones']) && count($content['zones']) > 500) {
            out(['error' => 'Jumlah area melebihi batas 500.'], 422);
        }

        $json = json_encode($content, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if (strlen($json) > 8 * 1024 * 1024) out(['error' => 'Data proyek melebihi batas 8 MB.'], 413);

        if ($id > 0) {
            $check = $pdo->prepare("SELECT id, DATE_FORMAT(updated_at, '%Y-%m-%dT%H:%i:%sZ') AS updated_at, (SELECT display_name FROM users WHERE id=p.updated_by) AS updated_by FROM projects p WHERE id=?");
            $check->execute([$id]);
            $curr = $check->fetch();
            if (!$curr) out(['error' => 'Proyek tidak ditemukan.'], 404);
            if (!$force && $expectedUpdatedAt !== '' && $curr['updated_at'] !== $expectedUpdatedAt) {
                out([
                    'error' => 'Proyek telah diubah oleh ' . ($curr['updated_by'] ?: 'pengguna lain') . ' di server.',
                    'conflict' => true,
                    'server_updated_at' => $curr['updated_at'],
                    'server_updated_by' => $curr['updated_by'],
                ], 409);
            }
            $s = $pdo->prepare('UPDATE projects SET name=?, description=?, content_json=?, updated_by=? WHERE id=?');
            $s->execute([$name, trim((string)($d['description'] ?? '')), $json, $u['id'], $id]);
            audit($pdo, (int)$u['id'], 'update', 'project', $id, ['name' => $name]);
        } else {
            $s = $pdo->prepare('INSERT INTO projects(name, description, content_json, created_by, updated_by) VALUES(?,?,?,?,?)');
            $s->execute([$name, trim((string)($d['description'] ?? '')), $json, $u['id'], $u['id']]);
            $id = (int)$pdo->lastInsertId();
            audit($pdo, (int)$u['id'], 'create', 'project', $id, ['name' => $name]);
        }

        $fresh = $pdo->prepare("SELECT DATE_FORMAT(updated_at, '%Y-%m-%dT%H:%i:%sZ') FROM projects WHERE id=?");
        $fresh->execute([$id]);
        out(['ok' => true, 'id' => $id, 'name' => $name, 'updated_at' => (string)$fresh->fetchColumn()]);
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
        if (strlen($password) < 12) out(['error' => 'Password minimal 12 karakter.'], 422);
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
        if ($id === (int)$u['id'] && (!$active || $role !== 'admin')) out(['error' => 'Anda tidak dapat menonaktifkan atau menurunkan role akun sendiri.'], 422);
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
        if (strlen($password) < 12) out(['error' => 'Password minimal 12 karakter.'], 422);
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
        $pdo->exec('DELETE FROM audit_logs WHERE created_at < NOW() - INTERVAL 180 DAY');
        $page = max(1, (int)($_GET['page'] ?? 1));
        $limit = max(1, min(100, (int)($_GET['limit'] ?? 50)));
        $offset = ($page - 1) * $limit;
        $total = (int)$pdo->query('SELECT COUNT(*) FROM audit_logs')->fetchColumn();
        $s = $pdo->prepare("SELECT a.id, a.user_id, u.display_name, a.action, a.entity_type, a.entity_id, a.details_json, a.ip_address, DATE_FORMAT(a.created_at, '%Y-%m-%dT%H:%i:%sZ') AS created_at FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT ? OFFSET ?");
        $s->bindValue(1, $limit, PDO::PARAM_INT);
        $s->bindValue(2, $offset, PDO::PARAM_INT);
        $s->execute();
        out(['total' => $total, 'page' => $page, 'limit' => $limit, 'audits' => $s->fetchAll()]);
    }

    out(['error' => 'Endpoint tidak ditemukan.'], 404);
} catch (Throwable $e) {
    error_log('[NetCanvas] ' . $e->getMessage());
    out(['error' => 'Terjadi kesalahan server. Periksa log PHP untuk detail.'], 500);
}
