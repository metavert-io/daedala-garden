// Frame cost of the garden, view by view: the frame cap off (1600 x 900, pixel ratio 1), the page warmed up, each view's
// mean frame time over `SECS` seconds (the slowest 5 % of frames left out); the best of `TURNS` turns per view counts (load
// from other work on the machine only ever adds, so the quietest turn is the truest).
//   node tools/perf.mjs            BASE=http://127.0.0.1:4173 (npm run build && npm run preview) SECS=4 TURNS=3
import { chromium } from 'playwright';
import { VIEWS } from './views.mjs';

const BASE = process.env.BASE ?? 'http://127.0.0.1:4173', SECS = +(process.env.SECS ?? 4), TURNS = +(process.env.TURNS ?? 3);
const views = VIEWS.slice(0, 7).concat(VIEWS.filter(v => v.id === 'fall-close'));
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const open = async base => {
  const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
  await p.goto(`${base}/?shot&pr=1&cam=${views[0].cam.join(',')}`);
  for (let i = 0; i < 180; i++) { if (await p.evaluate(() => window.__demo?.ready === true).catch(() => false)) break; await p.waitForTimeout(1000); }
  await p.waitForTimeout(6000);
  return p;
};
const ms = async (p, v) => {
  await p.evaluate(c => window.__demo.walker.set(new window.__demo.camera.position.constructor(c[0], c[1], c[2]), new window.__demo.camera.position.constructor(c[3], c[4], c[5])), v.cam);
  await p.waitForTimeout(1500);
  return p.evaluate(secs => new Promise(res => { const t = []; let last = performance.now(); const end = last + secs * 1000;
    const f = () => { const now = performance.now(); t.push(now - last); last = now; if (now < end) requestAnimationFrame(f); else { t.sort((a, b) => a - b); const k = t.slice(0, Math.floor(t.length * 0.95)); res(k.reduce((a, x) => a + x, 0) / k.length); } };
    requestAnimationFrame(f); }), SECS);
};
const best = Object.fromEntries(views.map(v => [v.id, Infinity]));
for (let t = 0; t < TURNS; t++) {
  const p = await open(BASE);
  for (const v of views) best[v.id] = Math.min(best[v.id], await ms(p, v));
  await p.close();
  console.log(`turn ${t + 1} done`);
}
const rows = views.map(v => ({ view: v.name, ms: +best[v.id].toFixed(2) }));
for (const r of rows) console.log(`${r.view.padEnd(24)} ${r.ms} ms (${(1000 / r.ms).toFixed(0)} fps)`);
console.log(JSON.stringify(rows));
await b.close();
