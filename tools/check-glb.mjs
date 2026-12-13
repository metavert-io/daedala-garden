// Check the four model files the way the page reads them (three.js's GLTFLoader), against what the page expects of them:
// names found, attributes present, counts, bounding boxes, pivots, the bird's extras, the heron's bones, rig and morph.
//   node tools/check-glb.mjs [dir]          (default web/public/data/garden)
// Prints one line per check (ok / FAIL / note) and exits 1 if any check failed.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const DIR = process.argv[2] ?? new URL('../web/public/data/garden/', import.meta.url).pathname;
let failed = 0;
const say = (ok, what, detail = '') => { if (ok === false) failed++; console.log(`${ok === true ? '  ok  ' : ok === false ? ' FAIL ' : ' note '} ${what}${detail ? `: ${detail}` : ''}`); };
const near = (a, b, tol) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
const f3 = v => v.map(x => x.toFixed(3)).join(', ');
async function load(file) {
  const p = join(DIR, file); if (!existsSync(p)) { say(false, file, 'missing'); return null; }
  const b = readFileSync(p), ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  const gltf = await new Promise((ok, no) => new GLTFLoader().parse(ab, '', ok, no));
  console.log(`\n${file} (${(b.length / 1024).toFixed(0)} KB)`);
  gltf.scene.updateMatrixWorld(true); return gltf;
}
const attr = (g, n) => g.attributes[n.toLowerCase()] ?? g.attributes[n];
const tris = o => { let t = 0; o.traverse(m => { if (m.isMesh) t += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; }); return t; };
const bbox = o => { const b = new THREE.Box3().setFromObject(o, true); return [b.min.toArray(), b.max.toArray()]; };

