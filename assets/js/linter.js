const IPV4_CIDR_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\/(\d{1,2}))?$/;

export function parseIpCidr(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const m = s.match(IPV4_CIDR_RE);
  if (!m) return { valid: false, raw: s };
  const octets = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  if (octets.some((o) => o < 0 || o > 255)) return { valid: false, raw: s };
  const prefix = m[5] !== undefined ? Number(m[5]) : null;
  if (prefix !== null && (prefix < 0 || prefix > 32)) return { valid: false, raw: s };

  const ipInt = (((octets[0] << 24) >>> 0) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0;
  const ipOnly = octets.join('.');
  const mask = prefix !== null ? (prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0) : null;
  const network = mask !== null ? (ipInt & mask) >>> 0 : null;
  return { valid: true, raw: s, ipOnly, ipInt, prefix, mask, network };
}

export function sameSubnet(a, b) {
  if (!a?.valid || !b?.valid || a.prefix === null || b.prefix === null) return true;
  if (a.prefix === 32 || b.prefix === 32) return true;
  if (a.prefix !== b.prefix) {
    const smallerPrefix = Math.min(a.prefix, b.prefix);
    const mask = smallerPrefix === 0 ? 0 : (0xffffffff << (32 - smallerPrefix)) >>> 0;
    return ((a.ipInt & mask) >>> 0) === ((b.ipInt & mask) >>> 0);
  }
  return a.network === b.network;
}

/**
 * Runs industry-standard network topology validation checks.
 */
export function lintTopology(topology) {
  const issues = [];
  const nodes = topology.nodes || [];
  const links = topology.links || [];
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  // 1. IP format validation & Duplicate IP detection
  const ipRegistry = new Map();
  const checkIp = (rawIp, node, ifaceName = '') => {
    const val = String(rawIp || '').trim();
    if (!val) return;
    // Allow hostnames if they contain letters and no slashes/digits-only dot pattern
    if (/[a-zA-Z]/.test(val) && !/^\d+\.\d+/.test(val)) return;
    const parsed = parseIpCidr(val);
    if (!parsed || !parsed.valid) {
      issues.push({
        severity: 'error',
        code: 'INVALID_IP',
        title: `Format IP/CIDR tidak valid pada ${node.title}`,
        detail: `${ifaceName ? `Interface ${ifaceName}: ` : ''}"${val}" bukan alamat IPv4/CIDR yang valid.`,
        targetType: 'node',
        targetId: node.id,
      });
      return;
    }
    // Skip wildcard 0.0.0.0
    if (parsed.ipOnly === '0.0.0.0') return;
    if (!ipRegistry.has(parsed.ipOnly)) ipRegistry.set(parsed.ipOnly, []);
    ipRegistry.get(parsed.ipOnly).push({ node, ifaceName, raw: val });
  };

  for (const n of nodes) {
    checkIp(n.ip, n, '');
    for (const iface of n.interfaces || []) {
      checkIp(iface.ip, n, iface.name || 'port');
    }
  }

  for (const [ip, holders] of ipRegistry.entries()) {
    if (holders.length > 1) {
      const names = holders.map((h) => h.ifaceName ? `${h.node.title} (${h.ifaceName})` : h.node.title).join(', ');
      issues.push({
        severity: 'error',
        code: 'DUPLICATE_IP',
        title: `Konflik IP Address ${ip}`,
        detail: `IP ${ip} digunakan oleh lebih dari satu perangkat/interface: ${names}.`,
        targetType: 'node',
        targetId: holders[0].node.id,
      });
    }
  }

  // 2. Port Conflict & Subnet Mismatch across Links
  const portUsage = new Map();
  links.forEach((l, idx) => {
    const a = nodeMap.get(l.from);
    const b = nodeMap.get(l.to);
    if (!a || !b) return;

    if (l.fromPort) {
      const key = `${a.id}::${l.fromPort.trim().toLowerCase()}`;
      if (!portUsage.has(key)) portUsage.set(key, []);
      portUsage.get(key).push({ linkIndex: idx, node: a, port: l.fromPort });
    }
    if (l.toPort) {
      const key = `${b.id}::${l.toPort.trim().toLowerCase()}`;
      if (!portUsage.has(key)) portUsage.set(key, []);
      portUsage.get(key).push({ linkIndex: idx, node: b, port: l.toPort });
    }

    // Check interface IP subnet match when both endpoints define CIDR on matching ports
    if (l.media !== 'vpn' && l.fromPort && l.toPort) {
      const ia = (a.interfaces || []).find((i) => i.name.toLowerCase() === l.fromPort.toLowerCase());
      const ib = (b.interfaces || []).find((i) => i.name.toLowerCase() === l.toPort.toLowerCase());
      const pa = ia?.ip ? parseIpCidr(ia.ip) : null;
      const pb = ib?.ip ? parseIpCidr(ib.ip) : null;
      if (pa?.valid && pb?.valid && pa.prefix !== null && pb.prefix !== null && !sameSubnet(pa, pb)) {
        issues.push({
          severity: 'warning',
          code: 'SUBNET_MISMATCH',
          title: `Subnet tidak cocok: ${a.title} ↔ ${b.title}`,
          detail: `${l.fromPort} (${ia.ip}) dan ${l.toPort} (${ib.ip}) berada di subnet berbeda pada link ${l.media || 'copper'}.`,
          targetType: 'link',
          targetId: idx,
        });
      }
    }
  });

  for (const uses of portUsage.values()) {
    if (uses.length > 1) {
      issues.push({
        severity: 'error',
        code: 'PORT_CONFLICT',
        title: `Konflik Port ${uses[0].port} pada ${uses[0].node.title}`,
        detail: `Port "${uses[0].port}" dipakai oleh ${uses.length} kabel berbeda sekaligus.`,
        targetType: 'link',
        targetId: uses[0].linkIndex,
      });
    }
  }

  // 3. Graph connectivity: Orphan nodes & SPOF (Articulation points)
  const adj = new Map(nodes.map((n) => [n.id, new Set()]));
  for (const l of links) {
    if (adj.has(l.from) && adj.has(l.to) && l.from !== l.to) {
      adj.get(l.from).add(l.to);
      adj.get(l.to).add(l.from);
    }
  }

  for (const n of nodes) {
    if ((adj.get(n.id)?.size || 0) === 0 && nodes.length > 1) {
      issues.push({
        severity: 'info',
        code: 'ORPHAN_NODE',
        title: `Perangkat terisolasi: ${n.title}`,
        detail: 'Perangkat ini belum memiliki koneksi ke perangkat lain.',
        targetType: 'node',
        targetId: n.id,
      });
    }
  }

  // Tarjan's articulation points for Single Point of Failure detection on core/infra nodes
  const coreKinds = new Set(['router', 'core-switch', 'firewall', 'switch', 'vpn', 'load-balancer']);
  const disc = new Map();
  const low = new Map();
  const parent = new Map();
  const ap = new Set();
  let time = 0;

  function dfs(u) {
    let children = 0;
    disc.set(u, ++time);
    low.set(u, time);
    for (const v of adj.get(u) || []) {
      if (!disc.has(v)) {
        children++;
        parent.set(v, u);
        dfs(v);
        low.set(u, Math.min(low.get(u), low.get(v)));
        if (!parent.has(u) && children > 1) ap.add(u);
        if (parent.has(u) && low.get(v) >= disc.get(u)) ap.add(u);
      } else if (v !== parent.get(u)) {
        low.set(u, Math.min(low.get(u), disc.get(v)));
      }
    }
  }

  for (const n of nodes) {
    if (!disc.has(n.id)) dfs(n.id);
  }

  for (const id of ap) {
    const n = nodeMap.get(id);
    if (!n || !coreKinds.has(n.kind)) continue;
    // Ignore if only connecting leaf endpoints
    const nonLeafNeighbors = [...(adj.get(id) || [])].filter((nid) => (adj.get(nid)?.size || 0) > 1);
    if (nonLeafNeighbors.length >= 2) {
      issues.push({
        severity: 'warning',
        code: 'SPOF',
        title: `Single Point of Failure: ${n.title}`,
        detail: `Jika ${n.title} down, segmen jaringan di belakangnya akan terputus (pertimbangkan link/perangkat redundan).`,
        targetType: 'node',
        targetId: n.id,
      });
    }
  }

  return issues;
}
