<?php
declare(strict_types=1);

$root = dirname(__DIR__);
echo "== NetCanvas v2.0 HTTP API Integration Tests ==\n";

$configPath = null;
foreach ([getenv('NETPRO_CONFIG') ?: '', dirname($root) . '/netpro-config.php', $root . '/config.php'] as $p) {
    if ($p && file_exists($p)) { $configPath = $p; break; }
}
if (!$configPath) {
    fwrite(STDERR, "config.php tidak ditemukan.\n");
    exit(1);
}
$config = require $configPath;
$dsn = 'mysql:host=' . $config['db_host'] . ';port=' . $config['db_port'] . ';dbname=' . $config['db_name'] . ';charset=utf8mb4';
$pdo = new PDO($dsn, $config['db_user'], $config['db_pass'], [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES => false,
]);
$pdo->exec("SET time_zone = '+00:00'");

// Pick free ephemeral port
$sock = stream_socket_server('tcp://127.0.0.1:0', $errno, $errstr);
assert($sock !== false, "Could not bind ephemeral port: $errstr");
$addr = stream_socket_get_name($sock, false);
fclose($sock);
[, $port] = explode(':', $addr);
$baseUrl = "http://127.0.0.1:{$port}/api.php";

$cmd = '"' . PHP_BINARY . '" -S 127.0.0.1:' . $port . ' -t ' . escapeshellarg($root);
$nullDev = DIRECTORY_SEPARATOR === '\\' ? 'NUL' : '/dev/null';
$descriptors = [0 => ['pipe', 'r'], 1 => ['file', $nullDev, 'w'], 2 => ['file', $nullDev, 'w']];
$proc = proc_open($cmd, $descriptors, $pipes, $root);
assert(is_resource($proc), 'Failed to start PHP built-in server');

$cookieJar = [];
$httpCall = static function (string $action, string $method = 'GET', ?array $body = null, array $extraHeaders = []) use ($baseUrl, &$cookieJar): array {
    $headers = ['Accept: application/json', 'Connection: close'];
    if ($cookieJar) {
        $pairs = [];
        foreach ($cookieJar as $k => $v) $pairs[] = "{$k}={$v}";
        $headers[] = 'Cookie: ' . implode('; ', $pairs);
    }
    $httpOpts = [
        'method' => $method,
        'ignore_errors' => true,
        'timeout' => 10,
    ];
    if ($body !== null) {
        $headers[] = 'Content-Type: application/json';
        $httpOpts['content'] = json_encode($body, JSON_UNESCAPED_UNICODE);
    }
    foreach ($extraHeaders as $hk => $hv) {
        $headers[] = "{$hk}: {$hv}";
    }
    $httpOpts['header'] = implode("\r\n", $headers) . "\r\n";
    $ctx = stream_context_create(['http' => $httpOpts]);
    $raw = @file_get_contents($baseUrl . '?action=' . $action, false, $ctx);
    $respHeaders = $http_response_header ?? [];
    $status = 0;
    foreach ($respHeaders as $h) {
        if (preg_match('#^HTTP/\S+\s+(\d{3})#', $h, $m)) {
            $status = (int)$m[1];
        } elseif (stripos($h, 'Set-Cookie:') === 0) {
            if (preg_match('/^Set-Cookie:\s*([^=]+)=([^;]*)/i', $h, $cm)) {
                if ($cm[2] === '' || stripos($h, 'Max-Age=0') !== false) unset($cookieJar[$cm[1]]);
                else $cookieJar[$cm[1]] = $cm[2];
            }
        }
    }
    return ['status' => $status, 'body' => json_decode($raw ?: '{}', true) ?? [], 'raw' => $raw];
};

$suffix = bin2hex(random_bytes(4));
$adminUser = "__netpro_test_adm_{$suffix}";
$viewerUser = "__netpro_test_vwr_{$suffix}";
$rateUser = "__netpro_test_rl_{$suffix}";
$pass1 = 'TestPassword!1234';
$pass2 = 'NewTestPassword!5678';
$createdUserIds = [];
$createdProjectId = 0;

