import { GRID_SIZE } from './constants.js';

export function clamp01(v) {
  return Math.max(0, Math.min(1, Number(v) || 0));
}

export function snapToGrid(v, snapEnabled = true) {
  return snapEnabled ? Math.round(v / GRID_SIZE) * GRID_SIZE : v;
}

export function pointSegmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (!len2) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function parseStrokePoints(d) {
  const nums = (String(d || '').match(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi) || []).map(Number);
  const pts = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    if (Number.isFinite(nums[i]) && Number.isFinite(nums[i + 1])) {
      pts.push({ x: nums[i], y: nums[i + 1] });
    }
  }
  return pts;
}

export function translateStrokePath(d, dx, dy) {
  const nums = (String(d || '').match(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi) || []).map(Number);
  let i = 0;
  return String(d || '').replace(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi, () => {
    const n = nums[i++];
    const offset = i % 2 === 1 ? dx : dy;
    return String(Number((n + offset).toFixed(2)));
  });
}

export function endpointSide(anchor) {
  if (!anchor) return null;
  const x = clamp01(anchor.x);
  const y = clamp01(anchor.y);
  const ds = [
    ['top', Math.abs(y)],
    ['right', Math.abs(1 - x)],
    ['bottom', Math.abs(1 - y)],
    ['left', Math.abs(x)],
  ];
  ds.sort((a, b) => a[1] - b[1]);
  return ds[0][0];
}

export function endpointVector(side) {
  if (side === 'top') return { x: 0, y: -1 };
  if (side === 'right') return { x: 1, y: 0 };
  if (side === 'bottom') return { x: 0, y: 1 };
  return { x: -1, y: 0 };
}

export function getDefaultEndpoint(a, b, aw, ah, bw, bh, which) {
  const acx = a.x + aw / 2;
  const acy = a.y + ah / 2;
  const bcx = b.x + bw / 2;
  const bcy = b.y + bh / 2;
  const dx = bcx - acx;
  const dy = bcy - acy;
  if (Math.abs(dx) >= Math.abs(dy)) {
    const dir = dx >= 0 ? 1 : -1;
    return which === 'from'
      ? { x: acx + (dir * aw) / 2, y: acy, side: dir > 0 ? 'right' : 'left' }
      : { x: bcx - (dir * bw) / 2, y: bcy, side: dir > 0 ? 'left' : 'right' };
  }
  const dir = dy >= 0 ? 1 : -1;
  return which === 'from'
    ? { x: acx, y: acy + (dir * ah) / 2, side: dir > 0 ? 'bottom' : 'top' }
    : { x: bcx, y: bcy - (dir * bh) / 2, side: dir > 0 ? 'top' : 'bottom' };
}

export function anchorEndpoint(n, w, h, anchor, fallback) {
  if (!anchor || !Number.isFinite(Number(anchor.x)) || !Number.isFinite(Number(anchor.y))) return fallback;
  return {
    x: n.x + clamp01(anchor.x) * w,
    y: n.y + clamp01(anchor.y) * h,
    side: endpointSide(anchor),
  };
}

export function nearestAnchorOnNode(n, w, h, px, py) {
  const candidates = [
    { side: 'top', x: Math.max(n.x, Math.min(n.x + w, px)), y: n.y },
    { side: 'right', x: n.x + w, y: Math.max(n.y, Math.min(n.y + h, py)) },
    { side: 'bottom', x: Math.max(n.x, Math.min(n.x + w, px)), y: n.y + h },
    { side: 'left', x: n.x, y: Math.max(n.y, Math.min(n.y + h, py)) },
  ];
  let best = candidates[0];
  let dist = Infinity;
  for (const c of candidates) {
    const d = Math.hypot(px - c.x, py - c.y);
    if (d < dist) {
      best = c;
      dist = d;
    }
  }
  return {
    x: clamp01((best.x - n.x) / w),
    y: clamp01((best.y - n.y) / h),
    side: best.side,
    px: best.x,
    py: best.y,
  };
}

/**
 * Computes parallel link index/total per unordered node pair so multiple
 * links between two devices (LACP, Dual-WAN, HA) separate cleanly.
 */
