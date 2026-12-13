// Watch the heron walk and measure its feet, frame by frame, from the page's own probe (heron.probe()):
//   node tools/heron-check.mjs [url] [seconds] [shot.png]
// Default url: the dev server's page with ?herontest=2 (restless: it walks and strikes without the long waits) near the west shallows.
// Prints: steps and strikes taken; per foot, how far a planted foot drifts while it stays planted (it should not move at all),
// how far its sole is from the bed while planted and how far its toe tips are; the highest over-stretch of a leg; and how high
// a swinging foot is carried over the water at the top of its swing. Exit 1 if a planted foot drifts more than 2 mm.
import { chromium } from 'playwright';
const url = process.argv[2] || 'http://127.0.0.1:5173/?shot&season=summer&hour=11&herontest=2&heronat=-4.5,0.5&cam=-2.6,1.5,3.2,-4.5,0.4,0.5';
const seconds = +(process.argv[3] ?? 40), shot = process.argv[4];
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', e => { const m = String(e); if (!/Invalid typed array length: 1020/.test(m)) console.log('[pageerror]', m.slice(0, 400)); });
await p.goto(url);
await p.waitForFunction(() => window.__demo?.ready && window.__demo?.heron, null, { timeout: 120000 });
await p.evaluate(secs => new Promise(done => {
  const H = window.__demo.heron, rec = (window.__rec = []), t0 = performance.now();
  const f = () => { const q = H.probe(); rec.push({ t: q.t, mode: q.mode, stretch: q.stretch, events: { ...q.events }, nan: q.nan, feet: q.feet.map(x => ({ planted: x.planted, sole: x.sole, bed: x.bed, toes: x.toes, hold: x.hold, ok: x.ok, depth: x.depth })) });
    if (performance.now() - t0 < secs * 1000) requestAnimationFrame(f); else done(); };
  requestAnimationFrame(f);
}), seconds);
const rec = await p.evaluate(() => window.__rec);
if (shot) await p.screenshot({ path: shot });
await b.close();

const d3 = (a, c) => Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]);
const out = { frames: rec.length, seconds, events: rec.at(-1).events, modes: {}, steps: 0, strikes: 0, nan: rec.some(r => r.nan), stretch: 0, feet: [] };
for (const r of rec) out.modes[r.mode] = (out.modes[r.mode] ?? 0) + 1;
out.steps = rec.at(-1).events.steps - rec[0].events.steps; out.strikes = rec.at(-1).events.strikes - rec[0].events.strikes;
out.stretch = Math.max(...rec.map(r => r.stretch ?? 0));
for (let i = 0; i < 2; i++) {
  let drift = 0, soleGap = 0, toeGap = 0, plantedFrames = 0, runs = 0, start = null, apex = [], top = -9, inSwing = false, notOk = 0;
  for (const r of rec) {
    const f = r.feet[i]; if (!['stand', 'walk', 'stalk', 'settle'].includes(r.mode)) { start = null; continue; }
    if (f.planted) {
      if (!start) { start = f.sole; runs++; }
      drift = Math.max(drift, d3(f.sole, start)); plantedFrames++;
      soleGap = Math.max(soleGap, Math.abs(f.sole[1] - f.bed)); toeGap = Math.max(toeGap, ...f.toes.map(Math.abs)); if (!f.ok) notOk++;
      if (inSwing) { apex.push(top); inSwing = false; top = -9; }
    } else { start = null; inSwing = true; top = Math.max(top, f.sole[1]); }
  }
  out.feet.push({ plantedRuns: runs, plantedFrames, driftMm: +(drift * 1000).toFixed(2), soleToBedMm: +(soleGap * 1000).toFixed(1), toeTipsToBedMm: +(toeGap * 1000).toFixed(1),
    swingApexOverWaterMm: apex.length ? [+(Math.min(...apex) * 1000).toFixed(0), +(Math.max(...apex) * 1000).toFixed(0)] : null, plantedOffFoothold: notOk });
}
console.log(JSON.stringify(out, null, 1));
process.exit(out.feet.some(f => f.driftMm > 2) || out.nan ? 1 : 0);
