// Japanese garden — the pond: mirror, see-through shallows, touchable ripples. (The stream and the fall are in stream.js and fall.js.)
// The ripples are Daedala's (daedala/solvers/ripples): a damped wave equation over the pond's 4 cm cells, the shore reflecting,
// poked by hands, fish, leaves and pebbles and dented by raindrops, each pushing the water aside so the pond's volume is kept.
import * as THREE from 'three/webgpu';
import {
  Fn, float, int, vec2, vec3, vec4, uniform, uniformArray, texture, positionWorld, positionLocal, positionView, cameraPosition, mix, smoothstep,
  clamp, dot, normalize, max, min, pow, exp, abs, sin, reflect, length, mx_noise_float, mx_worley_noise_float, uv, instancedArray, instanceIndex,
  vertexIndex, Loop, varying, reflector, screenUV, viewportSharedTexture, viewportDepthTexture, perspectiveDepthToViewZ, cameraNear, cameraFar,
  attribute, select, hash, fract, cos,
} from 'three/tsl';
import { createRipples } from 'daedala/solvers/ripples';
import { look, skyColor, atmosphere, season } from './env.js';

// Ripple grid over the pond: 4 cm cells. Rings run at half a metre a second and fade by e in 3.7 s; rain at full strength is
// about eight drops a square metre a second, each a 1.6 cm dent in its cell (the water pushed into the cells round it).
const CELL = 0.04, GW = 384, GD = 232, X0 = -8.3, Z0 = -5.2, SPEED = 0.51, LIFE = 3.7, RAIN = 8.25, RAIN_DENT = 0.016, POKE_GAIN = 6;

/** One layer of the bright net that ripples focus on the bed: thin filaments that drift and merge. p: position in tiles. */
const causticNet = Fn(([p, t]) => {
  const q = fract(p).mul(6.2832).sub(250.0), i = vec2(q).toVar(), c = float(1).toVar(), inten = 0.005;
  for (let n = 0; n < 4; n++) {
    const tt = t.mul(1.0 - 3.5 / (n + 1));
    i.assign(q.add(vec2(cos(tt.sub(i.x)).add(sin(tt.add(i.y))), sin(tt.sub(i.y)).add(cos(tt.add(i.x))))));
    c.addAssign(float(1).div(length(vec2(q.x.div(sin(i.x.add(tt)).div(inten)), q.y.div(cos(i.y.add(tt)).div(inten))))));
  }
  return pow(abs(float(1.17).sub(pow(c.div(4.0), 1.4))), 8.0);
});
/** Light focused by the ripples onto whatever lies under water. wp: world position; returns a multiplier around 1. */
export const caustics = Fn(([wp]) => {
  const depth = max(wp.y.negate(), 0.0);
  const p = wp.xz.add(look.sunDir.xz.mul(depth).div(max(look.sunDir.y, 0.25)));          // slide along the sun's rays
  const t = look.t.mul(0.55);
  // two nets of different mesh, turned against each other, so the pattern never repeats in step
  const a = causticNet(p.mul(0.62).add(vec2(t.mul(0.012), 0)), t);
  const b = causticNet(vec2(p.x.mul(0.8).sub(p.y.mul(0.6)), p.x.mul(0.6).add(p.y.mul(0.8))).mul(0.41).add(vec2(3.7, t.mul(-0.009))), t.mul(0.8).add(11.0));
  const net = min(a.add(b.mul(0.7)), 1.6);
  const fade = smoothstep(0.0, 0.10, depth).mul(exp(depth.mul(-0.9)));                    // nothing at the waterline; softer in deep water
  const sun = clamp(look.sunI.div(3.0), 0, 1).mul(float(1).sub(look.night)).mul(float(1).sub(season.rain.mul(0.85))).mul(smoothstep(0.05, 0.3, look.sunDir.y));
  return float(1).add(net.mul(2.6).sub(0.22).mul(fade).mul(sun));
});

