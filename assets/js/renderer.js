import { DEVICE_MAP, KINDICON, LINK_MEDIA, esc, icon } from './constants.js';
import {
  clearSelection,
  commitSnapshotBeforeChange,
  contentSnapshot,
  layers,
  markDirty,
  newNode,
  nextLinkId,
  normalizeLink,
  normalizeStroke,
  prefs,
  redoHistory,
  state,
  undoHistory,
} from './state.js';
import {
  computeBoundingBox,
  computeParallelLinkMap,
  connectorGeometry,
  findObjectsInBox,
  nearestAnchorOnNode,
  parseStrokePoints,
  pointSegmentDistance,
  snapMoveDelta,
  snapToGrid,
  translateStrokePath,
} from './geometry.js';
import { toast, uiConfirm, uiPrompt } from './dialogs.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

let canEditFn = () => true;
let onSelectionChangeCb = null;
let wireEndpointDrag = null;
let spaceHeld = false;
let panSession = null;
let selectionSession = null;
let freehandSession = null;
let eraserSession = null;
let suppressCanvasClick = false;
let suppressNodeClick = false;

export function setRendererDeps({ canEdit, onSelectionChange } = {}) {
  if (canEdit) canEditFn = canEdit;
  if (onSelectionChange) onSelectionChangeCb = onSelectionChange;
}

export function isSpaceHeld() { return spaceHeld; }

export function nodeSizeOf(n, sizeCache = null) {
  if (sizeCache && sizeCache.has(n.id)) return sizeCache.get(n.id);
  const el = document.querySelector(`.node[data-id="${CSS.escape(n.id)}"]`);
  const sz = {
    w: el?.offsetWidth || n.w || 168,
    h: el?.offsetHeight || n.h || 96,
  };
  if (sizeCache) sizeCache.set(n.id, sz);
  return sz;
}

export function applyViewportTransform() {
  const c = $('#canvas');
  const wrap = $('#canvasWrap');
  if (!c || !wrap) return;
  c.style.transform = `translate(${state.panX}px,${state.panY}px) scale(${state.zoom})`;
  const zl = $('#zoomLabel');
  if (zl) zl.textContent = Math.round(state.zoom * 100) + '%';
  wrap.style.setProperty('--grid-x', `${state.panX % 22}px`);
  wrap.style.setProperty('--grid-y', `${state.panY % 22}px`);
  wrap.style.backgroundSize = `${22 * state.zoom}px ${22 * state.zoom}px`;
  renderMinimap();
}

export function screenToWorld(clientX, clientY) {
  const r = $('#viewport').getBoundingClientRect();
  return {
    x: (clientX - r.left - state.panX) / state.zoom,
    y: (clientY - r.top - state.panY) / state.zoom,
  };
}

export function setZoom(z, clientX, clientY) {
  const vp = $('#viewport');
  const r = vp.getBoundingClientRect();
  const cx = clientX ?? (r.left + r.width / 2);
  const cy = clientY ?? (r.top + r.height / 2);
  const world = screenToWorld(cx, cy);
  state.zoom = Math.max(0.18, Math.min(2.5, z));
  state.panX = cx - r.left - world.x * state.zoom;
  state.panY = cy - r.top - world.y * state.zoom;
  applyViewportTransform();
}

export function fit() {
  const vp = $('#viewport');
  const cw = $('#canvas');
  if (!vp || !cw) return;
  const bbox = computeBoundingBox(state, (n) => nodeSizeOf(n), 40);
  const minX = Math.min(0, bbox.minX);
  const minY = Math.min(0, bbox.minY);
  const maxX = Math.max(1200, bbox.maxX);
  const maxY = Math.max(800, bbox.maxY);
  cw.style.width = Math.max(1200, maxX - minX) + 'px';
  cw.style.height = Math.max(800, maxY - minY) + 'px';
  const worldW = maxX - minX;
  const worldH = maxY - minY;
  const z = Math.min((vp.clientWidth - 100) / worldW, (vp.clientHeight - 130) / worldH, 1.12);
  state.zoom = Math.max(0.15, z);
  state.panX = (vp.clientWidth - worldW * state.zoom) / 2 - minX * state.zoom;
  state.panY = (vp.clientHeight - worldH * state.zoom) / 2 - minY * state.zoom;
  applyViewportTransform();
}

export function focusTarget(targetType, targetId) {
  const vp = $('#viewport');
  if (!vp) return;
  let cx = 400;
  let cy = 300;
  clearSelection();
  if (targetType === 'node') {
    const n = state.nodes.find((q) => q.id === targetId);
    if (!n) return;
    const sz = nodeSizeOf(n);
    cx = n.x + sz.w / 2;
    cy = n.y + sz.h / 2;
    state.selected = n.id;
    state.selectedNodes = [n.id];
  } else if (targetType === 'link') {
    const idx = Number(targetId);
    const l = state.links[idx];
    if (!l) return;
    const a = state.nodes.find((q) => q.id === l.from);
    const b = state.nodes.find((q) => q.id === l.to);
    if (a && b) {
      cx = (a.x + b.x) / 2 + 80;
      cy = (a.y + b.y) / 2 + 45;
    }
    state.selectedLink = idx;
  }
  const r = vp.getBoundingClientRect();
  state.zoom = Math.max(0.75, Math.min(1.2, state.zoom));
  state.panX = r.width / 2 - cx * state.zoom;
  state.panY = r.height / 2 - cy * state.zoom;
  draw();
  applyViewportTransform();
  if (targetType === 'node') {
    const el = document.querySelector(`.node[data-id="${CSS.escape(targetId)}"]`);
    if (el) {
      el.classList.add('search-hit');
      setTimeout(() => el.classList.remove('search-hit'), 1600);
    }
  }
}

export function renderMinimap() {
  const canvas = $('#minimapCanvas');
  const wrap = $('#minimapWrap');
  const vp = $('#viewport');
  if (!canvas || !wrap || !vp || wrap.classList.contains('hidden')) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const bbox = computeBoundingBox(state, (n) => nodeSizeOf(n), 80);
  const scale = Math.min((w - 8) / bbox.width, (h - 8) / bbox.height);
  const ox = (w - bbox.width * scale) / 2 - bbox.minX * scale;
  const oy = (h - bbox.height * scale) / 2 - bbox.minY * scale;

  // Zones
  ctx.strokeStyle = 'rgba(110, 168, 254, 0.45)';
  ctx.lineWidth = 1;
  for (const z of state.zones || []) {
    ctx.strokeRect(ox + z.x * scale, oy + z.y * scale, z.w * scale, z.h * scale);
  }
  // Links
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.6)';
  const nodeMap = new Map(state.nodes.map((n) => [n.id, n]));
  for (const l of state.links || []) {
    const a = nodeMap.get(l.from);
    const b = nodeMap.get(l.to);
    if (!a || !b) continue;
    ctx.beginPath();
    ctx.moveTo(ox + (a.x + 84) * scale, oy + (a.y + 48) * scale);
    ctx.lineTo(ox + (b.x + 84) * scale, oy + (b.y + 48) * scale);
    ctx.stroke();
  }
  // Nodes
  for (const n of state.nodes || []) {
    ctx.fillStyle = state.selected === n.id || state.selectedNodes.includes(n.id) ? '#38bdf8' : '#6ea8fe';
    ctx.fillRect(ox + n.x * scale, oy + n.y * scale, Math.max(4, (n.w || 168) * scale), Math.max(3, (n.h || 96) * scale));
  }

  // Current viewport box
  const vr = vp.getBoundingClientRect();
  const vx = -state.panX / state.zoom;
  const vy = -state.panY / state.zoom;
  const vw = vr.width / state.zoom;
  const vh = vr.height / state.zoom;
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(ox + vx * scale, oy + vy * scale, vw * scale, vh * scale);

  canvas._minimapTransform = { ox, oy, scale };
}

function clearAlignmentGuides() {
  document.querySelectorAll('.alignment-guide').forEach((el) => el.remove());
}

function showAlignmentGuides(g) {
  clearAlignmentGuides();
  if (!prefs.guidesEnabled || !g) return;
  const c = $('#canvas');
  if (g.x !== null) {
    const el = document.createElement('div');
    el.className = 'alignment-guide vertical';
    el.style.left = g.x + 'px';
    el.style.top = '0';
    el.style.height = Math.max(980, c.scrollHeight || 980) + 'px';
    c.append(el);
  }
  if (g.y !== null) {
    const el = document.createElement('div');
    el.className = 'alignment-guide horizontal';
    el.style.top = g.y + 'px';
    el.style.left = '0';
    el.style.width = Math.max(1500, c.scrollWidth || 1500) + 'px';
    c.append(el);
  }
}

