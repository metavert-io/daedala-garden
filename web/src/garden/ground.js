// Japanese garden — ground cover: blades (iris, hakone and mondo grass), fallen leaves, lily pads, plain meshes.
import * as THREE from 'three/webgpu';
import {
  Fn, float, vec2, vec3, vec4, attribute, positionLocal, positionWorld, mix, smoothstep, clamp, dot, normalize, max, pow, abs, sin, cos,
  length, uv, texture, varying, fract, floor, mx_noise_float, select, If, normalLocal, cameraPosition, transformNormalToView,
} from 'three/tsl';
import { look, season, paletteOf, withSnow, withWet, wetRough } from './env.js';
import { sway } from './foliage.js';

/** A plain lit mesh from a pack { P, N (int8 x4), idx } with a colour node. */
export function makeMesh(scene, pack, colorNode, { roughness = 0.9, castShadow = true } = {}) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pack.P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(pack.N, 4, true));
  g.setIndex(new THREE.BufferAttribute(pack.idx, 1)); g.computeBoundingSphere();
  const mat = new THREE.MeshStandardNodeMaterial({ roughness, metalness: 0 });
  mat.colorNode = colorNode;
  const mesh = new THREE.Mesh(g, mat); mesh.castShadow = castShadow; mesh.receiveShadow = true; scene.add(mesh);
  return mesh;
}

/** Blades of iris, hakone grass and mondo grass. pack: { P, misc: one row per blade (rows of points, points to a row, kind, tint,
 *  length, random, dead, depth of the fold) }. A blade is a strip: three points wide (edge, keel, edge) and really folded along its
 *  keel into a V, or two points wide (mondo grass, dead leaves) with the fold only shaded. The bake sends the points; the triangles,
 *  the normals (each half of the fold faces a little toward the other), the direction across the blade and the per-blade values
 *  are made here. */
