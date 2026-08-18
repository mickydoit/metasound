// The composition: geometry and topology as SEPARATE structures.
//
// Geometry is where lobes are. Topology is which lobes relate. Keeping them
// apart is what allows two forms to sit close together and deliberately NOT
// connect — a purely distance-driven rule cannot express that, and the
// reference board is full of near-misses that are clearly intentional.

import { gap } from './geom.js';

// Link modes:
//   auto      — connects when the gap closes, disconnects when it opens
//   forced    — always connected, however far apart
//   forbidden — never connected, however close
export const MODES = ['auto', 'forced', 'forbidden'];

export function defaultParams() {
  return {
    attraction: 0.55,   // connect when gap < attraction * (rA + rB)
    hysteresis: 0.25,   // disconnect threshold sits this much further out
    fusion: 1.0,        // connection breadth: bone radius as a fraction of lobe radius
    spread: 0.6,        // join flow: 1 = straight hull, lower = concave waist
    handleRate: 2.4,
    minNeck: 6,         // world units; below this a link is refused
    taperOnApproach: false,  // shrink fusion as lobes separate
  };
}

const L = (id, x, y, r) => ({ id, x, y, r });

// Fixtures cover every case in the brief's step list, so each can be judged on
// its own rather than hunting for a configuration that shows the problem.
export const FIXTURES = {
  'pair: equal': {
    lobes: [L('A', -90, 0, 62), L('B', 90, 0, 62)],
    links: [{ a: 'A', b: 'B', mode: 'auto' }],
  },
  'pair: 2:1': {
    lobes: [L('A', -80, 0, 80), L('B', 105, 0, 40)],
    links: [{ a: 'A', b: 'B', mode: 'auto' }],
  },
  'pair: 3:1': {
    lobes: [L('A', -70, 0, 90), L('B', 120, 0, 30)],
    links: [{ a: 'A', b: 'B', mode: 'auto' }],
  },
  'pair: 5:1': {
    lobes: [L('A', -60, 0, 100), L('B', 140, 0, 20)],
    links: [{ a: 'A', b: 'B', mode: 'auto' }],
  },
  'teardrop': {
    lobes: [L('head', -40, -60, 85), L('tip', 90, 130, 14)],
    links: [{ a: 'head', b: 'tip', mode: 'forced' }],
  },
  'teardrop: curved tail': {
    lobes: [L('head', -70, -90, 80), L('m1', 10, 10, 44), L('m2', 70, 90, 24), L('tip', 95, 150, 10)],
    links: [
      { a: 'head', b: 'm1', mode: 'forced' },
      { a: 'm1', b: 'm2', mode: 'forced' },
      { a: 'm2', b: 'tip', mode: 'forced' },
    ],
  },
  'flow: long ribbon': {
    lobes: [L('a', -200, 60, 34), L('b', -110, -30, 40), L('c', 0, 20, 38), L('d', 110, -40, 44), L('e', 200, 40, 30)],
    links: [
      { a: 'a', b: 'b', mode: 'forced' }, { a: 'b', b: 'c', mode: 'forced' },
      { a: 'c', b: 'd', mode: 'forced' }, { a: 'd', b: 'e', mode: 'forced' },
    ],
  },
  'three: triangle': {
    lobes: [L('A', 0, -100, 70), L('B', -95, 60, 58), L('C', 95, 60, 58)],
    links: [
      { a: 'A', b: 'B', mode: 'auto' }, { a: 'B', b: 'C', mode: 'auto' },
      { a: 'A', b: 'C', mode: 'auto' },
    ],
  },
  'three: chain': {
    lobes: [L('A', -150, -40, 66), L('B', 0, 30, 54), L('C', 150, -40, 66)],
    links: [{ a: 'A', b: 'B', mode: 'auto' }, { a: 'B', b: 'C', mode: 'auto' }],
  },
  'three: big + two small': {
    lobes: [L('A', -40, 0, 100), L('B', 120, -80, 34), L('C', 130, 80, 28)],
    links: [{ a: 'A', b: 'B', mode: 'auto' }, { a: 'A', b: 'C', mode: 'auto' }],
  },
  'three: one forbidden': {
    lobes: [L('A', -110, -30, 72), L('B', 30, 20, 62), L('C', 150, -70, 40)],
    links: [
      { a: 'A', b: 'B', mode: 'auto' },
      { a: 'B', b: 'C', mode: 'forbidden' },
    ],
  },
  'cluster: satellite': {
    lobes: [L('A', -70, -20, 78), L('B', 50, 40, 60), L('C', 130, -60, 34), L('S', -170, 120, 26)],
    links: [
      { a: 'A', b: 'B', mode: 'auto' }, { a: 'B', b: 'C', mode: 'auto' },
      { a: 'A', b: 'S', mode: 'forbidden' },
    ],
  },
};

export function loadFixture(name) {
  const f = FIXTURES[name];
  return {
    lobes: f.lobes.map((l) => ({ ...l })),
    links: f.links.map((k) => ({ ...k, fusion: null })),  // null = use global
    params: defaultParams(),
  };
}

// Resolve topology against current geometry. Returns one record per link
// describing WHY it is or is not connected, so the debug view can show the
// decision rather than just the outcome.
export function resolveLinks(comp) {
  const byId = Object.fromEntries(comp.lobes.map((l) => [l.id, l]));
  const p = comp.params;
  return comp.links.map((k) => {
    const a = byId[k.a], b = byId[k.b];
    const g = gap(a, b);
    const reach = p.attraction * (a.r + b.r);
    const drop = reach * (1 + p.hysteresis);
    const fusion = k.fusion ?? p.fusion;

    let connected, reason;
    if (k.mode === 'forbidden') { connected = false; reason = 'forbidden'; }
    else if (k.mode === 'forced') { connected = true; reason = 'forced'; }
    else if (g <= reach) { connected = true; reason = 'in reach'; }
    else if (g <= drop && k._was) { connected = true; reason = 'held by hysteresis'; }
    else { connected = false; reason = g > drop ? 'out of reach' : 'past connect threshold'; }

    // Taper is OPT-IN. Forcing the neck to zero as lobes part produces exactly
    // the accidental pinch the brief rules out, so the default is a clean
    // disconnect at a still-generous width.
    let f = fusion;
    if (connected && p.taperOnApproach && k.mode === 'auto' && g > 0) {
      f = fusion * (1 - 0.45 * Math.min(1, g / Math.max(1e-6, reach)));
    }
    k._was = connected;
    return { link: k, a, b, connected, reason, gap: g, reach, drop, fusion: f };
  });
}
