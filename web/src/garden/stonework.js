// Japanese garden — what a standing stone looks like close to: relief, layers, dirt, worn edges and lichen.
// The granite tile alone gives a speckled, perfectly smooth stone. This adds, on top of it:
//   relief    a baked tile (rock_n: scaling sheets, joints, cracks, pits) laid on from three sides as a change to the
//             surface normal, and once more about five times smaller for the grain; its third channel says where dirt
//             gathers (hollows, cracks, the foot of a scarp) and where weather wears the stone pale (rims, ridges)
//   layers    every stone has the way its own layers face (baked by the rocks step: a row per stone, and per vertex which
//             stone it belongs to and how sharp an edge or deep a crease it sits on): joints between layers are drawn as
//             fine grooves and ledges, and each layer is a shade of its own
//   lichen    a baked tile (lichen_m) of crusts that spread from a point: pale grey-green, a few ochre. How far they have
//             spread depends on the place: most on dry faces open to the sky, none where the stone is wet or mossy
//   wet       water stands in the hollows and runs off the ridges, so wet stone glints along its relief
// Both tiles come from the ground bake (scenes/ground-tex.ts). `?debug=stone` draws the stones plain grey to show the
// relief alone, `?debug=shape` the bare shape, `?off=stone` leaves all of this out.
import * as THREE from 'three/webgpu';
import {
  Fn, float, int, vec3, attribute, uniformArray, step, positionWorld, normalWorldGeometry, cameraPosition, uniform, varying, texture, mix, smoothstep, clamp, dot,
  normalize, cross, max, min, pow, abs, floor, fract, sin, sign, length, fwidth, dFdx, dFdy, transformNormalToView,
} from 'three/tsl';
import { params } from '../common.js';
import { season } from './env.js';

const DIR = './data/garden/tex/';
const ROCK_TILE = 1.40, LICHEN_TILE = 0.90;        // metres one tile covers (set where they are made)
const LAYER = 0.042;                                // metres between two joints of the fine layering

// The two pictures are asked for as soon as the page starts, so they are there long before the stones are built. Until
// both have arrived (or if they were never baked) `ready` stays 0 and the stones are drawn as they were without them.
const ready = uniform(0);
let arrived = 0;
const load = file => {
  const t = new THREE.TextureLoader().load(DIR + file, () => { if (++arrived === 2) ready.value = 1; }, undefined, () => {});
  t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
};
const rockTex = load('rock_n.webp'), lichenTex = load('lichen_m.webp');

/** g: the stones' geometry (gains the attribute aRel from pack.rel); wet: 0..1, how wet the stone is there; aux: (moss,
 *  height up the stone); shade: true if the geometry carries the baked shade (aAO); film: (a push on the normal, how much)
 *  where water runs down the stone, from the fall.
 *  Returns { colour(base), normal, rough(r) }, or null for stones baked without `rel`. */
