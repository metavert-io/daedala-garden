// Walking against the real geometry (daedala/walk on daedala/collide):
//   1. face each obstacle from 2.2 m on three sides, hold W for 4 s: the closest the walker came, whether it went round or
//      stopped, and how far its body ended up inside anything (should be 0 mm);
//   2. the stepping stones: the ground under you on one is its top, beside it the ground;
//   3. a random walk of keyboard presses: the deepest the body ever was inside anything solid, frame by frame;
//   4. the collider's numbers (triangles, build time) and what one ray costs in the page (a shared GPU and CPU: noisy).
// usage: node tools/checks/garden-walk.mjs [url]   (BASE=http://127.0.0.1:5173 by default: npm run dev)
import { chromium } from 'playwright';
const BASE = process.env.BASE || 'http://127.0.0.1:5173';
const URL = process.argv[2] || BASE + '/?shot&season=summer&hour=11&drift=0';
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.route('**/@vite/client', r => r.fulfill({ contentType: 'application/javascript', body: 'export const createHotContext = () => ({ accept() {}, on() {}, dispose() {}, prune() {}, invalidate() {} }); export const updateStyle = () => {}; export const removeStyle = () => {}; export const injectQuery = u => u;' }));
const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200))); p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await p.goto(URL); await p.waitForFunction('window.__demo && window.__demo.ready && window.__demo.collide && window.__demo.collide.ready', null, { timeout: 300000 }); await p.waitForTimeout(1500);
const lay = await p.evaluate(async () => { const m = await (await fetch('data/garden/garden.json')).json(); return { L: m.layout, rocks: m.stones?.rocks ?? [], steps: m.stones?.stepping ?? [] }; });
const L = lay.L, at = (o, fallback) => o ? [o.x, o.z] : fallback;
const tall = lay.rocks.filter(r => r.kind === 'tall' && r.top > 0.6)[0], boulder = lay.rocks.filter(r => r.kind === 'boulder' && r.size > 0.9)[0];
const targets = { lantern: at(L.lantern, [-6.9, 0.9]), basin: at(L.basin, [9.6, 8.6]), 'deer scarer': at(L.deer_scarer, [6.9, -1.6]), pine: at(L.pine), cherry: at(L.cherry), 'maple a': at(L.maple_a),
  azalea: L.azaleas?.[0] ? [L.azaleas[0][0], L.azaleas[0][1]] : [-9.2, 3.2], 'tall stone': tall && [tall.x, tall.z], boulder: boulder && [boulder.x, boulder.z] };