export function computeParallelLinkMap(links) {
  const groups = new Map();
  links.forEach((l, idx) => {
    const pair = [l.from, l.to].sort().join('::');
    if (!groups.has(pair)) groups.set(pair, []);
    groups.get(pair).push(idx);
  });
  const result = new Map();
  for (const indices of groups.values()) {
    const total = indices.length;
    indices.forEach((linkIdx, pos) => {
      result.set(linkIdx, { parallelIndex: pos, parallelTotal: total });
    });
  }
  return result;
}

/**
 * Exact 50% arc-length midpoint along a polyline [p0, p1, ..., pn].
 */
export function polylineMidpoint(pts) {
  if (!pts || !pts.length) return { x: 0, y: 0 };
  if (pts.length === 1) return { x: pts[0].x, y: pts[0].y };
  let totalLen = 0;
  const segLens = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const len = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    segLens.push(len);
    totalLen += len;
  }
  if (totalLen < 0.001) return { x: pts[0].x, y: pts[0].y };
  const half = totalLen / 2;
  let acc = 0;
  for (let i = 0; i < segLens.length; i++) {
    if (acc + segLens[i] >= half) {
      const ratio = segLens[i] > 0 ? (half - acc) / segLens[i] : 0;
      return {
        x: pts[i].x + (pts[i + 1].x - pts[i].x) * ratio,
        y: pts[i].y + (pts[i + 1].y - pts[i].y) * ratio,
      };
    }
    acc += segLens[i];
  }
  return { x: pts[pts.length - 1].x, y: pts[pts.length - 1].y };
}

export function connectorGeometry(
  a, b, aw, ah, bw, bh, link = null,
  { snapEnabled = true, wireEndpointDrag = null, parallelIndex = 0, parallelTotal = 1, obstacles = [] } = {}
) {
  const acx = a.x + aw / 2;
  const acy = a.y + ah / 2;
  const bcx = b.x + bw / 2;
  const bcy = b.y + bh / 2;
  const dx = bcx - acx;
  const dy = bcy - acy;

  const defA = getDefaultEndpoint(a, b, aw, ah, bw, bh, 'from');
  const defB = getDefaultEndpoint(a, b, aw, ah, bw, bh, 'to');
  let A = anchorEndpoint(a, aw, ah, link?.fromAnchor, defA);
  let B = anchorEndpoint(b, bw, bh, link?.toAnchor, defB);

  // Offset endpoints & midpoint for parallel multi-links (when no manual anchor override)
  const offsetStep = 18;
  const shift = parallelTotal > 1 ? (parallelIndex - (parallelTotal - 1) / 2) * offsetStep : 0;
  if (shift !== 0 && !link?.fromAnchor && !link?.toAnchor) {
    if (A.side === 'left' || A.side === 'right') {
      A = { ...A, y: Math.max(a.y + 10, Math.min(a.y + ah - 10, A.y + shift)) };
      B = { ...B, y: Math.max(b.y + 10, Math.min(b.y + bh - 10, B.y + shift)) };
    } else {
      A = { ...A, x: Math.max(a.x + 10, Math.min(a.x + aw - 10, A.x + shift)) };
      B = { ...B, x: Math.max(b.x + 10, Math.min(b.x + bw - 10, B.x + shift)) };
    }
  }

  if (wireEndpointDrag && wireEndpointDrag.link === link) {
    if (wireEndpointDrag.end === 'from') A = { ...A, x: wireEndpointDrag.x, y: wireEndpointDrag.y };
    else B = { ...B, x: wireEndpointDrag.x, y: wireEndpointDrag.y };
  }

  const { x: ax, y: ay } = A;
  const { x: bx, y: by } = B;
  let autoPoints = [];
  const custom = !!(link?.fromAnchor || link?.toAnchor || (wireEndpointDrag && wireEndpointDrag.link === link));

  if (!custom) {
    if (Math.abs(dx) >= Math.abs(dy)) {
      let mid = snapEnabled ? snapToGrid((ax + bx) / 2, true) : (ax + bx) / 2;
      if (Math.abs(bx - ax) < 30) mid = (ax + bx) / 2;
      if (shift !== 0) mid += shift * 0.75;
      // Basic obstacle nudge if an unrelated node sits directly on the vertical mid-segment
      for (const ob of obstacles) {
        if (ob.id === a.id || ob.id === b.id) continue;
        const obW = ob.w || 168;
        const obH = ob.h || 92;
        const minY = Math.min(ay, by);
        const maxY = Math.max(ay, by);
        if (mid > ob.x - 10 && mid < ob.x + obW + 10 && maxY > ob.y && minY < ob.y + obH) {
          mid = (mid - ob.x < ob.x + obW - mid) ? ob.x - 22 : ob.x + obW + 22;
        }
      }
      autoPoints = [{ x: mid, y: ay }, { x: mid, y: by }];
    } else {
      let mid = snapEnabled ? snapToGrid((ay + by) / 2, true) : (ay + by) / 2;
      if (Math.abs(by - ay) < 30) mid = (ay + by) / 2;
      if (shift !== 0) mid += shift * 0.75;
      for (const ob of obstacles) {
        if (ob.id === a.id || ob.id === b.id) continue;
        const obW = ob.w || 168;
        const obH = ob.h || 92;
        const minX = Math.min(ax, bx);
        const maxX = Math.max(ax, bx);
        if (mid > ob.y - 10 && mid < ob.y + obH + 10 && maxX > ob.x && minX < ob.x + obW) {
          mid = (mid - ob.y < ob.y + obH - mid) ? ob.y - 22 : ob.y + obH + 22;
        }
      }
      autoPoints = [{ x: ax, y: mid }, { x: bx, y: mid }];
    }
  } else {
    const sideA = A.side || defA.side;
    const sideB = B.side || defB.side;
    const va = endpointVector(sideA);
    const vb = endpointVector(sideB);
    const gap = 24;
    const p1 = { x: ax + va.x * gap, y: ay + va.y * gap };
    const p2 = { x: bx + vb.x * gap, y: by + vb.y * gap };
    const horizontal = Math.abs(p2.x - p1.x) >= Math.abs(p2.y - p1.y);
    if (horizontal) {
      const mid = (p1.x + p2.x) / 2;
      autoPoints = [p1, { x: mid, y: p1.y }, { x: mid, y: p2.y }, p2];
    } else {
      const mid = (p1.y + p2.y) / 2;
      autoPoints = [p1, { x: p1.x, y: mid }, { x: p2.x, y: mid }, p2];
    }
  }

  const points = Array.isArray(link?.points) && link.points.length ? link.points : autoPoints;
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const fullPts = [{ x: ax, y: ay }, ...points.map((q) => ({ x: num(q.x), y: num(q.y) })), { x: bx, y: by }];
  const d = [`M ${num(ax)} ${num(ay)}`, ...points.map((q) => `L ${num(q.x)} ${num(q.y)}`), `L ${num(bx)} ${num(by)}`].join(' ');
  const labelPos = polylineMidpoint(fullPts);

  return {
    d,
    ax,
    ay,
    bx,
    by,
    points,
    autoPoints,
    fullPts,
    labelPos,
    fromSide: A.side || defA.side,
    toSide: B.side || defB.side,
  };
}

