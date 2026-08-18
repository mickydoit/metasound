import pcm from 'polygon-clipping';
import { build } from '../js/build.js';
import { evaluate, multiToPath } from '../js/csg.js';
import { REF } from '../js/fixtures.js';
import { writeFileSync } from 'fs';
const pc = pcm.default ?? pcm;
const W = 560, H = 500, out = new URL('../out/', import.meta.url);
const mode = process.argv[2];                      // hull | bezier
const spread = +(process.argv[3] ?? 0.6);

for (const [name, base] of Object.entries(REF)) {
  const comp = JSON.parse(JSON.stringify(base));
  comp.params.bridge = mode;
  comp.params.spread = spread;
  const { positives, negatives, debug } = build(comp);
  const sil = evaluate(pc, positives, negatives);
  writeFileSync(new URL(`ab_${mode}_${name.replace(/[^a-z0-9]+/gi, '_')}.svg`, out),
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${-W/2} ${-H/2} ${W} ${H}">`
    + `<rect x="${-W/2}" y="${-H/2}" width="${W}" height="${H}" fill="#f2efe9"/>`
    + `<path fill-rule="nonzero" fill="#141414" d="${multiToPath(sil)}"/></svg>`);
  console.log(`${mode.padEnd(6)} ${name.padEnd(26)} polys=${sil.length} carvers=${negatives.length}`);
}
