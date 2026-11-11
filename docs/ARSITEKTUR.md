# Arsitektur NetCanvas

Dokumen ini menjelaskan bagaimana aplikasi bekerja **sebagaimana adanya di kode**, supaya perubahan tidak menabrak asumsi tersembunyi.

## Ringkasan stack

| Lapisan | Teknologi | Catatan |
|---|---|---|
| Frontend | HTML + CSS + JavaScript vanilla | Satu file `index.html`, tanpa build step, tanpa framework |
| Backend | PHP 8.1+ (`declare(strict_types=1)`) | `api.php` (JSON) + `setup.php` (wizard) |
| Database | MySQL/MariaDB via PDO | `utf8mb4`, InnoDB, prepared statement |
| Sesi | PHP session bawaan | Nama cookie dari `config.php` (`NETCANVASSESSID`) |
| Transport | JSON over HTTP | `Content-Type: application/json`, CSRF via header |

Tidak ada Composer, npm, bundler, atau dependency eksternal. Semua aset (ikon SVG, CSS, JS) inline.

## Peta file

```
netpro/
├─ index.html      # SPA: markup + 5 blok CSS + 4 blok JS
├─ api.php         # satu-satunya endpoint backend (query param ?action=)
├─ schema.sql      # DDL 3 tabel
├─ setup.php       # wizard instalasi (hapus setelah dipakai)
├─ config.php      # kredensial DB, di-generate setup.php, jangan di-commit
├─ .htaccess       # Options -Indexes + blokir file sensitif
├─ info.json       # metadata katalog aplikasi
├─ README.md       # panduan instalasi & operasi
└─ docs/           # dokumen ini
```

## Alur request

```
Browser (index.html)
   │  fetch('api.php?action=...', {credentials:'same-origin', headers:{'X-CSRF-Token':csrf}})
   ▼
api.php
   ├─ cek config.php ada? ──tidak──► 503 JSON
   ├─ start session (HttpOnly, SameSite=Lax, Secure bila HTTPS)
   ├─ db() ── lazy PDO singleton
   ├─ routing: if ($action === '...') per endpoint
   │    ├─ needLogin()   → 401 bila sesi habis / user nonaktif
   │    ├─ needRole([..]) → 403 bila role tidak diizinkan
   │    ├─ csrfCheck()   → 419 untuk semua non-GET
   │    └─ audit()       → INSERT audit_logs
   └─ out($data, $status) → json_encode + exit
   ▼
MySQL (netgram): users, projects, audit_logs
```

Semua endpoint ditangani **satu file** dengan cabang `if` berurutan; tidak ada router, controller, atau autoload. Endpoint tak dikenal → 404 JSON. Semua `Throwable` ditangkap di baris terakhir → 500 JSON + `error_log('[NetCanvas] ...')`.

## Struktur `index.html`

File ini adalah gabungan beberapa iterasi. Urutan eksekusi penting.

| Baris | Blok | Isi |
|---|---|---|
| 1-5 | head | meta, `<title>` (memuat versi) |
| 6-74 | `<style>` #1 | CSS utama: token tema, layout, node, wire, modal, responsif |
| 76-122 | body markup | topbar, sidebar palet, canvas, rightbar properti, modal import/export, context menu |
| 123-393 | `<script>` #1 | **Mesin kanvas**: state, geometri, render, interaksi, undo, import/export, shortcut |
| 395-404 | `<style>` #2 | Gaya auth gate + project/user manager + aturan `.viewer` |
| 408-452 | `<script>` #2 | IIFE **lapisan LAN**: `api()`, login, role, proyek, pengguna, autosave |
| 455-483 | `<style>` #3 | Gaya dialog `uiConfirm`/`uiPrompt`/`uiAlert` |
| 494-518 | `<script>` #3 | `netcanvas-dialog-controller`: antrean dialog berbasis Promise |
| 520-538 | `<script>` #4 | Penempatan tombol toggle panel di bawah rail alat |
| 539 | — | `</body></html>` |
| 541-570 | `<style>` #5, #6 | **Orphan**: dua blok CSS setelah `</html>` (temuan A-15) |