export function updateNodeText(n) {
  const e = document.querySelector(`.node[data-id="${CSS.escape(n.id)}"]`);
  if (!e) return;
  e.querySelector('.node-title').textContent = n.title;
  let sub = e.querySelector('.node-sub');
  if (n.subtitle) {
    if (!sub) {
      sub = document.createElement('div');
      sub.className = 'node-sub';
      e.querySelector('.node-title').after(sub);
    }
    sub.textContent = n.subtitle;
  } else if (sub) {
    sub.remove();
  }
}

export function updateZoneText(z) {
  const titleEl = document.querySelector(`.zone[data-zone-id="${CSS.escape(z.id)}"] .zone-title`);
  if (!titleEl) return;
  titleEl.textContent = [z.title, z.cidr, z.vlan ? `VLAN ${z.vlan}` : ''].filter(Boolean).join(' · ');
}

function selectNode(id, additive = false) {
  state.selectedStroke = null;
  state.selectedStrokes = [];
  state.selectedLink = null;
  state.selectedLinks = [];
  if (additive) {
    const has = state.selectedNodes.includes(id);
    state.selectedNodes = has ? state.selectedNodes.filter((x) => x !== id) : [...state.selectedNodes, id];
    state.selected = state.selectedNodes.length === 1 ? state.selectedNodes[0] : null;
  } else {
    state.selectedNodes = [id];
    state.selected = id;
  }
  state.selectedZone = null;
  state.selectedZones = [];
  draw();
}

function mirrorWireControlFrame() {
  const base = $('#wires');
  const overlay = $('#wireControls');
  if (!base || !overlay) return;
  overlay.setAttribute('viewBox', base.getAttribute('viewBox') || '0 0 1500 980');
  for (const prop of ['left', 'top', 'width', 'height']) {
    overlay.style[prop] = base.style[prop];
  }
}

function renderWireWaypoints(svg, l, linkIndex, geometry) {
  if (!canEditFn() || state.selectedLink !== linkIndex || (state.selectedLinks || []).length > 0) return;
  geometry.points.forEach((pt, pointIndex) => {
    const h = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    h.setAttribute('class', 'wire-waypoint');
    h.setAttribute('cx', String(pt.x));
    h.setAttribute('cy', String(pt.y));
    h.setAttribute('r', '7');
    h.setAttribute('data-link-index', String(linkIndex));
    h.setAttribute('data-point-index', String(pointIndex));
    h.setAttribute('tabindex', '0');
    h.setAttribute('role', 'slider');
    h.setAttribute('aria-label', `Titik belok koneksi ${pointIndex + 1}`);
    h.setAttribute('title', 'Tarik untuk memindahkan titik belok');
    h.addEventListener('pointerdown', (ev) => startWirePointDrag(ev, linkIndex, pointIndex));
    svg.append(h);
  });
}

function renderWireEndpointHandles(svg, l, linkIndex, geometry) {
  if (!canEditFn() || state.selectedLink !== linkIndex || (state.selectedLinks || []).length > 0) return;
  for (const [end, x, y] of [['from', geometry.ax, geometry.ay], ['to', geometry.bx, geometry.by]]) {
    const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    group.setAttribute('class', 'wire-endpoint-group');
    const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c.setAttribute('class', 'wire-endpoint-handle');
    c.setAttribute('cx', String(x));
    c.setAttribute('cy', String(y));
    c.setAttribute('r', '8');
    c.setAttribute('tabindex', '0');
    c.setAttribute('role', 'slider');
    c.setAttribute('aria-label', end === 'from' ? 'Ubah titik awal koneksi' : 'Ubah titik akhir koneksi');
    c.setAttribute('title', `Tarik ujung ${end === 'from' ? 'awal' : 'akhir'} ke sisi perangkat lain`);
    c.addEventListener('pointerdown', (ev) => startWireEndpointDrag(ev, linkIndex, end, c));
    group.append(c);
    const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    dot.setAttribute('class', 'wire-endpoint-core');
    dot.setAttribute('cx', String(x));
    dot.setAttribute('cy', String(y));
    dot.setAttribute('r', '2.5');
    group.append(dot);
    svg.append(group);
  }
}

function linkGeometryFor(l, idx, parallelMap, sizeCache = null) {
  const a = state.nodes.find((n) => n.id === l.from);
  const b = state.nodes.find((n) => n.id === l.to);
  if (!a || !b) return null;
  const sa = nodeSizeOf(a, sizeCache);
  const sb = nodeSizeOf(b, sizeCache);
  const pInfo = parallelMap.get(idx) || { parallelIndex: 0, parallelTotal: 1 };
  return connectorGeometry(a, b, sa.w, sa.h, sb.w, sb.h, l, {
    snapEnabled: prefs.snapEnabled,
    wireEndpointDrag,
    parallelIndex: pInfo.parallelIndex,
    parallelTotal: pInfo.parallelTotal,
    obstacles: state.nodes,
  });
}

function addWireWaypoint(ev, l) {
  if (!canEditFn()) return;
  const idx = state.links.indexOf(l);
  if (idx < 0) return;
  const parallelMap = computeParallelLinkMap(state.links);
  const g = linkGeometryFor(l, idx, parallelMap);
  if (!g) return;
  const p = screenToWorld(ev.clientX, ev.clientY);
  const points = (Array.isArray(l.points) ? l.points : g.autoPoints).map((q) => ({ x: Number(q.x), y: Number(q.y) }));
  const route = [{ x: g.ax, y: g.ay }, ...points, { x: g.bx, y: g.by }];
  let best = { distance: Infinity, index: 0 };
  for (let i = 0; i < route.length - 1; i++) {
    const dist = pointSegmentDistance(p.x, p.y, route[i].x, route[i].y, route[i + 1].x, route[i + 1].y);
    if (dist < best.distance) best = { distance: dist, index: i };
  }
  points.splice(best.index, 0, { x: p.x, y: p.y });
  l.points = points;
  clearSelection();
  state.selectedLink = idx;
  markDirty();
  draw();
  toast('Titik belok ditambahkan · tarik titik biru untuk mengatur jalur');
}

function startWirePointDrag(ev, linkIndex, pointIndex) {
  if (ev.button !== 0 || !canEditFn()) return;
  ev.preventDefault();
  ev.stopPropagation();
  ev.stopImmediatePropagation();
  const l = state.links[linkIndex];
  if (!l) return;
  const parallelMap = computeParallelLinkMap(state.links);
  const g = linkGeometryFor(l, linkIndex, parallelMap);
  if (!g) return;
  const hadPoints = Array.isArray(l.points);
  const before = contentSnapshot();
  if (!hadPoints) l.points = g.autoPoints.map((p) => ({ x: p.x, y: p.y }));
  clearSelection();
  state.selectedLink = linkIndex;
  const offset = screenToWorld(ev.clientX, ev.clientY);
  const orig = { ...l.points[pointIndex] };
  let moved = false;

  function move(me) {
    if (me.pointerId !== ev.pointerId) return;
    me.preventDefault();
    const now = screenToWorld(me.clientX, me.clientY);
    const x = orig.x + (now.x - offset.x);
    const y = orig.y + (now.y - offset.y);
    if (Math.abs(x - orig.x) + Math.abs(y - orig.y) > 0.1) moved = true;
    l.points[pointIndex] = { x, y };
    redrawWires();
  }
  function up(me) {
    if (me && me.pointerId !== ev.pointerId) return;
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', up, true);
    if (!moved && !hadPoints) delete l.points;
    if (moved) {
      commitSnapshotBeforeChange(before);
      toast('Titik koneksi dipindahkan · Ctrl+Z untuk undo');
    }
    draw();
  }
  window.addEventListener('pointermove', move, { capture: true, passive: false });
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
}

function nodeHitAtClient(clientX, clientY) {
  const nodes = [...document.querySelectorAll('.node')];
  for (let i = nodes.length - 1; i >= 0; i--) {
    const el = nodes[i];
    const r = el.getBoundingClientRect();
    if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
      return el.dataset.id;
    }
  }
  return null;
}

function anchorFromPointer(nodeId, world) {
  const n = state.nodes.find((q) => q.id === nodeId);
  if (!n) return null;
  const sz = nodeSizeOf(n);
  return nearestAnchorOnNode(n, sz.w, sz.h, world.x, world.y);
}

