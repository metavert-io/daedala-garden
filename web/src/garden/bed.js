// Japanese garden — the bed the pebbles lie on: the floor of the stream and the pebble beach.
// Daedala's streambed op works it the way water works a real bed (scenes/ground-bed.ts): two detail maps say, for every
// 1.25 cm, how coarse the bed is there (silt, sand, fine gravel, coarse) and how the water has shaped it (hollows scoured
// round the stones, ripples in the sand); it scatters tens of thousands of small stones in the gaps between the pebbles,
// and leaves twigs and leaves where the current or the last wash would. The sand and gravel tiles come from the ground bake
// (scenes/ground-tex.ts). Here that becomes:
//   a skin    a finer mesh over the two patches of bed (2.5 cm), carrying the shaping as real relief, with its own
//             material: sand and gravel mixed by the map and laid by distance along the ground (so they are not drawn out
//             down a bank), dark and shining toward the waterline, a darker line where the wet stops. The ground's own mesh is sunk a little under it. (It is a mesh of its own, not
//             more of the ground's material, because that material already uses all sixteen textures a shader may have.)
//   stones    the small ones as instances, drawn only where they would cover a few pixels
//   debris    the twigs and the leaves: more in autumn, none under snow
import * as THREE from 'three/webgpu';
import {
  float, vec2, vec3, texture, attribute, positionWorld, positionLocal, normalLocal, normalWorld, cameraPosition, mix, smoothstep, step, dot, max, length, normalize,
  transformNormalToView, mx_noise_float, uniform, varying,
} from 'three/tsl';
import { loadBin, loadJSON } from '../common.js';
import { look, season, snowTint, withSnow, withWet, wetRough, paletteOf } from './env.js';
import { makeLeafLitter } from './ground.js';

const B = { ready: false };                                          // the maps and surfaces, once loaded
const SUNK = 0.03;                                                   // how far the ground's own mesh is sunk under the skin (more than the deepest hollow)

/** Loads the detail maps and the baked surfaces. meta: garden.json. Returns null if the bed stage has not been run. */
export async function loadBed(dir, meta) {
  const info = meta.bed; if (!info) return null;
  const loader = new THREE.TextureLoader();
  const tile = async (file, srgb = false) => { const t = await loader.loadAsync(dir + 'tex/' + file);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true; return t; };
  const map = async m => { const data = await loadBin(dir + m.file, Uint8Array), t = new THREE.DataTexture(data, m.w, m.h, THREE.RGFormat, THREE.UnsignedByteType);
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return { ...m, data, tex: t }; };
  try {
    const [stream, beach, gc, gn, sc, sn, h, mats] = await Promise.all([map(info.stream), map(info.beach), tile('bed_gravel_c.webp', true), tile('bed_gravel_n.webp'),
      tile('bed_sand_c.webp', true), tile('bed_sand_n.webp'), tile('bed_h.webp'), loadJSON(dir + 'tex/materials.json').catch(() => ({}))]);
    Object.assign(B, { info, stream, beach, gc, gn, sc, sn, h, tile: mats.bed_gravel?.tile_metres?.[0] ?? 0.4, ready: true });
  } catch (e) { console.warn('bed', e); return null; }
  return B;
}

// ---------------------------------------------------------------- how wet the bed is
/** At a world position: wet (0 dry .. 1 soaked), film (standing water on it: the shine at the very edge), under (below the
 *  water's surface), edge (the line where the wet stops). The pond is level at y = 0 and its wash wets the beach a few
 *  centimetres above that, to a ragged line; the stream wets a margin round its solved water. */
function wetness(p, streamWet) {
  const q = p.xz, low = mx_noise_float(vec3(q.mul(5.0), 2.0)), fine = mx_noise_float(vec3(q.mul(31.0), 7.0));
  const reach = low.mul(0.010).add(fine.mul(0.004)).add(0.036);                    // how high the pond's wash reaches (m above the water)
  const y = p.y, wetPond = smoothstep(reach, reach.sub(0.006), y);
  const sw = streamWet ? streamWet(p) : vec2(0, 0), damp = sw.y.add(low.mul(0.06)).add(fine.mul(0.03));
  const wetStream = smoothstep(0.10, 0.20, damp);
  const under = max(smoothstep(-0.004, -0.018, y), smoothstep(0.012, 0.03, sw.x));
  const film = max(smoothstep(0.016, 0.006, y), smoothstep(0.34, 0.5, damp)).mul(float(1).sub(under));
  const edge = max(smoothstep(reach.sub(0.014), reach.sub(0.005), y).mul(smoothstep(reach.add(0.003), reach.sub(0.003), y)), smoothstep(0.08, 0.13, damp).mul(smoothstep(0.22, 0.15, damp)));
  return { wet: max(wetPond, wetStream), film, under, edge };
}

