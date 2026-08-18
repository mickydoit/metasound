# lobeform — geometry prototype

Name is a placeholder. No audio, no application. Two questions only: can
circle-based analytic geometry reproduce the reference shape language, and can
the construction stay meaningfully editable in Figma?

## Browser playground

    python3 -m http.server 8090     # open localhost:8090

Drag lobes, scroll over one to resize. Sliders: attraction, spread (join flow),
fusion (breadth), handle rate. Debug toggles show source circles, attachment
points and bezier handles. Nothing is locked.

## Renders

    node tools/ab.mjs bezier 0.6    # six fixtures -> out/*.svg
    node tools/sheet.mjs teardrop

## Figma rig

    node tools/build-plugin.mjs     # inlines js/bridge-core.js into the plugin

Then import `figma-proof/manifest.json` as a development plugin.

## Where the geometry lives

`js/bridge-core.js` is canonical and has no dependencies. The browser imports
it, the SVG renderer imports it, and the build step inlines it into the Figma
plugin — Figma has no module loader, so this is the honest alternative to a
second copy of the maths.
