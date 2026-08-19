// Multi-lobe playground over the existing geometry. bridge-core.js is shared
// with the SVG renderer and the Figma plugin and is not modified here.
//
// State lives where it is edited: warp on the lobe, spread/fusion overrides on
// the link. The panel's global sliders are STAMPS that write to every lobe,
// not a parallel source of truth — per-lobe edits would otherwise be silently
// overwritten by a slider nobody touched.

import { bridgeSegmentsW, lobeOutline, isConvex } from './bridge-core.js?v=8';
import { buildSvg, buildJson } from './export.js?v=1';
import { AudioEngine } from './audio/engine.js';
import { buildFingerprint } from './audio/features.js';
import { paramsFromFingerprint, mulberry32, MAPPINGS } from './voice.js';

const errEl = document.getElementById('err');
const fail = (m) => { errEl.style.display = 'block'; errEl.textContent = String(m); };
addEventListener('error', (e) => fail('ERROR: ' + (e.message || e)));
addEventListener('unhandledrejection', (e) => fail('PROMISE: ' + (e.reason && e.reason.message)));

const MODES = ['auto', 'forced', 'forbidden'];

// Swappable so a fingerprint's seed can make one recording reproduce the same
// composition, while a variation index re-rolls the arrangement without
// changing the voice-derived character.
let RNG = Math.random;
const setSeed = (n) => { RNG = mulberry32(n >>> 0); };
const clearSeed = () => { RNG = Math.random; };
const P = { spread: 0.6, fusion: 1.0, attraction: 0.55, handleRate: 2.4,
            warp: 0, order: 3, phaseSpread: 1.1,
            chainLen: 7, wander: 0.7, sizeVar: 0.55, taper: 0.35, massScale: 1, clusters: 1, separation: 1.3 };
const D = { silhouette: true, circles: true, base: false, centres: false, attach: true,
            handles: false, axis: false, labels: true, invert: false };

let lobes = [], links = [], selLobe = null, selLink = null, seq = 0, lastK = 1;
const nextId = () => String.fromCharCode(65 + (seq++ % 26));
const mk = (x, y, r) => ({ id: nextId(), x, y, r, amp: P.warp, order: P.order, phase: 0 });
const byId = (id) => lobes.find((l) => l.id === id);
const findLink = (a, b) => links.find((k) => (k.a === a && k.b === b) || (k.a === b && k.b === a));
// warp is per-lobe; this is just the shape the geometry expects
const shaped = (l) => ({ x: l.x, y: l.y, r: l.r, warp: { amp: l.amp, order: l.order, phase: l.phase } });
const attachedTo = (l, f) => ({ x: l.x, y: l.y, r: l.r * f,
                                warp: { amp: l.amp, order: l.order, phase: l.phase } });

// ── presets ──────────────────────────────────────────────────────────
function setComposition(ls, autolink = true) {
  seq = 0;
  lobes = ls.map(([x, y, r]) => mk(x, y, r));
  links = [];
  if (autolink) autolink_();
  selLobe = selLink = null;
  refresh();
}
// A random walk with a BOUNDED turn angle, not a scatter. Unbounded direction
// gives a tangle; a bounded turn gives the meandering runs the references are
// full of. Step length is expressed as a multiple of the two radii, so the
// spacing that guarantees a connection falls out of `attraction` rather than
// being a magic number: gap = (rA + rB)(k - 1), reach = attraction * (rA + rB),
// so any k <= 1 + attraction connects.
function randomChain() {
  const n = P.chainLen;
  const rnd = (a, b) => a + RNG() * (b - a);
  const base = 56, spanLo = 1 - 0.62 * P.sizeVar, spanHi = 1 + 0.85 * P.sizeVar;

  let pts = null;
  for (let attempt = 0; attempt < 24 && !pts; attempt++) {
    const out = [];
    let x = 0, y = 0, ang = RNG() * Math.PI * 2;
    let r = base * rnd(spanLo, spanHi);
    out.push([x, y, r]);
    let ok = true;
    for (let i = 1; i < n; i++) {
      ang += rnd(-P.wander, P.wander);
      const nr = base * rnd(spanLo, spanHi);
      const k = rnd(0.85, 1 + P.attraction * 0.9);   // always inside reach
      const step = (r + nr) * k;
      x += Math.cos(ang) * step; y += Math.sin(ang) * step;
      // reject a step that collides with a non-adjacent lobe: the walk would
      // fold back on itself and read as a blob rather than a chain
      for (let j = 0; j < out.length - 1; j++) {
        if (Math.hypot(out[j][0] - x, out[j][1] - y) < (out[j][2] + nr) * 0.95) { ok = false; break; }
      }
      if (!ok) break;
      out.push([x, y, nr]);
      r = nr;
    }
    if (ok && out.length === n) pts = out;
  }
  if (!pts) return;                              // wander too high to place a run

  // fit to the stage
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [px, py, pr] of pts) {
    x0 = Math.min(x0, px - pr); x1 = Math.max(x1, px + pr);
    y0 = Math.min(y0, py - pr); y1 = Math.max(y1, py + pr);
  }
  const fitS = Math.min(stage.clientWidth * 0.86 / Math.max(1, x1 - x0),
                        stage.clientHeight * 0.86 / Math.max(1, y1 - y0), 1.6);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;

  seq = 0;
  lobes = pts.map(([px, py, pr]) => mk((px - cx) * fitS, (py - cy) * fitS, pr * fitS));
  // Chain topology is EXPLICIT — consecutive pairs only. Deriving it from
  // proximity would reintroduce cross-links wherever the walk passes near itself.
  links = [];
  for (let i = 0; i < lobes.length - 1; i++) addLink(lobes[i], lobes[i + 1]);
  selLobe = selLink = null;
  refresh();
}

