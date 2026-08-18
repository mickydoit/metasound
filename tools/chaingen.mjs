// Verify the random-chain walk, then render samples.
import pcm from 'polygon-clipping';
import { bezierBridgeRing, circleRing, evaluate, multiToPath } from '../js/csg.js';
import { writeFileSync } from 'fs';
const pc = pcm.default ?? pcm;

function gen(n, wander, sizeVar, attraction, rand) {
  const rnd = (a, b) => a + rand() * (b - a);
  const base = 56, lo = 1 - 0.62 * sizeVar, hi = 1 + 0.85 * sizeVar;
  for (let attempt = 0; attempt < 24; attempt++) {
    const out = []; let x = 0, y = 0, ang = rand() * Math.PI * 2;
    let r = base * rnd(lo, hi); out.push([x, y, r]); let ok = true;
    for (let i = 1; i < n; i++) {
      ang += rnd(-wander, wander);
      const nr = base * rnd(lo, hi);
      const k = rnd(0.85, 1 + attraction * 0.9);
      const step = (r + nr) * k;
      x += Math.cos(ang) * step; y += Math.sin(ang) * step;
      for (let j = 0; j < out.length - 1; j++)
        if (Math.hypot(out[j][0] - x, out[j][1] - y) < (out[j][2] + nr) * 0.95) { ok = false; break; }
      if (!ok) break;
      out.push([x, y, nr]); r = nr;
    }
    if (ok && out.length === n) return out;
  }
  return null;
}

// deterministic RNG so the audit is reproducible
let s = 12345;
const rand = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

const ATT = 0.55;
for (const w of [0.2, 0.7, 1.2, 1.6]) {
  let ok = 0, badReach = 0, collide = 0;
  for (let t = 0; t < 200; t++) {
    const c = gen(7, w, 0.55, ATT, rand);
    if (!c) continue;
    ok++;
    for (let i = 0; i < c.length - 1; i++) {
      const a = c[i], b = c[i + 1];
      const gap = Math.hypot(b[0] - a[0], b[1] - a[1]) - a[2] - b[2];
      if (gap > ATT * (a[2] + b[2]) + 1e-6) badReach++;
    }
    for (let i = 0; i < c.length; i++) for (let j = i + 2; j < c.length; j++)
      if (Math.hypot(c[i][0] - c[j][0], c[i][1] - c[j][1]) < (c[i][2] + c[j][2]) * 0.95) collide++;
  }
  console.log(`wander ${w.toFixed(1)}  placed ${ok}/200  out-of-reach links ${badReach}  non-adjacent collisions ${collide}`);
}

// render a strip of samples
const VAR = +(process.argv[2] ?? 0.6);
const W = 620, H = 320, tiles = [];
for (let i = 0; i < 6; i++) {
  const c = gen(7, 0.7, VAR, ATT, rand);
  if (!c) continue;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [px, py, pr] of c) { x0=Math.min(x0,px-pr); x1=Math.max(x1,px+pr); y0=Math.min(y0,py-pr); y1=Math.max(y1,py+pr); }
  const f = Math.min(W * 0.86 / (x1 - x0), H * 0.86 / (y1 - y0));
  const cx = (x0+x1)/2, cy = (y0+y1)/2;
  const L = c.map(([px,py,pr]) => [(px-cx)*f, (py-cy)*f, pr*f]);
  const pos = L.map(([x,y,r]) => circleRing(x,y,r));
  for (let k = 0; k < L.length - 1; k++) {
    const br = bezierBridgeRing(L[k][0],L[k][1],L[k][2], L[k+1][0],L[k+1][1],L[k+1][2], { spread: 0.6 });
    if (br) pos.push(br);
  }
  const sil = evaluate(pc, pos, []);
  tiles.push({ d: multiToPath(sil), pieces: sil.length });
}
writeFileSync(new URL(`../out/chaingen_${VAR}.svg`, import.meta.url),
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W*2}" height="${H*3}" viewBox="0 0 ${W*2} ${H*3}">`
  + `<rect width="${W*2}" height="${H*3}" fill="#f2efe9"/>`
  + tiles.map((t,i)=>`<g transform="translate(${(i%2)*W + W/2},${Math.floor(i/2)*H + H/2})">`
      + `<path fill-rule="nonzero" fill="#141414" d="${t.d}"/></g>`).join('')
  + '</svg>');
console.log('rendered', tiles.length, 'samples, pieces per sample:', tiles.map(t=>t.pieces).join(','));