export function makeWater(scene, renderer, meta, terrain, packs, opt = {}) {
  const { heightAt } = terrain, WATER = meta.terrain.water;
  // the pond's slow current (the bake's flow.bin: from the stream mouth to the far bay), as a texture and a CPU look-up
  const FL = opt.flow ? { data: opt.flow, res: meta.flow.res, speed: meta.flow.speed, size: meta.terrain.size } : null;
  const flowTex = FL ? (() => { const t = new THREE.DataTexture(FL.data, FL.res, FL.res, THREE.RGFormat, THREE.UnsignedByteType); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; })() : null;
  const flowAt = (x, z) => { if (!FL) return null; const i = Math.min(FL.res - 1, Math.max(0, ((x / FL.size + 0.5) * FL.res) | 0)), j = Math.min(FL.res - 1, Math.max(0, ((z / FL.size + 0.5) * FL.res) | 0)), o = 2 * (j * FL.res + i);
    return [(FL.data[o] / 127.5 - 1) * FL.speed, (FL.data[o + 1] / 127.5 - 1) * FL.speed]; };

  // ---------------------------------------------------------------- ripple simulation (Daedala's, on the GPU)
  const N = GW * GD;
  const maskData = new Float32Array(N);
  for (let z = 0; z < GD; z++) for (let x = 0; x < GW; x++) maskData[z * GW + x] = heightAt(X0 + (x + 0.5) * CELL, Z0 + (z + 0.5) * CELL) < WATER - 0.004 ? 1 : 0;
  const ripples = createRipples(renderer, { nx: GW, nz: GD, dx: CELL, origin: [X0, Z0], mask: maskData, level: WATER, speed: SPEED, life: LIFE });
  ripples.U.rainDent.value = RAIN_DENT;
  const hCur = ripples.buffers.h;
  const at = (buf, x, z) => buf.element(clamp(z, 0, GD - 1).mul(GW).add(clamp(x, 0, GW - 1)));

  // ---------------------------------------------------------------- pond surface
  const g = new THREE.BufferGeometry();
  {
    const pos = new Float32Array(N * 3), idx = new Uint32Array((GW - 1) * (GD - 1) * 6);
    for (let z = 0; z < GD; z++) for (let x = 0; x < GW; x++) { const o = 3 * (z * GW + x); pos[o] = X0 + (x + 0.5) * CELL; pos[o + 1] = WATER; pos[o + 2] = Z0 + (z + 0.5) * CELL; }
    let k = 0;
    for (let z = 0; z < GD - 1; z++) for (let x = 0; x < GW - 1; x++) {
      const a = z * GW + x, b = a + 1, c = a + GW, d = c + 1;
      idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d;
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(X0 + GW * CELL / 2, WATER, Z0 + GD * CELL / 2), 10);
  }
  const useMirror = opt.mirror !== false;
  const mirror = useMirror ? reflector({ resolutionScale: 0.5, bounces: false }) : null;
  if (mirror) { mirror.target.rotateX(-Math.PI / 2); mirror.target.position.y = WATER; scene.add(mirror.target); }

  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const vi = int(vertexIndex), vx = vi.mod(GW), vz = vi.div(GW);
  const hHere = hCur.element(vi);
  const slope = varying(vec2(at(hCur, vx.add(1), vz).sub(at(hCur, vx.sub(1), vz)), at(hCur, vx, vz.add(1)).sub(at(hCur, vx, vz.sub(1)))).div(2 * CELL));
  mat.positionNode = Fn(() => positionLocal.add(vec3(0, hHere, 0)))();
  // surface normal: simulated ripples + a breath of wind
  const calmOf = d => float(1).div(d.mul(0.05).add(1.0));
  const surfN = Fn(() => {
    const wp = positionWorld, t = look.t, q = wp.xz, wd = look.windDir.mul(t);
    const calm = calmOf(length(wp.sub(cameraPosition)));
    const r1 = vec2(mx_noise_float(vec3(q.mul(2.1).sub(wd.mul(0.16)), t.mul(0.21))), mx_noise_float(vec3(q.mul(2.1).sub(wd.mul(0.16)).add(31.0), t.mul(0.21))));
    const r2 = vec2(mx_noise_float(vec3(q.mul(7.0).sub(wd.mul(0.3)).add(7.0), t.mul(0.45))), mx_noise_float(vec3(q.mul(7.0).sub(wd.mul(0.3)).add(53.0), t.mul(0.45))));
    const breeze = r1.mul(0.030).add(r2.mul(0.014)).mul(look.wind.mul(1.1).add(0.25)).mul(calm);
    const sl = slope.add(breeze).toVar();
    if (flowTex) {                                                     // where the current runs, fine ripples are carried along it (two phases, cross-faded)
      const f = texture(flowTex, q.div(FL.size).add(0.5)).rg.mul(2).sub(1), k = length(f);
      const ph = t.mul(0.22), a = ph.fract(), b = ph.add(0.5).fract();
      const na = mx_noise_float(vec3(q.sub(f.mul(a).mul(1.6)).mul(11.0), 1.0)), nb = mx_noise_float(vec3(q.sub(f.mul(b).mul(1.6)).mul(11.0), 7.0));
      sl.addAssign(vec2(mix(na, nb, a.sub(0.5).abs().mul(2.0))).mul(0.02).mul(k).mul(calm));
    }
    return normalize(vec3(sl.x.negate(), 1.0, sl.y.negate()));
  })();
  // what the mirror sees, pushed about by the ripples
  if (mirror) mirror.uvNode = mirror.uvNode.add(surfN.xz.mul(0.04));
  mat.colorNode = Fn(() => {
    const wp = positionWorld, t = look.t;
    const view = normalize(wp.sub(cameraPosition)), dist = length(wp.sub(cameraPosition));
    const n = surfN;
    const fres = pow(float(1).sub(max(dot(view.negate(), n), 0.0)), 5.0).mul(0.97).add(0.03);
    const rr = reflect(view, n).toVar(); rr.y.assign(abs(rr.y));
    const refl = min(mirror ? mirror.rgb : skyColor(rr), vec3(9.0));          // the sun's own disc in the mirror is handled by the glitter below, not left to flood the bloom

    // what lies below: refraction through the surface, tinted and dimmed by the depth of water it passes
    const sceneZ = perspectiveDepthToViewZ(viewportDepthTexture(screenUV).r, cameraNear, cameraFar);
    const thick0 = sceneZ.negate().sub(positionView.z.negate()).mul(dist.div(positionView.z.negate()));       // metres along the view ray
    const off = n.xz.mul(0.05).mul(clamp(thick0.mul(3.0), 0.0, 1.0)).div(dist.mul(0.25).add(1.0));
    const sceneZ2 = perspectiveDepthToViewZ(viewportDepthTexture(screenUV.add(off)).r, cameraNear, cameraFar);
    const ok = sceneZ2.negate().greaterThan(positionView.z.negate());                                      // do not pull in things in front of the water
    const rUV = select(ok, screenUV.add(off), screenUV);
    const thick = max(select(ok, sceneZ2, sceneZ).negate().sub(positionView.z.negate()).mul(dist.div(positionView.z.negate())), 0.0);
    const below = viewportSharedTexture(rUV).rgb;
    const trans = exp(thick.mul(vec3(1.3, 0.78, 1.05)).negate());
    const lit = look.ambSky.mul(look.ambI).mul(0.6).add(look.sunCol.mul(look.sunI).mul(0.22).mul(max(look.sunDir.y, 0.0)));
    const body = vec3(0.032, 0.062, 0.042).mul(lit);
    const under = below.mul(trans).add(body.mul(float(1).sub(trans)));

    // sun glitter on the ripples
    const r = reflect(view, n);
    const glint = pow(max(dot(r, look.sunDir), 0.0), 5000.0).mul(14.0).mul(look.sunI).mul(float(1).sub(look.night));      // the sun's own image: small, broken up by the ripples
    const film = float(0).toVar();
    if (flowTex) {
      const f = texture(flowTex, wp.xz.div(FL.size).add(0.5)).rg.mul(2).sub(1), k = length(f);
      const ph = t.mul(0.16), a = ph.fract(), b = ph.add(0.5).fract();
      const sa = mx_noise_float(vec3(wp.xz.sub(f.mul(a).mul(2.2)).mul(26.0), 2.0)), sb = mx_noise_float(vec3(wp.xz.sub(f.mul(b).mul(2.2)).mul(26.0), 9.0));
      const speck = smoothstep(0.52, 0.8, mix(sa, sb, a.sub(0.5).abs().mul(2.0)));
      film.assign(speck.mul(smoothstep(0.35, 1.0, k)).mul(0.5));
    }
    const lightNow = look.ambSky.mul(look.ambI).mul(0.7).add(look.sunCol.mul(look.sunI).mul(0.3));
    const col = mix(mix(under, refl, fres), vec3(0.85, 0.88, 0.84).mul(lightNow), film).add(look.sunCol.mul(glint));
    const edge = smoothstep(0.0, 0.012, thick);
    return vec4(mix(below, atmosphere(col, wp), edge), 1.0);
  })();
  const pond = new THREE.Mesh(g, mat); pond.renderOrder = 5; pond.frustumCulled = false; scene.add(pond);

  // ---------------------------------------------------------------- touching the water
  /** A ripple at (x, z): amp in metres (a few mm), radius in metres. (The ripples keep the pond's volume: the water a poke
   *  lifts is taken from round it, which rings far less than the old poke's push that went on lifting the water for a step:
   *  POKE_GAIN keeps the rings as plain as they were for the same calls.) */
  function poke(x, z, amp = 0.006, radius = 0.09) { ripples.poke(x, z, amp * POKE_GAIN, radius); }
  const inPond = (x, z) => x > X0 && x < X0 + GW * CELL && z > Z0 && z < Z0 + GD * CELL && heightAt(x, z) < WATER - 0.004;
  /** Every frame (dt: seconds; a sixtieth if not given). Rain follows the season's. */
  function update(dt = 1 / 60) {
    ripples.U.rain.value = season.rain.value * RAIN;
    ripples.step(Math.min(dt, 1 / 30));
  }
  /** The mirror's own camera sees layer 0 only, so small things on layer 1 are left out of the reflection. */
  function mirrorSkipsSmall(camera) { if (mirror) mirror.reflector.getVirtualCamera(camera).layers.set(0); }
  return { pond, mirror, poke, update, inPond, mirrorSkipsSmall, flowAt, ripples, bounds: { x0: X0, z0: Z0, x1: X0 + GW * CELL, z1: Z0 + GD * CELL } };
}