// Composition by ROLE rather than by independent random radii.
//
// Drawing each radius independently averages into a uniform tube however wide
// the range — a 4.9:1 spread still read as a caterpillar. The references have
// hierarchy: a few substantial masses placed ADJACENT, which is what produces
// the broad fusions and the shaped negative space between them, plus smaller
// accents hanging off the outside. This generates that structure explicitly.
//
// Offered alongside the flat randomisers, not instead of them.
function randomRoles() {
  const rnd = (a, b) => a + RNG() * (b - a);
  const base = 84 * (P.massScale ?? 1);
  // A cluster needs at least three lobes to be a mass with accents; below that
  // it degenerates into a thin worm. So the requested cluster count is capped by
  // the lobe budget rather than starving every group.
  const wanted = Math.max(1, Math.min(3, Math.round(P.clusters ?? 1)));
  const K = Math.max(1, Math.min(wanted, Math.floor(Math.max(2, P.chainLen) / 2.5)));
  const sep = P.separation ?? 1.3;
  const total = Math.max(K * 2, P.chainLen);

  // Cluster centres first, spaced by SEPARATION so the groups read as separate
  // forms rather than one mass. Links never cross between clusters — each
  // accent's host is inside its own group — which is what keeps the negative
  // space between them clean instead of being spanned by a plank.
  const ringR = base * 2.9 * sep;
  const centres = [];
  const a0 = RNG() * Math.PI * 2;
  for (let c = 0; c < K; c++) {
    if (K === 1) { centres.push([0, 0]); continue; }
    const a = a0 + (c / K) * Math.PI * 2 + rnd(-0.3, 0.3);
    centres.push([Math.cos(a) * ringR * rnd(0.85, 1.15),
                  Math.sin(a) * ringR * rnd(0.85, 1.15)]);
  }

  const placed = [];                             // {x, y, r, role, host, cl} — host is a GLOBAL index
  // Cluster-aware clearance. WITHIN a cluster, 0.62 of the radius sum lets
  // masses overlap and fuse — that overlap is what makes the broad joins. ACROSS
  // clusters that same tolerance welded separate groups into one silhouette, so
  // a real gap is required: unlinked lobes that overlap read as two raw circles
  // crossing, and linked-looking merges destroy the negative space the clusters
  // exist to create.
  const APART = 1.28;
  const fits = (x, y, r, allow, cl) => placed.every((q, i) =>
    i === allow
      ? true
      : Math.hypot(q.x - x, q.y - y) > (q.r + r) * (q.cl === cl ? 0.62 : APART));

  const massSpan = 0.14 + 0.22 * P.sizeVar;
  const accSpan = 0.30 + 0.30 * P.sizeVar;
  const T = P.taper;

  for (let c = 0; c < K; c++) {
    const [ox, oy] = centres[c];
    const want = Math.max(2, Math.round(total / K) + (c < total % K ? 1 : 0));
    const nMass = Math.max(1, Math.min(3, Math.round(want * 0.45)));
    const first = placed.length;
    placed.push({ x: ox, y: oy, r: base * rnd(1 - massSpan, 1 + massSpan), role: 'mass', host: -1, cl: c });

    // masses adjacent to another mass IN THIS CLUSTER
    for (let m = 1; m < nMass; m++) {
      for (let t = 0; t < 60; t++) {
        const pool = [];
        for (let i = first; i < placed.length; i++) if (placed[i].role === 'mass') pool.push(i);
        const hostI = pool[Math.floor(RNG() * pool.length)];
        const h = placed[hostI];
        const r = base * rnd(1 - massSpan, 1 + massSpan);
        const ang = rnd(0, Math.PI * 2);
        const d = (h.r + r) * rnd(0.72, 1.02);
        const x = h.x + Math.cos(ang) * d, y = h.y + Math.sin(ang) * d;
        if (fits(x, y, r, hostI, c)) { placed.push({ x, y, r, role: 'mass', host: hostI, cl: c }); break; }
      }
    }

    const masses = [];
    for (let i = first; i < placed.length; i++) if (placed[i].role === 'mass') masses.push(i);
    const usedAng = new Map(masses.map((i) => [i, []]));
    const MIN_SEP = 0.9;
    let made = placed.length - first;
    for (let k = 0; made < want; k++) {
      if (k > want * 6) break;
      const hostI = masses[k % masses.length];
      const h = placed[hostI];
      const ratio = (0.5 - accSpan * 0.2 + rnd(0, accSpan * 0.4)) * (1 - T) + rnd(0.17, 0.26) * T;
      let ok = false;
      for (let t = 0; t < 90 && !ok; t++) {
        const r = Math.max(9, h.r * ratio);
        const ang = rnd(0, Math.PI * 2);
        if (usedAng.get(hostI).some((q) =>
          Math.abs(((ang - q + Math.PI) % (Math.PI * 2)) - Math.PI) < MIN_SEP)) continue;
        const gapK = rnd(1.06 + 0.5 * T * P.attraction, 1 + P.attraction * (0.8 + 0.2 * T));
        const d = (h.r + r) * gapK;
        const x = h.x + Math.cos(ang) * d, y = h.y + Math.sin(ang) * d;
        if (!fits(x, y, r, hostI, c)) continue;
        const me = placed.length;
        placed.push({ x, y, r, role: 'accent', host: hostI, cl: c });
        usedAng.get(hostI).push(ang);
        made++;
        ok = true;
        if (T > 0.5 && made < want && k % 2 === 0) {
          const r2 = Math.max(7, r * rnd(0.45, 0.7));
          const d2 = (r + r2) * rnd(1.02, 1 + P.attraction * 0.9);
          const ang2 = ang + rnd(-0.5, 0.5);
          const x2 = x + Math.cos(ang2) * d2, y2 = y + Math.sin(ang2) * d2;
          if (fits(x2, y2, r2, me, c)) {
            placed.push({ x: x2, y: y2, r: r2, role: 'tip', host: me, cl: c });
            made++;
          }
        }
      }
      if (!ok) break;
    }
  }

  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of placed) {
    x0 = Math.min(x0, q.x - q.r); x1 = Math.max(x1, q.x + q.r);
    y0 = Math.min(y0, q.y - q.r); y1 = Math.max(y1, q.y + q.r);
  }
  const fitS = Math.min(stage.clientWidth * 0.84 / Math.max(1, x1 - x0),
                        stage.clientHeight * 0.84 / Math.max(1, y1 - y0), 1.5);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;

  seq = 0;
  // MIN_TIP after the fit scale, not before: flooring pre-scale let fitS < 1
  // shrink a tip below it and a long cone with a vanishing cap reads as a point.
  const MIN_TIP = 13;
  lobes = placed.map((q) => mk((q.x - cx) * fitS, (q.y - cy) * fitS,
                               Math.max(MIN_TIP, q.r * fitS)));
  links = [];
  for (let i = 0; i < placed.length; i++) {
    const h = placed[i].host;
    if (h < 0) continue;
    addLink(lobes[h], lobes[i]);
    if (placed[i].role !== 'mass' && P.taper > 0.05) {
      const k = links[links.length - 1];
      if (k) k.spread = 0.80 + 0.14 * P.taper;
    }
  }
  lastK = K;
  selLobe = selLink = null;
  refresh();
}

