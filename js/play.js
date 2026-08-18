// Two-lobe playground. Exposes the EXISTING cubic bridge geometry — no changes
// to bridge-core.js. Every control is static HTML in index.html and this file
// only wires it up, so a failure here cannot leave the panel empty.

import { bridgeSegmentsW, lobeOutline, lobePt, isConvex } from './bridge-core.js?v=5';

// Any error becomes visible rather than silently killing half the page.
const errEl = document.getElementById('err');
function fail(msg) {
  errEl.style.display = 'block';
  errEl.textContent = String(msg);
}
addEventListener('error', (e) => fail('ERROR: ' + (e.message || e)));
addEventListener('unhandledrejection', (e) => fail('PROMISE: ' + (e.reason && e.reason.message)));

const REFERENCE = () => ({
  A: { id: 'A', x: -140, y: 0, r: 110, warp: { amp: 0, order: 3, phase: 0 } },
  B: { id: 'B', x: 140, y: 0, r: 85, warp: { amp: 0, order: 3, phase: 1.1 } },
});

const P = { spread: 0.6, fusion: 1.0, attraction: 0.55, handleRate: 2.4,
            warp: 0, order: 3, phaseA: 0, phaseB: 1.1 };
const D = { silhouette: true, circles: true, base: false, centres: false, attach: true,
            handles: true, axis: false, labels: true, invert: false };

// Warp lives on the lobe; the sliders are the single source for it.
function applyWarp() {
  lobes.A.warp = { amp: P.warp, order: P.order, phase: P.phaseA };
  lobes.B.warp = { amp: P.warp, order: P.order, phase: P.phaseB };
}
// The lobe as the bridge sees it: radius scaled by fusion, same warp.
const scaled = (l) => ({ x: l.x, y: l.y, r: l.r * P.fusion, warp: l.warp });
function pathFromSegs(p, segs) {
  for (const s of segs) {
    if (s[0] === 'M') p.moveTo(s[1], s[2]);
    else p.bezierCurveTo(s[1], s[2], s[3], s[4], s[5], s[6]);
  }
  p.closePath();
  return p;
}
let mode = 'auto';
let lobes = REFERENCE();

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

// Connection decision, with its reason, so the readout explains itself.
function resolve() {
  applyWarp();
  const { A, B } = lobes;
  const gap = Math.hypot(B.x - A.x, B.y - A.y) - A.r - B.r;
  const reach = P.attraction * (A.r + B.r);
  let on, why;
  if (mode === 'forbidden') { on = false; why = 'forbidden'; }
  else if (mode === 'forced') { on = true; why = 'forced'; }
  else if (gap <= reach) { on = true; why = `gap ${gap.toFixed(0)} <= reach ${reach.toFixed(0)}`; }
  else { on = false; why = `gap ${gap.toFixed(0)} > reach ${reach.toFixed(0)}`; }
  let br = null, note = '';
  if (on) {
    br = bridgeSegmentsW(scaled(A), scaled(B),
                         { spread: P.spread, handleRate: P.handleRate });
    if (!br) { note = 'one lobe contains the other — no bridge exists'; on = false; }
  }
  return { on, why, gap, reach, br, note };
}

function draw() {
  const w = stage.clientWidth, h = stage.clientHeight, o = origin();
  const ink = D.invert ? '#f2efe9' : '#141414';
  const bg = D.invert ? '#141414' : '#f2efe9';
  ctx.save();
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.translate(o.ox, o.oy);

  const R = resolve();
  const { A, B } = lobes;

  if (D.silhouette) {
    const p = new Path2D();
    for (const l of [A, B]) pathFromSegs(p, lobeOutline(l));
    if (R.on && R.br) pathFromSegs(p, R.br.segs);
    ctx.fillStyle = ink;
    ctx.fill(p, 'nonzero');
  }

  const acc = D.invert ? '#6ad1ff' : '#0a6ebd';
  ctx.lineWidth = 1;
  ctx.font = '11px ui-monospace, monospace';

  if (D.axis) {
    ctx.strokeStyle = 'rgba(120,120,120,.8)';
    ctx.setLineDash([6, 4]);
    const dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy) || 1;
    ctx.beginPath();
    ctx.moveTo(A.x - (dx / len) * 400, A.y - (dy / len) * 400);
    ctx.lineTo(B.x + (dx / len) * 400, B.y + (dy / len) * 400);
    ctx.stroke(); ctx.setLineDash([]);
  }
  if (D.base) for (const l of [A, B]) {          // the circle before warping
    ctx.strokeStyle = 'rgba(150,150,150,.85)';
    ctx.setLineDash([2, 4]);
    ctx.beginPath(); ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }
  if (D.circles) for (const l of [A, B]) {
    ctx.strokeStyle = l === hover ? '#ff3b6b' : acc;
    ctx.setLineDash(l === hover ? [] : [4, 3]);
    ctx.stroke(pathFromSegs(new Path2D(), lobeOutline(l)));
    ctx.setLineDash([]);
    if (P.fusion < 0.999) {                      // what the bridge attaches to
      ctx.strokeStyle = 'rgba(10,110,189,.35)';
      ctx.setLineDash([2, 3]);
      ctx.stroke(pathFromSegs(new Path2D(), lobeOutline(scaled(l))));
      ctx.setLineDash([]);
    }
    if (D.labels) { ctx.fillStyle = acc; ctx.fillText(`${l.id}  r${l.r.toFixed(0)}`, l.x + 6, l.y - 8); }
  }
  if (D.centres) for (const l of [A, B]) {
    ctx.fillStyle = '#ff3b6b';
    ctx.beginPath(); ctx.arc(l.x, l.y, 3, 0, Math.PI * 2); ctx.fill();
  }
  if (R.on && R.br) for (const S of R.br.sides) {
    if (D.handles) {
      ctx.strokeStyle = 'rgba(255,140,0,.8)';
      ctx.beginPath();
      ctx.moveTo(S.p0[0], S.p0[1]); ctx.lineTo(S.c0[0], S.c0[1]);
      ctx.moveTo(S.p1[0], S.p1[1]); ctx.lineTo(S.c1[0], S.c1[1]);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,140,0,.95)';
      for (const c of [S.c0, S.c1]) { ctx.beginPath(); ctx.arc(c[0], c[1], 2.5, 0, Math.PI * 2); ctx.fill(); }
    }
    if (D.attach) {
      ctx.fillStyle = '#ff3b6b';
      for (const q of [S.p0, S.p1]) { ctx.beginPath(); ctx.arc(q[0], q[1], 3.5, 0, Math.PI * 2); ctx.fill(); }
    }
  }
  ctx.restore();

  document.getElementById('readout').textContent =
    `state      ${R.on ? 'CONNECTED' : 'disconnected'}\n`
    + `reason     ${R.why}${R.note ? '\n           ' + R.note : ''}\n`
    + `gap        ${R.gap.toFixed(1)}\n`
    + `reach      ${R.reach.toFixed(1)}\n`
    + `neck       ${R.br ? R.br.neck.toFixed(1) : '-'}\n`
    + `spread     ${P.spread.toFixed(2)}\n`
    + `fusion     ${P.fusion.toFixed(2)}   (attach radius A ${(lobes.A.r * P.fusion).toFixed(0)})\n`
    + `handleRate ${P.handleRate.toFixed(2)}\n`
    + `warp       ${P.warp.toFixed(3)}  order ${P.order}\n`
    + `convex     A ${isConvex(lobes.A) ? 'yes' : 'NO (concave lobes)'}`
    + `  B ${isConvex(lobes.B) ? 'yes' : 'NO (concave lobes)'}\n`
    + `convex cap ${(1 / (P.order * P.order - 1)).toFixed(3)} at order ${P.order}`;
}

