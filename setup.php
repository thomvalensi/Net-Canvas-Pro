<?php
declare(strict_types=1);

// A-02: Batasi akses setup hanya dari localhost
$remoteIp = $_SERVER['REMOTE_ADDR'] ?? '';
if (!in_array($remoteIp, ['127.0.0.1', '::1'], true) && $remoteIp !== 'localhost') {
    http_response_code(403);
    exit('Akses ditolak. setup.php hanya dapat dijalankan dari localhost server.');
}

ini_set('session.use_strict_mode', '1');
ini_set('session.cookie_httponly', '1');
ini_set('session.cookie_samesite', 'Lax');
session_start();
if (empty($_SESSION['setup_csrf'])) {
    $_SESSION['setup_csrf'] = bin2hex(random_bytes(32));
}
$setupCsrf = $_SESSION['setup_csrf'];

// A-01: Cek letak config yang ada
$configPaths = [
    getenv('NETPRO_CONFIG') ?: '',
    dirname(__DIR__) . '/netpro-config.php',
    __DIR__ . '/config.php',
];
$existingConfig = null;
foreach ($configPaths as $p) {
    if ($p && file_exists($p)) { $existingConfig = $p; break; }
}

function verifySetupCsrf(): void {
    $token = (string)($_POST['csrf_token'] ?? '');
    if (!$token || !hash_equals($_SESSION['setup_csrf'] ?? '', $token)) {
        http_response_code(419);
        exit('Token keamanan setup tidak valid. Muat ulang halaman dan coba lagi.');
    }
}

if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'delete_setup') {
    verifySetupCsrf();
    @unlink(__FILE__);
    if (!file_exists(__FILE__)) exit('setup.php berhasil dihapus. Kembali ke <a href="index.html">NetCanvas</a>.');
    exit('Gagal menghapus setup.php otomatis. Hapus manual dari server.');
}

