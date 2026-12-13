// Japanese garden — collision against the real geometry, on Daedala's collider (daedala/collide).
// Every solid thing in the garden (stones, stepping stones, trunks and branches, bamboo, shrubs, the lantern, bridge,
// basin, fence and veranda) is gathered as plain triangles in world space (solids.js). Daedala sorts them into a
// bounding-volume tree in a worker (collide.worker.js); after that three questions are cheap to answer exactly:
//   raycast   what does this ray hit first, where, and facing which way?          (clicks, thrown pebbles, the tour's path)
//   down      what would I be standing on here?                                   (walking onto stepping stones and boulders)
//   capsule   is an upright capsule (a walker) touching anything, and which way out?
// The ground itself is a height field and the pond is a plane: play.js adds those to a ray's answer.
// This file keeps the page's own call shapes (numbers in, an `out` object filled) over Daedala's; `core` is the Daedala
// collider itself (the walker and the picker use it directly).
// What a name may do, as Daedala's flags: twigs (branches thinner than 2 cm) are hit by rays only; stone, bridge and veranda
// can be stepped onto; everything else is solid to bodies and hit by rays.
import { createCollider, SOLID, STEP, RAY } from 'daedala/collide';

const flagsOf = name => name.startsWith('twig') ? RAY : name === 'stone' || name === 'bridge' || name === 'veranda' ? SOLID | STEP | RAY : SOLID | RAY;
const ONLY = [RAY, SOLID, STEP];                                        // the old `only`: 0 everything, 1 leave out twigs, 2 only what can be stood on

export function makeCollider() {
  // middle splits: on this garden's triangles they answer rays as fast as surface-area splits (1.1 µs either way, the same
  // hits) and sort in about half the time (measured on 604,000 triangles: 178 ms against 318 ms)
  const core = createCollider({ split: 'middle' }), names = [''];
  const named = name => { if (!names.includes(name)) names.push(name); return name; };
  /** Triangles from raw arrays: positions (3 per vertex), indices (or null for a plain triangle list), an optional matrix. */
  function addTriangles(P, idx, name, matrix = null) { core.add(named(name), P, idx, { flags: flagsOf(name), matrix }); }
  /** Every mesh under a placed object (instanced meshes included), where it stands now. */
  function addObject(obj, name) { if (obj) core.addObject(obj, named(name), { flags: flagsOf(name) }); }
  /** Sort everything added so far into the tree. Resolves when rays can be cast; until then every query answers "nothing". */
  const build = () => core.build({ worker: () => new Worker(new URL('./collide.worker.js', import.meta.url), { type: 'module' }) });
  /** Nearest hit along a unit ray: fills `out` { t, tri, name, x, y, z, nx, ny, nz } and returns true, or returns false. */
  const raycast = (ox, oy, oz, dx, dy, dz, tMax, out, only = 0) => core.ray(ox, oy, oz, dx, dy, dz, tMax, ONLY[only] ?? RAY, out);
  const dh = {};
  /** The highest surface a walker could stand on under (x, z) between yTop and yBottom, or -Infinity. */
  const down = (x, z, yTop, yBottom) => core.down(x, yTop, z, yTop - yBottom, { out: dh }) ? dh.y : -Infinity;
  const cap = {};
  /** An upright capsule: the segment (x, y0..y1, z) with radius r. Fills out { x, z, n, name }: the horizontal move that frees
   *  it from the surface it is deepest into, how many triangles it touches, and what the deepest one belongs to. Of the things
   *  that can be stood on, nothing below yStep counts (a walker steps up onto those); of the rest, nothing below yLow. */
  function capsule(x, y0, y1, z, r, out, yStep = -Infinity, yLow = -Infinity) {
    core.capsule([x, y0, z], r, y1 - y0, { stepBelow: yStep, ignoreBelow: yLow, out: cap });
    out.x = cap.x; out.z = cap.z; out.n = cap.count; out.name = cap.name;
    return out.n;
  }
  return { addTriangles, addObject, build, raycast, down, capsule, core, stats: core.stats, names, get ready() { return core.ready; }, set timing(v) { core.timing = v; } };
}
