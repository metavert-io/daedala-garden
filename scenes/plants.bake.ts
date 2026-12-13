// The garden's plants, made by Daedala: every foliage atlas (leaves, flowers, needles, fronds and bare twigs modelled as geometry
// by the twig op and photographed face-on by bake), the plan of the fern fronds, the wood textures (bark and bamboo as seamless
// noise tiles), and the packs of the ground's blades (with one record per blade) and the irises in flower.
//
//   node --import ./tools/register.mjs scenes/plants.bake.ts                      everything (about ten minutes)
//   node --import ./tools/register.mjs scenes/plants.bake.ts --only maple,fern    some of it: atlas names, 'tiles', 'packs'
//
// Writes web/public/data/garden/tex/<atlas>_a.webp, _b.webp, fern_pinna_a/_b.webp, fern_fronds.json, <tile>_c.webp, _n.webp,
// and the packs blades, iris_flower, iris_blooms (web/public/data/garden/parts/plants.json). Pictures go through PNG
// (.daedala/png/) and cwebp: lossless for _a (data under transparent texels), near-lossless 40 for _b when no texel moves by more
// than 4/255 (lossless otherwise), lossless for the tiles' _n, -q 90 for their colour.
//
// Atlas channels (as web/src/garden/foliage.js reads them): _a R shading (the leaf colour times R * 1.35..1.38: shade with the sky's occlusion),
// G leaf id, B wood (0 leaf, 0.5 petal, 1 wood), A coverage; _b R, G normal x, y (x right, y up the picture) as n * 0.5 + 0.5,
// B thickness (1 one thin blade, lower through overlaps and veins, 0 on wood). Cells left to right, top to bottom, the stem at
// the bottom-centre (0.012 up the cell); maple_leaf and petal (litter and falling leaves) number their cells from the bottom-left.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { graph, cook, clearMemo, writeImage } from 'daedala';
import { writePart, DATA, n8, madeFrom } from './lib/pack.ts';
import { buildGround } from './ground.ts';
import { buildIris } from './plants-iris.ts';
import { buildTile, TILES } from './plants-tiles.ts';

