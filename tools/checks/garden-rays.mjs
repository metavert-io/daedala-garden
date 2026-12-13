// Clicks as rays (daedala/pick over daedala/collide), thrown pebbles, and the tour's path, checked against the garden:
//   1. what rays at known things hit (lantern, pine trunk, pond, ground, beach pebbles, maple leaves, deer scarer, sky);
//   2. what hits set off (a shaken maple, food in the pond);
//   3. four thrown pebbles (pond, lantern, pine trunk, the beach): where they came to rest, bounces, splashes, the koi's start;
//   4. the tour's path against the collider (capsule) and the foliage (a short pick), its lowest eye and sharpest turn;
//   5. the cost of a full pick and of a bare ray in the page (a shared CPU: noisy).
// usage: node tools/checks/garden-rays.mjs [url]   (BASE=http://127.0.0.1:5173 by default: npm run dev)
import { chromium } from 'playwright';
const BASE = process.env.BASE || 'http://127.0.0.1:5173';
const URL = process.argv[2] || BASE + '/?shot&season=autumn&hour=15&drift=0';
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.route('**/@vite/client', r => r.fulfill({ contentType: 'application/javascript', body: 'export const createHotContext = () => ({ accept() {}, on() {}, dispose() {}, prune() {}, invalidate() {} }); export const updateStyle = () => {}; export const removeStyle = () => {}; export const injectQuery = u => u;' }));
const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 300))); p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await p.goto(URL); await p.waitForFunction('window.__demo && window.__demo.ready && window.__demo.collide && window.__demo.collide.ready', null, { timeout: 300000 }); await p.waitForTimeout(2000);
const L = await p.evaluate(async () => (await (await fetch('data/garden/garden.json')).json()).layout);
const lan = L.lantern ? [L.lantern.x, L.lantern.z] : [-6.9, 0.9], pine = L.pine ? [L.pine.x, L.pine.z] : [-8.3, -7.0], maple = L.maple_a ? [L.maple_a.x, L.maple_a.z] : [5.1, 4.5];
// 1. what rays hit
console.log('picks:', await p.evaluate(([lan, pine, maple]) => { const D = window.__demo, P = D.rays, out = [];
  const aim = (name, o, t) => { const d = { x: t[0] - o[0], y: t[1] - o[1], z: t[2] - o[2] }, l = Math.hypot(d.x, d.y, d.z); d.x /= l; d.y /= l; d.z /= l; const h = P.pick({ x: o[0], y: o[1], z: o[2] }, d); out.push(name + ' -> ' + (h ? `${h.name} (${h.kind}) at ${h.t.toFixed(2)} m` : 'nothing')); };
  aim('lantern', [lan[0] + 2.4, 1.5, lan[1] + 2.1], [lan[0], 0.55, lan[1]]); aim('pine trunk', [pine[0] + 2.8, 2.2, pine[1] + 2.5], [pine[0], 1.8, pine[1]]); aim('pond', [0, 1.6, 6], [-2.5, 0, 0.5]); aim('ground', [0, 1.6, 9], [0.6, 0.1, 7.0]);
  aim('beach pebbles', [-1.2, 1.2, 6.2], [-3.2, 0.03, 3.9]); aim('maple leaves', [maple[0] - 2.1, 1.6, maple[1] + 4.0], [maple[0], 3.6, maple[1]]);
  { let arm = null; D.scene.traverse(o => { if (o.name === 'deer_scarer_arm' && !arm) arm = o; }); if (arm) { const w = arm.getWorldPosition(new (D.walker.position.constructor)()); aim('deer scarer', [w.x + 1.6, w.y + 0.9, w.z + 2.2], [w.x, w.y, w.z]); } else out.push('deer scarer -> (no arm in the scene)'); }
  aim('sky', [0, 1.6, 9], [0, 30, 0]);
  return out.join(' | '); }, [lan, pine, maple]));
// 2. what hits set off
console.log('acts:', await p.evaluate(([maple]) => { const D = window.__demo, P = D.rays, out = [], u = (x, y, z) => { const l = Math.hypot(x, y, z); return { x: x / l, y: y / l, z: z / l }; };
  const o = { x: maple[0] - 2.1, y: 1.6, z: maple[1] + 4.0 }, h = P.pick(o, u(maple[0] - o.x, 3.6 - o.y, maple[1] - o.z));
  out.push('shake maple: ' + (h ? h.kind + ' ' + h.name + ' handled ' + P.act(h) : 'no hit'));
  const w = P.pick({ x: 0, y: 1.6, z: 6 }, u(-2.5, -1.6, -5.5));
  out.push('pond: ' + (w ? w.kind + ' handled ' + P.act(w) : 'no hit'));
  return out.join(' | '); }, [maple]));
