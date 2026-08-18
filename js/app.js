import { bridgeSegments } from './bridge-core.js?v=3';
import { FIXTURES, loadFixture, defaultParams } from './model.js?v=3';

const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
let comp = loadFixture('pair: equal');
comp.params.spread = 0.6;
comp.params.handleRate = 2.4;
let dbg = { lobes: true, ids: true, links: true, attach: true, handles: true, neck: true };
let invert = false, drag = null, hover = null;

function fit() {
  const dpr = devicePixelRatio || 1, r = cv.getBoundingClientRect();
  cv.width = r.width * dpr; cv.height = r.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}
addEventListener('resize', fit);
const view = () => ({ ox: cv.clientWidth / 2, oy: cv.clientHeight / 2 });
const toWorld = (px, py) => { const v = view(); return [px - v.ox, py - v.oy]; };

function segsToPath2D(segs, p) {
  p = p || new Path2D();
  for (const s of segs) {
    if (s[0] === 'M') p.moveTo(s[1], s[2]);
    else p.bezierCurveTo(s[1], s[2], s[3], s[4], s[5], s[6]);
  }
  p.closePath();
  return p;
}

// Resolve links against current geometry, returning the decision AND its reason
// so the debug layer can show why, not just what.
function resolve() {
  const byId = Object.fromEntries(comp.lobes.map((l) => [l.id, l]));
  const p = comp.params;
  return comp.links.map((k) => {
    const a = byId[k.a], b = byId[k.b];
    const gap = Math.hypot(b.x - a.x, b.y - a.y) - a.r - b.r;
    const reach = p.attraction * (a.r + b.r);
    let on, why;
    if (k.mode === 'forbidden') { on = false; why = 'forbidden'; }
    else if (k.mode === 'forced') { on = true; why = 'forced'; }
    else if (gap <= reach) { on = true; why = 'gap <= reach'; }
    else { on = false; why = 'gap > reach'; }
    const f = k.fusion ?? p.fusion;
    const r = on ? bridgeSegments(a.x, a.y, a.r * f, b.x, b.y, b.r * f,
      { spread: k.spread ?? p.spread, handleRate: p.handleRate }) : null;
    return { k, a, b, on: on && !!r, why, gap, reach, bridge: r, fusion: f };
  });
}