const ROOT = new URL('..', import.meta.url).pathname, TEX = join(DATA, 'tex'), PNG = join(ROOT, '.daedala', 'png'), CACHE = join(ROOT, '.daedala', 'cache');
const args = process.argv.slice(2), only = args.includes('--only') ? new Set(args[args.indexOf('--only') + 1].split(',')) : null;
const want = (k: string) => !only || only.has(k);
const t0 = Date.now(), log = (...a: any[]) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s]`, ...a);
mkdirSync(TEX, { recursive: true }); mkdirSync(PNG, { recursive: true });

// name: twig preset, cells, pixels, occlusion in R (gain, power: R = shade * (1 - gain * (1 - sky)^power)), cell order
type Atlas = { preset: string, grid: [number, number], res: [number, number], ao?: [number, number], litter?: boolean, n?: number, soft?: [number, number], slab?: number, aoPetal?: number };
const ATLASES: Record<string, Atlas> = {
  maple: { preset: 'maple', grid: [2, 2], res: [2048, 2048], slab: 0.006 },
  maple_bare: { preset: 'maple_bare', grid: [2, 2], res: [2048, 2048], ao: [0.4, 1] },
  cherry: { preset: 'cherry', grid: [2, 2], res: [2048, 2048], ao: [0.5, 1] },               // top row blossom, bottom row leaf
  cherry_bare: { preset: 'cherry_bare', grid: [2, 2], res: [2048, 2048], ao: [0.4, 1] },
  pine: { preset: 'pine', grid: [2, 2], res: [2048, 2048], slab: 0.002 },                     // cell 2: the tuft seen from above; needles let the sky through beneath them
  bamboo: { preset: 'bamboo', grid: [2, 2], res: [1024, 1024] },
  azalea: { preset: 'azalea', grid: [2, 2], res: [1024, 1024], slab: 0.003 },
  azalea_flower: { preset: 'azalea_flower', grid: [2, 2], res: [1024, 1024], slab: 0.008, aoPetal: 0.35 },   // the funnels' throats are not that dark under an open sky
  cedar: { preset: 'cedar', grid: [2, 2], res: [1024, 1024], ao: [0.55, 1.3], soft: [3, 1.8] },   // needle-fine: normals and thickness by the branchlet, not the needle
  fern: { preset: 'fern', grid: [4, 1], res: [2048, 1024] },
  fern_pinna: { preset: 'fern_pinna', grid: [2, 4], res: [1024, 1024], n: 8 },
  maple_leaf: { preset: 'maple_leaf', grid: [2, 2], res: [1024, 1024], litter: true },
  petal: { preset: 'petal', grid: [2, 2], res: [512, 512], litter: true },
};
const LAYERS = ['alpha', 'normal', 'thickness', 'occlusion', 'shade', 'leafid', 'wood'];

// Gaussian smoothing of some layers over the covered texels only (weighted by coverage): a cedar plume seen from afar shades as
// branchlets, not as needles that sparkle. Returns a copy of the field with those layers replaced.
function soften(geo: any, names: string[], r: number, sigma: number) {
  const out = geo.clone(), f = [...out.fields.values()][0], [W, H] = f.dims, a = f.layer('alpha');
  const k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  for (const name of names) {
    const d = f.layer(name), res = new Float32Array(d.length);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let s = 0, w = 0;
      for (let j = -r; j <= r; j++) { const yy = y + j; if (yy < 0 || yy >= H) continue; for (let i = -r; i <= r; i++) { const xx = x + i; if (xx < 0 || xx >= W) continue; const q = yy * W + xx, m = a[q] * k[i + r] * k[j + r]; s += d[q] * m; w += m; } }
      res[y * W + x] = w > 1e-6 ? s / w : d[y * W + x];
    }
    f.setLayer(name, res);
  }
  return out;
}

function webp(png: string, out: string, lossless: boolean) {
  execFileSync('cwebp', ['-quiet', ...(lossless ? ['-lossless', '-exact', '-z', '8'] : ['-q', '90', '-m', '6']), png, '-o', out]);
  return statSync(out).size;
}
// normals and thickness (no alpha): near-lossless at 40 is about half the size of lossless; kept only if no texel of any channel
// moves by more than 4/255 from the picture Daedala wrote (else lossless)
const rgba = (file: string) => execFileSync('magick', [file, '-depth', '8', 'RGBA:-'], { maxBuffer: 1 << 28 });
function webpNear(png: string, out: string) {
  execFileSync('cwebp', ['-quiet', '-lossless', '-near_lossless', '40', '-z', '8', png, '-o', out]);
  const a = rgba(png), b = rgba(out); let worst = 0;
  for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (d > worst) worst = d; }
  if (worst > 4) { webp(png, out, true); return { bytes: statSync(out).size, worst, near: false }; }
  return { bytes: statSync(out).size, worst, near: true };
}

const plans: Record<number, any> = {};
for (const [name, A] of Object.entries(ATLASES)) {
  if (!want(name)) continue;
  const n = A.n ?? A.grid[0] * A.grid[1];
  // litter atlases are read from the bottom-left (variant 0 bottom-left, 1 bottom-right, 2 top-left, 3 top-right)
  const cellOf = (v: number) => (A.litter ? (A.grid[1] - 1 - Math.floor(v / A.grid[0])) * A.grid[0] + (v % A.grid[0]) : v);
  let size: number[] = [];
  const G = graph(`plants_${name}`, g => {
    const cells = Array.from({ length: n }, (_, v) => g.twig(`${name}_${v}`, { preset: A.preset, variant: v, cell: cellOf(v) }));
    const probe = g.merge(`${name}_cells`, cells);
    g.output(probe);
  });
  G.file = join(ROOT, 'scenes', 'plants.bake.ts');
  const r = await cook(G, { cacheDir: CACHE, log: () => {} });
  for (let v = 0; v < n; v++) { const d = r.values.get(`${name}_${v}`).detail.twig; size = d.size; if (name === 'fern') plans[v] = d.plan; }
  const [w, h] = size, [gain, pow] = A.ao ?? [0.8, 1];
  const B = graph(`plants_${name}_bake`, g => {
    const cells = Array.from({ length: n }, (_, v) => g.twig(`${name}_${v}`, { preset: A.preset, variant: v, cell: cellOf(v) }));
    g.output(g.bake(`${name}_atlas`, g.merge(`${name}_cells`, cells), { view: 'front', mode: 'atlas', cells: A.grid, frame: [-w / 2, 0, w / 2, h], res: A.res, samples: 4, layers: LAYERS, thicknessAttrib: 'thick', sums: ['woodx'], occlusion: { radius: w / 12, dirs: 16, ...(A.slab ? { slab: A.slab } : {}) } }));
  });
  B.file = G.file;
  const rb = await cook(B, { cacheDir: CACHE, log: () => {} }), raw = rb.values.get(`${name}_atlas`), at = A.soft ? soften(raw, ['normal_x', 'normal_y', 'thickness'], ...A.soft) : raw, levels = r.values.get(`${name}_0`).detail.twig.levels;
  const woodm = (a: (k: string) => number) => (levels === 3 ? Math.min(1, Math.max(0, a('wood') * 2 - 1)) : a('wood'));
  const pa = join(PNG, `${name}_a.png`), pb = join(PNG, `${name}_b.png`);
  // R: shade darkened where the sky is hidden (petals by their own gain where the atlas has one)
  const petalW = (a: (k: string) => number) => (levels === 3 && A.aoPetal !== undefined ? Math.max(0, 1 - Math.abs(a('wood') - 0.5) * 4) : 0);
  writeImage(at, { r: a => { const g2 = gain + ((A.aoPetal ?? gain) - gain) * petalW(a); return a('shade') * (1 - g2 * Math.max(0, 1 - a('occlusion')) ** pow); }, g: 'leafid', b: 'wood', a: 'alpha' }, pa);
  writeImage(at, { r: ['normal_x', -1, 1], g: ['normal_y', -1, 1], b: a => { const wm = woodm(a); return (1 - wm) * Math.exp(-0.6 * Math.max(a('thickness') - 1, 0)) * (1 - 0.5 * Math.min(1, Math.max(0, a('woodx_sum') - wm))); } }, pb);
  const sa = webp(pa, join(TEX, `${name}_a.webp`), true), nb = webpNear(pb, join(TEX, `${name}_b.webp`));
  log(`${name}: ${A.res.join(' x ')}, cells ${A.grid.join(' x ')} of ${w.toFixed(3)} x ${h.toFixed(3)} m, coverage ${at.detail.bake.coverage.join(' ')}, ${at.detail.bake.triangles} triangles; a ${(sa / 1e6).toFixed(2)} MB, b ${(nb.bytes / 1e6).toFixed(2)} MB (${nb.near ? 'near-lossless' : 'lossless'}, worst ${nb.worst}/255)`);
  clearMemo();
}

// the plan of the fern fronds: where the rachis runs and every pinna sits in each cell of the fern atlas (fronds.js builds real
// fronds near the camera from it, leaflet by leaflet, cut from fern_pinna), in fractions of the cell (u from the left, v up)
if (Object.keys(plans).length === 4) {
  const [cw, ch] = [0.14, 0.56], [pw, ph] = [0.072, 0.036], uv = (x: number, y: number) => [+(x / cw + 0.5).toFixed(5), +(y / ch).toFixed(5)];
  const out = {
    about: 'Each cell of the fern atlas as a plan. rachis: points up the stem [u, v, radius in cm]. pinnae: [u, v of the foot, u, v of the tip, length in cm, sideways arc toward the tip (radians), leaf id (G in the atlas), side (-1 left, 1 right, 0 the last one)]. u from the left, v up from the bottom, as fractions of the cell. pinna: the fern_pinna atlas the leaflets are cut from: cell size in cm, where a pinna starts in its cell, and the length of the pinna in each cell. Made by Daedala (twig preset fern, scenes/plants.bake.ts).',
    cell_cm: [+(cw * 100).toFixed(3), +(ch * 100).toFixed(3)], margin: 0.03,
    pinna: { cell_cm: [+(pw * 100).toFixed(3), +(ph * 100).toFixed(3)], grid: [2, 4], foot_uv: [+(0.03 + 0.1 / (pw * 100)).toFixed(5), 0.5], lengths_cm: [6.6, 5.6, 4.7, 3.9, 3.2, 2.5, 1.9, 1.4] },
    cells: [0, 1, 2, 3].map(v => ({
      rachis: plans[v].rachis.map(([x, y, r]: number[]) => [...uv(x, y), +(r * 100).toFixed(4)]),
      pinnae: plans[v].pinnae.map(([fx, fy, tx, ty, L, arc, id, sd]: number[]) => [...uv(fx, fy), ...uv(tx, ty), +(L * 100).toFixed(3), +arc.toFixed(4), +id.toFixed(5), sd]),
    })),
  };
  writeFileSync(join(TEX, 'fern_fronds.json'), JSON.stringify(out));
  log(`fern_fronds.json: ${out.cells.map(c => `${c.pinnae.length} pinnae`).join(', ')}`);
}

// the wood textures: colour (sRGB, lossy) and packed normal x, y, roughness, height (lossless)
if (want('tiles')) for (const name of Object.keys(TILES)) {
  const G = graph(`plants_tile_${name}`, g => g.output(buildTile(g, name, name.startsWith('bamboo') ? { blur: 0.8, rblur: 1.0 } : {})));
  G.file = join(ROOT, 'scenes', 'plants-tiles.ts');
  const r = await cook(G, { cacheDir: CACHE, log: () => {} }), t = r.values.get(`${name}_finish`);
  const pc = join(PNG, `${name}_c.png`), pn = join(PNG, `${name}_n.png`);
  writeImage(t, { r: 'r', g: 'g', b: 'b' }, pc, { srgb: true });
  writeImage(t, { r: ['normal_x', -1, 1], g: ['normal_y', -1, 1], b: 'rough', a: 'A' }, pn);
  const sc = webp(pc, join(TEX, `${name}_c.webp`), false), sn = webp(pn, join(TEX, `${name}_n.webp`), true);
  log(`${name}: ${TILES[name as keyof typeof TILES]} m tile, relief ${t.detail.tile.relief_mm} mm; c ${(sc / 1e3).toFixed(0)} KB, n ${(sn / 1e3).toFixed(0)} KB`);
  clearMemo();
}

// the packs: blades (points blade after blade, row by row, and one record per blade), the iris flower and its stalks
if (want('packs')) {
  const G = graph('plants_packs', g => {
    const gr = buildGround(g), iris = buildIris(g);
    g.output(gr.blades, gr.irisStalks, iris.flower);
  });
  G.file = join(ROOT, 'scenes', 'plants.bake.ts');
  const r = await cook(G, { cacheDir: CACHE, log: () => {} });
  const b = r.values.get('blade_strips'), D = (k: string) => b.points.data(k), row = D('row'), uvb = D('uv');
  const rec: number[] = [];
  for (let i = 0; i < b.pointCount; i++) if (row[i] === 0 && uvb[i * 2] === 0) rec.push(D('rows')[i], D('cols')[i], D('kind')[i], D('tint')[i], D('length')[i], D('rnd')[i], D('dead')[i], D('fold')[i]);
  const f = r.values.get('iris_flower'), Pb = f.points.data('Pb'), part = f.points.data('part'), fuv = f.points.data('uv'), aux = new Float32Array(f.pointCount * 4);
  for (let i = 0; i < f.pointCount; i++) aux.set([Pb[i * 3], Pb[i * 3 + 1], Pb[i * 3 + 2], part[i]], i * 4);
  const idx: number[] = []; for (let p = 0; p < f.primCount; p++) { const s = f.primStart[p], e = f.primStart[p + 1]; for (let k = s + 1; k + 1 < e; k++) idx.push(f.vertPoint[s], f.vertPoint[k], f.vertPoint[k + 1]); }
  const st = r.values.get('iris_stalks'), sa = (k: string) => st.points.data(k), inst = new Float32Array(st.pointCount * 10);
  for (let i = 0; i < st.pointCount; i++) inst.set([st.P[i * 3], st.P[i * 3 + 1], st.P[i * 3 + 2], sa('yaw')[i], sa('stalk')[i], sa('lean')[i * 3], sa('lean')[i * 3 + 2], sa('rank')[i], sa('tint')[i], sa('size')[i]], i * 10);
  madeFrom(G);
  const report = writePart('plants', [
    ['blades', { P: { data: b.P, item: 3 }, misc: { data: rec, item: 8 } }, { kind: 'blades', misc: 'one row per blade: rows of points, points to a row (3: edge, keel, edge; 2: edge, edge), kind (0 iris, 1 hakone grass, 2 mondo grass), tint, length (m, along the blade), random, dead, depth of the fold in half-widths', made: 'Daedala blades op (scenes/ground.ts)' }],
    ['iris_flower', { P: { data: f.P, item: 3 }, N: { data: n8(f.points.data('N')), item: 4, type: 'int8' }, uv: { data: fuv, item: 2 }, aux: { data: aux, item: 4 }, idx: { data: idx, item: 1, type: 'uint32' } }, { kind: 'mesh', aux: 'x, y, z in the closed bud; part (0 stalk, 1 sheath, 2 fall, 3 standard, 4 style arm)' }],
    ['iris_blooms', { inst: { data: inst, item: 10, type: 'float32' } }, { kind: 'instances', inst: 'x, y, z of the foot, yaw (radians), stalk height, lean x, lean z, rank (early or late to open), tint, size' }],
  ]);
  for (const line of report) log(line);
  log(`blades: ${rec.length / 8} blades, ${b.pointCount} points; iris: ${st.pointCount} stalks, one flower of ${f.pointCount} points`);
}
log('done');
process.exit(0);
