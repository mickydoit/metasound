// Can the existing vocabulary produce the meandering-ribbon composition?
// Lobes + links only. No new primitives, no carvers, no flows.
import pcm from 'polygon-clipping';
import { bezierBridgeRing, circleRing, evaluate, multiToPath } from '../js/csg.js';
import { writeFileSync } from 'fs';
const pc = pcm.default ?? pcm;
const W = 700, H = 860, out = new URL('../out/', import.meta.url);

// A chain is a run of circles joined end to end. Narrow spread gives the
// constant-width ribbon character; unequal radii give the teardrops.
const chains = [
  { spread: 0.42, pts: [[150,205,52],[250,175,30],[330,150,44],[380,215,26],[345,285,40],[262,300,22],[196,352,34],[150,300,18]] },
  { spread: 0.40, pts: [[300,470,58],[215,505,26],[150,470,40],[112,540,24],[150,610,44],[122,690,26],[168,760,52]] },
  { spread: 0.38, pts: [[430,150,30],[492,110,46],[540,58,34],[556,130,26],[520,200,44]] },
  { spread: 0.45, pts: [[420,320,44],[452,395,22],[420,470,40],[470,540,24],[520,610,44],[470,675,22],[400,700,38]] },
  { spread: 0.36, pts: [[600,300,46],[578,375,22],[556,440,36]] },
  { spread: 0.50, pts: [[560,520,30],[600,470,20],[640,505,34]] },
];
const satellites = [[240,70,32],[600,780,34],[60,255,26]];

const pos = [], links = [];
for (const ch of chains) {
  for (const [x,y,r] of ch.pts) pos.push(circleRing(x, y, r));
  for (let i = 0; i < ch.pts.length - 1; i++) {
    const [x0,y0,r0] = ch.pts[i], [x1,y1,r1] = ch.pts[i+1];
    const br = bezierBridgeRing(x0, y0, r0, x1, y1, r1, { spread: ch.spread });
    if (br) pos.push(br); else links.push(`FAILED ${i}`);
  }
}
for (const [x,y,r] of satellites) pos.push(circleRing(x, y, r));

const sil = evaluate(pc, pos, []);
writeFileSync(new URL('chains.svg', out),
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`
  + `<rect width="${W}" height="${H}" fill="#242424"/>`
  + `<path fill-rule="nonzero" fill="#a8d8f0" d="${multiToPath(sil)}"/></svg>`);
console.log('lobes+bridges:', pos.length, ' disjoint pieces:', sil.length,
            ' failures:', links.length || 0);
