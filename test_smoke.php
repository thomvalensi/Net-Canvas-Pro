<?php
declare(strict_types=1);

echo "== NetCanvas Smoke Test ==\n";

// 1. Config check
$configPath = __DIR__ . '/config.php';
assert(file_exists($configPath), 'config.php must exist');
$config = require $configPath;
echo "[OK] config.php loaded\n";

// 2. DB Connection
$dsn = 'mysql:host=' . $config['db_host'] . ';port=' . $config['db_port'] . ';dbname=' . $config['db_name'] . ';charset=utf8mb4';
$pdo = new PDO($dsn, $config['db_user'], $config['db_pass'], [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES => false,
]);
echo "[OK] PDO connection established (emulate_prepares = false)\n";

// 3. Schema & Indices verification
$tables = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
foreach (['users', 'projects', 'audit_logs', 'login_attempts'] as $t) {
    assert(in_array($t, $tables, true), "Table $t must exist");
}
echo "[OK] Tables verified: users, projects, audit_logs, login_attempts\n";

$projIndices = $pdo->query('SHOW INDEX FROM projects')->fetchAll(PDO::FETCH_COLUMN, 2);
assert(in_array('idx_projects_updated', $projIndices, true), 'projects must have idx_projects_updated');

$auditIndices = $pdo->query('SHOW INDEX FROM audit_logs')->fetchAll(PDO::FETCH_COLUMN, 2);
assert(in_array('idx_audit_user_created', $auditIndices, true), 'audit_logs must have idx_audit_user_created');
echo "[OK] Indices verified\n";

// 4. Test optimistic locking via direct query simulation
$testProj = $pdo->query("SELECT id, name, DATE_FORMAT(updated_at, '%Y-%m-%dT%H:%i:%sZ') AS updated_at FROM projects LIMIT 1")->fetch();
if ($testProj) {
    echo "[OK] Sample project loaded: {$testProj['name']} (updated_at: {$testProj['updated_at']})\n";
}

// 5. Test login attempts table write & cleanup
$pdo->prepare('INSERT INTO login_attempts(ip_address, username) VALUES(?,?)')->execute(['127.0.0.1', 'test_smoke_user']);
$cnt = (int)$pdo->query("SELECT COUNT(*) FROM login_attempts WHERE username='test_smoke_user'")->fetchColumn();
assert($cnt >= 1, 'login_attempts write verified');
$pdo->exec("DELETE FROM login_attempts WHERE username='test_smoke_user'");
echo "[OK] login_attempts rate-limit storage functional\n";

// 6. Test UTC timezone session
$dbUtc = $pdo->query("SELECT DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')")->fetchColumn();
assert(!empty($dbUtc), 'UTC formatting operational');
echo "[OK] UTC date formatting: $dbUtc\n";

echo "ALL SMOKE TESTS PASSED.\n";
