// Bake the garden for the page: cook the scenes/ graphs with Daedala and write web/public/data/garden/ in the formats the page
// reads (packs, raw grids, garden.json). Every byte here comes from a Daedala graph.
//
//   node bake.mjs                    terrain, rocks, packs, ao and stream, then garden.json
//   node bake.mjs terrain rocks      only those steps (then garden.json is merged again from every step's part)
//   node bake.mjs plants             a step with its own scene file: plants, ground, models, water (scenes/<step>.bake.ts)
//   node bake.mjs compress           re-encode the tiles' normal maps (after plants, ground and models)
// (npm run bake -- <step> runs it through Daedala's command line, logged, with DAEDALA_DIR honoured.)
//
// Steps: terrain (height, masks, the pond's current, the plan), rocks (stones, pebbles, contact shade), packs (trees, shrubs,
// bamboo, ground cover, backdrop), ao (sky visibility over the ground, on stones and wood), stream (the stream's bed and its
// steady state for the live solve in the page, and the waterfall's distance field, lip and pool); then plants, ground,
// models and water (scenes/<step>.bake.ts).
import { execFileSync } from 'node:child_process';
import { graph, cook, triangulate, closeGpu } from 'daedala';
import * as L from './scenes/layout.ts';
import { writePart, writeRaw, mergeManifest, n8, madeFrom } from './scenes/lib/pack.ts';