try {
    // Wait until server is ready
    $ready = false;
    for ($i = 0; $i < 30; $i++) {
        usleep(100000);
        $probe = @$httpCall('me');
        if ($probe['status'] === 200) { $ready = true; break; }
    }
    assert($ready, 'Temporary PHP server did not become ready');

    // Seed ephemeral users
    $insU = $pdo->prepare('INSERT INTO users(username, password_hash, display_name, role, is_active) VALUES(?,?,?,?,1)');
    $insU->execute([$adminUser, password_hash($pass1, PASSWORD_DEFAULT), 'Test Admin', 'admin']);
    $createdUserIds[] = (int)$pdo->lastInsertId();
    $insU->execute([$viewerUser, password_hash($pass1, PASSWORD_DEFAULT), 'Test Viewer', 'viewer']);
    $createdUserIds[] = (int)$pdo->lastInsertId();

    $passed = 0;
    $check = static function (string $name, bool $cond, string $detail = '') use (&$passed): void {
        assert($cond, "FAILED [$name]: $detail");
        $passed++;
        echo "[PASS] $name\n";
    };

    // 1. Unauthenticated me
    $r = $httpCall('me');
    $check('GET me unauthenticated -> 200 user:null', $r['status'] === 200 && $r['body']['user'] === null);

    // 2. Rate limit (5 wrong attempts -> 401, 6th -> 429)
    for ($k = 0; $k < 5; $k++) {
        $rl = $httpCall('login', 'POST', ['username' => $rateUser, 'password' => 'WrongPass123!']);
        assert($rl['status'] === 401, "Expected 401 on attempt $k, got {$rl['status']}");
    }
    $rl6 = $httpCall('login', 'POST', ['username' => $rateUser, 'password' => 'WrongPass123!']);
    $check('POST login rate limit 6th attempt -> 429', $rl6['status'] === 429, "Got {$rl6['status']}");

    // 3. Valid admin login
    $login = $httpCall('login', 'POST', ['username' => $adminUser, 'password' => $pass1]);
    $csrf = (string)($login['body']['csrf'] ?? '');
    $check('POST login valid admin -> 200 + CSRF', $login['status'] === 200 && strlen($csrf) === 64);

    // 4. CSRF rejection on POST without token
    $noCsrf = $httpCall('project-save', 'POST', ['id' => 0, 'name' => 'NoCSRF', 'content' => ['nodes' => [], 'links' => []]]);
    $check('POST without X-CSRF-Token -> 419', $noCsrf['status'] === 419, "Got {$noCsrf['status']}");

    // 5. Create project
    $create = $httpCall('project-save', 'POST', [
        'id' => 0,
        'name' => 'API Integration Test',
        'description' => 'Testing v2',
        'folder' => 'QA',
        'tags' => 'test,api',
        'content' => [
            'format' => 'NetCanvas',
            'version' => 2,
            'nodes' => [['id' => 'n1', 'kind' => 'router', 'title' => 'R1', 'x' => 100, 'y' => 100]],
            'links' => [],
            'zones' => [],
            'strokes' => [['d' => 'M 0 0 L 10 10', 'color' => '#38bdf8', 'width' => 5]],
        ],
    ], ['X-CSRF-Token' => $csrf]);
    $createdProjectId = (int)($create['body']['id'] ?? 0);
    $check('POST project-save create -> 200 v1', $create['status'] === 200 && $createdProjectId > 0 && ($create['body']['version'] ?? 0) === 1);

    // 6. Optimistic lock update (v1 -> v2)
    $upd = $httpCall('project-save', 'POST', [
        'id' => $createdProjectId,
        'name' => 'API Integration Test Updated',
        'description' => 'Updated desc',
        'folder' => 'QA',
        'tags' => 'test,api,v2',
        'expected_version' => 1,
        'create_snapshot' => true,
        'snapshot_label' => 'Before conflict test',
        'content' => [
            'format' => 'NetCanvas',
            'version' => 2,
            'nodes' => [
                ['id' => 'n1', 'kind' => 'router', 'title' => 'R1', 'x' => 100, 'y' => 100],
                ['id' => 'n2', 'kind' => 'switch', 'title' => 'SW1', 'x' => 300, 'y' => 100],
            ],
            'links' => [['id' => 'l1', 'from' => 'n1', 'to' => 'n2', 'media' => 'fiber-sm', 'speed' => '10G']],
            'zones' => [],
            'strokes' => [],
        ],
    ], ['X-CSRF-Token' => $csrf]);
    $check('POST project-save optimistic lock v1->v2 -> 200', $upd['status'] === 200 && ($upd['body']['version'] ?? 0) === 2);

    // 7. Stale expected_version -> 409 Conflict
    $stale = $httpCall('project-save', 'POST', [
        'id' => $createdProjectId,
        'name' => 'Stale Save',
        'expected_version' => 1,
        'content' => ['nodes' => [], 'links' => []],
    ], ['X-CSRF-Token' => $csrf]);
    $check('POST project-save stale version -> 409 Conflict', $stale['status'] === 409 && ($stale['body']['server_version'] ?? 0) === 2);

    // 8. List versions & Restore v1 -> v3
    $vers = $httpCall("project-versions&id={$createdProjectId}");
    $v1Id = 0;
    foreach ($vers['body']['versions'] ?? [] as $v) {
        if ((int)$v['version_num'] === 1) { $v1Id = (int)$v['id']; break; }
    }
    $restore = $httpCall('project-restore', 'POST', ['project_id' => $createdProjectId, 'version_id' => $v1Id], ['X-CSRF-Token' => $csrf]);
    $check('GET project-versions + POST project-restore -> 200 v3', $vers['status'] === 200 && $v1Id > 0 && $restore['status'] === 200 && ($restore['body']['version'] ?? 0) === 3);

    // 9. Presence & Audits
    $pres = $httpCall('project-presence', 'POST', ['project_id' => $createdProjectId, 'is_editing' => true], ['X-CSRF-Token' => $csrf]);
    $aud = $httpCall('audits&page=1&limit=10');
    $check('POST project-presence + GET audits -> 200', $pres['status'] === 200 && $aud['status'] === 200 && isset($aud['body']['audits']));

    // 10. Self-service password change & rotated CSRF
    $cp = $httpCall('change-password', 'POST', ['current_password' => $pass1, 'new_password' => $pass2], ['X-CSRF-Token' => $csrf]);
    $newCsrf = (string)($cp['body']['csrf'] ?? '');
    $check('POST change-password -> 200 + rotated CSRF', $cp['status'] === 200 && strlen($newCsrf) === 64 && $newCsrf !== $csrf);
    $csrf = $newCsrf;

    // 11. Logout admin, login viewer & verify RBAC 403
    $httpCall('logout', 'POST', [], ['X-CSRF-Token' => $csrf]);
    $vLogin = $httpCall('login', 'POST', ['username' => $viewerUser, 'password' => $pass1]);
    $vCsrf = (string)($vLogin['body']['csrf'] ?? '');
    $vRead = $httpCall("project&id={$createdProjectId}");
    $vWrite = $httpCall('project-save', 'POST', ['id' => $createdProjectId, 'name' => 'Hack', 'content' => ['nodes' => [], 'links' => []]], ['X-CSRF-Token' => $vCsrf]);
    $vAud = $httpCall('audits');
    $check('Viewer RBAC: GET project 200, POST save 403, GET audits 403', $vRead['status'] === 200 && $vWrite['status'] === 403 && $vAud['status'] === 403, "read={$vRead['status']}, write={$vWrite['status']}, aud={$vAud['status']}");
    $httpCall('logout', 'POST', [], ['X-CSRF-Token' => $vCsrf]);

    // 12. Re-login admin with new password & delete test project
    $reLogin = $httpCall('login', 'POST', ['username' => $adminUser, 'password' => $pass2]);
    $reCsrf = (string)($reLogin['body']['csrf'] ?? '');
    $del = $httpCall('project-delete', 'POST', ['id' => $createdProjectId], ['X-CSRF-Token' => $reCsrf]);
    $check('Re-login with new password + POST project-delete -> 200', $reLogin['status'] === 200 && $del['status'] === 200);
    $createdProjectId = 0;

    echo "\nALL {$passed} HTTP API INTEGRATION TESTS PASSED.\n";
} finally {
    // Cleanup ephemeral DB rows
    if ($createdProjectId > 0) {
        $pdo->prepare('DELETE FROM projects WHERE id=?')->execute([$createdProjectId]);
    }
    $pdo->prepare('DELETE FROM login_attempts WHERE username IN (?, ?, ?)')->execute([$adminUser, $viewerUser, $rateUser]);
    $pdo->prepare('DELETE FROM audit_logs WHERE details_json LIKE ?')->execute(['%' . $suffix . '%']);
    if ($createdUserIds) {
        $ph = implode(',', array_fill(0, count($createdUserIds), '?'));
        $pdo->prepare("DELETE FROM audit_logs WHERE user_id IN ($ph)")->execute($createdUserIds);
        $pdo->prepare("DELETE FROM users WHERE id IN ($ph)")->execute($createdUserIds);
    }
    foreach ($pipes as $p) @fclose($p);
    @proc_terminate($proc);
    @proc_close($proc);
}