function startWireEndpointDrag(ev, linkIndex, end, handle) {
  if (ev.button !== 0 || !canEditFn()) return;
  const link = state.links[linkIndex];
  if (!link) return;
  ev.preventDefault();
  ev.stopPropagation();
  ev.stopImmediatePropagation();
  const before = contentSnapshot();
  const originId = end === 'from' ? link.from : link.to;
  const anchorKey = end === 'from' ? 'fromAnchor' : 'toAnchor';
  const origAnchor = link[anchorKey] ? { ...link[anchorKey] } : undefined;
  clearSelection();
  state.selectedLink = linkIndex;
  const start = screenToWorld(ev.clientX, ev.clientY);
  wireEndpointDrag = { link, end, x: start.x, y: start.y };
  let moved = false;
  handle.classList.add('dragging');

  function move(me) {
    if (me.pointerId !== ev.pointerId) return;
    me.preventDefault();
    const p = screenToWorld(me.clientX, me.clientY);
    if (Math.abs(p.x - start.x) + Math.abs(p.y - start.y) > 1) moved = true;
    wireEndpointDrag = { link, end, x: p.x, y: p.y };
    redrawWires();
  }
  function up(me) {
    if (me && me.pointerId !== ev.pointerId) return;
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', up, true);
    handle.classList.remove('dragging');
    const p = me ? screenToWorld(me.clientX, me.clientY) : start;
    const hit = nodeHitAtClient(me?.clientX ?? ev.clientX, me?.clientY ?? ev.clientY);
    const otherEnd = end === 'from' ? 'to' : 'from';
    let targetId = originId;
    if (hit && hit !== link[otherEnd]) targetId = hit;
    else if (hit === link[otherEnd] && hit !== originId) targetId = hit;

    if (targetId === link[otherEnd] && targetId !== originId) {
      wireEndpointDrag = null;
      draw();
      toast('Koneksi tidak dapat menghubungkan perangkat ke dirinya sendiri');
      return;
    }
    const anchor = anchorFromPointer(targetId, p);
    if (anchor) {
      link[end] = targetId;
      link[anchorKey] = { x: anchor.x, y: anchor.y };
    }
    wireEndpointDrag = null;
    if (moved || targetId !== originId) {
      commitSnapshotBeforeChange(before);
      toast(targetId !== originId ? 'Ujung koneksi dipindahkan ke perangkat lain' : 'Titik sambung diperbarui · Ctrl+Z untuk undo');
    } else if (origAnchor) {
      link[anchorKey] = origAnchor;
    } else {
      delete link[anchorKey];
    }
    draw();
  }
  window.addEventListener('pointermove', move, { capture: true, passive: false });
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
}

function editCanvasWireLabel(link, labelEl) {
  if (!canEditFn()) {
    toast('Akun Anda hanya dapat melihat diagram');
    return;
  }
  const existing = $('#wireLabelEditor');
  if (existing) existing.remove();
  const input = document.createElement('input');
  input.id = 'wireLabelEditor';
  input.className = 'wire-label-edit';
  input.type = 'text';
  input.value = link.label || '';
  input.setAttribute('aria-label', 'Keterangan garis penghubung');
  const x = Number(labelEl.getAttribute('x'));
  const y = Number(labelEl.getAttribute('y'));
  input.style.left = x + 'px';
  input.style.top = y + 'px';
  $('#canvas').append(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    if (save) {
      const next = input.value.trim();
      if (next !== String(link.label || '')) {
        link.label = next;
        markDirty();
        draw();
        toast('Label koneksi diperbarui');
      }
    }
    input.remove();
  };
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
    else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
}

function renderLinkElement(svg, wireControls, l, idx, parallelMap, sizeCache) {
  const geom = linkGeometryFor(l, idx, parallelMap, sizeCache);
  if (!geom) return;
  const { d, ax, ay, bx, by, labelPos, fromSide, toSide } = geom;
  const media = LINK_MEDIA[l.media] || LINK_MEDIA.copper;
  const isSel = state.selectedLink === idx;
  const isMulti = (state.selectedLinks || []).includes(idx);

  const onWireClick = (ev) => {
    ev.stopPropagation();
    if (ev.altKey) { addWireWaypoint(ev, l); return; }
    if (ev.shiftKey) {
      state.selectedLinks = state.selectedLinks || [];
      state.selectedLinks = state.selectedLinks.includes(idx)
        ? state.selectedLinks.filter((x) => x !== idx)
        : [...state.selectedLinks, idx];
      state.selectedLink = state.selectedLinks.length === 1 ? state.selectedLinks[0] : null;
    } else {
      clearSelection();
      state.selectedLink = idx;
    }
    draw();
  };

  // Transparent wide hit-target for easy selection
  const hit = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  hit.setAttribute('d', d);
  hit.setAttribute('class', 'wire-hit');
  hit.setAttribute('data-link-index', String(idx));
  hit.addEventListener('click', onWireClick);
  hit.addEventListener('dblclick', (ev) => { ev.preventDefault(); ev.stopPropagation(); addWireWaypoint(ev, l); });
  svg.append(hit);

  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', d);
  p.setAttribute('class', 'wire' + (isSel ? ' selected-wire' : '') + (isMulti ? ' multi-selected-wire' : ''));
  p.setAttribute('data-link-index', String(idx));
  p.style.stroke = media.color;
  p.style.strokeWidth = String(media.width);
  if (media.dash) p.style.strokeDasharray = media.dash;
  p.addEventListener('click', onWireClick);
  p.addEventListener('dblclick', (ev) => { ev.preventDefault(); ev.stopPropagation(); addWireWaypoint(ev, l); });
  svg.append(p);

  renderWireWaypoints(svg, l, idx, geom);
  renderWireEndpointHandles(wireControls, l, idx, geom);

  // Port labels when physical layer is active
  if (layers.physical) {
    if (l.fromPort) {
      const pt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      pt.setAttribute('x', String(ax + (fromSide === 'left' ? -8 : 8)));
      pt.setAttribute('y', String(ay + (fromSide === 'bottom' ? 12 : -6)));
      pt.setAttribute('text-anchor', fromSide === 'left' ? 'end' : 'start');
      pt.setAttribute('class', 'wire-port-tag');
      pt.textContent = l.fromPort;
      svg.append(pt);
    }
    if (l.toPort) {
      const pt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      pt.setAttribute('x', String(bx + (toSide === 'left' ? -8 : 8)));
      pt.setAttribute('y', String(by + (toSide === 'bottom' ? 12 : -6)));
      pt.setAttribute('text-anchor', toSide === 'left' ? 'end' : 'start');
      pt.setAttribute('class', 'wire-port-tag');
      pt.textContent = l.toPort;
      svg.append(pt);
    }
  }

  // Combined center label (positioned at true polyline midpoint!)
  const labelChunks = [];
  if (l.label) labelChunks.push(l.label);
  if (layers.physical && l.speed) labelChunks.push(l.speed);
  if (layers.vlan && l.vlan) labelChunks.push(`V${l.vlan}`);
  const displayLabel = labelChunks.join(' · ');

  if (displayLabel || isSel) {
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('x', String(labelPos.x));
    t.setAttribute('y', String(labelPos.y - 7));
    t.setAttribute('text-anchor', 'middle');
    t.setAttribute('class', 'wire-label');
    t.setAttribute('data-link-index', String(idx));
    t.setAttribute('tabindex', '0');
    t.setAttribute('role', 'button');
    t.setAttribute('aria-label', `Edit label koneksi ${displayLabel || idx + 1}`);
    t.setAttribute('title', 'Klik dua kali untuk mengedit label');
    t.textContent = displayLabel || '···';
    if (!displayLabel) t.style.opacity = '0.45';
    t.addEventListener('dblclick', (ev) => { ev.preventDefault(); ev.stopPropagation(); editCanvasWireLabel(l, t); });
    t.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === 'F2') { ev.preventDefault(); editCanvasWireLabel(l, t); } });
    svg.append(t);
  }
}

function renderAllLinks(svg, wireControls, sizeCache = null) {
  const parallelMap = computeParallelLinkMap(state.links);
  for (let i = 0; i < state.links.length; i++) {
    renderLinkElement(svg, wireControls, state.links[i], i, parallelMap, sizeCache);
  }
}

