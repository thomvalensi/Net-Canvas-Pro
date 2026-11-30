import {
  DEVICE_CATALOG,
  DEVICE_CATEGORIES,
  LINK_MEDIA,
  LINK_SPEEDS,
  NODE_ACCENT_COLORS,
  VLAN_MODES,
  esc,
  icon,
} from './constants.js';
import {
  clearSelection,
  copySelection,
  markDirty,
  pasteSelection,
  prefs,
  state,
} from './state.js';
import { alignNodes, distributeNodes } from './layout.js';
import { lintTopology } from './linter.js';
import { parseStrokePoints, translateStrokePath } from './geometry.js';
import {
  addNode,
  deleteNode,
  deleteZone,
  draw,
  focusTarget,
  nodeSizeOf,
  redrawWires,
  screenToWorld,
  updateNodeText,
  updateZoneText,
} from './renderer.js';
import { toast, uiPrompt } from './dialogs.js';

const $ = (s) => document.querySelector(s);

let canEditFn = () => true;
export function setPanelsDeps({ canEdit } = {}) {
  if (canEdit) canEditFn = canEdit;
}

export function renderDevicePalette() {
  const container = $('#paletteContainer');
  if (!container) return;
  container.innerHTML = '';
  for (const cat of DEVICE_CATEGORIES) {
    const items = DEVICE_CATALOG.filter((d) => d.category === cat.id);
    if (!items.length) continue;
    const grp = document.createElement('div');
    grp.className = 'palette-group';
    grp.innerHTML = `<div class="palette-group-label">${esc(cat.label)}</div><div class="palette">${items.map((d) => `
      <div class="palette-item" draggable="true" data-kind="${esc(d.kind)}" data-title="${esc(d.title)}" data-cat="${esc(cat.label)}">
        <span class="picon">${icon(d.icon)}</span>
        <span>${esc(d.title)}</span>
      </div>
    `).join('')}</div>`;
    container.append(grp);
  }
}

