# metasound

Speak, sing, hum or whistle. The recording is analysed into a voice fingerprint,
and that fingerprint composes an abstract graphic form from rounded, connected
masses. Export it as SVG.

    npm start                       # python3 -m http.server 8090
    npm test                        # 16 tests, no browser needed

Then open <http://localhost:8090>, hit **Record voice**, make a noise, stop.

## Voice to form

Seven features drive the composition, and only seven. A fingerprint carries
sixteen fields; wiring all of them would make the result unreadable — you could
no longer tell which part of your voice caused which part of the design.

| feature | drives | why |
|---|---|---|
| `volMean` loudness | mass scale | loudness reads as weight |
| `volVar` dynamics | size variation | a varied delivery earns a dominant-and-accent hierarchy; a monotone one earns comparable masses |
| `pitchConfidence` | join flow | a sustained tone fuses broadly; breathy or consonant-heavy speech gives narrower necks |
| `centroid` brightness | taper | bright and sibilant grows teardrop tails; a dark hum stays round |
| `spread` timbre | warp | a complex timbre deforms lobes off-circle; a pure whistle keeps them round |
| `pitchMedian` | warp order | the one place frequency has a real visual analogue — how many undulations, not how deep |
| `velocity` onset rate | lobe count | the only genuinely countable feature, so the only one driving a count |
| `volMean` | attraction | how far apart two lobes still connect — left high, a bridge spans the canvas as a straight plank |
| `pitchConfidence` | fusion | pinned to 0.94–1.0: below about 0.85 the bridge attaches inside its own lobe and renders as a flat connector |
| `noteCount` distinct pitches | cluster count | a composition question rather than a shape one, and the only countable feature left |
| `pitchRange` | separation | spread in pitch reads as spread in space |

Chroma, note set, consonance, contour, attack slope and duration are
deliberately **unmapped** — the reasons are in `js/voice.js`. Harmonic content has
no natural shape meaning, and duration mapping to complexity would turn the
record button into a complexity slider.

**Voice sets the character; the seed sets the arrangement.** The fingerprint's
own seed makes one recording reproduce the same composition, and *New variation*
re-rolls the layout without touching a single mapped parameter — so several
compositions from one recording still read as the same voice. Every slider stays
editable afterwards.

## The geometry

`js/bridge-core.js` is canonical and has no dependencies. A bridge between two
lobes is a **cubic Bézier whose attachment points slide around each circle**
between the two circles' intersection angle (`spread` 0) and their common-tangent
angle (`spread` 1). At spread 1 the attachments lie *on* the tangent line, so any
handle is collinear with the chord and the sides go straight — which is why a
convex-hull bridge has flat sides. Below 1 the curve bows into a concave waist
while still leaving each circle tangentially, so no corner is expressible.

Two invariants have tests because both produced disqualifying output when absent:
**winding direction** (every ring is unioned by a nonzero fill, so opposite
winding cancels to a hole) and **no unseeded randomness in the generators** (a
stray `Math.random` would silently make compositions unreproducible while still
looking plausible).

Composition is by **role**: two to four comparable masses placed *adjacent* —
that adjacency is what makes the broad fusions and the void between them — then
smaller accents hung off them, with a minimum angular separation so the result
doesn't read as a paw. Accents size as a fraction of their host and their links
carry a high spread override, because a teardrop wants a smooth taper where a
mass-to-mass fusion wants a broad waist.

## Provenance

The audio layer in `js/audio/` is vendored from **soundform** — `features.js`
(pitch detection, chroma, spectral flux, fingerprint) and `engine.js` (mic
capture and per-frame analysis), unmodified apart from their imports. The
geometry is carried over from **lobeform**, whose git history this repo
preserves. Neither of those projects is modified by this one.

## Known limits

- Compositions have a compact, roughly circular footprint; sprawl is not modelled.
- Negative space is incidental rather than shaped.
- `polygon-clipping` throws on exactly-tangent input (fusion 1.0 at low spread).
  Display-only — the canvas uses a nonzero fill, not the clipper.
- Nothing is done with live audio yet; recording is capture-then-compose.