function draw() {
  const w = cv.clientWidth, h = cv.clientHeight, v = view();
  const ink = invert ? '#f2efe9' : '#141414', bg = invert ? '#141414' : '#f2efe9';
  ctx.save();
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.translate(v.ox, v.oy);

  const R = resolve();
  const path = new Path2D();
  for (const l of comp.lobes) { path.moveTo(l.x + l.r, l.y); path.arc(l.x, l.y, l.r, 0, Math.PI * 2, true); }
  for (const r of R) if (r.on) segsToPath2D(r.bridge.segs, path);
  ctx.fillStyle = ink;
  ctx.fill(path, 'nonzero');

  const acc = invert ? '#6ad1ff' : '#0a6ebd';
  ctx.lineWidth = 1;
  if (dbg.lobes) for (const l of comp.lobes) {
    ctx.strokeStyle = l === hover ? '#ff3b6b' : acc;
    ctx.setLineDash(l === hover ? [] : [4, 3]);
    ctx.beginPath(); ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath(); ctx.arc(l.x, l.y, 2.5, 0, Math.PI * 2); ctx.fill();
    if (dbg.ids) { ctx.font = '11px ui-monospace,monospace'; ctx.fillText(`${l.id} r${l.r.toFixed(0)}`, l.x + 6, l.y - 6); }
  }
  for (const r of R) {
    if (dbg.links) {
      ctx.strokeStyle = r.k.mode === 'forbidden' ? '#c0392b' : r.on ? '#1a9e4b' : '#999';
      ctx.setLineDash(r.on ? [] : [3, 4]);
      ctx.beginPath(); ctx.moveTo(r.a.x, r.a.y); ctx.lineTo(r.b.x, r.b.y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.font = '10px ui-monospace,monospace';
      ctx.fillText(`${r.k.mode}/${r.why} gap ${r.gap.toFixed(0)}`
        + (r.on && dbg.neck ? ` neck ${r.bridge.neck.toFixed(0)}` : ''),
        (r.a.x + r.b.x) / 2 + 5, (r.a.y + r.b.y) / 2 - 5);
    }
    if (!r.on || !r.bridge) continue;
    for (const S of r.bridge.sides) {
      if (dbg.handles) {                       // control handles, along the local tangent
        ctx.strokeStyle = 'rgba(255,140,0,.75)';
        ctx.beginPath(); ctx.moveTo(S.p0[0], S.p0[1]); ctx.lineTo(S.c0[0], S.c0[1]);
        ctx.moveTo(S.p1[0], S.p1[1]); ctx.lineTo(S.c1[0], S.c1[1]); ctx.stroke();
        ctx.fillStyle = 'rgba(255,140,0,.9)';
        for (const c of [S.c0, S.c1]) { ctx.beginPath(); ctx.arc(c[0], c[1], 2.5, 0, Math.PI * 2); ctx.fill(); }
      }
      if (dbg.attach) {                        // where the bridge meets each circle
        ctx.fillStyle = '#ff3b6b';
        for (const q of [S.p0, S.p1]) { ctx.beginPath(); ctx.arc(q[0], q[1], 3.5, 0, Math.PI * 2); ctx.fill(); }
      }
    }
  }
  ctx.restore();
  document.getElementById('readout').textContent = R.map((r) =>
    `${r.a.id}-${r.b.id} ${r.on ? 'ON ' : 'off'} ${r.why}`
    + (r.on ? ` neck=${r.bridge.neck.toFixed(1)} gap=${r.gap.toFixed(0)}` : '')).join('\n');
}

const hit = (mx, my) => {
  const [x, y] = toWorld(mx, my);
  let best = null, bd = Infinity;
  for (const l of comp.lobes) { const d = Math.hypot(l.x - x, l.y - y); if (d <= l.r && d < bd) { bd = d; best = l; } }
  return best;
};
cv.addEventListener('pointerdown', (e) => {
  const l = hit(e.offsetX, e.offsetY); if (!l) return;
  const [x, y] = toWorld(e.offsetX, e.offsetY);
  drag = { l, dx: l.x - x, dy: l.y - y }; cv.setPointerCapture(e.pointerId);
});
cv.addEventListener('pointermove', (e) => {
  const prev = hover; hover = drag ? drag.l : hit(e.offsetX, e.offsetY);
  if (drag) { const [x, y] = toWorld(e.offsetX, e.offsetY); drag.l.x = x + drag.dx; drag.l.y = y + drag.dy; draw(); }
  else if (prev !== hover) draw();
  cv.style.cursor = hover ? 'grab' : 'default';
});
addEventListener('pointerup', () => { drag = null; draw(); });
cv.addEventListener('wheel', (e) => {
  const l = hit(e.offsetX, e.offsetY); if (!l) return;
  e.preventDefault();
  l.r = Math.max(6, Math.min(240, l.r * (e.deltaY < 0 ? 1.06 : 1 / 1.06)));
  draw();
}, { passive: false });

const panel = document.getElementById('panel');
const sliders = [];
function slider(key, label, min, max, step) {
  panel.insertAdjacentHTML('beforeend',
    `<label>${label} <output id="o_${key}"></output><input type="range" id="s_${key}" min="${min}" max="${max}" step="${step}"></label>`);
  const el = document.getElementById(`s_${key}`), out = document.getElementById(`o_${key}`);
  const sync = () => { el.value = comp.params[key]; out.textContent = (+el.value).toFixed(2); };
  el.addEventListener('input', () => { comp.params[key] = +el.value; out.textContent = (+el.value).toFixed(2); draw(); });
  sliders.push(sync); sync();
}
function toggle(obj, key, label) {
  panel.insertAdjacentHTML('beforeend',
    `<label class="chk"><input type="checkbox" id="t_${key}" ${obj[key] ? 'checked' : ''}> ${label}</label>`);
  document.getElementById(`t_${key}`).addEventListener('change', (e) => { obj[key] = e.target.checked; draw(); });
}
const sel = document.getElementById('fixture');
sel.innerHTML = Object.keys(FIXTURES).map((k) => `<option>${k}</option>`).join('');
sel.addEventListener('change', () => {
  const keep = { ...comp.params };
  comp = loadFixture(sel.value); comp.params = keep; sliders.forEach((f) => f()); draw();
});
panel.insertAdjacentHTML('beforeend', '<h4>connection</h4>');
slider('attraction', 'attraction', 0, 2, 0.01);
panel.insertAdjacentHTML('beforeend', '<h4>join</h4>');
slider('spread', 'spread (join flow)', 0.15, 1, 0.01);
slider('fusion', 'fusion (breadth)', 0.3, 1, 0.01);
slider('handleRate', 'handle rate', 0.5, 5, 0.05);
panel.insertAdjacentHTML('beforeend', '<h4>debug</h4>');
for (const [k, lab] of [['lobes', 'source circles'], ['ids', 'ids'], ['links', 'relationships'],
                        ['attach', 'attachment points'], ['handles', 'bezier handles'], ['neck', 'neck width']])
  toggle(dbg, k, lab);
panel.insertAdjacentHTML('beforeend', '<h4>view</h4>');
toggle({ get invert() { return invert; }, set invert(v) { invert = v; } }, 'invert', 'invert');
document.getElementById('reset').addEventListener('click', () => {
  const keep = { ...comp.params }; comp = loadFixture(sel.value); comp.params = keep; draw();
});
fit();
