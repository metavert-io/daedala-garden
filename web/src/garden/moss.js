// Japanese garden — moss you could touch. Near the camera the ground wears real tufts: clumps of hair-cap, cushion and
// feather moss modelled by Daedala's moss op (scenes/ground-moss.ts), photographed from the side and stood up here as three
// small leaning cards each. They stand on a grid that follows the camera, but every cell of the grid belongs to a place in the
// garden: which kind grows there, how big, which way it faces all come from the place, so nothing swims as you walk. Three
// grids, fine to coarse: the fine one reaches a couple of metres, the coarse one ten; each tuft shrinks into the ground as it
// nears the end of its reach, where the moss tiles of the ground (mosslook.js) carry on alone. The same tufts grow on the
// stones' mossy tops and round their feet.
import * as THREE from 'three/webgpu';
import {
  Fn, float, int, uint, vec2, vec3, texture, positionGeometry, instanceIndex, uniform, uniformArray, attribute, mix, smoothstep, floor, length, hash,
  cameraPosition, varying, select, step, normalize, cross, sin, cos, transformNormalToView,
} from 'three/tsl';
import { season, withWet } from './env.js';
import { mossLook } from './mosslook.js';

// cell: metres between tufts; reach: how far from the camera they are drawn; size: of the cards (1 = as modelled, 6 cm across);
// squat: the far ones are wide and low, standing for several clumps
const RINGS = [
  { cell: 0.034, reach: 2.3, size: 0.70, squat: 1.0, seed: 101 },
  { cell: 0.066, reach: 5.0, size: 1.18, squat: 0.85, seed: 202 },
  { cell: 0.130, reach: 9.5, size: 1.95, squat: 0.7, seed: 303 },
];
const KEEP = 0.9;                                                    // the share of cells that hold a tuft on open moss (all of them along an edge)
const STONE_DENSITY = 900, STONE_REACH = 11;                         // tufts per square metre of mossy stone; how far off they are drawn

/** Three leaning cards about one root. position: x across the card (-0.5..0.5), y up it (0..1), z which card (0, 1, 2). */
function cards() {
  const pos = [], idx = [];
  for (let c = 0; c < 3; c++) { pos.push(-0.5, 0, c, 0.5, 0, c, 0.5, 1, c, -0.5, 1, c); idx.push(4 * c, 4 * c + 1, 4 * c + 2, 4 * c, 4 * c + 2, 4 * c + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e3); return g;
}

/** The material that stands a tuft up. src (nodes, all per tuft): root (where it grows), up (the way it grows), size, squat,
 *  cell (which clump of the picture), yaw, tint (vec3), rnd. A tuft of size 0 is not drawn. */
function tuftMaterial(src) {
  const tuft = mossLook.tex.tuft, NC = tuft.cols, CELL = tuft.cell_metres[0];
  const mat = new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide, roughness: 0.92, metalness: 0 });
  mat.alphaToCoverage = true; mat.specularIntensity = 0.2;
  const s = positionGeometry.x, t = positionGeometry.y, ci = positionGeometry.z;
  const tops = uniformArray(tuft.top.map(v => Math.min(1, v + 0.04)));      // how far up its cell each clump reaches: the card stops there
  const top = tops.element(int(src.cell));
  const ang = src.yaw.add(ci.mul(2.0944)), R = vec3(cos(ang), 0, sin(ang));
  const A = normalize(cross(src.up, R)), T = cross(A, src.up);              // along the card; the way its top leans
  const w = src.size.mul(CELL), h = w.mul(top).mul(src.squat), lean = mix(0.22, 0.5, src.rnd);
  const flip = select(hash(src.rnd.mul(977.0).add(ci)).greaterThan(0.5), float(1), float(-1));
  mat.positionNode = src.root.add(A.mul(s.mul(w))).add(T.mul(w.mul(0.05).add(t.mul(h).mul(lean)))).add(src.up.mul(t.mul(h).sub(w.mul(0.11))));      // planted a third deep: only the tops stand clear
  const vUv = varying(vec2(src.cell.add(0.5).add(s.mul(0.96).mul(flip)).div(NC), t.mul(top)));
  const vT = varying(t), vTint = varying(src.tint), vShade = varying(src.shade ?? float(1));
  const vN = varying(normalize(src.up.add(T.mul(0.3)).add(A.mul(s.mul(0.7)))));                             // shaded as one soft mound, not as flat cards
  const tx = texture(tuft.c, vUv);
  const col = Fn(() => withWet(tx.rgb.mul(vTint)));
  mat.colorNode = col();
  mat.opacityNode = tx.a; mat.alphaTestNode = float(0.42);
  mat.normalNode = transformNormalToView(normalize(vN));
  // the sun comes through the tips
  mat.thicknessColorNode = col().mul(vec3(1.3, 1.15, 0.45)).mul(smoothstep(0.1, 0.9, vT));
  mat.thicknessDistortionNode = float(0.35); mat.thicknessAmbientNode = float(0.0); mat.thicknessAttenuationNode = float(0.9);
  mat.thicknessPowerNode = float(3.0); mat.thicknessScaleNode = float(1.5);
  mat.aoNode = mix(0.6, 1.0, smoothstep(0.0, 0.7, vT)).mul(vShade);
  // The cards stand many deep, and shading every layer of them costs several times what they are worth (as with the leaves:
  // foliage.js). So they are drawn twice: first only their depth, with a material that does nothing but look up the cut-out;
  // then shaded with depth writing off, so that only the front layer at each pixel is ever lit.
  const pre = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, colorWrite: false });
  pre.alphaToCoverage = true; pre.positionNode = mat.positionNode; pre.opacityNode = mat.opacityNode; pre.alphaTestNode = mat.alphaTestNode;
  pre.polygonOffset = true; pre.polygonOffsetFactor = 1; pre.polygonOffsetUnits = 2;
  mat.depthWrite = false;
  return { mat, pre };
}

