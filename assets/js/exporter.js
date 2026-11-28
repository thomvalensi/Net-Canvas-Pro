import { ICONS, KINDICON, LINK_MEDIA, esc } from './constants.js';
import { computeBoundingBox, computeParallelLinkMap, connectorGeometry } from './geometry.js';
import { toMermaid } from './mermaid.js';

export function buildCleanSvg(topology, { theme = 'dark', includeLegend = true, nodeSizeFn = null } = {}) {
  const isLight = theme === 'light';
  const palette = isLight
    ? {
        bg: '#f8faff',
        text: '#18283f',
        muted: '#52647d',
        nodeFill: '#ffffff',
        nodeStroke: '#b6c5da',
        zoneFill: 'rgba(219, 231, 246, 0.32)',
        zoneStroke: '#94a3b8',
        zoneTitleBg: '#ffffff',
        labelBg: '#f8faff',
        iconBg: '#e4edfc',
        iconFg: '#2563eb',
        ipBg: '#eff6ff',
        ipFg: '#1d4ed8',
      }
    : {
        bg: '#0a1120',
        text: '#eef4ff',
        muted: '#91a4c4',
        nodeFill: '#15233a',
        nodeStroke: '#3b4c6b',
        zoneFill: 'rgba(21, 34, 58, 0.30)',
        zoneStroke: '#526987',
        zoneTitleBg: '#0e1628',
        labelBg: '#0a1120',
        iconBg: '#203858',
        iconFg: '#8cbcff',
        ipBg: '#0d213d',
        ipFg: '#93c5fd',
      };

  const sizeOf = (n) => (nodeSizeFn ? nodeSizeFn(n) : { w: n.w || 168, h: n.h || 96 });
  const bbox = computeBoundingBox(topology, sizeOf, 60);
  const legendH = includeLegend ? 72 : 0;
  const totalW = Math.max(780, bbox.width);
  const totalH = bbox.height + legendH;
  const viewBox = `${bbox.minX} ${bbox.minY} ${totalW} ${totalH}`;

  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="${viewBox}">`);
  parts.push(`<rect x="${bbox.minX}" y="${bbox.minY}" width="${totalW}" height="${totalH}" fill="${palette.bg}"/>`);

  // Zones
  for (const z of topology.zones || []) {
    const zStroke = z.color || palette.zoneStroke;
    parts.push(`<rect x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" rx="18" fill="${palette.zoneFill}" stroke="${esc(zStroke)}" stroke-width="1.5" stroke-dasharray="6 4"/>`);
    const zTitle = z.cidr ? `${z.title} · ${z.cidr}` : z.title;
    const tw = Math.min(z.w - 24, Math.max(80, zTitle.length * 6.5 + 20));
    parts.push(`<rect x="${z.x + 14}" y="${z.y - 12}" width="${tw}" height="22" rx="7" fill="${palette.zoneTitleBg}" stroke="${esc(zStroke)}" stroke-width="1"/>`);
    parts.push(`<text x="${z.x + 24}" y="${z.y + 3}" fill="${palette.muted}" font-family="system-ui, sans-serif" font-size="10.5" font-weight="600">${esc(zTitle)}</text>`);
  }

  // Links
  const nodeMap = new Map((topology.nodes || []).map((n) => [n.id, n]));
  const parallelMap = computeParallelLinkMap(topology.links || []);
  (topology.links || []).forEach((l, idx) => {
    const a = nodeMap.get(l.from);
    const b = nodeMap.get(l.to);
    if (!a || !b) return;
    const sa = sizeOf(a);
    const sb = sizeOf(b);
    const pInfo = parallelMap.get(idx) || { parallelIndex: 0, parallelTotal: 1 };
    const geom = connectorGeometry(a, b, sa.w, sa.h, sb.w, sb.h, l, {
      snapEnabled: false,
      parallelIndex: pInfo.parallelIndex,
      parallelTotal: pInfo.parallelTotal,
    });
    const media = LINK_MEDIA[l.media] || LINK_MEDIA.copper;
    const dashAttr = media.dash ? ` stroke-dasharray="${media.dash}"` : '';
    parts.push(`<path d="${geom.d}" fill="none" stroke="${media.color}" stroke-width="${media.width}"${dashAttr} stroke-linecap="round"/>`);

    const labelParts = [];
    if (l.label) labelParts.push(l.label);
    if (l.speed) labelParts.push(l.speed);
    if (l.vlan) labelParts.push(`VLAN ${l.vlan}`);
    const fullLabel = labelParts.join(' · ');
    if (fullLabel) {
      parts.push(`<text x="${geom.labelPos.x}" y="${geom.labelPos.y - 6}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="10.5" fill="${palette.text}" stroke="${palette.labelBg}" stroke-width="4" paint-order="stroke">${esc(fullLabel)}</text>`);
    }
    if (l.fromPort) {
      parts.push(`<text x="${geom.ax + (geom.fromSide === 'left' ? -8 : 8)}" y="${geom.ay - 6}" text-anchor="${geom.fromSide === 'left' ? 'end' : 'start'}" font-family="monospace" font-size="9" fill="${palette.ipFg}" stroke="${palette.labelBg}" stroke-width="3" paint-order="stroke">${esc(l.fromPort)}</text>`);
    }
    if (l.toPort) {
      parts.push(`<text x="${geom.bx + (geom.toSide === 'left' ? -8 : 8)}" y="${geom.by - 6}" text-anchor="${geom.toSide === 'left' ? 'end' : 'start'}" font-family="monospace" font-size="9" fill="${palette.ipFg}" stroke="${palette.labelBg}" stroke-width="3" paint-order="stroke">${esc(l.toPort)}</text>`);
    }
  });

  // Freehand annotations
  for (const st of topology.strokes || []) {
    parts.push(`<path d="${esc(st.d)}" fill="none" stroke="${esc(st.color || '#f5ad4e')}" stroke-width="${Number(st.width) || 3}" stroke-linecap="round" stroke-linejoin="round"/>`);
  }

  // Nodes
  for (const n of topology.nodes || []) {
    const { w, h } = sizeOf(n);
    const strokeColor = n.color || palette.nodeStroke;
    const cx = n.x + w / 2;
    const iconName = KINDICON[n.kind] || 'box';
    const iconSvg = ICONS[iconName] || ICONS.box;
    parts.push(`<g>`);
    parts.push(`<rect x="${n.x}" y="${n.y}" width="${w}" height="${h}" rx="14" fill="${palette.nodeFill}" stroke="${esc(strokeColor)}" stroke-width="1.5"/>`);
    parts.push(`<rect x="${cx - 14}" y="${n.y + 10}" width="28" height="28" rx="8" fill="${palette.iconBg}"/>`);
    parts.push(`<g transform="translate(${cx - 9}, ${n.y + 15}) scale(0.75)" fill="none" stroke="${palette.iconFg}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${iconSvg}</g>`);
    parts.push(`<text x="${cx}" y="${n.y + 54}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="11.5" font-weight="650" fill="${palette.text}">${esc(n.title)}</text>`);
    if (n.subtitle) {
      parts.push(`<text x="${cx}" y="${n.y + 69}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="9.5" fill="${palette.muted}">${esc(n.subtitle)}</text>`);
    }
    if (n.ip) {
      parts.push(`<text x="${cx}" y="${n.y + (n.subtitle ? 84 : 74)}" text-anchor="middle" font-family="monospace" font-size="9.5" fill="${palette.ipFg}">${esc(n.ip)}</text>`);
    }
    parts.push(`</g>`);
  }

  // Title Block & Legend
  if (includeLegend) {
    const ly = bbox.minY + bbox.height + 8;
    const lx = bbox.minX + 20;
    const lw = totalW - 40;
    parts.push(`<rect x="${lx}" y="${ly}" width="${lw}" height="52" rx="10" fill="${palette.nodeFill}" stroke="${palette.nodeStroke}" stroke-width="1"/>`);
    parts.push(`<text x="${lx + 14}" y="${ly + 21}" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="${palette.text}">${esc(topology.projectName || 'Network Topology')}</text>`);
    const dateStr = new Date().toISOString().slice(0, 10);
    parts.push(`<text x="${lx + 14}" y="${ly + 39}" font-family="system-ui, sans-serif" font-size="10" fill="${palette.muted}">NetCanvas v2 · ${(topology.nodes || []).length} perangkat · ${(topology.links || []).length} koneksi · ${dateStr}</text>`);
    let mx = lx + 340;
    for (const [, m] of Object.entries(LINK_MEDIA).slice(0, 5)) {
      if (mx + 120 > lx + lw) break;
      const dash = m.dash ? ` stroke-dasharray="${m.dash}"` : '';
      parts.push(`<line x1="${mx}" y1="${ly + 26}" x2="${mx + 22}" y2="${ly + 26}" stroke="${m.color}" stroke-width="2.5"${dash}/>`);
      parts.push(`<text x="${mx + 27}" y="${ly + 30}" font-family="system-ui, sans-serif" font-size="9.5" fill="${palette.muted}">${esc(m.label.split(' ')[0])}</text>`);
      mx += 95;
    }
  }

  parts.push('</svg>');
  return parts.join('\n');
}