export function snapMoveDelta(x, y, w, h, excludeIds, nodes, nodeSizeFn, snapEnabled) {
  let nx = x;
  let ny = y;
  let gx = null;
  let gy = null;
  const tol = 8;
  const stationary = nodes.filter((n) => !excludeIds.includes(n.id));
  let bestX = tol + 1;
  let bestY = tol + 1;

  for (const n of stationary) {
    const { w: nw, h: nh } = nodeSizeFn(n);
    const tx = [n.x, n.x + nw / 2 - w / 2, n.x + nw - w];
    const ty = [n.y, n.y + nh / 2 - h / 2, n.y + nh - h];
    for (const v of tx) {
      const d = Math.abs(v - x);
      if (d < bestX) { bestX = d; nx = v; gx = v + w / 2; }
    }
    for (const v of ty) {
      const d = Math.abs(v - y);
      if (d < bestY) { bestY = d; ny = v; gy = v + h / 2; }
    }
  }
  if (bestX > tol) { nx = snapToGrid(x, snapEnabled); gx = null; }
  if (bestY > tol) { ny = snapToGrid(y, snapEnabled); gy = null; }
  return { x: nx, y: ny, guides: { x: gx, y: gy } };
}

export function computeBoundingBox(state, nodeSizeFn = null, pad = 60) {
  const boxes = [];
  for (const n of state.nodes || []) {
    const sz = nodeSizeFn ? nodeSizeFn(n) : { w: n.w || 168, h: n.h || 92 };
    boxes.push({ x1: n.x, y1: n.y, x2: n.x + sz.w, y2: n.y + sz.h });
  }
  for (const z of state.zones || []) {
    boxes.push({ x1: z.x, y1: z.y, x2: z.x + (z.w || 350), y2: z.y + (z.h || 260) });
  }
  for (const st of state.strokes || []) {
    const pts = st._pts || parseStrokePoints(st.d);
    for (const p of pts) {
      boxes.push({ x1: p.x, y1: p.y, x2: p.x, y2: p.y });
    }
  }
  for (const l of state.links || []) {
    if (Array.isArray(l.points)) {
      for (const p of l.points) {
        boxes.push({ x1: Number(p.x) || 0, y1: Number(p.y) || 0, x2: Number(p.x) || 0, y2: Number(p.y) || 0 });
      }
    }
  }
  if (!boxes.length) return { minX: 0, minY: 0, maxX: 1500, maxY: 980, width: 1500, height: 980 };
  const minX = Math.floor(Math.min(...boxes.map((b) => b.x1)) - pad);
  const minY = Math.floor(Math.min(...boxes.map((b) => b.y1)) - pad);
  const maxX = Math.ceil(Math.max(...boxes.map((b) => b.x2)) + pad);
  const maxY = Math.ceil(Math.max(...boxes.map((b) => b.y2)) + pad);
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(300, maxX - minX),
    height: Math.max(200, maxY - minY),
  };
}

