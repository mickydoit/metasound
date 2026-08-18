import { hullPath, circlePath, tangents, neckWidth, solveFusion, TAU } from './geom.js';
import { FIXTURES, loadFixture, resolveLinks, defaultParams } from './model.js';

const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
let comp = loadFixture('pair: equal');
let dbg = { lobes: true, ids: true, links: true, reach: false, tangents: false, neck: true };
let invert = false;
let drag = null, hover = null;

function fit() {
  const dpr = devicePixelRatio || 1;
  const r = cv.getBoundingClientRect();
  cv.width = r.width * dpr; cv.height = r.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}
addEventListener('resize', fit);

const view = () => ({ ox: cv.clientWidth / 2, oy: cv.clientHeight / 2 });
const toWorld = (px, py) => { const v = view(); return [px - v.ox, py - v.oy]; };

// The silhouette: every lobe and every active bone as subpaths of ONE path,
// all wound the same way, filled NONZERO. That is the union — no boolean
// library, and identical to what Figma's native UNION does with the same
// subpaths.
function silhouette(resolved) {
  const p = new Path2D();
  for (const l of comp.lobes) circlePath(p, l.x, l.y, l.r);
  for (const r of resolved) {
    if (!r.connected) continue;
    const f = solveFusion(r.a, r.b, r.fusion, comp.params.minNeck);
    r.solvedFusion = f;
    r.neck = neckWidth(r.a, r.b, f);
    hullPath(p, r.a.x, r.a.y, r.a.r * f, r.b.x, r.b.y, r.b.r * f);
  }
  return p;
}

