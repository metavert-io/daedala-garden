// Japanese garden — fern fronds near the camera. From a few metres off a frond is one bent card with the picture of a frond on it
// (foliage.js). Near the camera the same frond is built for real: a stem (the rachis) and every pinna as a leaflet of its own,
// which rises from the stem, hangs toward its tip and turns a little about its length; each nods by itself in the wind. The
// leaflets are cut-outs from the fern_pinna atlas and stand exactly where the card's picture has them (the plants bake writes that plan:
// tex/fern_fronds.json, scenes/plants.bake.ts), flat on the card's own surface at the distance where one takes over
// from the other, so nothing jumps: between R0 and R1 the card is dissolved into the real frond pixel by pixel, and only inside
// R0 do the leaflets let go of the card's shape. Only the fronds near the camera are drawn at all (a short list, kept up to date).
import * as THREE from 'three/webgpu';
import {
  Fn, float, vec2, vec3, attribute, positionGeometry, positionWorld, cameraPosition, mix, smoothstep, clamp, dot, normalize, max, exp, sin, cos,
  length, cross, uv, texture, transformNormalToView, mx_noise_float, varying, select, fract, uniform, screenCoordinate,
} from 'three/tsl';
import { look, withSnow, withWet, wetRough } from './env.js';
import { sway, gustAt, packedNormal } from './foliage.js';

const R0 = 4.0, R1 = 5.2;                                             // metres: real fronds inside R0, cards beyond R1
const eye = uniform(new THREE.Vector3(0, -999, 0));                   // where the viewer stands (also while the shadow map is drawn); far away until there are fronds
const nearOf = base => float(1).sub(smoothstep(R0, R1, length(base.sub(eye))));
// one grain for both, so that every pixel shows exactly one of the two
const grain = () => fract(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(52.9829189));
/** For the cards (opt.cut of makeSprays): 1 where the card is drawn, 0 where the real frond has taken its place. base: the frond's foot. */
export const fernCardKeep = base => varying(nearOf(base)).lessThanEqual(grain()).select(1.0, 0.0);

/** pack: the fern_sprays records (P, axis, N, misc: size, variant, ..., tint). opt: { dir (where the textures are), palette, presence,
 *  aspect, bend, fold (the card's shape: the same numbers makeSprays is given), glow, translucency, snow }. Resolves to null if
 *  the plan or the pinna atlas is not baked (then the cards are drawn at every distance). */
