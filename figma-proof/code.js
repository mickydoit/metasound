// Measurement rig. Not a product — this exists to answer one question:
// does derived geometry follow a human drag closely enough to feel live?
//
// Structure it builds (their target hierarchy):
//   UNION "lobeform composition"
//     ELLIPSE  Lobe A      <- real Figma ellipse, dragged with native tools
//     ELLIPSE  Lobe B      <- real Figma ellipse
//     VECTOR   Bridge A-B  <- DERIVED, rewritten by this plugin
//
// Every node carries pluginData role=source|derived so user edits can be told
// apart from our own writes.

figma.showUI(__html__, { width: 340, height: 460 });

const TAU = Math.PI * 2;
const R = 'role', ID = 'lobeId';

// ── arc -> cubic. Figma's vectorPaths does not accept SVG 'A' commands, so
// every circular arc is emitted as <=90 degree cubic segments. Error at 90
// degrees is about 2.7e-4 of the radius: invisible, and still driven by the
// analytic circle rather than by a sampled polyline.
function arcCubics(cx, cy, r, a0, a1, ccw) {
  let sweep = ccw ? a0 - a1 : a1 - a0;
  sweep = ((sweep % TAU) + TAU) % TAU;
  const n = Math.max(1, Math.ceil(sweep / (Math.PI / 2)));
  const step = (ccw ? -sweep : sweep) / n;
  const k = (4 / 3) * Math.tan(step / 4);
  let out = '', a = a0;
  for (let i = 0; i < n; i++) {
    const b = a + step;
    const [x1, y1] = [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    const [x2, y2] = [cx + r * Math.cos(b), cy + r * Math.sin(b)];
    out += `C ${x1 - k * r * Math.sin(a)} ${y1 + k * r * Math.cos(a)} `
         + `${x2 + k * r * Math.sin(b)} ${y2 - k * r * Math.cos(b)} ${x2} ${y2} `;
    a = b;
  }
  return out;
}

// Convex hull of two circles: two arcs joined by their outer common tangents.
function hullPathData(x0, y0, r0, x1, y1, r1) {
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
  if (d < 1e-6 || d <= Math.abs(r0 - r1)) return null;   // contained
  const alpha = Math.atan2(dy, dx);
  const beta = Math.acos(Math.max(-1, Math.min(1, (r0 - r1) / d)));
  const a1 = alpha + beta, a2 = alpha - beta;
  const p = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const [sx, sy] = p(x0, y0, r0, a1);
  let dd = `M ${sx} ${sy} `;
  dd += `L ${p(x1, y1, r1, a1).join(' ')} `;
  dd += arcCubics(x1, y1, r1, a1, a2, true);
  dd += `L ${p(x0, y0, r0, a2).join(' ')} `;
  dd += arcCubics(x0, y0, r0, a2, a1, true);
  return dd + 'Z';
}

const centre = (n) => ({ x: n.x + n.width / 2, y: n.y + n.height / 2, r: n.width / 2 });

let comp = null, lobeA = null, lobeB = null, bridge = null;

async function build() {
  for (const n of figma.currentPage.children.slice()) {
    const role = n.getPluginData(R);
    if (role === 'composition' || n.name === 'lobeform composition') n.remove();
  }
  const mk = (name, cx, cy, r) => {
    const e = figma.createEllipse();
    e.name = name;
    e.resize(r * 2, r * 2);
    e.x = cx - r; e.y = cy - r;
    e.fills = [{ type: 'SOLID', color: { r: 0.08, g: 0.08, b: 0.08 } }];
    e.setPluginData(R, 'source'); e.setPluginData(ID, name);
    return e;
  };
  lobeA = mk('Lobe A', 300, 400, 120);
  lobeB = mk('Lobe B', 700, 400, 80);
  bridge = figma.createVector();
  bridge.name = 'Bridge A-B';
  bridge.setPluginData(R, 'derived');
  bridge.fills = [{ type: 'SOLID', color: { r: 0.08, g: 0.08, b: 0.08 } }];
  figma.currentPage.appendChild(bridge);

  comp = figma.union([lobeA, lobeB, bridge], figma.currentPage);
  comp.name = 'lobeform composition';
  comp.setPluginData(R, 'composition');
  await rebuild();
  figma.currentPage.selection = [lobeA];
  figma.viewport.scrollAndZoomIntoView([comp]);
}

// ── recursion guard. Writing the derived vector itself emits documentchange;
// without a guard the handler re-enters forever. We measure the echo rather
// than only suppressing it, because its latency is part of the answer.
let writing = false, writeAt = 0, echoes = 0, echoLag = [];

async function rebuild() {
  if (!lobeA || !lobeB || !bridge) return;
  const A = centre(lobeA), B = centre(lobeB);
  const d = Math.hypot(B.x - A.x, B.y - A.y) - A.r - B.r;
  const data = d > CONNECT ? null : hullPathData(A.x, A.y, A.r, B.x, B.y, B.r);
  writing = true; writeAt = Date.now();
  if (data) {
    // vectorPaths is in the node's LOCAL space. After assignment Figma
    // re-normalises the vertices to the node origin and shifts x/y to
    // compensate, so writing absolute page coordinates into a node that is
    // already offset adds that offset to itself and compounds on every
    // rebuild. Zeroing the origin first makes the normalisation land the
    // node exactly at the path's own minimum.
    bridge.x = 0; bridge.y = 0;
    bridge.vectorPaths = [{ windingRule: 'NONZERO', data }];
    bridge.visible = true;
  } else {
    bridge.visible = false;          // empty path data can throw; hide instead
  }
  writing = false;
  return d;
}

let CONNECT = 140;

// ── instrumentation ──────────────────────────────────────────────────
let events = 0, sourceEvents = 0, derivedEvents = 0, last = 0;
const gaps = [];
let t0 = Date.now();

async function arm() {
  try {
    // Required under dynamic-page access, and the reason the listener never
    // registered before. Without it figma.on('documentchange') throws.
    await figma.loadAllPagesAsync();
    figma.on('documentchange', onChange);
    figma.ui.postMessage({ type: 'status', status: 'listening' });
  } catch (e) {
    figma.ui.postMessage({ type: 'status', status: 'FAILED: ' + (e && e.message) });
  }
}
arm();

async function onChange(ev) {
  const now = Date.now();
  events++;
  let touchedSource = false;
  for (const ch of ev.documentChanges) {
    const node = ch.node;
    let role = '';
    try { role = node && node.removed ? 'removed' : node.getPluginData(R); } catch (e) { role = '?'; }
    if (role === 'source') { touchedSource = true; sourceEvents++; }
    else if (role === 'derived') {
      derivedEvents++;
      if (writeAt) { echoes++; echoLag.push(now - writeAt); }
    }
  }
  if (last) gaps.push(now - last);
  last = now;
  // Post on EVERY event, not only when a tagged source moved. The old form
  // meant an untagged node left the panel frozen at zero with no explanation,
  // which is exactly how a dead listener and a working one looked identical.
  let d = null;
  if (touchedSource && !writing) d = await rebuild();
  figma.ui.postMessage({
    type: 'stat', ...stats(),
    gap: gaps[gaps.length - 1] || 0,
    dist: d === null ? '-' : Math.round(d),
    status: touchedSource ? 'listening' : 'change on an UNTAGGED node - not ours',
  });
}

function stats() {
  const g = gaps.slice(-60);
  const avg = g.length ? g.reduce((a, b) => a + b, 0) / g.length : 0;
  const el = echoLag.slice(-20);
  return {
    events, sourceEvents, derivedEvents,
    avgGapMs: Math.round(avg),
    minGapMs: g.length ? Math.min(...g) : 0,
    maxGapMs: g.length ? Math.max(...g) : 0,
    hz: avg ? +(1000 / avg).toFixed(1) : 0,
    echoes,
    echoLagMs: el.length ? Math.round(el.reduce((a, b) => a + b, 0) / el.length) : 0,
    elapsedS: Math.round((Date.now() - t0) / 1000),
  };
}

figma.ui.onmessage = async (m) => {
  if (m.type === 'build') { await build(); figma.ui.postMessage({ type: 'built' }); }
  if (m.type === 'reset') { events = sourceEvents = derivedEvents = echoes = 0; gaps.length = 0; echoLag.length = 0; last = 0; t0 = Date.now(); }
  if (m.type === 'connect') { CONNECT = m.value; await rebuild(); }
  if (m.type === 'report') figma.ui.postMessage({ type: 'report', ...stats() });
};