function renderStrokes(svg) {
  if (!layers.annotations) return;
  (state.strokes || []).forEach((st, i) => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', st.d);
    path.setAttribute('class', 'freehand-path' + (state.selectedStroke === i ? ' selected-stroke' : '') + ((state.selectedStrokes || []).includes(i) ? ' multi-selected-stroke' : ''));
    path.setAttribute('stroke', st.color || '#f5ad4e');
    path.setAttribute('stroke-width', String(st.width || 3));
    path.dataset.strokeIndex = String(i);
    path.setAttribute('title', canEditFn() ? 'Klik untuk memilih · tarik untuk memindahkan' : 'Coretan anotasi');
    path.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || spaceHeld || state.tool !== 'select') return;
      ev.preventDefault();
      ev.stopPropagation();
      const idx = Number(path.dataset.strokeIndex);
      if (ev.shiftKey) {
        state.selectedStrokes = state.selectedStrokes || [];
        state.selectedStrokes = state.selectedStrokes.includes(idx)
          ? state.selectedStrokes.filter((x) => x !== idx)
          : [...state.selectedStrokes, idx];
        state.selectedStroke = state.selectedStrokes.length === 1 ? state.selectedStrokes[0] : null;
        state.selectedLink = null;
        draw();
        return;
      }
      clearSelection();
      state.selectedStroke = idx;
      if (!canEditFn()) { draw(); return; }
      const start = screenToWorld(ev.clientX, ev.clientY);
      const original = state.strokes[idx].d;
      const before = contentSnapshot();
      let moved = false;
      path.setPointerCapture?.(ev.pointerId);
      function move(e) {
        const now = screenToWorld(e.clientX, e.clientY);
        const dx = now.x - start.x;
        const dy = now.y - start.y;
        if (Math.abs(dx) + Math.abs(dy) > 0.5) moved = true;
        state.strokes[idx].d = translateStrokePath(original, dx, dy);
        state.strokes[idx]._pts = parseStrokePoints(state.strokes[idx].d);
        path.setAttribute('d', state.strokes[idx].d);
      }
      function up() {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        if (moved) {
          commitSnapshotBeforeChange(before);
          toast('Coretan dipindahkan · Ctrl+Z untuk undo');
        }
        draw();
      }
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
    svg.append(path);
  });

  if (canEditFn() && state.selectedStroke !== null && state.strokes?.[state.selectedStroke]) {
    const st = state.strokes[state.selectedStroke];
    const pts = st._pts && st._pts.length ? st._pts : parseStrokePoints(st.d);
    if (!pts.length) return;
    const xs = pts.map((q) => q.x);
    const ys = pts.map((q) => q.y);
    const x1 = Math.min(...xs);
    const y1 = Math.min(...ys);
    const x2 = Math.max(...xs);
    const y2 = Math.max(...ys);
    const pad = 8;

    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', x1 - pad);
    rect.setAttribute('y', y1 - pad);
    rect.setAttribute('width', Math.max(1, x2 - x1) + pad * 2);
    rect.setAttribute('height', Math.max(1, y2 - y1) + pad * 2);
    rect.setAttribute('fill', '#38e8ff');
    rect.setAttribute('fill-opacity', '.045');
    rect.setAttribute('stroke', '#38e8ff');
    rect.setAttribute('stroke-dasharray', '5 4');
    rect.setAttribute('pointer-events', 'none');
    svg.append(rect);

    const activePath = svg.querySelector(`.freehand-path[data-stroke-index="${state.selectedStroke}"]`);

    // Resize handles (lightweight SVG update during drag, commit on pointerup)
    const handles = [
      ['nw', x1 - pad, y1 - pad], ['n', (x1 + x2) / 2, y1 - pad], ['ne', x2 + pad, y1 - pad],
      ['e', x2 + pad, (y1 + y2) / 2], ['se', x2 + pad, y2 + pad], ['s', (x1 + x2) / 2, y2 + pad],
      ['sw', x1 - pad, y2 + pad], ['w', x1 - pad, (y1 + y2) / 2],
    ];
    handles.forEach(([dir, hx, hy]) => {
      const h = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      h.setAttribute('x', hx - 5);
      h.setAttribute('y', hy - 5);
      h.setAttribute('width', '10');
      h.setAttribute('height', '10');
      h.setAttribute('rx', '2');
      h.setAttribute('fill', '#eafcff');
      h.setAttribute('stroke', '#0891b2');
      h.setAttribute('stroke-width', '1.5');
      h.style.cursor = ({ nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' })[dir];
      h.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0 || !canEditFn()) return;
        ev.preventDefault();
        ev.stopPropagation();
        const before = contentSnapshot();
        const start = screenToWorld(ev.clientX, ev.clientY);
        const basePts = pts.map((q) => ({ ...q }));
        let changed = false;
        const moving = (dir.includes('e') ? 'e' : dir.includes('w') ? 'w' : '') + (dir.includes('s') ? 's' : dir.includes('n') ? 'n' : '');
        function move(me) {
          const now = screenToWorld(me.clientX, me.clientY);
          const dx = now.x - start.x;
          const dy = now.y - start.y;
          let left = x1; let right = x2; let top = y1; let bottom = y2;
          if (moving.includes('e')) right = Math.max(left + 8, x2 + dx);
          if (moving.includes('w')) left = Math.min(right - 8, x1 + dx);
          if (moving.includes('s')) bottom = Math.max(top + 8, y2 + dy);
          if (moving.includes('n')) top = Math.min(bottom - 8, y1 + dy);
          const sx = (x2 - x1) < 1 ? 1 : (right - left) / (x2 - x1);
          const sy = (y2 - y1) < 1 ? 1 : (bottom - top) / (y2 - y1);
          st.d = basePts.map((q, k) => (k === 0 ? 'M ' : ' L ') + Number((left + (q.x - x1) * sx).toFixed(2)) + ' ' + Number((top + (q.y - y1) * sy).toFixed(2))).join('');
          st._pts = parseStrokePoints(st.d);
          changed = true;
          if (activePath) activePath.setAttribute('d', st.d);
        }
        function up() {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          if (changed) {
            commitSnapshotBeforeChange(before);
            toast('Ukuran coretan diubah · Ctrl+Z untuk undo');
          }
          draw();
        }
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      });
      svg.append(h);
    });

    // Rotate handle
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const rotateY = y1 - pad - 27;
    const rotLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    rotLine.setAttribute('x1', cx); rotLine.setAttribute('y1', y1 - pad);
    rotLine.setAttribute('x2', cx); rotLine.setAttribute('y2', rotateY);
    rotLine.setAttribute('class', 'stroke-handle-line');
    svg.append(rotLine);

    const rot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    rot.setAttribute('cx', cx); rot.setAttribute('cy', rotateY); rot.setAttribute('r', '7');
    rot.setAttribute('class', 'stroke-rotate-handle');
    rot.setAttribute('title', 'Tarik untuk memutar coretan');
    rot.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || !canEditFn()) return;
      ev.preventDefault();
      ev.stopPropagation();
      const before = contentSnapshot();
      const center = { x: cx, y: cy };
      const start = screenToWorld(ev.clientX, ev.clientY);
      const startAngle = Math.atan2(start.y - center.y, start.x - center.x);
      const basePts = pts.map((q) => ({ ...q }));
      let changed = false;
      function move(me) {
        const now = screenToWorld(me.clientX, me.clientY);
        const angle = Math.atan2(now.y - center.y, now.x - center.x) - startAngle;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        st.d = basePts.map((q, k) => {
          const dx = q.x - center.x;
          const dy = q.y - center.y;
          return (k === 0 ? 'M ' : ' L ') + Number((center.x + dx * cos - dy * sin).toFixed(2)) + ' ' + Number((center.y + dx * sin + dy * cos).toFixed(2));
        }).join('');
        st._pts = parseStrokePoints(st.d);
        changed = true;
        if (activePath) activePath.setAttribute('d', st.d);
      }
      function up() {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        if (changed) {
          commitSnapshotBeforeChange(before);
          toast('Coretan diputar · Ctrl+Z untuk undo');
        }
        draw();
      }
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
    svg.append(rot);
  }
}

export function redrawWires() {
  const svg = $('#wires');
  const wireControls = $('#wireControls');
  if (!svg) return;
  svg.innerHTML = '';
  if (wireControls) wireControls.innerHTML = '';
  mirrorWireControlFrame();
  const sizeCache = new Map();
  renderAllLinks(svg, wireControls, sizeCache);
  renderStrokes(svg);
}