export async function makeFronds(scene, pack, opt) {
  const { dir, palette, presence = null, aspect = 0.27, bend = 0.55, fold = 0.03 } = opt;
  const loader = new THREE.TextureLoader();
  const load = async file => { try { const t = await loader.loadAsync(dir + file); t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 8; return t; } catch { return null; } };
  const [plan, tA, tB] = await Promise.all([fetch(dir + 'fern_fronds.json').then(r => (r.ok ? r.json() : null)).catch(() => null), load('fern_pinna_a.webp').then(t => t ?? load('fern_pinna_a.png')),
    load('fern_pinna_b.webp').then(t => t ?? load('fern_pinna_b.png'))]);
  if (!plan || !tA || !tB) return null;

  // ---------------------------------------------------------------- one frond of each kind, flat: x across and y along the card (in card lengths)
  const M = 0.012;                                                    // the card's picture stops this far short of the edge of its cell (makeSprays)
  const toCard = (u, v) => [((u - M) / (1 - 2 * M) - 0.5) * aspect, (v - M) / (1 - 2 * M)];
  const PN = plan.pinna, [pcw, pch] = PN.cell_cm, [pcols, prows] = PN.grid, cm = 1 / (plan.cell_cm[1] * (1 - 2 * M));       // a centimetre of the picture, in card lengths
  const hash = (a, b) => { const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return x - Math.floor(x); };
  const frondOf = (cell, kind) => {
    const pos = [], uvs = [], leaf = [], more = [], idx = [], SIDES = 4, ROWS = 5;
    // the stem: a four-sided tube through every other point of the rachis (aLeaf: round the tube as cos and sin, its radius; aMore.w < 0 marks it)
    const spine = cell.rachis.filter((q, i) => i % 2 === 0 || i === cell.rachis.length - 1);
    spine.forEach(([u, v, r]) => { const [x, y] = toCard(u, v);
      for (let j = 0; j < SIDES; j++) { const a = j / SIDES * 6.2832; pos.push(x, y, 0); uvs.push(0, 0); leaf.push(Math.cos(a), Math.sin(a), r * cm, 0); more.push(0, 0, 0, -1); } });
    for (let i = 0; i < spine.length - 1; i++) for (let j = 0; j < SIDES; j++) { const a = i * SIDES + j, b = i * SIDES + (j + 1) % SIDES; idx.push(a, b, b + SIDES, a, b + SIDES, a + SIDES); }
    // the leaflets: strips two points wide and five long (the fold along the midrib is shaded, not built), each cut from the picture of the pinna nearest its length
    cell.pinnae.forEach(([fu, fv, tu, tv, L, arc, id], n) => {
      const [fx, fy] = toCard(fu, fv), [tx, ty] = toCard(tu, tv), len = Math.hypot(tx - fx, ty - fy), dx = (tx - fx) / len, dy = (ty - fy) / len;
      let j = 0; PN.lengths_cm.forEach((l, k) => { if (Math.abs(Math.log(l / L)) < Math.abs(Math.log(PN.lengths_cm[j] / L))) j = k; });
      const Lj = PN.lengths_cm[j], kj = len / Lj, hw = Math.min(pch / 2, Lj * 0.23 + 0.24);        // one cm of that picture in card lengths; half the strip's width in cm
      // its midline curves toward the tip of the frond as it does in the picture: walked in small steps, then fitted between foot and tip
      const line = [[0, 0]], h0 = Math.atan2(dx, dy) - arc * 0.4545, heads = [h0];
      for (let s = 1; s <= 16; s++) { const h = h0 + arc * ((s - 0.5) / 16) ** 1.2, q = line[s - 1]; line.push([q[0] + Math.sin(h) / 16, q[1] + Math.cos(h) / 16]); heads.push(h0 + arc * (s / 16) ** 1.2); }
      const E = line[16], k = len / Math.hypot(E[0], E[1]), turn = Math.atan2(dx, dy) - Math.atan2(E[0], E[1]), ct = Math.cos(turn), st = Math.sin(turn), o = pos.length / 3;
      for (let r = 0; r < ROWS; r++) {
        const a = r / (ROWS - 1), q = line[r * 16 / (ROWS - 1)], h = heads[r * 16 / (ROWS - 1)] + turn;
        const cx = fx + (q[0] * ct + q[1] * st) * k, cy = fy + (q[1] * ct - q[0] * st) * k;
        for (const c of [-1, 1]) {
          pos.push(cx + Math.cos(h) * c * hw * kj, cy - Math.sin(h) * c * hw * kj, a);
          const pu = PN.foot_uv[0] + a * Lj / pcw, pv = 0.5 - c * hw / pch;
          uvs.push((j % pcols + pu) / pcols, 1 - (Math.floor(j / pcols) + 1 - pv) / prows);
          leaf.push(fx, fy, dx, dy); more.push(c, hash(n, kind + 1), hash(n + 0.5, kind + 7), id);
        }
        if (r < ROWS - 1) { const p0 = o + 2 * r; idx.push(p0, p0 + 1, p0 + 3, p0, p0 + 3, p0 + 2); }
      }
    });
    const g = new THREE.BufferGeometry(), up = new Float32Array(pos.length); for (let i = 1; i < up.length; i += 3) up[i] = 1;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setAttribute('normal', new THREE.BufferAttribute(up, 3));       // (only for the shadow map's offset: the real normals are worked out in the shader)
    g.setAttribute('aLeaf', new THREE.Float32BufferAttribute(leaf, 4)); g.setAttribute('aMore', new THREE.Float32BufferAttribute(more, 4));
    g.setIndex(idx);
    return g;
  };

  // ---------------------------------------------------------------- material
  const aB = attribute('aBase', 'vec4'), aA = attribute('aAxis', 'vec4'), aN = attribute('aNrm', 'vec4');      // per frond: foot + size, axis + phase, upper face + tint
  const aL = attribute('aLeaf', 'vec4'), aM = attribute('aMore', 'vec4');                                      // per point: foot of its leaflet and the way it points; which edge (-1, 1), two random numbers, leaf id
  const A = normalize(aA.xyz), N0 = normalize(aN.xyz), Sd = normalize(cross(A, N0)), size = aB.w, isStem = aM.w.lessThan(0.0);
  // the bent card as a surface: a point of it, and its own directions there (across, along, upper face)
  const surf = (x, y) => { const s = x.div(aspect), lift = y.mul(y).mul(-bend).add(s.mul(s).mul(4 * fold).mul(y.mul(0.7).add(0.3)));
    return aB.xyz.add(A.mul(y.mul(size))).add(Sd.mul(x.mul(size))).add(N0.mul(lift.mul(size))); };
  const dirs = (x, y) => { const s = x.div(aspect), Ts = Sd.add(N0.mul(s.mul(8 * fold / aspect).mul(y.mul(0.7).add(0.3)))), Tt = A.add(N0.mul(y.mul(-2 * bend).add(s.mul(s).mul(2.8 * fold))));
    return { Ts, Tt, Nl: normalize(cross(Ts, Tt)) }; };
  const rot = (v, axis, ang) => v.mul(cos(ang)).add(cross(axis, v).mul(sin(ang))).add(axis.mul(dot(axis, v).mul(float(1).sub(cos(ang)))));
  const life = smoothstep(R0, R0 * 0.45, length(aB.xyz.sub(eye)));     // 0 where the frond still has the card's shape, 1 close by
  const r1 = fract(aM.y.add(aA.w.mul(7.31))), r2 = fract(aM.z.add(aA.w.mul(3.17))), ph = aA.w.mul(6.283);
  const gust = look.wind.mul(gustAt(aB.xyz).mul(0.9).add(0.2));
  // a leaflet: where it starts, the way it points, how far it has turned about its length and hung from its foot
  const F = dirs(aL.x, aL.y), dW = normalize(F.Ts.mul(aL.z).add(F.Tt.mul(aL.w))), eW = cross(dW, F.Nl), along = positionGeometry.z;
  const twist = along.mul(r2.sub(0.5).mul(1.3).add(sin(look.t.mul(4.3).add(r2.mul(40.0)).add(ph)).mul(gust).mul(0.22))).mul(life);
  const hang = along.mul(float(1).sub(along)).mul(0.55).sub(along.pow(1.5).mul(mix(-0.12, 0.8, r1).add(sin(look.t.mul(3.1).add(r1.mul(40.0)).add(ph)).mul(gust).mul(0.14)))).mul(life);
  const posed = v => rot(rot(v, dW, twist), eW, hang);
  const stemNeed = length(surf(positionGeometry.x, positionGeometry.y).sub(eye)).mul(look.pixel).mul(0.55);
  const mat = new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide, roughness: 0.6, metalness: 0 });
  mat.alphaToCoverage = true; mat.specularIntensity = 0.35;
  mat.positionNode = Fn(() => {
    const p = positionGeometry, flat = surf(p.x, p.y);
    // leaflet: turned and hung about its foot
    const leaflet = surf(aL.x, aL.y).add(posed(flat.sub(surf(aL.x, aL.y))));
    // stem: a tube just under the leaflets, never drawn thinner than about a pixel (it is faded instead, like the trees' twigs)
    const S = dirs(p.x, p.y), rad = max(aL.z.mul(size), stemNeed);
    const stem = flat.sub(S.Nl.mul(rad.mul(1.2))).add(normalize(S.Ts).mul(aL.x).add(S.Nl.mul(aL.y)).mul(rad));
    // wind: exactly what moves the card (makeSprays), so the two stay together
    const d = sway(aB.xyz, float(1.2), float(0.1), float(1.0)), t = look.t, tip = p.y;
    const fl = sin(t.mul(5.3).add(ph)).mul(0.6).add(sin(t.mul(9.1).add(ph.mul(2.3))).mul(0.4));
    const amt = gust.mul(tip.mul(tip)).mul(0.045 * 0.8);
    const flutter = vec3(0, fl.mul(amt), 0).add(vec3(look.windDir.x, 0, look.windDir.y).mul(fl.mul(amt).mul(0.5)));
    const bd = aB.xyz.sub(look.gust.xyz), br = length(bd);
    const shake = sin(t.mul(22.0).add(ph)).mul(exp(br.mul(br).mul(-1.4))).mul(look.gust.w).mul(tip).mul(0.03);
    return select(isStem, stem, leaflet).add(d).add(flutter).add(vec3(0, shake, 0));
  })();
  const A_ = texture(tA, uv()).bias(-0.5), B_ = texture(tB, uv());
  const stemV = varying(isStem.select(1.0, 0.0)), tintV = varying(aN.w), idV = varying(aM.w.max(0.0)), nearV = varying(nearOf(aB.xyz)), lifeV = varying(life);
  const DEPTH = (0.3 - 0.2) / 0.32;                                     // how deep in its clump a frond counts as (the cards' shading uses the same)
  const leafT = clamp(mix(tintV, idV, 0.55).add(tintV.sub(0.5).mul(0.35)), 0, 1);                              // every leaflet its own shade of the frond's colour
  const leafCol = Fn(() => mix(palette(leafT).mul(A_.r.mul(1.38)), vec3(0.16, 0.115, 0.08).mul(0.56 * 1.38), stemV))();
  // normals: a leaflet's own face (each half tipped toward the other, as if folded along the midrib; turned and hung with the leaflet),
  // then the relief of its veins from the atlas
  const S2 = dirs(positionGeometry.x, positionGeometry.y);
  const nV = varying(select(isStem, normalize(S2.Ts).mul(aL.x).add(S2.Nl.mul(aL.y)), posed(normalize(F.Nl.sub(eW.mul(aM.x.mul(0.2).mul(life))))))), tV = varying(posed(dW));
  const hullV = varying(normalize(N0.add(vec3(0, 0.5, 0))));
  const faceN = Fn(() => {
    const n0 = normalize(nV), tg = normalize(tV), tn = packedNormal(B_, 1.0);
    return normalize(mix(normalize(tg.mul(tn.x).add(cross(n0, tg).mul(tn.y)).add(n0.mul(tn.z))), n0, stemV));
  })();
  mat.colorNode = Fn(() => {
    const c = leafCol.mul(mix(1.0, 0.62, DEPTH));
    if (!opt.snow) return withWet(c);
    const lump = mx_noise_float(positionWorld.mul(7.0)).mul(0.5).add(0.5);                      // snow: as on the card far off, on whatever faces the sky close by
    return withSnow(c, mix(normalize(hullV).y.mul(0.7), faceN.y.mul(0.8).add(0.1), lifeV).add(lump.mul(0.5)), float(1 - DEPTH * 0.8));
  })();
  // A leaflet a few pixels long reads its picture from a coarse copy, where the empty part of the cell thins it out: make up for that
  // with distance, so the frond is as full as the card it replaces. The stem is faded by as much as it was widened, and is gone
  // altogether before the card takes over (on the card it is too thin to show).
  const small = varying(smoothstep(1.2, 5.0, length(aB.xyz.sub(eye)))), stemA = varying(clamp(aL.z.mul(size).div(max(stemNeed, 1e-5)), 0, 1).mul(smoothstep(4.4, 2.2, length(aB.xyz.sub(eye)))));
  const alphaAll = mix(clamp(A_.a.mul(mix(1.0, 2.8, small)), 0, 1), stemA, stemV).mul(nearV.greaterThan(grain()).select(1.0, 0.0));
  mat.opacityNode = alphaAll; mat.alphaTestNode = mix(mix(0.42, 0.3, small), 0.04, stemV); mat.maskShadowNode = alphaAll.greaterThan(0.4);
  const seenN = Fn(() => {                                              // the side of the leaflet that faces the eye; far off, shaded as the card is
    const nf = select(dot(faceN, cameraPosition.sub(positionWorld)).lessThan(0.0), faceN.negate(), faceN);
    return normalize(mix(nf, normalize(normalize(hullV).add(vec3(0, 0.35, 0))), float(0.3).mul(float(1).sub(lifeV))));
  })();
  mat.normalNode = transformNormalToView(seenN);
  mat.roughnessNode = wetRough(mix(0.6, 0.5, lifeV));
  // The sun through the leaflet. Far off this is the card's glow (seen only when looking toward the sun). Close by a leaflet whose
  // other side is in the sun is lit through from any direction, as thin leaves are: more through the blade, less through its veins.
  const through = clamp(dot(seenN, look.sunDir).negate().mul(1.6), 0, 1);
  mat.thicknessColorNode = leafCol.mul(opt.glow ?? vec3(1.0, 1.15, 0.45)).mul(mix(1.0, 0.3, DEPTH)).mul(B_.b).mul(float(1).sub(stemV)).mul(mix(1.0, through, lifeV));
  mat.thicknessDistortionNode = float(0.35); mat.thicknessAmbientNode = lifeV.mul(0.3); mat.thicknessAttenuationNode = float(0.9);
  mat.thicknessPowerNode = float(3.0); mat.thicknessScaleNode = mix(float(opt.translucency ?? 1.4), 1.0, lifeV);
  mat.aoNode = float(1 - 0.55 * DEPTH);
  // Depth first, shading second, as for the cards (see makeSprays): but only while a frond is close enough to fill part of the
  // screen with leaflets over leaflets. Further off the fronds are small and the extra pass would cost more than it saves.
  const pre = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, colorWrite: false });
  pre.alphaToCoverage = true; pre.positionNode = mat.positionNode; pre.opacityNode = mat.opacityNode; pre.alphaTestNode = mat.alphaTestNode;
  pre.polygonOffset = true; pre.polygonOffsetFactor = 1; pre.polygonOffsetUnits = 2;

  // ---------------------------------------------------------------- the fronds: four meshes (one per picture of the atlas), each drawn once per frond in reach
  const n = pack.P.length / 3, kinds = plan.cells.length, I = new THREE.Matrix4();
  const a3 = new THREE.Vector3(), n3 = new THREE.Vector3(), s3 = new THREE.Vector3();
  const frame = new Float32Array(n * 12), kindOf = new Uint8Array(n), phase = new Float32Array(n), count = new Array(kinds).fill(0);
  for (let i = 0; i < n; i++) {
    a3.set(pack.axis[4 * i], pack.axis[4 * i + 1], pack.axis[4 * i + 2]).normalize(); n3.set(pack.N[4 * i], pack.N[4 * i + 1], pack.N[4 * i + 2]).normalize();
    s3.crossVectors(a3, n3).normalize(); n3.crossVectors(s3, a3).normalize();                    // (the same frame makeSprays gives the card)
    phase[i] = (i * 0.61803398875) % 1; kindOf[i] = Math.round(pack.misc[6 * i + 1]) % kinds; count[kindOf[i]]++;
    frame.set([pack.P[3 * i], pack.P[3 * i + 1], pack.P[3 * i + 2], pack.misc[6 * i], a3.x, a3.y, a3.z, phase[i], n3.x, n3.y, n3.z, pack.misc[6 * i + 5]], 12 * i);
  }
  const sets = plan.cells.map((cell, k) => {
    const g = frondOf(cell, k), cap = Math.max(count[k], 1);
    const attrs = ['aBase', 'aAxis', 'aNrm'].map(name => { const at = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); g.setAttribute(name, at); return at; });
    const depthMesh = new THREE.InstancedMesh(g, pre, cap), mesh = new THREE.InstancedMesh(g, mat, cap);
    for (const m of [depthMesh, mesh]) { for (let i = 0; i < cap; i++) m.setMatrixAt(i, I); m.frustumCulled = false; m.receiveShadow = false; m.castShadow = false; m.layers.set(1); m.visible = false; scene.add(m); }
    depthMesh.renderOrder = -2; mesh.renderOrder = -1; mesh.castShadow = true; mesh.receiveShadow = true;
    return { attrs, depthMesh, mesh };
  });
  const at = new THREE.Vector3(0, -999, 0), facing = new THREE.Quaternion(0, 0, 0, 0), view = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1); let shown = 0, was = -1, shape = 0;
  /** Call every frame with the main camera: keeps the list of fronds within reach and in view, with a margin (they still cast their
   *  shadows from just outside it). The list is made again when the viewer has moved a step or turned a few degrees, when the
   *  window has changed shape, or the season has. */
  function update(camera) {
    eye.value.copy(camera.position);
    const pres = presence ? presence.value : 1;
    if (at.distanceToSquared(camera.position) < 0.09 && pres === was && camera.aspect === shape && Math.abs(facing.dot(camera.quaternion)) > 0.9997) return;
    at.copy(camera.position); facing.copy(camera.quaternion); was = pres; shape = camera.aspect; shown = 0;
    const e = view.compose(at, facing, one).invert().elements, th = Math.tan(camera.fov * Math.PI / 360), tw = th * camera.aspect, PAD = 1.5;
    const fill = new Array(kinds).fill(0), reach = (R1 + 0.4) ** 2; let nearest = 1e9;
    for (let i = 0; i < n; i++) {
      const o = 12 * i, x = frame[o], y = frame[o + 1], z = frame[o + 2], dx = x - at.x, dy = y - at.y, dz = z - at.z;
      if (dx * dx + dy * dy + dz * dz > reach || phase[i] >= pres) continue;                      // out of reach, or died back for the winter (as on the cards)
      const ahead = -(e[2] * x + e[6] * y + e[10] * z + e[14]), d = Math.max(ahead, 0);           // metres in front of the eye
      if (ahead < -PAD || Math.abs(e[0] * x + e[4] * y + e[8] * z + e[12]) > d * tw + PAD || Math.abs(e[1] * x + e[5] * y + e[9] * z + e[13]) > d * th + PAD) continue;
      const k = kindOf[i], f = fill[k]++, s = sets[k]; nearest = Math.min(nearest, dx * dx + dy * dy + dz * dz);
      for (let j = 0; j < 3; j++) s.attrs[j].array.set(frame.subarray(o + 4 * j, o + 4 * j + 4), 4 * f);
    }
    sets.forEach((s, k) => { for (const a of s.attrs) a.needsUpdate = true; s.mesh.count = s.depthMesh.count = fill[k]; s.mesh.visible = fill[k] > 0; s.depthMesh.visible = fill[k] > 0 && nearest < 1.4 * 1.4; shown += fill[k]; });
  }
  return { update, get shown() { return shown; }, sets };
}
