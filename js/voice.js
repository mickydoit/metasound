// Voice → composition parameters.
//
// The mappings are DELIBERATELY few. A fingerprint carries sixteen fields and
// wiring all of them to a visual parameter would make the relationship
// unreadable — you could no longer tell which part of your voice caused which
// part of the design. Each mapping below has a stated reason; the unused fields
// are listed at the bottom with why they are unused.
//
// The voice determines the CHARACTER. A separate variation index re-rolls the
// arrangement without changing the character, so one recording can yield several
// compositions that still read as the same voice.

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

// Deterministic PRNG. The fingerprint's own seed makes the same recording
// produce the same composition; `variation` shifts it without touching the
// mapped character.
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const MAPPINGS = [
  ['volMean', 'mass scale', 'Loudness reads as weight. The most direct mapping there is.'],
  ['volVar', 'size variation', 'A varied delivery earns a dominant-and-accent hierarchy; a monotone one earns comparable masses.'],
  ['pitchConfidence', 'spread (join flow)', 'A sustained tone fuses broadly; breathy or consonant-heavy speech gives narrower necks.'],
  ['centroid', 'taper', 'Bright and sibilant grows teardrop tails; a dark hum stays round.'],
  ['spread', 'warp amount', 'A complex timbre deforms the lobes off-circle; a pure whistle keeps them circular.'],
  ['pitchMedian', 'warp order', 'The one place frequency has a real visual analogue — pitch sets how many undulations, not their depth.'],
  ['velocity', 'lobe count', 'Onset rate is the only feature that is genuinely countable rather than a gradient, so it is the only one driving a count.'],
  ['noteCount', 'clusters', 'Distinct pitches used. A composition question rather than a shape one, and the only countable feature left after velocity.'],
  ['pitchRange', 'separation', 'Spread in pitch reads as spread in space — a wide range pushes the clusters apart, a narrow one keeps them close.'],
];

export function paramsFromFingerprint(fp) {
  const f = (k, d) => clamp01(Number.isFinite(fp[k]) ? fp[k] : d);
  const volMean = f('volMean', 0.4), volVar = f('volVar', 0.4);
  const conf = f('pitchConfidence', 0.5), centroid = f('centroid', 0.4);
  const spec = f('spread', 0.3), pitch = f('pitchMedian', 0.4);
  const velocity = f('velocity', 0.4);
  const noteCount = Number.isFinite(fp.noteCount) ? fp.noteCount : 3;
  const pitchRange = f('pitchRange', 0.4);

  return {
    // Mass scale is a multiplier on the generator's base radius, not an absolute
    // size — the composition is refitted to the canvas afterwards, so this
    // changes the ratio of mass to gap rather than the zoom.
    massScale: lerp(0.78, 1.22, volMean),
    sizeVar: clamp01(lerp(0.15, 0.95, volVar)),
    // Kept inside the band that actually reads as fusion; below about 0.35 the
    // join becomes a visible connector rather than a fused mass.
    spread: lerp(0.42, 0.82, conf),
    // 0.2–0.45 is the usable taper band. Above it accents thin into wedges and
    // some are absorbed by their host.
    taper: lerp(0.12, 0.46, centroid),
    // Well under the convex cap at low order so lobes stay legible as circles.
    warp: lerp(0, 0.20, spec),
    order: Math.round(lerp(2, 5, pitch)),
    // Range raised: clusters need feeding, and at four lobes a two-cluster
    // composition starves both halves.
    lobes: Math.round(lerp(5, 13, velocity)),

    // Fusion is NOT voice-mapped across its full range, and that was a real bug:
    // below about 0.85 the bridge attaches to a circle well inside its own
    // radius and the join renders as a flat connector plank rather than a
    // fusion. It is pinned to the top of the range where it reads correctly.
    fusion: lerp(0.94, 1.0, conf),

    // Also previously unmapped, also a bug. Attraction decides how far apart two
    // lobes still connect; left high, a lobe links across half the canvas and the
    // bridge becomes a long straight plank. Kept modest so joins stay local.
    attraction: lerp(0.34, 0.72, volMean),

    // Composition, not shape: how many separate groups and how far apart.
    clusters: Math.max(1, Math.min(3, Math.round(noteCount / 2.2))),
    separation: lerp(0.9, 2.0, pitchRange),

    seed: (fp.seed ?? 1) >>> 0,
  };
}

// Deliberately unmapped, and why:
//
//   chroma, noteSet, consonance, majorLeaning
//       Harmonic content has no natural SHAPE meaning. Forcing it in would be
//       the arbitrary wiring the brief rules out. If these ever earn a place it
//       is in colour, not geometry. noteCount and pitchRange were moved OUT of
//       this list because they answer a composition question — how many groups,
//       how far apart — rather than a shape one, which is defensible where
//       "what curvature should a lobe have" is not.
//   contour
//       Would need the composition to have a reading order to express a rise
//       or fall. A still graphic has none.
//   attackSlope
//       Almost collinear with velocity in practice; two features driving one
//       axis makes both harder to read.
//   durationSec
//       Holding the button longer should not silently mean a more complex
//       design, or the record button becomes a complexity slider.
export const UNMAPPED = ['chroma', 'noteSet', 'consonance', 'majorLeaning',
                         'contour', 'attackSlope'];