export function initPaletteInteractions() {
  let activeDrag = null;
  const getDragData = (dt) => {
    if (!dt) return activeDrag;
    let raw = '';
    try { raw = dt.getData('application/netcanvas') || dt.getData('text/plain'); } catch {}
    if (!raw) return activeDrag;
    try { const d = JSON.parse(raw); return d && d.kind ? d : null; } catch { return activeDrag; }
  };

  document.querySelectorAll('.palette-item').forEach((el) => {
    el.addEventListener('dragstart', (e) => {
      if (!canEditFn()) { e.preventDefault(); return; }
      activeDrag = { kind: el.dataset.kind, title: el.dataset.title };
      el.classList.add('dragging');
      if (e.dataTransfer) {
        const payload = JSON.stringify(activeDrag);
        e.dataTransfer.setData('application/netcanvas', payload);
        e.dataTransfer.setData('text/plain', payload);
        e.dataTransfer.effectAllowed = 'copy';
      }
      $('#canvasWrap').classList.add('drop-target');
    });
    el.addEventListener('dragend', () => {
      el.classList.remove('dragging');
      $('#canvasWrap').classList.remove('drop-target');
      activeDrag = null;
    });
    el.addEventListener('click', () => {
      if (!canEditFn()) return;
      const r = $('#viewport').getBoundingClientRect();
      const p = screenToWorld(r.left + r.width / 2, r.top + r.height / 2);
      addNode(el.dataset.kind, el.dataset.title, Math.round(p.x - 84), Math.round(p.y - 48));
      toast('Perangkat ditambahkan di tengah kanvas');
    });
  });

  const dropSurface = $('#canvasWrap');
  dropSurface.addEventListener('dragenter', (e) => {
    if (!canEditFn() || !getDragData(e.dataTransfer)) return;
    e.preventDefault();
    dropSurface.classList.add('drop-target');
  });
  dropSurface.addEventListener('dragover', (e) => {
    if (!canEditFn() || !getDragData(e.dataTransfer)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    dropSurface.classList.add('drop-target');
  });
  dropSurface.addEventListener('dragleave', (e) => {
    if (!dropSurface.contains(e.relatedTarget)) dropSurface.classList.remove('drop-target');
  });
  dropSurface.addEventListener('drop', (e) => {
    if (!canEditFn()) return;
    const d = getDragData(e.dataTransfer);
    dropSurface.classList.remove('drop-target');
    if (!d) return;
    if (e.target.closest('.canvas-toolbar,.canvas-panel-toggle')) return;
    e.preventDefault();
    e.stopPropagation();
    const p = screenToWorld(e.clientX, e.clientY);
    addNode(d.kind, d.title, Math.round(p.x - 84), Math.round(p.y - 48));
    toast(`${d.title || 'Perangkat'} ditambahkan ke kanvas`);
    activeDrag = null;
  });

  $('#paletteSearch')?.addEventListener('input', (e) => {
    const q = e.target.value.toLowerCase().trim();
    document.querySelectorAll('.palette-group').forEach((grp) => {
      let visibleCount = 0;
      grp.querySelectorAll('.palette-item').forEach((p) => {
        const match = p.dataset.title.toLowerCase().includes(q) || p.dataset.kind.toLowerCase().includes(q);
        p.style.display = match ? 'flex' : 'none';
        if (match) visibleCount++;
      });
      grp.style.display = visibleCount > 0 ? '' : 'none';
    });
  });
}

export function renderProperties() {
  const box = $('#properties');
  if (!box) return;
  const editable = canEditFn();
  const z = state.zones.find((x) => x.id === state.selectedZone);
  const n = state.nodes.find((x) => x.id === state.selected);

  const totalSelected = (state.selectedNodes?.length || 0)
    + (state.selectedZones?.length || 0)
    + (state.selectedLinks?.length || 0)
    + (state.selectedStrokes?.length || 0);

  // Multi-selection inspector (any combination of >= 2 selected objects)
  if (totalSelected > 1 || (state.selectedNodes.length > 1 && !z && !n)) {
    const hasNodes = state.selectedNodes.length >= 2;
    const summaryParts = [];
    if (state.selectedNodes.length) summaryParts.push(`${state.selectedNodes.length} perangkat`);
    if (state.selectedZones.length) summaryParts.push(`${state.selectedZones.length} area`);
    if (state.selectedLinks.length) summaryParts.push(`${state.selectedLinks.length} koneksi`);
    if (state.selectedStrokes.length) summaryParts.push(`${state.selectedStrokes.length} coretan`);

    box.innerHTML = `
      <div class="prop-empty"><b>${totalSelected} objek dipilih</b><br>${esc(summaryParts.join(' · '))}<br><small>Seret salah satu perangkat untuk memindahkan bersama, atau gunakan Shift+klik / seleksi kotak untuk menambah pilihan.</small></div>
      ${hasNodes ? `
      <div class="section-title">Perataan (Align)</div>
      <div class="align-grid">
        <button type="button" class="sm" data-align="left">⫷ Kiri</button>
        <button type="button" class="sm" data-align="centerX">⫶ Tengah H</button>
        <button type="button" class="sm" data-align="right">⫸ Kanan</button>
        <button type="button" class="sm" data-align="top">⫯ Atas</button>
        <button type="button" class="sm" data-align="centerY">⫰ Tengah V</button>
        <button type="button" class="sm" data-align="bottom">⫱ Bawah</button>
      </div>
      <div class="field-row">
        <button type="button" class="sm" id="distHBtn" ${state.selectedNodes.length < 3 ? 'disabled' : ''}>↔ Distribusi H</button>
        <button type="button" class="sm" id="distVBtn" ${state.selectedNodes.length < 3 ? 'disabled' : ''}>↕ Distribusi V</button>
      </div>
      <div class="divider"></div>
      ` : ''}
      <div class="field-row">
        <button type="button" class="sm" id="multiLockBtn" ${state.selectedNodes.length ? '' : 'disabled'}>🔒 Kunci / Buka</button>
        <button type="button" class="sm" id="multiDupBtn">⧠ Duplikasi</button>
      </div>
      <button type="button" class="danger full-btn mt-sm" id="multiDelBtn">${icon('trash')} Hapus ${totalSelected} objek</button>
    `;
    box.querySelectorAll('[data-align]').forEach((btn) => {
      btn.onclick = () => {
        if (!editable) return;
        if (alignNodes(state, state.selectedNodes, btn.dataset.align, (q) => nodeSizeOf(q))) {
          markDirty();
          draw();
        }
      };
    });
    const distH = $('#distHBtn');
    const distV = $('#distVBtn');
    if (distH) {
      distH.onclick = () => {
        if (editable && distributeNodes(state, state.selectedNodes, 'horizontal', (q) => nodeSizeOf(q))) {
          markDirty(); draw();
        }
      };
    }
    if (distV) {
      distV.onclick = () => {
        if (editable && distributeNodes(state, state.selectedNodes, 'vertical', (q) => nodeSizeOf(q))) {
          markDirty(); draw();
        }
      };
    }
    $('#multiLockBtn').onclick = () => {
      if (!editable || !state.selectedNodes.length) return;
      const nodes = state.nodes.filter((q) => state.selectedNodes.includes(q.id));
      const allLocked = nodes.every((q) => q.locked);
      nodes.forEach((q) => { q.locked = !allLocked; });
      markDirty(); draw();
      toast(allLocked ? 'Kunci posisi dibuka' : 'Posisi perangkat dikunci');
    };
    $('#multiDupBtn').onclick = () => {
      if (!editable) return;
      if (copySelection() && pasteSelection(true)) draw();
    };
    $('#multiDelBtn').onclick = () => {
      if (!editable) return;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    };
    return;
  }

  // Zone inspector
  if (z) {
    box.innerHTML = `
      <div class="field"><label>Nama area</label><input id="zoneTitleInput" value="${esc(z.title)}" maxlength="100"></div>
      <div class="field-row">
        <div class="field"><label>Subnet / CIDR</label><input id="zoneCidrInput" value="${esc(z.cidr || '')}" placeholder="10.10.0.0/24"></div>
        <div class="field"><label>VLAN ID</label><input id="zoneVlanInput" value="${esc(z.vlan || '')}" placeholder="10"></div>
      </div>
      <div class="field-row">
        <div class="field"><label>Lebar (px)</label><input id="zoneWidthInput" type="number" min="180" max="5000" value="${Math.round(z.w)}"></div>
        <div class="field"><label>Tinggi (px)</label><input id="zoneHeightInput" type="number" min="120" max="5000" value="${Math.round(z.h)}"></div>
      </div>
      <div class="field-row">
        <div class="field"><label>Posisi X</label><input id="zoneXInput" type="number" min="0" max="20000" value="${Math.round(z.x)}"></div>
        <div class="field"><label>Posisi Y</label><input id="zoneYInput" type="number" min="0" max="20000" value="${Math.round(z.y)}"></div>
      </div>
      <label class="checkbox-row"><input type="checkbox" id="zoneLockInput" ${z.locked ? 'checked' : ''}> Kunci posisi & ukuran area</label>
      <div class="field"><label>Warna garis area</label><div class="color-options">${NODE_ACCENT_COLORS.map((c) => `<button type="button" class="swatch ${z.color === c ? 'active' : ''}" data-zone-color="${c}"></button>`).join('')}</div></div>
      <button class="danger full-btn" id="deleteZoneBtn">${icon('trash')} Hapus area</button>
    `;
    $('#zoneTitleInput').oninput = (e) => { z.title = e.target.value; updateZoneText(z); markDirty(); };
    $('#zoneCidrInput').oninput = (e) => { z.cidr = e.target.value.trim(); updateZoneText(z); markDirty(); };
    $('#zoneVlanInput').oninput = (e) => { z.vlan = e.target.value.trim(); updateZoneText(z); markDirty(); };
    $('#zoneLockInput').onchange = (e) => { z.locked = e.target.checked; markDirty(); draw(); };
    for (const [id, key, min] of [['zoneWidthInput', 'w', 180], ['zoneHeightInput', 'h', 120], ['zoneXInput', 'x', 0], ['zoneYInput', 'y', 0]]) {
      $('#' + id).onchange = (e) => { z[key] = Math.max(min, Math.min(20000, Number(e.target.value) || min)); markDirty(); draw(); };
    }
    box.querySelectorAll('[data-zone-color]').forEach((b) => {
      b.style.backgroundColor = b.dataset.zoneColor;
      b.onclick = () => { z.color = z.color === b.dataset.zoneColor ? '' : b.dataset.zoneColor; markDirty(); draw(); };
    });
    $('#deleteZoneBtn').onclick = () => deleteZone(z.id);
    return;
  }

  // Link inspector
  if (state.selectedLink !== null && state.links[state.selectedLink] && !state.selectedLinks?.length) {
    const link = state.links[state.selectedLink];
    const from = state.nodes.find((q) => q.id === link.from);
    const to = state.nodes.find((q) => q.id === link.to);
    const fromIfaces = (from?.interfaces || []).map((i) => `<option value="${esc(i.name)}">`).join('');
    const toIfaces = (to?.interfaces || []).map((i) => `<option value="${esc(i.name)}">`).join('');

    box.innerHTML = `
      <div class="prop-empty"><b>Koneksi dipilih</b><br>${esc(from?.title || link.from)} → ${esc(to?.title || link.to)}</div>
      <div class="field-row">
        <div class="field"><label>Port Sumber</label><input id="propFromPort" list="dlFromPorts" value="${esc(link.fromPort || '')}" placeholder="eth0 / Gi0/1"><datalist id="dlFromPorts">${fromIfaces}</datalist></div>
        <div class="field"><label>Port Tujuan</label><input id="propToPort" list="dlToPorts" value="${esc(link.toPort || '')}" placeholder="eth1 / Gi0/24"><datalist id="dlToPorts">${toIfaces}</datalist></div>
      </div>
      <div class="field-row">
        <div class="field"><label>Media Kabel</label><select id="propLinkMedia">${Object.entries(LINK_MEDIA).map(([k, v]) => `<option value="${k}" ${(link.media || 'copper') === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></div>
        <div class="field"><label>Kecepatan</label><select id="propLinkSpeed">${LINK_SPEEDS.map((s) => `<option value="${s}" ${(link.speed || '') === s ? 'selected' : ''}>${s || '—'}</option>`).join('')}</select></div>
      </div>
      <div class="field-row">
        <div class="field"><label>Mode L2/L3</label><select id="propVlanMode">${VLAN_MODES.map((m) => `<option value="${m.value}" ${(link.vlanMode || '') === m.value ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</select></div>
        <div class="field"><label>VLAN ID</label><input id="propLinkVlan" value="${esc(link.vlan || '')}" placeholder="10 atau 10,20"></div>
      </div>
      <div class="field"><label>Label koneksi</label><input id="propLinkLabel" value="${esc(link.label || '')}" placeholder="Contoh: LAN trunk / Uplink"></div>
      <div class="field-row">
        <button id="resetLinkRouteBtn" type="button">Rute otomatis</button>
        <button class="danger" id="deleteLinkBtn" type="button">Hapus koneksi</button>
      </div>
    `;
    const bindLinkField = (id, key, trim = true) => {
      const el = $('#' + id);
      el.onchange = (e) => { link[key] = trim ? e.target.value.trim() : e.target.value; markDirty(); draw(); };
    };
    bindLinkField('propFromPort', 'fromPort');
    bindLinkField('propToPort', 'toPort');
    bindLinkField('propLinkMedia', 'media');
    bindLinkField('propLinkSpeed', 'speed');
    bindLinkField('propVlanMode', 'vlanMode');
    bindLinkField('propLinkVlan', 'vlan');
    $('#propLinkLabel').oninput = (e) => { link.label = e.target.value; redrawWires(); };
    $('#propLinkLabel').onchange = () => { markDirty(); draw(); };
    $('#resetLinkRouteBtn').onclick = () => {
      delete link.points; delete link.fromAnchor; delete link.toAnchor;
      markDirty(); draw();
      toast('Rute dan titik sambung dikembalikan ke otomatis');
    };
    $('#deleteLinkBtn').onclick = () => {
      if (!editable) return;
      state.links.splice(state.selectedLink, 1);
      clearSelection();
      markDirty(); draw();
      toast('Koneksi dihapus · Ctrl+Z untuk undo');
    };
    return;
  }

  // Freehand Stroke inspector
  if (state.selectedStroke !== null && state.strokes?.[state.selectedStroke]) {
    const st = state.strokes[state.selectedStroke];
    box.innerHTML = `
      <div class="prop-empty"><b>Coretan bebas dipilih</b><br>Tarik untuk memindahkan, gunakan handle sudut untuk mengubah ukuran, atau handle bulat untuk memutar.</div>
      <div class="field"><label>Warna coretan</label><input id="strokeColorInput" class="color-input" type="color" value="${esc(st.color || '#f5ad4e')}"></div>
      <div class="field"><label>Ketebalan garis (px)</label><input id="strokeWidthInput" type="number" min="1" max="24" step="0.5" value="${Number(st.width) || 3}"></div>
      <div class="field-row">
        <button id="strokeDuplicateBtn" type="button">Duplikasi</button>
        <button class="danger" id="strokeDeleteBtn" type="button">Hapus coretan</button>
      </div>
    `;
    $('#strokeColorInput').oninput = (e) => {
      st.color = e.target.value;
      const path = document.querySelector(`.freehand-path[data-stroke-index="${state.selectedStroke}"]`);
      if (path) path.setAttribute('stroke', st.color);
      markDirty();
    };
    $('#strokeWidthInput').onchange = (e) => {
      st.width = Math.max(1, Math.min(24, Number(e.target.value) || 3));
      markDirty(); draw();
    };
    $('#strokeDuplicateBtn').onclick = () => {
      const copy = JSON.parse(JSON.stringify(st));
      copy.d = translateStrokePath(copy.d, 24, 24);
      copy._pts = parseStrokePoints(copy.d);
      state.strokes.push(copy);
      state.selectedStroke = state.strokes.length - 1;
      markDirty(); draw();
      toast('Coretan diduplikasi');
    };
    $('#strokeDeleteBtn').onclick = () => {
      state.strokes.splice(state.selectedStroke, 1);
      clearSelection();
      markDirty(); draw();
      toast('Coretan dihapus · Ctrl+Z untuk undo');
    };
    return;
  }

  // Empty state
  if (!n) {
    box.innerHTML = '<div class="prop-empty">Pilih perangkat, koneksi, area, atau coretan pada kanvas untuk melihat dan mengedit propertinya.</div>';
    return;
  }

  // Node inspector (with Interfaces sub-editor)
  const zoneSuggestions = state.zones.map((zn) => `<option value="${esc(zn.title)}">`).join('');
  const ifacesHtml = (n.interfaces || []).map((iface, idx) => `
    <div class="iface-card" data-iface-idx="${idx}">
      <div class="iface-card-head">
        <span>${esc(iface.name || `port${idx + 1}`)}</span>
        <button type="button" class="sm danger" data-del-iface="${idx}">✕</button>
      </div>
      <div class="field-row">
        <input data-iface-field="name" data-idx="${idx}" value="${esc(iface.name)}" placeholder="Nama (eth0)">
        <input data-iface-field="ip" data-idx="${idx}" value="${esc(iface.ip)}" placeholder="IP/CIDR">
      </div>
      <div class="field-row">
        <input data-iface-field="vlan" data-idx="${idx}" value="${esc(iface.vlan)}" placeholder="VLAN">
        <select data-iface-field="speed" data-idx="${idx}">${LINK_SPEEDS.map((s) => `<option value="${s}" ${iface.speed === s ? 'selected' : ''}>${s || 'Speed'}</option>`).join('')}</select>
      </div>
    </div>
  `).join('');

  box.innerHTML = `
    <div class="field"><label>Nama perangkat</label><input id="propTitle" value="${esc(n.title)}"></div>
    <div class="field"><label>Jenis perangkat</label><select id="propKind">${DEVICE_CATALOG.map((d) => `<option value="${esc(d.kind)}" ${n.kind === d.kind ? 'selected' : ''}>${esc(d.title)}</option>`).join('')}</select></div>
    <div class="field"><label>Keterangan singkat</label><input id="propSubtitle" value="${esc(n.subtitle)}" placeholder="Contoh: Core Gateway"></div>
    <div class="field-row">
      <div class="field"><label>IP / CIDR Utama</label><input id="propIp" value="${esc(n.ip)}" placeholder="192.168.1.1/24"></div>
      <div class="field"><label>VLAN ID</label><input id="propVlan" value="${esc(n.vlan || '')}" placeholder="10"></div>
    </div>
    <div class="field"><label>Area / zona</label><input id="propZone" list="dlZones" value="${esc(n.zone)}"><datalist id="dlZones">${zoneSuggestions}</datalist></div>
    <div class="field-row">
      <div class="field"><label>Vendor</label><input id="propVendor" value="${esc(n.vendor || '')}" placeholder="MikroTik / Cisco"></div>
      <div class="field"><label>Model</label><input id="propModel" value="${esc(n.model || '')}" placeholder="RB5009 / C9200"></div>
    </div>
    <div class="field"><label>Lokasi fisik / Rak</label><input id="propLocation" value="${esc(n.location || '')}" placeholder="Rack A · U4 · Lt.2"></div>
    <div class="field"><label>Catatan teknis</label><textarea id="propNote" placeholder="Fungsi, kredensial referensi, atau catatan…">${esc(n.note)}</textarea></div>
    <div class="section-title">Interfaces / Port <button type="button" class="sm" id="addIfaceBtn">+ Port</button></div>
    <div class="iface-list">${ifacesHtml || '<div class="prop-empty prop-empty-compact">Belum ada interface terdefinisi.</div>'}</div>
    <div class="field-row">
      <button type="button" class="sm" id="zFrontBtn">⤒ Ke Depan</button>
      <button type="button" class="sm" id="zBackBtn">⤓ Ke Belakang</button>
    </div>
    <label class="checkbox-row"><input type="checkbox" id="propLocked" ${n.locked ? 'checked' : ''}> Kunci posisi perangkat</label>
    <div class="field"><label>Warna aksen</label><div class="color-options">${NODE_ACCENT_COLORS.map((c) => `<button type="button" class="swatch ${n.color === c ? 'active' : ''}" data-color="${c}"></button>`).join('')}</div></div>
    <button class="danger full-btn" id="deleteNodeBtn">${icon('trash')} Hapus perangkat</button>
  `;

  $('#propTitle').oninput = (e) => { n.title = e.target.value; updateNodeText(n); markDirty(); };
  $('#propKind').onchange = (e) => { n.kind = e.target.value; markDirty(); draw(); };
  $('#propSubtitle').oninput = (e) => { n.subtitle = e.target.value; updateNodeText(n); markDirty(); };
  $('#propIp').onchange = (e) => { n.ip = e.target.value.trim(); markDirty(); draw(); };
  $('#propVlan').onchange = (e) => { n.vlan = e.target.value.trim(); markDirty(); draw(); };
  $('#propZone').onchange = (e) => { n.zone = e.target.value.trim(); markDirty(); };
  $('#propVendor').onchange = (e) => { n.vendor = e.target.value.trim(); markDirty(); };
  $('#propModel').onchange = (e) => { n.model = e.target.value.trim(); markDirty(); };
  $('#propLocation').onchange = (e) => { n.location = e.target.value.trim(); markDirty(); };
  $('#propNote').oninput = (e) => { n.note = e.target.value; markDirty(); };
  $('#propLocked').onchange = (e) => { n.locked = e.target.checked; markDirty(); draw(); };
  $('#zFrontBtn').onclick = () => {
    const maxZ = Math.max(0, ...state.nodes.map((q) => q.zIndex || 0));
    n.zIndex = maxZ + 1;
    markDirty(); draw();
  };
  $('#zBackBtn').onclick = () => {
    const minZ = Math.min(0, ...state.nodes.map((q) => q.zIndex || 0));
    n.zIndex = minZ - 1;
    markDirty(); draw();
  };
  $('#addIfaceBtn').onclick = () => {
    n.interfaces = n.interfaces || [];
    n.interfaces.push({ name: `eth${n.interfaces.length}`, ip: '', vlan: n.vlan || '', speed: '1G', note: '' });
    markDirty(); renderProperties();
  };
  box.querySelectorAll('[data-del-iface]').forEach((btn) => {
    btn.onclick = () => {
      n.interfaces.splice(Number(btn.dataset.delIface), 1);
      markDirty(); renderProperties();
    };
  });
  box.querySelectorAll('[data-iface-field]').forEach((inp) => {
    inp.onchange = (e) => {
      const idx = Number(inp.dataset.idx);
      const field = inp.dataset.ifaceField;
      if (n.interfaces?.[idx]) {
        n.interfaces[idx][field] = e.target.value.trim();
        markDirty();
      }
    };
  });
  box.querySelectorAll('[data-color]').forEach((b) => {
    b.style.backgroundColor = b.dataset.color;
    b.onclick = () => { n.color = n.color === b.dataset.color ? '' : b.dataset.color; markDirty(); draw(); };
  });
  $('#deleteNodeBtn').onclick = () => deleteNode(n.id);
}

export function renderConnections() {
  const box = $('#connections');
  if (!box) return;
  if (!state.links.length) {
    box.innerHTML = '<div class="prop-empty">Belum ada koneksi.</div>';
    return;
  }
  const editable = canEditFn();
  box.innerHTML = state.links.map((l, i) => {
    const a = state.nodes.find((n) => n.id === l.from);
    const b = state.nodes.find((n) => n.id === l.to);
    const meta = [
      l.fromPort || l.toPort ? `${l.fromPort || '?'} ↔ ${l.toPort || '?'}` : '',
      LINK_MEDIA[l.media]?.label.split(' ')[0] || 'Copper',
      l.speed || '',
      l.vlan ? `V${l.vlan}` : '',
      l.label || '',
    ].filter(Boolean).join(' · ');

    return `
      <div class="connection-item" data-focus-link="${i}">
        ${editable ? `<div class="conn-actions"><button type="button" data-edit-link="${i}">Edit</button><button type="button" class="danger" data-remove-link="${i}">Hapus</button></div>` : ''}
        <b>${esc(a?.title || l.from)} → ${esc(b?.title || l.to)}</b>
        <small>${esc(meta || 'Tanpa label')}</small>
      </div>
    `;
  }).join('');

  box.querySelectorAll('[data-focus-link]').forEach((item) => {
    item.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      focusTarget('link', Number(item.dataset.focusLink));
    });
  });

  if (!editable) return;

  box.querySelectorAll('[data-edit-link]').forEach((b) => {
    b.onclick = async (e) => {
      e.stopPropagation();
      const i = Number(b.dataset.editLink);
      const link = state.links[i];
      if (!link) return;
      const a = state.nodes.find((n) => n.id === link.from);
      const c = state.nodes.find((n) => n.id === link.to);
      const value = await uiPrompt(`Ubah label koneksi:\n${a?.title || link.from} → ${c?.title || link.to}`, link.label || '');
      if (value === null) return;
      link.label = value.trim();
      markDirty(); draw();
      toast('Keterangan koneksi diperbarui');
    };
  });
  box.querySelectorAll('[data-remove-link]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      const i = Number(b.dataset.removeLink);
      if (!state.links[i]) return;
      state.links.splice(i, 1);
      clearSelection();
      markDirty(); draw();
    };
  });
}