// 3. throw pebbles: one into the pond, one at the lantern, one at the pine's trunk, one onto the pebble beach
const throwAt = async (o, t, speed) => p.evaluate(([o, t, speed]) => { const D = window.__demo; const d = { x: t[0] - o[0], y: t[1] - o[1], z: t[2] - o[2] }, l = Math.hypot(d.x, d.y, d.z); const V = D.walker.position.constructor; D.rays.throwPebble(new V(o[0], o[1], o[2]), new V(d.x / l, d.y / l, d.z / l), speed); }, [o, t, speed]);
await p.evaluate(() => { const W = window.__demo.walker; W.set({ x: 0, y: W.groundAt(0, 6.5) + 1.55, z: 6.5 }, { x: -2.5, y: 0, z: 0.5 }); });
const v0 = await p.evaluate(() => Math.max(...window.__demo.koi.fish.map(f => f.v)));
await throwAt([0, 1.6, 6.5], [-2.6, 0.6, 0.8], 8); await p.waitForTimeout(1800);
const v1 = await p.evaluate(() => Math.max(...window.__demo.koi.fish.map(f => f.v)));
await throwAt([lan[0] + 2.4, 1.5, lan[1] + 2.1], [lan[0], 0.7, lan[1]], 9); await throwAt([pine[0] + 2.8, 2.2, pine[1] + 2.5], [pine[0], 2.0, pine[1]], 9); await throwAt([-1.2, 1.5, 6.4], [-3.0, 0.3, 4.2], 6);
await p.waitForTimeout(5000);
console.log('throws:', await p.evaluate(() => JSON.stringify(window.__demo.rays.stats)), '| fastest koi before', v0.toFixed(2), 'after the splash', v1.toFixed(2), 'm/s |',
  await p.evaluate(() => { const D = window.__demo, C = D.collide, o = {}; return D.rays.pebbles.map(q => { const inside = C.core ? C.core.sphere(q.p, 0.02).depth : 0;
    return `${q.asleep ? 'at rest' : 'moving'} at ${q.p.x.toFixed(2)}, ${q.p.y.toFixed(2)}, ${q.p.z.toFixed(2)}${C.core ? `, ${(inside * 1000).toFixed(0)} mm into a solid` : ''}`; }).join(' ; '); }));
// 4. the tour's path, measured without waiting for it: clearance from the ground, from anything solid, from foliage; turning
console.log('tour:', await p.evaluate(() => { const D = window.__demo, T = D.tour, W = D.walker, C = D.collide, V = W.position.constructor, pt = T.build(T.ROUND, true), eye = new V(), gaze = new V(), prevD = new V(), dir = new V(), o = {};
  let minGround = 9, solids = [], leaves = [], maxTurn = 0, n = 0; const step = 0.05;
  for (let d = 0; d < pt.total; d += step, n++) {
    T.at(pt, d, eye, gaze); const g = Math.max(W.groundAt(eye.x, eye.z), 0); minGround = Math.min(minGround, eye.y - g);
    if (C.capsule(eye.x, eye.y - 0.1, eye.y + 0.1, eye.z, 0.3, o)) solids.push(`${o.name} at ${eye.x.toFixed(1)}, ${eye.y.toFixed(1)}, ${eye.z.toFixed(1)}`);
    dir.copy(gaze).sub(eye).normalize(); const h = D.rays.pick(eye, dir, 0.45); if (h && h.kind === 'leaves') leaves.push(`${h.name} at ${eye.x.toFixed(1)}, ${eye.y.toFixed(1)}, ${eye.z.toFixed(1)}`);
    if (n) maxTurn = Math.max(maxTurn, Math.acos(Math.min(1, dir.dot(prevD))) / step); prevD.copy(dir);
  }
  const uniq = a => [...new Set(a.map(s => s.replace(/ at .*/, '')))].map(k => k + ' x' + a.filter(s => s.startsWith(k)).length + ' (first: ' + a.find(s => s.startsWith(k)).replace(/.* at /, '') + ')');
  return `length ${pt.total.toFixed(1)} m; lowest eye ${minGround.toFixed(2)} m above ground or water; sharpest turn ${(maxTurn * 57.3).toFixed(0)} degrees per metre; inside solids: ${solids.length ? uniq(solids).join(', ') : 'never'}; lens in foliage: ${leaves.length ? uniq(leaves).join(', ') : 'never'}`; }));
// 5. cost: full picks (every source) and bare rays against the triangles, from eye height in all directions
console.log('cost:', await p.evaluate(() => { const D = window.__demo, P = D.rays, C = D.collide, h = {}, dirs = [];
  for (let i = 0; i < 4000; i++) { const a = i * 2.399963, y = -0.6 + 0.8 * ((i * 0.618) % 1), l = Math.hypot(Math.cos(a), y, Math.sin(a)); dirs.push([(-6 + (i % 13)), 1.6, (-5 + (i % 11)), Math.cos(a) / l, y / l, Math.sin(a) / l]); }
  let t0 = performance.now(), kinds = {};
  for (const [x, y, z, dx, dy, dz] of dirs) { const r = P.pick({ x, y, z }, { x: dx, y: dy, z: dz }); const k = r ? r.kind : 'nothing'; kinds[k] = (kinds[k] || 0) + 1; }
  const pickUs = (performance.now() - t0) / dirs.length * 1000;
  t0 = performance.now(); let hits = 0; for (let r = 0; r < 5; r++) for (const [x, y, z, dx, dy, dz] of dirs) if (C.raycast(x, y, z, dx, dy, dz, 80, h, 0)) hits++;
  const rayUs = (performance.now() - t0) / (dirs.length * 5) * 1000;
  return `a full pick ${pickUs.toFixed(1)} µs (${Object.entries(kinds).map(([k, v]) => k + ' ' + v).join(', ')}); a bare ray against ${C.stats.triangles.toLocaleString()} triangles ${rayUs.toFixed(2)} µs (${Math.round(hits / 5)} of ${dirs.length} hit)`; }), '(shared CPU: noisy)');
console.log('errors', JSON.stringify(errs.slice(0, 5))); await b.close();
