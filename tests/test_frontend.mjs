import assert from 'node:assert/strict';
import { DEVICE_CATALOG, LINK_MEDIA, SAMPLE_MERMAID, TEMPLATES } from '../assets/js/constants.js';
import {
  commitSnapshotBeforeChange,
  contentSnapshot,
  flushPendingEditHistory,
  loadNormalizedContent,
  normalizeStroke,
  redoLastChange,
  serialize,
  setHistoryEditBefore,
  state,
  undoLastChange,
  markDirty,
} from '../assets/js/state.js';
import {
  computeBoundingBox,
  computeParallelLinkMap,
  connectorGeometry,
  findObjectsInBox,
  polylineMidpoint,
} from '../assets/js/geometry.js';
import { alignNodes, autoLayoutTopology, distributeNodes } from '../assets/js/layout.js';
import { lintTopology, parseIpCidr, sameSubnet } from '../assets/js/linter.js';
import { inferKind, parseMermaid, toMermaid } from '../assets/js/mermaid.js';
import {
  buildCableScheduleCsv,
  buildCleanSvg,
  buildDrawioXml,
  buildInventoryCsv,
} from '../assets/js/exporter.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`[PASS] ${name}`);
}

test('Catalog has 20+ enterprise device types & 5 templates', () => {
  assert.ok(DEVICE_CATALOG.length >= 20);
  assert.equal(TEMPLATES.length, 5);
  assert.ok(LINK_MEDIA['fiber-sm'] && LINK_MEDIA.lag && LINK_MEDIA.vpn);
});

test('State preserves stroke color/width across serialize, snapshot, and undo/redo', () => {
  loadNormalizedContent({
    projectName: 'Test Stroke',
    nodes: [{ id: 'n1', kind: 'router', title: 'R1', x: 100, y: 100 }],
    links: [],
    zones: [],
    strokes: [{ d: 'M 10 10 L 50 50', color: '#22d3ee', width: 7 }],
  });
  const s1 = serialize();
  assert.equal(s1.strokes[0].color, '#22d3ee');
  assert.equal(s1.strokes[0].width, 7);

  markDirty();
  state.strokes.push(normalizeStroke({ d: 'M 0 0 L 20 20', color: '#ff0000', width: 9 }));
  markDirty();
  assert.equal(state.strokes.length, 2);

  assert.equal(undoLastChange(), true);
  assert.equal(state.strokes.length, 1);
  assert.equal(state.strokes[0].color, '#22d3ee');
  assert.equal(state.strokes[0].width, 7);

  assert.equal(redoLastChange(), true);
  assert.equal(state.strokes.length, 2);
  assert.equal(state.strokes[1].color, '#ff0000');
  assert.ok(contentSnapshot().includes('#ff0000'));
});

test('commitSnapshotBeforeChange records undo history for multi-object drag and edit grouping', () => {
  loadNormalizedContent({
    projectName: 'Drag Undo Test',
    nodes: [
      { id: 'n1', kind: 'router', title: 'R1', x: 100, y: 100 },
      { id: 'n2', kind: 'switch', title: 'SW1', x: 300, y: 100 },
    ],
    links: [{ id: 'l1', from: 'n1', to: 'n2', points: [{ x: 200, y: 150 }] }],
    zones: [{ id: 'z1', title: 'Core', x: 50, y: 50, w: 400, h: 200 }],
    strokes: [{ d: 'M 10 10 L 50 50', color: '#f5ad4e', width: 3 }],
  });

  // Simulate multi-object pointer drag (capture before -> mutate -> commitSnapshotBeforeChange)
  const beforeDrag = contentSnapshot();
  state.nodes[0].x += 80;
  state.nodes[1].x += 80;
  state.zones[0].x += 80;
  state.links[0].points[0].x += 80;
  commitSnapshotBeforeChange(beforeDrag);

  assert.equal(state.nodes[0].x, 180);
  assert.equal(undoLastChange(), true);
  assert.equal(state.nodes[0].x, 100);
  assert.equal(state.nodes[1].x, 300);
  assert.equal(state.zones[0].x, 50);
  assert.equal(state.links[0].points[0].x, 200);

  assert.equal(redoLastChange(), true);
  assert.equal(state.nodes[0].x, 180);

  // Simulate form focusin/focusout with no actual change -> should NOT push bogus undo entry
  setHistoryEditBefore(contentSnapshot());
  flushPendingEditHistory();
  assert.equal(undoLastChange(), true); // should undo the drag, not a no-op edit
  assert.equal(state.nodes[0].x, 100);
});