function h($s){return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');}

if ($existingConfig) {
    http_response_code(403);
    echo '<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Setup Selesai</title><style>body{background:#0b1020;color:#e8eefb;font:15px system-ui;display:grid;place-items:center;min-height:100vh;margin:0}.card{background:#11182a;padding:28px;border-radius:16px;border:1px solid #26334d;max-width:480px;text-align:center}button{background:#d9534f;color:#fff;border:0;padding:10px 16px;border-radius:8px;cursor:pointer;font-weight:bold;margin-top:14px}a{color:#6ea8fe}</style></head><body><div class="card"><h2>Aplikasi Sudah Dikonfigurasi</h2><p>Konfigurasi ditemukan. Demi keamanan, hapus <code>setup.php</code> sekarang.</p><form method="post"><input type="hidden" name="action" value="delete_setup"><input type="hidden" name="csrf_token" value="' . h($setupCsrf) . '"><button type="submit">Hapus file setup.php sekarang</button></form><p style="margin-top:16px"><a href="index.html">Lanjut ke NetCanvas &rarr;</a></p></div></body></html>';
    exit;
}

$error = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verifySetupCsrf();
    $host = trim($_POST['db_host'] ?? '127.0.0.1');
    $port = (int)($_POST['db_port'] ?? 3306);
    $db = trim($_POST['db_name'] ?? 'netcanvas');
    $dbUser = trim($_POST['db_user'] ?? 'root');
    $dbPass = (string)($_POST['db_pass'] ?? '');
    $admin = trim($_POST['admin_user'] ?? 'admin');
    $display = trim($_POST['admin_name'] ?? 'Administrator');
    $password = (string)($_POST['admin_pass'] ?? '');
    $targetConfig = __DIR__ . '/config.php';
    $tmpConfig = __DIR__ . '/config.php.tmp.' . bin2hex(random_bytes(4));

    if (!preg_match('/^[a-zA-Z0-9_]+$/', $db)) $error = 'Nama database hanya boleh berisi huruf, angka, dan underscore.';
    elseif (!preg_match('/^[a-zA-Z0-9_.-]{3,80}$/', $admin)) $error = 'Username admin minimal 3 karakter; gunakan huruf, angka, titik, underscore atau strip.';
    elseif (mb_strlen($password) < 12) $error = 'Password admin wajib minimal 12 karakter.';
    elseif ($display === '') $error = 'Nama tampilan admin wajib diisi.';
    elseif (!is_writable(__DIR__)) $error = 'Direktori tidak memiliki izin tulis untuk config.php.';
    else {
      $configContent = "<?php\nreturn " . var_export([
          'db_host' => $host,
          'db_port' => $port,
          'db_name' => $db,
          'db_user' => $dbUser,
          'db_pass' => $dbPass,
          'session_name' => 'NETCANVASSESSID',
          'force_https' => false,
          'app_url' => '',
      ], true) . ";\n";

      // Test writing config BEFORE executing DDL (DDL triggers implicit commit in MySQL)
      if (@file_put_contents($tmpConfig, $configContent, LOCK_EX) === false) {
          $error = 'Gagal menulis file konfigurasi sementara ke direktori.';
      } else {
          try {
            $pdo = new PDO("mysql:host={$host};port={$port};charset=utf8mb4", $dbUser, $dbPass, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_EMULATE_PREPARES => false,
            ]);
            $pdo->exec("CREATE DATABASE IF NOT EXISTS `{$db}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
            $pdo->exec("USE `{$db}`");
            $schema = file_get_contents(__DIR__ . '/schema.sql');
            foreach (array_filter(array_map('trim', explode(';', $schema))) as $sql) {
                $pdo->exec($sql);
            }
            $pdo->beginTransaction();
            $stmt = $pdo->prepare('INSERT INTO users (username,password_hash,display_name,role) VALUES (?,?,?,\'admin\')');
            $stmt->execute([$admin, password_hash($password, PASSWORD_DEFAULT), $display]);
            if (!@rename($tmpConfig, $targetConfig)) {
                throw new RuntimeException('Gagal memindahkan config.php ke tujuan akhir.');
            }
            $pdo->commit();
            header('Location: index.html?setup=done');
            exit;
          } catch (Throwable $e) {
            if (isset($pdo) && $pdo->inTransaction()) $pdo->rollBack();
            if (file_exists($tmpConfig)) @unlink($tmpConfig);
            $error = 'Setup gagal: ' . $e->getMessage();
          }
      }
    }
}
?><!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Setup NetCanvas</title><style>body{margin:0;background:#0b1020;color:#e8eefb;font:15px system-ui;min-height:100vh;display:grid;place-items:center;padding:20px}.card{width:min(620px,100%);background:#11182a;border:1px solid #26334d;border-radius:20px;padding:28px;box-sizing:border-box}h1{margin:0 0 6px}p{color:#91a0bb;line-height:1.6}.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}.field{margin:10px 0}.field label{display:block;font-size:12px;color:#aab8d0;margin-bottom:6px}.field input{width:100%;box-sizing:border-box;padding:11px;border:1px solid #33425d;border-radius:9px;background:#0b1220;color:#fff}.full{grid-column:1/-1}button{padding:12px 16px;border:0;border-radius:10px;background:#3978ef;color:white;font-weight:700;cursor:pointer;width:100%;margin-top:10px}.err{background:#482333;color:#ffd7df;padding:12px;border-radius:9px;word-break:break-word}@media(max-width:520px){.grid{grid-template-columns:1fr}.full{grid-column:auto}}</style></head><body><main class="card"><h1>Setup NetCanvas</h1><p>Hubungkan aplikasi ke MySQL/MariaDB dan buat akun administrator pertama. Gunakan password admin yang kuat.</p><?php if($error):?><div class="err"><?=h($error)?></div><?php endif?><form method="post"><input type="hidden" name="csrf_token" value="<?=h($setupCsrf)?>"><h3>Database</h3><div class="grid"><div class="field"><label>DB Host</label><input name="db_host" value="<?=h($_POST['db_host']??'127.0.0.1')?>" required></div><div class="field"><label>Port</label><input name="db_port" type="number" value="<?=h($_POST['db_port']??'3306')?>" required></div><div class="field"><label>Nama database</label><input name="db_name" value="<?=h($_POST['db_name']??'netcanvas')?>" required></div><div class="field"><label>Username database</label><input name="db_user" value="<?=h($_POST['db_user']??'root')?>" required></div><div class="field full"><label>Password database</label><input name="db_pass" type="password" autocomplete="new-password"></div></div><h3>Akun admin pertama</h3><div class="grid"><div class="field"><label>Username admin</label><input name="admin_user" value="<?=h($_POST['admin_user']??'admin')?>" required></div><div class="field"><label>Nama tampilan</label><input name="admin_name" value="<?=h($_POST['admin_name']??'Administrator')?>" required></div><div class="field full"><label>Password admin (minimal 12 karakter)</label><input name="admin_pass" type="password" minlength="12" required autocomplete="new-password"></div></div><button type="submit">Buat database dan akun admin</button></form></main></body></html>