export function svgToPngBlob(svgString, scale = 2) {
  return new Promise((resolve, reject) => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgString, 'image/svg+xml');
    const svgEl = doc.documentElement;
    const width = Number(svgEl.getAttribute('width')) || 1500;
    const height = Number(svgEl.getAttribute('height')) || 980;
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        const ctx = canvas.getContext('2d');
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0);
        URL.revokeObjectURL(url);
        canvas.toBlob((pngBlob) => {
          if (pngBlob) resolve(pngBlob);
          else reject(new Error('Gagal membuat PNG'));
        }, 'image/png');
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Gagal merender SVG ke gambar PNG'));
    };
    img.src = url;
  });
}

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function buildInventoryCsv(topology) {
  const headers = ['ID', 'Name', 'Kind', 'Subtitle', 'Primary IP', 'VLAN', 'Zone', 'Vendor', 'Model', 'Location', 'Interfaces', 'Note'];
  const rows = [headers.join(',')];
  for (const n of topology.nodes || []) {
    const ifaces = (n.interfaces || []).map((i) => `${i.name}${i.ip ? ':' + i.ip : ''}${i.vlan ? '(V' + i.vlan + ')' : ''}`).join('; ');
    rows.push([
      n.id, n.title, n.kind, n.subtitle, n.ip, n.vlan, n.zone, n.vendor, n.model, n.location, ifaces, n.note,
    ].map(csvCell).join(','));
  }
  return rows.join('\r\n');
}