// ---------------------------------------------------------------- props.glb
{ const gltf = await load('props.glb');
  if (gltf) {
    const byName = {}; for (const c of gltf.scene.children) byName[c.name] = c; gltf.scene.traverse(o => { if (o.name && !byName[o.name]) byName[o.name] = o; });
    // name, triangles, bbox, tolerance
    const want = [['lantern', 4718, [[-0.39, 0, -0.45], [0.39, 0.851, 0.45]]], ['bridge', 2848, [[-0.47, -0.78, -2.07], [0.48, 0, 2.07]]], ['basin', 2804, [[-0.30, -0.06, -0.50], [0.32, 0.75, 0.25]]],
      ['deer_scarer', 2316, [[-0.20, -0.06, -0.88], [0.22, 0.86, 0.34]]], ['fence_panel', 2292, [[-0.05, -0.08, -0.05], [1.765, 1.9, 0.056]]], ['veranda', 13182, [[-6.25, -0.09, -0.91], [8.25, 3.76, 3.21]]],
      ['koi', 1336, [[-0.114, -0.076, -0.275], [0.114, 0.092, 0.275]]], ['lily_pad', 468, [[-0.11, 0, -0.11], [0.11, 0.01, 0.11]]], ['lily_flower', 830, [[-0.055, 0, -0.055], [0.055, 0.05, 0.055]]], ['stone_post', 260, [[-0.09, -0.03, -0.09], [0.09, 0.55, 0.09]]]];
    for (const [n, t, bb] of want) {
      const o = byName[n]; if (!o) { say(false, n, 'not found'); continue; }
      const b = bbox(o), tt = tris(o); let house = false; o.traverse(m => { if (m.isMesh && m.material?.name === 'shoji') house = true; });
      if (house) say(tt > t && tt < t + 8000, `${n} ${tt} triangles (expected ${t}, plus the house front: posts, shoji, clay wall)`);
      else say(Math.abs(tt - t) / t < 0.05, `${n} ${tt} triangles (expected ${t})`);
      say(near(b[0], bb[0], 0.05 + 0.01 * Math.abs(bb[0][0])) && near(b[1], bb[1], 0.05), `${n} bbox [${f3(b[0])}]..[${f3(b[1])}]`, `expected [${f3(bb[0])}]..[${f3(bb[1])}]`);
    }
    const slots = new Set(); gltf.scene.traverse(o => { if (o.isMesh) { slots.add((o.material?.name || '').replace(/\.\d+$/, '')); if (!o.geometry.attributes.color) say(false, `${o.name} has COLOR_0`); if (!o.geometry.attributes.uv) say(false, `${o.name} has TEXCOORD_0`); } });
    const known = ['granite', 'stone_dark', 'wood', 'bamboo', 'bamboo_dry', 'cord', 'plaster', 'rooftile', 'copper', 'paper', 'lily', 'flower', 'koi', 'shoji'];   // shoji: the house front's paper (a page case)
    say([...slots].every(s => known.includes(s)), `material slots ${[...slots].sort().join(', ')}`);
    let cmin = 1, cmax = 0; gltf.scene.traverse(o => { const c = o.isMesh && o.geometry.attributes.color; if (c) for (let i = 0; i < c.count; i++) { cmin = Math.min(cmin, c.getX(i)); cmax = Math.max(cmax, c.getX(i)); } });
    say(cmin >= 0 && cmax <= 1.0001 && cmax > 0.9, `COLOR_0.r (occlusion) ${cmin.toFixed(2)}..${cmax.toFixed(2)}`);
    for (const [e, parent, expect] of [['basin_water', 'basin', [0, 0.36, 0]], ['basin_spout_tip', 'basin', null], ['deer_scarer_feed_tip', 'deer_scarer', null]]) {
      const o = byName[e]; if (!o) { say(false, e, 'not found'); continue; }
      const p = o.getWorldPosition(new THREE.Vector3()).toArray(); let up = o.parent; while (up && up.name !== parent) up = up.parent;
      say(!!up && !o.isMesh && (!expect || near(p, expect, 0.005)), `${e} (empty under ${parent}) at [${f3(p)}]`);
    }
    { const tip = byName.basin_spout_tip?.getWorldPosition(new THREE.Vector3()), water = byName.basin_water?.getWorldPosition(new THREE.Vector3());
      if (tip && water) say(Math.hypot(tip.x - water.x, tip.z - water.z) < 0.145 && tip.y > water.y, `the spout's thread lands in the basin's water (${(tip.y - water.y).toFixed(3)} m drop, ${Math.hypot(tip.x - water.x, tip.z - water.z).toFixed(3)} m off centre)`); }
    const arm = byName.deer_scarer_arm;
    if (arm) { const hasMesh = arm.isMesh || arm.children.some(c => c.isMesh); say(hasMesh && Math.abs(arm.rotation.x - 0.663) < 0.01 && near(arm.position.toArray(), [0, 0.25, 0], 1e-4), `deer_scarer_arm: pivot [${f3(arm.position.toArray())}], rest rotation.x ${arm.rotation.x.toFixed(3)}`); }
    else say(false, 'deer_scarer_arm', 'not found');
    const koiG = (() => { let g = null; byName.koi?.traverse(o => { if (!g && o.isMesh) g = o.geometry; }); return g; })();
    if (koiG) {
      const fin = attr(koiG, '_FIN'), uv = koiG.attributes.uv, pos = koiG.attributes.position; let bad = 0, fins = 0;
      for (let i = 0; i < pos.count; i++) { if (Math.abs(uv.getX(i) - (0.275 - pos.getZ(i)) / 0.55) > 0.03 && !(fin && fin.getX(i) > 0.5)) bad++; if (fin && fin.getX(i) > 0.5) fins++; }
      say(!!fin && bad < pos.count * 0.05, `koi: _FIN on ${fins} of ${pos.count} vertices, u = (0.275 - z) / 0.55 off on ${bad}`);
    }
    // the house front's paper and clay wall are drawn one-sided by the page: they must face the garden (-z), not the house
    { const facing = {}; byName.veranda?.traverse(o => { if (!o.isMesh || !['shoji', 'plaster'].includes(o.material?.name)) return; const g = o.geometry, n = g.attributes.normal, ix = g.index; let toGarden = 0, total = 0;
        for (let t = 0; t < ix.count; t += 3) { const i = ix.getX(t); total++; if (n.getZ(i) < -0.5) toGarden++; } facing[o.material.name] = [toGarden, total]; });
      for (const [m, [a, b]] of Object.entries(facing)) say(a === b, `veranda ${m}: ${a} of ${b} triangles face the garden (-z)`); }
    const pad = (() => { let g = null; byName.lily_pad?.traverse(o => { if (!g && o.isMesh) g = o.geometry; }); return g; })();
    if (pad) { pad.computeBoundingBox(); say(Math.abs(pad.boundingBox.max.x - pad.boundingBox.min.x - 0.22) < 0.02, `lily_pad ${(pad.boundingBox.max.x - pad.boundingBox.min.x).toFixed(3)} m across`); }
  } }

