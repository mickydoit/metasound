// ── measurement rig ──────────────────────────────────────────────────
// bridgeSegments() and segsToPath() are inlined above by tools/build-plugin.mjs
// from js/bridge-core.js. Do not edit them here.

figma.showUI(__html__, { width: 360, height: 720 });

const NS = 'lobeform';
const INK = { type: 'SOLID', color: { r: 0.08, g: 0.08, b: 0.08 } };
const BURST_MS = 400;          // gaps under this count as active dragging

let lobeA = null, lobeB = null, bridge = null, comp = null;
let CONNECT = 260, SPREAD = 0.6, FUSION = 1.0;

// counters, named for what they actually count
let cbBatches = 0, mutRecords = 0, srcRecords = 0, drvRecords = 0;
let rebuildsFromDrag = 0, rebuildsFromParam = 0, rebuildsRun = 0, rebuildsCoalesced = 0;
let dragRequests = 0;
let echoRecords = 0, echoOnlyBatches = 0, echoesCausedRebuild = 0;
let lastCb = 0, longestIdle = 0;
const burstGaps = [], geomMs = [], writeMs = [];
let lastWriteAt = 0;            // echoes pair against the LATEST write, not a queue
const echoLags = [];
let writeSeq = 0, lastError = '', state = '-', liveGap = 0, liveNeck = 0;

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
function pct(a, p) {
  if (!a.length) return 0;
  const s = a.slice().sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))];
}
const centre = (n) => ({ x: n.x + n.width / 2, y: n.y + n.height / 2, r: n.width / 2 });
const role = (n) => { try { return n.getSharedPluginData(NS, 'role'); } catch (e) { return ''; } };

// Updates ONLY the existing bridge vector. No node creation, no removal, no
// boolean restructuring, no metadata writes - the tree stays stable so the
// only mutation Figma sees per drag frame is one vectorPaths assignment.
function rebuild() {
  if (!lobeA || !lobeB || !bridge || lobeA.removed || bridge.removed) return;
  try {
    const t0 = Date.now();
    const A = centre(lobeA), B = centre(lobeB);
    const r = bridgeSegments(A.x, A.y, A.r * FUSION, B.x, B.y, B.r * FUSION, { spread: SPREAD });
    const connected = !!r && r.gap <= CONNECT;
    const path = connected ? segsToPath(r.segs, true) : null;
    const t1 = Date.now();

    if (path) {
      bridge.vectorPaths = [{ windingRule: 'NONZERO', data: path.data }];
      bridge.x = path.minX;
      bridge.y = path.minY;
      if (!bridge.visible) bridge.visible = true;
    } else if (bridge.visible) {
      bridge.visible = false;
    }
    const t2 = Date.now();

    geomMs.push(t1 - t0);
    writeMs.push(t2 - t1);
    if (geomMs.length > 200) { geomMs.shift(); writeMs.shift(); }
    lastWriteAt = t2; writeSeq++;

    liveGap = r ? Math.round(r.gap) : 0;
    liveNeck = r ? Math.round(r.neck) : 0;
    state = connected ? 'CONNECTED' : 'disconnected';
    rebuildsRun++;
  } catch (e) { lastError = String((e && e.message) || e); }
}

function onChange(ev) {
  const now = Date.now();
  cbBatches++;
  let src = 0, drv = 0;
  for (const ch of ev.documentChanges) {
    mutRecords++;
    const n = ch.node;
    let r = '';
    try { r = (n && !n.removed) ? role(n) : 'removed'; } catch (e) { r = '?'; }
    if (r === 'source') { src++; srcRecords++; }
    else if (r === 'derived') {
      drv++; drvRecords++; echoRecords++;
      if (lastWriteAt) echoLags.push(now - lastWriteAt);
      if (echoLags.length > 40) echoLags.shift();
    }
  }
  if (lastCb) {
    const g = now - lastCb;
    if (g <= BURST_MS) burstGaps.push(g); else if (g > longestIdle) longestIdle = g;
    if (burstGaps.length > 300) burstGaps.shift();
  }
  lastCb = now;

  // ONE-DIRECTIONAL. A callback carrying only derived records is a plugin echo
  // and is dropped outright - it never schedules geometry work.
  if (src > 0) {
    dragRequests++;
    if (src > 1) rebuildsCoalesced += src - 1;   // many records, one rebuild
    rebuildsFromDrag++;
    rebuild();
  } else if (drv > 0) {
    echoOnlyBatches++;
  }
  post();
}

function benchGeometry(iters) {
  const A = centre(lobeA), B = centre(lobeB);
  const t = Date.now();
  for (let i = 0; i < iters; i++) {
    const r = bridgeSegments(A.x, A.y, A.r, B.x + (i % 3), B.y, B.r, { spread: SPREAD });
    if (r) segsToPath(r.segs, true);
  }
  return ((Date.now() - t) * 1000) / iters;      // microseconds per call
}
function benchWrite(iters) {
  const A = centre(lobeA), B = centre(lobeB);
  const t = Date.now();
  for (let i = 0; i < iters; i++) {
    const r = bridgeSegments(A.x, A.y, A.r, B.x + (i % 3), B.y, B.r, { spread: SPREAD });
    const p = segsToPath(r.segs, true);
    bridge.vectorPaths = [{ windingRule: 'NONZERO', data: p.data }];
  }
  return (Date.now() - t) / iters;               // ms per write
}

