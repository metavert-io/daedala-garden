// Japanese garden — what a click means, exactly.
// Every click is a ray from the eye, answered by Daedala's picker (daedala/pick). It is tested against the real triangles of
// everything solid (collide.js), the ground's height field, the pond's surface, the leaf sprays of each tree, the birds, the
// heron, the wind bell and the waterfall; the nearest thing answers. That is "hitscan": no projectile, the hit is known the
// instant the ray is cast. On top of it:
//   - things respond: the wind bell rings, the deer scarer tips, a bird flies off, a branch shakes its leaves (petals, snow) loose,
//     the pond takes food for the koi;
//   - you can throw a pebble (T, or the Throw switch then click): a small rigid body that flies, bounces off whatever the same
//     triangles say is in its way (a ray along its path, and Daedala's sphere test for what it grazes), splashes into the
//     pond and sends the koi off;
//   - ?debug=rays shows each ray, its hit, the surface normal there and what a ray costs;
//   - ?stress=32 lets that many sources fire rays every frame at moving targets, and reports the cost.
import * as THREE from 'three/webgpu';
import { RAY, SOLID } from 'daedala/collide';
import { createPicker, colliderSource, heightSource, planeSource, pointsSource, sphereSource, customSource } from 'daedala/pick';

const TREE_OF = { maple_a: 0, maple_b: 1 };

