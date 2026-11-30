import { DEVICE_MAP } from './constants.js';
import { parseStrokePoints, translateStrokePath } from './geometry.js';

export const state = {
  nodes: [],
  links: [],
  zones: [],
  strokes: [],
  selected: null,
  selectedNodes: [],
  selectedZone: null,
  selectedZones: [],
  selectedLink: null,
  selectedLinks: [],
  selectedStroke: null,
  selectedStrokes: [],
  tool: 'select',
  connectMode: false,
  connectFrom: null,
  zoom: 0.82,
  panX: 0,
  panY: 0,
  dirty: false,
  projectName: 'Office Network — Main',
  projectDescription: '',
  projectFolder: '',
  projectTags: '',
  projectVersion: 1,
};

export const layers = {
  physical: true,
  logical: true,
  vlan: true,
  zones: true,
  annotations: true,
};

export const prefs = {
  snapEnabled: true,
  guidesEnabled: true,
};

let seq = 1;
let linkSeq = 1;
let zoneSeq = 1;

export const undoHistory = [];
export const redoHistory = [];
let lastHistorySnapshot = null;
let restoringHistory = false;
let historyEditBefore = null;
let clipboard = null;

const hooks = {
  onDirty: null,
  onRestored: null,
  onToast: null,
};

export function registerStateHooks({ onDirty, onRestored, onToast } = {}) {
  if (onDirty) hooks.onDirty = onDirty;
  if (onRestored) hooks.onRestored = onRestored;
  if (onToast) hooks.onToast = onToast;
}

export function isRestoringHistory() { return restoringHistory; }
export function hasClipboard() { return !!clipboard; }
export function getLastHistorySnapshot() { return lastHistorySnapshot; }
export function setLastHistorySnapshot(val) { lastHistorySnapshot = val; }
export function getHistoryEditBefore() { return historyEditBefore; }
export function setHistoryEditBefore(val) { historyEditBefore = val; }

export function nextNodeId() { return 'n' + (seq++); }
export function nextLinkId() { return 'l' + (linkSeq++); }
export function nextZoneId() {
  while (state.zones.some((z) => z.id === 'zone' + zoneSeq)) zoneSeq++;
  return 'zone' + (zoneSeq++);
}

export function recalcSequences() {
  seq = Math.max(1, ...state.nodes.map((n) => parseInt(String(n.id).replace(/\D/g, ''), 10) || 0)) + 1;
  linkSeq = Math.max(1, ...state.links.map((l) => parseInt(String(l.id || '').replace(/\D/g, ''), 10) || 0)) + 1;
  zoneSeq = Math.max(1, ...state.zones.map((z) => parseInt(String(z.id || '').replace(/\D/g, ''), 10) || 0)) + 1;
}

export function normalizeNode(raw) {
  const def = DEVICE_MAP[raw?.kind]?.title || 'Perangkat';
  return {
    id: String(raw?.id || nextNodeId()),
    kind: String(raw?.kind || 'generic'),
    title: String(raw?.title ?? def),
    x: Number(raw?.x) || 0,
    y: Number(raw?.y) || 0,
    ...(Number(raw?.w) > 0 ? { w: Number(raw.w) } : {}),
    ...(Number(raw?.h) > 0 ? { h: Number(raw.h) } : {}),
    subtitle: String(raw?.subtitle || ''),
    ip: String(raw?.ip || ''),
    vlan: String(raw?.vlan || ''),
    vendor: String(raw?.vendor || ''),
    model: String(raw?.model || ''),
    location: String(raw?.location || ''),
    note: String(raw?.note || ''),
    zone: String(raw?.zone || ''),
    color: String(raw?.color || ''),
    locked: Boolean(raw?.locked),
    zIndex: Number.isFinite(Number(raw?.zIndex)) ? Number(raw.zIndex) : 0,
    interfaces: Array.isArray(raw?.interfaces)
      ? raw.interfaces.map((iface) => ({
          name: String(iface?.name || ''),
          ip: String(iface?.ip || ''),
          vlan: String(iface?.vlan || ''),
          speed: String(iface?.speed || ''),
          note: String(iface?.note || ''),
        }))
      : [],
  };
}

