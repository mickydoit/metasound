// Multi-lobe playground. Exposes the EXISTING geometry — bridge-core.js is
// untouched. N lobes is a superset of the two-lobe case, not a separate path:
// the reference preset is simply N=2.
//
// Controls are static markup in index.html; this file only wires them, so a
// throw here cannot leave the panel empty. The link list is the one injected
// region, and it is isolated so a failure there cannot take the panel with it.

import { bridgeSegmentsW, lobeOutline, isConvex } from './bridge-core.js?v=6';

const errEl = document.getElementById('err');
const fail = (m) => { errEl.style.display = 'block'; errEl.textContent = String(m); };
addEventListener('error', (e) => fail('ERROR: ' + (e.message || e)));
addEventListener('unhandledrejection', (e) => fail('PROMISE: ' + (e.reason && e.reason.message)));

const MODES = ['auto', 'forced', 'forbidden'];
const P = { spread: 0.6, fusion: 1.0, attraction: 0.55, handleRate: 2.4,
            warp: 0, order: 3, phaseSpread: 1.1 };
const D = { silhouette: true, circles: true, base: false, centres: false, attach: true,
            handles: false, axis: false, labels: true, invert: false };

let lobes = [], links = [], sel = null, seq = 0;
const nextId = () => String.fromCharCode(65 + (seq++ % 26)) + (seq > 26 ? Math.floor(seq / 26) : '');
const mk = (x, y, r) => ({ id: nextId(), x, y, r, phase: 0 });
const byId = (id) => lobes.find((l) => l.id === id);

// ── presets ──────────────────────────────────────────────────────────
function setComposition(ls, mode = 'auto', autolink = true) {
  seq = 0;
  lobes = ls.map(([x, y, r]) => mk(x, y, r));
  links = [];
  if (autolink) autolink_(mode);
  sel = null;
  rebuildLinkList(); syncSelected(); draw();
}
const PRESETS = {
  reference: () => setComposition([[-140, 0, 110], [140, 0, 85]]),
  chain: () => setComposition([[-300, 40, 62], [-190, -30, 34], [-80, 20, 52], [30, -40, 30],
                               [140, 10, 58], [240, 80, 32], [330, 20, 48]]),
  cluster: () => setComposition([[0, -110, 86], [-120, 70, 72], [120, 65, 66], [250, -60, 30]]),
  random: () => {
    const n = 4 + Math.floor(Math.random() * 5);
    const ls = [];
    for (let i = 0; i < n; i++) {
      ls.push([-320 + Math.random() * 640, -200 + Math.random() * 400, 26 + Math.random() * 90]);
    }
    setComposition(ls);
  },
};

// Links are EXPLICIT entries, never implied by distance alone — that is what
// lets two lobes sit close together and deliberately not connect. Auto-link is
// a convenience for seeding the graph, not the connection rule.
function autolink_(mode = 'auto') {
  for (let i = 0; i < lobes.length; i++) {
    for (let j = i + 1; j < lobes.length; j++) {
      const a = lobes[i], b = lobes[j];
      const gap = Math.hypot(b.x - a.x, b.y - a.y) - a.r - b.r;
      if (gap <= P.attraction * (a.r + b.r) && !findLink(a.id, b.id)) {
        links.push({ a: a.id, b: b.id, mode, spread: null });
      }
    }
  }
}
const findLink = (a, b) => links.find((k) => (k.a === a && k.b === b) || (k.a === b && k.b === a));

// ── geometry resolution ──────────────────────────────────────────────
function warpOf(l, i) {
  return P.warp === 0 ? { amp: 0, order: P.order, phase: 0 }
    : { amp: P.warp, order: P.order, phase: i * P.phaseSpread + (l.phase || 0) };
}
const shaped = (l, i) => ({ x: l.x, y: l.y, r: l.r, warp: warpOf(l, i) });
const attached = (l, i) => ({ x: l.x, y: l.y, r: l.r * P.fusion, warp: warpOf(l, i) });