export function makePlay(c) {
  const { scene, camera, collider, heightAt, bedAt, water, waterY, koi, audio, falling, season, sprays, params } = c;
  const hit = {}, tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), ray = new THREE.Ray();
  const debug = params.get('debug') === 'rays', stressN = Math.max(0, Math.min(256, parseInt(params.get('stress') || '0', 10) || 0));
  if (debug || stressN) collider.timing = true;

  // ---- what a ray can find, nearest first (daedala/pick asks each in turn, with the nearest distance so far as its limit)
  const picker = createPicker();
  picker.add(colliderSource(collider.core, { mask: RAY }));                         // the real triangles of everything solid (twigs included)
  // the ground, and the pebbles lying on it (bedAt): marched, then halved to a millimetre
  picker.add(heightSource({ heightAt: bedAt, top: 3.2, classify: (x, z) => bedAt(x, z) > heightAt(x, z) + 0.004 ? { kind: 'pebble', name: 'pebble' } : null }));
  picker.add(planeSource({ y: waterY, kind: 'pond', inside: (x, z) => water.inPond(x, z) && heightAt(x, z) < waterY - 0.01 }));
  // leaf sprays: each a small ball, filed in a grid of half-metre cells the ray walks; only foliage on the tree now counts
  { const P = [], radii = [], names = [];
    for (const [name, pack] of Object.entries(sprays)) {
      if (!pack) continue;
      for (let i = 0, n = pack.P.length / 3; i < n; i++) { P.push(pack.P[3 * i], pack.P[3 * i + 1], pack.P[3 * i + 2]); radii.push(Math.min(0.3, Math.max(0.07, pack.misc[6 * i] * 0.5))); names.push(name); }
    }
    picker.add(pointsSource({ positions: Float32Array.from(P), radii: Float32Array.from(radii), names, kind: 'leaves', cell: 0.5, active: c.hasLeaves })); }
  const asRay = (o, d) => { ray.origin.set(o.x, o.y, o.z); ray.direction.set(d.x, d.y, d.z); return ray; };
  picker.add(customSource({ kind: 'bird', ray: (o, d) => { const b = c.birds?.pick?.(asRay(o, d)); return b && b.distance != null ? { t: b.distance, index: b.index } : null; } }));
  picker.add(customSource({ kind: 'heron', ray: (o, d) => { const h = c.heron?.pick?.(asRay(o, d)); return h != null && h !== false ? (typeof h === 'number' ? h : h.distance) : null; } }));
  const bellAt = c.bell ? c.bell.getWorldPosition(new THREE.Vector3()) : null;
  if (bellAt) picker.add(sphereSource({ center: [bellAt.x, bellAt.y - 0.03, bellAt.z], r: 0.11, kind: 'bell', name: 'wind bell' }));
  if (c.fall) picker.add(customSource({ kind: 'water', name: 'waterfall', ray: (o, d, tMax) => { const t = c.fall.pick(o, d, tMax); return t < Infinity ? t : null; } }));

  /** The nearest thing along a ray: { kind, name, t, x, y, z, nx, ny, nz } (kind: solid | ground | pebble | pond | leaves | bird | heron | bell | water) or null. */
  function pick(o, d, tMax = 80) {
    const h = picker.pick(o, d, tMax); if (!h) return null;
    const out = { kind: h.kind, name: h.name, t: h.t, x: h.point[0], y: h.point[1], z: h.point[2], nx: h.normal[0], ny: h.normal[1], nz: h.normal[2] };
    if (h.index !== undefined && h.kind === 'bird') out.index = h.index;
    return out;
  }

  // ---- what a hit sets off
  function shake(x, y, z, name, strength = 1) {
    c.stir(x, y, z, strength);                                         // the foliage there is jolted (a strong, short gust at that spot)
    const tree = name.replace(/^(tree|twig):/, ''), n = Math.round(30 * strength);
    if (season.snow.value > 0.3) falling.burst(x, y, z, n + 12, 'snow', 0, 0.55);
    else if (season.blossom.value > 0.5 && tree === 'cherry') falling.burst(x, y, z, n + 10, 'petal');
    else if (c.hasLeaves(tree) && tree in TREE_OF) falling.burst(x, y, z, Math.round(n * (season.t.value > 1.5 ? 1 : 0.3)), 'leaf', TREE_OF[tree], 0.55);      // autumn leaves let go easily; green ones mostly hold
    c.birds?.scare?.(x, y, z, 1.6);
  }
  function act(h) {
    if (!h) return false;
    if (h.kind === 'bird') { c.birds.scare(h.x, h.y, h.z, 0.6); return true; }
    if (h.kind === 'heron') { c.heron.scare(); return true; }
    if (h.kind === 'bell') { c.ringBell(); return true; }
    if (h.kind === 'solid' && h.name === 'deer scarer') { c.tipScarer(); return true; }
    if (h.kind === 'leaves' || (h.kind === 'solid' && /^(tree|twig):/.test(h.name))) { shake(h.x, h.y, h.z, h.name); return true; }
    if (h.kind === 'pond') { water.poke(h.x, h.z, 0.008, 0.08); koi.feed(h.x, h.z); return true; }
    if (h.kind === 'water') { stats.parted = (stats.parted || 0) + 1; c.fall.part(h.x, h.y, h.z, 0.12, 0.8); const [g, pan] = panOf(h.x, h.z); audio.plop(g * 0.6, pan); return true; }      // a hand in the fall: the water goes round it
    return false;
  }

  // ---- thrown pebbles: small rigid bodies against the same triangles
  const MAXP = 40, R = 0.028, G = 9.81;
  const pg = new THREE.IcosahedronGeometry(1, 2); pg.scale(1.25, 0.72, 1.0);
  const pm = new THREE.MeshStandardNodeMaterial({ color: 0x6f7378, roughness: 0.55, metalness: 0 });
  const pmesh = new THREE.InstancedMesh(pg, pm, MAXP); pmesh.castShadow = true; pmesh.receiveShadow = true; pmesh.frustumCulled = false; pmesh.count = 0; scene.add(pmesh);
  // a splash: droplets thrown up in a crown where something goes into the water, each one falling back and ringing the surface
  const MAXD = 120, drops = [], dmesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardNodeMaterial({ color: 0xdfeaf0, roughness: 0.12, metalness: 0 }), MAXD);
  dmesh.frustumCulled = false; dmesh.count = 0; dmesh.layers.set(1); scene.add(dmesh);                 // (layer 1: drawn, but not in the pond's mirror pass)
  let nextD = 0;
  function splash(x, z, speed, level = waterY) {
    const n = Math.min(46, Math.round(18 + speed * 3.5));
    for (let k = 0; k < n; k++) {
      const d = drops[nextD] || (drops[nextD] = { p: new THREE.Vector3(), v: new THREE.Vector3() }); nextD = (nextD + 1) % MAXD;
      const a = Math.random() * 6.2832, jet = k < 4, out = jet ? Math.random() * 0.15 : 0.35 + Math.random() * 0.9, up = (jet ? 2.6 + Math.random() * 1.2 : 1.1 + Math.random() * 1.5) * Math.min(1.25, 0.55 + speed * 0.09);
      d.p.set(x + Math.cos(a) * 0.02, level + 0.005, z + Math.sin(a) * 0.02); d.v.set(Math.cos(a) * out, up, Math.sin(a) * out); d.floor = level;
      d.r = 0.007 + Math.random() * 0.010; d.age = 0; d.alive = true;
    }
  }
  const peb = []; let nextP = 0, nextSlot = 0; const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), s3 = new THREE.Vector3(R, R, R), dq = new THREE.Quaternion(), ax = new THREE.Vector3();
  const stats = { thrown: 0, bounces: 0, splashes: 0 }, before = new THREE.Vector3(), graze = {};
  function throwPebble(o, d, speed = 9.5) {
    const p = peb[nextP] || (peb[nextP] = { p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3() }); nextP = (nextP + 1) % MAXP;
    camera.getWorldDirection(tmp); tmp2.crossVectors(tmp, camera.up).normalize();
    p.p.copy(o).addScaledVector(tmp2, 0.16).addScaledVector(camera.up, -0.18).addScaledVector(d, 0.35);        // from the hand, not the eye
    p.v.copy(d).multiplyScalar(speed).addScaledVector(camera.up, 1.6);
    p.w.set(Math.random() * 20 - 10, Math.random() * 20 - 10, Math.random() * 20 - 10); p.q.identity();
    p.alive = true; p.asleep = false; p.wet = false; p.age = 0; p.hits = 0; stats.thrown++;
    return p;
  }
  const panOf = (x, z) => { camera.getWorldDirection(tmp); tmp2.crossVectors(tmp, camera.up).normalize(); const dx = x - camera.position.x, dz = z - camera.position.z, dist = Math.hypot(dx, dz); return [1 / (1 + dist * dist / 40), Math.max(-1, Math.min(1, (dx * tmp2.x + dz * tmp2.z) / (dist + 0.5)))]; };
  function bounce(p, nx, ny, nz, rest, fric) {
    const vn = p.v.x * nx + p.v.y * ny + p.v.z * nz; if (vn >= 0) return 0;
    p.v.x -= (1 + rest) * vn * nx; p.v.y -= (1 + rest) * vn * ny; p.v.z -= (1 + rest) * vn * nz;
    const vn2 = p.v.x * nx + p.v.y * ny + p.v.z * nz; p.v.x = (p.v.x - vn2 * nx) * (1 - fric) + vn2 * nx; p.v.y = (p.v.y - vn2 * ny) * (1 - fric) + vn2 * ny; p.v.z = (p.v.z - vn2 * nz) * (1 - fric) + vn2 * nz;
    p.w.multiplyScalar(0.6).add(tmp.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(-vn * 6)); p.hits++; stats.bounces++;
    return -vn;
  }
  function stepPebble(p, dt) {
    p.age += dt;
    const pool = c.fall ? c.fall.levelAt(p.p.x, p.p.z) : 0;               // the plunge pool under the fall is water too
    const inPond = water.inPond(p.p.x, p.p.z) && p.p.y < waterY && heightAt(p.p.x, p.p.z) < waterY - 0.01, inWater = inPond || (pool > 0 && p.p.y < pool);
    if (c.fall && !p.asleep && c.fall.inBox(p.p.x, p.p.y, p.p.z)) c.fall.part(p.p.x, p.p.y, p.p.z, 0.09, 0.05, nextSlot = 1 - nextSlot);      // flying through the fall, it parts the water
    if (inWater && !inPond && !p.wet) { p.wet = true; stats.splashes++; const sp = p.v.length(); splash(p.p.x, p.p.z, sp, pool); const [g, pan] = panOf(p.p.x, p.p.z); audio.plop(g, pan); p.v.multiplyScalar(0.35); }
    if (inWater && !p.wet) {                                           // through the surface: a splash, rings, and the fish are off
      p.wet = true; stats.splashes++; const sp = p.v.length();
      water.poke(p.p.x, p.p.z, Math.min(0.03, 0.006 + sp * 0.0022), 0.11); splash(p.p.x, p.p.z, sp); const [g, pan] = panOf(p.p.x, p.p.z); audio.plop(g, pan);
      koi.startle(p.p.x, p.p.z, 2.6); c.birds?.scare?.(p.p.x, waterY, p.p.z, 3.2); c.heronNear?.(p.p.x, p.p.z, 4.5);
      p.v.multiplyScalar(0.35);
    }
    p.v.y -= (inWater ? G * 0.55 : G) * dt; if (inWater) p.v.multiplyScalar(Math.exp(-dt * 3.2));
    const sp = p.v.length(), L = sp * dt;
    if (sp > 1e-4 && collider.raycast(p.p.x, p.p.y, p.p.z, p.v.x / sp, p.v.y / sp, p.v.z / sp, L + R, hit, 1)) {
      p.p.set(hit.x + hit.nx * R, hit.y + hit.ny * R, hit.z + hit.nz * R);
      const hard = bounce(p, hit.nx, hit.ny, hit.nz, hit.name.startsWith('tree') || hit.name === 'shrub' ? 0.25 : 0.42, 0.25);
      if (hard > 1.2) { const [g, pan] = panOf(hit.x, hit.z); audio.click(Math.min(1, hard / 6) * g, pan); if (hit.name.startsWith('tree')) shake(hit.x, hit.y, hit.z, hit.name, 0.5); else c.birds?.scare?.(hit.x, hit.y, hit.z, 2.2); }
      if (hit.ny > 0.6 && p.v.length() < 0.35) { p.asleep = true; p.v.set(0, 0, 0); }      // come to rest on top of a stone (not only on the ground)
    } else {
      before.copy(p.p); p.p.addScaledVector(p.v, dt);
      // grazing something the centre's path missed (a branch beside it, a stone's shoulder): out of it, and off it
      collider.core.sphere(p.p, R, { mask: SOLID, out: graze, from: before });
      if (graze.depth > 0) {
        p.p.x += graze.x; p.p.y += graze.y; p.p.z += graze.z;
        const hard = bounce(p, graze.nx, graze.ny, graze.nz, graze.name.startsWith('tree') || graze.name === 'shrub' ? 0.25 : 0.42, 0.25);
        if (hard > 1.2) { const [g, pan] = panOf(p.p.x, p.p.z); audio.click(Math.min(1, hard / 6) * g, pan); }
        if (graze.ny > 0.6 && p.v.length() < 0.35) { p.asleep = true; p.v.set(0, 0, 0); }
      }
    }
    const gy = bedAt(p.p.x, p.p.z);
    if (p.p.y - R < gy) {                                              // the ground, or the pebbles lying on it
      const e = 0.03, gx = bedAt(p.p.x + e, p.p.z) - bedAt(p.p.x - e, p.p.z), gz = bedAt(p.p.x, p.p.z + e) - bedAt(p.p.x, p.p.z - e), l = Math.hypot(gx, 2 * e, gz);
      p.p.y = gy + R; const onStones = gy > heightAt(p.p.x, p.p.z) + 0.004;
      const hard = bounce(p, -gx / l, 2 * e / l, -gz / l, onStones ? 0.38 : 0.22, onStones ? 0.3 : 0.55);
      if (hard > 1.5 && !inWater) { const [g, pan] = panOf(p.p.x, p.p.z); if (onStones) audio.click(Math.min(1, hard / 6) * g, pan); c.birds?.scare?.(p.p.x, p.p.y, p.p.z, 2.2); }
      if (p.v.length() < 0.35) { p.asleep = true; p.v.set(0, 0, 0); }
    }
    if (p.p.y < -3 || p.age > 30) { p.asleep = true; if (p.p.y < -3) p.alive = false; }
    const ang = p.w.length() * dt; if (ang > 1e-5) { ax.copy(p.w).normalize(); dq.setFromAxisAngle(ax, ang); p.q.premultiply(dq); }
    if (inWater) p.w.multiplyScalar(Math.exp(-dt * 4));
  }

  // ---- debug: the last ray, its hit and normal, a readout; and the stress test
  let hud = null, line = null, lineP = null, lastPick = null, rayUs = 0, lastRays = 0, lastMs = 0, pointer = null;
  if (debug || stressN) {
    hud = document.createElement('div'); hud.id = 'jg-rays';
    hud.style.cssText = 'position:fixed;left:14px;top:14px;z-index:20;font:12px/1.5 ui-monospace,Menlo,monospace;color:#e9f1ea;background:rgba(8,14,10,.72);padding:10px 12px;border-radius:8px;white-space:pre;pointer-events:none;max-width:60vw';
    document.body.appendChild(hud);
    const N = 2 + 2 * Math.max(stressN, 1); lineP = new Float32Array(N * 6);
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(lineP, 3));
    line = new THREE.LineSegments(lg, new THREE.LineBasicNodeMaterial({ color: 0xffd35a, transparent: true, opacity: 0.9, depthTest: false })); line.frustumCulled = false; line.renderOrder = 50; line.layers.set(1); scene.add(line);
  }
  const seg = (i, ax_, ay, az, bx, by, bz) => { lineP.set([ax_, ay, az, bx, by, bz], 6 * i); };
  // stress: sources stand in a ring round the garden and fire at the koi, the birds and the visitor
  const sources = Array.from({ length: stressN }, (_, i) => ({ a: i / Math.max(stressN, 1) * 6.2832, r: 6 + (i % 5) * 1.3 }));
  const RAYS_EACH = Math.max(1, Math.min(64, parseInt(params.get('rays') || '16', 10) || 16));
  const counts = {}, so = new THREE.Vector3(), sd = new THREE.Vector3();
  function stress(t) {
    const t0 = performance.now(); let n = 0; for (const k in counts) counts[k] = 0;
    const o = so, d = sd, fish = koi.fish;
    sources.forEach((s, i) => {
      const a = s.a + t * 0.05; o.set(Math.cos(a) * s.r, 0, Math.sin(a) * s.r); o.y = Math.max(heightAt(o.x, o.z), waterY) + 1.5;
      for (let k = 0; k < RAYS_EACH; k++) {
        const f = fish[(i * 7 + k) % fish.length], toFish = k % 3 !== 0;
        if (toFish) d.set(f.x - o.x + (Math.random() - 0.5) * 0.3, f.y - o.y, f.z - o.z + (Math.random() - 0.5) * 0.3); else d.set(camera.position.x - o.x + (Math.random() - 0.5), camera.position.y - 0.4 - o.y, camera.position.z - o.z + (Math.random() - 0.5));
        const len = d.length(); d.multiplyScalar(1 / len);
        const h = pick(o, d, len + 2); n++; const kind = h ? (h.kind === 'solid' ? h.name.replace(/:.*/, '') : h.kind) : 'nothing'; counts[kind] = (counts[kind] || 0) + 1;
        if (k === 0) { const e = h ? h.t : len; seg(2 + 2 * i, o.x, o.y, o.z, o.x + d.x * e, o.y + d.y * e, o.z + d.z * e); if (h) seg(3 + 2 * i, h.x, h.y, h.z, h.x + h.nx * 0.25, h.y + h.ny * 0.25, h.z + h.nz * 0.25); }
      }
    });
    lastRays = n; lastMs = performance.now() - t0;
  }
  let hudT = 0, fpsS = 0, msS = 0;
  function drawHud(dt, t) {
    hudT += dt; msS += (lastMs - msS) * Math.min(1, dt * 3); if (hudT < 0.2) return; hudT = 0;
    const s = collider.stats, per = s.rays ? s.rayMs / s.rays * 1000 : 0, L = [];
    L.push(`collider   ${s.triangles.toLocaleString()} triangles, ${s.nodes.toLocaleString()} nodes, depth ${s.depth}, built in ${s.buildMs.toFixed(0)} ms`);
    L.push(`one ray    ${per.toFixed(2)} µs against the triangles (average over ${s.rays.toLocaleString()} rays)`);
    if (lastPick) L.push(`hit        ${lastPick.name} (${lastPick.kind}) at ${lastPick.t.toFixed(2)} m   point ${lastPick.x.toFixed(2)}, ${lastPick.y.toFixed(2)}, ${lastPick.z.toFixed(2)}   normal ${lastPick.nx.toFixed(2)}, ${lastPick.ny.toFixed(2)}, ${lastPick.nz.toFixed(2)}`); else if (debug) L.push('hit        nothing under the pointer');
    if (stressN) { L.push(`stress     ${stressN} sources × ${RAYS_EACH} rays = ${lastRays} full queries a frame (${Math.round(lastRays * (c.state.fps || 60)).toLocaleString()} a second)`);
      L.push(`           ${msS.toFixed(2)} ms a frame, ${(msS / Math.max(lastRays, 1) * 1000).toFixed(1)} µs a query (triangles + ground + pond + foliage + creatures); page at ${(c.state.fps || 0).toFixed(0)} fps`);
      L.push('           hits: ' + Object.entries(counts).filter(([, v]) => v).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')); }
    L.push(`pebbles    ${stats.thrown} thrown, ${stats.bounces} bounces, ${stats.splashes} splashes`);
    hud.textContent = L.join('\n');
  }

  function update(dt, t) {
    let live = 0;
    for (let i = 0; i < peb.length; i++) {
      const p = peb[i]; if (!p || !p.alive) { pmesh.setMatrixAt(i, m4.makeScale(0, 0, 0)); continue; }
      if (!p.asleep) { const n = Math.max(1, Math.min(4, Math.ceil(dt / 0.008))); for (let k = 0; k < n && !p.asleep; k++) stepPebble(p, dt / n); live++; }
      pmesh.setMatrixAt(i, m4.compose(p.p, p.q, s3));
    }
    pmesh.count = peb.length; if (peb.length) pmesh.instanceMatrix.needsUpdate = true;
    let wet = 0;
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i]; if (!d.alive) { dmesh.setMatrixAt(i, m4.makeScale(0, 0, 0)); continue; }
      d.age += dt; d.v.y -= G * dt; d.p.addScaledVector(d.v, dt); wet++;
      if (d.p.y < (d.floor ?? waterY) && d.v.y < 0) { d.alive = false; if (i % 3 === 0 && water.inPond(d.p.x, d.p.z)) water.poke(d.p.x, d.p.z, 0.0016, 0.03); dmesh.setMatrixAt(i, m4.makeScale(0, 0, 0)); continue; }
      const r = d.r * Math.min(1, d.age * 30); dmesh.setMatrixAt(i, m4.makeScale(r, r * (1 + Math.min(1.5, Math.abs(d.v.y) * 0.25)), r).setPosition(d.p));      // a drop stretches along its fall
    }
    if (drops.length) { dmesh.count = drops.length; dmesh.instanceMatrix.needsUpdate = true; }
    if (hud) {
      if (stressN) stress(t);
      if (debug && pointer) { lastPick = pick(pointer.o, pointer.d); const h = lastPick, o = pointer.o, d = pointer.d;
        if (h) { seg(0, o.x + d.x * 0.6, o.y + d.y * 0.6 - 0.12, o.z + d.z * 0.6, h.x, h.y, h.z); seg(1, h.x, h.y, h.z, h.x + h.nx * 0.3, h.y + h.ny * 0.3, h.z + h.nz * 0.3); } else { seg(0, 0, 0, 0, 0, 0, 0); seg(1, 0, 0, 0, 0, 0, 0); } }
      line.geometry.attributes.position.needsUpdate = true; drawHud(dt, t);
    }
    return live;
  }
  return { pick, act, throwPebble, update, stats, shake,
    /** The pointer's ray, for the debug overlay's live probe. */
    probe(o, d) { if (debug) (pointer || (pointer = { o: new THREE.Vector3(), d: new THREE.Vector3() })).o.copy(o), pointer.d.copy(d); },
    get pebbles() { return peb; } };
}