const PRESETS = {
  reference: () => setComposition([[-140, 0, 110], [140, 0, 85]]),
  chain: () => setComposition([[-300, 40, 62], [-190, -30, 34], [-80, 20, 52], [30, -40, 30],
                               [140, 10, 58], [240, 80, 32], [330, 20, 48]]),
  cluster: () => setComposition([[0, -110, 86], [-120, 70, 72], [120, 65, 66], [250, -60, 30]]),
  random: () => {
    const n = 4 + Math.floor(Math.random() * 5), ls = [];
    for (let i = 0; i < n; i++) {
      // Reject a placement that sits almost on top of an existing lobe: it
      // contributes nothing to the silhouette and overprints its label.
      for (let tries = 0; tries < 40; tries++) {
        const x = -320 + Math.random() * 640, y = -200 + Math.random() * 400;
        const r = 26 + Math.random() * 90;
        const clash = ls.some(([px, py, pr]) =>
          Math.hypot(px - x, py - y) < Math.max(pr, r) * 0.7);
        if (!clash) { ls.push([x, y, r]); break; }
      }
    }
    setComposition(ls);
  },
};

// Links are EXPLICIT. Auto-link only SEEDS the graph from proximity; it is not
// the connection rule, which is what lets two lobes sit close and stay apart.
const surfaceGap = (a, b) => Math.hypot(b.x - a.x, b.y - a.y) - a.r - b.r;
const inReach = (a, b) => surfaceGap(a, b) <= P.attraction * (a.r + b.r);
const addLink = (a, b) => {
  if (!findLink(a.id, b.id)) links.push({ a: a.id, b: b.id, mode: 'auto', spread: null, fusion: null });
};

