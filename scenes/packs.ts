// Write the garden's plants, ground cover and backdrop as the data packs a three.js page loads: raw little-endian arrays,
// one .bin a pack, listed in a manifest (garden.json): packs[name] = { file, bytes, arrays: { key: [dtype, itemSize, offset,
// count] }, quant?, ...meta }. Float arrays named in QUANT are stored as uint16 steps between each column's min and max (the
// page turns them back into floats); unit vectors as int8 x 4.
//
//   node --import ./tools/register.mjs scenes/packs.ts <out-dir>
//
// If <out-dir>/garden.json exists, the packs are merged into it: entries this does not write (terrain, stones, water...) stay,
// and the per-vertex occlusion packs of the wood it replaces are dropped (they belong to the old meshes).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { graph, cook } from 'daedala';
import { writePart, madeFrom } from './lib/pack.ts';
import * as L from './layout.ts';
import { buildTrees } from './trees.ts';
import { buildShrubs } from './shrubs.ts';
import { buildBamboo } from './bamboo.ts';
import { buildGround } from './ground.ts';
import { buildBackdrop } from './backdrop.ts';

const QUANT = new Set(['P', 'uv', 'wind', 'aux', 'misc']);
type Arr = { data: ArrayLike<number>, item: number, type?: 'float32' | 'int8' | 'uint32' };

// one pack: arrays in order, each 4-byte aligned; quantised where asked
function pack(arrays: Record<string, Arr>) {
  const parts: Uint8Array[] = [], table: Record<string, any> = {}, quant: Record<string, any> = {};
  let off = 0;
  for (const [k, a] of Object.entries(arrays)) {
    const count = a.data.length / a.item;
    let bytes: Uint8Array, dtype: string;
    if (a.type === 'int8') { const b = Int8Array.from(a.data); bytes = new Uint8Array(b.buffer); dtype = 'int8'; }
    else if (a.type === 'uint32') { const b = Uint32Array.from(a.data); bytes = new Uint8Array(b.buffer); dtype = 'uint32'; }
    else if (QUANT.has(k) && count) {
      const lo = Array(a.item).fill(Infinity), hi = Array(a.item).fill(-Infinity);
      for (let i = 0; i < a.data.length; i++) { const c = i % a.item; lo[c] = Math.min(lo[c], a.data[i]); hi[c] = Math.max(hi[c], a.data[i]); }
      const span = lo.map((v, c) => (hi[c] > v ? hi[c] - v : 1)), q = new Uint16Array(a.data.length);
      for (let i = 0; i < a.data.length; i++) { const c = i % a.item; q[i] = Math.round((a.data[i] - lo[c]) / span[c] * 65535); }
      quant[k] = [lo, lo.map((v, c) => v + span[c])]; bytes = new Uint8Array(q.buffer); dtype = 'uint16';
    } else { const b = Float32Array.from(a.data); bytes = new Uint8Array(b.buffer); dtype = 'float32'; }
    const pad = (4 - (off % 4)) % 4; if (pad) { parts.push(new Uint8Array(pad)); off += pad; }
    table[k] = [dtype, a.item, off, count]; parts.push(bytes); off += bytes.length;
  }
  const blob = new Uint8Array(off); let o = 0; for (const p of parts) { blob.set(p, o); o += p.length; }
  return { blob, table, quant };
}