// ---------------------------------------------------------------- life.glb
{ const gltf = await load('life.glb');
  if (gltf) {
    const find = n => { let m = null; gltf.scene.traverse(o => { if (o.name === n) m = o; }); return m; };
    for (const n of ['dragonfly', 'butterfly']) {
      const m = find(n); if (!m?.isMesh) { say(false, n, 'no mesh'); continue; }
      const w = attr(m.geometry, '_WING'); let l = 0, r = 0; if (w) for (let i = 0; i < w.count; i++) { if (w.getX(i) < -0.5) l++; if (w.getX(i) > 0.5) r++; }
      const b = new THREE.Box3().setFromBufferAttribute(m.geometry.attributes.position);
      say(!!w && l > 0 && r > 0, `${n}: _WING left ${l}, right ${r}; ${(b.max.x - b.min.x).toFixed(3)} m across, ${(b.max.z - b.min.z).toFixed(3)} long, nose +z ${b.max.z > -b.min.z ? 'yes' : 'no'}`);
    }
    const furin = find('furin'), paper = find('furin_paper');
    let glass = false; furin?.traverse(o => { if (o.isMesh && o.material.name === 'glass') glass = true; });
    say(!!furin && glass && !!paper && paper.parent === furin, `furin (glass) with child furin_paper at [${paper ? f3(paper.position.toArray()) : '-'}] (paper material ${paper?.material?.name})`);
  } }

// ---------------------------------------------------------------- birds.glb
{ const gltf = await load('birds.glb');
  if (gltf) {
    let src = null; gltf.scene.traverse(o => { if (o.isMesh && !src) src = o; });
    const NEED = ['_FOLD', '_FOLDN', '_WING', '_HEAD', '_TAIL', '_LEG', '_FLUFF', '_COLA', '_COLB'], g = src?.geometry;
    say(!!src && src.name === 'bird' && !!g.index && !!g.attributes.normal, `first mesh '${src?.name}', indexed ${!!g?.index}, NORMAL ${!!g?.attributes.normal}, ${g?.attributes.position.count} vertices, ${g ? g.index.count / 3 : 0} triangles`);
    for (const n of NEED) { const a = g && attr(g, n); say(!!a, `${n} ${a ? `x${a.itemSize}` : 'missing'}`); }
    const U = src?.userData ?? {};
    for (const k of ['hip', 'shoulder', 'neck', 'tail_base', 'bill_base', 'centre', 'leg_root', 'leg_len', 'leg_pole', 'stance', 'tuck', 'tuck_n']) say(Array.isArray(U[k]), `extra ${k} = [${Array.isArray(U[k]) ? U[k].join(', ') : '-'}]`);
    for (const k of ['tuck_r', 'foot_h', 'tail_length']) say(typeof U[k] === 'number', `extra ${k} = ${U[k]}`);
    if (g) {
      const leg = attr(g, '_LEG'), head = attr(g, '_HEAD'), wing = attr(g, '_WING'), parts = { shin: 0, tarsus: 0, toes: 0 }; let bill = 0, tip = 0;
      for (let i = 0; i < leg.count; i++) { const p = Math.round(Math.abs(leg.getX(i))); if (p === 1) parts.shin++; if (p === 2) parts.tarsus++; if (p === 3) parts.toes++; if (head.getX(i) > 1.5) bill++; if (Math.abs(wing.getX(i)) > 0.99) tip++; }
      say(parts.shin && parts.tarsus && parts.toes && bill && tip ? true : false, `legs: shin ${parts.shin}, tarsus ${parts.tarsus}, toes ${parts.toes} vertices; bill ${bill}; wing tips ${tip}`);
      const b = new THREE.Box3().setFromBufferAttribute(g.attributes.position);
      say(Math.abs(b.max.z - b.min.z - 0.125) < 0.01 && b.min.y > -0.002 && b.min.y < 0.003, `flight pose: ${(b.max.z - b.min.z).toFixed(3)} m bill to tail, ${(b.max.x - b.min.x).toFixed(3)} m across, feet at y ${b.min.y.toFixed(4)}`);
    }
  } }

