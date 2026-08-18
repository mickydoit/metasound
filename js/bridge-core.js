// CANONICAL bridge geometry. No imports, no exports used at runtime by the
// plugin — tools/build-plugin.mjs inlines this file verbatim into the Figma
// plugin, so the browser, the SVG renderer and Figma cannot drift apart.
//
// Everything is emitted as cubic segments, including the circular caps. One
// representation feeds all three backends: Figma vectorPaths (cubics only),
// SVG, and the clipper (flattened).

const TAU_ = Math.PI * 2;
const clampAcos_ = (v) => Math.acos(Math.max(-1, Math.min(1, v)));

// Circular arc as <=90deg cubics. 90deg error is ~2.7e-4 of the radius.
function arcSegs_(segs, cx, cy, r, a0, a1, ccw) {
  let sweep = ccw ? a0 - a1 : a1 - a0;
  sweep = Math.abs(sweep) >= TAU_ - 1e-9 ? TAU_ : ((sweep % TAU_) + TAU_) % TAU_;
  const n = Math.max(1, Math.ceil(sweep / (Math.PI / 2)));
  const step = (ccw ? -sweep : sweep) / n;
  const k = (4 / 3) * Math.tan(step / 4);
  let a = a0;
  for (let i = 0; i < n; i++) {
    const b = a + step;
    const x1 = cx + r * Math.cos(a), y1 = cy + r * Math.sin(a);
    const x2 = cx + r * Math.cos(b), y2 = cy + r * Math.sin(b);
    segs.push(['C', x1 - k * r * Math.sin(a), y1 + k * r * Math.cos(a),
                    x2 + k * r * Math.sin(b), y2 - k * r * Math.cos(b), x2, y2]);
    a = b;
  }
}

// Two lobes fused by a cubic bridge.
//
// `spread` slides each attachment point around its own circle between the two
// circles' intersection angle (0) and the pure common-tangent angle (1). At 1
// the attachments sit ON the common tangent, so any handle along the local
// tangent is collinear with the chord and the side is straight - that is the
// flat-sided hull. Below 1 the collinearity breaks and the cubic bows into a
// concave waist, while still leaving each circle tangentially, so no corner is
// expressible anywhere on the outline.
function bridgeSegments(x0, y0, r0, x1, y1, r1, opts) {
  opts = opts || {};
  const spread = opts.spread === undefined ? 0.6 : opts.spread;
  const handleRate = opts.handleRate === undefined ? 2.4 : opts.handleRate;
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
  if (d < 1e-9 || d <= Math.abs(r0 - r1)) return null;
  const alpha = Math.atan2(dy, dx);
  const beta = clampAcos_((r0 - r1) / d);
  const u0 = clampAcos_((r0 * r0 + d * d - r1 * r1) / (2 * r0 * d));
  const u1 = clampAcos_((r1 * r1 + d * d - r0 * r0) / (2 * r1 * d));
  const th0 = u0 + (beta - u0) * spread;
  const th1 = (Math.PI - u1) + (beta - (Math.PI - u1)) * spread;

  const P = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const side = (s) => {
    const a0 = alpha + s * th0, a1 = alpha + s * th1;
    const p0 = P(x0, y0, r0, a0), p1 = P(x1, y1, r1, a1);
    const chord = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const d2 = Math.min(spread * handleRate, chord / (r0 + r1)) * (r0 + r1);
    const t0 = [s * Math.sin(a0), -s * Math.cos(a0)];
    const t1 = [s * Math.sin(a1), -s * Math.cos(a1)];
    const h0 = d2 * r0 / (r0 + r1), h1 = d2 * r1 / (r0 + r1);
    return { a0, a1, p0, p1,
      c0: [p0[0] + t0[0] * h0, p0[1] + t0[1] * h0],
      c1: [p1[0] - t1[0] * h1, p1[1] - t1[1] * h1] };
  };
  const A = side(1), B = side(-1);

  const segs = [['M', A.p0[0], A.p0[1]]];
  segs.push(['C', A.c0[0], A.c0[1], A.c1[0], A.c1[1], A.p1[0], A.p1[1]]);
  arcSegs_(segs, x1, y1, r1, A.a1, B.a1, true);
  segs.push(['C', B.c1[0], B.c1[1], B.c0[0], B.c0[1], B.p0[0], B.p0[1]]);
  arcSegs_(segs, x0, y0, r0, B.a0, A.a0, true);

  // Narrowest cross-section, for the minimum-neck decision and the readout.
  const neck = Math.hypot(A.p0[0] - B.p0[0], A.p0[1] - B.p0[1]);
  // sides exposed so the playground can draw attachment points and handles
  return { segs, neck, gap: d - r0 - r1, sides: [A, B], alpha, beta, spread };
}

