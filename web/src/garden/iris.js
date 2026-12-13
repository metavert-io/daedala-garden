// Japanese garden — the irises in flower (kakitsubata, the rabbit-ear iris of pond margins). One flower is modelled by Daedala
// (scenes/plants-iris.ts: three falls, three standards, three style arms, the sheath, a stalk one unit long, and for
// every point its place in the closed bud) and drawn once per stalk. The stalks come up in spring, the flowers open through late
// spring into early summer and are gone by autumn; each stalk has a rank that says how early it is.
import * as THREE from 'three/webgpu';
import {
  Fn, float, vec3, attribute, positionGeometry, normalGeometry, positionWorld, cameraPosition, transformNormalToView, mix, smoothstep, clamp, dot,
  normalize, sin, cos, abs, uv, varying, select, uniform,
} from 'three/tsl';
import { season, paletteOf, withWet } from './env.js';
import { sway } from './foliage.js';

// the irises' year, read from the season value (0 spring, 1 summer, 2 autumn, 3 winter): [season, stalks up, flowers open]
const YEAR = [[0, 0.8, 0.45], [0.35, 1, 0.9], [0.6, 1, 1], [1.0, 1, 0.72], [1.3, 0.8, 0.3], [1.6, 0, 0], [3.7, 0, 0], [4, 0.8, 0.45]];
function yearAt(t) {
  let i = 0; while (i < YEAR.length - 2 && t > YEAR[i + 1][0]) i++;
  const a = YEAR[i], b = YEAR[i + 1], k = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0])));
  return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** flower: { P, N (int8 x4), uv, aux (x, y, z in the bud; part: 0 stalk, 1 sheath, 2 fall, 3 standard, 4 style arm), idx }
 *  blooms.inst rows: x, y, z of the foot, yaw, stalk height, lean x, lean z, rank, tint, size */