export function buildCableScheduleCsv(topology) {
  const nodeMap = new Map((topology.nodes || []).map((n) => [n.id, n]));
  const headers = ['Link #', 'From Device', 'From Port', 'To Device', 'To Port', 'Media', 'Speed', 'VLAN Mode', 'VLAN', 'Label'];
  const rows = [headers.join(',')];
  (topology.links || []).forEach((l, i) => {
    const a = nodeMap.get(l.from);
    const b = nodeMap.get(l.to);
    rows.push([
      i + 1,
      a?.title || l.from,
      l.fromPort || '',
      b?.title || l.to,
      l.toPort || '',
      LINK_MEDIA[l.media]?.label || l.media || 'Copper',
      l.speed || '',
      l.vlanMode || '',
      l.vlan || '',
      l.label || '',
    ].map(csvCell).join(','));
  });
  return rows.join('\r\n');
}

export function buildDrawioXml(topology) {
  const cells = ['<mxCell id="0"/>', '<mxCell id="1" parent="0"/>'];
  const idMap = new Map();
  let nextId = 2;

  for (const z of topology.zones || []) {
    const cid = String(nextId++);
    idMap.set(z.id, cid);
    cells.push(`<mxCell id="${cid}" value="${esc(z.title)}" style="rounded=1;whiteSpace=wrap;html=1;dashed=1;fillColor=#dae8fc;strokeColor=#6c8ebf;verticalAlign=top;fontStyle=1;" vertex="1" parent="1"><mxGeometry x="${Math.round(z.x)}" y="${Math.round(z.y)}" width="${Math.round(z.w)}" height="${Math.round(z.h)}" as="geometry"/></mxCell>`);
  }
  for (const n of topology.nodes || []) {
    const cid = String(nextId++);
    idMap.set(n.id, cid);
    const lbl = [n.title, n.ip || n.subtitle].filter(Boolean).join('\n');
    cells.push(`<mxCell id="${cid}" value="${esc(lbl)}" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#f5f5f5;strokeColor=#666666;fontColor=#333333;" vertex="1" parent="1"><mxGeometry x="${Math.round(n.x)}" y="${Math.round(n.y)}" width="${Math.round(n.w || 168)}" height="${Math.round(n.h || 96)}" as="geometry"/></mxCell>`);
  }
  for (const l of topology.links || []) {
    const cid = String(nextId++);
    const src = idMap.get(l.from);
    const dst = idMap.get(l.to);
    if (!src || !dst) continue;
    const lbl = [l.fromPort && l.toPort ? `${l.fromPort}↔${l.toPort}` : '', l.label, l.speed].filter(Boolean).join(' · ');
    cells.push(`<mxCell id="${cid}" value="${esc(lbl)}" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;endArrow=none;" edge="1" parent="1" source="${src}" target="${dst}"><mxGeometry relative="1" as="geometry"/></mxCell>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="NetCanvas"><diagram name="${esc(topology.projectName || 'Topology')}"><mxGraphModel dx="1400" dy="900" grid="1" gridSize="22" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1600" pageHeight="1000"><root>${cells.join('')}</root></mxGraphModel></diagram></mxfile>`;
}

export function buildPrintReportHtml(topology, svgString) {
  const nodeMap = new Map((topology.nodes || []).map((n) => [n.id, n]));
  const deviceRows = (topology.nodes || []).map((n) =>
    `<tr><td>${esc(n.title)}</td><td>${esc(n.kind)}</td><td>${esc(n.ip || '—')}</td><td>${esc(n.vlan || '—')}</td><td>${esc(n.zone || '—')}</td><td>${esc([n.vendor, n.model].filter(Boolean).join(' ') || '—')}</td></tr>`
  ).join('');
  const linkRows = (topology.links || []).map((l, i) => {
    const a = nodeMap.get(l.from);
    const b = nodeMap.get(l.to);
    return `<tr><td>${i + 1}</td><td>${esc(a?.title || l.from)} (${esc(l.fromPort || '—')})</td><td>${esc(b?.title || l.to)} (${esc(l.toPort || '—')})</td><td>${esc(LINK_MEDIA[l.media]?.label || l.media || 'Copper')}</td><td>${esc(l.speed || '—')}</td><td>${esc(l.vlan || '—')}</td><td>${esc(l.label || '—')}</td></tr>`;
  }).join('');

  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${esc(topology.projectName || 'Network Topology')}</title><style>
    body{font:12px/1.45 system-ui,sans-serif;color:#111827;margin:20px}
    h1{font-size:18px;margin:0 0 4px} .meta{color:#4b5563;margin-bottom:14px}
    .diagram svg{max-width:100%;height:auto;border:1px solid #cbd5e1;border-radius:8px}
    h2{font-size:14px;margin:18px 0 8px;page-break-after:avoid}
    table{width:100%;border-collapse:collapse;font-size:11px;margin-bottom:14px}
    th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}
    th{background:#f1f5f9}
    @media print{.no-print{display:none}}
  </style></head><body>
  <div class="no-print" style="margin-bottom:12px"><button onclick="window.print()">Cetak / Simpan sebagai PDF</button></div>
  <h1>${esc(topology.projectName || 'Network Topology')}</h1>
  <div class="meta">Dicetak pada ${esc(new Date().toLocaleString('id-ID'))} · ${(topology.nodes || []).length} Perangkat · ${(topology.links || []).length} Koneksi</div>
  <div class="diagram">${svgString}</div>
  <h2>Daftar Perangkat (Device Inventory)</h2>
  <table><thead><tr><th>Perangkat</th><th>Tipe</th><th>IP / CIDR</th><th>VLAN</th><th>Area / Zona</th><th>Vendor / Model</th></tr></thead><tbody>${deviceRows || '<tr><td colspan="6">Tidak ada perangkat</td></tr>'}</tbody></table>
  <h2>Jadwal Kabel (Cable Schedule)</h2>
  <table><thead><tr><th>#</th><th>Sumber (Port)</th><th>Tujuan (Port)</th><th>Media</th><th>Speed</th><th>VLAN</th><th>Label</th></tr></thead><tbody>${linkRows || '<tr><td colspan="7">Tidak ada koneksi</td></tr>'}</tbody></table>
  </body></html>`;
}

export { toMermaid };