// helpers over cooked geometry
const has = (g, k) => g.points.has(k), attr = (g, k) => g.points.data(k), n = g => g.pointCount;
const zeros = g => new Float32Array(n(g));
const n8 = (v: ArrayLike<number>) => { const m = v.length / 3, o = new Int8Array(m * 4); for (let i = 0; i < m; i++) { const l = Math.hypot(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]) || 1; for (let c = 0; c < 3; c++) o[i * 4 + c] = Math.max(-127, Math.min(127, Math.round(v[i * 3 + c] / l * 127))); } return o; };
const cols = (g, names: (string | ArrayLike<number>)[]) => { const m = n(g), o = new Float32Array(m * names.length); names.forEach((k, c) => { const d = typeof k === 'string' ? (has(g, k) ? attr(g, k) : zeros(g)) : k; for (let i = 0; i < m; i++) o[i * names.length + c] = d[i]; }); return o; };
// triangles, wound counter-clockwise seen from the side the normals face (three.js's front faces)
function triangles(g) {
  const out: number[] = [];
  for (let p = 0; p < g.primCount; p++) { const s = g.primStart[p], e = g.primStart[p + 1]; for (let k = s + 1; k + 1 < e; k++) out.push(g.vertPoint[s], g.vertPoint[k], g.vertPoint[k + 1]); }
  if (has(g, 'N')) {
    const P = g.P, N = attr(g, 'N'); let score = 0;
    for (let t = 0; t < out.length; t += 3) {
      const [a, b, c] = [out[t], out[t + 1], out[t + 2]], u = [0, 1, 2].map(q => P[b * 3 + q] - P[a * 3 + q]), v = [0, 1, 2].map(q => P[c * 3 + q] - P[a * 3 + q]);
      const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      score += Math.sign(f[0] * (N[a * 3] + N[b * 3] + N[c * 3]) + f[1] * (N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1]) + f[2] * (N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]));
    }
    if (score < 0) for (let t = 0; t < out.length; t += 3) { const x = out[t + 1]; out[t + 1] = out[t + 2]; out[t + 2] = x; }
  }
  return out;
}
// the tubes of a swept mesh (connected pieces), for per-tube values
function pieces(g) {
  const parent = Int32Array.from({ length: n(g) }, (_, i) => i), find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  for (let p = 0; p < g.primCount; p++) { const a = find(g.vertPoint[g.primStart[p]]); for (let k = g.primStart[p] + 1; k < g.primStart[p + 1]; k++) { const b = find(g.vertPoint[k]); if (a !== b) parent[b] = a; } }
  return Int32Array.from({ length: n(g) }, (_, i) => find(i));
}

// bark: u wraps a whole number of times round each tube so the tile keeps its size on thick and thin wood; v in tiles along
function barkUv(g, tile: number) {
  const piece = pieces(g), ps = attr(g, 'pscale'), cv = attr(g, 'curvev'), arc = has(g, 'arc') ? attr(g, 'arc') : attr(g, 'height'), r = new Map<number, number>();
  for (let i = 0; i < n(g); i++) r.set(piece[i], Math.max(r.get(piece[i]) ?? 0, ps[i]));
  const uv = new Float32Array(n(g) * 2);
  for (let i = 0; i < n(g); i++) { uv[i * 2] = cv[i] * Math.max(1, Math.round(6.2832 * r.get(piece[i])! / tile)); uv[i * 2 + 1] = arc[i] / tile; }
  return uv;
}
const wood = (g, uv, wind: string[]) => ({ P: { data: g.P, item: 3 }, N: { data: n8(attr(g, 'N')), item: 4, type: 'int8' as const }, uv: { data: uv, item: 2 }, wind: { data: cols(g, wind), item: wind.length }, idx: { data: triangles(g), item: 1, type: 'uint32' as const } });
const sprays = g => ({ P: { data: g.P, item: 3 }, axis: { data: n8(attr(g, 'axis')), item: 4, type: 'int8' as const }, N: { data: n8(attr(g, 'N')), item: 4, type: 'int8' as const },
  hull: { data: n8(attr(g, 'hull')), item: 4, type: 'int8' as const }, misc: { data: cols(g, ['size', 'variant', 'path', 'height', 'depth', 'tint']), item: 6 } });
const mesh = g => ({ P: { data: g.P, item: 3 }, N: { data: n8(attr(g, 'N')), item: 4, type: 'int8' as const }, idx: { data: triangles(g), item: 1, type: 'uint32' as const } });
const MISC = 'size, variant, path (m of wood to the root), height above the base, depth inside the canopy, tint';