export function makeIrisFlowers(scene, flower, blooms) {
  const I = blooms.inst, n = I.length / 10;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(flower.P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(flower.N, 4, true));
  g.setAttribute('uv', new THREE.BufferAttribute(flower.uv, 2)); g.setAttribute('aBud', new THREE.BufferAttribute(flower.aux, 4));
  g.setIndex(new THREE.BufferAttribute(flower.idx, 1));
  const foot = new Float32Array(n * 4), stalk = new Float32Array(n * 4), lookA = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const o = 10 * i;
    foot.set([I[o], I[o + 1], I[o + 2], I[o + 3]], 4 * i); stalk.set([I[o + 4], I[o + 5], I[o + 6], I[o + 7]], 4 * i); lookA.set([I[o + 8], I[o + 9]], 2 * i);
  }
  g.setAttribute('aFoot', new THREE.InstancedBufferAttribute(foot, 4)); g.setAttribute('aStalk', new THREE.InstancedBufferAttribute(stalk, 4));
  g.setAttribute('aLook', new THREE.InstancedBufferAttribute(lookA, 2));
  const up = uniform(1), open = uniform(1);                             // how far the stalks are up and the flowers open, this time of year
  const F = attribute('aFoot', 'vec4'), S = attribute('aStalk', 'vec4'), K = attribute('aLook', 'vec2'), bud = attribute('aBud', 'vec4');
  const rank = S.w, grown = smoothstep(rank.mul(0.8), rank.mul(0.8).add(0.2), up), opened = smoothstep(rank.mul(0.75), rank.mul(0.75).add(0.25), open);
  const turn = v => { const c = cos(F.w), s = sin(F.w); return vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s))); };
  const mat = new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide, roughness: 0.6, metalness: 0 });
  mat.specularIntensity = 0.3;
  // (the matrices stay identity: the flower is opened, turned, stood on its stalk and swayed here, like the koi)
  mat.positionNode = Fn(() => {
    const p = positionGeometry, isStalk = bud.w.lessThan(0.5), H = S.x.mul(grown);
    const head = mix(bud.xyz, p, opened).mul(K.y).mul(grown.mul(0.6).add(0.4));          // the flower: from its bud to full open
    const local = turn(select(isStalk, vec3(p.x, 0, p.z), head));
    const hy = select(isStalk, H.mul(p.y.add(1.0)), H.add(head.y)), q = clamp(hy.div(H.max(0.01)), 0, 1.1);
    const leanOut = vec3(S.y, 0, S.z).mul(H).mul(q.mul(q));
    const d = sway(F.xyz, q.mul(1.3), hy, float(1.0)).mul(1.6);                          // it moves with the leaves it stands among
    return F.xyz.add(vec3(local.x, hy, local.z)).add(leanOut).add(d.mul(q)).mul(smoothstep(0.0, 0.02, grown));
  })();
  const part = varying(bud.w), tint = varying(K.x), openV = varying(opened);
  const col = Fn(() => {
    const u = uv().x, v = uv().y, mid = abs(u.sub(0.5));
    const green = paletteOf('iris')(float(0.75)).mul(vec3(1.25, 1.2, 0.9));
    // blue-violet, deeper on some plants than others; one plant in a dozen is the white form
    const violet = mix(vec3(0.085, 0.04, 0.42), vec3(0.24, 0.14, 0.68), tint.mul(1.1).min(1.0)).toVar();
    violet.assign(mix(violet, vec3(0.86, 0.84, 0.92), smoothstep(0.915, 0.93, tint)));
    const isFall = smoothstep(1.5, 1.6, part).mul(smoothstep(2.6, 2.5, part)), isStd = smoothstep(2.5, 2.6, part).mul(smoothstep(3.6, 3.5, part)), isStyle = smoothstep(3.5, 3.6, part);
    const c = violet.toVar();
    // a fall: the pale signal down its throat, fine dark veins fanning from it, a greenish claw
    const signal = smoothstep(float(0.11).sub(v.mul(0.11)).max(0.015), 0.0, mid).mul(smoothstep(0.82, 0.42, v));
    const veins = sin(u.sub(0.5).mul(70.0)).abs().pow(6.0).mul(smoothstep(0.9, 0.3, v));
    c.assign(mix(c.mul(float(1).sub(veins.mul(0.22))).mul(mix(0.82, 1.08, smoothstep(0.2, 0.9, v))), vec3(0.92, 0.88, 0.60), signal.mul(isFall)));
    c.assign(mix(c, violet.mul(1.25).add(0.02), isStd.mul(0.6)));                        // standards a shade lighter
    c.assign(mix(c, mix(violet, vec3(0.80, 0.76, 0.90), 0.45), isStyle));                // style arms paler still
    c.assign(mix(c, green, smoothstep(0.16, 0.0, v).mul(smoothstep(1.5, 1.6, part)).mul(0.7)));
    c.assign(mix(mix(green, c, smoothstep(1.5, 1.6, part)), mix(green, c, 0.55), float(1).sub(openV).mul(smoothstep(1.5, 1.6, part)).mul(0.5)));      // stalk and sheath are green; a bud shows green outside
    return withWet(c);
  })();
  mat.colorNode = col;
  const nV = varying(turn(normalGeometry));
  mat.normalNode = Fn(() => { const nn = normalize(nV); return transformNormalToView(select(dot(nn, cameraPosition.sub(positionWorld)).lessThan(0.0), nn.negate(), nn)); })();
  mat.thicknessColorNode = col.mul(vec3(1.3, 1.1, 1.3)); mat.thicknessDistortionNode = float(0.3); mat.thicknessAmbientNode = float(0.0);
  mat.thicknessAttenuationNode = float(0.8); mat.thicknessPowerNode = float(3.0); mat.thicknessScaleNode = float(1.2);     // petals are thin: the sun shows through them
  const mesh = new THREE.InstancedMesh(g, mat, n);
  { const m = new THREE.Matrix4(); for (let i = 0; i < n; i++) mesh.setMatrixAt(i, m); }
  mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true;
  mesh.onBeforeRender = () => { const [a, b] = yearAt(season.t.value); up.value = a; open.value = b; };      // (called for every pass: the main view, the pond's mirror)
  scene.add(mesh);
  return mesh;
}
