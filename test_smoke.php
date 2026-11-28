<?php
declare(strict_types=1);

echo "== NetCanvas v2.0 Smoke Test ==\n";

$configPath = null;
foreach ([getenv('NETPRO_CONFIG') ?: '', dirname(__DIR__) . '/netpro-config.php', __DIR__ . '/config.php'] as $p) {
    if ($p && file_exists($p)) { $configPath = $p; break; }
}
assert($configPath !== null, 'config.php must exist');
$config = require $configPath;
echo "[OK] config.php loaded ($configPath)\n";

$dsn = 'mysql:host=' . $config['db_host'] . ';port=' . $config['db_port'] . ';dbname=' . $config['db_name'] . ';charset=utf8mb4';
$pdo = new PDO($dsn, $config['db_user'], $config['db_pass'], [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES => false,
]);
$pdo->exec("SET time_zone = '+00:00'");
echo "[OK] PDO connection established (emulate_prepares = false, UTC)\n";

$tables = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
foreach (['users', 'projects', 'project_versions', 'project_presence', 'audit_logs', 'login_attempts'] as $t) {
    assert(in_array($t, $tables, true), "Table $t must exist");
}
echo "[OK] All 6 tables verified\n";

$projCols = $pdo->query('SHOW COLUMNS FROM projects')->fetchAll(PDO::FETCH_COLUMN);
foreach (['version', 'folder', 'tags'] as $col) {
    assert(in_array($col, $projCols, true), "projects.$col must exist");
}
echo "[OK] projects v2 columns verified\n";

$dbUtc = $pdo->query("SELECT DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ')")->fetchColumn();
assert(!empty($dbUtc), 'UTC formatting operational');
echo "[OK] UTC date formatting: $dbUtc\n";

echo "ALL SMOKE TESTS PASSED.\n";