export function stoneLook(g, pack, { wet, aux, shade = false, film = null }) {
  if (!pack.rel || !pack.stone || (params.get('off') || '').split(',').includes('stone')) return null;      // (?off=stone: the stones as they were, to measure what this costs)
  g.setAttribute('aRel', new THREE.BufferAttribute(pack.rel, 2, true));
  const rel = attribute('aRel', 'vec2');                                // which stone (a row of pack.stone), and 1 a sharp outward edge .. 0.5 flat .. 0 a crease
  const rows = []; for (let i = 0; i < pack.stone.length; i += 4) rows.push(new THREE.Vector4(pack.stone[i], pack.stone[i + 1], pack.stone[i + 2], pack.stone[i + 3]));
  const row = varying(uniformArray(rows).element(int(rel.x.mul(255.0).add(0.5))));      // looked up per vertex; the same all over one stone
  const facing = row.xyz, bare = step(1.5, row.w), own = row.w.sub(bare.mul(2)), edge = varying(rel.y);      // the way this stone's layers face; one number per stone (2 more on a stone the fall washes bare)
  const occ = shade ? varying(attribute('aAO', 'float')) : float(1);
  const plain = params.get('debug') === 'shape', clay = plain || params.get('debug') === 'stone';      // ?debug=stone: plain grey with the relief; ?debug=shape: the bare shape

  // ---- the tiles, from three sides
  const p = positionWorld, n = normalWorldGeometry;
  const w3 = pow(abs(n), vec3(4.0)), w = w3.div(w3.x.add(w3.y).add(w3.z));
  const taps = (tex, scale, shift = 0) => { const s = p.mul(scale).add(shift); return [texture(tex, s.zy), texture(tex, s.xz), texture(tex, s.xy)]; };
  const blend = t => t[0].mul(w.x).add(t[1].mul(w.y)).add(t[2].mul(w.z));
  // the tile's slopes as a push on the normal: each side's own, turned the way that side was laid on
  const push = t => {
    const a = t[0].xy.mul(2).sub(1), b = t[1].xy.mul(2).sub(1), c = t[2].xy.mul(2).sub(1);
    return vec3(0, a.y, a.x).mul(w.x).add(vec3(b.x, 0, b.y).mul(w.y)).add(vec3(c.x, c.y, 0).mul(w.z));
  };
  const big = taps(rockTex, 1 / ROCK_TILE);
  // the same tile about five times smaller, for the grain of the surface: read once, laid on from whichever side the face
  // looks most toward (two more readings would cost); it fades out toward the joins where that side changes
  const an = abs(n), sx = step(max(an.y, an.z), an.x), sy = float(1).sub(sx).mul(step(an.z, an.y)), sz = float(1).sub(sx).sub(sy);      // 1 for the side it is, 0 for the others
  const sp = p.mul(1 / (ROCK_TILE * 0.21)).add(0.37);
  const small = texture(rockTex, sp.zy.mul(sx).add(sp.xz.mul(sy)).add(sp.xy.mul(sz))), sm = small.xy.mul(2).sub(1);
  const most = max(an.x, max(an.y, an.z)), least = min(an.x, min(an.y, an.z)), clear = smoothstep(0.02, 0.22, most.mul(2).add(least).sub(an.x).sub(an.y).sub(an.z));      // (most - second)
  const pushSmall = vec3(0, sm.y, sm.x).mul(sx).add(vec3(sm.x, 0, sm.y).mul(sy)).add(vec3(sm.x, sm.y, 0).mul(sz)).mul(clear);
  const near = smoothstep(9.0, 2.5, length(p.sub(cameraPosition)));     // the fine relief only where it can be seen: further off it would only glitter
  const shelter = blend(big).z, grain = mix(float(0.5), small.z, clear);      // 0.5 level; lower in hollows, higher on rims
  const crust = blend(taps(lichenTex, 1 / LICHEN_TILE, 0.61));          // lichen (edge 0 .. middle 1), tone, kind

  // ---- the stone's own layers. Joints lie about LAYER apart but not evenly, one in four has opened, and none runs the
  // whole way round: each is drawn as a fine groove with one side standing prouder
  const up = normalize(facing);
  const wander = shelter.sub(0.5).mul(0.3).add(sin(dot(p, vec3(1.7, 0.9, 2.3))).mul(0.3)).add(sin(dot(p, vec3(-2.9, 1.3, 3.7)).add(own.mul(9.0))).mul(0.17));
  const lay = dot(p, up).div(LAYER).add(own.mul(37.0)).add(wander);
  const px = fwidth(dot(p, up)).div(LAYER);                             // layers per pixel: past half a layer the joints are too fine to draw
  const seen = smoothstep(0.7, 0.3, px);
  const rnd = k => fract(sin(k.mul(12.9898).add(own.mul(78.233))).mul(43758.5453));
  const joint = floor(lay.add(0.5)), jr = rnd(joint);
  const off = lay.sub(joint).sub(rnd(joint.add(0.31)).sub(0.5).mul(0.6));      // how far from the nearest joint (in layers)
  const across = up.sub(n.mul(dot(up, n))), steep = length(across);     // how the layers cross this face (nothing where the face lies along them)
  const reach = smoothstep(-0.25, 0.25, sin(dot(p, vec3(3.1, 2.3, -2.7)).add(jr.mul(40.0))).add(shelter.sub(0.5).mul(1.5)));
  const wide = clamp(max(rnd(joint.add(0.7)).mul(0.1).add(0.05), px.mul(1.2)), 0.0, 0.2);
  const line = smoothstep(0.62, 0.9, jr).mul(reach).mul(smoothstep(wide, 0.0, abs(off))).mul(smoothstep(0.2, 0.55, steep)).mul(seen);
  const band = rnd(floor(lay.mul(0.37)).add(0.37)).sub(0.5).mul(seen);  // beds of a few layers, each a shade of its own

  // ---- lichen: how far the crusts have spread here
  const mossy = smoothstep(0.08, 0.3, aux.x), dry = float(1).sub(smoothstep(0.0, 0.18, wet));
  const sky = smoothstep(-0.35, 0.75, n.y).mul(0.6).add(0.4);          // more on faces open to the sky
  const faces = sin(p.x.mul(2.3).add(own.mul(20.0))).mul(sin(p.z.mul(1.9).add(own.mul(11.0)))).mul(sin(p.y.mul(2.7).add(own.mul(5.0))));      // it keeps to some parts of a stone
  const spread = sky.mul(smoothstep(-0.3, 0.25, aux.y)).mul(mix(0.3, 1.0, fract(own.mul(3.7)))).mul(mix(0.5, 1.0, occ)).mul(smoothstep(0.3, 0.5, shelter).mul(0.4).add(0.6))
    .mul(smoothstep(-0.35, 0.2, faces).mul(0.75).add(0.25));
  const from = mix(float(1.0), 0.08, clamp(spread.mul(1.25), 0, 1));
  const lichen = smoothstep(from, from.add(0.06), crust.x).mul(dry).mul(float(1).sub(mossy)).mul(float(1).sub(bare)).mul(ready);
  const tone = smoothstep(0.2, 0.8, crust.y);

  // ---- dirt in the hollows, stains down the steep faces, worn pale on the edges
  const along = p.x.mul(0.8).add(p.z.mul(0.6)), run = sin(along.mul(29.0).add(own.mul(50.0)).add(sin(along.mul(6.3)).mul(2.0)).add(shelter.mul(4.0)))
    .mul(sin(along.mul(11.7).add(p.y.mul(0.8)).add(own.mul(17.0))));                             // streaks down the stone, where water has run
  const stain = smoothstep(0.25, 0.8, run).mul(smoothstep(0.75, 0.35, abs(n.y))).mul(ready);
  const dirt = clamp(smoothstep(0.5, 0.12, shelter).mul(0.9).add(smoothstep(0.5, 0.15, grain).mul(0.4).mul(near)).add(line.mul(0.8))
    .add(smoothstep(0.46, 0.2, edge).mul(0.55)).add(smoothstep(0.8, 0.35, occ).mul(0.35)), 0, 1).mul(ready);
  const worn = clamp(smoothstep(0.56, 0.9, shelter).mul(0.5).add(smoothstep(0.57, 0.85, edge).mul(0.75)), 0, 1).mul(ready);

  const colour = base => {
    if (plain) return vec3(0.34, 0.34, 0.33);
    const c = (clay ? vec3(0.34, 0.34, 0.33) : base).toVar();
    c.mulAssign(mix(0.70, 1.04, own)); c.mulAssign(mix(vec3(1.06, 1.0, 0.92), vec3(0.94, 1.0, 1.07), fract(own.mul(7.31))));      // no two stones quite the same grey
    c.mulAssign(band.mul(0.2).mul(ready).add(1.0));
    c.assign(mix(c, c.mul(vec3(0.50, 0.47, 0.40)), stain.mul(0.55)));
    c.assign(mix(c, c.mul(vec3(0.36, 0.33, 0.28)), dirt.mul(0.85)));
    c.assign(mix(c, c.mul(1.25).add(0.02), worn.mul(0.6)));
    const pale = mix(vec3(0.22, 0.27, 0.18), vec3(0.72, 0.76, 0.62), tone), ochre = mix(vec3(0.27, 0.16, 0.03), vec3(0.66, 0.46, 0.12), tone);
    return mix(c, mix(pale, ochre, smoothstep(0.4, 0.6, crust.z)), lichen.mul(0.94));
  };

  // a small height (metres) as a push on the normal, from how it changes from one pixel to the next
  const bump = h => {
    const dx = dFdx(p), dy = dFdy(p), r1 = cross(dy, n), r2 = cross(n, dx), det = dot(dx, r1);
    return r1.mul(dFdx(h)).add(r2.mul(dFdy(h))).mul(sign(det)).div(max(abs(det), 1e-9)).negate();
  };
  const normal = Fn(() => {
    const snow = season.snow.mul(smoothstep(0.25, 0.7, n.y));          // a cap of snow buries the relief; so does moss
    const k = ready.mul(float(1).sub(snow.mul(0.9))).mul(float(1).sub(smoothstep(0.25, 0.6, aux.x).mul(0.75)));
    const groove = across.mul(line.mul(sign(off).mul(1.6).add(rnd(joint.add(0.5)).sub(0.5).mul(2.6)))).negate();      // a V along each open joint, one side standing prouder
    const scab = bump(lichen.mul(tone.mul(0.5).add(0.6)).mul(0.0009)).clamp(-0.6, 0.6);                               // the crust stands a millimetre proud, crazed like its tone
    const d = push(big).mul(2.2).add(pushSmall.mul(near.mul(mix(1.1, 0.4, lichen)))).add(groove).add(scab.mul(near));
    return transformNormalToView(normalize(film ? n.add(d.mul(k)).add(film.xyz) : n.add(d.mul(k))));      // (film: threads of water running down a stone the fall wets)
  })();

  // wet stone: water stands in the hollows and the cracks (smoother there), the ridges drain; lichen soaks it up and stays dull
  const rough = r => {
    const damp = max(wet, season.wet);
    const dryK = float(1).add(dirt.mul(0.07)).sub(worn.mul(0.10)).add(lichen.mul(0.06));
    const wetK = mix(0.45, 1.5, smoothstep(0.2, 0.75, shelter)).mul(mix(0.8, 1.2, grain)).mul(lichen.mul(1.6).add(1.0));
    return clamp(r.mul(mix(float(1), mix(dryK, wetK, damp), ready)), 0.05, 1.0);
  };
  return { colour, normal: plain ? null : normal, rough };
}
