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
globalThis.Path2D = class { moveTo(){} arc(){} bezierCurveTo(){} closePath(){} };
try {
  await import(new URL('../js/play.js', import.meta.url).href);
  console.log('WIRING OK — no throw');
  console.log('readout produced:\n' + nodes.readout.textContent);
  console.log('slider values set:',
    ['s_spread','s_fusion','s_attraction','s_handleRate','s_rA','s_rB']
      .map((k) => k + '=' + nodes[k].value).join('  '));
  console.log('labels set:',
    ['o_spread','o_fusion','o_attraction','o_handleRate','o_rA','o_rB']
      .map((k) => k + '=' + nodes[k].textContent).join('  '));
  console.log('error banner display:', JSON.stringify(nodes.err.style.display || '(unset)'));
} catch (e) {
  console.log('WIRING THREW:', e.message);
  process.exit(1);
}
