export const NETCANVAS_VERSION = '2.0.0';
export const GRID_SIZE = 22;

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

export const DEVICE_CATEGORIES = [
  { id: 'wan', label: 'WAN & Keamanan' },
  { id: 'routing', label: 'Routing & Switching' },
  { id: 'compute', label: 'Server & Storage' },
  { id: 'endpoint', label: 'Akses & Endpoint' },
  { id: 'infra', label: 'Infrastruktur Fisik' },
];

export const DEVICE_CATALOG = [
  { kind: 'isp', title: 'Internet / ISP', category: 'wan', icon: 'cloud', tier: 0 },
  { kind: 'cloud', title: 'Cloud / VPC', category: 'wan', icon: 'cloud', tier: 0 },
  { kind: 'vpn', title: 'VPN Gateway', category: 'wan', icon: 'vpn', tier: 1 },
  { kind: 'firewall', title: 'Firewall', category: 'wan', icon: 'shield', tier: 1 },

  { kind: 'router', title: 'Router', category: 'routing', icon: 'router', tier: 2 },
  { kind: 'core-switch', title: 'L3 Core Switch', category: 'routing', icon: 'coreSwitch', tier: 2 },
  { kind: 'switch', title: 'L2 Switch', category: 'routing', icon: 'switch', tier: 3 },
  { kind: 'load-balancer', title: 'Load Balancer', category: 'routing', icon: 'balancer', tier: 3 },

  { kind: 'server', title: 'Server', category: 'compute', icon: 'server', tier: 4 },
  { kind: 'hypervisor', title: 'Hypervisor / VM', category: 'compute', icon: 'hypervisor', tier: 4 },
  { kind: 'storage', title: 'NAS / SAN Storage', category: 'compute', icon: 'storage', tier: 4 },
  { kind: 'nvr', title: 'NVR / CCTV Host', category: 'compute', icon: 'nvr', tier: 4 },

  { kind: 'wifi', title: 'Access Point', category: 'endpoint', icon: 'wifi', tier: 4 },
  { kind: 'pc', title: 'PC / Workstation', category: 'endpoint', icon: 'monitor', tier: 5 },
  { kind: 'phone', title: 'IP Phone / PBX', category: 'endpoint', icon: 'phone', tier: 5 },
  { kind: 'camera', title: 'IP Camera', category: 'endpoint', icon: 'camera', tier: 5 },
  { kind: 'printer', title: 'Printer / Scanner', category: 'endpoint', icon: 'printer', tier: 5 },

  { kind: 'patch-panel', title: 'Patch Panel', category: 'infra', icon: 'patchPanel', tier: 3 },
  { kind: 'ups', title: 'UPS / PDU', category: 'infra', icon: 'ups', tier: 5 },
  { kind: 'generic', title: 'Perangkat Lain', category: 'infra', icon: 'box', tier: 5 },
];

export const DEVICE_MAP = Object.fromEntries(DEVICE_CATALOG.map((d) => [d.kind, d]));

export const KINDICON = Object.fromEntries(DEVICE_CATALOG.map((d) => [d.kind, d.icon]));