test('Geometry separates parallel multi-links & computes accurate polyline midpoint', () => {
  const a = { id: 'n1', x: 100, y: 100 };
  const b = { id: 'n2', x: 500, y: 100 };
  const links = [
    { id: 'l1', from: 'n1', to: 'n2', label: 'WAN1' },
    { id: 'l2', from: 'n1', to: 'n2', label: 'WAN2' },
  ];
  const pMap = computeParallelLinkMap(links);
  const g1 = connectorGeometry(a, b, 168, 96, 168, 96, links[0], pMap.get(0));
  const g2 = connectorGeometry(a, b, 168, 96, 168, 96, links[1], pMap.get(1));
  assert.notEqual(g1.ay, g2.ay);
  assert.notEqual(g1.d, g2.d);

  // Polyline midpoint on L-shape (0,0) -> (0,100) -> (100,100) is (0,100)
  const mid = polylineMidpoint([{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }]);
  assert.equal(Math.round(mid.x), 0);
  assert.equal(Math.round(mid.y), 100);

  const bbox = computeBoundingBox({ nodes: [a, b], zones: [], strokes: [], links: [] });
  assert.ok(bbox.width > 500 && bbox.height > 150);

  const hits = findObjectsInBox(
    {
      nodes: [
        { id: 'n1', x: 100, y: 100, w: 168, h: 96 },
        { id: 'n2', x: 500, y: 100, w: 168, h: 96 },
        { id: 'n3', x: 900, y: 700, w: 168, h: 96 },
      ],
      zones: [{ id: 'z1', x: 80, y: 80, w: 620, h: 160 }],
      links: [{ from: 'n1', to: 'n2' }, { from: 'n2', to: 'n3' }],
      strokes: [{ d: 'M 150 150 L 200 180' }, { d: 'M 950 750 L 980 780' }],
    },
    { x1: 90, y1: 90, x2: 550, y2: 220 }
  );
  assert.deepEqual(hits.nodeIds, ['n1', 'n2']);
  assert.deepEqual(hits.zoneIds, ['z1']);
  assert.deepEqual(hits.strokeIndices, [0]);
  assert.ok(hits.linkIndices.includes(0));
});

