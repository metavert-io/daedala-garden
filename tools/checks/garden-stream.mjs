// The live stream: is it steady and sound over a minute, does it follow the spring's flow, and does a hand make waves?
//   node tools/checks/garden-stream.mjs          (BASE=http://127.0.0.1:5173 by default: npm run dev)
// Reads the solver's cells back from the page (window.__demo.stream.sim.readback()): the water in the stream (the pond's held
// cells left out), the fastest water, any NaN; then pokes the water in a pool below a cascade and measures the change round it;
// then halves the spring and measures the water again after 30 s.
import { chromium } from 'playwright';
const BASE = process.env.BASE ?? 'http://127.0.0.1:5173';
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 960, height: 540 } });
const errors = []; p.on('pageerror', e => errors.push(String(e).slice(0, 300)));
await p.goto(`${BASE}/?shot&cam=9.3,1.9,-7.6,6.6,0.4,-3.2`);
for (let i = 0; i < 240; i++) { if (await p.evaluate(() => window.__demo?.ready === true && !!window.__demo.stream?.sim).catch(() => false)) break; await p.waitForTimeout(1000); }
const read = () => p.evaluate(async () => {
  const s = window.__demo.stream.sim, r = await s.readback(), N = s.NN, dx = s.cell;
  let vol = 0, fast = 0, nan = 0, wet = 0;
  const pond = window.__demo.stream.pondMask;
  for (let i = 0; i < N; i++) { const h = r.h[i]; if (!Number.isFinite(h) || !Number.isFinite(r.hu[i])) { nan++; continue; } if (pond && pond[i]) continue; if (h > 0.002) { wet++; vol += h * dx * dx; fast = Math.max(fast, Math.hypot(r.hu[i], r.hv[i]) / Math.max(h, 0.01)); } }
  return { t: +window.__demo.clock.t.toFixed(1), litres: +(vol * 1000).toFixed(1), wetM2: +(wet * dx * dx).toFixed(2), fastest: +fast.toFixed(2), nan };
});
const out = { start: await read() };
await p.waitForTimeout(30000); out.after30 = await read();
await p.waitForTimeout(30000); out.after60 = await read();
// a hand in the pool below the second cascade: the water round it before and just after
out.poke = await p.evaluate(async () => {
  const st = window.__demo.stream, s = st.sim, at = [7.05, -4.35];
  const near = async () => { const r = await s.readback(), N = s.NN; let sum = 0, n = 0; for (let i = 0; i < N; i++) { const x = st.x0 + (i % s.NX + 0.5) * s.cell, z = st.z0 + (Math.floor(i / s.NX) + 0.5) * s.cell; const d = Math.hypot(x - at[0], z - at[1]); if (d > 0.12 && d < 0.3 && r.h[i] > 0.002) { sum += r.h[i]; n++; } } return n ? sum / n : 0; };
  const before = await near(); const hit = st.poke(at[0], at[1], 0.03, 0.06); await new Promise(r => setTimeout(r, 120)); const after = await near();
  return { hit, ringDepthBefore: +(before * 1000).toFixed(2), ringDepthAfter: +(after * 1000).toFixed(2) };
});
// half the spring for half a minute: the stream should carry less
await p.evaluate(() => { window.__demo.streamFlowOverride = 0.5; });
await p.waitForTimeout(30000); out.halfFlow30 = await read();
out.errors = errors;
console.log(JSON.stringify(out, null, 1));
await b.close();
