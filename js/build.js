// Turn a parametric composition into positive and negative rings.
//
// Carvers are DERIVED from high-level parameters, not hand-placed: joinFlow
// sets the fillet radius at every live connection. The user eventually turns
// one knob; the debug view sees every carver it produced.

import { circleRing, hullRing, flowRings, bezierBridgeRing } from './csg.js';
import { solveFusion } from './geom.js';

// Fillet disc centres: tangent to both lobes, one each side. R must exceed
// half the gap or no such disc exists.
export function filletCentres(x0, y0, r0, x1, y1, r1, R) {
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
  if (d < 1e-9 || d <= Math.abs(r0 - r1)) return [];
  const R0 = R + r0, R1 = R + r1;
  const a = (R0 * R0 - R1 * R1 + d * d) / (2 * d);
  const h2 = R0 * R0 - a * a;
  if (h2 <= 0) return [];
  const h = Math.sqrt(h2), ux = dx / d, uy = dy / d;
  return [1, -1].map((s) => ({
    x: x0 + a * ux - s * h * uy, y: y0 + a * uy + s * h * ux, r: R,
  }));
}

export function build(comp, tol = 0.25) {
  const p = comp.params;
  const byId = Object.fromEntries((comp.lobes ?? []).map((l) => [l.id, l]));
  const positives = [], negatives = [], debug = { bridges: [], carvers: [], links: [] };

  for (const l of comp.lobes ?? []) positives.push(circleRing(l.x, l.y, l.r, tol));
  for (const f of comp.flows ?? []) positives.push(...flowRings(f, tol));

  for (const k of comp.links ?? []) {
    const a = byId[k.a], b = byId[k.b];
    if (!a || !b) continue;
    const gap = Math.hypot(b.x - a.x, b.y - a.y) - a.r - b.r;
    const reach = p.attraction * (a.r + b.r);
    const on = k.mode === 'forced' ? true : k.mode === 'forbidden' ? false : gap <= reach;
    debug.links.push({ a: k.a, b: k.b, on, gap: +gap.toFixed(1), mode: k.mode });
    if (!on) continue;
    const f = solveFusion(a, b, k.fusion ?? p.fusion, p.minNeck);
    if (p.bridge === 'bezier') {
      // The cubic bridge produces its own concavity, so it needs no carver.
      // That keeps carvers for genuine negative space rather than doubling as
      // fillets — which is where they were eating lobes and reaching neighbours.
      const spread = k.spread ?? p.spread ?? 0.6;
      const ring = bezierBridgeRing(a.x, a.y, a.r * f, b.x, b.y, b.r * f,
                                    { spread, handleRate: p.handleRate ?? 2.4 }, tol);
      if (ring) positives.push(ring);
      debug.bridges.push({ a: k.a, b: k.b, fusion: +f.toFixed(2), spread, kind: 'bezier' });
    } else {
      positives.push(hullRing(a.x, a.y, a.r * f, b.x, b.y, b.r * f, tol));
      debug.bridges.push({ a: k.a, b: k.b, fusion: +f.toFixed(2), kind: 'hull' });
      const R = (k.joinFlow ?? p.joinFlow) * (a.r + b.r) / 2;
      if (R > 0) for (const c of filletCentres(a.x, a.y, a.r * f, b.x, b.y, b.r * f, R)) {
        negatives.push(circleRing(c.x, c.y, c.r, tol));
        debug.carvers.push({ ...c, from: `${k.a}-${k.b}`, kind: 'fillet' });
      }
    }
  }

  // Authored carvers: negative space as a first-class design object.
  for (const c of comp.carvers ?? []) {
    if (c.type === 'flow') { negatives.push(...flowRings(c, tol)); debug.carvers.push({ ...c, kind: 'flow' }); }
    else { negatives.push(circleRing(c.x, c.y, c.r, tol)); debug.carvers.push({ ...c, kind: 'authored' }); }
  }
  return { positives, negatives, debug };
}
