// Measurement rig. Answers one question: does derived geometry follow a human
// drag closely enough to feel live?
//
//   UNION "lobeform composition"
//     ELLIPSE Lobe A      <- source, dragged with native Figma tools
//     ELLIPSE Lobe B      <- source
//     VECTOR  Bridge A-B  <- DERIVED, rewritten by this plugin

figma.showUI(__html__, { width: 340, height: 560 });

const TAU = Math.PI * 2;
const NS = 'lobeform';                       // shared plugin data namespace
const INK = { type: 'SOLID', color: { r: 0.08, g: 0.08, b: 0.08 } };

// getPluginData is unavailable in some host runtimes; shared data is portable.
const setRole = (n, v) => n.setSharedPluginData(NS, 'role', v);
const getRole = (n) => { try { return n.setSharedPluginData ? n.getSharedPluginData(NS, 'role') : ''; } catch (e) { return ''; } };

function arcCubics(pts, cx, cy, r, a0, a1, ccw) {
  let sweep = ccw ? a0 - a1 : a1 - a0;
  sweep = Math.abs(sweep) >= TAU - 1e-9 ? TAU : ((sweep % TAU) + TAU) % TAU;
  const n = Math.max(1, Math.ceil(sweep / (Math.PI / 2)));
  const step = (ccw ? -sweep : sweep) / n;
  const k = (4 / 3) * Math.tan(step / 4);
  let a = a0;
  for (let i = 0; i < n; i++) {
    const b = a + step;
    const x1 = cx + r * Math.cos(a), y1 = cy + r * Math.sin(a);
    const x2 = cx + r * Math.cos(b), y2 = cy + r * Math.sin(b);
    pts.push(['C', x1 - k * r * Math.sin(a), y1 + k * r * Math.cos(a),
                   x2 + k * r * Math.sin(b), y2 - k * r * Math.cos(b), x2, y2]);
    a = b;
  }
}

// Convex hull of two circles, built in ABSOLUTE coordinates then shifted so the
// path's own minimum sits at the origin.
//
// vectorPaths is local-space and Figma re-normalises it on assignment, moving
// x/y to compensate. Handing it pre-normalised data leaves nothing to
// compensate for, so the node position becomes ours to set explicitly.
function hullPath(x0, y0, r0, x1, y1, r1) {
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
  if (d < 1e-6 || d <= Math.abs(r0 - r1)) return null;
  const alpha = Math.atan2(dy, dx);
  const beta = Math.acos(Math.max(-1, Math.min(1, (r0 - r1) / d)));
  const a1 = alpha + beta, a2 = alpha - beta;
  const p = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const pts = [];
  pts.push(['M', ...p(x0, y0, r0, a1)]);
  pts.push(['L', ...p(x1, y1, r1, a1)]);
  arcCubics(pts, x1, y1, r1, a1, a2, true);
  pts.push(['L', ...p(x0, y0, r0, a2)]);
  arcCubics(pts, x0, y0, r0, a2, a1, true);

  let minX = Infinity, minY = Infinity;
  for (const s of pts) for (let i = 1; i < s.length; i += 2) {
    if (s[i] < minX) minX = s[i];
    if (s[i + 1] < minY) minY = s[i + 1];
  }
  const data = pts.map((s) => {
    let out = s[0];
    for (let i = 1; i < s.length; i += 2) out += ` ${s[i] - minX} ${s[i + 1] - minY}`;
    return out;
  }).join(' ') + ' Z';
  return { data, minX, minY };
}

const centre = (n) => ({ x: n.x + n.width / 2, y: n.y + n.height / 2, r: n.width / 2 });

let comp = null, lobeA = null, lobeB = null, bridge = null;
let CONNECT = 140;
let writeAt = 0, echoes = 0, echoLag = [];
let events = 0, sourceEvents = 0, derivedEvents = 0, last = 0, rebuilds = 0;
const gaps = [];
let t0 = Date.now();
let lastError = '';

function rebuild() {
  if (!lobeA || !lobeB || !bridge || lobeA.removed || bridge.removed) return null;
  try {
    const A = centre(lobeA), B = centre(lobeB);
    const gap = Math.hypot(B.x - A.x, B.y - A.y) - A.r - B.r;
    const hp = gap > CONNECT ? null : hullPath(A.x, A.y, A.r, B.x, B.y, B.r);
    writeAt = Date.now();
    if (hp) {
      bridge.vectorPaths = [{ windingRule: 'NONZERO', data: hp.data }];
      bridge.x = hp.minX;                    // set AFTER assignment, explicitly
      bridge.y = hp.minY;
      bridge.visible = true;
    } else {
      bridge.visible = false;
    }
    rebuilds++;
    return { gap: Math.round(gap), connected: !!hp, bx: Math.round(bridge.x), by: Math.round(bridge.y) };
  } catch (e) {
    lastError = String(e && e.message || e);
    return null;
  }
}