function draw() {
  const w = cv.clientWidth, h = cv.clientHeight, v = view();
  const ink = invert ? '#f2efe9' : '#141414';
  const bg = invert ? '#141414' : '#f2efe9';
  ctx.save();
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.translate(v.ox, v.oy);

  const resolved = resolveLinks(comp);
  ctx.fillStyle = ink;
  ctx.fill(silhouette(resolved), 'nonzero');

  // ── debug overlay ────────────────────────────────────────────────────
  const acc = invert ? '#6ad1ff' : '#0a6ebd';
  ctx.lineWidth = 1;
  if (dbg.reach) {
    ctx.strokeStyle = 'rgba(255,140,0,.35)';
    for (const r of resolved) {
      if (r.link.mode === 'forbidden') continue;
      ctx.beginPath();
      ctx.arc(r.a.x, r.a.y, r.a.r + r.reach, 0, TAU);
      ctx.stroke();
    }
  }
  if (dbg.lobes) {
    for (const l of comp.lobes) {
      ctx.strokeStyle = l === hover ? '#ff3b6b' : acc;
      ctx.setLineDash(l === hover ? [] : [4, 3]);
      ctx.beginPath(); ctx.arc(l.x, l.y, l.r, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath(); ctx.arc(l.x, l.y, 2.5, 0, TAU); ctx.fill();
      if (dbg.ids) {
        ctx.font = '11px ui-monospace,monospace';
        ctx.fillText(`${l.id}  r${l.r.toFixed(0)}`, l.x + 6, l.y - 6);
      }
    }
  }
  if (dbg.links) {
    ctx.font = '10px ui-monospace,monospace';
    for (const r of resolved) {
      const on = r.connected;
      ctx.strokeStyle = r.link.mode === 'forbidden' ? '#c0392b'
                      : on ? '#1a9e4b' : 'rgba(120,120,120,.7)';
      ctx.setLineDash(on ? [] : [3, 4]);
      ctx.beginPath(); ctx.moveTo(r.a.x, r.a.y); ctx.lineTo(r.b.x, r.b.y); ctx.stroke();
      ctx.setLineDash([]);
      const mx = (r.a.x + r.b.x) / 2, my = (r.a.y + r.b.y) / 2;
      ctx.fillStyle = ctx.strokeStyle;
      const label = `${r.link.mode}/${r.reason}  gap ${r.gap.toFixed(0)}`
        + (on && dbg.neck ? `  neck ${(r.neck ?? 0).toFixed(0)} f${(r.solvedFusion ?? 0).toFixed(2)}` : '');
      ctx.fillText(label, mx + 5, my - 5);
    }
  }
  if (dbg.tangents) {
    ctx.fillStyle = '#ff8c00';
    for (const r of resolved) {
      if (!r.connected) continue;
      const f = r.solvedFusion ?? r.fusion;
      const t = tangents(r.a.x, r.a.y, r.a.r * f, r.b.x, r.b.y, r.b.r * f);
      if (!t) continue;
      for (const s of [1, -1]) {
        const ang = t.alpha + s * t.beta;
        for (const [c, rr] of [[r.a, r.a.r * f], [r.b, r.b.r * f]]) {
          ctx.beginPath();
          ctx.arc(c.x + rr * Math.cos(ang), c.y + rr * Math.sin(ang), 3, 0, TAU);
          ctx.fill();
        }
      }
    }
  }
  ctx.restore();
  document.getElementById('readout').textContent =
    resolved.map((r) => `${r.a.id}-${r.b.id} ${r.connected ? 'ON ' : 'off'} ${r.reason}`
      + (r.connected ? ` neck=${(r.neck ?? 0).toFixed(1)}` : '')).join('\n');
}

// ── interaction ────────────────────────────────────────────────────────
const hit = (mx, my) => {
  const [x, y] = toWorld(mx, my);
  let best = null, bd = Infinity;
  for (const l of comp.lobes) {
    const d = Math.hypot(l.x - x, l.y - y);
    if (d <= l.r && d < bd) { bd = d; best = l; }
  }
  return best;
};
cv.addEventListener('pointerdown', (e) => {
  const l = hit(e.offsetX, e.offsetY);
  if (!l) return;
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
cv.addEventListener('wheel', (e) => {          // scroll over a lobe to resize
  const l = hit(e.offsetX, e.offsetY);
  if (!l) return;
  e.preventDefault();
  l.r = Math.max(6, Math.min(220, l.r * (e.deltaY < 0 ? 1.06 : 1 / 1.06)));
  draw();
}, { passive: false });

// ── controls ───────────────────────────────────────────────────────────
const panel = document.getElementById('panel');
function slider(key, label, min, max, step) {
  const id = `s_${key}`;
  panel.insertAdjacentHTML('beforeend',
    `<label>${label} <output id="${id}o"></output>
     <input type="range" id="${id}" min="${min}" max="${max}" step="${step}"></label>`);
  const el = document.getElementById(id), out = document.getElementById(`${id}o`);
  const sync = () => { el.value = comp.params[key]; out.textContent = (+el.value).toFixed(2); };
  el.addEventListener('input', () => {
    comp.params[key] = +el.value; out.textContent = (+el.value).toFixed(2); draw();
  });
  sliders.push(sync); sync();
}
const sliders = [];
function toggle(obj, key, label) {
  const id = `t_${key}`;
  panel.insertAdjacentHTML('beforeend',
    `<label class="chk"><input type="checkbox" id="${id}" ${obj[key] ? 'checked' : ''}> ${label}</label>`);
  document.getElementById(id).addEventListener('change', (e) => {
    obj[key] = e.target.checked; draw();
  });
}

const sel = document.getElementById('fixture');
sel.innerHTML = Object.keys(FIXTURES).map((k) => `<option>${k}</option>`).join('');
sel.addEventListener('change', () => {
  const keep = { ...comp.params };
  comp = loadFixture(sel.value);
  comp.params = keep;
  sliders.forEach((f) => f());
  draw();
});

panel.insertAdjacentHTML('beforeend', '<h4>connection</h4>');
slider('attraction', 'attraction', 0, 2, 0.01);
slider('hysteresis', 'hysteresis', 0, 1, 0.01);
panel.insertAdjacentHTML('beforeend', '<h4>fusion</h4>');
slider('fusion', 'fusion', 0.15, 1, 0.01);
slider('minNeck', 'min neck', 0, 60, 0.5);
toggle(comp.params, 'taperOnApproach', 'taper on approach');
panel.insertAdjacentHTML('beforeend', '<h4>debug</h4>');
for (const [k, lab] of [['lobes', 'source circles'], ['ids', 'ids'], ['links', 'relationships'],
                        ['reach', 'influence'], ['tangents', 'tangent points'], ['neck', 'neck width']])
  toggle(dbg, k, lab);
panel.insertAdjacentHTML('beforeend', '<h4>view</h4>');
toggle({ get invert() { return invert; }, set invert(v) { invert = v; } }, 'invert', 'invert');

document.getElementById('reset').addEventListener('click', () => {
  const keep = { ...comp.params };
  comp = loadFixture(sel.value); comp.params = keep; draw();
});
fit();