export const ICONS = {
  cloud: '<path d="M20 16.2A4.5 4.5 0 0 0 17 8h-1.1A6 6 0 1 0 4 14.3"/><path d="M8 16h8a3 3 0 0 0 0-6h-.5"/>',
  vpn: '<rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/><circle cx="12" cy="16" r="1.5"/>',
  shield: '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>',
  router: '<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 11h.01M10 11h.01M14 13h3M12 4v3M8 20h8"/>',
  coreSwitch: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 9h12M6 15h12M9 6.5l-2 2.5 2 2.5M15 12.5l2 2.5-2 2.5"/>',
  switch: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9h.01M10 9h.01M13 9h.01M16 9h.01M7 15h10M12 12v3"/>',
  balancer: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.5 11.2 15.5 7M8.5 12.8 15.5 17"/>',
  server: '<rect x="4" y="3" width="16" height="8" rx="2"/><rect x="4" y="13" width="16" height="8" rx="2"/><path d="M8 7h.01M8 17h.01M12 7h4M12 17h4"/>',
  hypervisor: '<rect x="3" y="3" width="18" height="7" rx="1.5"/><rect x="3" y="14" width="8" height="7" rx="1.5"/><rect x="13" y="14" width="8" height="7" rx="1.5"/><path d="M12 10v2M7 12h10v2M7 12v2"/>',
  storage: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.66 3.58 3 8 3s8-1.34 8-3V5"/><path d="M4 11v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6"/>',
  nvr: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="9" cy="12" r="2.5"/><path d="M14 10h4M14 14h3"/>',
  wifi: '<path d="M5 12.5a11 11 0 0 1 14 0M8 15.5a6.5 6.5 0 0 1 8 0M11 18.5a2 2 0 0 1 2 0"/><circle cx="12" cy="21" r=".5"/>',
  monitor: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M10 5h4M11 18h2"/>',
  camera: '<path d="M4 7h3l2-2h6l2 2h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.5"/>',
  printer: '<path d="M6 9V3h12v6"/><rect x="4" y="9" width="16" height="8" rx="2"/><path d="M6 14h12v7H6z"/>',
  patchPanel: '<rect x="2" y="7" width="20" height="10" rx="1.5"/><path d="M5 10h2v4H5zM9 10h2v4H9zM13 10h2v4h-2zM17 10h2v4h-2z"/>',
  ups: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M13 7l-3 5h4l-3 5"/>',
  box: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 8 9 5 9-5M3 8v9l9 5 9-5V8M12 13v9"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.1 0l3-3A5 5 0 0 0 13 2.9l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.1 0l-3 3A5 5 0 0 0 11 21.1l1.7-1.7"/>',
};

export function icon(name) {
  if (!Object.prototype.hasOwnProperty.call(ICONS, name)) return '';
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}

export const LINK_MEDIA = {
  copper: { label: 'Copper UTP (Cat6)', color: '#5c8dff', dash: '', width: 2.3 },
  'fiber-sm': { label: 'Fiber Single-Mode (SMF)', color: '#f5b041', dash: '', width: 2.6 },
  'fiber-mm': { label: 'Fiber Multi-Mode (MMF)', color: '#22d3ee', dash: '', width: 2.6 },
  wireless: { label: 'Wireless / PtP Link', color: '#c084fc', dash: '7 5', width: 2.2 },
  vpn: { label: 'VPN / IPsec Tunnel', color: '#4ade80', dash: '10 5', width: 2.4 },
  lag: { label: 'LACP / LAG Trunk', color: '#38bdf8', dash: '', width: 4.0 },
  console: { label: 'Serial / Console', color: '#94a3b8', dash: '2 4', width: 1.8 },
};

export const LINK_SPEEDS = ['', '10M', '100M', '1G', '2.5G', '5G', '10G', '25G', '40G', '100G'];
export const VLAN_MODES = [
  { value: '', label: 'Tidak ditentukan' },
  { value: 'access', label: 'Access (Untagged)' },
  { value: 'trunk', label: 'Trunk (Tagged)' },
  { value: 'routed', label: 'Routed (L3)' },
];

export const NODE_ACCENT_COLORS = ['#3b82f6', '#22c5d5', '#42c99a', '#f5ad4e', '#ef7198', '#9b87f5'];

export const SAMPLE_MERMAID = `graph TD
    subgraph Z1["ISP & Cloud"]
        ISP_AST["ISP Astinet<br/>(Modem RWF02)"]
        ISP_MEL["ISP Melsa<br/>(Modem RWF03)"]
    end
    subgraph Z2["Core Network (Area PABX)"]
        MK["Mikrotik Router RO1<br/>(Core Gateway)"]
        CCTV_R["CCTV Router RWF01<br/>(WAN/Input)"]
    end
    subgraph Z3["Office Network (Wall PABX)"]
        SH01["Switch Hub 1 SH01"]
        SRV["Ruang Server<br/>(Main Server)"]
        PC_DEPAN["PC Depan"]
        PC_ACC["PC Accounting"]
        PC_GUD["PC Gudang"]
    end
    subgraph Z4["Telephony / PABX System"]
        SH02["Switch Hub 2 SH02<br/>(Isolated Telephony)"]
        IP_PH["IP Phone MNUS"]
        IP_PBX["IP PABX"]
        IP_CAM1["IP Camera 1"]
        IP_CAM2["IP Camera 2"]
    end
    ISP_AST ---|"WAN Port 5"| MK
    ISP_MEL ---|"WAN Port 3"| MK
    MK ---|"Port 1"| SH01
    MK ---|"Port 2"| CCTV_R
    MK ---|"Port 4"| SRV
    SH01 ---|"Port 2 (Uplink)"| SRV
    SH01 ---|"Port 4"| PC_DEPAN
    SH01 ---|"Port 5"| PC_ACC
    SH01 ---|"Port 6"| PC_GUD
    CCTV_R ---|"Port 1"| IP_CAM1
    CCTV_R ---|"Port 2"| IP_CAM2
    SH02 ---|"Port 1"| IP_PH
    SH02 ---|"Port 2"| IP_PBX`;

