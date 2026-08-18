// Parametric construction -> evaluated silhouette.
//
// The composition is a boolean GRAPH of parametric primitives. Flattening and
// clipping happen only to DISPLAY it. The polygon that comes back is an output,
// never the source: circles stay circles, flows stay spine-plus-profile, and
// carvers stay carvers, so the whole construction can be handed to Figma as a
// node tree rather than as one dead contour.

import { tangents, TAU } from './geom.js';
import { bridgeSegments } from './bridge-core.js';

// Segments needed so an arc's chord sags no more than `tol`.
const arcSegs = (r, sweep, tol) =>
  Math.max(2, Math.ceil(Math.abs(sweep) / (2 * Math.acos(Math.max(-1, Math.min(1, 1 - tol / r))))));

function arcPts(out, cx, cy, r, a0, a1, ccw, tol) {
  const raw = ccw ? a0 - a1 : a1 - a0;
  // A full turn must NOT normalise to zero. TAU % TAU is 0, which silently
  // collapsed every circle to a single point and dropped it from the union.
  const sweep = Math.abs(raw) >= TAU - 1e-9 ? TAU : ((raw % TAU) + TAU) % TAU;
  const n = arcSegs(r, sweep, tol);
  for (let i = 1; i <= n; i++) {
    const a = a0 + (ccw ? -1 : 1) * sweep * (i / n);
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
}

export function circleRing(x, y, r, tol = 0.25) {
  const out = [[x + r, y]];
  arcPts(out, x, y, r, 0, TAU, false, tol);
  return out;
}

// Convex hull of two circles as a ring. The exact same construction the
// analytic path uses — flattened here only so the clipper can consume it.
export function hullRing(x0, y0, r0, x1, y1, r1, tol = 0.25) {
  const t = tangents(x0, y0, r0, x1, y1, r1);
  if (!t) return circleRing(...(r0 >= r1 ? [x0, y0, r0] : [x1, y1, r1]), tol);
  const { alpha, beta } = t;
  const a1 = alpha + beta, a2 = alpha - beta;
  const out = [[x0 + r0 * Math.cos(a1), y0 + r0 * Math.sin(a1)]];
  out.push([x1 + r1 * Math.cos(a1), y1 + r1 * Math.sin(a1)]);
  arcPts(out, x1, y1, r1, a1, a2, true, tol);
  out.push([x0 + r0 * Math.cos(a2), y0 + r0 * Math.sin(a2)]);
  arcPts(out, x0, y0, r0, a2, a1, true, tol);
  out.push(out[0].slice());          // explicit close, so clippers agree
  return out;
}

// ── radius profiles ──────────────────────────────────────────────────
//
// THIS is where curvature along a taper comes from. A straight spine with a
// LINEAR radius profile has straight sides — that is the cone the first
// prototype produced. Any non-linear profile bends them, which is what the
// references show and what the hull alone could never do.
export const PROFILES = {
  linear: (t) => t,
  ease: (t) => t * t * (3 - 2 * t),           // smoothstep: convex shoulder
  slow: (t) => t * t,                          // holds the head, then falls away
  fast: (t) => 1 - (1 - t) * (1 - t),          // drops early, long thin tail
  bulge: (t) => Math.sin(Math.PI * t) * 0.35 + t,
};

const bez = (p, t) => {                        // quadratic through 3 control pts
  const u = 1 - t;
  return [u * u * p[0][0] + 2 * u * t * p[1][0] + t * t * p[2][0],
          u * u * p[0][1] + 2 * u * t * p[1][1] + t * t * p[2][1]];
};

// A FLOW is a disc swept along a spine while its radius varies — the
// variable-radius envelope. Realised as the union of consecutive circle-pair
// hulls, which IS the swept region for a piecewise-linear spine, and reuses
// the one construction already proven correct.
export function flowRings(flow, tol = 0.25) {
  const { spine, r0, r1, profile = 'ease', samples = 28 } = flow;
  const prof = PROFILES[profile] ?? PROFILES.linear;
  const pts = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const [x, y] = spine.length === 3 ? bez(spine, t)
      : [spine[0][0] + (spine[1][0] - spine[0][0]) * t,
         spine[0][1] + (spine[1][1] - spine[0][1]) * t];
    pts.push({ x, y, r: r0 + (r1 - r0) * prof(t) });
  }
  const rings = [circleRing(pts[0].x, pts[0].y, pts[0].r, tol)];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    rings.push(hullRing(a.x, a.y, a.r, b.x, b.y, b.r, tol));
  }
  return rings;
}

// ── evaluation ───────────────────────────────────────────────────────
// UNION every positive, SUBTRACT every negative. One call, and the parametric
// model is untouched by it.
export function evaluate(pc, positives, negatives) {
  const pos = positives.map((r) => [r]);
  if (!pos.length) return [];
  let out = pc.union(pos[0], ...pos.slice(1));
  if (negatives.length) {
    const neg = negatives.map((r) => [r]);
    out = pc.difference(out, ...neg);
  }
  return out;
}

export function multiToPath(multi, dp = 2) {
  const f = (v) => +v.toFixed(dp);
  let d = '';
  for (const poly of multi) for (const ring of poly) {
    d += `M${f(ring[0][0])} ${f(ring[0][1])}`;
    for (let i = 1; i < ring.length; i++) d += `L${f(ring[i][0])} ${f(ring[i][1])}`;
    d += 'Z';
  }
  return d;
}


// ── bezier bridge ────────────────────────────────────────────────────
// Delegates to js/bridge-core.js — the SAME function the Figma plugin runs —
// and only flattens the cubics so the clipper can consume them. A second copy
// of the attachment maths here is precisely how the canvas and the vector
// output start to disagree.
function cubicPts(out, p0, c1, c2, p3, tol) {
  const chord = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]);
  const n = Math.max(6, Math.min(64, Math.ceil(chord / Math.max(0.5, tol * 8))));
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u*u*u*p0[0] + 3*u*u*t*c1[0] + 3*u*t*t*c2[0] + t*t*t*p3[0],
              u*u*u*p0[1] + 3*u*u*t*c1[1] + 3*u*t*t*c2[1] + t*t*t*p3[1]]);
  }
}

export function bezierBridgeRing(x0, y0, r0, x1, y1, r1, opts = {}, tol = 0.25) {
  const r = bridgeSegments(x0, y0, r0, x1, y1, r1, opts);
  if (!r) return null;
  let cur = null;
  const out = [];
  for (const s of r.segs) {
    if (s[0] === 'M') { cur = [s[1], s[2]]; out.push(cur.slice()); }
    else { cubicPts(out, cur, [s[1], s[2]], [s[3], s[4]], [s[5], s[6]], tol); cur = [s[5], s[6]]; }
  }
  out.push(out[0].slice());
  return out;
}
