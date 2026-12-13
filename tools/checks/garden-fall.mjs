// The waterfall, measured: what becomes of the water that leaves the lip, whether any of it is inside stone or under the
// pool, where it lands (against the stream solve's own estimate), whether the stone is wet where it should be, whether a
// click parts it, whether rain swells it and winter hangs ice on it, and what it costs per frame.
//   node tools/checks/garden-fall.mjs            (BASE=http://127.0.0.1:5173 by default: npm run dev)
import { chromium } from 'playwright';
const BASE = process.env.BASE || 'http://127.0.0.1:5173';      // where the page is served (npm run dev)
const Q = '/?shot&drift=0&hour=11&season=autumn&cam=8.9,1.85,-7.2,10.1,1.75,-9.25';
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const stub = p => p.route('**/@vite/client', r => r.fulfill({ contentType: 'application/javascript', body: 'export const createHotContext = () => ({ accept() {}, on() {}, dispose() {}, prune() {}, invalidate() {} }); export const updateStyle = () => {}; export const removeStyle = () => {}; export const injectQuery = u => u;' }));
const p = await b.newPage({ viewport: { width: 1600, height: 900 } }); await stub(p);
const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200))); p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.goto(BASE + Q); await p.waitForFunction('window.__demo && window.__demo.ready && window.__demo.fall && window.__demo.fall.mesh', null, { timeout: 90000 }); await p.waitForTimeout(8000);

// ---- what becomes of the water; is any of it where it cannot be
const m = await p.evaluate(async () => {
  const D = window.__demo, F = D.fall, r = await F.readback(), P = r.P, V = r.V, n = P.length / 4, out = { counts: r.counts, alive: 0, kinds: [0, 0, 0], inStone: 0, deepest: 0, under: 0, land: [0, 0, 0], ages: [], wide: {} };
  const rows = { 2.1: [], 1.9: [], 1.7: [], 1.5: [] };
  for (let i = 0; i < n; i++) {
    const age = P[4 * i + 3]; if (age < 0) continue; out.alive++;
    const x = P[4 * i], y = P[4 * i + 1], z = P[4 * i + 2], kind = Math.round(V[4 * i + 3]), [s, t] = F.frameOf(x, z), d = F.sdfAt(s, t, y), lvl = F.levelAt(x, z);
    out.kinds[kind]++; if (d < -0.03) out.inStone++; if (d < out.deepest) out.deepest = d; if (lvl > 0 && y < lvl - 0.02) out.under++;
    if (kind !== 1 && lvl > 0 && y < lvl + 0.04 && V[4 * i + 1] < -0.3) { out.land[0] += s; out.land[1] += t; out.land[2]++; }      // all the water coming down into the pool, off the stone as well
    if (kind === 0 && lvl > 0 && y < lvl + 0.04 && V[4 * i + 1] < -1) out.ages.push(age);
    if (kind === 0) for (const h of Object.keys(rows)) if (Math.abs(y - h) < 0.03) rows[h].push(t);
  }
  for (const [h, a] of Object.entries(rows)) { a.sort((u, v) => u - v); out.wide[h] = a.length > 20 ? +(a[Math.floor(a.length * 0.95)] - a[Math.floor(a.length * 0.05)]).toFixed(2) : null; }
  out.ages.sort((u, v) => u - v); out.flight = out.ages.length ? out.ages[out.ages.length >> 1] : null; delete out.ages;
  out.wet = { 'the face behind the water': r.wetAtFrame(0.0, 0.05, 1.9), 'the stone the water breaks on': r.wetAtFrame(0.25, -0.13, 1.7), 'the left flanking stone, high up': r.wetAtFrame(0.05, 0.95, 2.5), 'the bank a metre downstream': r.wetAtFrame(1.3, 0.8, 1.6) };
  const meta = await (await fetch('data/garden/garden.json')).json(); out.foot = F.frameOf(meta.fall.foot[0], meta.fall.foot[2]); out.fps = D.fps; out.flow = D.fallFlow;
  return out;
});
const [born, pool, left, timed, burst, back, struck] = m.counts, pct = v => (100 * v / Math.max(born, 1)).toFixed(1) + '%';
console.log(`water       ${born} drops have left the lip: ${pct(pool)} landed in the pool, ${pct(left)} flew out of the fall's box, ${pct(timed)} were still on stone or bank when their time ran out`);
console.log(`            ${pct(struck)} struck a stone on the way down (some of those burst into spray: ${pct(burst)} bursts in all, counting spray that struck again), ${pct(back)} were thrown back up from the pool`);
console.log(`in the air  ${m.alive} now (${m.kinds[0]} falling, ${m.kinds[1]} spray, ${m.kinds[2]} running off stone); more than 3 cm inside stone: ${m.inStone} (deepest ${(m.deepest * 100).toFixed(1)} cm); under the pool's surface: ${m.under}`);
console.log(`landing     ${m.land[2] ? `s ${(m.land[0] / m.land[2]).toFixed(2)} m out, t ${(m.land[1] / m.land[2]).toFixed(2)} m` : 'none seen'}; the stream solve's first estimate s ${m.foot[0].toFixed(2)}, t ${m.foot[1].toFixed(2)}; half the free-falling drops take ${m.flight?.toFixed(2)} s from lip to pool`);
console.log(`width       of the falling water across the lip's direction (5th to 95th percentile), by height: ${Object.entries(m.wide).map(([h, w]) => `${h} m: ${w ?? '-'}`).join(', ')}`);
console.log('wet stone   ' + Object.entries(m.wet).map(([k, v]) => `${k} ${v.toFixed(2)}`).join('; '));