export function draw() {
  const nd = $('#nodes');
  const zd = $('#zones');
  const svg = $('#wires');
  if (!nd || !zd || !svg) return;
  nd.innerHTML = '';
  zd.innerHTML = '';

  if (layers.zones) {
    for (const z of state.zones) {
      const e = document.createElement('div');
      e.className = 'zone'
        + (state.selectedZone === z.id ? ' selected' : (state.selectedZones?.includes(z.id) ? ' multi-selected' : ''));
      e.dataset.zoneId = z.id;
      Object.assign(e.style, { left: z.x + 'px', top: z.y + 'px', width: z.w + 'px', height: z.h + 'px' });
      if (z.color) e.style.setProperty('--zone-border', z.color);
      const zoneLbl = [z.title, z.cidr, z.vlan ? `VLAN ${z.vlan}` : ''].filter(Boolean).join(' · ');
      e.innerHTML = `<div class="zone-title" title="Tarik untuk memindahkan area">${esc(zoneLbl)}</div><button class="zone-resize" type="button" aria-label="Ubah ukuran area" title="Tarik untuk mengubah ukuran"></button>`;
      e.addEventListener('pointerdown', zonePointerDown);
      e.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (state.selectedZone !== z.id) {
          clearSelection();
          state.selectedZones = [z.id];
          state.selectedZone = z.id;
          draw();
        }
      });
      zd.append(e);
    }
  }

  const sizeCache = new Map();
  const sortedNodes = [...state.nodes].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));
  for (const n of sortedNodes) {
    const e = document.createElement('div');
    e.className = 'node'
      + (state.selected === n.id ? ' selected' : (state.selectedNodes.includes(n.id) ? ' multi-selected' : ''))
      + (n.locked ? ' locked' : '');
    e.dataset.id = n.id;
    e.dataset.kind = n.kind;
    e.style.left = n.x + 'px';
    e.style.top = n.y + 'px';
    if (n.w) e.style.width = n.w + 'px';
    if (n.h) e.style.height = n.h + 'px';
    if (n.color) e.style.borderColor = n.color;

    const badges = [];
    if (layers.logical && n.ip) badges.push(`<span class="node-ip-badge">${esc(n.ip)}</span>`);
    if (layers.vlan && n.vlan) badges.push(`<span class="node-vlan-badge">V${esc(n.vlan)}</span>`);

    const showResize = state.selected === n.id && state.selectedNodes.length === 1 && canEditFn() && !n.locked;
    e.innerHTML = `
      <div class="node-icon">${icon(KINDICON[n.kind] || 'box')}</div>
      <div class="node-title">${esc(n.title)}</div>
      ${n.subtitle ? `<div class="node-sub">${esc(n.subtitle)}</div>` : ''}
      ${badges.length ? `<div class="node-badges">${badges.join('')}</div>` : ''}
      <i class="node-port port-top"></i>
      <i class="node-port port-right"></i>
      <i class="node-port port-bottom"></i>
      <i class="node-port port-left"></i>
      ${showResize ? ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((dir) => `<button class="node-resize-handle ${dir}" data-resize-dir="${dir}" title="Tarik untuk mengubah ukuran" aria-label="Ubah ukuran perangkat"></button>`).join('') : ''}
    `;

    e.querySelectorAll('.node-resize-handle').forEach((handle) => {
      handle.addEventListener('pointerdown', (ev) => resizeNodePointerDown(ev, n, handle.dataset.resizeDir, handle));
    });
    e.addEventListener('pointerdown', nodePointerDown);
    e.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (suppressNodeClick) { suppressNodeClick = false; return; }
      if (state.connectMode) { chooseConnect(n.id); return; }
      selectNode(n.id, ev.shiftKey);
    });
    nd.append(e);
    sizeCache.set(n.id, { w: e.offsetWidth || n.w || 168, h: e.offsetHeight || n.h || 96 });
  }

  svg.innerHTML = '';
  const bbox = computeBoundingBox(state, (n) => nodeSizeOf(n, sizeCache), 80);
  const minWX = Math.min(0, bbox.minX);
  const minWY = Math.min(0, bbox.minY);
  const maxWX = Math.max(1500, bbox.maxX);
  const maxWY = Math.max(980, bbox.maxY);
  svg.setAttribute('viewBox', `${minWX} ${minWY} ${maxWX - minWX} ${maxWY - minWY}`);
  svg.style.left = minWX + 'px';
  svg.style.top = minWY + 'px';
  svg.style.width = (maxWX - minWX) + 'px';
  svg.style.height = (maxWY - minWY) + 'px';
  mirrorWireControlFrame();

  const wireControls = $('#wireControls');
  if (wireControls) wireControls.innerHTML = '';
  renderAllLinks(svg, wireControls, sizeCache);
  renderStrokes(svg);

  $('#nodeCount').textContent = state.nodes.length + ' perangkat';
  $('#linkCount').textContent = state.links.length + ' koneksi';
  renderMinimap();
  onSelectionChangeCb?.();
}

function resizeNodePointerDown(ev, n, dir, handle) {
  if (ev.button !== 0 || !canEditFn() || n.locked || !handle || !n) return;
  ev.preventDefault();
  ev.stopPropagation();
  ev.stopImmediatePropagation();
  const el = handle.closest('.node');
  if (!el) return;
  try { handle.setPointerCapture?.(ev.pointerId); } catch {}
  const startX = ev.clientX;
  const startY = ev.clientY;
  const orig = { x: n.x, y: n.y, w: el.offsetWidth, h: el.offsetHeight };
  const before = contentSnapshot();
  let changed = false;

  function move(me) {
    if (me.pointerId !== ev.pointerId) return;
    me.preventDefault();
    const dx = (me.clientX - startX) / (state.zoom || 1);
    const dy = (me.clientY - startY) / (state.zoom || 1);
    let x = orig.x; let y = orig.y; let w = orig.w; let h = orig.h;
    if (dir.includes('e')) w = Math.max(100, Math.min(900, orig.w + dx));
    if (dir.includes('s')) h = Math.max(92, Math.min(600, orig.h + dy));
    if (dir.includes('w')) { w = Math.max(100, Math.min(900, orig.w - dx)); x = orig.x + orig.w - w; }
    if (dir.includes('n')) { h = Math.max(92, Math.min(600, orig.h - dy)); y = orig.y + orig.h - h; }
    if (prefs.snapEnabled) {
      if (dir.includes('w')) { const right = orig.x + orig.w; x = snapToGrid(x, true); w = Math.max(100, right - x); }
      if (dir.includes('n')) { const bottom = orig.y + orig.h; y = snapToGrid(y, true); h = Math.max(92, bottom - y); }
      if (dir.includes('e')) w = Math.max(100, snapToGrid(w, true));
      if (dir.includes('s')) h = Math.max(92, snapToGrid(h, true));
    }
    n.x = x; n.y = y; n.w = w; n.h = h;
    el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.width = w + 'px'; el.style.height = h + 'px';
    changed = true;
    redrawWires();
  }
  function up(me) {
    if (me && me.pointerId !== ev.pointerId) return;
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', up, true);
    if (changed) {
      commitSnapshotBeforeChange(before);
      toast('Ukuran perangkat diubah · Ctrl+Z untuk undo');
    }
    draw();
  }
  window.addEventListener('pointermove', move, { capture: true, passive: false });
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
}