export function makeBlades(scene, pack) {
  if (!pack.misc) { console.warn('blades: the pack has no per-blade records (an older bake): run `npm run bake -- plants` again'); return new THREE.Object3D(); }
  const P = pack.P, M = pack.misc, W = pack.misc.itemSize, nb = M.length / W, nv = P.length / 3;
  const nrm = new Int8Array(nv * 4), sid = new Int8Array(nv * 4), uvs = new Float32Array(nv * 2), auxA = new Float32Array(nv * 4), ext = new Float32Array(nv * 2);
  let nt = 0; for (let b = 0; b < nb; b++) nt += (Math.round(M[W * b]) - 1) * (Math.round(M[W * b + 1]) - 1) * 2;
  const idx = new Uint32Array(nt * 3), i8 = x => Math.max(-127, Math.min(127, Math.round(x * 127)));
  const L = new THREE.Vector3(), R = new THREE.Vector3(), T = new THREE.Vector3(), S = new THREE.Vector3(1, 0, 0), N = new THREE.Vector3(0, 0, 1), Q = new THREE.Vector3();
  let o = 0, k = 0;
  for (let b = 0; b < nb; b++) {
    const m = W * b, rows = Math.round(M[m]), cols = Math.round(M[m + 1]), kind = Math.round(M[m + 2]), tint = M[m + 3], len = M[m + 4], rnd = M[m + 5], dead = Math.round(M[m + 6]), fold = M[m + 7];
    for (let r = 0; r < rows; r++) {
      const i = o + cols * r, v = r / (rows - 1), a = 3 * (o + cols * Math.max(r - 1, 0)), c = 3 * (o + cols * Math.min(r + 1, rows - 1));
      L.fromArray(P, 3 * i); R.fromArray(P, 3 * (i + cols - 1));
      T.set(P[c] + P[c + 3 * (cols - 1)] - P[a] - P[a + 3 * (cols - 1)], P[c + 1] + P[c + 3 * (cols - 1) + 1] - P[a + 1] - P[a + 3 * (cols - 1) + 1], P[c + 2] + P[c + 3 * (cols - 1) + 2] - P[a + 2] - P[a + 3 * (cols - 1) + 2]).normalize();      // the way the blade runs here
      if (L.distanceToSquared(R) > 1e-10) { S.subVectors(R, L).normalize(); N.crossVectors(S, T).normalize(); }      // across the blade, and its inner face (the tip is a point: it keeps the last row's)
      for (let j = 0; j < cols; j++) {
        const u = j / (cols - 1);
        Q.copy(N).addScaledVector(S, (1 - 2 * u) * fold).normalize();
        nrm.set([i8(Q.x), i8(Q.y), i8(Q.z), 0], 4 * (i + j)); sid.set([i8(S.x), i8(S.y), i8(S.z), 0], 4 * (i + j));
        uvs.set([u, v], 2 * (i + j));
        auxA.set([v * (dead ? 0.4 : kind === 0 ? 1.3 : 2.0), len * v * (dead ? 0.3 : 1), tint, kind], 4 * (i + j)); ext.set([rnd, dead], 2 * (i + j));
        if (r < rows - 1 && j < cols - 1) { const p0 = i + j; idx.set([p0, p0 + cols + 1, p0 + 1, p0, p0 + cols, p0 + cols + 1], k); k += 6; }
      }
    }
    o += cols * rows;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 4, true)); g.setAttribute('aSide', new THREE.BufferAttribute(sid, 4, true));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setAttribute('aAux', new THREE.BufferAttribute(auxA, 4)); g.setAttribute('aExt', new THREE.BufferAttribute(ext, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere();
  const mat = new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide, roughness: 0.55, metalness: 0 });
  mat.specularIntensity = 0.55;
  const aux = attribute('aAux', 'vec4'), aExt = attribute('aExt', 'vec2');
  mat.positionNode = Fn(() => positionLocal.add(sway(positionLocal, aux.x, aux.y, float(1.0)).mul(1.6)))();
  const kind = varying(aux.w), tint = varying(aux.z), rnd = varying(aExt.x), dead = varying(aExt.y);
  const isGrass = smoothstep(0.5, 0.6, kind), isMondo = smoothstep(1.5, 1.6, kind);
  // Fine detail is drawn only where it is wider than a pixel: the veins that run the length of the blade (iris 12, hakone grass 8, mondo 4).
  const fine = smoothstep(3.4, 1.3, length(positionWorld.sub(cameraPosition)));
  const veinAt = u => u.mul(mix(12.0, mix(8.0, 4.0, isMondo), isGrass)).mul(6.2832);
  const keel = smoothstep(0.09, 0.0, abs(uv().x.sub(0.5)));
  // how far the tip has died back: a little on every blade, more as the year goes on (most in winter, least on spring's new growth)
  const late = smoothstep(0.0, 2.6, season.t).sub(smoothstep(3.3, 4.0, season.t));
  const brown = Fn(() => {
    const v = uv().y, u = uv().x, reach = pow(rnd, 2.5).mul(mix(0.10, 0.34, late)).add(mix(0.012, 0.05, late));
    const ragged = sin(u.mul(23.0).add(rnd.mul(40.0))).mul(sin(v.mul(61.0).add(rnd.mul(17.0)))).mul(0.03).add(abs(u.sub(0.5)).mul(0.10));     // a ragged line, further down the edges
    return smoothstep(float(1).sub(reach), float(1).sub(reach.mul(0.45)), v.add(ragged));
  })();
  const straw = mix(vec3(0.19, 0.15, 0.075), vec3(0.40, 0.34, 0.19), tint);
  const col = Fn(() => {
    const v = uv().y, u = uv().x;
    const iris = paletteOf('iris')(tint), hakone = paletteOf('hakone')(tint);          // both follow the season (hakone grass turns gold in autumn, straw in winter)
    const mondo = mix(vec3(0.015, 0.05, 0.02), vec3(0.05, 0.12, 0.04), tint);
    const c = mix(iris, mix(hakone, mondo, isMondo), isGrass).toVar();
    c.mulAssign(mix(0.45, 1.1, smoothstep(0.0, 0.7, v)));                               // dark at the crown of the tuft
    c.mulAssign(mix(1.0, 0.78, keel));                                                  // the keel
    c.mulAssign(mix(1.0, cos(veinAt(u)).mul(0.10).add(0.95), fine));                    // veins: ridges a little lighter than the grooves between
    c.assign(mix(c, straw.mul(1.15), brown)); c.mulAssign(float(1).sub(brown.mul(float(1).sub(brown)).mul(1.6)));     // dead tip, with a dark line where it meets the green
    const old = straw.mul(sin(v.mul(37.0).add(rnd.mul(50.0))).mul(sin(u.mul(9.0).add(v.mul(13.0)))).mul(0.16).add(0.86)).mul(mix(0.7, 1.0, smoothstep(0.0, 0.5, v)));      // blotched
    return withSnow(withWet(mix(c, old, dead)), mix(v.mul(0.9), smoothstep(0.012, 0.05, positionWorld.y).mul(0.8), dead), 0.75);      // snow bows the tips and buries last year's leaves (not the ones afloat)
  })();
  mat.colorNode = col;
  // the blade's own shape in the light: the two halves of the fold, and the fine ridges of the veins across it
  const nV = varying(normalLocal), sV = varying(attribute('aSide', 'vec4').xyz);
  const seenN = Fn(() => {                                              // the side that faces the eye
    const n = normalize(normalize(nV).add(normalize(sV).mul(sin(veinAt(uv().x)).mul(0.28).mul(fine))));
    return select(dot(n, cameraPosition.sub(positionWorld)).lessThan(0.0), n.negate(), n);
  })();
  mat.normalNode = transformNormalToView(seenN);
  // a waxy sheen that runs the length of the blade: glossy on the ridges, duller in the grooves; dead leaves are matt
  const gloss = mix(mix(0.40, mix(0.50, 0.34, isMondo), isGrass), 0.9, dead.max(brown.mul(0.8)));
  mat.roughnessNode = wetRough(gloss.add(float(0.5).sub(cos(veinAt(uv().x)).mul(0.5)).mul(0.16).mul(fine)));
  // The sun through the blade: a blade whose other side is in the sun is lit through, from wherever it is seen (and brightest looking
  // toward the sun). Less light comes through the keel, almost none through a dead leaf.
  const through = clamp(dot(seenN, look.sunDir).negate().mul(1.6), 0, 1);
  mat.thicknessColorNode = col.mul(vec3(1.2, 1.1, 0.5)).mul(mix(1.0, 0.45, keel)).mul(mix(1.0, 0.25, dead)).mul(through);
  mat.thicknessDistortionNode = float(0.3); mat.thicknessAttenuationNode = float(0.8); mat.thicknessPowerNode = float(3.0); mat.thicknessScaleNode = float(1.3);
  mat.thicknessAmbientNode = float(0.22);
  // (No depth pass first, unlike the leaf cards: blades are solid, nothing is cut out of them, so the GPU already shades only the one in front.)
  const mesh = new THREE.Mesh(g, mat); mesh.castShadow = true; mesh.receiveShadow = true; scene.add(mesh);
  return mesh;
}