const place = (mesh, scene, name, order = 2) => { mesh.name = name; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = order === 2; mesh.layers.set(1); mesh.renderOrder = order; scene.add(mesh); return mesh; };
/** One set of tufts as its two meshes: depth first (after the ground and the stones, which hide most of it), then the shading. */
const pair = (geo, { mat, pre }, count, scene, name) => { const d = new THREE.Mesh(geo, pre), m = new THREE.Mesh(geo, mat); d.count = m.count = count; place(d, scene, name + '_depth', 1); return place(m, scene, name); };

/** Tufts on the stones: points picked on every triangle that carries moss (its top, or its foot where it stands in moss).
 *  They are kept in patches five metres square, so only the stones near the camera and in view are drawn at all. */
function makeStoneTufts(scene, pack, geo) {
  const P = pack.P, N = pack.N, aux = pack.aux, idx = pack.idx, foot = mossLook.stoneFoot(pack), PATCH = 5, patches = new Map();
  let seed = 1; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296; };
  for (let k = 0; k < idx.length; k += 3) {
    const a = idx[k], b = idx[k + 1], c = idx[k + 2];
    const ga = Math.max(aux[2 * a] * 1.3, foot[a]), gb = Math.max(aux[2 * b] * 1.3, foot[b]), gc = Math.max(aux[2 * c] * 1.3, foot[c]);
    if (Math.max(ga, gb, gc) < 0.5) continue;
    const ax = P[3 * a], ay = P[3 * a + 1], az = P[3 * a + 2], ux = P[3 * b] - ax, uy = P[3 * b + 1] - ay, uz = P[3 * b + 2] - az, vx = P[3 * c] - ax, vy = P[3 * c + 1] - ay, vz = P[3 * c + 2] - az;
    const area = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    let n = area * STONE_DENSITY; n = Math.floor(n) + (rnd() < n - Math.floor(n) ? 1 : 0);
    for (let j = 0; j < n; j++) {
      let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const g = ga * (1 - u - v) + gb * u + gc * v; if (g + (rnd() - 0.5) * 0.2 < 0.58) continue;
      const x = ax + ux * u + vx * v, y = ay + uy * u + vy * v, z = az + uz * u + vz * v; if (y < mossLook.heightAt(x, z) + 0.004) continue;      // the part of a stone that is in the ground grows nothing
      const nx = N[4 * a] * (1 - u - v) + N[4 * b] * u + N[4 * c] * v, ny = N[4 * a + 1] * (1 - u - v) + N[4 * b + 1] * u + N[4 * c + 1] * v, nz = N[4 * a + 2] * (1 - u - v) + N[4 * b + 2] * u + N[4 * c + 2] * v, nl = Math.hypot(nx, ny, nz) || 1;
      const flat = ny / nl, r = rnd();
      // feather moss mostly; cushions and a little hair-cap where the top is level
      const cell = flat > 0.8 && r < 0.22 ? 4 + (rnd() < 0.5 ? 0 : 1) : flat > 0.85 && r < 0.36 ? 0 : 6 + (rnd() < 0.5 ? 0 : 1);
      const key = Math.floor(x / PATCH) + ',' + Math.floor(z / PATCH); let q = patches.get(key); if (!q) patches.set(key, q = { root: [], nrm: [], misc: [] });
      q.root.push(x, y, z); q.nrm.push(nx / nl, ny / nl, nz / nl); q.misc.push((0.62 + 0.5 * rnd()) * Math.min(1.15, 0.55 + 0.6 * g), cell, rnd() * 6.2832, rnd());
    }
  }
  if (!patches.size) return null;
  const aRoot = attribute('aRoot', 'vec3'), aNrm = attribute('aNrm', 'vec3'), aMisc = attribute('aMisc', 'vec4');
  const up = normalize(aNrm.mul(0.55).add(vec3(0, 0.6, 0)));
  const near = float(1).sub(smoothstep(STONE_REACH * 0.6, STONE_REACH * 0.95, length(aRoot.sub(cameraPosition))));
  const bare = float(1).sub(smoothstep(0.15, 0.5, season.snow.mul(smoothstep(0.25, 0.7, aNrm.y))));        // under the stone's cap of snow
  const tint = mix(vec3(0.86, 0.95, 0.9), vec3(1.14, 1.06, 0.84), aMisc.w).mul(season.moss);
  const mats = tuftMaterial({ root: aRoot.sub(aNrm.mul(0.003)), up, size: aMisc.x.mul(near).mul(bare), squat: float(0.9), cell: aMisc.y, yaw: aMisc.z, tint, rnd: aMisc.w });
  const group = new THREE.Group(), box = new THREE.Box3(); group.name = 'moss_stone_tufts'; group.userData.tufts = 0;
  for (const q of patches.values()) {
    const g = geo.clone(), n = q.root.length / 3;
    g.setAttribute('aRoot', new THREE.InstancedBufferAttribute(new Float32Array(q.root), 3)); g.setAttribute('aNrm', new THREE.InstancedBufferAttribute(new Float32Array(q.nrm), 3));
    g.setAttribute('aMisc', new THREE.InstancedBufferAttribute(new Float32Array(q.misc), 4));
    box.makeEmpty(); for (let i = 0; i < n; i++) box.expandByPoint(new THREE.Vector3(q.root[3 * i], q.root[3 * i + 1], q.root[3 * i + 2]));
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); g.boundingSphere.radius += 0.12;
    const mesh = pair(g, mats, n, group, 'stone_tufts'); group.userData.tufts += n;
  }
  for (const m of group.children) m.frustumCulled = true;
  scene.add(group);
  const at = new THREE.Vector3();
  group.userData.update = camera => { for (const m of group.children) m.visible = at.copy(m.geometry.boundingSphere.center).distanceTo(camera.position) < STONE_REACH + m.geometry.boundingSphere.radius; };
  return group;
}

