// Bake step "ground": what lies under everything else. The ground's and the stones' tiles (scenes/ground-tex.ts), the bed of
// the stream and the pebble beach (scenes/ground-bed.ts), and the moss (scenes/ground-moss.ts), all made by Daedala graphs.
//   node --import ./tools/register.mjs scenes/ground.bake.ts [--only tex,bed,moss]
// Writes into web/public/data/garden/: tex/granite, stone_dark, gravel, earth, pond_bed (_c, _n), tex/rock_n,
// tex/lichen_m, tex/bed_gravel_c/_n, bed_sand_c/_n, bed_h, tex/materials.json (its ground entries; others kept); bed_beach.bin,
// bed_stream.bin, the packs bed_gravel and bed_debris and the manifest key `bed` (parts/ground.json); tex/moss.json, the moss
// tiles and the tuft strip.
import { graph, cook } from 'daedala';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA, writePart, madeFrom } from './lib/pack.ts';
import { buildGroundTiles, writeGroundTiles } from './ground-tex.ts';
import { buildTerrain, patchesOf, buildBed, writeBed } from './ground-bed.ts';
import { buildMoss, writeMoss } from './ground-moss.ts';

const args = process.argv.slice(2), opt = (k: string, d: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const ONLY = new Set(opt('--only', 'tex,bed,moss').split(','));
const here = dirname(fileURLToPath(import.meta.url)), TEX = join(DATA, 'tex');
mkdirSync(TEX, { recursive: true });
const t0 = Date.now(), log = (...a: any[]) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);

// materials.json: this step's entries, the rest kept
const materials = (entries: Record<string, any>) => {
  const p = join(TEX, 'materials.json'), all = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {};
  Object.assign(all, entries); writeFileSync(p, JSON.stringify(all, null, 1));
};

if (ONLY.has('tex')) {
  let nodes: Record<string, any> = {};
  const scene = graph('garden-ground-tex', g => { nodes = buildGroundTiles(g); g.output(...Object.values(nodes)); });
  scene.file = join(here, 'ground.bake.ts');
  const { values } = await cook(scene, { log: (m: string) => { if (!m.startsWith('cached')) log(m); } });
  const { lines, meta } = writeGroundTiles(values, nodes, TEX);
  for (const l of lines) log(l);
  materials(meta);
}

if (ONLY.has('bed')) {
  // first the ground alone (to find the two patches of bed on it), then the bed over the stones, pebbles and solved stream
  let tnode: any;
  const t = graph('garden-ground-terrain', g => { tnode = buildTerrain(g).terrain; g.output(tnode); });
  t.file = join(here, 'ground.bake.ts');
  const tv = (await cook(t, { log: (m: string) => { if (!m.startsWith('cached')) log(m); } })).values;
  const rects = patchesOf(tv.get(tnode.name));
  log(`bed patches: beach ${rects.beach.nu} x ${rects.beach.nv}, stream ${rects.stream.nu} x ${rects.stream.nv} (u ${rects.stream.u.map((v: number) => v.toFixed(3))}, v ${rects.stream.v.map((v: number) => v.toFixed(3))})`);
  let nodes: any;
  const scene = graph('garden-ground-bed', g => { nodes = buildBed(g, rects); g.output(nodes.beach, nodes.stream, nodes.shapeNormals); });
  scene.file = join(here, 'ground.bake.ts');
  const { values } = await cook(scene, { log: (m: string) => { if (!m.startsWith('cached')) log(m); } });
  const { info, packs, lines } = writeBed(values, rects);
  for (const l of lines) log(l);
  madeFrom(scene);
  for (const l of writePart('ground', packs as any, { bed: info })) log(l);
}

if (ONLY.has('moss')) {
  let nodes: any;
  const scene = graph('garden-ground-moss', g => { nodes = buildMoss(g); g.output(...Object.values(nodes)); });
  scene.file = join(here, 'ground.bake.ts');
  const { values } = await cook(scene, { log: (m: string) => { if (!m.startsWith('cached')) log(m); } });
  const { json, lines } = writeMoss(values, TEX);
  for (const l of lines) log(l);
  writeFileSync(join(TEX, 'moss.json'), JSON.stringify(json, null, 1));
  materials({ ...Object.fromEntries(Object.entries(json.tiles).map(([k, v]) => ['moss_' + k, v])), moss_tuft: json.tuft });
}

log('done');
process.exit(0);