/** Fallen maple leaves lying on the ground. pack.inst rows: x, y, z, quaternion xyzw, size, variant, tint, tree, on water */
export function makeLeafLitter(scene, pack, opt) {
  const { atlas, palettes } = opt;
  const inst = pack.inst, STR = 12, all = inst.length / STR;
  const rows = []; for (let i = 0; i < all; i++) if (inst[STR * i + 11] < 0.5) rows.push(i);
  const g = new THREE.PlaneGeometry(1, 1, 1, 1); g.rotateX(-Math.PI / 2);
  const data = new Float32Array(rows.length * 4);
  const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.75, metalness: 0 });
  mat.alphaToCoverage = true;
  const a = attribute('aLeaf', 'vec4');                              // variant, tint, tree, random
  const vV = varying(a);
  const cell = Fn(() => { const v = vV.x; return uv().add(vec2(v.mod(2.0), floor(v.div(2.0)))).mul(0.5); });
  const tx = atlas ? texture(atlas, cell()) : null;
  const mask = Fn(() => {
    const q = uv().sub(0.5).mul(2.0);
    const lobes = cos(q.y.atan(q.x).mul(7.0)).mul(0.25).add(0.7);
    return smoothstep(0.02, -0.02, length(q).sub(lobes));
  });
  mat.colorNode = Fn(() => {
    const c = mix(palettes[0](vV.y), palettes[1](vV.y), vV.z).mul(0.8).toVar();      // fallen leaves are a little duller
    if (tx) c.mulAssign(tx.r.mul(1.35));
    return withSnow(withWet(c), float(0.7), 0.85);
  })();
  const there = vV.w.lessThan(opt.presence ?? season.leaf.litter).select(1.0, 0.0);
  mat.opacityNode = (tx ? tx.a : mask()).mul(there); mat.alphaTestNode = float(0.5);
  const mesh = new THREE.InstancedMesh(g, mat, rows.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  rows.forEach((i, k) => {
    const o = STR * i;
    p.set(inst[o], inst[o + 1], inst[o + 2]); q.set(inst[o + 3], inst[o + 4], inst[o + 5], inst[o + 6]); s.setScalar(inst[o + 7]);
    mesh.setMatrixAt(k, m4.compose(p, q, s));
    data.set([inst[o + 8], inst[o + 9], inst[o + 10], (k * 0.618) % 1], 4 * k);
  });
  g.setAttribute('aLeaf', new THREE.InstancedBufferAttribute(data, 4));
  mesh.instanceMatrix.needsUpdate = true; mesh.receiveShadow = true; mesh.frustumCulled = false; scene.add(mesh);
  return mesh;
}

