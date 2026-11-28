import { DEVICE_MAP } from './constants.js';
import { snapToGrid } from './geometry.js';

const DEFAULT_W = 168;
const DEFAULT_H = 96;

/**
 * Pure hierarchical auto-layout for network topologies.
 * Assigns tier ranks based on device role & BFS depth from WAN/Core nodes,
 * orders nodes within each rank to reduce edge crossings, and auto-fits zones.
 */
export function autoLayoutTopology(topology, direction = 'TD', snapEnabled = true) {
  const nodes = topology.nodes || [];
  const links = topology.links || [];
  const zones = topology.zones || [];
  if (!nodes.length) return;

  const adj = new Map(nodes.map((n) => [n.id, new Set()]));
  for (const l of links) {
    if (adj.has(l.from) && adj.has(l.to)) {
      adj.get(l.from).add(l.to);
      adj.get(l.to).add(l.from);
    }
  }

  // Base tier from DEVICE_MAP (0 = ISP/Cloud .. 5 = Endpoints)
  const rankMap = new Map();
  for (const n of nodes) {
    const baseTier = DEVICE_MAP[n.kind]?.tier ?? 3;
    rankMap.set(n.id, baseTier);
  }

  // Refine rank lightly using BFS distance from top-most tier nodes
  const minTier = Math.min(...nodes.map((n) => rankMap.get(n.id)));
  const seeds = nodes.filter((n) => rankMap.get(n.id) === minTier);
  const visited = new Set(seeds.map((s) => s.id));
  const bfsDepth = new Map(seeds.map((s) => [s.id, 0]));
  const queue = [...seeds.map((s) => s.id)];
  while (queue.length) {
    const cur = queue.shift();
    const d = bfsDepth.get(cur) || 0;
    for (const nxt of adj.get(cur) || []) {
      if (!visited.has(nxt)) {
        visited.add(nxt);
        bfsDepth.set(nxt, d + 1);
        queue.push(nxt);
      }
    }
  }

  for (const n of nodes) {
    const base = rankMap.get(n.id);
    if (bfsDepth.has(n.id)) {
      // Blend device role tier and graph hop distance so endpoints stay at bottom
      const blended = Math.round((base * 2 + Math.min(6, bfsDepth.get(n.id))) / 3);
      rankMap.set(n.id, Math.max(base >= 4 ? 4 : 0, blended));
    }
  }

  // Group into ordered ranks
  const layersMap = new Map();
  for (const n of nodes) {
    const r = rankMap.get(n.id);
    if (!layersMap.has(r)) layersMap.set(r, []);
    layersMap.get(r).push(n);
  }
  const sortedRanks = [...layersMap.keys()].sort((a, b) => a - b);

  // Sort within each rank by zone + barycenter of previous rank neighbors
  const posIndex = new Map();
  sortedRanks.forEach((r, idx) => {
    const arr = layersMap.get(r);
    arr.sort((a, b) => {
      if (idx > 0) {
        const avg = (node) => {
          const prevNeighbors = [...(adj.get(node.id) || [])].filter((id) => posIndex.has(id));
          if (!prevNeighbors.length) return Number.MAX_SAFE_INTEGER;
          return prevNeighbors.reduce((sum, id) => sum + posIndex.get(id), 0) / prevNeighbors.length;
        };
        const da = avg(a);
        const db = avg(b);
        if (da !== db) return da - db;
      }
      return String(a.zone || '').localeCompare(String(b.zone || '')) || a.title.localeCompare(b.title);
    });
    arr.forEach((n, i) => posIndex.set(n.id, i));
  });

  const gapX = 220;
  const gapY = 165;
  const marginX = 88;
  const marginY = 88;
  const maxCols = Math.max(1, ...sortedRanks.map((r) => layersMap.get(r).length));

  sortedRanks.forEach((r, rowIdx) => {
    const arr = layersMap.get(r);
    const totalSpan = (arr.length - 1) * gapX;
    const maxSpan = (maxCols - 1) * gapX;
    const startOffset = Math.max(0, (maxSpan - totalSpan) / 2);

    arr.forEach((n, colIdx) => {
      if (n.locked) return;
      const x = direction === 'LR'
        ? marginX + rowIdx * (gapX + 30)
        : marginX + startOffset + colIdx * gapX;
      const y = direction === 'LR'
        ? marginY + startOffset + colIdx * (gapY - 10)
        : marginY + rowIdx * gapY;
      n.x = snapToGrid(x, snapEnabled);
      n.y = snapToGrid(y, snapEnabled);
    });
  });

  // Reset manual wire points when auto-layouting so routes stay clean
  for (const l of links) {
    delete l.points;
    delete l.fromAnchor;
    delete l.toAnchor;
  }

  // Re-fit existing zones tightly around nodes matching zone title or id
  for (const z of zones) {
    if (z.locked) continue;
    const members = nodes.filter((n) => n.zone && (n.zone === z.title || n.zone === z.id));
    if (!members.length) continue;
    const minX = Math.min(...members.map((m) => m.x));
    const minY = Math.min(...members.map((m) => m.y));
    const maxX = Math.max(...members.map((m) => m.x + (m.w || DEFAULT_W)));
    const maxY = Math.max(...members.map((m) => m.y + (m.h || DEFAULT_H)));
    z.x = Math.max(0, minX - 28);
    z.y = Math.max(0, minY - 36);
    z.w = Math.max(220, maxX - minX + 56);
    z.h = Math.max(140, maxY - minY + 64);
  }
}