export async function writePacks() {
  const here = dirname(fileURLToPath(import.meta.url));
  const scene = graph('garden-packs', g => {
    const t = buildTrees(g), s = buildShrubs(g), b = buildBamboo(g), gr = buildGround(g), bd = buildBackdrop(g);
    g.output(t.a.wood, t.a.sprays, t.b.wood, t.b.sprays, t.c.wood, t.c.sprays, t.pine.wood, t.pine.sprays, s.body, s.shoots, b.wood, b.sprays,
      gr.ferns, gr.sasa, gr.lilies, gr.leaves, gr.petals, bd.hills, bd.trunks, bd.plumes);
  });
  scene.file = join(here, 'packs.ts');
  const { values } = await cook(scene, { cacheDir: join(here, '../.daedala/cache/'), log: () => {} });
  madeFrom(scene);
  const v = name => values.get(name);
  const out: [string, Record<string, Arr>, Record<string, any>][] = [];
  const trees: [string, string, L.TreeSpec, number][] = [['maple_a', 'maple', L.MAPLE_A, 0.3], ['maple_b', 'maple', L.MAPLE_B, 0.3], ['cherry', 'cherry', L.CHERRY, 0.3], ['pine', 'pine', L.PINE, 0.45]];
  for (const [name, kind, spec, tile] of trees) {
    const w = v(`${name}_wood`), sp = v(`${name}_canopy`), y0 = sp.P[1] - attr(sp, 'height')[0];
    out.push([`${name}_wood`, wood(w, barkUv(w, tile), ['path', 'height', 'order', 'pscale']), { kind: 'wood', tree: kind }]);
    out.push([`${name}_sprays`, sprays(sp), { kind: 'sprays', tree: kind, base: [spec.x, y0, spec.z], height: spec.height, misc: MISC }]);
  }
  out.push(['azalea_body', mesh(v('dome_bodies')), { kind: 'mesh' }]);
  out.push(['azalea_sprays', sprays(v('shoots')), { kind: 'sprays', tree: 'azalea', base: [0, 0, 0], height: 1.0 }]);
  {
    const w = v('bamboo_wood'), cv = attr(w, 'curvev'), h = attr(w, 'height'), uv = new Float32Array(n(w) * 2);
    for (let i = 0; i < n(w); i++) { uv[i * 2] = cv[i]; uv[i * 2 + 1] = h[i] / 0.2; }   // u once round the culm; v in metres up it (a 0.2 m tile)
    let y0 = Infinity; for (let i = 1; i < w.P.length; i += 3) y0 = Math.min(y0, w.P[i]);
    out.push(['bamboo_wood', wood(w, uv, ['path', 'height', 'order']), { kind: 'wood', tree: 'bamboo' }]);
    out.push(['bamboo_sprays', sprays(v('sprays')), { kind: 'sprays', tree: 'bamboo', base: [0, y0, 0], height: 8.6 }]);
  }
  out.push(['fern_sprays', sprays(v('fern_fronds')), { kind: 'sprays', tree: 'fern', base: [0, 0, 0], height: 1.0 }]);
  out.push(['sasa_sprays', sprays(v('dwarf_bamboo')), { kind: 'sprays', tree: 'sasa', base: [0, 0, 0], height: 1.0 }]);
  { const l = v('lily_pads'), x = cols(l, [l.P.filter((_, i) => i % 3 === 0), l.P.filter((_, i) => i % 3 === 1), l.P.filter((_, i) => i % 3 === 2), 'scale', 'yaw', 'flower']); out.push(['lily_pads', { inst: { data: x, item: 6 } }, { kind: 'instances', inst: 'x, y, z, scale, yaw degrees, flower' }]); }
  const litter = g => { const o = attr(g, 'orient'); return cols(g, [0, 1, 2].map(c => g.P.filter((_, i) => i % 3 === c)).concat([0, 1, 2, 3].map(c => o.filter((_, i) => i % 4 === c))).concat(['size', 'variant', 'tint', 'tree', 'onwater'] as any)); };
  out.push(['fallen_leaves', { inst: { data: litter(v('fallen_leaves')), item: 12 } }, { kind: 'instances', inst: 'x, y, z, quaternion xyzw, size, variant, tint, tree (0 red, 1 gold), on water' }]);
  out.push(['fallen_petals', { inst: { data: litter(v('cherry_fallen')), item: 12 } }, { kind: 'instances', inst: 'x, y, z, quaternion xyzw, size, variant, tint, tree, on water' }]);
  out.push(['hills', mesh(v('hills')), { kind: 'mesh' }]);
  {
    const w = v('trunk_tubes'), cv = attr(w, 'curvev'), h = attr(w, 'height'), uv = new Float32Array(n(w) * 2);
    for (let i = 0; i < n(w); i++) { uv[i * 2] = cv[i] * 2; uv[i * 2 + 1] = h[i] / 0.45; }
    out.push(['cedar_wood', wood(w, uv, ['path', 'height', 'order']), { kind: 'wood', tree: 'cedar' }]);
    out.push(['cedar_sprays', sprays(v('plumes')), { kind: 'sprays', tree: 'cedar', base: [0, 0, 0], height: 14.0 }]);
  }

  return writePart('packs', out.map(([name, arrays, meta]) => [name, arrays as any, meta]));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const t0 = Date.now();
  for (const line of await writePacks()) console.log(line);
  console.log(`packs written in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  process.exit(0);
}