/** Lily pads on the water. pack.inst rows: x, y, z, scale, yaw degrees, flower. Uses the baked pad model when given. */
export function makeLilyPads(scene, pack, { padGeometry = null, flowerGeometry = null, waterY = 0 } = {}) {
  const inst = pack.inst, n = inst.length / 6;
  let g = padGeometry;
  if (!g) {                                                          // placeholder: a notched disc
    const shape = new THREE.Shape(); const R = 0.11;
    for (let i = 0; i <= 44; i++) { const a = 0.14 + (i / 44) * (Math.PI * 2 - 0.28); const x = Math.cos(a) * R, y = Math.sin(a) * R; i ? shape.lineTo(x, y) : shape.moveTo(x, y); }
    shape.lineTo(0, 0);
    g = new THREE.ShapeGeometry(shape); g.rotateX(-Math.PI / 2);
  }
  const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.35, metalness: 0 });
  const rnd = attribute('aRnd', 'float');
  mat.colorNode = Fn(() => {
    const p = positionLocal.xz; const r = length(p).div(0.11);
    const veins = sin(p.y.atan(p.x).mul(18.0)).mul(0.5).add(0.5);
    const c = mix(vec3(0.05, 0.16, 0.04), vec3(0.14, 0.30, 0.07), rnd).mul(mix(0.85, 1.1, veins.mul(smoothstep(0.1, 0.9, r))));
    return mix(c, vec3(0.20, 0.17, 0.05), smoothstep(0.82, 1.0, r).mul(rnd).mul(0.6));           // browning rims in autumn
  })();
  // pads ride the ripples a little
  // (positionLocal already carries the pad's own placement, so it shrinks about its own centre, passed in as an attribute)
  const centre = attribute('aCentre', 'vec3');
  mat.positionNode = Fn(() => centre.add(positionLocal.sub(centre).mul(smoothstep(rnd.mul(0.6), rnd.mul(0.6).add(0.4), season.leaf.lily))).add(vec3(0, sin(look.t.mul(1.1).add(rnd.mul(40.0))).mul(0.0025), 0)))();
  const mesh = new THREE.InstancedMesh(g, mat, n);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const rv = new Float32Array(n), cen = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const o = 6 * i; p.set(inst[o], waterY + 0.004 + (i % 7) * 0.0004, inst[o + 2]); q.setFromAxisAngle(up, inst[o + 4] * Math.PI / 180); s.setScalar(inst[o + 3]);
    mesh.setMatrixAt(i, m4.compose(p, q, s)); rv[i] = (i * 0.618) % 1; cen.set([p.x, p.y, p.z], 3 * i);
  }
  g.setAttribute('aRnd', new THREE.InstancedBufferAttribute(rv, 1)); g.setAttribute('aCentre', new THREE.InstancedBufferAttribute(cen, 3));
  mesh.instanceMatrix.needsUpdate = true; mesh.receiveShadow = true; mesh.castShadow = false; mesh.frustumCulled = false; scene.add(mesh);
  return mesh;
}