// ---------------------------------------------------------------- the surface of the bed
/** Nodes for the skin's material: { colour (dry or wet, before weather), cover (1 where the bed is, 0 where the ground takes
 *  over, stone by stone at the margin), slope (added to the normal's x and z), rough }. beach: the terrain's beach mask here.
 *  along: where this point is in metres measured along the ground (the skin's own attribute), for the sand and the gravel. */
function surface(beach, streamWet, along) {
  const wp = positionWorld, p = wp.xz, cell = B.info.cell, dzRange = B.info.dz[1] - B.info.dz[0];
  // the two detail maps: grain, and the slope of the shaping from its neighbours a cell away
  const detail = T => {
    const U = vec2(T.u[0], T.u[1]), V = vec2(T.v[0], T.v[1]), rel = p.sub(vec2(T.o[0], T.o[1]));
    const uv = vec2(dot(rel, U), dot(rel, V)).div(vec2(T.w * cell, T.h * cell)), e = uv.sub(0.5).abs();
    const a = texture(T.tex, uv), du = texture(T.tex, uv.add(vec2(1 / T.w, 0))).r.sub(a.r), dv = texture(T.tex, uv.add(vec2(0, 1 / T.h))).r.sub(a.r);
    return { inside: step(max(e.x, e.y), 0.5 - 2 / Math.min(T.w, T.h)), grain: a.g, slope: U.mul(du).add(V.mul(dv)).mul(dzRange / cell) };
  };
  const S = detail(B.stream), C = detail(B.beach);
  const grain = mix(mix(0.6, C.grain, C.inside), S.grain, S.inside), shaped = mix(C.slope.mul(C.inside), S.slope, S.inside);
  // (No stepping of the look-up along the eye's ray to fake depth: tried, and from low down it drew the stones out into
  // streaks. The depth up close is real: the small stones, the relief in the skin's own mesh, the slopes below.)
  const dist = length(cameraPosition.sub(wp)), uv = along.div(B.tile);
  const uvC = along.div(B.tile * 2.3).add(vec2(0.37, 0.11));                           // the same gravel, larger, for the coarse stretches
  // within arm's reach the sand is looked up a second time, far finer, so its grains stay grains
  const closeUp = smoothstep(1.6, 0.5, dist), uvF = uv.mul(4.7), grains = texture(B.sc, uvF).g.div(0.154), nF = texture(B.sn, uvF).rg.mul(2).sub(1);
  const hh = texture(B.h, uv), cG = texture(B.gc, uv).rgb.mul(1.2), nG = texture(B.gn, uv), cS = texture(B.sc, uv).rgb.mul(vec3(0.86, 0.85, 0.83)).mul(mix(1.0, grains, closeUp.mul(0.55))), nS = texture(B.sn, uv);
  const cC = texture(B.gc, uvC).rgb.mul(1.2), nC = texture(B.gn, uvC), hC = texture(B.h, uvC).g;
  // sand lies in the low places between the stones, so the gravel comes in stone by stone as the bed coarsens
  // (not on a steep bank: stones do not lie there)
  const level = smoothstep(0.62, 0.80, normalLocal.y);
  const wG = smoothstep(0.40, 0.56, grain.add(hh.g.sub(0.2).mul(0.35))).mul(level), wC = smoothstep(0.74, 0.90, grain.add(hC.sub(0.2).mul(0.3))).mul(level), wSilt = smoothstep(0.24, 0.08, grain);
  const gap = smoothstep(-0.12, 0.13, hh.g.sub(hh.b));                                 // 0 deep between stones, 1 on their tops
  const silt = mix(cS, vec3(0.17, 0.155, 0.12), 0.62).mul(vec3(0.60, 0.58, 0.50));
  const dry = mix(mix(mix(cS, cG.mul(mix(0.62, 1.0, gap)), wG), cC, wC), silt, wSilt);
  const W = wetness(wp, streamWet);
  const soak = W.wet.mul(float(1).sub(season.wet.mul(0.5)));                           // (in rain everything is wet: the line at the water's edge fades)
  const colour = dry.mul(mix(vec3(1), mix(vec3(0.50, 0.47, 0.42), vec3(0.60, 0.61, 0.64), wG), soak)).mul(mix(1.0, 0.74, W.edge.mul(float(1).sub(season.wet.mul(0.7)))));
  const near = smoothstep(30.0, 6.0, dist).mul(0.75).add(0.25);
  const tn = mix(mix(nS.rg, nG.rg, wG), nC.rg, wC).mul(2).sub(1).add(nF.mul(closeUp.mul(0.6)).mul(float(1).sub(wG))).mul(mix(1.0, 0.3, wSilt)).mul(near);
  const slope = vec2(tn.x, tn.y.negate()).sub(shaped);
  const r0 = mix(mix(mix(nS.b, nG.b, wG), nC.b, wC), 0.8, wSilt);
  const rough = mix(mix(mix(r0, r0.mul(0.72), W.wet), mix(0.2, 0.34, gap.mul(wG)), W.film), 1.0, W.under);     // damp, then the film of water at the edge; under the water nothing glints
  const cover = smoothstep(0.16, 0.46, beach.add(hh.g.sub(0.2).mul(0.3)));
  return { colour, cover, slope, rough };
}