export function normalizeLink(raw) {
  const out = {
    id: String(raw?.id || nextLinkId()),
    from: String(raw?.from || ''),
    to: String(raw?.to || ''),
    label: String(raw?.label || ''),
    fromPort: String(raw?.fromPort || ''),
    toPort: String(raw?.toPort || ''),
    media: String(raw?.media || 'copper'),
    speed: String(raw?.speed || ''),
    vlanMode: String(raw?.vlanMode || ''),
    vlan: String(raw?.vlan || ''),
  };
  if (raw?.fromAnchor && Number.isFinite(Number(raw.fromAnchor.x)) && Number.isFinite(Number(raw.fromAnchor.y))) {
    out.fromAnchor = { x: Number(raw.fromAnchor.x), y: Number(raw.fromAnchor.y) };
  }
  if (raw?.toAnchor && Number.isFinite(Number(raw.toAnchor.x)) && Number.isFinite(Number(raw.toAnchor.y))) {
    out.toAnchor = { x: Number(raw.toAnchor.x), y: Number(raw.toAnchor.y) };
  }
  if (Array.isArray(raw?.points) && raw.points.length) {
    out.points = raw.points.map((p) => ({ x: Number(p.x) || 0, y: Number(p.y) || 0 }));
  }
  return out;
}

export function normalizeZone(raw) {
  return {
    id: String(raw?.id || nextZoneId()),
    title: String(raw?.title || 'Area jaringan'),
    x: Number(raw?.x) || 0,
    y: Number(raw?.y) || 0,
    w: Math.max(180, Number(raw?.w) || 350),
    h: Math.max(120, Number(raw?.h) || 260),
    cidr: String(raw?.cidr || ''),
    vlan: String(raw?.vlan || ''),
    color: String(raw?.color || ''),
    locked: Boolean(raw?.locked),
  };
}

export function normalizeStroke(raw) {
  const d = String(raw?.d || '');
  return {
    d,
    color: String(raw?.color || '#f5ad4e'),
    width: Math.max(1, Math.min(24, Number(raw?.width) || 3)),
    _pts: parseStrokePoints(d),
  };
}

export function normalizeProjectContent(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    projectName: String(src.projectName || 'Untitled network'),
    nodes: Array.isArray(src.nodes) ? src.nodes.map(normalizeNode) : [],
    links: Array.isArray(src.links) ? src.links.map(normalizeLink) : [],
    zones: Array.isArray(src.zones) ? src.zones.map(normalizeZone) : [],
    strokes: Array.isArray(src.strokes) ? src.strokes.map(normalizeStroke) : [],
  };
}

export function newNode(kind, title, x, y, extra = {}) {
  return normalizeNode({
    id: nextNodeId(),
    kind,
    title,
    x,
    y,
    ...extra,
  });
}

export function clearSelection() {
  state.selected = null;
  state.selectedNodes = [];
  state.selectedZone = null;
  state.selectedZones = [];
  state.selectedLink = null;
  state.selectedLinks = [];
  state.selectedStroke = null;
  state.selectedStrokes = [];
}

export function serialize() {
  return {
    format: 'NetCanvas',
    version: 2,
    projectName: state.projectName || 'Untitled network',
    nodes: state.nodes,
    links: state.links,
    zones: state.zones,
    strokes: (state.strokes || []).map((st) => ({
      d: st.d,
      color: st.color || '#f5ad4e',
      width: Number(st.width) || 3,
    })),
  };
}

export function contentSnapshot() {
  return JSON.stringify({
    projectName: state.projectName || 'Untitled network',
    nodes: state.nodes,
    links: state.links,
    zones: state.zones,
    strokes: (state.strokes || []).map((st) => ({
      d: st.d,
      color: st.color || '#f5ad4e',
      width: Number(st.width) || 3,
    })),
  });
}