function build() {
  for (const n of figma.currentPage.children.slice()) {
    if (n.name === 'lobeform composition') n.remove();
  }
  const mk = (name, cx, cy, r) => {
    const e = figma.createEllipse();
    e.name = name; e.resize(r * 2, r * 2); e.x = cx - r; e.y = cy - r;
    e.fills = [INK]; setRole(e, 'source');
    return e;
  };
  lobeA = mk('Lobe A', 300, 400, 120);
  lobeB = mk('Lobe B', 640, 400, 80);        // starts CONNECTED: gap = 140
  bridge = figma.createVector();
  bridge.name = 'Bridge A-B'; bridge.fills = [INK]; bridge.strokes = [];
  setRole(bridge, 'derived');
  figma.currentPage.appendChild(bridge);

  comp = figma.union([lobeA, lobeB, bridge], figma.currentPage);
  comp.name = 'lobeform composition';
  comp.fills = [INK];                        // a boolean does NOT inherit child fills
  setRole(comp, 'composition');
  const r = rebuild();
  figma.currentPage.selection = [lobeA];
  figma.viewport.scrollAndZoomIntoView([comp]);
  return r;
}

function stats() {
  const g = gaps.slice(-60);
  const avg = g.length ? g.reduce((a, b) => a + b, 0) / g.length : 0;
  const el = echoLag.slice(-20);
  return {
    events, sourceEvents, derivedEvents, rebuilds,
    avgGapMs: Math.round(avg),
    minGapMs: g.length ? Math.min(...g) : 0,
    maxGapMs: g.length ? Math.max(...g) : 0,
    hz: avg ? +(1000 / avg).toFixed(1) : 0,
    echoes, echoLagMs: el.length ? Math.round(el.reduce((a, b) => a + b, 0) / el.length) : 0,
    connect: CONNECT, lastError,
  };
}

function onChange(ev) {
  const now = Date.now();
  events++;
  let touchedSource = false;
  for (const ch of ev.documentChanges) {
    const n = ch.node;
    let role = '';
    try { role = (n && !n.removed) ? getRole(n) : 'removed'; } catch (e) { role = '?'; }
    if (role === 'source') { touchedSource = true; sourceEvents++; }
    else if (role === 'derived') { derivedEvents++; if (writeAt) { echoes++; echoLag.push(now - writeAt); } }
  }
  if (last) gaps.push(now - last);
  last = now;
  const r = touchedSource ? rebuild() : null;
  figma.ui.postMessage({
    type: 'stat', ...stats(),
    gap: gaps[gaps.length - 1] || 0,
    dist: r ? r.gap : '-',
    state: r ? (r.connected ? 'CONNECTED' : 'disconnected') : '-',
    status: lastError ? 'ERROR: ' + lastError
          : touchedSource ? 'listening' : 'change on an untagged node',
  });
}

async function arm() {
  try {
    await figma.loadAllPagesAsync();         // required under dynamic-page access
    figma.on('documentchange', onChange);
    figma.ui.postMessage({ type: 'stat', ...stats(), status: 'armed - listening' });
  } catch (e) {
    figma.ui.postMessage({ type: 'stat', ...stats(), status: 'ARM FAILED: ' + (e && e.message) });
  }
}
arm();

figma.ui.onmessage = (m) => {
  try {
    if (m.type === 'build') {
      const r = build();
      figma.ui.postMessage({ type: 'stat', ...stats(), dist: r ? r.gap : '-',
        state: r ? (r.connected ? 'CONNECTED' : 'disconnected') : '-', status: 'built - now drag Lobe A' });
    }
    if (m.type === 'reset') {
      events = sourceEvents = derivedEvents = echoes = rebuilds = 0;
      gaps.length = 0; echoLag.length = 0; last = 0; t0 = Date.now(); lastError = '';
      figma.ui.postMessage({ type: 'stat', ...stats(), status: 'counters reset' });
    }
    if (m.type === 'connect') { CONNECT = m.value; const r = rebuild();
      figma.ui.postMessage({ type: 'stat', ...stats(), dist: r ? r.gap : '-',
        state: r ? (r.connected ? 'CONNECTED' : 'disconnected') : '-' }); }
  } catch (e) {
    figma.ui.postMessage({ type: 'stat', ...stats(), status: 'ERROR: ' + (e && e.message) });
  }
};