### Dua lapisan JavaScript

**Lapisan 1 (baris 123-393)** mendefinisikan seluruh mesin editor sebagai fungsi global (`function draw()`, `function addNode()`, dst). Lapisan ini juga memasang listener keyboard, drag-drop palet, dan tombol toolbar.

**Lapisan 2 (baris 408-452)** adalah IIFE yang menyimpan `currentUser`, `csrf`, `currentProjectId`, dan `autoSaveTimer` secara privat, lalu **menimpa** sebagian perilaku lapisan 1:

| Baris | Yang ditimpa | Alasan |
|---|---|---|
| 342 | `setPanelVisibility` | Sinkronkan `aria-pressed` tombol toggle |
| 432 | `markDirty` | Ganti "simpan lokal" dengan autosave server 1800 ms |
| 433 | `#saveBtn`, `#projectName` | Arahkan ke `saveServer()` |
| 435 | `nodePointerDown` | Blokir drag saat role viewer |
| 436 | listener `keydown` (capture) | Blokir `Delete`/`Ctrl+S` untuk viewer |
| 422 | `window.canEdit` | Diekspos agar lapisan 1 bisa cek izin |

Konsekuensi: **jangan** menambah logika edit di lapisan 1 tanpa memeriksa `canEdit()`. Perubahan urutan blok script dapat mengubah perilaku.

### State global

```js
state = {
  nodes: [], links: [], zones: [], strokes: [],
  selected, selectedNodes: [],            // node tunggal + multi-pilih
  selectedZone, selectedZones: [],
  selectedLink, selectedLinks: [],        // index numerik ke state.links
  selectedStroke, selectedStrokes: [],    // index numerik ke state.strokes
  tool: 'select'|'connect'|'freehand'|'eraser',
  connectMode: false, connectFrom: null,
  zoom, panX, panY, dirty: false
}
```

Variabel modul lain: `seq` (pembuat id `n<N>`), `undoHistory`, `redoHistory`, `lastHistorySnapshot`, `snapEnabled`, `guidesEnabled`, `spaceHeld`, `netCanvasClipboard`, `freehandSession`, `eraserSession`, `panSession`.

### Pipeline render

`draw()` (`index.html:233-298`) melakukan render ulang penuh, tanpa diffing:

1. Kosongkan `#nodes`, `#zones`, `#wires`.
2. Render setiap zona → `div.zone` (judul + handle resize).
3. Render setiap node → `div.node` (ikon SVG, judul, subtitle, 4 titik port, handle resize bila terpilih).
4. Render setiap link → hitung `connectorGeometry()` lalu gambar `path.wire`, label, dan hit-area transparan lebar.
5. Bila link terpilih → gambar waypoint + handle endpoint di `#wireControls` (overlay SVG terpisah agar tidak ter-zoom dua kali).
6. Perbarui `#nodeCount`, `#linkCount`, `#zoomLabel`.

`applyViewportTransform()` (`index.html:314`) menerapkan `translate(panX, panY) scale(zoom)` ke `#canvas`. `fit()` (`index.html:317`) menghitung bounding box semua node+zona, menyetel ukuran `#canvas`, lalu memilih zoom agar semuanya terlihat. `screenToWorld(x, y)` adalah kebalikannya dan dipakai semua handler pointer.

### Geometri koneksi

- `endpointSide()`, `endpointVector()`, `getDefaultEndpoint()`, `anchorEndpoint()`, `nearestAnchorOnNode()` — menentukan titik tempel di sisi node.
- `connectorGeometry(link, ...)` (`index.html:193`) menghasilkan rute ortogonal: bila `link.points` ada, pakai itu; jika tidak, hitung rute otomatis (2 atau 4 segmen tergantung orientasi).
- `addWireWaypoint()` (`index.html:216`) — Alt+klik atau dobel-klik garis menambah titik belok.
- `tidySelectedConnection()` (`index.html:366`) menghapus `link.points` sehingga rute otomatis dipakai kembali.
- `link.fromAnchor` / `link.toAnchor` menyimpan `{x, y}` relatif agar sambungan tetap menempel saat node dipindah atau di-resize.