/**
 * Finds all canvas objects (nodes, zones, links, strokes) whose bounds
 * intersect the given world-space rectangle { x1, y1, x2, y2 }.
 */
export function findObjectsInBox(topology, rect, nodeSizeFn = null, activeLayers = null) {
  const x1 = Math.min(rect.x1, rect.x2);
  const x2 = Math.max(rect.x1, rect.x2);
  const y1 = Math.min(rect.y1, rect.y2);
  const y2 = Math.max(rect.y1, rect.y2);
  const sizeOf = (n) => (nodeSizeFn ? nodeSizeFn(n) : { w: n.w || 168, h: n.h || 96 });
  const showZones = activeLayers ? activeLayers.zones !== false : true;
  const showAnnotations = activeLayers ? activeLayers.annotations !== false : true;

  const nodeIds = (topology.nodes || [])
    .filter((n) => {
      const sz = sizeOf(n);
      return n.x + sz.w >= x1 && n.x <= x2 && n.y + sz.h >= y1 && n.y <= y2;
    })
    .map((n) => n.id);

  const zoneIds = showZones
    ? (topology.zones || [])
        .filter((z) => z.x + (z.w || 350) >= x1 && z.x <= x2 && z.y + (z.h || 260) >= y1 && z.y <= y2)
        .map((z) => z.id)
    : [];

  const strokeIndices = showAnnotations
    ? (topology.strokes || [])
        .map((st, i) => {
          const pts = st._pts && st._pts.length ? st._pts : parseStrokePoints(st.d);
          if (!pts.length) return null;
          const xs = pts.map((q) => q.x);
          const ys = pts.map((q) => q.y);
          return { i, bx1: Math.min(...xs), bx2: Math.max(...xs), by1: Math.min(...ys), by2: Math.max(...ys) };
        })
        .filter((q) => q && q.bx2 >= x1 && q.bx1 <= x2 && q.by2 >= y1 && q.by1 <= y2)
        .map((q) => q.i)
    : [];

  const nodeMap = new Map((topology.nodes || []).map((n) => [n.id, n]));
  const linkIndices = (topology.links || [])
    .map((l, i) => ({ l, i, a: nodeMap.get(l.from), b: nodeMap.get(l.to) }))
    .filter((q) => {
      if (!q.a || !q.b) return false;
      const sa = sizeOf(q.a);
      const sb = sizeOf(q.b);
      const lx1 = Math.min(q.a.x, q.b.x);
      const lx2 = Math.max(q.a.x + sa.w, q.b.x + sb.w);
      const ly1 = Math.min(q.a.y, q.b.y);
      const ly2 = Math.max(q.a.y + sa.h, q.b.y + sb.h);
      return lx2 >= x1 && lx1 <= x2 && ly2 >= y1 && ly1 <= y2;
    })
    .map((q) => q.i);

  return { nodeIds, zoneIds, strokeIndices, linkIndices };
}