test('Linter detects invalid IP, duplicate IP, port conflict, subnet mismatch, SPOF, and orphan', () => {
  assert.equal(parseIpCidr('192.168.1.1/24').valid, true);
  assert.equal(parseIpCidr('999.1.1.1/24').valid, false);
  assert.equal(sameSubnet(parseIpCidr('10.0.0.1/24'), parseIpCidr('10.0.0.2/24')), true);
  assert.equal(sameSubnet(parseIpCidr('10.0.0.1/24'), parseIpCidr('10.0.1.2/24')), false);

  const topo = {
    nodes: [
      { id: 'n1', kind: 'router', title: 'CoreR', ip: '10.0.0.1/24', interfaces: [{ name: 'eth0', ip: '10.0.0.1/24' }] },
      { id: 'n2', kind: 'switch', title: 'SW1', ip: '10.0.0.1/24', interfaces: [{ name: 'Gi0/1', ip: '10.0.99.2/24' }] },
      { id: 'n3', kind: 'switch', title: 'SW2', ip: 'bad-ip-999.1', interfaces: [] },
      { id: 'n4', kind: 'pc', title: 'PC1', ip: '10.0.0.10/24', interfaces: [] },
      { id: 'n5', kind: 'pc', title: 'PC2', ip: '10.0.0.11/24', interfaces: [] },
      { id: 'n6', kind: 'server', title: 'OrphanSrv', ip: '10.0.0.50/24', interfaces: [] },
    ],
    links: [
      { id: 'l1', from: 'n1', to: 'n2', fromPort: 'eth0', toPort: 'Gi0/1', media: 'copper' },
      { id: 'l2', from: 'n1', to: 'n3', fromPort: 'eth0', toPort: 'Gi0/1', media: 'copper' },
      { id: 'l3', from: 'n2', to: 'n4' },
      { id: 'l4', from: 'n3', to: 'n5' },
    ],
  };

  const issues = lintTopology(topo);
  const codes = new Set(issues.map((i) => i.code));
  assert.ok(codes.has('DUPLICATE_IP'), 'Expected DUPLICATE_IP');
  assert.ok(codes.has('PORT_CONFLICT'), 'Expected PORT_CONFLICT');
  assert.ok(codes.has('SUBNET_MISMATCH'), 'Expected SUBNET_MISMATCH');
  assert.ok(codes.has('SPOF'), 'Expected SPOF');
  assert.ok(codes.has('ORPHAN_NODE'), 'Expected ORPHAN_NODE');

  const badIpIssues = lintTopology({
    nodes: [{ id: 'n1', kind: 'pc', title: 'Bad', ip: '300.168.1.1/24', interfaces: [] }],
    links: [],
  });
  assert.ok(badIpIssues.some((i) => i.code === 'INVALID_IP'));
});

test('Auto-layout, align, and distribute produce finite coordinates', () => {
  for (const tpl of TEMPLATES) {
    const copy = JSON.parse(JSON.stringify(tpl.content));
    autoLayoutTopology(copy, 'TD', true);
    for (const n of copy.nodes) {
      assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y));
    }
  }
  const nodes = [
    { id: 'a', x: 10, y: 20, w: 100, h: 50 },
    { id: 'b', x: 200, y: 90, w: 100, h: 50 },
    { id: 'c', x: 50, y: 250, w: 100, h: 50 },
  ];
  alignNodes({ nodes }, ['a', 'b', 'c'], 'left');
  assert.equal(nodes[1].x, 10);
  distributeNodes({ nodes }, ['a', 'b', 'c'], 'vertical');
  assert.ok(nodes[1].y > nodes[0].y && nodes[1].y < nodes[2].y);
});

test('Mermaid parse/export round-trip and kind inference', () => {
  assert.equal(inferKind('Core Switch L3'), 'core-switch');
  assert.equal(inferKind('FortiGate Firewall'), 'firewall');
  const parsed = parseMermaid(SAMPLE_MERMAID);
  assert.ok(parsed.nodes.length >= 10);
  assert.ok(parsed.links.length >= 10);
  assert.ok(parsed.zones.length >= 3);
  const mmd = toMermaid(parsed);
  assert.ok(mmd.includes('flowchart LR') && mmd.includes('subgraph'));
});

test('Exporter produces complete SVG, CSVs, and Draw.io XML', () => {
  const topo = TEMPLATES[1].content;
  const svg = buildCleanSvg(topo, { theme: 'dark', includeLegend: true });
  assert.ok(svg.includes('<svg') && svg.includes('Dual ISP WAN') && svg.includes('10.10.10.1/24'));
  assert.ok(!svg.includes('node-resize-handle'));

  const bom = buildInventoryCsv(topo);
  assert.ok(bom.includes('Firewall HA Primary') && bom.includes('10.10.10.1/24'));

  const cable = buildCableScheduleCsv(topo);
  assert.ok(cable.includes('From Port,To Device,To Port,Media,Speed'));

  const drawio = buildDrawioXml(topo);
  assert.ok(drawio.includes('<mxfile') && drawio.includes('<mxGraphModel'));
});

console.log(`\nALL ${passed} FRONTEND MODULE TESTS PASSED.`);