export function alignNodes(topology, selectedIds, mode, nodeSizeFn = null) {
  const items = (topology.nodes || []).filter((n) => selectedIds.includes(n.id) && !n.locked);
  if (items.length < 2) return false;
  const size = (n) => (nodeSizeFn ? nodeSizeFn(n) : { w: n.w || DEFAULT_W, h: n.h || DEFAULT_H });

  const rects = items.map((n) => ({ n, ...size(n) }));
  if (mode === 'left') {
    const target = Math.min(...rects.map((r) => r.n.x));
    rects.forEach((r) => { r.n.x = target; });
  } else if (mode === 'right') {
    const target = Math.max(...rects.map((r) => r.n.x + r.w));
    rects.forEach((r) => { r.n.x = target - r.w; });
  } else if (mode === 'centerX') {
    const minX = Math.min(...rects.map((r) => r.n.x));
    const maxX = Math.max(...rects.map((r) => r.n.x + r.w));
    const cx = (minX + maxX) / 2;
    rects.forEach((r) => { r.n.x = Math.round(cx - r.w / 2); });
  } else if (mode === 'top') {
    const target = Math.min(...rects.map((r) => r.n.y));
    rects.forEach((r) => { r.n.y = target; });
  } else if (mode === 'bottom') {
    const target = Math.max(...rects.map((r) => r.n.y + r.h));
    rects.forEach((r) => { r.n.y = target - r.h; });
  } else if (mode === 'centerY') {
    const minY = Math.min(...rects.map((r) => r.n.y));
    const maxY = Math.max(...rects.map((r) => r.n.y + r.h));
    const cy = (minY + maxY) / 2;
    rects.forEach((r) => { r.n.y = Math.round(cy - r.h / 2); });
  }
  return true;
}

export function distributeNodes(topology, selectedIds, axis, nodeSizeFn = null) {
  const items = (topology.nodes || []).filter((n) => selectedIds.includes(n.id) && !n.locked);
  if (items.length < 3) return false;
  const size = (n) => (nodeSizeFn ? nodeSizeFn(n) : { w: n.w || DEFAULT_W, h: n.h || DEFAULT_H });

  const rects = items.map((n) => ({ n, ...size(n) }));
  if (axis === 'horizontal') {
    rects.sort((a, b) => a.n.x - b.n.x);
    const first = rects[0];
    const last = rects[rects.length - 1];
    const totalWidths = rects.reduce((s, r) => s + r.w, 0);
    const span = (last.n.x + last.w) - first.n.x;
    const gap = (span - totalWidths) / (rects.length - 1);
    let cursor = first.n.x + first.w + gap;
    for (let i = 1; i < rects.length - 1; i++) {
      rects[i].n.x = Math.round(cursor);
      cursor += rects[i].w + gap;
    }
  } else {
    rects.sort((a, b) => a.n.y - b.n.y);
    const first = rects[0];
    const last = rects[rects.length - 1];
    const totalHeights = rects.reduce((s, r) => s + r.h, 0);
    const span = (last.n.y + last.h) - first.n.y;
    const gap = (span - totalHeights) / (rects.length - 1);
    let cursor = first.n.y + first.h + gap;
    for (let i = 1; i < rects.length - 1; i++) {
      rects[i].n.y = Math.round(cursor);
      cursor += rects[i].h + gap;
    }
  }
  return true;
}