function resolve() {
  const idx = new Map(lobes.map((l, i) => [l.id, i]));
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
    if (on) {
      br = bridgeSegmentsW(attached(a, idx.get(a.id)), attached(b, idx.get(b.id)),
                           { spread: k.spread ?? P.spread, handleRate: P.handleRate });
      if (!br) { on = false; note = 'contained — no bridge'; }
    }
    return { k, a, b, ia: idx.get(a.id), ib: idx.get(b.id), on, why, gap, reach, br, note };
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
    lobes.forEach((l, i) => pathFrom(p, lobeOutline(shaped(l, i))));
    for (const r of R) if (r.on && r.br) pathFrom(p, r.br.segs);
    ctx.fillStyle = ink;
    ctx.fill(p, 'nonzero');
  }

  const acc = D.invert ? '#6ad1ff' : '#0a6ebd';
  ctx.lineWidth = 1;
  ctx.font = '11px ui-monospace, monospace';

  if (D.axis) {
    ctx.strokeStyle = 'rgba(120,120,120,.7)'; ctx.setLineDash([6, 4]);
    for (const r of R) {
      if (!r.on) continue;
      const dx = r.b.x - r.a.x, dy = r.b.y - r.a.y, len = Math.hypot(dx, dy) || 1;
      ctx.beginPath();
      ctx.moveTo(r.a.x - dx / len * 200, r.a.y - dy / len * 200);
      ctx.lineTo(r.b.x + dx / len * 200, r.b.y + dy / len * 200);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  if (D.base) {
    ctx.strokeStyle = 'rgba(150,150,150,.8)'; ctx.setLineDash([2, 4]);
    for (const l of lobes) { ctx.beginPath(); ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2); ctx.stroke(); }
    ctx.setLineDash([]);
  }
  if (D.circles) lobes.forEach((l, i) => {
    ctx.strokeStyle = l === sel ? '#e6007a' : l === hover ? '#ff3b6b' : acc;
    ctx.lineWidth = l === sel ? 2 : 1;
    ctx.setLineDash(l === sel || l === hover ? [] : [4, 3]);
    ctx.stroke(pathFrom(new Path2D(), lobeOutline(shaped(l, i))));
    ctx.setLineDash([]); ctx.lineWidth = 1;
    if (P.fusion < 0.999) {
      ctx.strokeStyle = 'rgba(10,110,189,.3)'; ctx.setLineDash([2, 3]);
      ctx.stroke(pathFrom(new Path2D(), lobeOutline(attached(l, i))));
      ctx.setLineDash([]);
    }
    if (D.labels) { ctx.fillStyle = acc; ctx.fillText(`${l.id} r${l.r.toFixed(0)}`, l.x + 6, l.y - 8); }
  });
  if (D.centres) for (const l of lobes) {
    ctx.fillStyle = '#ff3b6b';
    ctx.beginPath(); ctx.arc(l.x, l.y, 3, 0, Math.PI * 2); ctx.fill();
  }
  for (const r of R) {
    if (D.labels) {
      ctx.strokeStyle = r.k.mode === 'forbidden' ? '#c0392b' : r.on ? '#1a9e4b' : '#aaa';
      ctx.setLineDash(r.on ? [] : [3, 4]);
      ctx.beginPath(); ctx.moveTo(r.a.x, r.a.y); ctx.lineTo(r.b.x, r.b.y); ctx.stroke();
      ctx.setLineDash([]);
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
        ctx.fillStyle = '#ff3b6b';
        for (const q of [S.p0, S.p1]) { ctx.beginPath(); ctx.arc(q[0], q[1], 3, 0, Math.PI * 2); ctx.fill(); }
      }
    }
  }
  ctx.restore();

  const on = R.filter((r) => r.on).length;
  const nonConvex = lobes.filter((l, i) => !isConvex(shaped(l, i))).length;
  document.getElementById('readout').textContent =
    `lobes      ${lobes.length}\n`
    + `links      ${links.length}  (${on} active)\n`
    + `spread     ${P.spread.toFixed(2)}   fusion ${P.fusion.toFixed(2)}\n`
    + `warp       ${P.warp.toFixed(3)}  order ${P.order}`
    + `  convex cap ${(1 / (P.order * P.order - 1)).toFixed(3)}\n`
    + `concave    ${nonConvex} of ${lobes.length} lobes past the cap\n`
    + R.map((r) => `${(r.a.id + '-' + r.b.id).padEnd(6)} ${r.on ? 'ON ' : 'off'} `
        + `${r.k.mode.padEnd(9)} gap ${r.gap.toFixed(0).padStart(5)}`
        + (r.on ? ` neck ${r.br.neck.toFixed(0)}` : '') + (r.note ? ' ' + r.note : '')).join('\n');
  document.getElementById('o_linkCount').textContent = String(links.length);
}

// ── interaction ──────────────────────────────────────────────────────
const hit = (mx, my) => {
  const [x, y] = toWorld(mx, my);
  let best = null, bd = Infinity;
  for (const l of lobes) {
    const d = Math.hypot(l.x - x, l.y - y);
    if (d <= l.r * (1 + P.warp) && d < bd) { bd = d; best = l; }
  }
  return best;
};
cv.addEventListener('pointerdown', (e) => {
  const l = hit(e.offsetX, e.offsetY);
  const [x, y] = toWorld(e.offsetX, e.offsetY);
  if (!l) {                                   // empty space adds a lobe
    const n = mk(x, y, 60);
    lobes.push(n); sel = n;
    rebuildLinkList(); syncSelected(); draw();
    return;
  }
  if (e.shiftKey && sel && sel !== l) {       // toggle a link with the selection
    const ex = findLink(sel.id, l.id);
    if (ex) links.splice(links.indexOf(ex), 1);
    else links.push({ a: sel.id, b: l.id, mode: 'auto', spread: null });
    rebuildLinkList(); draw();
    return;
  }
  sel = l; syncSelected();
  drag = { l, dx: l.x - x, dy: l.y - y };
  cv.setPointerCapture(e.pointerId);
  draw();
});
cv.addEventListener('pointermove', (e) => {
  const prev = hover;
  hover = drag ? drag.l : hit(e.offsetX, e.offsetY);
  if (drag) {
    const [x, y] = toWorld(e.offsetX, e.offsetY);
    drag.l.x = x + drag.dx; drag.l.y = y + drag.dy;
    draw();
  } else if (prev !== hover) draw();
  cv.style.cursor = hover ? 'grab' : 'crosshair';
});
addEventListener('pointerup', () => { drag = null; draw(); });
cv.addEventListener('wheel', (e) => {
  const l = hit(e.offsetX, e.offsetY); if (!l) return;
  e.preventDefault();
  l.r = Math.max(12, Math.min(220, l.r * (e.deltaY < 0 ? 1.05 : 1 / 1.05)));
  if (l === sel) syncSelected();
  draw();
}, { passive: false });
addEventListener('keydown', (e) => {
  if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { deleteSel(); e.preventDefault(); }
});

