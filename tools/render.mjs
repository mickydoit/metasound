// Render every fixture to SVG using the SAME geom.js the canvas uses.
import { hullPath, circlePath, solveFusion, neckWidth, SvgPath } from '../js/geom.js';
import { FIXTURES, loadFixture, resolveLinks } from '../js/model.js';
import { writeFileSync } from 'fs';

const W = 560, H = 460, out = new URL('../out/', import.meta.url);
const overrides = JSON.parse(process.argv[2] || '{}');
const tag = process.argv[3] || '';

const report = [];
for (const name of Object.keys(FIXTURES)) {
  const comp = loadFixture(name);
  Object.assign(comp.params, overrides);
  const resolved = resolveLinks(comp);
  const p = new SvgPath();
  for (const l of comp.lobes) circlePath(p, l.x, l.y, l.r);
  const necks = [];
  for (const r of resolved) {
    if (!r.connected) continue;
    const f = solveFusion(r.a, r.b, r.fusion, comp.params.minNeck);
    necks.push(`${r.a.id}-${r.b.id} neck=${neckWidth(r.a, r.b, f).toFixed(1)} f=${f.toFixed(2)}`);
    hullPath(p, r.a.x, r.a.y, r.a.r * f, r.b.x, r.b.y, r.b.r * f);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${-W/2} ${-H/2} ${W} ${H}">`
    + `<rect x="${-W/2}" y="${-H/2}" width="${W}" height="${H}" fill="#f2efe9"/>`
    + `<path fill-rule="nonzero" fill="#141414" d="${p.d}"/></svg>`;
  writeFileSync(new URL(`${name.replace(/[^a-z0-9]+/gi, '_')}${tag}.svg`, out), svg);
  report.push(`${name.padEnd(24)} ${necks.join('  ') || '(no active links)'}`);
}
console.log(report.join('\n'));
