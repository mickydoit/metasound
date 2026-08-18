// Winding consistency is an INVARIANT, not a detail.
//
// Every ring the geometry emits is unioned by a nonzero fill (canvas Path2D,
// SVG fill-rule, and Figma's boolean alike). Two overlapping rings of opposite
// winding cancel to a hole. This has bitten three separate times: hand-rolled
// SVG circles in the grid tool, subtractive fillet discs, and lobeOutline
// against the bridge rings. So it gets a test.
import { test } from 'node:test';
import assert from 'node:assert';
import { bridgeSegments, bridgeSegmentsW, lobeOutline } from '../js/bridge-core.js';

// Signed area of a segment list, sampling cubics. Sign encodes direction.
function signedArea(segs, steps = 24) {
  const pts = [];
  let cur = null;
  for (const s of segs) {
    if (s[0] === 'M') { cur = [s[1], s[2]]; pts.push(cur); }
    else {
      const p0 = cur, c1 = [s[1], s[2]], c2 = [s[3], s[4]], p3 = [s[5], s[6]];
      for (let i = 1; i <= steps; i++) {
        const t = i / steps, u = 1 - t;
        pts.push([
          u*u*u*p0[0] + 3*u*u*t*c1[0] + 3*u*t*t*c2[0] + t*t*t*p3[0],
          u*u*u*p0[1] + 3*u*u*t*c1[1] + 3*u*t*t*c2[1] + t*t*t*p3[1],
        ]);
      }
      cur = p3;
    }
  }
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

const A = { x: -140, y: 0, r: 110 };
const B = { x: 140, y: 0, r: 85 };

test('lobe outline and bridge ring wind the same way', () => {
  const la = signedArea(lobeOutline(A));
  const lb = signedArea(lobeOutline(B));
  const br = signedArea(bridgeSegments(A.x, A.y, A.r, B.x, B.y, B.r, { spread: 0.6 }).segs);
  assert.ok(la !== 0 && br !== 0, 'rings must enclose area');
  assert.strictEqual(Math.sign(la), Math.sign(br),
    `lobe ${la.toFixed(0)} and bridge ${br.toFixed(0)} wind oppositely — a degree-1 lobe will render as a hole`);
  assert.strictEqual(Math.sign(lb), Math.sign(br));
});

test('warped lobe outline keeps that winding', () => {
  for (const amp of [0.05, 0.15, 0.3]) {
    for (const order of [2, 3, 5]) {
      const w = { ...A, warp: { amp, order, phase: 0.7 } };
      assert.strictEqual(Math.sign(signedArea(lobeOutline(w))),
                         Math.sign(signedArea(lobeOutline(A))),
                         `amp ${amp} order ${order} flipped winding`);
    }
  }
});

test('warped bridge keeps that winding', () => {
  const Aw = { ...A, warp: { amp: 0.12, order: 3, phase: 0.4 } };
  const Bw = { ...B, warp: { amp: 0.18, order: 2, phase: 1.1 } };
  const br = bridgeSegmentsW(Aw, Bw, { spread: 0.6 });
  assert.ok(br, 'warped bridge should exist');
  assert.strictEqual(Math.sign(signedArea(br.segs)),
                     Math.sign(signedArea(lobeOutline(Aw))));
});

test('warp zero delegates byte-identically', () => {
  assert.strictEqual(
    JSON.stringify(bridgeSegments(A.x, A.y, A.r, B.x, B.y, B.r, { spread: 0.6 }).segs),
    JSON.stringify(bridgeSegmentsW(A, B, { spread: 0.6 }).segs));
});