function nodePointerDown(ev) {
  if (!canEditFn()) {
    if (spaceHeld) ev.preventDefault();
    return;
  }
  if (ev.target?.closest?.('.node-resize-handle')) {
    ev.preventDefault();
    ev.stopPropagation();
    return;
  }
  if (ev.button !== 0 || spaceHeld || state.connectMode) {
    if (spaceHeld) ev.preventDefault();
    return;
  }
  const el = ev.currentTarget;
  const id = el.dataset.id;
  ev.stopPropagation();
  if (ev.shiftKey) return;

  const targetNode = state.nodes.find((x) => x.id === id);
  if (!targetNode) return;
  if (targetNode.locked) {
    selectNode(id, false);
    return;
  }

  if (!state.selectedNodes.includes(id) || state.selectedNodes.length + state.selectedZones.length + (state.selectedStrokes?.length || 0) < 2) {
    clearSelection();
    state.selected = id;
    state.selectedNodes = [id];
    $$('.node').forEach((nodeEl) => {
      nodeEl.classList.toggle('selected', nodeEl.dataset.id === id);
      nodeEl.classList.remove('multi-selected');
    });
    $$('.zone').forEach((zoneEl) => zoneEl.classList.remove('multi-selected'));
    onSelectionChangeCb?.();
  }

  const movingIds = state.selectedNodes.includes(id)
    ? state.selectedNodes.filter((mid) => !state.nodes.find((q) => q.id === mid)?.locked)
    : [id];
  const movingZoneIds = (state.selectedZones || []).filter((zid) => !state.zones.find((q) => q.id === zid)?.locked);
  const movingStrokeIdx = [...(state.selectedStrokes || [])];
  const originals = movingIds.map((mid) => {
    const item = state.nodes.find((x) => x.id === mid);
    return item ? { id: mid, x: item.x, y: item.y } : null;
  }).filter(Boolean);
  const zoneOriginals = movingZoneIds.map((zid) => {
    const item = state.zones.find((x) => x.id === zid);
    return item ? { id: zid, x: item.x, y: item.y } : null;
  }).filter(Boolean);
  const strokeOriginals = movingStrokeIdx.map((idx) => {
    const st = state.strokes?.[idx];
    return st ? { idx, d: st.d } : null;
  }).filter(Boolean);
  const movingSet = new Set(movingIds);
  const waypointOriginals = state.links
    .map((l, idx) => (movingSet.has(l.from) && movingSet.has(l.to) && Array.isArray(l.points)
      ? { idx, points: l.points.map((pt) => ({ x: pt.x, y: pt.y })) }
      : null))
    .filter(Boolean);

  const startX = ev.clientX;
  const startY = ev.clientY;
  let changed = false;
  const primary = originals.find((o) => o.id === id) || originals[0];
  const primarySz = primary ? nodeSizeOf({ id: primary.id }) : { w: 168, h: 96 };
  const before = contentSnapshot();
  el.setPointerCapture?.(ev.pointerId);

  function move(e) {
    let dx = (e.clientX - startX) / state.zoom;
    let dy = (e.clientY - startY) / state.zoom;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      changed = true;
      suppressNodeClick = true;
    }
    if (primary) {
      const targetX = primary.x + dx;
      const targetY = primary.y + dy;
      const snap = snapMoveDelta(targetX, targetY, primarySz.w, primarySz.h, movingIds, state.nodes, (q) => nodeSizeOf(q), prefs.snapEnabled);
      dx = snap.x - primary.x;
      dy = snap.y - primary.y;
      showAlignmentGuides(snap.guides);
    }
    for (const o of originals) {
      const item = state.nodes.find((x) => x.id === o.id);
      if (!item) continue;
      item.x = o.x + dx;
      item.y = o.y + dy;
      const nodeEl = document.querySelector(`.node[data-id="${CSS.escape(item.id)}"]`);
      if (nodeEl) { nodeEl.style.left = item.x + 'px'; nodeEl.style.top = item.y + 'px'; }
    }
    for (const o of zoneOriginals) {
      const item = state.zones.find((x) => x.id === o.id);
      if (!item) continue;
      item.x = snapToGrid(o.x + dx, prefs.snapEnabled);
      item.y = snapToGrid(o.y + dy, prefs.snapEnabled);
      const zoneEl = document.querySelector(`.zone[data-zone-id="${CSS.escape(item.id)}"]`);
      if (zoneEl) { zoneEl.style.left = item.x + 'px'; zoneEl.style.top = item.y + 'px'; }
    }
    for (const o of strokeOriginals) {
      const st = state.strokes?.[o.idx];
      if (!st) continue;
      st.d = translateStrokePath(o.d, dx, dy);
      st._pts = parseStrokePoints(st.d);
    }
    for (const w of waypointOriginals) {
      const l = state.links[w.idx];
      if (!l) continue;
      l.points = w.points.map((pt) => ({ x: pt.x + dx, y: pt.y + dy }));
    }
    redrawWires();
  }
  function up() {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    clearAlignmentGuides();
    if (changed) {
      commitSnapshotBeforeChange(before);
      setTimeout(() => { suppressNodeClick = false; }, 0);
    }
    draw();
  }
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

function zonePointerDown(ev) {
  if (!canEditFn() || ev.button !== 0) return;
  ev.stopPropagation();
  const el = ev.currentTarget;
  const z = state.zones.find((x) => x.id === el.dataset.zoneId);
  if (!z) return;
  const resize = ev.target.closest('.zone-resize');
  const title = ev.target.closest('.zone-title');
  if (!resize && !title) {
    clearSelection();
    state.selectedZones = [z.id];
    state.selectedZone = z.id;
    draw();
    return;
  }
  if (z.locked) {
    clearSelection();
    state.selectedZones = [z.id];
    state.selectedZone = z.id;
    draw();
    return;
  }

  ev.preventDefault();
  const before = contentSnapshot();
  const startX = ev.clientX;
  const startY = ev.clientY;
  const orig = { x: z.x, y: z.y, w: z.w, h: z.h };
  let changed = false;
  el.setPointerCapture?.(ev.pointerId);

  function move(e) {
    const dx = (e.clientX - startX) / state.zoom;
    const dy = (e.clientY - startY) / state.zoom;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) changed = true;
    if (resize) {
      z.w = Math.max(180, Math.min(5000, orig.w + dx));
      z.h = Math.max(120, Math.min(5000, orig.h + dy));
      el.style.width = z.w + 'px';
      el.style.height = z.h + 'px';
    } else {
      z.x = orig.x + dx;
      z.y = orig.y + dy;
      el.style.left = z.x + 'px';
      el.style.top = z.y + 'px';
    }
  }
  function up() {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    clearSelection();
    state.selectedZones = [z.id];
    state.selectedZone = z.id;
    if (changed) commitSnapshotBeforeChange(before);
    draw();
  }
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

export async function chooseConnect(id) {
  if (!canEditFn()) return;
  if (!state.connectFrom) {
    state.connectFrom = id;
    toast('Pilih perangkat tujuan…');
    return;
  }
  if (state.connectFrom === id) {
    toast('Tidak dapat menghubungkan perangkat ke dirinya sendiri');
    state.connectFrom = null;
    state.connectMode = false;
    setTool('select');
    return;
  }
  const label = await uiPrompt('Label koneksi / keterangan (opsional):', '', { title: 'Hubungkan Perangkat', placeholder: 'Contoh: Uplink Trunk' });
  if (label !== null) {
    state.links.push(normalizeLink({
      id: nextLinkId(),
      from: state.connectFrom,
      to: id,
      label: label.trim(),
      media: 'copper',
    }));
    state.selectedLink = state.links.length - 1;
    markDirty();
  }
  state.connectFrom = null;
  state.connectMode = false;
  setTool('select');
  draw();
}

export function addNode(kind, title, x, y) {
  const gx = snapToGrid(x, prefs.snapEnabled);
  const gy = snapToGrid(y, prefs.snapEnabled);
  const defaultTitle = DEVICE_MAP[kind]?.title || 'Perangkat baru';
  const n = newNode(kind, title || defaultTitle, gx, gy);
  state.nodes.push(n);
  clearSelection();
  state.selected = n.id;
  state.selectedNodes = [n.id];
  markDirty();
  draw();
  return n;
}

export function deleteNode(id) {
  if (!canEditFn()) return;
  state.nodes = state.nodes.filter((n) => n.id !== id);
  state.selectedNodes = state.selectedNodes.filter((x) => x !== id);
  state.links = state.links.filter((l) => l.from !== id && l.to !== id);
  clearSelection();
  markDirty();
  draw();
  toast('Perangkat dihapus');
}

export async function deleteZone(id) {
  if (!canEditFn()) return;
  const z = state.zones.find((x) => x.id === id);
  if (!z) return;
  if (!(await uiConfirm(`Hapus area “${z.title}”? Perangkat di dalamnya tidak ikut dihapus.`, { title: 'Hapus area' }))) return;
  state.zones = state.zones.filter((x) => x.id !== id);
  clearSelection();
  markDirty();
  draw();
  toast('Area dihapus');
}

export async function deleteSelectedLink() {
  if (!canEditFn()) return;
  if (state.selectedLink === null || !state.links[state.selectedLink]) {
    toast('Klik garis koneksi dahulu untuk memilihnya');
    return;
  }
  if (!(await uiConfirm('Hapus koneksi ini?', { title: 'Hapus koneksi' }))) return;
  state.links.splice(state.selectedLink, 1);
  clearSelection();
  markDirty();
  draw();
  toast('Koneksi dihapus');
}

