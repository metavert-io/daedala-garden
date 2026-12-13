// Japanese garden — the made things, modelled by Daedala graphs (scenes/props.ts): lantern, slab bridge, water basin, deer scarer, fence, veranda.
// props.glb holds one object per prop around its own origin; the page places them from the garden plan.
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, attribute, positionWorld, normalWorld, mix, smoothstep, uv, texture, mx_noise_float, vertexColor, max, sin, exp, fract, length, abs, dot, hash, modelWorldMatrix, instanceIndex, varying } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { woodGrain } from 'daedala/nodes/wood';
import { look, season, withSnow, withWet, wetRough } from './env.js';
import { triplanar } from './stones.js';

/** One shader per material slot name. M: the baked tileable textures. */
export function propMaterials(M) {
  const ao = g => (g?.attributes.color ? vertexColor().r : float(1));
  const make = (name, g) => {
    const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.85 });
    const occ = ao(g);
    const tri = (t, k = 1) => triplanar(M[t].c, 1 / M[t].tile).rgb.mul(k);
    const uvt = (t, k = 1) => texture(M[t].c, uv().div(M[t].tile)).rgb.mul(k);
    switch (name) {
      case 'granite': m.colorNode = (M.granite ? tri('granite') : vec3(0.36, 0.36, 0.35)).mul(occ.mul(0.75).add(0.25)); m.roughnessNode = float(0.9); break;
      case 'stone_dark': m.colorNode = (M.stone_dark ? tri('stone_dark') : vec3(0.14, 0.15, 0.17)).mul(occ.mul(0.75).add(0.25)); m.roughnessNode = float(0.55); break;
      case 'wood': {
        if (!g?.attributes._board) { m.colorNode = (M.wood ? uvt('wood') : vec3(0.32, 0.25, 0.19)).mul(occ.mul(0.8).add(0.2)); m.roughnessNode = float(0.8); break; }
        // every board, beam and rafter its own log (Daedala's woodGrain: rings round a pith of its own, runout, a knot now and then,
        // its own tone), so nothing repeats; the deck worn pale and smooth where feet go, nail heads over the joists
        const gr = attribute('_grain', 'vec2'), seed = attribute('_board', 'float'), along = uv().y;
        const w = woodGrain({ along, across: gr.x, depth: gr.y, seed, ring: 0.006, light: vec3(0.37, 0.31, 0.245), dark: vec3(0.10, 0.075, 0.055), knots: 0.45, fibre: 0.9, aa: true });      // (sheltered but outdoor wood: weathered toward grey)
        const wp = positionWorld;
        const onDeck = smoothstep(0.85, 0.95, normalWorld.y).mul(smoothstep(11.3, 11.45, wp.z)).mul(smoothstep(14.8, 14.5, wp.z));
        const walk = exp(wp.x.sub(1.9).div(0.95).pow(2).negate()).mul(smoothstep(13.6, 11.6, wp.z)).add(smoothstep(11.85, 11.5, wp.z).mul(0.45));
        const wear = onDeck.mul(walk.clamp(0, 1)).mul(mx_noise_float(wp.mul(vec3(3.0, 3.0, 3.0))).mul(0.3).add(0.85)).clamp(0, 1);
        const worn = mix(w.color, mix(w.color.dot(vec3(0.33)).mul(vec3(1.18, 1.1, 1.0)), w.color.mul(1.25), 0.5), wear.mul(0.7));
        // nails: two to a board over every joist (0.91 m apart along the deck), a hand's width in from each edge
        const nx = fract(wp.x.add(0.3).div(0.91)).sub(0.5).abs().sub(0.5).abs(), nail = smoothstep(0.0055, 0.0035, length(vec2(nx.mul(0.91), abs(gr.x).sub(0.045)))).mul(onDeck);
        m.colorNode = mix(worn, vec3(0.05, 0.045, 0.04), nail.mul(0.85)).mul(occ.mul(0.8).add(0.2));
        m.roughnessNode = mix(w.rough, float(0.5), wear.mul(0.6)).sub(nail.mul(0.2));
        break;
      }
      // (the fence is one panel placed many times: each placed panel, and each culm in it, is shifted along its tile, toned and
      // weathered by a number of its own, so no two panels repeat)
      case 'bamboo': case 'bamboo_dry': {
        const org = modelWorldMatrix.element(3), inst = varying(float(instanceIndex)), ps = hash(org.x.mul(12.9898).add(org.z.mul(78.233)).add(org.y.mul(3.1)).add(inst.mul(7.31))), culm = hash(uv().x.mul(3.0).floor().add(ps.mul(91.7)));      // (the fence is an instanced panel: its instance's number)
        const shifted = M[name] ? texture(M[name].c, uv().add(vec2(culm.mul(0.31), ps.mul(5.3).add(culm.mul(1.7)))).div(M[name].tile)).rgb : (name === 'bamboo' ? vec3(0.18, 0.32, 0.08) : vec3(0.48, 0.40, 0.26));
        const tone = mix(0.86, 1.1, hash(ps.mul(17.0).add(culm.mul(3.0)))), grey = hash(ps.mul(29.0).add(culm)).mul(0.22);
        m.colorNode = mix(shifted.mul(tone), shifted.dot(vec3(0.33)).mul(vec3(1.0, 0.98, 0.93)), grey).mul(occ.mul(0.8).add(0.2));
        m.roughnessNode = float(name === 'bamboo' ? 0.35 : 0.6); break;
      }
      case 'cord': m.colorNode = vec3(0.02, 0.02, 0.022).mul(occ); m.roughnessNode = float(0.95); break;
      case 'plaster': m.colorNode = (M.plaster ? tri('plaster') : vec3(0.72, 0.64, 0.48)).mul(occ.mul(0.8).add(0.2)); break;
      case 'rooftile': m.colorNode = vec3(0.10, 0.105, 0.115).mul(occ.mul(0.8).add(0.2)); m.roughnessNode = float(0.5); break;
      case 'copper': m.colorNode = vec3(0.30, 0.46, 0.40).mul(occ); m.roughnessNode = float(0.6); break;
      case 'paper': m.colorNode = vec3(0.82, 0.76, 0.62).mul(occ.mul(0.6).add(0.4));              // the lantern's windows glow after dusk
        m.emissiveNode = vec3(1.0, 0.62, 0.25).mul(look.night.mul(4.5).mul(sin(look.t.mul(7.0)).mul(0.04).add(sin(look.t.mul(13.0)).mul(0.03)).add(1.0))); break;
      case 'shoji': m.colorNode = vec3(0.86, 0.83, 0.74).mul(occ.mul(0.5).add(0.5)); m.emissiveNode = vec3(1.0, 0.72, 0.42).mul(look.night.mul(0.9)); m.roughnessNode = float(0.9); break;   // the house's paper screens, lit from inside at night
      case 'lily': m.colorNode = vec3(0.10, 0.25, 0.06).mul(occ); m.roughnessNode = float(0.35); m.side = THREE.DoubleSide; break;
      case 'flower': m.colorNode = mix(vec3(0.95, 0.80, 0.25), vec3(0.97, 0.90, 0.92), smoothstep(0.2, 0.6, occ)); m.roughnessNode = float(0.5); m.side = THREE.DoubleSide; break;
      default: m.colorNode = vec3(0.5).mul(occ);
    }
    // weather: rain darkens and glosses, snow settles on whatever faces up (roofs, the lantern's cap, the fence's rail, the bridge)
    if (!['paper', 'shoji', 'lily', 'flower', 'koi'].includes(name)) {
      const base = m.colorNode; m.colorNode = withSnow(withWet(base), normalWorld.y, occ.mul(0.6).add(0.4));
      if (m.roughnessNode) m.roughnessNode = wetRough(m.roughnessNode);
    }
    return m;
  };
  return make;
}