// Spanning tree over reachable pairs (Prim, weighted by surface gap).
//
// Linking EVERY pair in reach is quadratic: seven lobes sitting close together
// produce twenty-one straight bridges spanning the whole group, which renders
// as a tangle rather than a chain. A tree gives n-1 links and follows the
// arrangement, so a row of lobes becomes a chain and a cluster becomes a branch.
function autolinkTree() {
  if (lobes.length < 2) return;
  // A spanning FOREST, not a tree. Growing from a single seed and breaking when
  // the frontier runs dry abandons every other group — so a second cluster kept
  // its lobes unlinked, and any overlapping pair inside it rendered as two raw
  // circles crossing at a hard lens. Whenever the frontier is exhausted, reseed
  // from an unvisited lobe and keep going.
  const seen = new Set();
  while (seen.size < lobes.length) {
    const seed = lobes.find((l) => !seen.has(l.id));
    seen.add(seed.id);
    const comp = new Set([seed.id]);
    for (;;) {
      let best = null, bestGap = Infinity;
      for (const a of lobes) {
        if (!comp.has(a.id)) continue;
        for (const b of lobes) {
          if (comp.has(b.id) || seen.has(b.id)) continue;
          const g = surfaceGap(a, b);
          if (g < bestGap && inReach(a, b)) { bestGap = g; best = [a, b]; }
        }
      }
      if (!best) break;
      addLink(best[0], best[1]);
      comp.add(best[1].id);
      seen.add(best[1].id);
    }
  }
}
function autolinkAll() {
  for (let i = 0; i < lobes.length; i++) for (let j = i + 1; j < lobes.length; j++)
    if (inReach(lobes[i], lobes[j])) addLink(lobes[i], lobes[j]);
}
const autolink_ = autolinkTree;

function resolve() {
  return links.map((k) => {
    const a = byId(k.a), b = byId(k.b);
    if (!a || !b) return null;
    const gap = Math.hypot(b.x - a.x, b.y - a.y) - a.r - b.r;
    const reach = P.attraction * (a.r + b.r);
    let on, why;
    if (k.mode === 'forbidden') { on = false; why = 'forbidden'; }
    else if (k.mode === 'forced') { on = true; why = 'forced'; }
    else if (gap <= reach) { on = true; why = 'in reach'; }
    else { on = false; why = 'out of reach'; }
    let br = null, note = '';
    const f = k.fusion ?? P.fusion, sp = k.spread ?? P.spread;
    if (on) {
      br = bridgeSegmentsW(attachedTo(a, f), attachedTo(b, f),
                           { spread: sp, handleRate: P.handleRate });
      if (!br) { on = false; note = 'contained'; }
    }
    return { k, a, b, on, why, gap, reach, br, note, f, sp };
  }).filter(Boolean);
}

// ── draw ─────────────────────────────────────────────────────────────
const stage = document.getElementById('stage');
const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
let drag = null, hover = null;