// ---------------------------------------------------------------- helpers for laying things on the bed
const rnd = (i, k) => { const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); };
const sstep = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
/** The 24 ways a box can be turned onto its own outline: each small stone is one of them, so one shape reads as many. */
const TURNS = (() => {
  const out = [], ax = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (const [a, b, c] of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) for (let s = 0; s < 8; s++) {
    const x = ax[a].map(v => v * (s & 1 ? -1 : 1)), y = ax[b].map(v => v * (s & 2 ? -1 : 1)), z = ax[c].map(v => v * (s & 4 ? -1 : 1));
    const det = x[0] * (y[1] * z[2] - y[2] * z[1]) - x[1] * (y[0] * z[2] - y[2] * z[0]) + x[2] * (y[0] * z[1] - y[1] * z[0]);
    if (det > 0) out.push(new THREE.Matrix4().set(x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, 0, 0, 0, 1));
  }
  return out;
})();

/** The mean of a map's height offset (m) round a world point, over (2r + 1)^2 cells; 0 outside the map. */
function shapedAt(T, x, z, r) {
  const cell = B.info.cell, rx = x - T.o[0], rz = z - T.o[1], i = Math.floor((rx * T.u[0] + rz * T.u[1]) / cell), j = Math.floor((rx * T.v[0] + rz * T.v[1]) / cell);
  if (i < r + 1 || j < r + 1 || i >= T.w - r - 1 || j >= T.h - r - 1) return 0;
  let s = 0; for (let b = j - r; b <= j + r; b++) for (let a = i - r; a <= i + r; a++) s += T.data[2 * (b * T.w + a)];
  return B.info.dz[0] + s / ((2 * r + 1) ** 2 * 255) * (B.info.dz[1] - B.info.dz[0]);
}

/** A mesh exactly as it is drawn: at(x, z, Y) is its height under a point, triangle by triangle, or null where it has none.
 *  P: positions, I: indices. Y (optional): other heights for the same vertices. */
function meshSampler(P, I, x0, z0, x1, z1, C) {
  const w = Math.ceil((x1 - x0) / C), h = Math.ceil((z1 - z0) / C), start = new Uint32Array(w * h + 1);
  const each = fn => { for (let t = 0; t < I.length; t += 3) {
    const a = 3 * I[t], b = 3 * I[t + 1], c = 3 * I[t + 2], xa = P[a], xb = P[b], xc = P[c], za = P[a + 2], zb = P[b + 2], zc = P[c + 2];
    const lx = Math.min(xa, xb, xc), hx = Math.max(xa, xb, xc), lz = Math.min(za, zb, zc), hz = Math.max(za, zb, zc); if (hx < x0 || lx > x1 || hz < z0 || lz > z1) continue;
    for (let j = Math.max(0, Math.floor((lz - z0) / C)); j <= Math.min(h - 1, Math.floor((hz - z0) / C)); j++)
      for (let i = Math.max(0, Math.floor((lx - x0) / C)); i <= Math.min(w - 1, Math.floor((hx - x0) / C)); i++) fn(j * w + i, t);
  } };
  each(k => { start[k + 1]++; }); for (let k = 0; k < w * h; k++) start[k + 1] += start[k];
  const list = new Uint32Array(start[w * h]), fill = start.slice(0, w * h); each((k, t) => { list[fill[k]++] = t; });
  return (x, z, Y = null) => {
    const i = Math.floor((x - x0) / C), j = Math.floor((z - z0) / C); if (i < 0 || j < 0 || i >= w || j >= h) return null;
    let best = null;
    for (let q = start[j * w + i]; q < start[j * w + i + 1]; q++) {
      const t = list[q], ia = I[t], ib = I[t + 1], ic = I[t + 2], a = 3 * ia, b = 3 * ib, c = 3 * ic;
      const d = (P[b + 2] - P[c + 2]) * (P[a] - P[c]) + (P[c] - P[b]) * (P[a + 2] - P[c + 2]); if (Math.abs(d) < 1e-12) continue;
      const u = ((P[b + 2] - P[c + 2]) * (x - P[c]) + (P[c] - P[b]) * (z - P[c + 2])) / d, v = ((P[c + 2] - P[a + 2]) * (x - P[c]) + (P[a] - P[c]) * (z - P[c + 2])) / d, s = 1 - u - v;
      if (u < -1e-4 || v < -1e-4 || s < -1e-4) continue;
      const y = Y ? u * Y[ia] + v * Y[ib] + s * Y[ic] : u * P[a + 1] + v * P[b + 1] + s * P[c + 1]; if (best === null || y > best) best = y;
    }
    return best;
  };
}