export function refreshLinterBadge() {
  const btn = $('#linterBadgeBtn');
  if (!btn) return;
  const issues = lintTopology(state);
  const errs = issues.filter((i) => i.severity === 'error').length;
  const warns = issues.filter((i) => i.severity === 'warning').length;
  btn.classList.remove('has-errors', 'has-warnings', 'clean');
  if (errs > 0) {
    btn.classList.add('has-errors');
    btn.textContent = `⚠ ${errs} Error${warns ? ` · ${warns} Warn` : ''}`;
  } else if (warns > 0) {
    btn.classList.add('has-warnings');
    btn.textContent = `⚠ ${warns} Peringatan`;
  } else if (issues.length > 0) {
    btn.classList.add('clean');
    btn.textContent = `✓ Valid (${issues.length} Info)`;
  } else {
    btn.classList.add('clean');
    btn.textContent = '✓ Topologi Valid';
  }
}

export function openLinterModal() {
  const modal = $('#linterModal');
  const list = $('#linterList');
  if (!modal || !list) return;
  const issues = lintTopology(state);
  if (!issues.length) {
    list.innerHTML = '<div class="prop-empty"><b>Tidak ada masalah ditemukan.</b><br>Semua IP/CIDR, port, subnet, dan struktur konektivitas lolos pemeriksaan.</div>';
  } else {
    list.innerHTML = issues.map((iss, idx) => `
      <button type="button" class="linter-issue" data-issue-idx="${idx}">
        <span class="sev-pill sev-${iss.severity}">${esc(iss.severity)}</span>
        <div>
          <strong>${esc(iss.title)}</strong>
          <div class="linter-detail">${esc(iss.detail)}</div>
        </div>
      </button>
    `).join('');
    list.querySelectorAll('[data-issue-idx]').forEach((btn) => {
      btn.onclick = () => {
        const iss = issues[Number(btn.dataset.issueIdx)];
        modal.classList.remove('open');
        if (iss) focusTarget(iss.targetType, iss.targetId);
      };
    });
  }
  modal.classList.add('open');
}