const CACHE = new URL('./.daedala/cache/', import.meta.url).pathname;
const SCENE = new URL('./scenes/bake.ts', import.meta.url).pathname;      // one scene file for the cache's sake
const log = (...a) => console.log(...a);
async function cooked(name, build) {
  const outs = [];
  const G = graph(name, g => { const r = build(g); for (const n of (Array.isArray(r) ? r : Object.values(r))) if (n) outs.push(n); g.output(...outs); });
  G.file = SCENE;
  const t0 = performance.now();
  const { values } = await cook(G, { cacheDir: CACHE, log: m => process.env.VERBOSE && console.log(m) });
  madeFrom(G);   // what the step's files are made from (output provenance)
  log(`  cooked ${name} in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  return values;
}
const layer = (f, k) => f.layer(k);
// a field's layer resampled at the cell centres of an n x n grid over the whole garden (bilinear)
function resampleSquare(f, k, n) {
  const src = f.layer(k), [nx, nz] = f.dims, out = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) / n - 0.5) * L.SIZE, z = ((j + 0.5) / n - 0.5) * L.SIZE;
    const fx = Math.min(nx - 1.001, Math.max(0, (x - f.origin[0]) / f.dx - 0.5)), fz = Math.min(nz - 1.001, Math.max(0, (z - f.origin[2]) / f.dx - 0.5));
    const a = Math.floor(fx), b = Math.floor(fz), u = fx - a, v = fz - b;
    out[j * n + i] = (src[b * nx + a] * (1 - u) + src[b * nx + a + 1] * u) * (1 - v) + (src[(b + 1) * nx + a] * (1 - u) + src[(b + 1) * nx + a + 1] * u) * v;
  }
  return out;
}

// ---------------------------------------------------------------- terrain: the ground, its masks, the pond's current, the plan
async function terrainStep() {
  const { buildTerrain } = await import('./scenes/terrain.ts');
  const v = await cooked('bake-terrain', g => { const t = buildTerrain(g); return [t.terrain, t.current]; });
  const tf = [...v.values()].find(x => x.fields?.get('terrain')?.layers.has('court')).fields.get('terrain');
  const cf = [...v.values()].find(x => x.fields?.get('terrain')?.layers.has('u')).fields.get('terrain');
  if (tf.dims[0] !== L.RES || tf.dims[1] !== L.RES) throw new Error(`terrain is ${tf.dims}, the page wants ${L.RES}`);
  const h = tf.layer('height'); let hmin = Infinity, hmax = -Infinity; for (const x of h) { if (x < hmin) hmin = x; if (x > hmax) hmax = x; }
  const h16 = new Uint16Array(h.length); for (let i = 0; i < h.length; i++) h16[i] = Math.round((h[i] - hmin) / (hmax - hmin) * 65535);
  writeRaw('height.bin', h16);
  const MR = 512, court = resampleSquare(tf, 'court', MR), beach = resampleSquare(tf, 'beach', MR), path = resampleSquare(tf, 'path', MR), shore = resampleSquare(tf, 'shore', MR);
  const masks = new Uint8Array(MR * MR * 4), b8 = x => Math.max(0, Math.min(255, Math.round(x * 255)));
  for (let i = 0; i < MR * MR; i++) { masks[i * 4] = b8(court[i]); masks[i * 4 + 1] = b8(beach[i]); masks[i * 4 + 2] = b8(path[i]); masks[i * 4 + 3] = b8(shore[i] / 8 + 0.5); }
  writeRaw('masks.bin', masks);
  // the pond's current (potential flow on the pond's cells, terrain.ts): direction * strength, as rg8 at 256
  const FR = cf.dims[0], u = cf.layer('u'), w = cf.layer('v'), flow = new Uint8Array(FR * FR * 2);
  for (let i = 0; i < FR * FR; i++) { flow[i * 2] = Math.round((Math.max(-1, Math.min(1, u[i])) + 1) * 127.5); flow[i * 2 + 1] = Math.round((Math.max(-1, Math.min(1, w[i])) + 1) * 127.5); }
  writeRaw('flow.bin', flow);
  const stream = L.STREAM;
  const layout = {
    garden: L.GARDEN, court: L.COURT, court_islands: L.COURT_ISLANDS, beach: L.BEACH, bridge: L.BRIDGE, lantern: L.LANTERN, basin: L.BASIN,
    deer_scarer: L.DEER_SCARER, veranda: L.VERANDA, fall: L.FALL, fall_work: L.FALL_WORK, fall_stones: L.FALL_STONES, stream,
    stream_sound: stream[Math.floor(stream.length / 2)], maple_a: L.MAPLE_A, maple_b: L.MAPLE_B, pine: L.PINE, cherry: L.CHERRY, azaleas: L.AZALEAS,
  };
  writePart('terrain', [], {
    terrain: { size: L.SIZE, res: L.RES, mask_res: MR, hmin, hmax, water: L.WATER, layout: 'row = +z, col = +x; world x,z in [-size/2, size/2]', files: { height: 'height.bin uint16 res^2', masks: 'masks.bin rgba8 mask_res^2: court, beach, path, shore distance ((v - 0.5) * 8 metres, negative in the water)' }, made: 'Daedala' },
    flow: { file: 'flow.bin', res: FR, speed: 0.045, note: 'rg8: direction * strength (0..1) of the pond current, x and z; multiply by speed for m/s' },
    layout,
  });
  log(`  terrain: heights ${hmin.toFixed(3)}..${hmax.toFixed(3)} m, masks ${MR}^2, current ${FR}^2`);
}

// ---------------------------------------------------------------- rocks: standing and stepping stones, pebbles, contact shade
function trianglesOf(geo) { const { tri } = triangulate(geo); return Uint32Array.from(tri, k => geo.vertPoint[k]); }
async function rocksStep() {
  const { buildPebbles } = await import('./scenes/rocks.ts');
  const v = await cooked('bake-rocks', g => { const r = buildPebbles(g); return [r.stones, r.pebbles, r.shapes, r.steps]; });
  const s = v.get('moss_and_lichen'), n = s.pointCount, A = k => s.points.data(k);
  // the stones: one mesh; aux = moss, height up the stone; rel = which stone row, edge class; stone = one row per stone
  const id = A('stone'), edge = A('edge'), layerA = A('layer'), own = A('own'), bare = A('bare'), moss = A('moss'), rockh = A('rockh');
  const aux = new Float32Array(n * 2), rel = new Uint8Array(n * 2), rows = new Map();
  for (let i = 0; i < n; i++) {
    aux[i * 2] = moss[i]; aux[i * 2 + 1] = rockh[i];
    rel[i * 2] = id[i]; rel[i * 2 + 1] = Math.round(Math.min(1, Math.max(0, edge[i])) * 255);
    if (!rows.has(id[i])) rows.set(id[i], [layerA[i * 3], layerA[i * 3 + 1], layerA[i * 3 + 2], own[i] + (bare[i] > 0.5 ? 2 : 0)]);
  }
  if (Math.max(...rows.keys()) > 255) throw new Error('more than 256 stones: rel needs a wider type');
  const stoneRows = new Float32Array((Math.max(...rows.keys()) + 1) * 4); for (const [k, r] of rows) stoneRows.set(r, k * 4);
  // the plan's stones as the page knows them (their top and bottom as set), and the stepping stones' tops
  const place = A('place'), P = s.P, kindA = A('kind'), ext = new Map();
  for (let i = 0; i < n; i++) { const k = id[i], e = ext.get(k) ?? { top: -1e9, bottom: 1e9, x: place[i * 3], z: place[i * 3 + 2], kind: Math.round(kindA[i]) }; e.top = Math.max(e.top, P[i * 3 + 1]); e.bottom = Math.min(e.bottom, P[i * 3 + 1]); ext.set(k, e); }
  const KINDS = ['boulder', 'tall', 'flat', 'step', 'pebble', 'block'];
  const rocks = L.ROCKS.map(([x, z, size, , , kind]) => { const e = [...ext.values()].find(q => Math.abs(q.x - x) < 1e-3 && Math.abs(q.z - z) < 1e-3); return { x, z, kind, size, top: e?.top ?? 0, bottom: e?.bottom ?? 0 }; });
  const stepping = [...ext.values()].filter(e => KINDS[e.kind] === 'step').map(e => [e.x, e.top, e.z]);
  // pebbles: the shape library and one record of 13 floats per pebble
  const shapes = v.get('pebble_shape_number'), sv = shapes.points.data('variant'), stri = trianglesOf(shapes), ranges = [];
  { let cur = -1; for (let t = 0; t < stri.length; t += 3) { const k = Math.round(sv[stri[t]]); if (k !== cur) { ranges.push([t, 0]); cur = k; } ranges[ranges.length - 1][1] += 3; } }
  const pb = v.get('pebbles_settled'), m = pb.pointCount, B = k => pb.points.data(k), inst = new Float32Array(m * 13);
  const ori = B('orient'), sc = B('scale3'), vr = B('variant'), tn = B('tint'), sh = B('shore');
  for (let i = 0; i < m; i++) { inst.set([pb.P[i * 3], pb.P[i * 3 + 1], pb.P[i * 3 + 2], ori[i * 4], ori[i * 4 + 1], ori[i * 4 + 2], ori[i * 4 + 3], sc[i * 3], sc[i * 3 + 1], sc[i * 3 + 2], vr[i], tn[i], sh[i]], i * 13); }
  // the shade each pebble casts on the ground at its foot (r8, 1.25 cm cells): a soft disc under each, deepest at its middle
  const C = 0.0125; let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < m; i++) { x0 = Math.min(x0, inst[i * 13]); x1 = Math.max(x1, inst[i * 13]); z0 = Math.min(z0, inst[i * 13 + 2]); z1 = Math.max(z1, inst[i * 13 + 2]); }
  x0 -= 0.15; z0 -= 0.15; const cw = Math.ceil((x1 + 0.15 - x0) / C), ch = Math.ceil((z1 + 0.15 - z0) / C), shade = new Float32Array(cw * ch);
  for (let i = 0; i < m; i++) {
    const x = inst[i * 13], z = inst[i * 13 + 2], r = Math.max(inst[i * 13 + 7], inst[i * 13 + 9]) * 1.15;
    for (let b = Math.floor((z - r - z0) / C); b <= Math.ceil((z + r - z0) / C); b++) for (let a = Math.floor((x - r - x0) / C); a <= Math.ceil((x + r - x0) / C); a++) {
      if (a < 0 || b < 0 || a >= cw || b >= ch) continue;
      const d = Math.hypot(x0 + (a + 0.5) * C - x, z0 + (b + 0.5) * C - z) / r; if (d >= 1) continue;
      shade[b * cw + a] = Math.max(shade[b * cw + a], (1 - d * d) ** 1.5);
    }
  }
  writeRaw('contact.bin', Uint8Array.from(shade, x => Math.round(Math.min(1, x) * 255)));
  writePart('rocks', [
    ['stones', { P: { data: s.P, item: 3 }, N: { data: n8(A('N')), item: 4, type: 'int8' }, aux: { data: aux, item: 2 }, rel: { data: rel, item: 2, type: 'uint8' }, stone: { data: stoneRows, item: 4, type: 'float32' }, idx: { data: trianglesOf(s), item: 1, type: 'uint32' } },
      { kind: 'mesh', aux: 'moss, height up the stone (-1..1)', rel: 'bytes: row of this vertex in `stone`; edge 255 .. flat 128 .. crease 0', stone: 'per stone: the way its layers face (x, y, z), a number of its own (0..1; +2 if washed bare by the fall)' }],
    ['pebbles', { P: { data: shapes.P, item: 3 }, N: { data: n8(shapes.points.data('N')), item: 4, type: 'int8' }, idx: { data: stri, item: 1, type: 'uint32' }, inst: { data: inst, item: 13, type: 'float32' } },
      { kind: 'instances', ranges, inst: 'x, y, z, quaternion xyzw, scale xyz, variant, tint, shore distance' }],
  ], {
    stones: { rocks, stepping },
    contact: { file: 'contact.bin', x0, z0, w: cw, h: ch, cell: C, note: 'r8: shade on the ground at the foot of each pebble (0 none, 1 full)' },
  });
  log(`  rocks: ${rows.size} stones (${n} points, ${trianglesOf(s).length / 3} triangles), ${stepping.length} stepping, ${m} pebbles, contact ${cw}x${ch}`);
}

// ---------------------------------------------------------------- packs: trees, shrubs, bamboo, ground cover, backdrop
async function packsStep() {
  const { writePacks } = await import('./scenes/packs.ts');
  for (const line of await writePacks()) log('  ' + line);
}

// ---------------------------------------------------------------- ao: sky visibility (Daedala's occlusion op)
async function aoStep() {
  const { buildOcclusion } = await import('./scenes/ao.ts');
  const v = await cooked('bake-ao', g => { const o = buildOcclusion(g); return [o.ground, o.stones, ...Object.values(o.wood)]; });
  const gf = [...v.get('ground_ao').fields.values()].find(f => f.layers.has('ao')), R = 512, ao = resampleSquare(gf, 'ao', R);
  writeRaw('ground_ao.bin', Uint8Array.from(ao, x => Math.round(Math.max(0, Math.min(1, x)) * 255)));
  const byte = a => ({ ao: { data: Uint8Array.from(a, x => Math.round(Math.max(0, Math.min(1, x)) * 255)), item: 1, type: 'uint8' } });
  const packs = [['stones_ao', byte(v.get('stones_ao').points.data('ao')), { kind: 'vertex occlusion', of: 'stones' }]];
  for (const k of ['maple_a', 'maple_b', 'cherry', 'pine', 'bamboo']) packs.push([`${k}_wood_ao`, byte(v.get(`${k}_wood_ao`).points.data('ao')), { kind: 'vertex occlusion', of: `${k}_wood` }]);
  writePart('ao', packs, { ground_ao: { file: 'ground_ao.bin', res: R, note: 'uint8, row = +z, col = +x over the whole height field; open sky = 255', made: 'Daedala occlusion op' } });
  const d = v.get('ground_ao').detail.occlusion;
  log(`  ground: ${d.measured} cells, mean ${d.mean.toFixed(3)}, ${(d.rays / 1e6).toFixed(1)}M ray tests; stones mean ${v.get('stones_ao').detail.occlusion.mean.toFixed(3)}`);
}

// ---------------------------------------------------------------- stream and fall: the steady stream (the live solve's start),
// what crosses the lip, the pool below, the stonework round the fall as a distance field (Daedala's sdf op)
const G = 9.81, FALL_BOX = { s: [-0.5, 1.4], t: [-1.0, 1.0], y: [0.95, 2.6] }, FCELL = 0.025, FRANGE = 0.2;
async function streamStep() {
  const { buildStream } = await import('./scenes/stream.ts');
  const { buildStones } = await import('./scenes/rocks.ts');
  const { buildTerrain } = await import('./scenes/terrain.ts');
  const F = L.FALL, dl = Math.hypot(F.dir[0], F.dir[1]), D = [F.dir[0] / dl, F.dir[1] / dl], S = [-D[1], D[0]], lip = [F.lip[0], F.lip[2]];
  const world = (s, t) => [lip[0] + D[0] * s + S[0] * t, lip[1] + D[1] * s + S[1] * t];
  const ns = Math.round((FALL_BOX.s[1] - FALL_BOX.s[0]) / FCELL), nt = Math.round((FALL_BOX.t[1] - FALL_BOX.t[0]) / FCELL), ny = Math.round((FALL_BOX.y[1] - FALL_BOX.y[0]) / FCELL);
  const v = await cooked('bake-stream', g => {
    const { flow } = buildStream(g), { stones } = buildStones(g), { terrain } = buildTerrain(g);
    // the stones that reach into the fall's box, whole (a distance field needs closed shapes), turned into the fall's frame
    // (x = s out from the lip, y up, z = t to the left facing the fall)
    const near = g.wrangle('stones_by_the_fall', stones, {
      reads: ['P', 'stone'], writes: { near: 'f32' }, params: { lip, D, S, box: FALL_BOX },
      code: ({ n, P, stone, near, params: p }) => {
        const keep = new Set();
        for (let i = 0; i < n; i++) { const qx = P[i * 3] - p.lip[0], qz = P[i * 3 + 2] - p.lip[1], s = qx * p.D[0] + qz * p.D[1], t = qx * p.S[0] + qz * p.S[1], y = P[i * 3 + 1];
          if (s > p.box.s[0] - 0.3 && s < p.box.s[1] + 0.3 && Math.abs(t) < p.box.t[1] + 0.3 && y > p.box.y[0] - 0.3 && y < p.box.y[1] + 0.3) keep.add(stone[i]); }
        for (let i = 0; i < n; i++) near[i] = keep.has(stone[i]) ? 1 : 0;
      },
    });
    const framed = g.wrangle('into_the_falls_frame', g.blast('only_near_stones', near, { select: 'near < 0.5', class: 'point' }), {
      reads: ['P'], writes: { P: 'f32x3' }, params: { lip, D, S },
      code: ({ n, P, params: p }) => { for (let i = 0; i < n; i++) { const qx = P[i * 3] - p.lip[0], qz = P[i * 3 + 2] - p.lip[1]; P[i * 3] = qx * p.D[0] + qz * p.D[1]; P[i * 3 + 2] = qx * p.S[0] + qz * p.S[1]; } },
    });
    const sdf = g.sdf('fall_stone_sdf', framed, { dx: FCELL, box: [[FALL_BOX.s[0], FALL_BOX.y[0], FALL_BOX.t[0]], [FALL_BOX.s[1], FALL_BOX.y[1], FALL_BOX.t[1]]], band: 3, sweeps: 2 });
    return [flow, sdf, terrain];
  });
  const flowGeo = v.get('flow'), f = flowGeo.fields.get('stream'), [nx, nz] = f.dims, NN = nx * nz, DX = f.dx, x0 = f.origin[0], z0 = f.origin[2];
  const zb = f.layer('height'), h = f.layer('water'), u = f.layer('u'), w = f.layer('v'), foam = f.layer('foam'), pond = f.layer('pond');
  const tf = [...v.values()].map(x => x.fields?.get('terrain')).find(q => q?.layers.has('court'));
  const groundAt = (x, z) => { const fx = (x - tf.origin[0]) / tf.dx - 0.5, fz = (z - tf.origin[2]) / tf.dx - 0.5, a = Math.max(0, Math.min(tf.dims[0] - 2, Math.floor(fx))), b = Math.max(0, Math.min(tf.dims[1] - 2, Math.floor(fz))), uu = Math.min(1, Math.max(0, fx - a)), vv = Math.min(1, Math.max(0, fz - b)), H = tf.layer('height'), W = tf.dims[0];
    return (H[b * W + a] * (1 - uu) + H[b * W + a + 1] * uu) * (1 - vv) + (H[(b + 1) * W + a] * (1 - uu) + H[(b + 1) * W + a + 1] * uu) * vv; };
  const cellOf = (x, z) => Math.min(nz - 1, Math.max(0, Math.floor((z - z0) / DX))) * nx + Math.min(nx - 1, Math.max(0, Math.floor((x - x0) / DX)));
  const wet = Uint8Array.from(h, (d, i) => d > 0.003 && pond[i] < 0.5 ? 1 : 0);
  // the pool's level under the fall
  const nearPool = []; for (let i = 0; i < NN; i++) { const x = x0 + (i % nx + 0.5) * DX, z = z0 + (Math.floor(i / nx) + 0.5) * DX; if (wet[i] && Math.hypot(x - F.pool[0], z - F.pool[1]) < 0.3) nearPool.push(zb[i] + h[i]); }
  nearPool.sort((a, b) => a - b); const poolLevel = nearPool.length ? nearPool[nearPool.length >> 1] : F.sill + 0.05;
  // the lip: for every cell across it, the water furthest out on top of the falling stone (the brink)
  const strands = [];
  for (let tb = -1.1; tb < 1.1; tb += DX) {
    let best = -1, bs = -9;
    for (let i = 0; i < NN; i++) {
      if (!wet[i] || zb[i] < F.lip[1] - 0.2) continue;
      const x = x0 + (i % nx + 0.5) * DX, z = z0 + (Math.floor(i / nx) + 0.5) * DX, qx = x - lip[0], qz = z - lip[1], s = qx * D[0] + qz * D[1], t = qx * S[0] + qz * S[1];
      if (t < tb || t >= tb + DX || Math.abs(t) > 1.1 || s < -0.9 || s > 1.4) continue;
      if (s > bs) { bs = s; best = i; }
    }
    if (best < 0) continue;
    const hh = h[best], qxv = u[best] * hh, qzv = w[best] * hh, q = Math.hypot(qxv, qzv);
    if (hh < 0.004 || q < 2e-4) continue;
    let d = [qxv / q * 0.5 + D[0] * 0.5, qzv / q * 0.5 + D[1] * 0.5]; const l = Math.hypot(...d); d = [d[0] / l, d[1] / l];
    const x = x0 + (best % nx + 0.5) * DX, z = z0 + (Math.floor(best / nx) + 0.5) * DX, t = (x - lip[0]) * S[0] + (z - lip[1]) * S[1];
    const yb = 0.715 * Math.cbrt(q * q / G);      // the free overfall's brink (Rouse 1936): it leaves the edge at 0.715 of critical depth (daedala/solvers/swe overfallBrink)
    strands.push({ t, p: [x + d[0] * DX * 0.6, zb[best] + hh, z + d[1] * DX * 0.6], d, v: q / yb, h: yb, q, bed: zb[best] });
  }
  strands.sort((a, b) => a.t - b.t);
  // where they land (a first estimate: ballistic over the bed, onto the pool) and which stones they strike
  const land = [], hits = [];
  for (const sd of strands) {
    let p = sd.p.slice(), vel = [sd.d[0] * sd.v, 0, sd.d[1] * sd.v], struck = false;
    for (let k = 0; k < 900; k++) {
      vel[1] -= G * 0.005; p = [p[0] + vel[0] * 0.005, p[1] + vel[1] * 0.005, p[2] + vel[2] * 0.005]; const c = cellOf(p[0], p[2]);
      if (wet[c] && zb[c] + h[c] < poolLevel + 0.06 && p[1] <= zb[c] + h[c]) { land.push(p); break; }
      if (p[1] <= zb[c]) { if (!struck && poolLevel + 0.03 < zb[c] && zb[c] < sd.bed - 0.15) { hits.push([p[0], zb[c], p[2]]); struck = true; } p[1] = zb[c] + 0.01; vel = [sd.d[0] * 0.5, 0, sd.d[1] * 0.5]; }
    }
  }
  const foot = land.length ? [0, 1, 2].map(c => land.reduce((a, q) => a + q[c], 0) / land.length) : [F.foot[0], poolLevel, F.foot[2]];
  // ease the brink's staircase onto a smooth line (the solve's square cells cross the lip at an angle)
  { const so = strands.map(sd => (sd.p[0] - lip[0]) * D[0] + (sd.p[2] - lip[1]) * D[1]), ys = strands.map(sd => sd.p[1]);
    const smooth = (a, k) => a.map((_, i) => { let sum = 0, c = 0; for (let j = Math.max(0, i - k); j <= Math.min(a.length - 1, i + k); j++) { sum += a[j]; c++; } return sum / c; });
    const yMax = ys.map((_, i) => Math.max(...ys.slice(Math.max(0, i - 2), i + 3)));
    const s2 = smooth(so, 2), y2 = smooth(yMax, 2);
    strands.forEach((sd, i) => { sd.p = [lip[0] + D[0] * s2[i] + S[0] * sd.t, y2[i], lip[1] + D[1] * s2[i] + S[1] * sd.t]; }); }
  const lipFlow = strands.reduce((a, sd) => a + sd.q, 0) * DX;
  const lipP = strands.flatMap(sd => sd.p), lipAux = strands.flatMap(sd => [sd.d[0], sd.d[1], sd.t, sd.v, sd.h, sd.q, sd.bed]);
  // the tongue: the first hand's breadth of each strand's fall, a glassy sheet rounding the lip
  const M = 7, TAU = 0.13, qs = strands.map(sd => sd.q).sort((a, b) => a - b), qref = Math.max(qs[Math.floor(qs.length * 0.8)] ?? 1e-6, 1e-6), TP = [], TA = [], TI = [];
  strands.forEach((sd, i) => {
    const back = [sd.p[0] - sd.d[0] * DX * 1.6, sd.p[1], sd.p[2] - sd.d[1] * DX * 1.6];
    for (let k = 0; k <= M; k++) {
      const tau = TAU * (k - 1) / (M - 1);
      if (k === 0) { TP.push(back[0], sd.p[1] + 0.004, back[2]); TA.push(0, sd.t, Math.min(sd.q / qref, 1.5), sd.h); continue; }
      TP.push(sd.p[0] + sd.d[0] * sd.v * tau, sd.p[1] - 0.5 * G * tau * tau, sd.p[2] + sd.d[1] * sd.v * tau); TA.push(tau, sd.t, Math.min(sd.q / qref, 1.5), sd.h);
    }
  });
  for (let i = 0; i + 1 < strands.length; i++) { if (strands[i + 1].t - strands[i].t > DX * 2.5) continue; for (let k = 0; k < M; k++) { const a = i * (M + 1) + k, b = a + 1, c = a + M + 1, d = c + 1; TI.push(a, c, b, b, c, d); } }
  // the pool below, on the fall's cells: level, velocity along s and t, depth (none on the stone's face or the stones in the fall)
  const poolAux = new Float32Array(ns * nt * 4);
  for (let j = 0; j < nt; j++) for (let i = 0; i < ns; i++) {
    const s = FALL_BOX.s[0] + (i + 0.5) * FCELL, t = FALL_BOX.t[0] + (j + 0.5) * FCELL, [x, z] = world(s, t), c = cellOf(x, z), eta = zb[c] + h[c];
    if (!(wet[c] && eta < poolLevel + 0.06 && !(zb[c] > F.lip[1] - 0.2))) continue;
    poolAux.set([eta, u[c] * D[0] + w[c] * D[1], u[c] * S[0] + w[c] * S[1], h[c]], (j * ns + i) * 4);
  }
  // the stonework's distance field (Daedala's sdf op, in the fall's frame) joined with the ground's, normals in world axes
  const sv = v.get('fall_stone_sdf').fields.get('sdf'), [sx, sy, sz] = sv.dims, sd3 = sv.layer('sdf');
  if (sx !== ns || sy !== ny || sz !== nt) throw new Error(`fall sdf is ${sv.dims}, want ${[ns, ny, nt]}`);
  const dist = new Float32Array(ns * nt * ny);
  for (let k = 0; k < ny; k++) for (let j = 0; j < nt; j++) for (let i = 0; i < ns; i++) {
    const s = FALL_BOX.s[0] + (i + 0.5) * FCELL, t = FALL_BOX.t[0] + (j + 0.5) * FCELL, y = FALL_BOX.y[0] + (k + 0.5) * FCELL, [x, z] = world(s, t);
    const g0 = groundAt(x, z), gx = (groundAt(x + 0.01, z) - groundAt(x - 0.01, z)) / 0.02, gz = (groundAt(x, z + 0.01) - groundAt(x, z - 0.01)) / 0.02;
    const dg = (y - g0) / Math.sqrt(1 + gx * gx + gz * gz), ds = sd3[(j * sy + k) * sx + i];
    dist[(k * nt + j) * ns + i] = Math.min(ds, dg);
  }
  const sdf8 = new Uint8Array(ns * nt * ny * 4), at = (i, j, k) => dist[(Math.min(ny - 1, Math.max(0, k)) * nt + Math.min(nt - 1, Math.max(0, j))) * ns + Math.min(ns - 1, Math.max(0, i))];
  let solid = 0;
  for (let k = 0; k < ny; k++) for (let j = 0; j < nt; j++) for (let i = 0; i < ns; i++) {
    const gs = (at(i + 1, j, k) - at(i - 1, j, k)) / 2, gt = (at(i, j + 1, k) - at(i, j - 1, k)) / 2, gy = (at(i, j, k + 1) - at(i, j, k - 1)) / 2;
    let n = [gs * D[0] + gt * S[0], gy, gs * D[1] + gt * S[1]]; const l = Math.hypot(...n) || 1; n = n.map(q => q / l);
    const o = ((k * nt + j) * ns + i) * 4, d = at(i, j, k); if (d < 0) solid++;
    sdf8[o] = Math.round(n[0] * 127.5 + 127.5); sdf8[o + 1] = Math.round(n[1] * 127.5 + 127.5); sdf8[o + 2] = Math.round(n[2] * 127.5 + 127.5); sdf8[o + 3] = Math.max(0, Math.min(255, Math.round(d / FRANGE * 127.5 + 127.5)));
  }
  writeRaw('fall_sdf.bin', sdf8);
  // the water on the fall's face and on the stones in the fall belongs to the fall (drawn as particles), not to the stream's surface
  const face = new Uint8Array(NN);
  for (let k = 1; k < nz - 1; k++) for (let i = 1; i < nx - 1; i++) {
    const c = k * nx + i; if (!wet[c]) continue;
    const x = x0 + (i + 0.5) * DX, z = z0 + (k + 0.5) * DX, qx = x - lip[0], qz = z - lip[1], s = qx * D[0] + qz * D[1], t = qx * S[0] + qz * S[1];
    if (Math.abs(t) > 1.1 || s < -0.9 || s > 1.4) continue;
    const eta = zb[c] + h[c], upper = zb[c] > F.lip[1] - 0.2;
    const ex = (zb[c + 1] + h[c + 1] - zb[c - 1] - h[c - 1]) / (2 * DX), ez = (zb[c + nx] + h[c + nx] - zb[c - nx] - h[c - nx]) / (2 * DX), steep = Math.hypot(ex, ez);
    if ((!upper && eta > poolLevel + 0.05 && s > L.FALL_WORK.cut_back - 0.1) || (upper && steep > 1.2)) face[c] = 1;
  }
  // the stream's wetness for the ground and pebbles (depth / 0.25 m, dampness spreading a hand's breadth from the water)
  const DEPTH_MAX = 0.25, damp = Float32Array.from(wet); for (let it = 0; it < 4; it++) { const nxt = damp.slice(); for (let k = 1; k < nz - 1; k++) for (let i = 1; i < nx - 1; i++) { const c = k * nx + i; nxt[c] = Math.max(damp[c], 0.8 * Math.max(damp[c - 1], damp[c + 1], damp[c - nx], damp[c + nx])); } damp.set(nxt); }
  const map = new Uint8Array(NN * 2); for (let i = 0; i < NN; i++) { map[i * 2] = Math.round(Math.min(1, (pond[i] > 0.5 ? 0 : h[i]) / DEPTH_MAX) * 255); map[i * 2 + 1] = Math.round(Math.min(1, damp[i]) * 255); }
  writeRaw('stream_map.bin', map);
  writePart('stream', [
    ['stream_live', { bed: { data: zb, item: 1, type: 'float32' }, water: { data: h, item: 1, quant: true }, u: { data: u, item: 1, quant: true }, v: { data: w, item: 1, quant: true }, foam: { data: foam, item: 1, quant: true }, pond: { data: Uint8Array.from(pond, q => q > 0.5 ? 1 : 0), item: 1, type: 'uint8' }, face: { data: face, item: 1, type: 'uint8' } },
      { kind: 'grid', nx, nz, dx: DX, x0, z0, manning: 0.035, source: { at: F.spring, radius: F.spring_r * 0.6, flow: F.flow }, hold: L.WATER, note: 'the steady stream (Daedala shallow op, 75 s): the live solve in the page starts from it' }],
    ['fall_lip', { P: { data: lipP, item: 3 }, aux: { data: lipAux, item: 7 } }, { kind: 'points', aux: 'direction x, z; place across the lip t (m); speed (m/s); depth (m); flow per metre of lip (m2/s); height of the lip stone under it (m)', cell: DX }],
    ['fall_tongue', { P: { data: TP, item: 3 }, aux: { data: TA, item: 4 }, idx: { data: TI, item: 1, type: 'uint32' } }, { kind: 'water', aux: 'seconds since leaving the lip, place across the lip (m), share of the flow, depth at the lip (m)', seconds: TAU }],
    ['fall_pool', { aux: { data: poolAux, item: 4 } }, { kind: 'grid', w: ns, h: nt, aux: 'water level (m; 0 = no water here), velocity along s and t (m/s), depth (m)', note: 'rows run across t, columns along s' }],
  ], {
    stream: { map: { file: 'stream_map.bin', w: nx, h: nz, x0, z0, cell: DX, depth_max: DEPTH_MAX, note: 'rg8: water depth / depth_max, dampness 0..1' }, lip: F.lip, foot, pool_level: poolLevel, fall_width: strands.length ? strands[strands.length - 1].t - strands[0].t : 0, flow_litres: F.flow * 1000 },
    fall: { lip: [lip[0], F.lip[1], lip[1]], dir: D, box: FALL_BOX, res: [ns, nt, ny], cell: FCELL, range: FRANGE, sdf: 'fall_sdf.bin', pool_level: poolLevel, flow_litres: lipFlow * 1000, lip_cell: DX, foot, strikes: hits.filter((_, i) => i % 3 === 0),
      note: 's: out from the lip along dir; t: to the left facing the fall. fall_sdf.bin: rgba8 [y][t][s], rgb = world normal * 0.5 + 0.5, a = distance / range * 0.5 + 0.5 (Daedala sdf op + the ground)' },
  });
  log(`  stream ${nx}x${nz} cells, pool at ${poolLevel.toFixed(3)} m; lip: ${strands.length} strands, ${(lipFlow * 1000).toFixed(1)} l/s, ${hits.length} strike a stone, land ${Math.hypot(foot[0] - lip[0], foot[2] - lip[1]).toFixed(2)} m out; fall sdf ${ns}x${nt}x${ny}, ${(100 * solid / dist.length).toFixed(0)}% solid`);
}

// ---------------------------------------------------------------- compress: the tiles' normal maps made smaller for the page:
// three channels (the height in alpha is not read by the page) and lossy WebP at q 92, kept only if
// the root-mean-square error over the tile stays under 5/255 (about two degrees of a normal); atlases and data maps are untouched.
async function compressStep() {
  const { readdirSync, statSync, renameSync, rmSync, mkdtempSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const dir = new URL('./web/public/data/garden/tex/', import.meta.url).pathname, tmp = mkdtempSync(join(tmpdir(), 'garden-compress-'));
  let before = 0, after = 0, kept = 0;
  for (const f of readdirSync(dir).filter(f => /_n\.webp$/.test(f))) {
    const src = join(dir, f), png = join(tmp, f + '.png'), rgb = join(tmp, f + '.rgb.png'), out = join(tmp, f), back = join(tmp, f + '.back.png');
    execFileSync('dwebp', [src, '-o', png], { stdio: 'ignore' });
    execFileSync('magick', [png, '-alpha', 'off', rgb], { stdio: 'ignore' });
    execFileSync('cwebp', ['-q', '92', '-m', '6', '-sharp_yuv', rgb, '-o', out], { stdio: 'ignore' });
    execFileSync('dwebp', [out, '-o', back], { stdio: 'ignore' });
    let rmse = 1; try { execFileSync('magick', ['compare', '-metric', 'RMSE', rgb, back, 'null:'], { stdio: 'pipe' }); rmse = 0; } catch (e) { rmse = parseFloat(String(e.stderr).match(/\(([\d.e-]+)\)/)?.[1] ?? '1'); }
    const a = statSync(src).size, b = statSync(out).size; before += a;
    if (rmse <= 5 / 255 && b < a) { renameSync(out, src); after += b; kept++; } else after += a;
  }
  rmSync(tmp, { recursive: true, force: true });
  log(`  tiles' normal maps: ${(before / 1e6).toFixed(1)} -> ${(after / 1e6).toFixed(1)} MB (${kept} re-encoded, RMSE within 5/255)`);
}

const STEPS = { terrain: terrainStep, rocks: rocksStep, packs: packsStep, ao: aoStep, stream: streamStep, compress: compressStep };
const SCENE_STEPS = ['plants', 'ground', 'models', 'water'];
const want = process.argv.slice(2);
const t0 = performance.now();
for (const [name, fn] of Object.entries(STEPS)) if (name !== 'compress' && (!want.length || want.includes(name))) { log(`${name}:`); await fn(); }
// (with this process's flags, so a --import that points 'daedala' at DAEDALA_DIR holds in the step too)
for (const h of SCENE_STEPS) if (want.includes(h)) { log(`${h} (scenes/${h}.bake.ts):`); execFileSync(process.execPath, [...process.execArgv, `scenes/${h}.bake.ts`], { stdio: 'inherit' }); }
if (want.includes('compress')) { log('compress:'); await compressStep(); }
const m = mergeManifest();
log(`garden.json: ${Object.keys(m).join(', ')}; ${Object.keys(m.packs).length} packs; ${((performance.now() - t0) / 1000).toFixed(1)} s`);
await closeGpu?.();
process.exit(0);