### Undo / redo

Berbasis **snapshot JSON penuh**, bukan command pattern:

- `contentSnapshot()` (`index.html:170`) → `JSON.stringify({projectName, nodes, links, zones, strokes})`.
- `recordUndoCheckpoint()` dipanggil dari `markDirty()` sebelum mutasi.
- Batas riwayat 100 entri (`undoHistory.shift()` saat penuh); `redoHistory` dikosongkan pada setiap perubahan baru.
- Edit di dalam field (input/textarea/select) dikelompokkan lewat `focusin`/`focusout` (`index.html:168-169`) agar satu sesi mengetik = satu langkah undo.
- `applyHistorySnapshot()` (`index.html:172`) memulihkan state, menghitung ulang `seq` dari id node, lalu `draw()`.

### Autosave dan persistensi

| Aksi | Fungsi | Perilaku |
|---|---|---|
| Setiap perubahan | `markDirty` (ditimpa di `index.html:432`) | Set status "Ada perubahan"; bila `canEdit()` dan proyek sudah ada → timer 1800 ms |
| Timer habis | `saveServer(false)` | POST `project-save`; sukses → status "Tersimpan di server" |
| Tombol Simpan / `Ctrl+S` | `saveLocal` → `saveServer(true)` (`index.html:433`) | Simpan langsung + toast |
| Proyek baru | `createProject()` (`index.html:429`) | POST `project-save` dengan `id: 0` |
| Buka proyek | `openProject()` (`index.html:428`) | GET `project&id=`; konfirmasi bila `state.dirty` |

`localStorage` **bukan** lagi penyimpan proyek. Yang tersisa hanya preferensi UI: `netcanvas-theme`, `netcanvas-snap`, `netcanvas-guides`, `netcanvas-panel-left`, `netcanvas-panel-right`. `saveLocal()`/`loadSaved()` masih ada dan dipanggil saat boot (temuan A-17) — hapus keduanya bila menyentuh area ini.

### Format data topologi

Tersimpan di `projects.content_json` (LONGTEXT). Bentuk aktual (diverifikasi dari DB):

```json
{
  "format": "NetCanvas",
  "version": 1,
  "projectName": "Office Network — Main",
  "nodes": [{
    "id": "n1", "kind": "router", "title": "Mikrotik RO1",
    "x": 320, "y": 180, "w": 164, "h": 110,
    "subtitle": "Core Gateway", "ip": "192.168.1.1",
    "note": "", "zone": "zone1", "color": ""
  }],
  "links": [{
    "from": "n1", "to": "n2", "label": "Port 1",
    "fromAnchor": {"x": 0.5, "y": 1},
    "toAnchor": {"x": 0.5, "y": 0},
    "points": [{"x": 400, "y": 260}]
  }],
  "zones": [{"id": "zone1", "title": "Core Network", "x": 100, "y": 100, "w": 350, "h": 260}],
  "strokes": [{"d": "M 10 10 L 40 40"}]
}
```

| Field | Wajib | Keterangan |
|---|---|---|
| `nodes[].id` | ya | String unik, pola `n<N>`; dipakai `link.from`/`link.to` |
| `nodes[].kind` | ya | `isp`, `router`, `firewall`, `switch`, `server`, `pc`, `wifi`, `camera`, `phone`, `generic` |
| `nodes[].w` / `.h` | tidak | Default 164 × 110 bila kosong |
| `links[].fromAnchor` / `.toAnchor` | tidak | Fraksi 0..1 pada sisi node; `null` = auto |
| `links[].points` | tidak | Titik belok manual; kosong = rute otomatis |
| `zones[].id` | ya | Pola `zone<N>` |
| `strokes[].d` | ya | Path SVG absolut di koordinat dunia |

Validasi server hanya memastikan `content` adalah array dengan kunci `nodes` dan `links` (`api.php:27`). Field lain tidak divalidasi — klien harus defensif saat memuat (`loadContent()` memakai `Array.isArray(...) ? ... : []`).

## Import & ekspor