function fit() {
  const dpr = devicePixelRatio || 1;
  cv.width = Math.max(1, stage.clientWidth * dpr);
  cv.height = Math.max(1, stage.clientHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}
addEventListener('resize', fit);
const origin = () => ({ ox: stage.clientWidth / 2, oy: stage.clientHeight / 2 });
const toWorld = (px, py) => { const o = origin(); return [px - o.ox, py - o.oy]; };

function pathFrom(p, segs) {
  for (const s of segs) {
    if (s[0] === 'M') p.moveTo(s[1], s[2]);
    else p.bezierCurveTo(s[1], s[2], s[3], s[4], s[5], s[6]);
  }
  p.closePath();
  return p;
}

// Connected components over ACTIVE links, so the readout says how many separate
// forms the composition actually has.
function pieces(R) {
  const parent = new Map(lobes.map((l) => [l.id, l.id]));
  const find = (a) => (parent.get(a) === a ? a : (parent.set(a, find(parent.get(a))), parent.get(a)));
  for (const r of R) if (r.on) parent.set(find(r.a.id), find(r.b.id));
  return new Set(lobes.map((l) => find(l.id))).size;
}

function draw() {
  const w = stage.clientWidth, h = stage.clientHeight, o = origin();
  const ink = D.invert ? '#f2efe9' : '#141414';
  const bg = D.invert ? '#141414' : '#f2efe9';
  ctx.save();
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.translate(o.ox, o.oy);

  const R = resolve();
  if (D.silhouette) {
    const p = new Path2D();
    for (const l of lobes) pathFrom(p, lobeOutline(shaped(l)));
    for (const r of R) if (r.on && r.br) pathFrom(p, r.br.segs);
    ctx.fillStyle = ink;
    ctx.fill(p, 'nonzero');
  }

  const acc = D.invert ? '#6ad1ff' : '#0a6ebd';
  ctx.lineWidth = 1;
  ctx.font = '11px ui-monospace, monospace';

  if (D.axis) {
    ctx.strokeStyle = 'rgba(120,120,120,.6)'; ctx.setLineDash([6, 4]);
    for (const r of R) {
      if (!r.on) continue;
      const dx = r.b.x - r.a.x, dy = r.b.y - r.a.y, len = Math.hypot(dx, dy) || 1;
      ctx.beginPath();
      ctx.moveTo(r.a.x - dx / len * 150, r.a.y - dy / len * 150);
      ctx.lineTo(r.b.x + dx / len * 150, r.b.y + dy / len * 150);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  if (D.base) {
    ctx.strokeStyle = 'rgba(150,150,150,.75)'; ctx.setLineDash([2, 4]);
    for (const l of lobes) { ctx.beginPath(); ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2); ctx.stroke(); }
    ctx.setLineDash([]);
  }
  if (D.circles) for (const l of lobes) {
    ctx.strokeStyle = l === selLobe ? '#e6007a' : l === hover ? '#ff3b6b' : acc;
    ctx.lineWidth = l === selLobe ? 2 : 1;
    ctx.setLineDash(l === selLobe || l === hover ? [] : [4, 3]);
    ctx.stroke(pathFrom(new Path2D(), lobeOutline(shaped(l))));
    ctx.setLineDash([]); ctx.lineWidth = 1;
    if (D.labels) {
      ctx.fillStyle = acc;
      ctx.fillText(`${l.id} r${l.r.toFixed(0)}${l.amp ? ' w' + l.amp.toFixed(2) : ''}`, l.x + 6, l.y - 8);
    }
  }
  if (D.centres) for (const l of lobes) {
    ctx.fillStyle = '#ff3b6b';
    ctx.beginPath(); ctx.arc(l.x, l.y, 3, 0, Math.PI * 2); ctx.fill();
  }
  for (const r of R) {
    const isSel = r.k === selLink;
    if (D.labels || isSel) {
      ctx.strokeStyle = isSel ? '#e6007a'
        : r.k.mode === 'forbidden' ? '#c0392b' : r.on ? '#1a9e4b' : '#aaa';
      ctx.lineWidth = isSel ? 2.5 : 1;
      ctx.setLineDash(r.on ? [] : [3, 4]);
      ctx.beginPath(); ctx.moveTo(r.a.x, r.a.y); ctx.lineTo(r.b.x, r.b.y); ctx.stroke();
      ctx.setLineDash([]); ctx.lineWidth = 1;
    }
    if (!r.on || !r.br) continue;
    for (const S of r.br.sides) {
      if (D.handles) {
        ctx.strokeStyle = 'rgba(255,140,0,.8)';
        ctx.beginPath();
        ctx.moveTo(S.p0[0], S.p0[1]); ctx.lineTo(S.c0[0], S.c0[1]);
        ctx.moveTo(S.p1[0], S.p1[1]); ctx.lineTo(S.c1[0], S.c1[1]);
        ctx.stroke();
      }
      if (D.attach) {
        ctx.fillStyle = isSel ? '#e6007a' : '#ff3b6b';
        for (const q of [S.p0, S.p1]) { ctx.beginPath(); ctx.arc(q[0], q[1], 3, 0, Math.PI * 2); ctx.fill(); }
      }
    }
  }
  ctx.restore();

  const on = R.filter((r) => r.on).length;
  const nc = lobes.filter((l) => !isConvex(shaped(l))).length;
  document.getElementById('readout').textContent =
    `lobes      ${lobes.length}   links ${links.length} (${on} active)   pieces ${pieces(R)}\n`
    + `clusters   requested ${Math.round(P.clusters ?? 1)}  effective ${lastK}`
    + `   separation ${(P.separation ?? 1).toFixed(2)}\n`
    + `warped     ${lobes.filter((l) => l.amp > 0).length} of ${lobes.length}`
    + `   past convex cap: ${nc}\n`
    + R.map((r) => `${(r.a.id + '-' + r.b.id).padEnd(5)} ${r.on ? 'ON ' : 'off'} `
        + `${r.k.mode.padEnd(9)} gap ${r.gap.toFixed(0).padStart(5)}`
        + ` sp ${r.sp.toFixed(2)}${r.k.spread != null ? '*' : ' '}`
        + ` fu ${r.f.toFixed(2)}${r.k.fusion != null ? '*' : ' '}`
        + (r.on ? ` neck ${r.br.neck.toFixed(0)}` : '') + (r.note ? ' ' + r.note : '')).join('\n')
    + '\n\n* = per-link override';
  document.getElementById('o_linkCount').textContent = String(links.length);
}

// ── hit testing ──────────────────────────────────────────────────────
const hitLobe = (mx, my) => {
  const [x, y] = toWorld(mx, my);
  let best = null, bd = Infinity;
  for (const l of lobes) {
    const d = Math.hypot(l.x - x, l.y - y);
    if (d <= l.r * (1 + l.amp) && d < bd) { bd = d; best = l; }
  }
  return best;
};
// A link is picked by clicking near the segment between its two lobe centres —
// in practice, on the bridge itself, since lobes are tested first.
const hitLink = (mx, my) => {
  const [x, y] = toWorld(mx, my);
  let best = null, bd = 14;
  for (const k of links) {
    const a = byId(k.a), b = byId(k.b);
    if (!a || !b) continue;
    const vx = b.x - a.x, vy = b.y - a.y, L2 = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (y - a.y) * vy) / L2));
    const d = Math.hypot(x - (a.x + t * vx), y - (a.y + t * vy));
    if (d < bd) { bd = d; best = k; }
  }
  return best;
};

