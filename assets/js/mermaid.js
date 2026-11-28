import { autoLayoutTopology } from './layout.js';

export function labelText(s) {
  return String(s || '')
    .replace(/<br\s*\/?>/gi, ' · ')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\\n/g, ' ')
    .trim();
}

export function inferKind(label) {
  const s = String(label || '').toLowerCase();
  if (/isp|internet|astinet|melsa|modem|wan\b/.test(s)) return 'isp';
  if (/cloud|aws|gcp|azure|vpc/.test(s)) return 'cloud';
  if (/vpn|ipsec|wireguard|tunnel/.test(s)) return 'vpn';
  if (/firewall|fortigate|pfsense|sophos|fw\b/.test(s)) return 'firewall';
  if (/core.?switch|l3.?switch|spine/.test(s)) return 'core-switch';
  if (/load.?balanc|haproxy|f5|nginx.?lb/.test(s)) return 'load-balancer';
  if (/mikrotik|router|gateway|gw\b/.test(s)) return 'router';
  if (/patch.?panel|odf/.test(s)) return 'patch-panel';
  if (/switch|hub|leaf|tor\b/.test(s)) return 'switch';
  if (/hypervisor|proxmox|esxi|vmware|kvm/.test(s)) return 'hypervisor';
  if (/nas|san|storage|synology|truenas/.test(s)) return 'storage';
  if (/nvr|dvr/.test(s)) return 'nvr';
  if (/server|srv/.test(s)) return 'server';
  if (/access point|wi-?fi|\bap\b/.test(s)) return 'wifi';
  if (/camera|cctv|kamera/.test(s)) return 'camera';
  if (/phone|pabx|pbx|telepon|voip/.test(s)) return 'phone';
  if (/printer|scanner|mfp/.test(s)) return 'printer';
  if (/ups|pdu|baterai/.test(s)) return 'ups';
  if (/pc |pc$|accounting|gudang|laptop|komputer|workstation|pos\b/.test(s)) return 'pc';
  return 'generic';
}

export function safeId(s) {
  return String(s).replace(/[^\w]/g, '_');
}

export function parseMermaid(src) {
  const nodes = new Map();
  const links = [];
  const zones = [];
  let currentZone = '';
  const lines = String(src || '').split(/\r?\n/);

  for (const line of lines) {
    const sm = line.match(/^\s*subgraph\s+([\w.-]+)\s*(?:\["?(.+?)"?\])?\s*$/i);
    if (sm) {
      currentZone = (sm[2] || sm[1]).replace(/["']/g, '');
      zones.push({ id: sm[1], title: currentZone });
      continue;
    }
    if (/^\s*end\s*$/i.test(line)) {
      currentZone = '';
      continue;
    }

    const edgeRe = /([\w.-]+)\s*(?:-->|---|==>|-\.->|~~~|---\s*\|\s*"?([^|"\]]+)"?\s*\|\s*---|--\s*\|\s*"?([^|"\]]+)"?\s*\|\s*--|<-->)/g;
    const matches = [...line.matchAll(edgeRe)];
    if (matches.length) {
      const pairs = [];
      const edgePattern = /([\w.-]+)\s*(?:---|-->|==>|-\.->|~~~|<-->)\s*(?:\|\s*"?([^|]+?)"?\s*\|\s*)?([\w.-]+)/g;
      for (const m of line.matchAll(edgePattern)) {
        pairs.push({ a: m[1], b: m[3], label: (m[2] || '').trim() });
      }
      if (pairs.length) {
        pairs.forEach((p) => links.push({ from: p.a, to: p.b, label: p.label }));
        continue;
      }
    }

    const nm = line.match(/^\s*([\w.-]+)\s*(?:\[\[([\s\S]*?)\]\]|\[([\s\S]*?)\]|\(([^\n]*?)\)|\{([^\n]*?)\})/);
    if (nm && !/^subgraph/i.test(line)) {
      const raw = nm[2] || nm[3] || nm[4] || nm[5] || nm[1];
      const title = labelText(raw).replace(/^['"]|['"]$/g, '');
      nodes.set(nm[1], { id: nm[1], title, kind: inferKind(title), zone: currentZone });
    }
  }

  for (const line of lines) {
    const clean = line.trim();
    if (clean.startsWith('subgraph') || clean === 'end' || !/(---|-->|==>|-\.->|<-->)/.test(clean)) continue;
    const parts = [...clean.matchAll(/([\w.-]+)(?:\s*\["?([^\]]+?)"?\])?\s*(---|-->|==>|-\.->|<-->)\s*(?:\|\s*"?([^|]+?)"?\s*\|\s*)?([\w.-]+)(?:\s*\["?([^\]]+?)"?\])?/g)];
    for (const m of parts) {
      const a = m[1];
      const b = m[5];
      if (m[2] && !nodes.has(a)) nodes.set(a, { id: a, title: labelText(m[2]), kind: inferKind(m[2]), zone: '' });
      if (m[6] && !nodes.has(b)) nodes.set(b, { id: b, title: labelText(m[6]), kind: inferKind(m[6]), zone: '' });
      if (!links.some((l) => l.from === a && l.to === b && l.label === (m[4] || '').trim())) {
        links.push({ from: a, to: b, label: (m[4] || '').trim() });
      }
    }
  }

  const outNodes = [...nodes.values()].map((n) => ({
    ...n,
    x: 80,
    y: 80,
    subtitle: n.kind === 'isp' ? 'Internet uplink' : n.kind === 'router' ? 'Network gateway' : '',
  }));

  const zoneTitles = new Set(outNodes.map((n) => n.zone).filter(Boolean));
  const outZones = [...zoneTitles].map((title, idx) => ({
    id: 'zone' + (idx + 1),
    title,
    x: 50,
    y: 50,
    w: 320,
    h: 220,
  }));

  const validLinks = links.filter((l) => nodes.has(l.from) && nodes.has(l.to));
  const result = { nodes: outNodes, links: validLinks, zones: outZones };
  autoLayoutTopology(result, 'TD', true);
  return result;
}

export function toMermaid(topology) {
  let s = 'flowchart LR\n';
  for (const z of topology.zones || []) {
    const members = (topology.nodes || []).filter((n) => n.zone === z.title || n.zone === z.id);
    if (members.length) {
      s += `  subgraph ${safeId(z.id)}["${z.title.replace(/"/g, "'")}"]\n`;
      for (const n of members) {
        s += `    ${safeId(n.id)}["${n.title.replace(/"/g, "'")}${n.ip ? '\\n' + n.ip : ''}"]\n`;
      }
      s += '  end\n';
    }
  }
  const zonedIds = new Set(
    (topology.zones || []).flatMap((z) =>
      (topology.nodes || []).filter((n) => n.zone === z.title || n.zone === z.id).map((n) => n.id)
    )
  );
  for (const n of topology.nodes || []) {
    if (zonedIds.has(n.id)) continue;
    s += `  ${safeId(n.id)}["${n.title.replace(/"/g, "'")}${n.ip ? '\\n' + n.ip : ''}"]\n`;
  }
  for (const l of topology.links || []) {
    const lblParts = [];
    if (l.fromPort || l.toPort) lblParts.push(`${l.fromPort || '?'}↔${l.toPort || '?'}`);
    if (l.label) lblParts.push(l.label);
    if (l.speed) lblParts.push(l.speed);
    const fullLbl = lblParts.join(' · ').replace(/"/g, "'");
    s += `  ${safeId(l.from)} ---${fullLbl ? `|"${fullLbl}"|` : ''} ${safeId(l.to)}\n`;
  }
  return s;
}