| Arah | Fungsi | Format |
|---|---|---|
| Import | `parseMermaid()` (`index.html:178`) | Mermaid `graph TD/LR`: node `ID["label"]`, `subgraph` → zona, edge `---|"label"|` |
| Import | `#runImportBtn` (`index.html:349`) | Deteksi otomatis: diawali `{` → JSON, selain itu Mermaid |
| Ekspor | `serialize()` → `#downloadJsonBtn` | JSON proyek lengkap |
| Ekspor | `toMermaid()` (`index.html:346`) | `flowchart LR`; hanya node + label koneksi (posisi hilang) |
| Ekspor | `#downloadSvgBtn` (`index.html:347`) | SVG 1500×980: clone `#wires` + kotak node sederhana |
| Salin | `#copyExportBtn` | JSON ke clipboard |

`parseMermaid()` memakai heuristik `inferKind()` (`index.html:177`) untuk menebak `kind` dari teks label. Posisi node hasil import dihitung sederhana (offset 80/50), lalu `fit()` dipanggil.

## Penegakan peran

| Lapisan | Mekanisme |
|---|---|
| Server | `needRole(['admin','editor'])` pada `project-save`; `needRole(['admin'])` pada `project-delete`, `users`, `user-create`, `user-update`, `user-password`. Viewer tidak punya endpoint tulis. |
| Klien | `applyUser()` (`index.html:424`) menambah class `body.viewer`, menyembunyikan tombol edit, dan menandai `#projectName` read-only. CSS `.viewer` menonaktifkan palet & panel properti. |
| Klien | Patch `nodePointerDown` (`index.html:435`) dan listener capture (`index.html:436`) memblokir drag serta `Delete`/`Ctrl+S`. |
| Klien | `pasteSelection()` (`index.html:363`) dan `tidySelectedConnection()` (`index.html:367`) memanggil `canEdit()`. |

Penting: penegakan klien hanya UX. **Otorisasi sesungguhnya ada di `api.php`.** Setiap endpoint baru wajib memanggil `needRole()`.

## Titik ekstensi

| Ingin menambah | Sentuh |
|---|---|
| Field baru pada perangkat | `newNode()` (`index.html:165`), `serialize()` (`index.html:344`), `loadContent()` (`index.html:425`), panel properti (`renderProperties()`, `index.html:299`), dokumen ini |
| Jenis perangkat baru | `KINDICON` (`index.html:164`), `ICONS` (`index.html:125`), `palette-item` di markup (`index.html:92-101`), label default di `addNode()` (`index.html:305`), `inferKind()` |
| Endpoint API baru | `api.php` (satu cabang `if`), `api()` di `index.html:412`, `docs/API.md` |
| Tabel / kolom baru | `schema.sql` + `docs/DATABASE.md` + migrasi manual (lihat `DATABASE.md`) |
| Preferensi UI baru | `localStorage` dengan prefiks `netcanvas-` |

## Batasan struktural yang harus diketahui

1. **Satu file frontend.** Tidak ada modul; semua fungsi global. Nama fungsi baru berpotensi bertabrakan dengan nama di lapisan 2.
2. **Render penuh setiap perubahan.** `draw()` membangun ulang seluruh DOM kanvas. Untuk >500 node, ini menjadi lambat. Belum ada virtualisasi.
3. **Seleksi berbasis index.** `selectedLink`/`selectedStroke` menyimpan indeks array. Setiap `splice` pada `links`/`strokes` menggeser indeks — selalu reset seleksi setelah splice (pola yang sudah dipakai di `deleteSelectedLink()` dan `deleteNode()`).
4. **`seq` dihitung ulang** dari id node (`Math.max(...)+1`) saat load/undo. Jangan membuat id di luar pola `n<N>`.
5. **Tanpa migrasi DB.** `schema.sql` memakai `CREATE TABLE IF NOT EXISTS`; perubahan kolom harus manual.
6. **CSRF untuk semua non-GET.** `csrfCheck()` dipanggil sekali di `api.php:23`, setelah `login`/`me` (yang justru menghasilkan token). Endpoint baru otomatis terlindungi — jangan menambah cabang di atas baris itu kecuali endpoint publik.