cv.addEventListener('pointerdown', (e) => {
  const [x, y] = toWorld(e.offsetX, e.offsetY);
  const l = hitLobe(e.offsetX, e.offsetY);
  if (l) {
    if (e.shiftKey && selLobe && selLobe !== l) {
      const ex = findLink(selLobe.id, l.id);
      if (ex) links.splice(links.indexOf(ex), 1);
      else links.push({ a: selLobe.id, b: l.id, mode: 'auto', spread: null, fusion: null });
      refresh();
      return;
    }
    selLobe = l; selLink = null;
    drag = { l, dx: l.x - x, dy: l.y - y };
    cv.setPointerCapture(e.pointerId);
    refresh();
    return;
  }
  const k = hitLink(e.offsetX, e.offsetY);
  if (k) { selLink = k; selLobe = null; refresh(); return; }
  const n = mk(x, y, 60);
  lobes.push(n); selLobe = n; selLink = null;
  refresh();
});
cv.addEventListener('pointermove', (e) => {
  const prev = hover;
  hover = drag ? drag.l : hitLobe(e.offsetX, e.offsetY);
  if (drag) {
    const [x, y] = toWorld(e.offsetX, e.offsetY);
    drag.l.x = x + drag.dx; drag.l.y = y + drag.dy;
    draw();
  } else if (prev !== hover) draw();
  cv.style.cursor = hover ? 'grab' : (hitLink(e.offsetX, e.offsetY) ? 'pointer' : 'crosshair');
});
addEventListener('pointerup', () => { drag = null; draw(); });
cv.addEventListener('wheel', (e) => {
  const l = hitLobe(e.offsetX, e.offsetY); if (!l) return;
  e.preventDefault();
  l.r = Math.max(12, Math.min(220, l.r * (e.deltaY < 0 ? 1.05 : 1 / 1.05)));
  refresh();
}, { passive: false });
addEventListener('keydown', (e) => {
  if (e.key !== 'Delete' && e.key !== 'Backspace') return;
  if (selLobe) { delLobe(); e.preventDefault(); }
  else if (selLink) { delLink(); e.preventDefault(); }
});

function delLobe() {
  if (!selLobe) return;
  links = links.filter((k) => k.a !== selLobe.id && k.b !== selLobe.id);
  lobes = lobes.filter((l) => l !== selLobe);
  selLobe = null; refresh();
}
function delLink() {
  if (!selLink) return;
  links.splice(links.indexOf(selLink), 1);
  selLink = null; refresh();
}

// ── panel ────────────────────────────────────────────────────────────
const $ = (id) => document.getElementById(id);
const GLOBALS = { spread: 2, fusion: 2, attraction: 2, handleRate: 2, warp: 3, order: 0, phaseSpread: 2 };
const STAMPS = new Set(['warp', 'order', 'phaseSpread']);
for (const k of Object.keys(GLOBALS)) {
  const el = $('s_' + k), out = $('o_' + k);
  el.value = P[k]; out.textContent = P[k].toFixed(GLOBALS[k]);
  el.addEventListener('input', () => {
    P[k] = +el.value; out.textContent = P[k].toFixed(GLOBALS[k]);
    if (STAMPS.has(k)) {                       // write through to every lobe
      lobes.forEach((l, i) => {
        if (k === 'warp') l.amp = P.warp;
        if (k === 'order') l.order = P.order;
        if (k === 'phaseSpread') l.phase = i * P.phaseSpread;
      });
    }
    refresh();
  });
}

const LOBE_CTRL = [['selR', 'r', 0], ['selAmp', 'amp', 3], ['selOrder', 'order', 0], ['selPhase', 'phase', 2]];
for (const [id, prop, dp] of LOBE_CTRL) {
  $('s_' + id).addEventListener('input', (e) => {
    if (!selLobe) return;
    selLobe[prop] = +e.target.value;
    $('o_' + id).textContent = dp ? selLobe[prop].toFixed(dp) : Math.round(selLobe[prop]);
    draw();
  });
}
$('a_addLobe').addEventListener('click', () => {
  const n = mk((Math.random() - 0.5) * 300, (Math.random() - 0.5) * 200, 60);
  lobes.push(n); selLobe = n; selLink = null; refresh();
});
$('a_delLobe').addEventListener('click', delLobe);
$('a_resetWarp').addEventListener('click', () => {
  if (!selLobe) return;
  selLobe.amp = 0; selLobe.phase = 0; refresh();
});

for (const b of $('linkmode').querySelectorAll('button')) {
  b.addEventListener('click', () => {
    if (!selLink) return;
    selLink.mode = b.dataset.m; refresh();
  });
}
for (const [cb, sl, prop, dp] of [['c_lkSpread', 's_lkSpread', 'spread', 2],
                                  ['c_lkFusion', 's_lkFusion', 'fusion', 2]]) {
  $(cb).addEventListener('change', (e) => {
    if (!selLink) return;
    selLink[prop] = e.target.checked ? (selLink[prop] ?? P[prop]) : null;
    refresh();
  });
  $(sl).addEventListener('input', (e) => {
    if (!selLink) return;
    selLink[prop] = +e.target.value;
    $('o_lk' + prop[0].toUpperCase() + prop.slice(1)).textContent = (+e.target.value).toFixed(dp);
    draw();
  });
}
$('a_delLink').addEventListener('click', delLink);
$('a_autotree').addEventListener('click', () => { autolinkTree(); refresh(); });
$('a_autoall').addEventListener('click', () => { autolinkAll(); refresh(); });
$('a_clearlinks').addEventListener('click', () => { links = []; selLink = null; refresh(); });
for (const [id, fn] of [['a_reset', 'reference'], ['a_chain', 'chain'],
                        ['a_cluster', 'cluster'], ['a_random', 'random']])
  $(id).addEventListener('click', PRESETS[fn]);