// Segments -> SVG path data, optionally pre-normalised so the caller can place
// the node itself. vectorPaths is local-space and Figma re-normalises on
// assignment, shifting x/y to compensate; handing it already-normalised data
// leaves nothing to compensate for.
function segsToPath(segs, normalise) {
  let minX = Infinity, minY = Infinity;
  if (normalise) {
    for (const s of segs) for (let i = 1; i < s.length; i += 2) {
      if (s[i] < minX) minX = s[i];
      if (s[i + 1] < minY) minY = s[i + 1];
    }
  } else { minX = 0; minY = 0; }
  let d = '';
  for (const s of segs) {
    d += s[0];
    for (let i = 1; i < s.length; i += 2) d += ` ${s[i] - minX} ${s[i + 1] - minY}`;
    d += ' ';
  }
  return { data: d + 'Z', minX, minY };
}


// ── warped lobes ─────────────────────────────────────────────────────
//
// A lobe's outline in polar form: r(t) = R * (1 + amp * cos(order*t + phase)).
//
// Low order and modest amplitude is the whole point. The brief's own test is
// whether the originating circle is still legible, so this deliberately cannot
// produce noise: two to four smooth undulations, nothing higher-frequency.
//
// amp is clamped below 1 because r must stay positive; beyond the convexity
// bound 1/(order^2 - 1) the outline develops concave regions, which is allowed
// (the references have them) and reported rather than prevented.
function lobeAmp(l) {
  const w = l.warp || {};
  const amp = w.amp || 0;
  return Math.max(-0.9, Math.min(0.9, amp));
}
function lobeR(l, t) {
  const w = l.warp || {}, a = lobeAmp(l);
  return a === 0 ? l.r : l.r * (1 + a * Math.cos((w.order || 3) * t + (w.phase || 0)));
}
function lobeDR(l, t) {
  const w = l.warp || {}, a = lobeAmp(l);
  if (a === 0) return 0;
  const k = w.order || 3;
  return -l.r * a * k * Math.sin(k * t + (w.phase || 0));
}
function lobePt(l, t) {
  const r = lobeR(l, t);
  return [l.x + r * Math.cos(t), l.y + r * Math.sin(t)];
}
// Exact tangent of the polar curve: dP/dt = (r'cos t - r sin t, r' sin t + r cos t)
function lobeTan(l, t) {
  const r = lobeR(l, t), d = lobeDR(l, t);
  const vx = d * Math.cos(t) - r * Math.sin(t);
  const vy = d * Math.sin(t) + r * Math.cos(t);
  const m = Math.hypot(vx, vy) || 1;
  return [vx / m, vy / m];
}
function isConvex(l, samples) {
  const a = lobeAmp(l);
  if (a === 0) return true;
  const k = (l.warp && l.warp.order) || 3;
  return Math.abs(a) <= 1 / (k * k - 1);
}

// Hermite arc along a warped outline, emitted as cubics.
function warpArc(segs, l, t0, t1, ccw, steps) {
  let sweep = ccw ? t0 - t1 : t1 - t0;
  sweep = Math.abs(sweep) >= TAU_ - 1e-9 ? TAU_ : ((sweep % TAU_) + TAU_) % TAU_;
  const n = Math.max(3, steps || Math.ceil(sweep / 0.35));
  const step = (ccw ? -sweep : sweep) / n;
  let t = t0;
  for (let i = 0; i < n; i++) {
    const b = t + step;
    const p0 = lobePt(l, t), p1 = lobePt(l, b);
    // tangent scaled by the parameter step gives a Hermite-exact cubic
    const m0 = lobeTan(l, t), m1 = lobeTan(l, b);
    const s0 = Math.hypot(lobeDR(l, t), lobeR(l, t)) * Math.abs(step) / 3;
    const s1 = Math.hypot(lobeDR(l, b), lobeR(l, b)) * Math.abs(step) / 3;
    const dir = step > 0 ? 1 : -1;
    segs.push(['C',
      p0[0] + m0[0] * s0 * dir, p0[1] + m0[1] * s0 * dir,
      p1[0] - m1[0] * s1 * dir, p1[1] - m1[1] * s1 * dir,
      p1[0], p1[1]]);
    t = b;
  }
}

