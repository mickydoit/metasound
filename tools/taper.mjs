// Taper sweep on the role generator: 0 = round bumps, 1 = teardrop tails.
import pcm from 'polygon-clipping';
import { bezierBridgeRing, circleRing, evaluate, multiToPath } from '../js/csg.js';
import { writeFileSync } from 'fs';
const pc = pcm.default ?? pcm;
const W = 560, H = 470, ATT = 0.55, GSPREAD = 0.6, SV = 0.55;

let s = 24680135;
const rand = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const rnd = (a, b) => a + rand() * (b - a);

function roles(n, T) {
  const base = 84, ms = 0.14 + 0.22 * SV, as = 0.30 + 0.30 * SV;
  const nMass = Math.max(2, Math.min(4, Math.round(n * 0.45)));
  const placed = [{ x: 0, y: 0, r: base * rnd(1 - ms, 1 + ms), role: 'mass', host: -1 }];
  const fits = (x, y, r, allow) => placed.every((q, i) =>
    i === allow || Math.hypot(q.x - x, q.y - y) > (q.r + r) * 0.62);
  for (let m = 1; m < nMass; m++) for (let t = 0; t < 60; t++) {
    const hi = Math.floor(rand() * placed.length), h = placed[hi];
    const r = base * rnd(1 - ms, 1 + ms), ang = rnd(0, Math.PI * 2);
    const d = (h.r + r) * rnd(0.72, 1.02);
    const x = h.x + Math.cos(ang) * d, y = h.y + Math.sin(ang) * d;
    if (fits(x, y, r, hi)) { placed.push({ x, y, r, role: 'mass', host: hi }); break; }
  }
  const masses = placed.map((q, i) => i).filter((i) => placed[i].role === 'mass');
  const used = new Map(masses.map((i) => [i, []]));
  for (let a = placed.length, k = 0; a < n; a++, k++) {
    const hi = masses[k % masses.length], h = placed[hi];
    const ratio = (0.5 - as * 0.2 + rnd(0, as * 0.4)) * (1 - T) + rnd(0.17, 0.26) * T;
    for (let t = 0; t < 90; t++) {
      const r = Math.max(9, h.r * ratio), ang = rnd(0, Math.PI * 2);
      if (used.get(hi).some((p) => Math.abs(((ang - p + Math.PI) % (Math.PI*2)) - Math.PI) < 0.9)) continue;
      const gapK = rnd(1.06 + 0.5 * T * ATT, 1 + ATT * (0.8 + 0.2 * T));
      const d = (h.r + r) * gapK;
      const x = h.x + Math.cos(ang) * d, y = h.y + Math.sin(ang) * d;
      if (!fits(x, y, r, hi)) continue;
      const me = placed.length;
      placed.push({ x, y, r, role: 'accent', host: hi });
      used.get(hi).push(ang);
      if (T > 0.5 && a + 1 < n && k % 2 === 0) {
        const r2 = Math.max(7, r * rnd(0.45, 0.7));
        const d2 = (r + r2) * rnd(1.02, 1 + ATT * 0.9), ang2 = ang + rnd(-0.5, 0.5);
        const x2 = x + Math.cos(ang2) * d2, y2 = y + Math.sin(ang2) * d2;
        if (fits(x2, y2, r2, me)) { placed.push({ x: x2, y: y2, r: r2, role: 'tip', host: me }); a++; }
      }
      break;
    }
  }
  return { placed, T };
}

function render(o) {
  const { placed: pl, T } = o;
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for (const q of pl) { x0=Math.min(x0,q.x-q.r); x1=Math.max(x1,q.x+q.r); y0=Math.min(y0,q.y-q.r); y1=Math.max(y1,q.y+q.r); }
  const f = Math.min(W*0.84/(x1-x0), H*0.84/(y1-y0));
  const cx=(x0+x1)/2, cy=(y0+y1)/2;
  const L = pl.map(q => ({ x:(q.x-cx)*f, y:(q.y-cy)*f, r:Math.max(13, q.r*f), host:q.host, role:q.role }));
  const pos = L.map(q => circleRing(q.x,q.y,q.r));
  for (let i=1;i<L.length;i++) {
    const h = L[i].host; if (h < 0) continue;
    const sp = L[i].role === 'mass' ? GSPREAD : (T > 0.05 ? 0.80 + 0.14*T : GSPREAD);
    const br = bezierBridgeRing(L[h].x,L[h].y,L[h].r, L[i].x,L[i].y,L[i].r, { spread: sp });
    if (br) pos.push(br);
  }
  try { const sil = evaluate(pc, pos, []);
    const rs = L.map(q=>Math.round(q.r)).sort((a,b)=>b-a);
    return { d: multiToPath(sil), pieces: sil.length, ratio: (rs[0]/rs[rs.length-1]).toFixed(1), n: L.length };
  } catch (e) { return null; }
}

const TS = [0, 0.35, 0.7, 1.0];
const rows = [];
for (let r = 0; r < 2; r++) {
  const seedBefore = s;
  rows.push(TS.map((T) => { s = seedBefore; return render(roles(8, T)); }));
}
rows.forEach((row, r) => row.forEach((t, c) => {
  if (!t) return;
  writeFileSync(new URL(`../out/taper_r${r}_t${TS[c]}.svg`, import.meta.url),
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${-W/2} ${-H/2} ${W} ${H}">`
    + `<rect x="${-W/2}" y="${-H/2}" width="${W}" height="${H}" fill="#f2efe9"/>`
    + `<path fill-rule="nonzero" fill="#141414" d="${t.d}"/></svg>`);
}));
for (const row of rows)
  console.log(row.map((t,i)=>`taper ${TS[i]}: ratio ${t?t.ratio:'-'}:1 lobes ${t?t.n:'-'}`).join('  |  '));