$('a_randChain').addEventListener('click', randomChain);
$('a_randRoles').addEventListener('click', randomRoles);
for (const k of ['chainLen', 'wander', 'sizeVar', 'taper']) {
  const el = $('s_' + k), out = $('o_' + k);
  el.value = P[k]; out.textContent = k === 'chainLen' ? P[k] : P[k].toFixed(2);
  el.addEventListener('input', () => {
    P[k] = +el.value;
    out.textContent = k === 'chainLen' ? P[k] : P[k].toFixed(2);
  });
}
for (const k of Object.keys(D)) {
  const el = $('d_' + k); if (!el) continue;
  el.checked = D[k];
  el.addEventListener('change', () => { D[k] = el.checked; draw(); });
}

function syncPanels() {
  $('lobebox').classList.toggle('off', !selLobe);
  $('o_sel').textContent = selLobe ? selLobe.id : 'none';
  if (selLobe) {
    $('s_selR').value = selLobe.r;      $('o_selR').textContent = Math.round(selLobe.r);
    $('s_selAmp').value = selLobe.amp;  $('o_selAmp').textContent = selLobe.amp.toFixed(3);
    $('s_selOrder').value = selLobe.order; $('o_selOrder').textContent = selLobe.order;
    $('s_selPhase').value = selLobe.phase; $('o_selPhase').textContent = selLobe.phase.toFixed(2);
  }
  $('linkbox').classList.toggle('off', !selLink);
  $('o_selLink').textContent = selLink ? `${selLink.a}–${selLink.b}` : 'none';
  if (selLink) {
    for (const b of $('linkmode').querySelectorAll('button'))
      b.classList.toggle('on', b.dataset.m === selLink.mode),
      b.classList.toggle('forbidden', b.dataset.m === 'forbidden');
    const setOv = (cb, sl, out, prop, dp) => {
      const has = selLink[prop] != null;
      $(cb).checked = has;
      $(sl).disabled = !has;
      const v = selLink[prop] ?? P[prop];
      $(sl).value = v;
      $(out).textContent = has ? v.toFixed(dp) : `${v.toFixed(dp)} (global)`;
    };
    setOv('c_lkSpread', 's_lkSpread', 'o_lkSpread', 'spread', 2);
    setOv('c_lkFusion', 's_lkFusion', 'o_lkFusion', 'fusion', 2);
  }
}

// The link list is the only injected region; a failure is surfaced, not silent.
const listEl = $('linklist');
function rebuildLinkList() {
  try {
    listEl.innerHTML = links.map((k, i) =>
      `<div class="lrow${k === selLink ? ' sel' : ''}"><span data-pick="${i}">${k.a}–${k.b}</span>`
      + `<button data-mode="${i}" class="${k.mode}">${k.mode}</button>`
      + `<button data-del="${i}" style="flex:0 0 22px">×</button></div>`).join('')
      || '<div class="lrow"><span style="opacity:.5;width:auto">no links</span></div>';
  } catch (e) { fail('link list: ' + e.message); }
}
listEl.addEventListener('click', (e) => {
  const d = e.target.dataset;
  if (d.mode !== undefined) {
    const k = links[+d.mode];
    k.mode = MODES[(MODES.indexOf(k.mode) + 1) % MODES.length];
  } else if (d.del !== undefined) {
    if (links[+d.del] === selLink) selLink = null;
    links.splice(+d.del, 1);
  } else if (d.pick !== undefined) {
    selLink = links[+d.pick]; selLobe = null;
  } else return;
  refresh();
});

// ── export ───────────────────────────────────────────────────────────
let exMode = 'parts';
for (const b of $('exmode').querySelectorAll('button'))
  b.addEventListener('click', () => {
    exMode = b.dataset.x;
    for (const o of $('exmode').querySelectorAll('button')) o.classList.toggle('on', o === b);
  });

// Only ACTIVE links become bridges — a forbidden or out-of-reach link is part of
// the construction but not of the silhouette.
const activeBridges = () => resolve().filter((r) => r.on && r.br)
  .map((r) => ({ a: r.a.id, b: r.b.id, segs: r.br.segs }));

const say = (m, bad) => {
  const el = $('exmsg');
  el.textContent = m;
  el.style.color = bad ? '#c0392b' : '#1a9e4b';
  setTimeout(() => { if (el.textContent === m) el.textContent = ''; }, 3500);
};
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const stamp = () => `lobeform-${lobes.length}lobe-${exMode}`;