// Bridge between two possibly-warped lobes.
//
// With no warp on either lobe this delegates to bridgeSegments() so the Figma
// plugin and the SVG renderer keep byte-identical geometry. With warp, the
// attachment angle is solved against the LOCAL radius (iterated, because the
// radius depends on the angle we are solving for) and the handle direction
// comes from the warped curve's own derivative — so the join stays tangent to
// the outline that is actually drawn, not to a circle that no longer exists.
function bridgeSegmentsW(A, B, opts) {
  opts = opts || {};
  const aA = lobeAmp(A), aB = lobeAmp(B);
  if (aA === 0 && aB === 0) return bridgeSegments(A.x, A.y, A.r, B.x, B.y, B.r, opts);

  const spread = opts.spread === undefined ? 0.6 : opts.spread;
  const handleRate = opts.handleRate === undefined ? 2.4 : opts.handleRate;
  const dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy);
  if (d < 1e-9) return null;
  const alpha = Math.atan2(dy, dx);

  const solve = (s) => {
    let r0 = A.r, r1 = B.r, th0 = 0, th1 = 0;
    for (let i = 0; i < 4; i++) {
      if (d <= Math.abs(r0 - r1)) return null;
      const beta = clampAcos_((r0 - r1) / d);
      const u0 = clampAcos_((r0 * r0 + d * d - r1 * r1) / (2 * r0 * d));
      const u1 = clampAcos_((r1 * r1 + d * d - r0 * r0) / (2 * r1 * d));
      th0 = u0 + (beta - u0) * spread;
      th1 = (Math.PI - u1) + (beta - (Math.PI - u1)) * spread;
      r0 = lobeR(A, alpha + s * th0);
      r1 = lobeR(B, alpha + s * th1);
      if (r0 <= 0 || r1 <= 0) return null;
    }
    const a0 = alpha + s * th0, a1 = alpha + s * th1;
    const p0 = lobePt(A, a0), p1 = lobePt(B, a1);
    const chord = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const d2 = Math.min(spread * handleRate, chord / (r0 + r1)) * (r0 + r1);
    const h0 = d2 * r0 / (r0 + r1), h1 = d2 * r1 / (r0 + r1);
    // Orient each tangent toward the other lobe.
    const orient = (t, from, to) => {
      const wx = to[0] - from[0], wy = to[1] - from[1];
      return (t[0] * wx + t[1] * wy) >= 0 ? t : [-t[0], -t[1]];
    };
    const t0 = orient(lobeTan(A, a0), p0, p1);
    const t1 = orient(lobeTan(B, a1), p1, p0);
    return { a0, a1, p0, p1,
      c0: [p0[0] + t0[0] * h0, p0[1] + t0[1] * h0],
      c1: [p1[0] + t1[0] * h1, p1[1] + t1[1] * h1] };
  };
  const S1 = solve(1), S2 = solve(-1);
  if (!S1 || !S2) return null;

  const segs = [['M', S1.p0[0], S1.p0[1]]];
  segs.push(['C', S1.c0[0], S1.c0[1], S1.c1[0], S1.c1[1], S1.p1[0], S1.p1[1]]);
  warpArc(segs, B, S1.a1, S2.a1, true);
  segs.push(['C', S2.c1[0], S2.c1[1], S2.c0[0], S2.c0[1], S2.p0[0], S2.p0[1]]);
  warpArc(segs, A, S2.a0, S1.a0, true);

  return { segs, neck: Math.hypot(S1.p0[0] - S2.p0[0], S1.p0[1] - S2.p0[1]),
           gap: d - lobeR(A, alpha) - lobeR(B, alpha + Math.PI),
           sides: [S1, S2], alpha, spread,
           convex: { A: isConvex(A), B: isConvex(B) } };
}

// Outline of a single lobe.
//
// ccw MUST match the direction the bridge rings traverse. A bridge ring wraps
// around the far side of BOTH its lobes, so under a nonzero fill an opposite
// winding cancels: a lobe with exactly one link summed to zero and rendered as
// a hole, while lobes with two or more links survived. Winding consistency is
// load-bearing here, not cosmetic — see test/winding.test.js.
function lobeOutline(l) {
  const segs = [['M', ...lobePt(l, 0)]];
  warpArc(segs, l, 0, TAU_, true, Math.max(12, Math.ceil(TAU_ / 0.3)));
  return segs;
}

if (typeof module !== 'undefined') module.exports = { bridgeSegments, bridgeSegmentsW, segsToPath, lobeOutline, lobePt, lobeR, isConvex };
export { bridgeSegments, bridgeSegmentsW, segsToPath, lobeOutline, lobePt, lobeR, isConvex };
