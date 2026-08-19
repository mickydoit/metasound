// "The same voice gives the same composition" only holds if the generators draw
// exclusively from the swappable seeded RNG. A single stray Math.random() breaks
// it silently — the composition merely looks plausible while being unreproducible.
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'fs';

const src = readFileSync(new URL('../js/play.js', import.meta.url), 'utf8');

function bodyOf(name) {
  const i = src.indexOf(`function ${name}(`);
  assert.ok(i > 0, `${name} not found`);
  // to the next top-level function/const declaration
  const rest = src.slice(i + 10);
  const j = rest.search(/\n(function |const PRESETS)/);
  return rest.slice(0, j > 0 ? j : rest.length);
}

for (const fn of ['randomRoles', 'randomChain']) {
  test(`${fn} draws only from the seeded RNG`, () => {
    const body = bodyOf(fn);
    assert.ok(!/Math\.random/.test(body),
      `${fn} contains Math.random — seeded composition would not reproduce`);
    assert.ok(/RNG\(\)/.test(body), `${fn} never calls RNG()`);
  });
}

test('the RNG is swappable and restored after a seeded compose', () => {
  assert.ok(/let RNG = Math\.random/.test(src), 'RNG must default to unseeded for manual use');
  assert.ok(/const setSeed =/.test(src) && /const clearSeed =/.test(src));
  // composeFromVoice must clear the seed afterwards, or later manual edits would
  // keep drawing from a finite seeded stream.
  const i = src.indexOf('function composeFromVoice');
  const body = src.slice(i, i + 1200);
  assert.ok(body.includes('setSeed(') && body.includes('clearSeed()'),
    'composeFromVoice must seed then clear');
  assert.ok(body.indexOf('setSeed(') < body.indexOf('clearSeed()'), 'seed before clear');
});
