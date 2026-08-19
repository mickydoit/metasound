import { test } from 'node:test';
import assert from 'node:assert';
import { paramsFromFingerprint, mulberry32, MAPPINGS, UNMAPPED } from '../js/voice.js';

const fp = (o) => ({ volMean: 0.5, volVar: 0.5, pitchConfidence: 0.5, centroid: 0.5,
                     spread: 0.5, pitchMedian: 0.5, velocity: 0.5,
                     noteCount: 4, pitchRange: 0.5, seed: 12345, ...o });

test('every mapped output lands inside its usable band', () => {
  for (let i = 0; i <= 20; i++) {
    const v = i / 20;
    const p = paramsFromFingerprint(fp({ volMean: v, volVar: v, pitchConfidence: v,
                                         centroid: v, spread: v, pitchMedian: v, velocity: v }));
    assert.ok(p.spread >= 0.42 && p.spread <= 0.82, `spread ${p.spread} left the fusion band`);
    assert.ok(p.taper >= 0.12 && p.taper <= 0.46, `taper ${p.taper} left the usable band`);
    assert.ok(p.warp >= 0 && p.warp <= 0.20, `warp ${p.warp} past the legibility limit`);
    assert.ok(p.order >= 2 && p.order <= 5);
    assert.ok(p.lobes >= 5 && p.lobes <= 13, `lobes ${p.lobes} outside the fed range`);
    assert.ok(p.sizeVar >= 0 && p.sizeVar <= 1);
    // Fusion below ~0.85 renders the join as a flat connector plank rather than
    // a fusion. It must never be mapped into that zone.
    assert.ok(p.fusion >= 0.94 && p.fusion <= 1.0, `fusion ${p.fusion} in the plank zone`);
    // Attraction high enough to span the canvas turns a bridge into a long
    // straight bar. Kept local.
    assert.ok(p.attraction >= 0.34 && p.attraction <= 0.72, `attraction ${p.attraction} too wide`);
    assert.ok(p.clusters >= 1 && p.clusters <= 3);
    assert.ok(p.separation >= 0.9 && p.separation <= 2.0);
  }
});

test('cluster count tracks distinct pitches and stays in range', () => {
  for (const n of [0, 1, 2, 3, 5, 7, 12, 99]) {
    const p = paramsFromFingerprint(fp({ noteCount: n }));
    assert.ok(p.clusters >= 1 && p.clusters <= 3, `noteCount ${n} gave ${p.clusters} clusters`);
  }
  assert.ok(paramsFromFingerprint(fp({ noteCount: 7 })).clusters
          > paramsFromFingerprint(fp({ noteCount: 1 })).clusters,
    'more distinct pitches should give more clusters');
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
  assert.strictEqual(MAPPINGS.length, 9);
  for (const [field, target, why] of MAPPINGS) {
    assert.ok(field && target && why && why.length > 20, `${field} lacks a reason`);
  }
  assert.ok(UNMAPPED.length >= 5);
  // noteCount and pitchRange moved from unmapped to mapped — they answer a
  // composition question, not a shape one. They must not be in both lists.
  for (const m of MAPPINGS) assert.ok(!UNMAPPED.includes(m[0]), `${m[0]} is in both lists`);
});