export function recordUndoCheckpoint() {
  const current = contentSnapshot();
  if (lastHistorySnapshot === null) {
    lastHistorySnapshot = current;
    return;
  }
  if (current !== lastHistorySnapshot) {
    undoHistory.push(lastHistorySnapshot);
    if (undoHistory.length > 100) undoHistory.shift();
    redoHistory.length = 0;
    lastHistorySnapshot = current;
  }
}

export function markDirty() {
  if (!restoringHistory && !historyEditBefore) recordUndoCheckpoint();
  state.dirty = true;
  hooks.onDirty?.();
}

export function commitSnapshotBeforeChange(beforeSnapshot) {
  const current = contentSnapshot();
  if (current !== beforeSnapshot) {
    undoHistory.push(beforeSnapshot);
    if (undoHistory.length > 100) undoHistory.shift();
    redoHistory.length = 0;
    lastHistorySnapshot = current;
  }
  state.dirty = true;
  hooks.onDirty?.();
}

export function loadNormalizedContent(content, nameOverride = null, preserveHistory = false) {
  const norm = normalizeProjectContent(content);
  state.nodes = norm.nodes;
  state.links = norm.links;
  state.zones = norm.zones;
  state.strokes = norm.strokes;
  state.projectName = nameOverride || norm.projectName || 'Untitled network';
  clearSelection();
  state.connectMode = false;
  state.connectFrom = null;
  recalcSequences();
  if (!preserveHistory) {
    state.dirty = false;
    undoHistory.length = 0;
    redoHistory.length = 0;
    lastHistorySnapshot = contentSnapshot();
  }
}

export function applyHistorySnapshot(snapshot, label) {
  const d = JSON.parse(snapshot);
  const norm = normalizeProjectContent(d);
  state.nodes = norm.nodes;
  state.links = norm.links;
  state.zones = norm.zones;
  state.strokes = norm.strokes;
  state.projectName = norm.projectName;
  clearSelection();
  state.connectMode = false;
  state.connectFrom = null;
  recalcSequences();
  state.dirty = true;
  lastHistorySnapshot = snapshot;
  hooks.onRestored?.(label);
}

export function flushPendingEditHistory() {
  if (!historyEditBefore) return;
  const before = historyEditBefore;
  historyEditBefore = null;
  const current = contentSnapshot();
  if (current !== before) {
    undoHistory.push(before);
    if (undoHistory.length > 100) undoHistory.shift();
    redoHistory.length = 0;
    lastHistorySnapshot = current;
  }
}

export function undoLastChange() {
  flushPendingEditHistory();
  if (!undoHistory.length) {
    hooks.onToast?.('Tidak ada perubahan yang bisa di-undo');
    return false;
  }
  restoringHistory = true;
  try {
    redoHistory.push(contentSnapshot());
    const previous = undoHistory.pop();
    applyHistorySnapshot(previous, 'Undo berhasil');
    return true;
  } catch {
    hooks.onToast?.('Undo gagal: riwayat tidak valid');
    return false;
  } finally {
    restoringHistory = false;
  }
}

export function redoLastChange() {
  flushPendingEditHistory();
  if (!redoHistory.length) {
    hooks.onToast?.('Tidak ada perubahan yang bisa di-redo');
    return false;
  }
  restoringHistory = true;
  try {
    undoHistory.push(contentSnapshot());
    const next = redoHistory.pop();
    applyHistorySnapshot(next, 'Redo berhasil');
    return true;
  } catch {
    hooks.onToast?.('Redo gagal: riwayat tidak valid');
    return false;
  } finally {
    restoringHistory = false;
  }
}

