import { test } from 'node:test';
import assert from 'node:assert';
import { buildSvg, buildJson } from '../js/export.js';
import { bridgeSegments, bridgeSegmentsW } from '../js/bridge-core.js';

const lobes = [
  { id: 'A', x: -140, y: -40, r: 96, amp: 0, order: 3, phase: 0 },
  { id: 'B', x: 60, y: 30, r: 64, amp: 0, order: 3, phase: 0 },
  { id: 'C', x: 210, y: -70, r: 38, amp: 0.12, order: 3, phase: 0.6 },
];
const links = [{ a: 'A', b: 'B', mode: 'auto', spread: null, fusion: 0.9 },
               { a: 'B', b: 'C', mode: 'forced', spread: 0.4, fusion: null }];
const bridges = [
  { a: 'A', b: 'B', segs: bridgeSegments(-140, -40, 96, 60, 30, 64, { spread: 0.55 }).segs },
  { a: 'B', b: 'C', segs: bridgeSegmentsW(lobes[1], { ...lobes[2], warp: { amp: 0.12, order: 3, phase: 0.6 } },
                                          { spread: 0.4 }).segs },
];

test('parts mode emits one named element per lobe and per bridge', () => {
  const svg = buildSvg(lobes, bridges);
  for (const id of ['Lobe A', 'Lobe B', 'Lobe C', 'Bridge A-B', 'Bridge B-C'])
    assert.ok(svg.includes(`id="${id}"`), `missing ${id}`);
  // unwarped lobes stay semantic circles; a warped one cannot be
  assert.ok(svg.includes('<circle id="Lobe A"'), 'A should be a circle');
  assert.ok(svg.includes('<path id="Lobe C"'), 'warped C must be a path');
});

test('merged mode is a single path with nonzero fill', () => {
  const svg = buildSvg(lobes, bridges, { mode: 'merged' });
  assert.strictEqual((svg.match(/<path/g) || []).length, 1);
  assert.ok(svg.includes('fill-rule="nonzero"'));
});

test('viewBox contains all emitted geometry', () => {
  const svg = buildSvg(lobes, bridges, { margin: 0 });
  const [vx, vy, vw, vh] = svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);
  for (const x of bridges) for (const s of x.segs)
    for (let i = 1; i < s.length; i += 2) {
      assert.ok(s[i] >= vx - 0.01 && s[i] <= vx + vw + 0.01, `x ${s[i]} outside viewBox`);
      assert.ok(s[i + 1] >= vy - 0.01 && s[i + 1] <= vy + vh + 0.01, `y ${s[i + 1]} outside viewBox`);
    }
});

test('json carries the construction, not the contour', () => {
  const j = JSON.parse(buildJson(lobes, links, { spread: 0.55, fusion: 1, attraction: 0.55, handleRate: 2.4 }));
  assert.strictEqual(j.lobes.length, 3);
  assert.strictEqual(j.lobes[2].warp.amp, 0.12);
  assert.strictEqual(j.links[0].fusion, 0.9);
  assert.strictEqual(j.links[1].spread, 0.4);
  assert.ok(!JSON.stringify(j).includes('"segs"'), 'must not embed the outline');
});
