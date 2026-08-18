// Parametric construction -> evaluated silhouette.
//
// The composition is a boolean GRAPH of parametric primitives. Flattening and
// clipping happen only to DISPLAY it. The polygon that comes back is an output,
// never the source: circles stay circles, flows stay spine-plus-profile, and
// carvers stay carvers, so the whole construction can be handed to Figma as a
// node tree rather than as one dead contour.

import { tangents, TAU } from './geom.js';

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
//
// The straight-tangent hull has flat sides for an unavoidable reason: both
// tangent points lie ON the common tangent line, so any handle along the local
// tangent is collinear with the chord and the curve stays straight.
//
// The fix is to move the ATTACHMENT POINTS. `spread` interpolates each one
// around its circle between the two circles' intersection angle (spread 0) and
// the pure tangent angle (spread 1). Anywhere below 1 the local tangent is no
// longer parallel to the chord, so a cubic between them bows into a concave
// waist — and still leaves each circle tangentially, so it is G1 by
// construction and cannot produce a corner.
//
// Distance damping falls out of the handle length: as the circles separate the
// handles shorten, so the neck narrows on its own rather than by a threshold.
const clampAcos = (v) => Math.acos(Math.max(-1, Math.min(1, v)));

function cubicPts(out, p0, c1, c2, p3, tol) {
  const chord = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]);
  const n = Math.max(6, Math.min(64, Math.ceil(chord / Math.max(0.5, tol * 8))));
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([
      u*u*u*p0[0] + 3*u*u*t*c1[0] + 3*u*t*t*c2[0] + t*t*t*p3[0],
      u*u*u*p0[1] + 3*u*u*t*c1[1] + 3*u*t*t*c2[1] + t*t*t*p3[1],
    ]);
  }
}

export function bezierBridgeRing(x0, y0, r0, x1, y1, r1, opts = {}, tol = 0.25) {
  const spread = opts.spread ?? 0.6;          // 1 = straight hull, lower = waisted
  const handleRate = opts.handleRate ?? 2.4;
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
  if (d < 1e-9 || d <= Math.abs(r0 - r1)) return null;
  const alpha = Math.atan2(dy, dx);
  const beta = clampAcos((r0 - r1) / d);                       // tangent angle
  const u0 = clampAcos((r0 * r0 + d * d - r1 * r1) / (2 * r0 * d));  // to intersection, from A
  const u1 = clampAcos((r1 * r1 + d * d - r0 * r0) / (2 * r1 * d));  // to intersection, from B

  // Attachment angles, interpolated from intersection toward tangent.
  const th0 = u0 + (beta - u0) * spread;
  const th1 = (Math.PI - u1) + (beta - (Math.PI - u1)) * spread;

  const P = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const side = (s) => {
    const a0 = alpha + s * th0, a1 = alpha + s * th1;
    const p0 = P(x0, y0, r0, a0), p1 = P(x1, y1, r1, a1);
    const chord = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const d2 = Math.min(spread * handleRate, chord / (r0 + r1)) * (r0 + r1);
    // Local tangent, oriented toward the other circle.
    const t0 = [s * Math.sin(a0), -s * Math.cos(a0)];
    const t1 = [s * Math.sin(a1), -s * Math.cos(a1)];
    const h0 = d2 * r0 / (r0 + r1), h1 = d2 * r1 / (r0 + r1);
    return {
      a0, a1, p0, p1,
      c0: [p0[0] + t0[0] * h0, p0[1] + t0[1] * h0],
      c1: [p1[0] - t1[0] * h1, p1[1] - t1[1] * h1],
    };
  };
  const A = side(1), B = side(-1);

  const out = [A.p0.slice()];
  cubicPts(out, A.p0, A.c0, A.c1, A.p1, tol);
  arcPts(out, x1, y1, r1, A.a1, B.a1, true, tol);             // far cap of B
  cubicPts(out, B.p1, B.c1, B.c0, B.p0, tol);
  arcPts(out, x0, y0, r0, B.a0, A.a0, true, tol);             // far cap of A
  out.push(out[0].slice());
  return out;
}