export function makeMoss(scene, terrain, tex, opt = {}) {
  if (!mossLook.ready) return null;                                    // not baked, or switched off
  const { heightTex, wuv } = terrain, { F1, F2, fuv, tint, clumpAt, cvOf, edgeOf } = mossLook, geo = cards(), rings = [];
  for (const ring of (opt.rings ?? RINGS)) {
    const half = ring.reach * 0.68, G = Math.ceil(2 * half / ring.cell), base = uniform(new THREE.Vector2());
    // every slot of the grid takes the cell of the garden that falls on it: as the grid moves on, a slot left behind turns up ahead
    const i = int(instanceIndex), ix = float(i.mod(G)), iz = float(i.div(G)), wrap = a => a.sub(floor(a.div(G)).mul(G));
    const cx = base.x.add(wrap(ix.sub(base.x))), cz = base.y.add(wrap(iz.sub(base.y)));
    const seed = uint(cx.add(32768.0)).mul(uint(73856093)).bitXor(uint(cz.add(32768.0)).mul(uint(19349663))).add(uint(ring.seed));
    const rnd = k => hash(seed.add(uint(k * 7919)));
    const xz = vec2(cx.add(rnd(1)), cz.add(rnd(2))).mul(ring.cell), p0 = vec3(xz.x, 0, xz.y);
    const root = vec3(xz.x, texture(heightTex, wuv(p0)).r, xz.y);
    const f1 = texture(F1, fuv(p0)), f2 = texture(F2, fuv(p0));         // (cushion, feather, dry, cover) and (tone, warmth, edge, open sky)
    const edge = edgeOf(cvOf(f1.a, f1.b), clumpAt(xz), rnd(3).sub(0.5).mul(0.12));                          // the same edge the ground draws: the tufts stop where its moss stops
    const there = step(-0.03, edge).mul(step(rnd(4), mix(KEEP, 1.0, f2.b)));
    const pick = rnd(5), var2 = step(0.5, rnd(6));
    const cell = select(pick.lessThan(f1.r), var2.add(4.0), select(pick.lessThan(f1.r.add(f1.g)), var2.add(6.0),
      select(rnd(7).lessThan(f1.b.mul(0.9)), step(0.85, rnd(6)).add(2.0), step(0.96, rnd(6)))));                // one hair-cap clump in twenty-five carries capsules
    const near = float(1).sub(smoothstep(ring.reach * 0.6, ring.reach * 0.95, length(root.sub(cameraPosition))));
    const grow = there.mul(near).mul(float(1).sub(smoothstep(0.2, 0.55, season.snow.mul(smoothstep(0.35, 0.8, f2.a)))));      // under the snow there is nothing to see; where it lies thin, under the trees, the tufts show
    const size = mix(0.72, 1.28, rnd(8)).mul(f2.b.mul(0.25).add(1.0)).mul(ring.size).mul(grow);
    const mats = tuftMaterial({ root, up: vec3(0, 1, 0), size, squat: float(ring.squat), cell, yaw: rnd(9).mul(6.2832), tint: tint(f2).mul(mix(0.86, 1.16, rnd(10))).mul(season.moss), shade: f2.a, rnd: rnd(11) });
    rings.push({ ring, half, G, base, mesh: pair(geo, mats, G * G, scene, 'moss_tufts_' + rings.length) });
  }
  rings[0].mesh.userData.look = mossLook;                              // (for tools/checks/garden-moss.mjs)
  const stones = opt.stones ?? mossLook.stones, onStones = stones ? makeStoneTufts(scene, stones, geo) : null;
  const fwd = new THREE.Vector3();
  return { rings, onStones, count: rings.reduce((n, r) => n + r.G * r.G, 0) + (onStones?.userData.tufts ?? 0),
    update(camera) {
      camera.getWorldDirection(fwd); onStones?.userData.update(camera);
      for (const r of rings) {                                           // the grid sits ahead of the camera, where the view is
        const cx = camera.position.x + fwd.x * r.ring.reach * 0.5, cz = camera.position.z + fwd.z * r.ring.reach * 0.5;
        r.base.value.set(Math.floor((cx - r.half) / r.ring.cell), Math.floor((cz - r.half) / r.ring.cell));
      }
    } };
}