export function collectSelection() {
  const nodeIds = new Set(state.selectedNodes || []);
  const zoneIds = new Set(state.selectedZones || []);
  const strokeIds = new Set(state.selectedStrokes || []);
  if (state.selected && nodeIds.size === 0) nodeIds.add(state.selected);
  if (state.selectedZone && zoneIds.size === 0) zoneIds.add(state.selectedZone);
  if (state.selectedStroke !== null && strokeIds.size === 0) strokeIds.add(state.selectedStroke);
  const linkIds = new Set(state.selectedLinks || []);
  if (state.selectedLink !== null) linkIds.add(state.selectedLink);

  const nodes = state.nodes.filter((n) => nodeIds.has(n.id));
  const zones = state.zones.filter((z) => zoneIds.has(z.id));
  const strokes = (state.strokes || []).filter((_, i) => strokeIds.has(i));
  const links = state.links.filter((l, i) => linkIds.has(i) || (nodeIds.has(l.from) && nodeIds.has(l.to)));
  links.forEach((l) => {
    for (const id of [l.from, l.to]) {
      const n = state.nodes.find((q) => q.id === id);
      if (n && !nodes.some((q) => q.id === id)) {
        nodes.push(n);
        nodeIds.add(id);
      }
    }
  });
  return { nodes, zones, strokes, links };
}

export function copySelection() {
  const c = collectSelection();
  if (!c.nodes.length && !c.zones.length && !c.strokes.length && !c.links.length) {
    hooks.onToast?.('Pilih objek terlebih dahulu untuk menyalin');
    return false;
  }
  clipboard = JSON.parse(JSON.stringify(c));
  hooks.onToast?.(`Disalin: ${c.nodes.length} perangkat, ${c.zones.length} area, ${c.links.length} koneksi, ${c.strokes.length} coretan`);
  return true;
}

export function pasteSelection(canEdit = true) {
  if (!canEdit) {
    hooks.onToast?.('Akun ini hanya dapat melihat diagram');
    return false;
  }
  if (!clipboard) {
    hooks.onToast?.('Clipboard kosong. Gunakan Ctrl+C terlebih dahulu');
    return false;
  }
  const c = JSON.parse(JSON.stringify(clipboard));
  const idMap = new Map();
  const zoneMap = new Map();

  c.nodes.forEach((raw) => {
    const old = raw.id;
    const n = normalizeNode({ ...raw, id: nextNodeId(), x: (Number(raw.x) || 0) + 28, y: (Number(raw.y) || 0) + 28 });
    idMap.set(old, n.id);
    state.nodes.push(n);
  });
  c.zones.forEach((raw) => {
    const old = raw.id;
    const z = normalizeZone({ ...raw, id: nextZoneId(), x: (Number(raw.x) || 0) + 28, y: (Number(raw.y) || 0) + 28 });
    zoneMap.set(old, z.id);
    state.zones.push(z);
  });
  c.links.forEach((raw) => {
    if (idMap.has(raw.from) && idMap.has(raw.to)) {
      state.links.push(normalizeLink({ ...raw, id: nextLinkId(), from: idMap.get(raw.from), to: idMap.get(raw.to) }));
    }
  });

  const pastedStrokeIndexes = [];
  c.strokes.forEach((raw) => {
    const st = normalizeStroke({ ...raw, d: translateStrokePath(raw.d, 28, 28) });
    state.strokes.push(st);
    pastedStrokeIndexes.push(state.strokes.length - 1);
  });

  state.selectedNodes = [...idMap.values()];
  state.selected = state.selectedNodes.length === 1 ? state.selectedNodes[0] : null;
  state.selectedZones = [...zoneMap.values()];
  state.selectedZone = state.selectedZones.length === 1 && state.selectedNodes.length === 0 ? state.selectedZones[0] : null;
  state.selectedStrokes = pastedStrokeIndexes;
  state.selectedStroke = pastedStrokeIndexes.length === 1 ? pastedStrokeIndexes[0] : null;
  state.selectedLinks = [];
  state.selectedLink = null;
  markDirty();
  hooks.onToast?.('Objek ditempel dengan offset 28 px');
  return true;
}
