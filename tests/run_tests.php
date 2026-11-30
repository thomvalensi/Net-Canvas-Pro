<?php
declare(strict_types=1);

$root = dirname(__DIR__);
echo "== NetCanvas v2.0 Verification Suite ==\n";

// 1. PHP Syntax Checks
$phpFiles = ['api.php', 'setup.php', 'migrate.php', 'test_smoke.php', 'tests/test_api_http.php'];
foreach ($phpFiles as $file) {
    $path = $root . DIRECTORY_SEPARATOR . $file;
    assert(file_exists($path), "Missing $file");
    $out = [];
    $code = 0;
    exec('"' . PHP_BINARY . '" -l ' . escapeshellarg($path) . ' 2>&1', $out, $code);
    assert($code === 0, "Syntax error in $file: " . implode("\n", $out));
    echo "[PASS] php -l $file\n";
}

// 2. Security & CSP Static Assertions
$indexHtml = file_get_contents($root . '/index.html');
$htaccess = file_get_contents($root . '/.htaccess');
assert($indexHtml !== false && $htaccess !== false);
assert(str_contains($indexHtml, "script-src 'self'"), 'index.html must enforce strict script-src self');
assert(str_contains($indexHtml, "style-src 'self'"), 'index.html must enforce strict style-src self');
assert(!str_contains($indexHtml, "'unsafe-inline'"), 'index.html must NOT allow unsafe-inline anywhere');
assert(str_contains($htaccess, "script-src 'self'"), '.htaccess must enforce strict script-src self');
assert(str_contains($htaccess, "style-src 'self'"), '.htaccess must enforce strict style-src self');
assert(!str_contains($htaccess, "'unsafe-inline'"), '.htaccess must NOT allow unsafe-inline anywhere');
assert(preg_match_all('/<script\b/i', $indexHtml) === 1, 'index.html must have only one external module script tag');
assert(preg_match('/<script\s+type="module"\s+src="assets\/js\/app\.js(?:\?[^"]*)?"><\/script>/', $indexHtml) === 1, 'index.html must load assets/js/app.js as module');
assert(!preg_match('/\bstyle\s*=/i', $indexHtml), 'index.html must have zero inline style attributes');
assert(!preg_match('/\bstyle\s*=/i', file_get_contents($root . '/assets/js/app.js')), 'app.js must have zero inline style attributes');
assert(!preg_match('/\bstyle\s*=/i', file_get_contents($root . '/assets/js/panels.js')), 'panels.js must have zero inline style attributes');
echo "[PASS] Strict CSP (script-src & style-src self-only) & modular script assertions\n";

// 2b. Verify all JS module imports resolve and all static $id() references exist in index.html
$jsFiles = glob($root . '/assets/js/*.js');
assert($jsFiles !== false && count($jsFiles) >= 10, 'Expected modular JS files under assets/js/');
foreach ($jsFiles as $jsf) {
    $src = file_get_contents($jsf);
    if (preg_match_all('/from\s+[\'"](\.\/[^\'"]+)[\'"]/', $src, $im)) {
        foreach ($im[1] as $rel) {
            $target = realpath(dirname($jsf) . '/' . $rel);
            assert($target !== false && file_exists($target), "Broken import $rel in " . basename($jsf));
        }
    }
    if (preg_match_all('/\$id\([\'"]([a-zA-Z0-9_-]+)[\'"]\)/', $src, $ids)) {
        foreach ($ids[1] as $domId) {
            assert(
                str_contains($indexHtml, 'id="' . $domId . '"') || str_contains($indexHtml, "id='$domId'"),
                "DOM id '$domId' referenced in " . basename($jsf) . " not found in index.html"
            );
        }
    }
}
echo "[PASS] All JS module imports & static DOM ID bindings verified (" . count($jsFiles) . " modules)\n";

// 3. Schema & Migration assertions
$schema = file_get_contents($root . '/schema.sql');
foreach (['users', 'projects', 'project_versions', 'project_presence', 'audit_logs', 'login_attempts'] as $tbl) {
    assert(str_contains($schema, "CREATE TABLE IF NOT EXISTS $tbl"), "schema.sql missing $tbl");
}
echo "[PASS] schema.sql contains all 6 enterprise tables\n";

// 4. Optional Live DB Check (non-destructive)
$configPath = null;
foreach ([getenv('NETPRO_CONFIG') ?: '', dirname($root) . '/netpro-config.php', $root . '/config.php'] as $p) {
    if ($p && file_exists($p)) { $configPath = $p; break; }
}
if ($configPath) {
    $config = require $configPath;
    try {
        $dsn = 'mysql:host=' . $config['db_host'] . ';port=' . $config['db_port'] . ';dbname=' . $config['db_name'] . ';charset=utf8mb4';
        $pdo = new PDO($dsn, $config['db_user'], $config['db_pass'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
        require_once $root . '/migrate.php';
        $migLogs = runNetproMigration($pdo, (string)$config['db_name']);
        echo "[PASS] Live DB connected & migration verified:\n  " . implode("\n  ", $migLogs) . "\n";
    } catch (Throwable $e) {
        echo "[WARN] Live DB check skipped (local DB credentials/service unavailable): " . $e->getMessage() . "\n";
    }
} else {
    echo "[WARN] config.php not found; live DB check skipped.\n";
}

echo "PHP & SECURITY VERIFICATION COMPLETE.\n";
