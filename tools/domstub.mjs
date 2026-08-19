// Minimal DOM stub: enough to run play.js's wiring and catch a throw, which is
// the failure that left the old panel empty.
import { readFileSync } from 'fs';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const ids = [...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
const nodes = {};
const mk = (id) => ({
  id, value: '0', textContent: '', checked: false, style: {}, dataset: { m: 'auto' },
  classList: { toggle() {}, add() {}, remove() {} },
  addEventListener() {}, querySelectorAll: () => [mk('btn1'), mk('btn2'), mk('btn3')],
  getContext: () => ctx2d, setPointerCapture() {}, clientWidth: 900, clientHeight: 600,
  width: 900, height: 600, getBoundingClientRect: () => ({ width: 900, height: 600 }),
});
for (const id of ids) nodes[id] = mk(id);
const ctx2d = new Proxy({}, { get: (t, k) =>
  (k === 'canvas' ? nodes.cv : (...a) => undefined) });
globalThis.document = {
  getElementById: (id) => nodes[id] ?? null,
};
globalThis.devicePixelRatio = 2;
globalThis.addEventListener = () => {};
// navigator is getter-only in Node; define it rather than assign
Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: { getUserMedia: async () => ({}) }, clipboard: {} }, configurable: true });
globalThis.AudioContext = class { constructor() {} createAnalyser() { return {}; } };
globalThis.setInterval = () => 0;
globalThis.clearInterval = () => {};
globalThis.URL = globalThis.URL || class {};
globalThis.Path2D = class { moveTo(){} arc(){} bezierCurveTo(){} closePath(){} };
try {
  await import(new URL('../js/play.js', import.meta.url).href);
  console.log('WIRING OK — no throw');
  console.log('readout produced:\n' + nodes.readout.textContent);
  const SL = ['spread','fusion','attraction','handleRate','warp','order','phaseSpread'];
  console.log('sliders set:', SL.map((k) => k + '=' + nodes['s_' + k].value).join('  '));
  console.log('labels  set:', SL.map((k) => k + '=' + nodes['o_' + k].textContent).join('  '));
  console.log('link list html:', JSON.stringify(String(nodes.linklist.innerHTML).slice(0, 90)));
  console.log('selected readout:', nodes.o_sel.textContent, '/ radius', nodes.o_selR.textContent);
  console.log('link count label:', nodes.o_linkCount.textContent);
  console.log('error banner display:', JSON.stringify(nodes.err.style.display || '(unset)'));
} catch (e) {
  console.log('WIRING THREW:', e.message);
  process.exit(1);
}