function deleteSel() {
  if (!sel) return;
  links = links.filter((k) => k.a !== sel.id && k.b !== sel.id);
  lobes = lobes.filter((l) => l !== sel);
  sel = null;
  rebuildLinkList(); syncSelected(); draw();
}

// ── panel wiring ─────────────────────────────────────────────────────
const $ = (id) => document.getElementById(id);
const FMT = { spread: 2, fusion: 2, attraction: 2, handleRate: 2, warp: 3, order: 0, phaseSpread: 2 };
for (const k of Object.keys(FMT)) {
  const el = $('s_' + k), out = $('o_' + k);
  if (!el || !out) continue;
  el.value = P[k]; out.textContent = P[k].toFixed(FMT[k]);
  el.addEventListener('input', () => {
    P[k] = +el.value; out.textContent = P[k].toFixed(FMT[k]); draw();
  });
}
function syncSelected() {
  $('o_sel').textContent = sel ? sel.id : 'none';
  $('o_selR').textContent = sel ? Math.round(sel.r) : '—';
  $('o_selPhase').textContent = sel ? (sel.phase || 0).toFixed(2) : '0.00';
  $('s_selR').value = sel ? sel.r : 80;
  $('s_selPhase').value = sel ? (sel.phase || 0) : 0;
  $('s_selR').disabled = !sel;
  $('s_selPhase').disabled = !sel;
}
$('s_selR').addEventListener('input', (e) => {
  if (!sel) return;
  sel.r = +e.target.value; $('o_selR').textContent = Math.round(sel.r); draw();
});
$('s_selPhase').addEventListener('input', (e) => {
  if (!sel) return;
  sel.phase = +e.target.value; $('o_selPhase').textContent = sel.phase.toFixed(2); draw();
});
$('a_addLobe').addEventListener('click', () => {
  const n = mk((Math.random() - 0.5) * 300, (Math.random() - 0.5) * 200, 60);
  lobes.push(n); sel = n; rebuildLinkList(); syncSelected(); draw();
});
$('a_delLobe').addEventListener('click', deleteSel);
$('a_autolink').addEventListener('click', () => { autolink_(); rebuildLinkList(); draw(); });
$('a_clearlinks').addEventListener('click', () => { links = []; rebuildLinkList(); draw(); });
$('a_reset').addEventListener('click', PRESETS.reference);
$('a_chain').addEventListener('click', PRESETS.chain);
$('a_cluster').addEventListener('click', PRESETS.cluster);
$('a_random').addEventListener('click', PRESETS.random);
for (const k of Object.keys(D)) {
  const el = $('d_' + k); if (!el) continue;
  el.checked = D[k];
  el.addEventListener('change', () => { D[k] = el.checked; draw(); });
}

// The link list is the only injected region. Delegated events mean it never
// needs rebinding, and a failure here cannot take the static panel with it.
const listEl = $('linklist');
function rebuildLinkList() {
  try {
    listEl.innerHTML = links.map((k, i) =>
      `<div class="lrow"><span>${k.a}–${k.b}</span>`
      + `<button data-mode="${i}" class="${k.mode}">${k.mode}</button>`
      + `<input data-spread="${i}" type="number" min="0.15" max="1" step="0.01" `
      + `placeholder="glob" value="${k.spread ?? ''}">`
      + `<button class="del" data-del="${i}">×</button></div>`).join('')
      || '<div class="lrow"><span style="opacity:.5;width:auto">no links</span></div>';
  } catch (e) { fail('link list: ' + e.message); }
}
listEl.addEventListener('click', (e) => {
  const m = e.target.dataset.mode, d = e.target.dataset.del;
  if (m !== undefined) {
    const k = links[+m];
    k.mode = MODES[(MODES.indexOf(k.mode) + 1) % MODES.length];
    rebuildLinkList(); draw();
  } else if (d !== undefined) {
    links.splice(+d, 1); rebuildLinkList(); draw();
  }
});
listEl.addEventListener('input', (e) => {
  const s = e.target.dataset.spread;
  if (s === undefined) return;
  const v = e.target.value.trim();
  links[+s].spread = v === '' ? null : Math.max(0.15, Math.min(1, +v));
  draw();
});

PRESETS.reference();
fit();
