// SVG export. A pure function of the composition so it can be tested without a
// DOM, and so the same builder serves the download, the clipboard and any
// batch tool.
//
// Two modes, because they trade different things:
//
//   parts  — one named element per lobe and per bridge. Figma imports these as
//            named, separately selectable nodes you can natively Union. It does
//            NOT preserve <circle> as an ELLIPSE node (verified: the importer
//            converts every shape to VECTOR), so a lobe arrives as a Bezier
//            path, not a parametric circle. Still the more useful mode.
//   merged — every subpath in a single <path> under a nonzero fill rule. Visually
//            identical, one node, nothing separable. No clipper needed: nonzero
//            winding IS the union, provided every ring winds the same way, which
//            test/winding.test.js pins.

import { lobeOutline, lobePt } from './bridge-core.js';

const f = (v) => +v.toFixed(2);
const segsToD = (segs) =>
  segs.map((s) => s[0] + ' ' + s.slice(1).map(f).join(' ')).join(' ') + ' Z';
const isWarped = (l) => (l.amp || 0) > 1e-6;

function shaped(l) {
  return { x: l.x, y: l.y, r: l.r,
           warp: { amp: l.amp || 0, order: l.order || 3, phase: l.phase || 0 } };
}

// Bounds from the emitted geometry itself, including bezier control points, so
// nothing can fall outside the viewBox.
function bounds(lobes, bridges) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const see = (x, y) => {
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  };
  for (const l of lobes) {
    const rr = l.r * (1 + (l.amp || 0));
    see(l.x - rr, l.y - rr); see(l.x + rr, l.y + rr);
  }
  for (const segs of bridges)
    for (const s of segs) for (let i = 1; i < s.length; i += 2) see(s[i], s[i + 1]);
  if (!isFinite(x0)) return { x0: -100, y0: -100, x1: 100, y1: 100 };
  return { x0, y0, x1, y1 };
}

export function buildSvg(lobes, bridges, opts = {}) {
  const mode = opts.mode || 'parts';
  const ink = opts.ink || '#141414';
  const margin = opts.margin ?? 24;
  const b = bounds(lobes, bridges.map((x) => x.segs));
  const vx = b.x0 - margin, vy = b.y0 - margin;
  const vw = (b.x1 - b.x0) + margin * 2, vh = (b.y1 - b.y0) + margin * 2;
  const head = `<svg xmlns="http://www.w3.org/2000/svg" width="${f(vw)}" height="${f(vh)}"`
    + ` viewBox="${f(vx)} ${f(vy)} ${f(vw)} ${f(vh)}">`;

  if (mode === 'merged') {
    const d = lobes.map((l) => segsToD(lobeOutline(shaped(l))))
      .concat(bridges.map((x) => segsToD(x.segs))).join(' ');
    return head + `<path fill-rule="nonzero" fill="${ink}" d="${d}"/></svg>`;
  }

  const parts = [];
  for (const l of lobes) {
    parts.push(isWarped(l)
      ? `<path id="Lobe ${l.id}" fill="${ink}" d="${segsToD(lobeOutline(shaped(l)))}"/>`
      : `<circle id="Lobe ${l.id}" cx="${f(l.x)}" cy="${f(l.y)}" r="${f(l.r)}" fill="${ink}"/>`);
  }
  for (const x of bridges)
    parts.push(`<path id="Bridge ${x.a}-${x.b}" fill="${ink}" d="${segsToD(x.segs)}"/>`);
  return head + `<g id="lobeform composition">${parts.join('')}</g></svg>`;
}

// The construction, not the contour. Everything needed to rebuild the
// composition — including per-lobe warp and per-link overrides — so a Figma
// plugin can later reconstruct it parametrically rather than inherit an outline.
export function buildJson(lobes, links, params) {
  return JSON.stringify({
    type: 'lobeform-composition',
    version: 1,
    params: { spread: params.spread, fusion: params.fusion,
              attraction: params.attraction, handleRate: params.handleRate },
    lobes: lobes.map((l) => ({ id: l.id, x: f(l.x), y: f(l.y), r: f(l.r),
                               warp: { amp: l.amp || 0, order: l.order || 3, phase: l.phase || 0 } })),
    links: links.map((k) => ({ a: k.a, b: k.b, mode: k.mode,
                               spread: k.spread, fusion: k.fusion })),
  }, null, 2);
}
