// Fusion x Spread map. Goes through csg.js + the clipper — the same path the
// fixture sheets use — rather than hand-rolling circles, which is how the first
// version got the winding backwards and cancelled its own fills.
import pcm from 'polygon-clipping';
import { circleRing, bezierBridgeRing, evaluate, multiToPath } from '../js/csg.js';
import { writeFileSync } from 'fs';
const pc = pcm.default ?? pcm;
const W = 420, H = 300, out = new URL('../out/', import.meta.url);
const A = { x: -95, y: 0, r: 78 }, B = { x: 95, y: 0, r: 78 };

for (const f of [0.4, 0.6, 0.8, 0.98]) {
  for (const sp of [0.25, 0.5, 0.75, 0.95]) {
    const pos = [circleRing(A.x, A.y, A.r), circleRing(B.x, B.y, B.r)];
    const br = bezierBridgeRing(A.x, A.y, A.r * f, B.x, B.y, B.r * f, { spread: sp });
    if (br) pos.push(br);
    // polygon-clipping throws on exactly-tangent input (fusion 1.0 attaches the
    // bridge precisely on the circle boundary). Recorded as a real robustness
    // limit of the evaluator, not worked around silently.
    let sil;
    try { sil = evaluate(pc, pos, []); }
    catch (e) { console.log(`  CLIPPER FAILED f=${f} s=${sp}: ${e.message.slice(0, 60)}`); continue; }
    writeFileSync(new URL(`grid_f${f}_s${sp}.svg`, out),
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${-W/2} ${-H/2} ${W} ${H}">`
      + `<rect x="${-W/2}" y="${-H/2}" width="${W}" height="${H}" fill="#f2efe9"/>`
      + `<path fill-rule="nonzero" fill="#141414" d="${multiToPath(sil)}"/></svg>`);
    console.log(`fusion ${f} spread ${sp} -> polys ${sil.length}`);
  }
}