// ---- a click on the fall is a ray that meets the water, and the water goes round the hand
const touch = await p.evaluate(async () => {
  const D = window.__demo, F = D.fall, o = D.camera.position, aim = { x: F.lip[0] + F.dir[0] * 0.12 - F.dir[1] * 0.2, y: F.lip[1] - 0.3, z: F.lip[2] + F.dir[1] * 0.12 + F.dir[0] * 0.2 };      // the free-falling side of the tongue, a hand below the lip
  const d = { x: aim.x - o.x, y: aim.y - o.y, z: aim.z - o.z }, l = Math.hypot(d.x, d.y, d.z); d.x /= l; d.y /= l; d.z /= l;
  const h = D.rays.pick(o, d), near = async () => { const P = (await F.readback()).P; let n = 0; for (let i = 0; i < P.length; i += 4) if (P[i + 3] >= 0 && Math.hypot(P[i] - h.x, P[i + 1] - h.y, P[i + 2] - h.z) < 0.07) n++; return n; };
  if (!h || h.kind !== 'water') return { kind: h?.kind, name: h?.name };
  const before = await near(); D.rays.act(h); await new Promise(r => setTimeout(r, 350)); const during = await near(); await new Promise(r => setTimeout(r, 1500)); const after = await near();
  return { kind: h.kind, t: h.t, before, during, after };
});
console.log(`a click     meets ${touch.kind === 'water' ? `the water ${touch.t.toFixed(2)} m away; drops within 7 cm of the hand: ${touch.before} before, ${touch.during} while it is there, ${touch.after} after` : `"${touch.name || touch.kind}" instead of the water`}`);

// ---- rain swells it; winter thins it and hangs ice under the lip
const alive = () => p.evaluate(async () => { const P = (await window.__demo.fall.readback()).P; let n = 0; for (let i = 3; i < P.length; i += 4) if (P[i] >= 0) n++; return [n, window.__demo.fallFlow]; });
const dry = await alive(); await p.evaluate(() => window.__demo.setRain(true)); await p.waitForTimeout(16000); const wet = await alive(); await p.evaluate(() => window.__demo.setRain(false));
await p.evaluate(() => window.__demo.setSeason(3)); await p.waitForTimeout(9000); const win = await alive(), ice = await p.evaluate(() => { const i = window.__demo.fall.icicles; return i && i.visible ? i.count : 0; });
console.log(`weather     autumn: flow ${dry[1].toFixed(2)}, ${dry[0]} drops in the air; after 16 s of rain: flow ${wet[1].toFixed(2)}, ${wet[0]} drops; winter: flow ${win[1].toFixed(2)}, ${win[0]} drops, ${ice} icicles under the lip`);
await p.close();

// ---- what it costs: frames a second with the cap off, looking at the fall from close by, with it and without
const fps = async off => { const q = await b.newPage({ viewport: { width: 1600, height: 900 } }); await stub(q); await q.goto(BASE + Q + (off ? '&off=fall' : '')); await q.waitForFunction('window.__demo && window.__demo.ready', null, { timeout: 90000 }); await q.waitForTimeout(9000); const f = await q.evaluate('window.__demo.fps'); await q.close(); return f; };
// (measured twice each, in turn, keeping the better: one page in four is held back by whatever else the machine is doing)
const w1 = await fps(false), o1 = await fps(true), w2 = await fps(false), o2 = await fps(true), withFall = Math.max(w1, w2), without = Math.max(o1, o2);
console.log(`cost        ${withFall.toFixed(0)} frames a second with the fall, ${without.toFixed(0)} without it (1600 x 900, cap off): ${(1000 / withFall - 1000 / without).toFixed(2)} ms a frame`);
console.log('errors', JSON.stringify(errs.slice(0, 4))); await b.close();
