import { hullPath, circlePath, filletDiscs, solveFusion, SvgPath } from '../js/geom.js';
import { FIXTURES, loadFixture, resolveLinks } from '../js/model.js';
import { writeFileSync } from 'fs';
const W = 560, H = 460, out = new URL('../out/', import.meta.url);
const names = process.argv[2].split(',');
const mult = +process.argv[3];
for (const name of names) {
  const comp = loadFixture(name);
  comp.params.attraction = 0.9;
  const resolved = resolveLinks(comp);
  const p = new SvgPath();
  for (const l of comp.lobes) circlePath(p, l.x, l.y, l.r);
  for (const r of resolved) {
    if (!r.connected) continue;
    const f = solveFusion(r.a, r.b, r.fusion, comp.params.minNeck);
    hullPath(p, r.a.x, r.a.y, r.a.r * f, r.b.x, r.b.y, r.b.r * f);
  }
  if (isFinite(mult)) for (const r of resolved) {      // fillets after the solids
    if (!r.connected) continue;
    const f = solveFusion(r.a, r.b, r.fusion, comp.params.minNeck);
    filletDiscs(p, r.a.x, r.a.y, r.a.r * f, r.b.x, r.b.y, r.b.r * f, mult * (r.a.r + r.b.r) / 2);
  }
  writeFileSync(new URL(`cmp_${name.replace(/[^a-z0-9]+/gi,'_')}_R${mult}.svg`, out),
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${-W/2} ${-H/2} ${W} ${H}">`
    + `<rect x="${-W/2}" y="${-H/2}" width="${W}" height="${H}" fill="#f2efe9"/>`
    + `<path fill-rule="nonzero" fill="#141414" d="${p.d}"/></svg>`);
}
console.log('ok R x' + mult);