export function tidySelectedConnection() {
  if (!canEditFn()) return;
  const idx = state.selectedLink;
  const link = idx !== null && idx !== undefined ? state.links[idx] : null;
  if (!link) { toast('Pilih satu garis terlebih dahulu'); return; }
  const before = contentSnapshot();
  delete link.points;
  const after = contentSnapshot();
  if (after === before) {
    draw();
    toast('Garis sudah menggunakan rute otomatis');
    return;
  }
  commitSnapshotBeforeChange(before);
  draw();
  toast('Garis dirapikan · titik belok manual dihapus');
}

export function setTool(tool) {
  if (!canEditFn() && tool !== 'select') {
    toast('Akun Viewer hanya dapat melihat diagram');
    tool = 'select';
  }
  state.tool = tool;
  ['Select', 'Connect', 'Freehand', 'Eraser'].forEach((n) => {
    $('#tool' + n)?.classList.toggle('active', tool === ({ Select: 'select', Connect: 'connect', Freehand: 'freehand', Eraser: 'eraser' }[n]));
  });
  $('#canvasWrap')?.classList.toggle('connect-mode', tool === 'connect');
  const connectBtn = $('#connectModeBtn');
  if (tool === 'connect') {
    state.connectMode = true;
    state.connectFrom = null;
    if (connectBtn) connectBtn.textContent = 'Pilih perangkat pertama…';
    toast('Klik perangkat sumber lalu perangkat tujuan');
  } else {
    state.connectMode = false;
    state.connectFrom = null;
    if (connectBtn) connectBtn.textContent = '↗ Mode hubungkan';
    if (tool === 'freehand') toast('Oret bebas aktif: tarik mouse di area kosong kanvas');
    if (tool === 'eraser') toast('Eraser aktif: klik/seret pada coretan untuk menghapusnya');
  }
}