function post(extra) {
  const bm = mean(burstGaps);
  figma.ui.postMessage(Object.assign({
    type: 'stat',
    cbBatches, mutRecords, srcRecords, drvRecords,
    burstMedian: Math.round(pct(burstGaps, 0.5)),
    burstP90: Math.round(pct(burstGaps, 0.9)),
    burstP95: Math.round(pct(burstGaps, 0.95)),
    burstMin: burstGaps.length ? Math.min.apply(null, burstGaps) : 0,
    burstHz: bm ? +(1000 / bm).toFixed(1) : 0,
    longestIdle,
    dragRequests, rebuildsFromDrag, rebuildsFromParam, rebuildsRun, rebuildsCoalesced,
    geomMean: +mean(geomMs).toFixed(2),
    writeMean: +mean(writeMs).toFixed(2),
    totalMean: +(mean(geomMs) + mean(writeMs)).toFixed(2),
    echoRecords, echoOnlyBatches, echoesCausedRebuild,
    echoLagMean: Math.round(mean(echoLags)),
    liveGap, connect: CONNECT, fusion: FUSION, spread: SPREAD, neck: liveNeck, state, stressHz,
    err: lastError,
  }, extra || {}));
}

function build() {
  for (const n of figma.currentPage.children.slice()) {
    if (n.name === 'lobeform composition') n.remove();
  }
  const mk = (name, cx, cy, r) => {
    const e = figma.createEllipse();
    e.name = name; e.resize(r * 2, r * 2); e.x = cx - r; e.y = cy - r;
    e.fills = [INK]; e.setSharedPluginData(NS, 'role', 'source');
    return e;
  };
  lobeA = mk('Lobe A', 300, 400, 120);
  lobeB = mk('Lobe B', 660, 400, 80);
  bridge = figma.createVector();
  bridge.name = 'Bridge A-B'; bridge.fills = [INK]; bridge.strokes = [];
  bridge.setSharedPluginData(NS, 'role', 'derived');
  figma.currentPage.appendChild(bridge);
  comp = figma.union([lobeA, lobeB, bridge], figma.currentPage);
  comp.name = 'lobeform composition';
  comp.fills = [INK];
  comp.setSharedPluginData(NS, 'role', 'composition');
  rebuild();
  figma.currentPage.selection = [lobeA];
  figma.viewport.scrollAndZoomIntoView([comp]);
}

async function arm() {
  try {
    await figma.loadAllPagesAsync();
    figma.on('documentchange', onChange);
    post({ status: 'armed - listening' });
  } catch (e) {
    post({ status: 'ARM FAILED: ' + ((e && e.message) || e) });
  }
}
arm();

let stressTimer = null, stressWrites = 0, stressStart = 0, stressHz = 0;
function stress(ms) {
  if (stressTimer) return;
  stressWrites = 0; stressStart = Date.now();
  stressTimer = setInterval(() => {
    const A = centre(lobeA), B = centre(lobeB);
    const t = (Date.now() - stressStart) / 400;
    const r = bridgeSegments(A.x, A.y, A.r * FUSION,
                             B.x + Math.sin(t) * 40, B.y, B.r * FUSION, { spread: SPREAD });
    if (r) {
      const p = segsToPath(r.segs, true);
      bridge.vectorPaths = [{ windingRule: 'NONZERO', data: p.data }];
      bridge.x = p.minX; bridge.y = p.minY;
    }
    stressWrites++;
    if (Date.now() - stressStart >= ms) {
      clearInterval(stressTimer); stressTimer = null;
      stressHz = +(stressWrites / ((Date.now() - stressStart) / 1000)).toFixed(1);
      post({ status: 'stress done - ' + stressHz + ' Hz achieved', stressHz, stressWrites });
    }
  }, 16);                                    // ask for 60 Hz, report what lands
}

figma.ui.onmessage = (m) => {
  try {
    if (m.type === 'build') { build(); post({ status: 'built - drag Lobe A' }); }
    if (m.type === 'reset') {
      cbBatches = mutRecords = srcRecords = drvRecords = 0;
      dragRequests = rebuildsFromDrag = rebuildsFromParam = rebuildsRun = rebuildsCoalesced = 0;
      echoRecords = echoOnlyBatches = echoesCausedRebuild = 0;
      burstGaps.length = geomMs.length = writeMs.length = echoLags.length = 0;
      lastWriteAt = 0; lastCb = 0; longestIdle = 0; lastError = '';
      post({ status: 'counters reset - now drag' });
    }
    if (m.type === 'param') {
      rebuildsFromParam++;
      if (m.key === 'connect') CONNECT = m.value;
      if (m.key === 'spread') SPREAD = m.value;
      if (m.key === 'fusion') FUSION = m.value;
      rebuild(); post();
    }
    if (m.type === 'stress') { stress(3000); post({ status: 'stress running 3s - watch the canvas' }); }
    if (m.type === 'bench') {
      const g = benchGeometry(2000), w = benchWrite(200);
      post({ status: 'bench done', benchGeomUs: +g.toFixed(1), benchWriteMs: +w.toFixed(2) });
    }
  } catch (e) { post({ status: 'ERROR: ' + ((e && e.message) || e) }); }
};
