// Exact circle-pair geometry.
//
// The whole shape language reduces to one construction: the CONVEX HULL of two
// circles. Its boundary is two circular arcs joined by the two outer common
// tangent lines, and each tangent meets its arc TANGENTIALLY — so the hull is
// G1 continuous by construction. No corner is possible and no fillet is needed.
//
// That is what the reference board's construction poster literally draws: guide
// circles, and straight tangents running between circles of different radii.
//
// Nothing here samples a field. Every point is solved, so the same numbers
// drive the canvas, the SVG and the Figma vector.

export const TAU = Math.PI * 2;

// Outer common tangents of two circles.
//
// Returns null when one circle contains the other (no hull distinct from the
// larger circle) or when the centres coincide.
//
//   alpha — direction from c0 to c1
//   beta  — angle from that axis to each tangent point, acos((r0-r1)/d)
//
// For equal radii beta is a right angle and the hull is a stadium. For r0 > r1
// beta closes up and the hull becomes the cone that reads as a teardrop.
export function tangents(x0, y0, r0, x1, y1, r1) {
  const dx = x1 - x0, dy = y1 - y0;
  const d = Math.hypot(dx, dy);
  if (d < 1e-9) return null;
  if (d <= Math.abs(r0 - r1)) return null;   // contained
  const alpha = Math.atan2(dy, dx);
  const beta = Math.acos(Math.max(-1, Math.min(1, (r0 - r1) / d)));
  return { alpha, beta, d };
}

const pt = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];

// The hull's boundary, traced in one consistent direction (decreasing angle).
//
// Winding direction matters: every subpath in the composition is traced the
// same way so a NONZERO fill unions them for free. That is why the prototype
// needs no boolean library at all — and why Figma's native UNION produces the
// identical silhouette from the identical subpaths.
export function hullPath(ctx, x0, y0, r0, x1, y1, r1) {
  const t = tangents(x0, y0, r0, x1, y1, r1);
  if (!t) {                                   // contained: the larger circle
    const [cx, cy, r] = r0 >= r1 ? [x0, y0, r0] : [x1, y1, r1];
    ctx.moveTo(cx + r, cy);
    ctx.arc(cx, cy, r, 0, TAU, true);
    return;
  }
  const { alpha, beta } = t;
  const a1 = alpha + beta, a2 = alpha - beta;
  ctx.moveTo(...pt(x0, y0, r0, a1));
  ctx.lineTo(...pt(x1, y1, r1, a1));
  ctx.arc(x1, y1, r1, a1, a2, true);          // forward cap, through alpha
  ctx.lineTo(...pt(x0, y0, r0, a2));
  ctx.arc(x0, y0, r0, a2, a1, true);          // back cap, through alpha + PI
  ctx.closePath();
}

export function circlePath(ctx, x, y, r) {
  ctx.moveTo(x + r, y);
  ctx.arc(x, y, r, 0, TAU, true);             // same winding as hullPath
}

// Gap between two lobes, measured surface to surface. Negative means they
// already overlap.
export function gap(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y) - a.r - b.r;
}

// Narrowest point of a bone, in world units. This is the number the minimum
// neck control clamps, and it is what tells us whether a join has become an
// accidental pinch rather than an intentional taper.
export function neckWidth(a, b, fusion) {
  const t = tangents(a.x, a.y, a.r * fusion, b.x, b.y, b.r * fusion);
  if (!t) return 2 * Math.min(a.r, b.r) * fusion;
  // The hull narrows monotonically from the larger cap to the smaller, so the
  // tightest cross-section is at the small end.
  return 2 * Math.min(a.r, b.r) * fusion * Math.sin(t.beta);
}

// Raise fusion until the neck clears the minimum, rather than letting a join
// thin into an accidental stalk. Iterated because scaling both radii also
// moves the tangent angle. Shared by every renderer — a second copy of this
// is how the canvas and the vector output start to disagree.
export function solveFusion(a, b, want, minNeck) {
  let f = want;
  for (let i = 0; i < 6; i++) {
    const n = neckWidth(a, b, f);
    if (n >= minNeck || f >= 1) break;
    f = Math.min(1, f * (minNeck / Math.max(1e-6, n)));
  }
  return f;
}

// Minimal Path2D-compatible recorder that emits an SVG `d` string, so the
// exact same hullPath()/circlePath() calls drive canvas and vector output.
export class SvgPath {
  constructor() { this.d = ''; }
  moveTo(x, y) { this.d += `M${f(x)} ${f(y)}`; }
  lineTo(x, y) { this.d += `L${f(x)} ${f(y)}`; }
  closePath() { this.d += 'Z'; }
  arc(cx, cy, r, a0, a1, ccw = false) {
    if (Math.abs(a1 - a0) >= TAU - 1e-9) {     // SVG has no 360-degree arc
      const [mx, my] = [cx + r * Math.cos(a0), cy + r * Math.sin(a0)];
      const [ox, oy] = [cx - r * Math.cos(a0), cy - r * Math.sin(a0)];
      this.d += `A${f(r)} ${f(r)} 0 0 ${ccw ? 0 : 1} ${f(ox)} ${f(oy)}`
             +  `A${f(r)} ${f(r)} 0 0 ${ccw ? 0 : 1} ${f(mx)} ${f(my)}`;
      return;
    }
    // Travel measured in the direction of motion; ccw means decreasing angle,
    // which is SVG sweep-flag 0.
    let travel = ccw ? a0 - a1 : a1 - a0;
    travel = ((travel % TAU) + TAU) % TAU;
    this.d += `A${f(r)} ${f(r)} 0 ${travel > Math.PI ? 1 : 0} ${ccw ? 0 : 1} `
           +  `${f(cx + r * Math.cos(a1))} ${f(cy + r * Math.sin(a1))}`;
  }
}
const f = (v) => +v.toFixed(3);

// Pick the arc direction that passes through a given angle.
function arcVia(ctx, cx, cy, r, a0, a1, via) {
  const norm = (x) => ((x % TAU) + TAU) % TAU;
  ctx.arc(cx, cy, r, a0, a1, !(norm(via - a0) <= norm(a1 - a0)));
}


// Fillet discs: the classical way to curve a join.
//
// Keep the straight-tangent hull, then SUBTRACT a disc tangent to both lobes on
// each side. Its centre sits at R + r from each lobe centre, so it touches both
// without biting into them, and what it removes is exactly the wedge between
// the tangent line and the arc. The result is a concave neck that meets both
// lobes tangentially — G1, no corner.
//
// Subtraction is free here: wound OPPOSITE to every other subpath, a nonzero
// fill treats it as a hole. No boolean library, and Figma's SUBTRACT does the
// same thing with the same circles.
//
// R must be at least half the gap, or no such disc exists. Returns false then.
export function filletDiscs(ctx, x0, y0, r0, x1, y1, r1, R) {
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
  if (d < 1e-9 || d <= Math.abs(r0 - r1)) return false;
  const R0 = R + r0, R1 = R + r1;
  const a = (R0 * R0 - R1 * R1 + d * d) / (2 * d);
  const h2 = R0 * R0 - a * a;
  if (h2 <= 0) return false;
  const h = Math.sqrt(h2);
  const ux = dx / d, uy = dy / d;
  for (const s of [1, -1]) {
    const ox = x0 + a * ux - s * h * uy, oy = y0 + a * uy + s * h * ux;
    ctx.moveTo(ox + R, oy);
    ctx.arc(ox, oy, R, 0, TAU, false);        // reversed winding = subtract
  }
  return true;
}