export function initCanvasInteractions() {
  const wrapEl = $('#canvasWrap');
  const viewportEl = $('#viewport');
  const canvasEl = $('#canvas');
  if (!wrapEl || !viewportEl || !canvasEl) return;

  // Marquee element lives inside #viewport (screen-space) so drag selection works anywhere in the viewport
  const marquee = document.createElement('div');
  marquee.className = 'selection-box';
  marquee.id = 'selectionBox';
  viewportEl.append(marquee);

  const clearMarqueePreview = () => {
    document.querySelectorAll('.marquee-preview').forEach((el) => el.classList.remove('marquee-preview'));
  };

  // Wheel zoom
  viewportEl.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * 0.0015);
    setZoom(state.zoom * factor, e.clientX, e.clientY);
  }, { passive: false });

  // Panning (Space+drag, middle button, or right button)
  viewportEl.addEventListener('pointerdown', (e) => {
    if (!(spaceHeld || e.button === 1 || e.button === 2)) return;
    if (e.target.closest('button,.palette-item')) return;
    if (e.target.closest('.node') && !spaceHeld && e.button === 0) return;
    e.preventDefault();
    panSession = { x: e.clientX, y: e.clientY, panX: state.panX, panY: state.panY, pointerId: e.pointerId };
    wrapEl.classList.add('is-panning');
    viewportEl.setPointerCapture?.(e.pointerId);
  });

  // Marquee box-selection (viewport-wide when tool === 'select')
  viewportEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || spaceHeld || state.connectMode || state.tool !== 'select') return;
    if (e.target.closest('.node,.zone-title,.zone-resize,.wire,.wire-hit,.wire-label,.wire-waypoint,.wire-endpoint-handle,.freehand-path,button,input,select,textarea,.palette-item')) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const vr = viewportEl.getBoundingClientRect();
    const sx = e.clientX - vr.left;
    const sy = e.clientY - vr.top;
    const zoneEl = e.target.closest?.('.zone');
    selectionSession = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: sx,
      startY: sy,
      currentClientX: e.clientX,
      currentClientY: e.clientY,
      shiftKey: e.shiftKey,
      zoneTargetId: zoneEl?.dataset?.zoneId || null,
      pointerId: e.pointerId,
      moved: false,
    };
    suppressCanvasClick = true;
    marquee.style.display = 'block';
    marquee.style.left = sx + 'px';
    marquee.style.top = sy + 'px';
    marquee.style.width = '0px';
    marquee.style.height = '0px';
    viewportEl.setPointerCapture?.(e.pointerId);
  }, true);

  // Freehand & Eraser pointerdown on canvas
  canvasEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || spaceHeld || state.connectMode) return;
    if (e.target.closest('.node,.zone-title,.zone-resize,button,.palette-item,.wire-endpoint-handle,.wire-waypoint')) return;

    if (state.tool === 'eraser') {
      if (!canEditFn()) return;
      e.preventDefault();
      eraserSession = { changed: false, pointerId: e.pointerId, before: contentSnapshot() };
      const p = screenToWorld(e.clientX, e.clientY);
      eraseAt(p.x, p.y);
      viewportEl.setPointerCapture?.(e.pointerId);
      return;
    }
    if (state.tool === 'freehand') {
      if (!canEditFn()) return;
      e.preventDefault();
      const p = screenToWorld(e.clientX, e.clientY);
      freehandSession = { d: `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`, pointerId: e.pointerId };
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('class', 'freehand-path');
      path.setAttribute('d', freehandSession.d);
      $('#wires').append(path);
      freehandSession.el = path;
      viewportEl.setPointerCapture?.(e.pointerId);
    }
  }, true);

  function eraseAt(x, y) {
    if (!canEditFn()) return;
    const radius = 18 / Math.max(0.25, state.zoom || 1);
    const strokes = state.strokes || [];
    const kept = strokes.filter((st) => {
      if (!st._pts) st._pts = parseStrokePoints(st.d);
      const pts = st._pts;
      if (pts.length < 2) return true;
      for (let i = 0; i < pts.length - 1; i++) {
        if (pointSegmentDistance(x, y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y) <= radius) return false;
      }
      return Math.hypot(x - pts[0].x, y - pts[0].y) > radius;
    });
    if (kept.length !== strokes.length) {
      state.strokes = kept;
      state.selectedStroke = null;
      state.selectedStrokes = [];
      eraserSession.changed = true;
      redrawWires();
    }
  }

  window.addEventListener('pointermove', (e) => {
    if (panSession) {
      state.panX = panSession.panX + e.clientX - panSession.x;
      state.panY = panSession.panY + e.clientY - panSession.y;
      applyViewportTransform();
      return;
    }
    if (freehandSession) {
      const p = screenToWorld(e.clientX, e.clientY);
      freehandSession.d += ` L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
      freehandSession.el.setAttribute('d', freehandSession.d);
      return;
    }
    if (eraserSession) {
      const p = screenToWorld(e.clientX, e.clientY);
      eraseAt(p.x, p.y);
      return;
    }
    if (selectionSession) {
      const s = selectionSession;
      s.currentClientX = e.clientX;
      s.currentClientY = e.clientY;
      const vr = viewportEl.getBoundingClientRect();
      const cx = e.clientX - vr.left;
      const cy = e.clientY - vr.top;
      s.moved = Math.hypot(e.clientX - s.startClientX, e.clientY - s.startClientY) > 4;
      marquee.style.left = Math.min(s.startX, cx) + 'px';
      marquee.style.top = Math.min(s.startY, cy) + 'px';
      marquee.style.width = Math.abs(cx - s.startX) + 'px';
      marquee.style.height = Math.abs(cy - s.startY) + 'px';

      if (s.moved) {
        const w1 = screenToWorld(s.startClientX, s.startClientY);
        const w2 = screenToWorld(e.clientX, e.clientY);
        const hits = findObjectsInBox(state, { x1: w1.x, y1: w1.y, x2: w2.x, y2: w2.y }, (n) => nodeSizeOf(n), layers);
        const nodeSet = new Set(hits.nodeIds);
        const zoneSet = new Set(hits.zoneIds);
        $$('.node').forEach((el) => el.classList.toggle('marquee-preview', nodeSet.has(el.dataset.id)));
        $$('.zone').forEach((el) => el.classList.toggle('marquee-preview', zoneSet.has(el.dataset.zoneId)));
      }
    }
  });

  const finishMarqueeOrPointer = () => {
    if (panSession) {
      panSession = null;
      wrapEl.classList.remove('is-panning');
    }
    if (freehandSession) {
      const s = freehandSession;
      freehandSession = null;
      if (s.d.split('L').length > 2) {
        state.strokes = state.strokes || [];
        state.strokes.push(normalizeStroke({ d: s.d, color: '#f5ad4e', width: 3 }));
        markDirty();
        draw();
      } else {
        s.el.remove();
      }
    }
    if (eraserSession) {
      const s = eraserSession;
      eraserSession = null;
      if (s.changed) {
        commitSnapshotBeforeChange(s.before);
        draw();
        toast('Coretan dihapus · Ctrl+Z untuk undo');
      }
    }
    if (selectionSession) {
      const s = selectionSession;
      selectionSession = null;
      marquee.style.display = 'none';
      clearMarqueePreview();
      if (s.moved) {
        const w1 = screenToWorld(s.startClientX, s.startClientY);
        const w2 = screenToWorld(s.currentClientX, s.currentClientY);
        const hits = findObjectsInBox(state, { x1: w1.x, y1: w1.y, x2: w2.x, y2: w2.y }, (n) => nodeSizeOf(n), layers);
        const merge = (prev, next) => (s.shiftKey ? [...new Set([...(prev || []), ...next])] : next);

        state.selectedNodes = merge(state.selectedNodes, hits.nodeIds);
        state.selectedZones = merge(state.selectedZones, hits.zoneIds);
        state.selectedStrokes = merge(state.selectedStrokes, hits.strokeIndices);
        state.selectedLinks = merge(state.selectedLinks, hits.linkIndices);

        const total = state.selectedNodes.length + state.selectedZones.length + state.selectedStrokes.length + state.selectedLinks.length;
        state.selected = total === 1 && state.selectedNodes.length === 1 ? state.selectedNodes[0] : null;
        state.selectedZone = total === 1 && state.selectedZones.length === 1 ? state.selectedZones[0] : null;
        state.selectedStroke = total === 1 && state.selectedStrokes.length === 1 ? state.selectedStrokes[0] : null;
        state.selectedLink = total === 1 && state.selectedLinks.length === 1 ? state.selectedLinks[0] : null;

        draw();
        if (total > 0) {
          const parts = [];
          if (state.selectedNodes.length) parts.push(`${state.selectedNodes.length} perangkat`);
          if (state.selectedZones.length) parts.push(`${state.selectedZones.length} area`);
          if (state.selectedLinks.length) parts.push(`${state.selectedLinks.length} koneksi`);
          if (state.selectedStrokes.length) parts.push(`${state.selectedStrokes.length} coretan`);
          toast(`${total} objek dipilih (${parts.join(', ')})`);
        }
      } else if (s.zoneTargetId) {
        if (s.shiftKey) {
          const has = state.selectedZones.includes(s.zoneTargetId);
          state.selectedZones = has ? state.selectedZones.filter((id) => id !== s.zoneTargetId) : [...state.selectedZones, s.zoneTargetId];
          state.selectedZone = state.selectedZones.length === 1 && state.selectedNodes.length === 0 ? state.selectedZones[0] : null;
        } else {
          clearSelection();
          state.selectedZones = [s.zoneTargetId];
          state.selectedZone = s.zoneTargetId;
        }
        draw();
      } else if (!s.shiftKey) {
        clearSelection();
        draw();
      }
      setTimeout(() => { suppressCanvasClick = false; }, 0);
    }
  };

  window.addEventListener('pointerup', finishMarqueeOrPointer);
  window.addEventListener('pointercancel', finishMarqueeOrPointer);

  canvasEl.addEventListener('click', (e) => {
    if (suppressCanvasClick) return;
    if (['canvas', 'wires', 'zones', 'nodes'].includes(e.target.id) || e.target.classList.contains('empty-hint')) {
      clearSelection();
      draw();
    }
  });

  // Minimap click-to-pan
  const minimapCanvas = $('#minimapCanvas');
  if (minimapCanvas) {
    let miniPan = false;
    const panToMinimapEvent = (ev) => {
      const tf = minimapCanvas._minimapTransform;
      if (!tf) return;
      const r = minimapCanvas.getBoundingClientRect();
      const mx = ((ev.clientX - r.left) / r.width) * minimapCanvas.width;
      const my = ((ev.clientY - r.top) / r.height) * minimapCanvas.height;
      const wx = (mx - tf.ox) / tf.scale;
      const wy = (my - tf.oy) / tf.scale;
      const vr = viewportEl.getBoundingClientRect();
      state.panX = vr.width / 2 - wx * state.zoom;
      state.panY = vr.height / 2 - wy * state.zoom;
      applyViewportTransform();
    };
    minimapCanvas.addEventListener('pointerdown', (e) => { miniPan = true; panToMinimapEvent(e); });
    window.addEventListener('pointermove', (e) => { if (miniPan) panToMinimapEvent(e); });
    window.addEventListener('pointerup', () => { miniPan = false; });
  }

  // Spacebar pan tracking
  document.addEventListener('keydown', (e) => {
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
    if (e.code === 'Space' && !typing) {
      spaceHeld = true;
      wrapEl.classList.add('space-pan');
      e.preventDefault();
    }
  });
  document.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      spaceHeld = false;
      wrapEl.classList.remove('space-pan');
    }
  });
  window.addEventListener('blur', () => {
    spaceHeld = false;
    panSession = null;
    wrapEl.classList.remove('space-pan', 'is-panning');
  });
}

export function initContextMenu({ onUndo, onRedo, onCopy, onPaste, onDuplicate, onDelete } = {}) {
  const menuEl = $('#canvasContextMenu');
  if (!menuEl) return;

  const hide = () => menuEl.classList.remove('open');

  $('#canvasWrap')?.addEventListener('contextmenu', (ev) => {
    if (spaceHeld || panSession) { ev.preventDefault(); return; }
    ev.preventDefault();
    const target = ev.target;
    const node = target.closest?.('.node');
    const wire = target.closest?.('.wire, .wire-hit');
    const wireHandle = target.closest?.('.wire-endpoint-handle, .wire-waypoint');
    const stroke = target.closest?.('.freehand-path');
    const wireContext = !!wire || !!(wireHandle && state.selectedLink !== null) || (!node && !stroke && state.selectedLink !== null);

    if (node) {
      const id = node.dataset.id;
      if (!state.selectedNodes.includes(id) || state.selectedNodes.length < 2) selectNode(id, ev.shiftKey);
    } else if (wire) {
      const idx = Number(wire.dataset.linkIndex);
      if (!(state.selectedLinks || []).includes(idx) && state.selectedLink !== idx) {
        clearSelection();
        state.selectedLink = idx;
        draw();
      }
    } else if (stroke) {
      const idx = Number(stroke.dataset.strokeIndex);
      if (!(state.selectedStrokes || []).includes(idx) && state.selectedStroke !== idx) {
        clearSelection();
        state.selectedStroke = idx;
        draw();
      }
    }

    const canEdit = canEditFn();
    menuEl.querySelector('[data-context-action="undo"]').disabled = !canEdit || !undoHistory.length;
    menuEl.querySelector('[data-context-action="redo"]').disabled = !canEdit || !redoHistory.length;
    menuEl.querySelector('[data-context-action="paste"]').disabled = !canEdit;
    menuEl.querySelector('[data-context-action="duplicate"]').disabled = !canEdit;
    menuEl.querySelector('[data-context-action="delete"]').disabled = !canEdit;
    menuEl.classList.toggle('has-wire', wireContext && state.selectedLink !== null && !!state.links[state.selectedLink]);
    const tidyBtn = menuEl.querySelector('[data-context-action="tidy-wire"]');
    if (tidyBtn) tidyBtn.disabled = !canEdit || state.selectedLink === null || !state.links[state.selectedLink];

    const x = Math.min(ev.clientX, window.innerWidth - 230);
    const y = Math.min(ev.clientY, window.innerHeight - 260);
    menuEl.style.left = Math.max(4, x) + 'px';
    menuEl.style.top = Math.max(4, y) + 'px';
    menuEl.classList.add('open');
  });

  menuEl.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-context-action]');
    if (!b || b.disabled) return;
    hide();
    const a = b.dataset.contextAction;
    if (a === 'tidy-wire') tidySelectedConnection();
    else if (a === 'undo') onUndo?.();
    else if (a === 'redo') onRedo?.();
    else if (a === 'copy') onCopy?.();
    else if (a === 'paste') onPaste?.();
    else if (a === 'duplicate') onDuplicate?.();
    else if (a === 'delete') onDelete?.();
  });

  document.addEventListener('pointerdown', (ev) => { if (!menuEl.contains(ev.target)) hide(); });
  window.addEventListener('resize', hide);
}
