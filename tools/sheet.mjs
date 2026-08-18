import pcm from 'polygon-clipping';
import { build } from '../js/build.js';
import { evaluate, multiToPath } from '../js/csg.js';
import { REF, TEARDROP } from '../js/fixtures.js';
import { writeFileSync } from 'fs';
const pc = pcm.default ?? pcm;
const W = 560, H = 500, out = new URL('../out/', import.meta.url);
const set = process.argv[2] === 'teardrop' ? TEARDROP : REF;
const prefix = process.argv[2] === 'teardrop' ? 'td' : 'ref';

for (const [name, comp] of Object.entries(set)) {
  const { positives, negatives, debug } = build(comp);
  const sil = evaluate(pc, positives, negatives);
  const d = multiToPath(sil);
  writeFileSync(new URL(`${prefix}_${name.replace(/[^a-z0-9]+/gi, '_')}.svg`, out),
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${-W/2} ${-H/2} ${W} ${H}">`
    + `<rect x="${-W/2}" y="${-H/2}" width="${W}" height="${H}" fill="#f2efe9"/>`
    + `<path fill-rule="nonzero" fill="#141414" d="${d}"/></svg>`);
  const rings = sil.reduce((a, p) => a + p.length, 0);
  console.log(`${name.padEnd(26)} polys=${sil.length} rings=${rings} `
    + `pos=${positives.length} carvers=${negatives.length} `
    + `links=${(debug.links.filter(l=>l.on).length)}/${debug.links.length}`);
}
