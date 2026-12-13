// Bake step "models": the made things and the animals as glTF, and the wood and plaster tiles the props use.
//   node --import ./tools/register.mjs scenes/models.bake.ts [--only props,life,birds,heron,tiles] [--rays 96]
// Writes web/public/data/garden/props.glb, life.glb, birds.glb, heron.glb and tex/wood_c.webp, wood_n.webp, plaster_c.webp,
// plaster_n.webp. No manifest keys: the page finds these files by name.
import { graph, cook } from 'daedala';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildProps, MATERIALS } from './props.ts';
import { buildLife } from './life.ts';
import { buildBirds } from './birds.ts';
import { buildHeron } from './heron.ts';
import { buildTiles } from './props.ts';

const ROOT = new URL('..', import.meta.url).pathname, DATA = join(ROOT, 'web/public/data/garden'), CACHE = join(ROOT, '.daedala/cache');
const args = process.argv.slice(2), opt = (k: string, d: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const ONLY = new Set(opt('--only', 'props,life,birds,heron,tiles').split(',')), RAYS = +opt('--rays', '96');
mkdirSync(join(DATA, 'tex'), { recursive: true });

// only when run (node scenes/models.bake.ts), not when `daedala test scenes` imports every module in the folder
if (process.argv[1] && new URL(import.meta.url).pathname === (await import('node:path')).resolve(process.argv[1])) await bake();
async function bake() {
const t0 = performance.now();
const scene = graph('garden-models', g => {
  const outs: any[] = [];
  if (ONLY.has('props')) {
    const props = buildProps(g, RAYS);
    outs.push(g.export('props_glb', Object.values(props), { file: join(DATA, 'props.glb'), parts: 'part', material: 'mat', empties: 'name', attributes: ['fin', 'board', 'grain'], materials: MATERIALS }));
  }
  if (ONLY.has('life')) outs.push(buildLife(g, join(DATA, 'life.glb')));
  if (ONLY.has('birds')) outs.push(buildBirds(g, join(DATA, 'birds.glb')));
  if (ONLY.has('heron')) outs.push(buildHeron(g, join(DATA, 'heron.glb')));
  if (ONLY.has('tiles')) outs.push(...buildTiles(g));
  g.output(outs);
});
const { values, nodes } = await cook(scene, { cacheDir: CACHE, log: () => {} });
for (const n of nodes) if (!n.cached && n.ms > 200) console.log(`  ${n.name} ${(n.ms / 1000).toFixed(1)} s`);
for (const [k, v] of values) if (v.detail.export && (k.endsWith('_glb'))) {
  const e = v.detail.export;
  console.log(`${e.file.replace(ROOT, '')}: ${(e.bytes / 1024).toFixed(0)} KB, ${e.nodes.length} nodes (${e.nodes.filter((x: any) => x.kind === 'part').map((x: any) => `${x.name} ${x.triangles}`).join(', ')})${e.skins ? `, a skin of ${e.bones.length} bones` : ''}${e.morphs?.length ? `, morphs ${e.morphs.join(', ')}` : ''}`);
}
if (ONLY.has('tiles')) { const { writeTiles } = await import('./props.ts'); for (const line of await writeTiles(values, join(DATA, 'tex'))) console.log(line); }
console.log(`models baked in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
}
