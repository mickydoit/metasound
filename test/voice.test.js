import { test } from 'node:test';
import assert from 'node:assert';
import { paramsFromFingerprint, mulberry32, MAPPINGS, UNMAPPED } from '../js/voice.js';

const fp = (o) => ({ volMean: 0.5, volVar: 0.5, pitchConfidence: 0.5, centroid: 0.5,
                     spread: 0.5, pitchMedian: 0.5, velocity: 0.5, seed: 12345, ...o });

test('every mapped output lands inside its usable band', () => {
  for (let i = 0; i <= 20; i++) {
    const v = i / 20;
    const p = paramsFromFingerprint(fp({ volMean: v, volVar: v, pitchConfidence: v,
                                         centroid: v, spread: v, pitchMedian: v, velocity: v }));
    assert.ok(p.spread >= 0.42 && p.spread <= 0.82, `spread ${p.spread} left the fusion band`);
    assert.ok(p.taper >= 0.12 && p.taper <= 0.46, `taper ${p.taper} left the usable band`);
    assert.ok(p.warp >= 0 && p.warp <= 0.20, `warp ${p.warp} past the legibility limit`);
    assert.ok(p.order >= 2 && p.order <= 5);
    assert.ok(p.lobes >= 4 && p.lobes <= 11);
    assert.ok(p.sizeVar >= 0 && p.sizeVar <= 1);
  }
});

test('missing or NaN fields fall back rather than producing NaN', () => {
  const p = paramsFromFingerprint({ seed: 7 });
  for (const [k, v] of Object.entries(p)) assert.ok(Number.isFinite(v), `${k} is ${v}`);
  const bad = paramsFromFingerprint(fp({ volMean: NaN, centroid: undefined, velocity: Infinity }));
  for (const [k, v] of Object.entries(bad)) assert.ok(Number.isFinite(v), `${k} is ${v}`);
});

test('the same voice gives the same composition, a different voice does not', () => {
  const a = paramsFromFingerprint(fp({})), b = paramsFromFingerprint(fp({}));
  assert.deepStrictEqual(a, b);
  const c = paramsFromFingerprint(fp({ centroid: 0.9, seed: 999 }));
  assert.notStrictEqual(a.taper, c.taper);
  assert.notStrictEqual(a.seed, c.seed);
});

test('the seeded PRNG is deterministic and differs by seed', () => {
  const r1 = mulberry32(42), r2 = mulberry32(42), r3 = mulberry32(43);
  const a = [r1(), r1(), r1()], b = [r2(), r2(), r2()], c = [r3(), r3(), r3()];
  assert.deepStrictEqual(a, b);
  assert.notDeepStrictEqual(a, c);
  assert.ok(a.every((v) => v >= 0 && v < 1));
});

test('mappings and unmapped fields are documented, not silently dropped', () => {
  assert.strictEqual(MAPPINGS.length, 7);
  for (const [field, target, why] of MAPPINGS) {
    assert.ok(field && target && why && why.length > 20, `${field} lacks a reason`);
  }
  assert.ok(UNMAPPED.length >= 8);
});