// ── interaction ──────────────────────────────────────────────────────
const hit = (mx, my) => {
  const [x, y] = toWorld(mx, my);
  for (const l of [lobes.A, lobes.B]) if (Math.hypot(l.x - x, l.y - y) <= l.r) return l;
  return null;
};
cv.addEventListener('pointerdown', (e) => {
  const l = hit(e.offsetX, e.offsetY); if (!l) return;
  const [x, y] = toWorld(e.offsetX, e.offsetY);
  drag = { l, dx: l.x - x, dy: l.y - y };
  cv.setPointerCapture(e.pointerId);
});
cv.addEventListener('pointermove', (e) => {
  const prev = hover;
  hover = drag ? drag.l : hit(e.offsetX, e.offsetY);
  if (drag) {
    const [x, y] = toWorld(e.offsetX, e.offsetY);
    drag.l.x = x + drag.dx; drag.l.y = y + drag.dy;
    draw();
  } else if (prev !== hover) draw();
  cv.style.cursor = hover ? 'grab' : 'default';
});
addEventListener('pointerup', () => { drag = null; draw(); });
cv.addEventListener('wheel', (e) => {
  const l = hit(e.offsetX, e.offsetY); if (!l) return;
  e.preventDefault();
  l.r = Math.max(20, Math.min(200, l.r * (e.deltaY < 0 ? 1.05 : 1 / 1.05)));
  syncRadii();
  draw();
}, { passive: false });

// ── wiring ───────────────────────────────────────────────────────────
const $ = (id) => document.getElementById(id);
const fmt = { spread: 2, fusion: 2, attraction: 2, handleRate: 2,
              warp: 3, order: 0, phaseA: 2, phaseB: 2 };
for (const k of ['spread', 'fusion', 'attraction', 'handleRate',
                 'warp', 'order', 'phaseA', 'phaseB']) {
  const el = $('s_' + k), out = $('o_' + k);
  if (!el || !out) continue;
  el.value = P[k]; out.textContent = P[k].toFixed(fmt[k]);
  el.addEventListener('input', () => {
    P[k] = +el.value; out.textContent = P[k].toFixed(fmt[k]); draw();
  });
}
function syncRadii() {
  $('s_rA').value = lobes.A.r; $('o_rA').textContent = Math.round(lobes.A.r);
  $('s_rB').value = lobes.B.r; $('o_rB').textContent = Math.round(lobes.B.r);
}
for (const [id, key] of [['s_rA', 'A'], ['s_rB', 'B']]) {
  $(id).addEventListener('input', (e) => {
    lobes[key].r = +e.target.value;
    $('o_r' + key).textContent = Math.round(lobes[key].r);
    draw();
  });
}
for (const b of $('mode').querySelectorAll('button')) {
  b.addEventListener('click', () => {
    mode = b.dataset.m;
    for (const o of $('mode').querySelectorAll('button')) o.classList.toggle('on', o === b);
    draw();
  });
}
for (const k of Object.keys(D)) {
  const el = $('d_' + k);
  if (!el) continue;
  el.checked = D[k];
  el.addEventListener('change', () => { D[k] = el.checked; draw(); });
}
$('a_reset').addEventListener('click', () => { lobes = REFERENCE(); syncRadii(); draw(); });
$('a_random').addEventListener('click', () => {
  const rnd = (a, b) => a + Math.random() * (b - a);
  lobes.A = { id: 'A', x: rnd(-320, -60), y: rnd(-160, 160), r: rnd(50, 170), warp: lobes.A.warp };
  lobes.B = { id: 'B', x: rnd(60, 320), y: rnd(-160, 160), r: rnd(35, 150), warp: lobes.B.warp };
  syncRadii(); draw();
});

syncRadii();
fit();
