# lobeform

A geometry prototype. Name is a placeholder.

The eventual tool listens to someone speaking, singing, humming or whistling and
generates abstract graphic compositions of rounded, connected forms. **None of
the audio exists yet, deliberately.** Two questions come first: can circle-based
analytic geometry reproduce the target shape language, and can the construction
stay meaningfully editable in Figma rather than arriving as a dead outline?

## Run it

    npm start                       # python3 -m http.server 8090
    npm test                        # 8 tests, no browser needed

Then open <http://localhost:8090>.

Click empty space to add a lobe, click a lobe to select it, scroll over it to
resize, shift-click a second lobe to toggle a link, click a bridge to select that
link. Delete removes the selection. Every parameter is a live slider and nothing
is locked.

Export SVG (named parts or one merged path) or the construction JSON from the
panel. The JSON carries lobes, per-lobe warp, links and per-link overrides — the
construction, not the contour.

## The geometry

`js/bridge-core.js` is canonical and has no dependencies. Everything else
delegates to it: the browser playground, the SVG renderer, and the Figma plugin
via `tools/build-plugin.mjs`, which inlines it because Figma has no module
loader. A second copy of the maths is how the canvas and the vector output start
to disagree.

A bridge between two lobes is a **cubic Bézier whose attachment points slide
around each circle** between the two circles' intersection angle (`spread` 0) and
their common-tangent angle (`spread` 1). At spread 1 the attachments lie *on* the
tangent line, so any handle is collinear with the chord and the sides go straight
— which is why a convex-hull bridge has flat sides. Below 1 the collinearity
breaks and the curve bows into a concave waist while still leaving each circle
tangentially, so no corner is expressible anywhere on the outline.

Lobes can be warped by a low-order harmonic radius, per lobe. Warp amplitude 0
delegates to the unwarped path and produces byte-identical output — asserted in
the test suite.

**Winding direction is load-bearing.** Every ring is unioned by a nonzero fill,
so two overlapping rings of opposite winding cancel to a hole. That caused three
separate bugs before `test/winding.test.js` pinned it with a signed-area
assertion.

## Composition

Three randomisers, kept separate rather than merged so they can be compared:

- **chain** — bounded-turn random walk. Reads as a caterpillar: radii drawn
  independently average into a uniform tube however wide the range.
- **roles** — two to four comparable masses placed adjacent, which is what
  produces the broad fusions and the negative space between them, then smaller
  accents hung off them round-robin with angular separation.
- **scatter** — flat random placement.

Links are always **explicit** entries with `auto` / `forced` / `forbidden` per
pair. Auto-linking only seeds the graph from proximity; it is never the
connection rule, which is what lets two lobes sit close together and
deliberately not connect.

## Figma

`figma-proof/` is a **measurement rig, not an importer**. It exists to answer how
responsive derived geometry can be when edited through real Figma source nodes.

Measured: `documentchange` delivers at roughly 4–10 Hz during a real drag
(122 ms median), while geometry compute is 42 µs and a vector write 1.89 ms —
about 2.7% of the budget. The constraint is Figma's event cadence, not our code,
so live editing there is *responsive stepped*, never 60 fps.

Figma's SVG importer converts every shape to `VECTOR`, so an exported `<circle>`
does not arrive as a parametric ellipse. Only a plugin calling
`figma.createEllipse()` can produce one.

## Known limits

- Compositions have a compact, roughly circular footprint; the references sprawl.
- Accents are round bumps on necks rather than long tapering teardrops.
- Negative space is incidental rather than shaped.
- `polygon-clipping` throws on exactly-tangent input (fusion 1.0 at low spread).
  Display-only — the playground uses canvas fill, not the clipper.
- A subtractive flow terminating inside a mass creates a cusp where it crosses
  the silhouette. Unsolved.
