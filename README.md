# lobeform — geometry prototype

Name is a placeholder. No audio, no UI polish, no application. This exists to
answer one question: can circle-based analytic geometry reproduce the reference
shape language while staying editable?

    python3 -m http.server 8090     # then open localhost:8090
    node tools/render.mjs           # every fixture to out/*.svg
    node tools/compare.mjs "pair: equal" 1

Drag lobes. Scroll over a lobe to resize. All parameters are live sliders and
nothing is locked.