export function initCanvasSearch() {
  const box = $('#canvasSearchBox');
  const inp = $('#canvasSearchInput');
  const res = $('#canvasSearchResults');
  const closeBtn = $('#closeCanvasSearchBtn');
  if (!box || !inp || !res) return;

  const renderHits = () => {
    const q = inp.value.toLowerCase().trim();
    if (!q) {
      res.innerHTML = '<div class="prop-empty prop-empty-compact">Ketik nama, IP, VLAN, vendor, atau catatan…</div>';
      return;
    }
    const hits = state.nodes.filter((n) => {
      const hay = [n.title, n.subtitle, n.ip, n.vlan, n.zone, n.vendor, n.model, n.note, ...(n.interfaces || []).map((i) => `${i.name} ${i.ip}`)].join(' ').toLowerCase();
      return hay.includes(q);
    });
    if (!hits.length) {
      res.innerHTML = '<div class="prop-empty prop-empty-compact">Perangkat tidak ditemukan.</div>';
      return;
    }
    res.innerHTML = hits.slice(0, 20).map((n) => `
      <button type="button" class="canvas-search-item" data-hit-id="${esc(n.id)}">
        <span>${esc(n.title)}</span>
        <small>${esc(n.ip || n.kind)}</small>
      </button>
    `).join('');
    res.querySelectorAll('[data-hit-id]').forEach((b) => {
      b.onclick = () => focusTarget('node', b.dataset.hitId);
    });
  };

  inp.addEventListener('input', renderHits);
  closeBtn?.addEventListener('click', () => box.classList.remove('open'));

  return {
    open() {
      box.classList.add('open');
      renderHits();
      inp.focus();
      inp.select();
    },
    close() {
      box.classList.remove('open');
    },
  };
}