// ---------------------------------------------------------------- heron.glb
{ const gltf = await load('heron.glb');
  if (gltf) {
    let mesh = null; gltf.scene.traverse(o => { if (o.isSkinnedMesh && !mesh) mesh = o; });
    say(!!mesh?.skeleton, `first SkinnedMesh '${mesh?.name}', ${mesh?.geometry.attributes.position.count} vertices (expected ~2189), ${mesh ? mesh.geometry.index.count / 3 : 0} triangles`);
    if (mesh) {
      const names = mesh.skeleton.bones.map(b => b.name), ALL = ['body', ...[1, 2, 3, 4, 5, 6].map(k => 'neck' + k), 'head', 'tail', ...['thigh', 'shank', 'tarsus', 'foot', 'toeI', 'toeM', 'toeO', 'toeH', 'wingA', 'wingB', 'wingC'].flatMap(n => [n + '_L', n + '_R'])];
      say(names.length === 31 && ALL.every(n => names.includes(n)), `${names.length} bones, all 31 named ones: ${ALL.filter(n => !names.includes(n)).join(', ') || 'yes'}`);
      const g = mesh.geometry, col = attr(g, '_COL'), gloss = attr(g, '_GLOSS'), sw = g.attributes.skinWeight, si = g.attributes.skinIndex;
      say(!!col && col.itemSize === 3 && !!gloss, `_COL x${col?.itemSize}, _GLOSS ${!!gloss}`);
      let worst = 0; for (let i = 0; i < sw.count; i++) worst = Math.max(worst, Math.abs(sw.getX(i) + sw.getY(i) + sw.getZ(i) + sw.getW(i) - 1));
      say(worst < 1e-5, `skin weights sum to 1 (worst ${worst.toExponential(1)})`);
      say(!!g.morphAttributes.position?.length && mesh.morphTargetDictionary?.fold === 0, `morph target 0 'fold' (${g.morphAttributes.position?.length ?? 0} targets)`);
      let moved = 0; const mp = g.morphAttributes.position?.[0]; if (mp) for (let i = 0; i < mp.count; i++) if (Math.hypot(mp.getX(i), mp.getY(i), mp.getZ(i)) > 1e-5) moved++;
      say(moved > 0, `fold moves ${moved} vertices`);
      let rig = null; try { rig = JSON.parse(mesh.userData.rig); } catch { }
      say(!!rig && ['pitch0', 'sole', 'neck_seg', 'bill_tip', 'toes'].every(k => k in rig) && ['toeI', 'toeM', 'toeO', 'toeH'].every(k => k in rig.toes), `rig: pitch0 ${rig?.pitch0?.toFixed(3)}, sole ${rig?.sole}, neck_seg ${rig?.neck_seg}, bill_tip [${rig ? f3(rig.bill_tip) : '-'}]`);
      // rest joints from the inverse bind matrices, as heron.js reads them
      const rest = {}; mesh.skeleton.bones.forEach((b, i) => { const m = mesh.skeleton.boneInverses[i].clone().invert(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); m.decompose(p, q, s); rest[b.name] = p.toArray(); });
      for (const n of ['body', 'neck1', 'neck6', 'head', 'thigh_L', 'shank_L', 'tarsus_L', 'foot_L', 'wingA_L']) say(null, `rest ${n} [${f3(rest[n])}]`);
      const nseg = Math.hypot(...rest.neck2.map((v, c) => v - rest.neck1[c]));
      say(Math.abs(nseg - rig.neck_seg) < 1e-4 && rest.thigh_L[0] > 0, `neck segment ${nseg.toFixed(4)} = rig.neck_seg; +x is the bird's left (thigh_L x ${rest.thigh_L[0].toFixed(3)})`);
      // skinning at rest gives the mesh as stored
      gltf.scene.updateMatrixWorld(true); mesh.skeleton.update(); const v = new THREE.Vector3(); let err = 0;
      for (let i = 0; i < g.attributes.position.count; i += 7) { v.fromBufferAttribute(g.attributes.position, i); const a = v.clone(); mesh.applyBoneTransform(i, v); err = Math.max(err, v.distanceTo(a)); }
      say(err < 1e-5, `skinning at rest reproduces the mesh (worst ${err.toExponential(1)} m)`);
      const b = new THREE.Box3().setFromBufferAttribute(g.attributes.position);
      say(Math.abs(b.max.y - 0.95) < 0.05 && b.min.y > -0.005 && b.max.z > -b.min.z, `standing ${b.max.y.toFixed(3)} m, ${(b.max.x - b.min.x).toFixed(2)} m across the wings, bill +z`);
    }
  } }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
