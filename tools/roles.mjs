// Chain walk vs role-based placement, same lobe count, same seed stream.
import pcm from 'polygon-clipping';
import { bezierBridgeRing, circleRing, evaluate, multiToPath } from '../js/csg.js';
import { writeFileSync } from 'fs';
const pc = pcm.default ?? pcm;
const W = 620, H = 460, ATT = 0.55, SPREAD = 0.6, SV = 0.55;

let s = 987654321;
const rand = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const rnd = (a, b) => a + rand() * (b - a);

function chain(n) {
  const base = 56, lo = 1 - 0.62 * SV, hi = 1 + 0.85 * SV;
  for (let att = 0; att < 24; att++) {
    const out = []; let x = 0, y = 0, ang = rand() * Math.PI * 2;
    let r = base * rnd(lo, hi); out.push({ x, y, r, host: -1 }); let ok = true;
    for (let i = 1; i < n; i++) {
      ang += rnd(-0.7, 0.7);
      const nr = base * rnd(lo, hi), k = rnd(0.85, 1 + ATT * 0.9), step = (r + nr) * k;
      x += Math.cos(ang) * step; y += Math.sin(ang) * step;
      for (let j = 0; j < out.length - 1; j++)
        if (Math.hypot(out[j].x - x, out[j].y - y) < (out[j].r + nr) * 0.95) { ok = false; break; }
      if (!ok) break;
      out.push({ x, y, r: nr, host: i - 1 }); r = nr;
    }
    if (ok && out.length === n) return out;
  }
  return null;
}

function roles(n) {
  const base = 84;
  const nMass = Math.max(2, Math.min(4, Math.round(n * 0.45)));
  const ms = 0.14 + 0.22 * SV, as = 0.30 + 0.30 * SV;
  const placed = [{ x: 0, y: 0, r: base * rnd(1 - ms, 1 + ms), role: 'mass', host: -1 }];
  const fits = (x, y, r, allow) => placed.every((q, i) =>
    i === allow || Math.hypot(q.x - x, q.y - y) > (q.r + r) * 0.62);
  for (let m = 1; m < nMass; m++) for (let t = 0; t < 60; t++) {
    const hi_ = Math.floor(rand() * placed.length), h = placed[hi_];
    const r = base * rnd(1 - ms, 1 + ms), ang = rnd(0, Math.PI * 2);
    const d = (h.r + r) * rnd(0.72, 1.02);
    const x = h.x + Math.cos(ang) * d, y = h.y + Math.sin(ang) * d;
    if (fits(x, y, r, hi_)) { placed.push({ x, y, r, role: 'mass', host: hi_ }); break; }
  }
  const masses = placed.map((q, i) => i).filter((i) => placed[i].role === 'mass');
  const usedAng = new Map(masses.map((i) => [i, []]));
  const MIN_SEP = 0.9;
  for (let k = 0; placed.length < n; k++) {
    const hi_ = masses[k % masses.length], h = placed[hi_];
    let done = false;
    for (let t = 0; t < 90 && !done; t++) {
      const r = base * rnd(0.5 - as * 0.4, 0.5 + as * 0.4), ang = rnd(0, Math.PI * 2);
      if (usedAng.get(hi_).some((pp) => Math.abs(((ang - pp + Math.PI) % (Math.PI*2)) - Math.PI) < MIN_SEP)) continue;
      const d = (h.r + r) * rnd(1.06, 1 + ATT * 0.8);
      const x = h.x + Math.cos(ang) * d, y = h.y + Math.sin(ang) * d;
      if (fits(x, y, r, hi_)) { placed.push({ x, y, r, role: 'accent', host: hi_ }); usedAng.get(hi_).push(ang); done = true; }
    }
    if (!done && k > n * 4) break;
  }
  return placed;
}

function render(pl) {
  if (!pl) return null;
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for (const q of pl) { x0=Math.min(x0,q.x-q.r); x1=Math.max(x1,q.x+q.r); y0=Math.min(y0,q.y-q.r); y1=Math.max(y1,q.y+q.r); }
  const f = Math.min(W*0.82/(x1-x0), H*0.82/(y1-y0));
  const cx=(x0+x1)/2, cy=(y0+y1)/2;
  const L = pl.map(q => ({ x:(q.x-cx)*f, y:(q.y-cy)*f, r:q.r*f, host:q.host }));
  const pos = L.map(q => circleRing(q.x,q.y,q.r));
  let n = 0;
  for (let i=1;i<L.length;i++) {
    const h = L[i].host; if (h < 0) continue;
    const br = bezierBridgeRing(L[h].x,L[h].y,L[h].r, L[i].x,L[i].y,L[i].r, { spread: SPREAD });
    if (br) { pos.push(br); n++; }
  }
  try { const sil = evaluate(pc, pos, []);
    return { d: multiToPath(sil), pieces: sil.length, links: n,
             radii: L.map(q=>Math.round(q.r)).sort((a,b)=>b-a) };
  } catch (e) { return null; }
}

const rows = [];
for (let i = 0; i < 3; i++) rows.push([render(chain(7)), render(roles(7))]);
writeFileSync(new URL('../out/roles.svg', import.meta.url),
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W*2}" height="${H*3}" viewBox="0 0 ${W*2} ${H*3}">`
  + `<rect width="${W*2}" height="${H*3}" fill="#f2efe9"/>`
  + rows.flatMap((row,r)=>row.map((t,c)=> t
      ? `<g transform="translate(${c*W+W/2},${r*H+H/2})"><path fill-rule="nonzero" fill="#141414" d="${t.d}"/></g>`
      : '')).join('')
  + rows.map((row,r)=>`<text x="12" y="${r*H+22}" font-family="monospace" font-size="13" fill="#666">`
      + `chain: ${row[0]?row[0].radii.join(' '):'-'}</text>`
      + `<text x="${W+12}" y="${r*H+22}" font-family="monospace" font-size="13" fill="#666">`
      + `roles: ${row[1]?row[1].radii.join(' '):'-'}</text>`).join('')
  + '</svg>');
for (const [a,b] of rows)
  console.log('chain pieces', a?a.pieces:'-', 'links', a?a.links:'-',
              '| roles pieces', b?b.pieces:'-', 'links', b?b.links:'-',
              'radii', b?b.radii.join(','):'-');