$('a_copySvg').addEventListener('click', async () => {
  const svg = buildSvg(lobes, activeBridges(), { mode: exMode });
  try {
    await navigator.clipboard.writeText(svg);
    say(`copied ${svg.length} bytes — paste into Figma`);
  } catch (e) {
    say('clipboard blocked; use Download instead', true);
  }
});
$('a_dlSvg').addEventListener('click', () => {
  const svg = buildSvg(lobes, activeBridges(), { mode: exMode });
  download(stamp() + '.svg', svg, 'image/svg+xml');
  say(`saved ${stamp()}.svg`);
});
$('a_dlJson').addEventListener('click', () => {
  download(stamp() + '.json', buildJson(lobes, links, P), 'application/json');
  say(`saved ${stamp()}.json`);
});

// ── voice ────────────────────────────────────────────────────────────
let engine = null, frames = [], recStart = 0, recTimer = null, lastFp = null, variation = 0;

function vsay(m, bad) {
  const el = $('vmsg');
  el.textContent = m;
  el.style.color = bad ? '#c0392b' : '#1a9e4b';
}
function showFingerprint(fp, p) {
  $('vtable').innerHTML = MAPPINGS.map(([field, target]) => {
    const raw = fp[field];
    const out = target === 'mass scale' ? p.massScale
      : target === 'size variation' ? p.sizeVar
      : target === 'spread (join flow)' ? p.spread
      : target === 'taper' ? p.taper
      : target === 'warp amount' ? p.warp
      : target === 'warp order' ? p.order
      : target === 'clusters' ? p.clusters
      : target === 'separation' ? p.separation : p.lobes;
    const fmt = (v) => (Number.isInteger(v) ? v : (+v).toFixed(2));
    return `<div class="vrow"><span>${field}</span><b>${Number.isFinite(raw) ? raw.toFixed(2) : '-'}</b>`
      + `<em>${target}</em><b>${fmt(out)}</b></div>`;
  }).join('') + `<div class="vrow"><span>(pinned)</span><b>—</b><em>fusion</em><b>${p.fusion.toFixed(2)}</b></div>`
    + `<div class="vrow"><span>volMean</span><b>${(fp.volMean ?? 0).toFixed(2)}</b><em>attraction</em><b>${p.attraction.toFixed(2)}</b></div>`
    + `<div class="vrow"><span>seed</span><b>${p.seed}</b><em>variation</em><b>${variation}</b></div>`;
}

// Voice sets the character; the seed sets the arrangement. Re-rolling variation
// keeps every mapped parameter and only moves the lobes.
function composeFromVoice() {
  if (!lastFp) return;
  const p = paramsFromFingerprint(lastFp);
  Object.assign(P, {
    massScale: p.massScale, sizeVar: p.sizeVar, spread: p.spread,
    taper: p.taper, warp: p.warp, order: p.order, chainLen: p.lobes,
    fusion: p.fusion, attraction: p.attraction,
    clusters: p.clusters, separation: p.separation,
  });
  for (const k of ['spread', 'sizeVar', 'taper', 'warp', 'order', 'chainLen', 'fusion', 'attraction']) {
    const el = $('s_' + k), out = $('o_' + k);
    if (el) el.value = P[k];
    if (out) out.textContent = (k === 'order' || k === 'chainLen') ? P[k] : P[k].toFixed(k === 'warp' ? 3 : 2);
  }
  setSeed(p.seed + variation * 0x9e3779b1);
  randomRoles();
  clearSeed();                                  // manual edits stay unseeded
  showFingerprint(lastFp, p);
}

async function startRec() {
  try {
    engine = engine || new AudioEngine();
    await engine.startMic();
  } catch (e) {
    vsay('microphone refused: ' + (e && e.message), true);
    return;
  }
  frames = []; recStart = Date.now();
  $('a_rec').textContent = 'Stop and compose';
  $('a_rec').style.background = '#c0392b';
  $('a_rec').style.color = '#fff';
  recTimer = setInterval(() => {
    const f = engine.getMusicalFrame();
    if (f) frames.push(f);
    const secs = ((Date.now() - recStart) / 1000).toFixed(1);
    const lvl = f ? Math.round(Math.min(1, f.rms * 4) * 20) : 0;
    vsay(`recording ${secs}s  ${frames.length} frames  ` + '\u2588'.repeat(lvl));
  }, 1000 / 30);
}
function stopRec() {
  clearInterval(recTimer); recTimer = null;
  if (engine) engine.stop();
  $('a_rec').textContent = 'Record voice';
  $('a_rec').style.background = '';
  $('a_rec').style.color = '';
  const dur = (Date.now() - recStart) / 1000;
  if (frames.length < 8) { vsay(`only ${frames.length} frames — hold it longer`, true); return; }
  lastFp = buildFingerprint(frames, dur);
  variation = 0;
  composeFromVoice();
  vsay(`${frames.length} frames over ${dur.toFixed(1)}s — composed`);
}
$('a_rec').addEventListener('click', () => (recTimer ? stopRec() : startRec()));
$('a_vary').addEventListener('click', () => {
  if (!lastFp) { vsay('record something first', true); return; }
  variation++;
  composeFromVoice();
  vsay(`variation ${variation} — same voice, new arrangement`);
});

function refresh() { rebuildLinkList(); syncPanels(); draw(); }

PRESETS.reference();
fit();