export async function loadProps(url, M) {
  let gltf;
  try { gltf = await new GLTFLoader().loadAsync(url); } catch { return null; }
  const make = propMaterials(M), cache = new Map(), byName = {};
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(o => {
    if (o.isMesh) {
      const slot = (o.material?.name || '').replace(/\.\d+$/, ''), key = slot + (o.geometry.attributes.color ? '+c' : '');
      if (!cache.has(key)) cache.set(key, make(slot, o.geometry));
      o.userData.slot = slot; o.material = cache.get(key); o.castShadow = true; o.receiveShadow = true;
    }
  });
  for (const c of [...gltf.scene.children]) byName[c.name] = c;
  // also reach named children (the deer scarer's arm, the basin's markers)
  gltf.scene.traverse(o => { if (o.name && !byName[o.name]) byName[o.name] = o; });
  return { scene: gltf.scene, byName, firstGeometry(name) { let g = null; byName[name]?.traverse(o => { if (!g && o.isMesh) g = o.geometry; }); return g; } };
}

/** Put a prop in the garden: position, yaw (degrees about y). Returns the placed object (a clone). */
export function place(scene, obj, x, y, z, yawDeg = 0, scale = 1) {
  if (!obj) return null;
  const o = obj.clone(true); o.position.set(x, y, z); o.rotation.set(0, yawDeg * Math.PI / 180, 0); o.scale.setScalar(scale);
  scene.add(o); return o;
}

/** The fence: one panel repeated along the back and both sides of the garden. */
export function makeFence(scene, panel, garden, heightAt, width = 1.8) {
  if (!panel) return null;
  const meshes = []; panel.updateMatrixWorld(true);
  panel.traverse(o => { if (o.isMesh) meshes.push(o); });
  const runs = [];
  const { xmin, xmax, zmin, zmax } = garden;
  for (let x = xmin; x < xmax - 0.01; x += width) runs.push([x, zmin, 0]);                 // back: panels run along +x, facing the garden (+z)
  for (let z = zmax; z > zmin + 0.01; z -= width) runs.push([xmin, z, 90]);                // left: run toward -z, facing +x
  for (let z = zmin; z < zmax - 0.01; z += width) runs.push([xmax, z, -90]);               // right: run toward +z, facing -x
  const group = new THREE.Group(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), local = new THREE.Matrix4();
  const inv = new THREE.Matrix4().copy(panel.matrixWorld).invert();
  for (const src of meshes) {
    const im = new THREE.InstancedMesh(src.geometry, src.material, runs.length);
    local.multiplyMatrices(inv, src.matrixWorld);
    runs.forEach(([x, z, yaw], i) => {
      const a = yaw * Math.PI / 180, cx = x + Math.cos(a) * width / 2, cz = z - Math.sin(a) * width / 2;
      p.set(x, heightAt(cx, cz) - 0.04, z); q.setFromAxisAngle(up, a);
      im.setMatrixAt(i, m4.compose(p, q, s).multiply(local));
    });
    im.instanceMatrix.needsUpdate = true; im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false; group.add(im);
  }
  scene.add(group); return group;
}
