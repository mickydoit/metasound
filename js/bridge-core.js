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

if (typeof module !== 'undefined') module.exports = { bridgeSegments, segsToPath };
export { bridgeSegments, segsToPath };