/** Everything of the bed. o: { terrain, packs, meta, masks (the terrain's mask bytes), streamMap (the stream's wetness map as
 *  bytes), aoTex, contact, caustics, streamWet, fallWet, atlas (the fallen-leaf atlas) }. Returns the group of small things
 *  (stones, twigs, leaves); call its update(camera) every frame. The skin is added to the scene beside it (group.skin), so
 *  the two can be switched off apart when measuring what each costs. */
export function makeBed(scene, o) {
  const group = new THREE.Group(), { terrain, packs, meta } = o, MR = meta.terrain.mask_res ?? meta.terrain.res, W = meta.terrain.size; scene.add(group);
  const beachAt = (x, z) => {                                              // the terrain's beach mask at a point
    const fx = Math.min(Math.max((x / W + 0.5) * MR - 0.5, 0), MR - 1.001), fz = Math.min(Math.max((z / W + 0.5) * MR - 0.5, 0), MR - 1.001), i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, k = 4 * (j * MR + i) + 1;
    return ((o.masks[k] * (1 - tx) + o.masks[k + 4] * tx) * (1 - tz) + (o.masks[k + 4 * MR] * (1 - tx) + o.masks[k + 4 * MR + 4] * tx) * tz) / 255;
  };
  // the corners of the two patches: everything below happens inside this box
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (const T of [B.stream, B.beach]) for (const [a, b] of [[0, 0], [T.w, 0], [0, T.h], [T.w, T.h]]) {
    const x = T.o[0] + (T.u[0] * a + T.v[0] * b) * B.info.cell, z = T.o[1] + (T.u[1] * a + T.v[1] * b) * B.info.cell; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }

  // ---- the skin. First the ground's own mesh is sunk a little wherever the bed fully covers it (so a hollow in the skin never
  // dips under it); then the skin is laid: at the margin a hair above the ground, further in at the height the water left it.
  const tg = terrain.mesh.geometry, TP = tg.attributes.position.array, TI = tg.index.array, groundAt = meshSampler(TP, TI, x0, z0, x1, z1, 0.1);
  const Y0 = new Float32Array(TP.length / 3); for (let v = 0; v < Y0.length; v++) Y0[v] = TP[3 * v + 1];
  for (let v = 0; v < Y0.length; v++) { const x = TP[3 * v], z = TP[3 * v + 2]; if (x > x0 && x < x1 && z > z0 && z < z1) TP[3 * v + 1] -= SUNK * sstep(0.55, 0.8, beachAt(x, z)); }
  tg.attributes.position.needsUpdate = true;
  const SP = [], SN = [], SA = [], SI = [], STEP = 2, pace = STEP * B.info.cell;
  for (const T of [B.stream, B.beach]) {
    const nu = Math.floor((T.w - 1) / STEP) + 1, nv = Math.floor((T.h - 1) / STEP) + 1, id = new Int32Array(nu * nv).fill(-1);
    const place = (a, b) => { const fu = (a * STEP + 0.5) * B.info.cell, fv = (b * STEP + 0.5) * B.info.cell; return [T.o[0] + T.u[0] * fu + T.v[0] * fv, T.o[1] + T.u[1] * fu + T.v[1] * fv]; };
    // Where each node is, measured along the ground instead of across the plan: the distance walked over the surface from the
    // middle of its row, and from the middle of its column. The sand and the gravel are laid by that, so they are not drawn
    // out down a bank. (From the middle outward, so what the slopes add never builds up across the whole patch.)
    const H = new Float32Array(nu * nv), au = new Float32Array(nu * nv), av = new Float32Array(nu * nv), mu = nu >> 1, mv = nv >> 1;
    for (let b = 0; b < nv; b++) for (let a = 0; a < nu; a++) { const [x, z] = place(a, b); H[b * nu + a] = terrain.heightAt(x, z); }
    for (let b = 0; b < nv; b++) {
      for (let a = mu + 1; a < nu; a++) au[b * nu + a] = au[b * nu + a - 1] + Math.hypot(pace, H[b * nu + a] - H[b * nu + a - 1]);
      for (let a = mu - 1; a >= 0; a--) au[b * nu + a] = au[b * nu + a + 1] - Math.hypot(pace, H[b * nu + a] - H[b * nu + a + 1]);
    }
    for (let a = 0; a < nu; a++) {
      for (let b = mv + 1; b < nv; b++) av[b * nu + a] = av[(b - 1) * nu + a] + Math.hypot(pace, H[b * nu + a] - H[(b - 1) * nu + a]);
      for (let b = mv - 1; b >= 0; b--) av[b * nu + a] = av[(b + 1) * nu + a] - Math.hypot(pace, H[b * nu + a] - H[(b + 1) * nu + a]);
    }
    for (let b = 0; b < nv; b++) for (let a = 0; a < nu; a++) {
      const [x, z] = place(a, b), m = beachAt(x, z);
      if (m < 0.1) continue;
      const g0 = groundAt(x, z, Y0) ?? terrain.heightAt(x, z), sunk = groundAt(x, z) ?? g0, inner = sstep(0.5, 0.75, m);
      const y = Math.max(g0 + 0.002 * (1 - inner) + shapedAt(T, x, z, 1) * inner, sunk + 0.002);
      const e = 0.06, gx = (terrain.heightAt(x + e, z) - terrain.heightAt(x - e, z)) / (2 * e), gz = (terrain.heightAt(x, z + e) - terrain.heightAt(x, z - e)) / (2 * e), l = 1 / Math.hypot(gx, 1, gz);
      id[b * nu + a] = SP.length / 3; SP.push(x, y, z); SN.push(-gx * l, l, -gz * l); SA.push(au[b * nu + a], av[b * nu + a]);
    }
    for (let b = 0; b < nv - 1; b++) for (let a = 0; a < nu - 1; a++) {
      const p = id[b * nu + a], q = id[b * nu + a + 1], r = id[(b + 1) * nu + a], s = id[(b + 1) * nu + a + 1];
      if (p < 0 || q < 0 || r < 0 || s < 0) continue;
      if ((a + b) & 1) SI.push(p, r, q, q, r, s); else SI.push(p, r, s, p, s, q);
    }
  }
  const sg = new THREE.BufferGeometry(), skinP = new Float32Array(SP), skinI = new Uint32Array(SI);
  sg.setAttribute('position', new THREE.BufferAttribute(skinP, 3)); sg.setAttribute('normal', new THREE.Float32BufferAttribute(SN, 3)); sg.setAttribute('aAlong', new THREE.Float32BufferAttribute(SA, 2));
  sg.setIndex(new THREE.BufferAttribute(skinI, 1)); sg.computeBoundingSphere();
  const skinAt = meshSampler(skinP, skinI, x0, z0, x1, z1, 0.05);
  {
    const wp = positionWorld, mk = texture(terrain.maskTex, terrain.wuv(wp)), shore = mk.a.sub(0.5).mul(8.0), S = surface(mk.g, o.streamWet, varying(attribute('aAlong', 'vec2')));
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
    // the weather on it, as the ground beside it has it: rain, snow where it is open to the sky and not under water, the baked shade, each pebble's foot
    const shade = o.aoTex ? texture(o.aoTex, terrain.wuv(wp)).r : float(1), foot = o.contact ? o.contact(wp) : float(0), splash = o.fallWet ? o.fallWet(wp) : float(0);
    const drift = mx_noise_float(vec3(wp.xz.mul(1.3), 5.0)).mul(0.25).add(0.85), n2 = mx_noise_float(vec3(wp.xz.mul(9.0), 4.0));
    const snow = season.snow.mul(smoothstep(0.35, 0.8, shade)).mul(drift).mul(smoothstep(-0.02, 0.06, shore)).mul(o.streamWet ? float(1).sub(smoothstep(0.25, 0.7, o.streamWet(wp).y)) : 1.0).clamp(0, 1);
    const deep = mix(1.0, mix(0.9, 0.72, smoothstep(0.0, 2.2, shore.negate())), smoothstep(0.03, -0.12, shore));        // under the pond: darker toward the middle
    const lit = mix(withWet(S.colour.mul(deep).mul(mix(1.0, 0.5, splash))), snowTint.mul(mix(0.92, 1.0, n2.mul(0.5).add(0.5))), snow).mul(mix(1.0, shade, 0.35)).mul(mix(1.0, 0.36, foot));
    mat.colorNode = o.caustics ? lit.mul(o.caustics(wp)) : lit;
    mat.normalNode = transformNormalToView(normalize(normalLocal.add(vec3(S.slope.x, 0, S.slope.y).mul(float(1).sub(season.snow.mul(0.8))))));
    mat.roughnessNode = mix(wetRough(mix(S.rough, 0.3, splash.mul(0.8))), 0.95, snow);
    mat.aoNode = shade.mul(float(1).sub(foot.mul(0.6)));
    mat.opacityNode = S.cover; mat.alphaTestNode = float(0.5); mat.alphaToCoverage = true;
    // Drawn before the ground, which is then not shaded where the skin hides it. Not in the pond's mirror (layer 1, like the pebbles):
    // there the beach is a few pixels of bare ground with or without it, and drawing it twice doubled its cost.
    const skin = new THREE.Mesh(sg, mat); skin.receiveShadow = true; skin.castShadow = false; skin.renderOrder = -1; skin.layers.set(1); scene.add(skin); group.skin = skin;
  }

  // ---- small stones
  const G = packs.bed_gravel, tiles = [];
  if (G) {
    const n = G.at.length / 2, [lo, hi] = G.meta.at_range, [s0, s1] = G.meta.size_range, TILE = 1.0;
    // the stream's water at a spot: [depth, dampness of its margin], each 0..1 as the stream stage baked them
    const sm = meta.stream?.map, streamAt = (x, z) => { if (!sm || !o.streamMap) return [0, 0]; const i = Math.floor((x - sm.x0) / sm.cell), j = Math.floor((z - sm.z0) / sm.cell);
      return i >= 0 && j >= 0 && i < sm.w && j < sm.h ? [o.streamMap[2 * (j * sm.w + i)] / 255, o.streamMap[2 * (j * sm.w + i) + 1] / 255] : [0, 0]; };
    // sorted into patches a metre across, the larger stones and the smaller apart, and those under the pond apart from the rest
    const tw = Math.ceil((hi[0] - lo[0]) / TILE), lists = new Map();
    for (let i = 0; i < n; i++) {
      const x = lo[0] + G.at[2 * i] / 65535 * (hi[0] - lo[0]), z = lo[1] + G.at[2 * i + 1] / 65535 * (hi[1] - lo[1]), size = s0 + G.how[4 * i] / 255 * (s1 - s0);
      const ground = skinAt(x, z) ?? groundAt(x, z, Y0); if (ground === null) continue;
      const key = (Math.floor((z - lo[1]) / TILE) * tw + Math.floor((x - lo[0]) / TILE)) * 4 + (size >= 0.02 ? 0 : 1) + (ground < -0.004 ? 2 : 0);
      if (!lists.has(key)) lists.set(key, []); lists.get(key).push(i, x, z, size, ground);
    }
    // Their material. How wet each stone is was settled once, when it was laid (it does not move): nothing is looked up per
    // pixel but the light. Those under the pond are a second material, the only one that pays for the ripples' net of light.
    const stoneMaterial = underPond => {
      const mat = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
      const st = attribute('aStone', 'vec4'), more = attribute('aMore', 'vec4'), wetA = attribute('aWet', 'vec2');      // centre, size; tint, 1 if snow can lie on it, thickness, -; wet, the film of water at the edge
      const centre = st.xyz, pixels = st.w.div(length(centre.sub(cameraPosition)).mul(look.pixel));      // how many pixels across it is from here
      // drawn only when it would cover a few pixels (so the smallest go first); small ones lying dry are under the snow
      const show = smoothstep(3.2, 5.5, pixels).mul(float(1).sub(season.snow.mul(more.y).mul(smoothstep(0.036, 0.016, st.w))));
      mat.positionNode = centre.add(positionLocal.sub(centre).mul(show));
      const tint = varying(more.x), open = varying(more.y), foot = varying(vec2(centre.y.sub(more.z.mul(0.5)), float(1).div(more.z))), wetV = varying(wetA.x), filmV = varying(wetA.y);
      const wet = o.fallWet && !underPond ? max(wetV, o.fallWet(positionWorld)) : wetV;
      // the pebbles' own grey rock for most, then buff, brown and the odd paler one
      const grey = mix(vec3(0.095, 0.10, 0.11), vec3(0.265, 0.26, 0.25), smoothstep(0.0, 0.62, tint));
      const rock = mix(mix(mix(grey, vec3(0.29, 0.235, 0.17), smoothstep(0.62, 0.70, tint)), vec3(0.155, 0.11, 0.075), smoothstep(0.80, 0.86, tint)), vec3(0.36, 0.35, 0.33), smoothstep(0.95, 0.98, tint));
      const up = positionWorld.y.sub(foot.x).mul(foot.y);                                     // 0 at its underside, 1 at its top
      const c = rock.mul(mix(1.0, 0.52, wet)).mul(mix(0.36, 1.0, smoothstep(0.1, 0.7, up)));
      mat.colorNode = withSnow(withWet(underPond && o.caustics ? c.mul(o.caustics(positionWorld)) : c), normalWorld.y.add(0.25), open);
      mat.roughnessNode = wetRough(mix(mix(float(0.74), 0.5, wet), 0.2, filmV));
      return mat;
    };
    const mats = [stoneMaterial(false), stoneMaterial(true)];
    const shape = ([start, count]) => { const g = new THREE.BufferGeometry(), src = G.idx.subarray(start, start + count), map = new Map(), P = [], N = [], idx = new Uint16Array(count);
      for (let k = 0; k < count; k++) { let j = map.get(src[k]); if (j === undefined) { j = map.size; map.set(src[k], j); P.push(G.P[3 * src[k]], G.P[3 * src[k] + 1], G.P[3 * src[k] + 2]); N.push(G.N[4 * src[k]] / 127, G.N[4 * src[k] + 1] / 127, G.N[4 * src[k] + 2] / 127); } idx[k] = j; }
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); return g; };
    const shapes = G.meta.ranges.map(shape);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), qy = new THREE.Quaternion(), s = new THREE.Vector3(), c = new THREE.Vector3(), nUp = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
    let placed = 0;
    for (const [key, unsorted] of lists) {
      // largest first: from further off a patch then sends only the head of its list, the stones big enough to show
      const order = Array.from({ length: unsorted.length / 5 }, (_, k) => k).sort((a, b) => unsorted[5 * b + 3] - unsorted[5 * a + 3]), L = [];
      for (const k of order) L.push(unsorted[5 * k], unsorted[5 * k + 1], unsorted[5 * k + 2], unsorted[5 * k + 3], unsorted[5 * k + 4]);
      const count = L.length / 5, base = shapes[key & 1], g = new THREE.BufferGeometry(), sizes = new Float32Array(count);
      g.setAttribute('position', base.attributes.position); g.setAttribute('normal', base.attributes.normal); g.setIndex(base.index);
      const mesh = new THREE.InstancedMesh(g, mats[(key >> 1) & 1], count), aStone = new Float32Array(count * 4), aMore = new Float32Array(count * 4), aWet = new Float32Array(count * 2);
      let big = 0, bx0 = 1e9, bx1 = -1e9, by0 = 1e9, by1 = -1e9, bz0 = 1e9, bz1 = -1e9, k = 0;
      for (let e = 0; e < L.length; e += 5) {
        const i = L[e], x = L[e + 1], z = L[e + 2], size = L[e + 3], ground = L[e + 4];
        // its own proportions: thinner than it is long, and bedded a third of its thickness into the bed
        const thick = size * (0.42 + 0.3 * rnd(i, 1)), wide = size * (0.62 + 0.33 * rnd(i, 2)), y = ground + thick * (0.5 - (0.28 + 0.17 * rnd(i, 3)));
        nUp.set((G.how[4 * i + 2] - 128) / 127, 0, (G.how[4 * i + 3] - 128) / 127); nUp.y = Math.sqrt(Math.max(1 - nUp.x * nUp.x - nUp.z * nUp.z, 0.04)); nUp.normalize();
        q.setFromUnitVectors(Y, nUp).multiply(qy.setFromAxisAngle(Y, G.how[4 * i + 1] / 255 * Math.PI * 2));
        mesh.setMatrixAt(k, m4.compose(c.set(x, y, z), q, s.set(size, thick, wide)).multiply(TURNS[Math.floor(rnd(i, 4) * 24) % 24]));
        // how wet it lies: as the bed under it, by the same rule (the pond's wash reaches a few centimetres up the beach, to a ragged line; the stream wets its margin)
        const [depth, damp] = streamAt(x, z), reach = 0.036 + 0.012 * (rnd(Math.floor(x * 9), Math.floor(z * 9) + 0.5) - 0.5) + 0.008 * (rnd(i, 6) - 0.5);
        const under = Math.max(sstep(-0.004, -0.018, ground), sstep(0.012, 0.03, depth)), wet = Math.max(sstep(reach, reach - 0.006, ground), sstep(0.10, 0.20, damp + 0.06 * (rnd(i, 7) - 0.5)), under);
        const film = Math.max(Math.max(sstep(0.016, 0.006, ground), sstep(0.34, 0.5, damp)) * (1 - under), 0.5 * under);
        aStone.set([x, y, z, size], 4 * k); aMore.set([rnd(i, 5), ground > 0.03 && damp < 0.45 ? 1 : 0, thick, 0], 4 * k); aWet.set([wet, film], 2 * k); sizes[k] = size; k++;
        big = Math.max(big, size); bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z);
      }
      if (!k) continue;
      mesh.count = k; placed += k;
      g.setAttribute('aStone', new THREE.InstancedBufferAttribute(aStone.subarray(0, 4 * k), 4)); g.setAttribute('aMore', new THREE.InstancedBufferAttribute(aMore.subarray(0, 4 * k), 4));
      g.setAttribute('aWet', new THREE.InstancedBufferAttribute(aWet.subarray(0, 2 * k), 2));
      mesh.instanceMatrix.needsUpdate = true; mesh.receiveShadow = true; mesh.computeBoundingSphere();
      group.add(mesh); tiles.push({ mesh, sizes, x0: bx0, x1: bx1, y0: by0, y1: by1, z0: bz0, z1: bz1, count: k });
    }
    group.stones = placed;
  }

  // ---- twigs and leaves: what the current and the last wash left behind
  const debris = uniform(1), fresh = uniform(0), D = packs.bed_debris;
  if (D?.twigs?.length) {
    // every twig is drawn into one mesh, placed as the bake laid it
    const T = D.twigs, n = T.length / 12, R = D.meta.ranges, P = [], N = [], A = [], Cn = [], idx = [], m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), c = new THREE.Vector3(), s = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const t = 12 * i, [start, count] = R[Math.min(R.length - 1, T[t + 8] | 0)], map = new Map();
      m4.compose(c.set(T[t], T[t + 1], T[t + 2]), q.set(T[t + 3], T[t + 4], T[t + 5], T[t + 6]), s.setScalar(T[t + 7]));
      for (let k = 0; k < count; k++) {
        const src = D.idx[start + k]; let j = map.get(src);
        if (j === undefined) {
          j = P.length / 3; map.set(src, j);
          v.set(D.P[3 * src], D.P[3 * src + 1], D.P[3 * src + 2]).applyMatrix4(m4); P.push(v.x, v.y, v.z);
          v.set(D.N[4 * src], D.N[4 * src + 1], D.N[4 * src + 2]).normalize().applyQuaternion(q); N.push(v.x, v.y, v.z);
          A.push(T[t + 9], T[t + 10], T[t + 11], D.P[3 * src] + 0.5); Cn.push(c.x, c.y, c.z);
        }
        idx.push(j);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('aTwig', new THREE.Float32BufferAttribute(A, 4)); g.setAttribute('aCentre', new THREE.Float32BufferAttribute(Cn, 3)); g.setIndex(idx); g.computeBoundingSphere();
    const mat = new THREE.MeshStandardNodeMaterial({ metalness: 0 }), a = attribute('aTwig', 'vec4'), tv = varying(a);          // tint, rank, sodden, place along the twig
    mat.positionNode = mix(attribute('aCentre', 'vec3'), positionLocal, step(a.y, debris));                                      // (one that is not there this season is drawn at a single point)
    mat.colorNode = (() => {
      const p = positionWorld, grain = mx_noise_float(vec3(tv.w.mul(9.0), p.y.mul(90.0), tv.x.mul(40.0))).mul(0.22).add(1.0);
      const bark = mix(vec3(0.07, 0.052, 0.038), vec3(0.20, 0.16, 0.115), tv.x).mul(grain).mul(mix(1.0, 0.5, tv.z));
      return withSnow(withWet(o.caustics ? bark.mul(o.caustics(p)) : bark), normalWorld.y.add(0.2), smoothstep(0.03, 0.1, p.y));
    })();
    mat.roughnessNode = wetRough(mix(float(0.86), 0.34, tv.z));
    const mesh = new THREE.Mesh(g, mat); mesh.receiveShadow = true; group.add(mesh); group.twigs = n;
  }
  if (D?.leaves?.length) {
    // dead leaves, brown for most of the year; in autumn the newest have the maples' colour. Those held under by the stream are dark and sodden.
    const dead = t => mix(mix(vec3(0.11, 0.06, 0.03), vec3(0.27, 0.16, 0.065), t), paletteOf('mapleA')(t), fresh);
    makeLeafLitter(group, { inst: D.leaves }, { atlas: o.atlas, palettes: [dead, t => dead(t).mul(0.42)], presence: debris });
    group.leaves = D.leaves.length / 12;
  }

  const AMOUNT = [0.3, 0.38, 1.0, 0.55];                                // how much of the debris lies about: spring, summer, autumn, winter (before the snow)
  group.update = camera => {
    const e = camera.position, px = look.pixel.value; let drawn = 0;
    for (const t of tiles) {                                              // each patch sends only the stones that would still cover a few pixels at its nearest point
      const d = Math.hypot(Math.max(t.x0 - e.x, 0, e.x - t.x1), Math.max(t.y0 - e.y, 0, e.y - t.y1), Math.max(t.z0 - e.z, 0, e.z - t.z1));
      const least = 3.2 * Math.max(d, 0.05) * px; let a = 0, b = t.count;         // (its sizes run largest first: find where they drop below that)
      while (a < b) { const m = (a + b) >> 1; if (t.sizes[m] >= least) a = m + 1; else b = m; }
      t.mesh.count = a; t.mesh.visible = a > 0; drawn += a;
    }
    group.drawn = drawn;
    const sv = season.t.value, i = Math.floor(sv) % 4, k = sv - Math.floor(sv);
    debris.value = (AMOUNT[i] * (1 - k) + AMOUNT[(i + 1) % 4] * k) * (1 - season.snow.value);
    fresh.value = 0.55 * Math.max(0, 1 - Math.abs(sv - 2) / 0.8);
  };
  return group;
}
