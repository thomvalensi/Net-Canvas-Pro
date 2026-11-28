# Arsitektur NetCanvas v2.0

## Ringkasan Stack

| Lapisan | Teknologi | Catatan |
|---|---|---|
| Frontend | HTML5 + CSS + ES Modules Vanilla | Tanpa bundler/framework eksternal, CSP ketat `script-src 'self'` |
| Backend | PHP 8.1+ (`declare(strict_types=1)`) | `api.php` (18 endpoint JSON), `setup.php`, `migrate.php` |
| Database | MySQL 8+ / MariaDB 10.4+ via PDO | 6 tabel InnoDB `utf8mb4`, native prepared statements |
| Sesi & Auth | PHP Session + Header CSRF | Cookie `HttpOnly`, `SameSite=Lax`, rotasi sesi saat login/ganti sandi |

## Arsitektur Modul Frontend (`assets/js/`)

```text
app.js (orchestrator, auth, serialized autosave queue, modals, presence)
 ├── api.js         (fetch wrapper + X-CSRF-Token)
 ├── dialogs.js     (uiConfirm/uiPrompt/uiAlert dengan Tab focus-trap + toast)
 ├── panels.js      (palet 20+ perangkat, inspector + interfaces, linter UI, search)
 ├── renderer.js    (SVG/DOM canvas, pointer drag/resize, minimap, context menu)
 ├── exporter.js    (SVG+Legend, PNG 2x, Print/PDF, CSV BOM & Cable, Draw.io XML)
 ├── mermaid.js     (parseMermaid / toMermaid + inferKind)
 ├── linter.js      (validasi IP/CIDR, duplikat IP, konflik port, subnet, SPOF)
 ├── layout.js      (hierarchical auto-layout, align, distribute)
 ├── state.js       (normalisasi v1/v2, undo/redo snapshot, clipboard)
 ├── geometry.js    (parallel multi-link offset, polyline midpoint, bbox, snap)
 └── constants.js   (katalog 20+ perangkat, media kabel, 5 template)
```

## Format Data Topologi (`version: 2`)

Sepenuhnya kompatibel dengan proyek `version: 1` yang sudah ada. Field tambahan v2 pada node, link, zona, dan stroke dinormalisasi otomatis oleh `normalizeProjectContent()`:

- **Node:** `id, kind, title, x, y, w?, h?, subtitle, ip, vlan, vendor, model, location, note, zone, color, locked, zIndex, interfaces: [{ name, ip, vlan, speed, note }]`
- **Link:** `id, from, to, label, fromPort, toPort, media, speed, vlanMode, vlan, fromAnchor?, toAnchor?, points?`
- **Zone:** `id, title, x, y, w, h, cidr, vlan, color, locked`
- **Stroke:** `d, color, width`