// how far the body is into anything solid where the walker stands (Daedala's walker says so itself, from the surface it
// stands on; a walker without depthAt is asked through the collider's capsule from the ground under it)
const inside = () => p.evaluate(() => { const D = window.__demo, W = D.walker, q = W.position; if (W.depthAt) return W.depthAt(q.x, q.z); const o = {}, g = W.groundAt(q.x, q.z); D.collide.capsule(q.x, g + 0.12, g + 1.62, q.z, 0.2, o, g + 0.34, g + 0.06); return Math.hypot(o.x, o.z); });
let worstObstacle = 0;
for (const [name, t] of Object.entries(targets)) {
  if (!t) continue; const rows = [];
  for (const ang of [0.4, 2.5, 4.6]) {
    const sx = t[0] + Math.sin(ang) * 2.2, sz = t[1] + Math.cos(ang) * 2.2;
    const ok = await p.evaluate(([sx, sz, tx, tz]) => { const W = window.__demo.walker; if (!W.canStand(sx, sz)) return false; const g = W.groundAt(sx, sz); W.set({ x: sx, y: g + 1.55, z: sz }, { x: tx, y: g + 1.55, z: tz }); return true; }, [sx, sz, t[0], t[1]]);
    if (!ok) { rows.push('(cannot start there)'); continue; }
    await p.evaluate(([tx, tz]) => { const D = window.__demo; D.__min = 9; D.__track = true; const tick = () => { const q = D.walker.position; D.__min = Math.min(D.__min, Math.hypot(q.x - tx, q.z - tz)); if (D.__track) requestAnimationFrame(tick); }; requestAnimationFrame(tick); }, t);
    await p.keyboard.down('KeyW'); await p.waitForTimeout(4000); await p.keyboard.up('KeyW'); await p.waitForTimeout(150);
    await p.evaluate(() => { window.__demo.__track = false; });
    const depth = await inside(); worstObstacle = Math.max(worstObstacle, depth);
    rows.push(await p.evaluate(([sx, sz, tx, tz, depth]) => { const D = window.__demo, q = D.walker.position, past = ((q.x - tx) * (sx - tx) + (q.z - tz) * (sz - tz)) < 0;
      return `closest ${D.__min.toFixed(2)} m${past ? ', went round' : ', stopped'}, inside ${(depth * 1000).toFixed(0)} mm`; }, [sx, sz, t[0], t[1], depth]));
  }
  console.log(name.padEnd(12), rows.join(' | '));
}
// stepping stones: standing on one, the ground under you is its top; beside it, the ground
const st = lay.steps[Math.floor(lay.steps.length / 2)];
if (st) console.log('step stone  ', await p.evaluate(([x, y, z]) => { const W = window.__demo.walker; return `top ${y.toFixed(3)} m; ground under you on it ${W.groundAt(x, z).toFixed(3)} m; 0.6 m to the side ${W.groundAt(x + 0.6, z).toFixed(3)} m`; }, st));
// a random walk: 40 legs of keys from a few starting places; the deepest the body is inside anything, sampled every frame
await p.evaluate(() => { const D = window.__demo; D.__deep = 0; D.__frames = 0; D.__track = true; const tick = () => { const W = D.walker, q = W.position; if (!W.free) { let d; if (W.depthAt) d = W.depthAt(q.x, q.z); else { const o = {}, g = W.groundAt(q.x, q.z); D.collide.capsule(q.x, g + 0.12, g + 1.62, q.z, 0.2, o, g + 0.34, g + 0.06); d = Math.hypot(o.x, o.z); } D.__deep = Math.max(D.__deep, d); } D.__frames++; if (D.__track) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const starts = Object.values(targets).filter(Boolean).slice(0, 4);
for (const [k, t] of starts.entries()) {
  await p.evaluate(([x, z]) => { const W = window.__demo.walker; for (let r = 2.2; r < 6; r += 0.4) for (let a = 0; a < 6.28; a += 0.5) { const sx = x + Math.cos(a) * r, sz = z + Math.sin(a) * r; if (W.canStand(sx, sz)) { const g = W.groundAt(sx, sz); W.set({ x: sx, y: g + 1.55, z: sz }, { x, y: g + 1.2, z }); return; } } }, t);
  for (let leg = 0; leg < 10; leg++) {
    const keys = [rnd() < 0.8 ? 'KeyW' : 'KeyS', ...(rnd() < 0.3 ? [rnd() < 0.5 ? 'KeyA' : 'KeyD'] : []), ...(rnd() < 0.4 ? [rnd() < 0.5 ? 'ArrowLeft' : 'ArrowRight'] : []), ...(rnd() < 0.25 ? ['ShiftLeft'] : [])];
    for (const key of keys) await p.keyboard.down(key);
    await p.waitForTimeout(400 + rnd() * 900);
    for (const key of keys) await p.keyboard.up(key);
  }
}
await p.evaluate(() => { window.__demo.__track = false; });
const rw = await p.evaluate(() => ({ deep: window.__demo.__deep, frames: window.__demo.__frames }));
console.log('random walk ', `${rw.frames} frames; deepest inside anything ${(rw.deep * 1000).toFixed(1)} mm (the walker's own limit is 12 mm); facing obstacles, deepest ${(worstObstacle * 1000).toFixed(1)} mm`);
// the collider, and one ray's cost in the page
console.log('collider    ', await p.evaluate(() => { const D = window.__demo, C = D.collide, s = C.stats, h = {}; let n = 0, hits = 0; const t0 = performance.now();
  for (let i = 0; i < 20000; i++) { const a = i * 2.399, x = Math.cos(a) * (2 + (i % 13)), z = Math.sin(a) * (2 + (i % 11)), dx = Math.cos(a * 1.7), dz = Math.sin(a * 1.7), dy = -0.15 - (i % 7) * 0.05, l = Math.hypot(dx, dy, dz); if (C.raycast(x, 1.6, z, dx / l, dy / l, dz / l, 12, h, 0)) hits++; n++; }
  const us = (performance.now() - t0) / n * 1000;
  return `${s.triangles.toLocaleString()} triangles, ${s.nodes.toLocaleString()} nodes, depth ${s.depth}, built in ${s.buildMs.toFixed(0)} ms${s.worker === undefined ? '' : s.worker ? ' (in a worker)' : ' (inline)'}; a ray of up to 12 m ${us.toFixed(2)} µs (${hits} of ${n} hit)`; }), '| fps', await p.evaluate('window.__demo.fps.toFixed(0)'), '(shared GPU: noisy)');
console.log('errors', JSON.stringify(errs.slice(0, 4))); await b.close();
