// Render the playground's own presets so they can be inspected before handover.
import pcm from 'polygon-clipping';
import { bezierBridgeRing, circleRing, evaluate, multiToPath } from '../js/csg.js';
import { writeFileSync } from 'fs';
const pc = pcm.default ?? pcm;
const W = 900, H = 520;
const P = { attraction: 0.55, spread: 0.6 };
const SETS = {
  chain: [[-300,40,62],[-190,-30,34],[-80,20,52],[30,-40,30],[140,10,58],[240,80,32],[330,20,48]],
  cluster: [[0,-110,86],[-120,70,72],[120,65,66],[250,-60,30]],
};
for (const [name, ls] of Object.entries(SETS)) {
  const pos = ls.map(([x,y,r]) => circleRing(x, y, r));
  let n = 0;
  for (let i = 0; i < ls.length; i++) for (let j = i+1; j < ls.length; j++) {
    const [x0,y0,r0] = ls[i], [x1,y1,r1] = ls[j];
    const gap = Math.hypot(x1-x0, y1-y0) - r0 - r1;
    if (gap > P.attraction * (r0 + r1)) continue;
    const br = bezierBridgeRing(x0,y0,r0, x1,y1,r1, { spread: P.spread });
    if (br) { pos.push(br); n++; }
  }
  const sil = evaluate(pc, pos, []);
  writeFileSync(new URL(`../out/preset_${name}.svg`, import.meta.url),
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${-W/2} ${-H/2} ${W} ${H}">`
    + `<rect x="${-W/2}" y="${-H/2}" width="${W}" height="${H}" fill="#f2efe9"/>`
    + `<path fill-rule="nonzero" fill="#141414" d="${multiToPath(sil)}"/></svg>`);
  console.log(`${name}: ${ls.length} lobes, ${n} links, ${sil.length} piece(s)`);
}