export const TEMPLATES = [
  {
    id: 'small-office',
    name: 'Kantor Kecil (Single Router + LAN + WiFi)',
    description: '1 ISP, 1 Firewall/Router Gateway, Switch LAN, Access Point, Server lokal, dan PC kerja.',
    content: {
      format: 'NetCanvas', version: 2, projectName: 'Small Office Topology',
      zones: [
        { id: 'zone1', title: 'WAN Edge', x: 180, y: 40, w: 460, h: 160, cidr: 'Public WAN', vlan: '' },
        { id: 'zone2', title: 'Office LAN (VLAN 10)', x: 60, y: 240, w: 700, h: 410, cidr: '192.168.10.0/24', vlan: '10' },
      ],
      nodes: [
        { id: 'n1', kind: 'isp', title: 'ISP Fiber Biz', subtitle: 'PPPoE / Static', ip: '203.0.113.1/30', x: 320, y: 70, zone: 'WAN Edge', interfaces: [{ name: 'wan0', ip: '203.0.113.1/30', vlan: '', speed: '1G' }] },
        { id: 'n2', kind: 'router', title: 'Gateway Router', subtitle: 'NAT + DHCP', ip: '192.168.10.1/24', x: 320, y: 270, zone: 'Office LAN (VLAN 10)', vlan: '10', interfaces: [{ name: 'ether1', ip: '203.0.113.2/30', speed: '1G' }, { name: 'ether2', ip: '192.168.10.1/24', vlan: '10', speed: '1G' }] },
        { id: 'n3', kind: 'switch', title: 'Office Switch 24P', subtitle: 'L2 Managed', ip: '192.168.10.2/24', x: 320, y: 410, zone: 'Office LAN (VLAN 10)', vlan: '10' },
        { id: 'n4', kind: 'server', title: 'File & AD Server', subtitle: 'Ubuntu LTS', ip: '192.168.10.10/24', x: 90, y: 530, zone: 'Office LAN (VLAN 10)', vlan: '10' },
        { id: 'n5', kind: 'wifi', title: 'Access Point Lt.1', subtitle: 'Corporate SSID', ip: '192.168.10.20/24', x: 320, y: 530, zone: 'Office LAN (VLAN 10)', vlan: '10' },
        { id: 'n6', kind: 'pc', title: 'Workstation Staff', subtitle: 'DHCP Pool', ip: '192.168.10.101/24', x: 550, y: 530, zone: 'Office LAN (VLAN 10)', vlan: '10' },
      ],
      links: [
        { id: 'l1', from: 'n1', to: 'n2', fromPort: 'wan0', toPort: 'ether1', media: 'fiber-sm', speed: '1G', vlanMode: 'routed', label: 'WAN Uplink' },
        { id: 'l2', from: 'n2', to: 'n3', fromPort: 'ether2', toPort: 'Gi0/1', media: 'copper', speed: '1G', vlanMode: 'trunk', vlan: '10', label: 'Trunk LAN' },
        { id: 'l3', from: 'n3', to: 'n4', fromPort: 'Gi0/2', toPort: 'eno1', media: 'copper', speed: '1G', vlanMode: 'access', vlan: '10', label: 'Server Port' },
        { id: 'l4', from: 'n3', to: 'n5', fromPort: 'Gi0/3', toPort: 'eth0', media: 'copper', speed: '1G', vlanMode: 'trunk', vlan: '10', label: 'PoE+ AP' },
        { id: 'l5', from: 'n3', to: 'n6', fromPort: 'Gi0/4', toPort: 'nic0', media: 'copper', speed: '1G', vlanMode: 'access', vlan: '10', label: 'Staff LAN' },
      ],
      strokes: [],
    },
  },
  {
    id: 'dual-wan-dmz',
    name: 'Dual-WAN HA + DMZ Firewall',
    description: 'Redundant 2 ISP, HA Firewall cluster, DMZ untuk Web/Mail, dan Internal Core Switch.',
    content: {
      format: 'NetCanvas', version: 2, projectName: 'Dual-WAN HA + DMZ',
      zones: [
        { id: 'zone1', title: 'Dual ISP WAN', x: 140, y: 30, w: 560, h: 150, cidr: 'WAN', vlan: '' },
        { id: 'zone2', title: 'DMZ Segment (VLAN 50)', x: 640, y: 230, w: 260, h: 280, cidr: '172.16.50.0/24', vlan: '50' },
        { id: 'zone3', title: 'Internal Core (VLAN 10)', x: 100, y: 230, w: 480, h: 350, cidr: '10.10.10.0/24', vlan: '10' },
      ],
      nodes: [
        { id: 'n1', kind: 'isp', title: 'ISP Primary (Fiber)', ip: '198.51.100.1/30', x: 180, y: 55, zone: 'Dual ISP WAN' },
        { id: 'n2', kind: 'isp', title: 'ISP Backup (Metro)', ip: '203.0.113.5/30', x: 460, y: 55, zone: 'Dual ISP WAN' },
        { id: 'n3', kind: 'firewall', title: 'Firewall HA Primary', subtitle: 'Active', ip: '10.10.10.1/24', x: 180, y: 265, zone: 'Internal Core (VLAN 10)', vlan: '10' },
        { id: 'n4', kind: 'firewall', title: 'Firewall HA Secondary', subtitle: 'Passive', ip: '10.10.10.2/24', x: 390, y: 265, zone: 'Internal Core (VLAN 10)', vlan: '10' },
        { id: 'n5', kind: 'core-switch', title: 'Core Switch L3', subtitle: 'SVI Inter-VLAN', ip: '10.10.10.3/24', x: 285, y: 430, zone: 'Internal Core (VLAN 10)', vlan: '10' },
        { id: 'n6', kind: 'server', title: 'DMZ Reverse Proxy', ip: '172.16.50.10/24', x: 685, y: 285, zone: 'DMZ Segment (VLAN 50)', vlan: '50' },
      ],
      links: [
        { id: 'l1', from: 'n1', to: 'n3', fromPort: 'wan1', toPort: 'port1', media: 'fiber-sm', speed: '10G', label: 'WAN-1' },
        { id: 'l2', from: 'n2', to: 'n4', fromPort: 'wan2', toPort: 'port1', media: 'fiber-sm', speed: '1G', label: 'WAN-2' },
        { id: 'l3', from: 'n3', to: 'n4', fromPort: 'ha1', toPort: 'ha1', media: 'lag', speed: '10G', label: 'HA Sync' },
        { id: 'l4', from: 'n3', to: 'n5', fromPort: 'port3', toPort: 'Te1/0/1', media: 'fiber-mm', speed: '10G', vlanMode: 'trunk', label: 'LACP Core' },
        { id: 'l5', from: 'n4', to: 'n5', fromPort: 'port3', toPort: 'Te1/0/2', media: 'fiber-mm', speed: '10G', vlanMode: 'trunk', label: 'LACP Redundant' },
        { id: 'l6', from: 'n3', to: 'n6', fromPort: 'dmz', toPort: 'eth0', media: 'copper', speed: '1G', vlanMode: 'access', vlan: '50', label: 'DMZ Link' },
      ],
      strokes: [],
    },
  },
  {
    id: 'campus-3tier',
    name: '3-Tier Campus (Core - Dist - Access)',
    description: 'Arsitektur klasik Cisco/Enterprise dengan Core redundant, Distribution, dan Access per lantai.',
    content: {
      format: 'NetCanvas', version: 2, projectName: '3-Tier Campus Network',
      zones: [
        { id: 'zone1', title: 'Core Layer', x: 220, y: 40, w: 460, h: 160, cidr: '10.0.0.0/24', vlan: '99' },
        { id: 'zone2', title: 'Distribution Layer', x: 120, y: 240, w: 660, h: 160, cidr: '10.0.1.0/24', vlan: '99' },
        { id: 'zone3', title: 'Access Layer (Lantai 1 & 2)', x: 60, y: 440, w: 780, h: 170, cidr: '10.20.0.0/16', vlan: '20' },
      ],
      nodes: [
        { id: 'n1', kind: 'core-switch', title: 'Core Switch 01', ip: '10.0.0.1/24', x: 250, y: 70, zone: 'Core Layer', vlan: '99' },
        { id: 'n2', kind: 'core-switch', title: 'Core Switch 02', ip: '10.0.0.2/24', x: 480, y: 70, zone: 'Core Layer', vlan: '99' },
        { id: 'n3', kind: 'switch', title: 'Dist Switch A', ip: '10.0.1.1/24', x: 160, y: 270, zone: 'Distribution Layer', vlan: '99' },
        { id: 'n4', kind: 'switch', title: 'Dist Switch B', ip: '10.0.1.2/24', x: 560, y: 270, zone: 'Distribution Layer', vlan: '99' },
        { id: 'n5', kind: 'switch', title: 'Access Floor 1', ip: '10.20.1.2/24', x: 90, y: 470, zone: 'Access Layer (Lantai 1 & 2)', vlan: '20' },
        { id: 'n6', kind: 'wifi', title: 'Campus WiFi AP', ip: '10.20.1.50/24', x: 360, y: 470, zone: 'Access Layer (Lantai 1 & 2)', vlan: '20' },
        { id: 'n7', kind: 'switch', title: 'Access Floor 2', ip: '10.20.2.2/24', x: 630, y: 470, zone: 'Access Layer (Lantai 1 & 2)', vlan: '21' },
      ],
      links: [
        { id: 'l1', from: 'n1', to: 'n2', media: 'lag', speed: '40G', label: 'ISL Stack' },
        { id: 'l2', from: 'n1', to: 'n3', media: 'fiber-mm', speed: '10G', label: 'Uplink A1' },
        { id: 'l3', from: 'n2', to: 'n3', media: 'fiber-mm', speed: '10G', label: 'Uplink A2' },
        { id: 'l4', from: 'n1', to: 'n4', media: 'fiber-mm', speed: '10G', label: 'Uplink B1' },
        { id: 'l5', from: 'n2', to: 'n4', media: 'fiber-mm', speed: '10G', label: 'Uplink B2' },
        { id: 'l6', from: 'n3', to: 'n5', media: 'fiber-mm', speed: '10G', vlanMode: 'trunk', label: 'Trunk F1' },
        { id: 'l7', from: 'n3', to: 'n6', media: 'copper', speed: '2.5G', vlanMode: 'trunk', label: 'PoE++' },
        { id: 'l8', from: 'n4', to: 'n7', media: 'fiber-mm', speed: '10G', vlanMode: 'trunk', label: 'Trunk F2' },
      ],
      strokes: [],
    },
  },
  {
    id: 'branch-vpn',
    name: 'Branch-to-HQ IPsec VPN',
    description: 'Koneksi multi-site antar Kantor Pusat (HQ) dan Kantor Cabang melalui tunnel IPsec terenkripsi.',
    content: {
      format: 'NetCanvas', version: 2, projectName: 'Branch-to-HQ Site VPN',
      zones: [
        { id: 'zone1', title: 'HQ Data Center', x: 60, y: 60, w: 280, h: 430, cidr: '10.10.0.0/16', vlan: '10' },
        { id: 'zone2', title: 'Internet / MPLS', x: 400, y: 60, w: 220, h: 170, cidr: 'WAN', vlan: '' },
        { id: 'zone3', title: 'Branch Office', x: 680, y: 60, w: 280, h: 430, cidr: '10.20.0.0/16', vlan: '20' },
      ],
      nodes: [
        { id: 'n1', kind: 'vpn', title: 'HQ VPN Concentrator', ip: '10.10.0.1/24', x: 115, y: 95, zone: 'HQ Data Center' },
        { id: 'n2', kind: 'server', title: 'HQ ERP Server', ip: '10.10.10.5/24', x: 115, y: 290, zone: 'HQ Data Center' },
        { id: 'n3', kind: 'cloud', title: 'Public Internet', ip: '0.0.0.0/0', x: 425, y: 95, zone: 'Internet / MPLS' },
        { id: 'n4', kind: 'vpn', title: 'Branch VPN Router', ip: '10.20.0.1/24', x: 735, y: 95, zone: 'Branch Office' },
        { id: 'n5', kind: 'switch', title: 'Branch Switch', ip: '10.20.1.2/24', x: 735, y: 250, zone: 'Branch Office' },
        { id: 'n6', kind: 'pc', title: 'Branch POS / PC', ip: '10.20.1.25/24', x: 735, y: 380, zone: 'Branch Office' },
      ],
      links: [
        { id: 'l1', from: 'n1', to: 'n3', media: 'fiber-sm', speed: '1G', label: 'HQ WAN' },
        { id: 'l2', from: 'n3', to: 'n4', media: 'fiber-sm', speed: '500M', label: 'Branch WAN' },
        { id: 'l3', from: 'n1', to: 'n4', media: 'vpn', speed: '500M', label: 'IPsec IKEv2' },
        { id: 'l4', from: 'n1', to: 'n2', media: 'fiber-mm', speed: '10G', label: 'DC Link' },
        { id: 'l5', from: 'n4', to: 'n5', media: 'copper', speed: '1G', label: 'LAN' },
        { id: 'l6', from: 'n5', to: 'n6', media: 'copper', speed: '1G', label: 'Access' },
      ],
      strokes: [],
    },
  },
  {
    id: 'spine-leaf-dc',
    name: 'Spine-Leaf Data Center',
    description: 'Topologi Data Center modern non-blocking dengan 2 Spine, 3 Leaf, Hypervisor, dan SAN Storage.',
    content: {
      format: 'NetCanvas', version: 2, projectName: 'Spine-Leaf Data Center',
      zones: [
        { id: 'zone1', title: 'Spine Fabric', x: 180, y: 40, w: 540, h: 150, cidr: '10.255.0.0/24', vlan: '' },
        { id: 'zone2', title: 'Leaf ToR Switches', x: 60, y: 240, w: 780, h: 150, cidr: '10.255.1.0/24', vlan: '' },
        { id: 'zone3', title: 'Compute & Storage Racks', x: 60, y: 440, w: 780, h: 165, cidr: '10.100.0.0/16', vlan: '100' },
      ],
      nodes: [
        { id: 'n1', kind: 'core-switch', title: 'Spine-01', ip: '10.255.0.1/32', x: 240, y: 70, zone: 'Spine Fabric' },
        { id: 'n2', kind: 'core-switch', title: 'Spine-02', ip: '10.255.0.2/32', x: 480, y: 70, zone: 'Spine Fabric' },
        { id: 'n3', kind: 'switch', title: 'Leaf-01 (ToR)', ip: '10.255.1.1/32', x: 90, y: 270, zone: 'Leaf ToR Switches' },
        { id: 'n4', kind: 'switch', title: 'Leaf-02 (ToR)', ip: '10.255.1.2/32', x: 360, y: 270, zone: 'Leaf ToR Switches' },
        { id: 'n5', kind: 'switch', title: 'Leaf-03 (Storage)', ip: '10.255.1.3/32', x: 630, y: 270, zone: 'Leaf ToR Switches' },
        { id: 'n6', kind: 'hypervisor', title: 'Proxmox Cluster 1', ip: '10.100.1.11/24', x: 90, y: 470, zone: 'Compute & Storage Racks', vlan: '100' },
        { id: 'n7', kind: 'load-balancer', title: 'HAProxy / LB', ip: '10.100.1.20/24', x: 360, y: 470, zone: 'Compute & Storage Racks', vlan: '100' },
        { id: 'n8', kind: 'storage', title: 'All-Flash SAN', ip: '10.100.2.10/24', x: 630, y: 470, zone: 'Compute & Storage Racks', vlan: '200' },
      ],
      links: [
        { id: 'l1', from: 'n1', to: 'n3', media: 'fiber-sm', speed: '100G', label: 'QSFP28' },
        { id: 'l2', from: 'n1', to: 'n4', media: 'fiber-sm', speed: '100G', label: 'QSFP28' },
        { id: 'l3', from: 'n1', to: 'n5', media: 'fiber-sm', speed: '100G', label: 'QSFP28' },
        { id: 'l4', from: 'n2', to: 'n3', media: 'fiber-sm', speed: '100G', label: 'QSFP28' },
        { id: 'l5', from: 'n2', to: 'n4', media: 'fiber-sm', speed: '100G', label: 'QSFP28' },
        { id: 'l6', from: 'n2', to: 'n5', media: 'fiber-sm', speed: '100G', label: 'QSFP28' },
        { id: 'l7', from: 'n3', to: 'n6', media: 'lag', speed: '25G', label: '2x25G LACP' },
        { id: 'l8', from: 'n4', to: 'n7', media: 'fiber-mm', speed: '25G', label: 'SFP28' },
        { id: 'l9', from: 'n5', to: 'n8', media: 'lag', speed: '40G', label: 'iSCSI / NVMe' },
      ],
      strokes: [],
    },
  },
];
