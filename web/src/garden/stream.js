// Japanese garden: the stream, solved live: Daedala's shallow-water solver (daedala/solvers/swe, second order,
// on the GPU) runs over the real bed (the ground, the stones and every settled pebble, cast by Daedala in the bake) at
// 2.5 cm, from the spring on the hill to the pond, starting from the steady state the bake solved with the same solver. The
// spring follows the season and the rain (the stream rises and falls as you watch), a hand or a thrown pebble makes real
// waves that run down the cascades, and the foam is the solver's own (made where the water breaks, carried and fading).
// The surface is drawn straight from the solver's cells: depth, velocity and foam per vertex, every frame.
import * as THREE from 'three/webgpu';
import {
  Fn, float, int, vec2, vec3, vec4, attribute, positionWorld, positionView, cameraPosition, mix, smoothstep, clamp, dot, normalize, max, min, pow, exp, abs, sin,
  reflect, length, mx_noise_float, uv, varying, screenUV, viewportSharedTexture, viewportDepthTexture, perspectiveDepthToViewZ, cameraNear, cameraFar, select, hash,
  instanceIndex, fract, vertexIndex, uniform, If,
} from 'three/tsl';
import { createSWE } from 'daedala/solvers/swe';
import { look, skyColor, atmosphere, season } from './env.js';

/** packs.stream_live: the stream's cells (bed, the steady water to start from, the pond's held cells, the fall's face);
 *  info: meta.stream. live: the fall (its pool's rings and foam). opt.renderer: the WebGPU renderer the solver runs on. */
export function makeStream(scene, packs, info = {}, live = null, opt = {}) {
  const out = { surface: null, fall: [], foot: info.foot ?? null, sim: null, update: () => {}, poke: () => {}, flow: 1 };
  const lightNow = () => look.ambSky.mul(look.ambI).mul(0.8).add(look.sunCol.mul(look.sunI).mul(0.32).mul(float(1).sub(season.rain.mul(0.5))));
  const sl = packs.stream_live, renderer = opt.renderer;
  if (sl && renderer) {
    const M = sl.meta, NX = M.nx, NZ = M.nz, N = NX * NZ, dx = M.dx, ox = M.x0, oz = M.z0;
    const bed = Float32Array.from(sl.bed), water = Float32Array.from(sl.water), hu = new Float32Array(N), hv = new Float32Array(N), hold = new Float32Array(N).fill(-1), base = new Float32Array(N);
    for (let i = 0; i < N; i++) { hu[i] = water[i] * sl.u[i]; hv[i] = water[i] * sl.v[i]; if (sl.pond[i]) hold[i] = Math.max(M.hold - bed[i], 0); }
    // the spring: its flow spread over the cells within its radius
    const src = M.source, spring = [];
    for (let i = 0; i < N; i++) { const x = ox + (i % NX + 0.5) * dx, z = oz + (Math.floor(i / NX) + 0.5) * dx; if (Math.hypot(x - src.at[0], z - src.at[1]) < src.radius) spring.push(i); }
    for (const i of spring) base[i] = src.flow / (spring.length * dx * dx);
    const sim = createSWE(renderer, { nx: NX, nz: NZ, dx, bed, water, hu, hv, source: base, hold, manning: M.manning, order: 2, dry: 1e-3, origin: [ox, oz],
      foam: { make: 1.2, life: 2.5, froude: [0.7, 1.4], slope: [0.25, 0.6] } });
    out.sim = sim; out.pondMask = sl.pond; out.x0 = ox; out.z0 = oz;
    // a hand in the water or a pebble: a ring of water lifted and dropped (the volume kept: what rises in the middle is taken from round it)
    const pk = { at: uniform(new THREE.Vector2(0, 0)), r: uniform(0.08), amp: uniform(0) };
    const pokePass = Fn(() => {
      const i = int(instanceIndex), x = float(i.mod(NX)).add(0.5).mul(dx).add(ox), z = float(i.div(NX)).add(0.5).mul(dx).add(oz), w = sim.watA.element(instanceIndex);
      const d = length(vec2(x, z).sub(pk.at)).div(pk.r), bump = exp(d.mul(d).negate()).sub(exp(d.mul(d).mul(0.25).negate()).mul(0.25));
      If(w.x.greaterThan(0.004), () => { w.x.assign(max(w.x.add(bump.mul(pk.amp)), 0.0005)); });
    })().compute(N);
    out.poke = (x, z, amp = 0.012, r = 0.06) => { if (x < ox || z < oz || x > ox + NX * dx || z > oz + NZ * dx) return false; pk.at.value.set(x, z); pk.r.value = r; pk.amp.value = amp; renderer.compute(pokePass); return true; };
    let flowNow = 1, acc = 0;
    out.update = (dt, flow = 1) => {
      if (Math.abs(flow - flowNow) > 0.02) { flowNow = flow; const s2 = new Float32Array(N); for (const i of spring) s2[i] = base[i] * flow; sim.setInputs(s2, null); }
      // a fixed step of the solver's own clock: never more than a sixtieth of a second a frame (a slow frame is slow motion, not a blow-up)
      acc = Math.min(acc + dt, 1 / 30);
      while (acc >= 1 / 120) { sim.step(1 / 120, 4); acc -= 1 / 120; }
    };

    // ---------------------------------------------------------------- the running water, drawn from the solver's cells
    const P = new Float32Array(N * 3), idx = [];
    for (let i = 0; i < N; i++) { P[i * 3] = ox + (i % NX + 0.5) * dx; P[i * 3 + 1] = bed[i]; P[i * 3 + 2] = oz + (Math.floor(i / NX) + 0.5) * dx; }
    // only the cells water ever reaches (wet in the steady state, or beside it) get triangles; the fall's own face is left out
    // (the pond's own cells are the pond's: the stream's surface reaches six cells into it and fades out there, so the two waters meet without a seam)
    const reach = new Uint8Array(N); for (let i = 0; i < N; i++) if (water[i] > 0.002 && !sl.face?.[i] && !sl.pond[i]) reach[i] = 1;
    for (let it = 0; it < 6; it++) { const nx2 = reach.slice(); for (let k = 1; k < NZ - 1; k++) for (let i = 1; i < NX - 1; i++) { const c = k * NX + i; if (!reach[c] && (reach[c - 1] || reach[c + 1] || reach[c - NX] || reach[c + NX]) && !sl.face?.[c]) nx2[c] = 1; } reach.set(nx2); }
    for (let k = 0; k + 1 < NZ; k++) for (let i = 0; i + 1 < NX; i++) { const a = k * NX + i; if (reach[a] && reach[a + 1] && reach[a + NX] && reach[a + NX + 1]) idx.push(a, a + NX, a + 1, a + 1, a + NX, a + NX + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('bedY', new THREE.BufferAttribute(bed, 1));
    const into = new Float32Array(N).fill(1); { const d = new Float32Array(N).fill(99); for (let i = 0; i < N; i++) if (!sl.pond[i]) d[i] = 0;
      for (let it = 0; it < 8; it++) for (let k = 1; k < NZ - 1; k++) for (let i = 1; i < NX - 1; i++) { const c = k * NX + i; d[c] = Math.min(d[c], d[c - 1] + 1, d[c + 1] + 1, d[c - NX] + 1, d[c + NX] + 1); }
      for (let i = 0; i < N; i++) into[i] = Math.max(0, 1 - d[i] / 6); }
    g.setAttribute('notPond', new THREE.BufferAttribute(into, 1));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1)); g.computeBoundingSphere();
    const cellAt = (ii, kk) => kk.clamp(0, NZ - 1).mul(NX).add(ii.clamp(0, NX - 1));
    const etaAt = c => { const w = sim.watA.element(c), b = sim.bed.element(c); return select(w.x.greaterThan(0.0015), b.add(w.x), float(-99)); };
    const vi = int(vertexIndex), ci = vi.mod(NX), ck = vi.div(NX), here = sim.watA.element(vi), hD = here.x, b0 = attribute('bedY', 'float');
    const wetV = hD.greaterThan(0.0015);
    let sumE = float(0), sumW = float(0);
    for (const [a, b, w] of [[0, 0, 4], [1, 0, 2], [-1, 0, 2], [0, 1, 2], [0, -1, 2], [1, 1, 1], [1, -1, 1], [-1, 1, 1], [-1, -1, 1]]) {
      const e = etaAt(cellAt(ci.add(a), ck.add(b))), on = select(e.greaterThan(-50), float(w), float(0));
      sumE = sumE.add(e.mul(on)); sumW = sumW.add(on);
    }
    const etaS = sumE.div(max(sumW, 1e-3)).toVar();
    // a dry vertex goes just under the water beside it (or under its own bed), so the water's edge meets the bank at its own level
    const nbMax = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => etaAt(cellAt(ci.add(a), ck.add(b)))).reduce((m, e) => max(m, e));
    const yS = select(wetV, max(etaS, b0.add(hD.mul(0.5))), select(nbMax.greaterThan(-50), min(b0.sub(0.004), nbMax.sub(0.01)), b0.sub(0.02)));
    const lev = c => { const e = etaAt(c); return select(e.greaterThan(-50), e, yS); };
    const gx = lev(cellAt(ci.add(1), ck)).sub(lev(cellAt(ci.sub(1), ck))).div(2 * dx), gz = lev(cellAt(ci, ck.add(1))).sub(lev(cellAt(ci, ck.sub(1)))).div(2 * dx);
    const depthV = varying(select(wetV, hD, float(0))), velV = varying(select(wetV, here.yz.div(max(hD, 0.006)), vec2(0))), foamV = varying(select(wetV, clamp(here.w.div(max(hD, 1e-4)), 0, 1), float(0)));
    const nrmV = varying(normalize(vec3(gx.negate(), 1, gz.negate()))), pondV = varying(attribute('notPond', 'float'));
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const poolV = live?.poolAt ? varying(live.poolAt(attribute('position', 'vec3'))) : null, bubV = live?.poolBubbles ? varying(live.poolBubbles(attribute('position', 'vec3'))) : null;
    m.positionNode = vec3(attribute('position', 'vec3').x, yS.add(poolV ? live.poolLift(attribute('position', 'vec3')) : float(0)), attribute('position', 'vec3').z);
    m.colorNode = Fn(() => {
      const wp = positionWorld, t = look.t, q = wp.xz;
      const view = normalize(wp.sub(cameraPosition)), dist = length(wp.sub(cameraPosition));
      const speed = length(velV);
      // Whatever rides on the water is carried at the water's own velocity. Two copies of each pattern, half a cycle apart,
      // each sliding downstream and fading out as the other fades in, so nothing ever stretches or jumps back. (The fastest
      // water is carried no further than the eye could follow it: past that the pattern would only smear.)
      const cyc = 0.62, ph = t.div(cyc), a = fract(ph), b = fract(ph.add(0.5)), wA = float(1).sub(a.mul(2).sub(1).abs()), wB = float(1).sub(wA);
      const adv = velV.mul(min(float(1.0), float(1.3).div(max(speed, 0.001))));
      const pA = q.sub(adv.mul(a.sub(0.5)).mul(cyc)), pB = q.sub(adv.mul(b.sub(0.5)).mul(cyc)).add(3.7);
      const rip = p => vec2(mx_noise_float(vec3(p.mul(21.0), 1.0)), mx_noise_float(vec3(p.mul(21.0), 9.0))).add(vec2(mx_noise_float(vec3(p.mul(7.0), 4.0)), mx_noise_float(vec3(p.mul(7.0), 6.0))).mul(0.6));
      const r2 = rip(pA).mul(wA).add(rip(pB).mul(wB));
      const lively = smoothstep(0.05, 0.9, speed);
      // still pools only shiver; fast water is all facets
      const still = vec2(mx_noise_float(vec3(q.mul(9.0), t.mul(0.6))), mx_noise_float(vec3(q.mul(9.0).add(17.0), t.mul(0.6)))).mul(0.035);
      const bump = poolV ? r2.mul(mix(0.03, 0.26, lively)).add(still).sub(poolV.xy.mul(1.6)) : r2.mul(mix(0.03, 0.26, lively)).add(still);
      const n = normalize(normalize(nrmV).add(vec3(bump.x, 0, bump.y)));
      const fres = pow(float(1).sub(max(dot(view.negate(), n), 0.0)), 5.0).mul(0.94).add(0.04);
      const rr = reflect(view, n).toVar(); rr.y.assign(abs(rr.y));
      const refl = skyColor(rr);
      // the bed, seen through the water: bent by the ripples, tinted and dimmed by the water it passes
      const sceneZ = perspectiveDepthToViewZ(viewportDepthTexture(screenUV).r, cameraNear, cameraFar);
      const thick0 = sceneZ.negate().sub(positionView.z.negate()).mul(dist.div(positionView.z.negate()));
      const off = n.xz.mul(0.035).mul(clamp(thick0.mul(8.0), 0.0, 1.0)).div(dist.mul(0.25).add(1.0));
      const sceneZ2 = perspectiveDepthToViewZ(viewportDepthTexture(screenUV.add(off)).r, cameraNear, cameraFar);
      const ok = sceneZ2.negate().greaterThan(positionView.z.negate());
      const rUV = select(ok, screenUV.add(off), screenUV);
      const thick = max(select(ok, sceneZ2, sceneZ).negate().sub(positionView.z.negate()).mul(dist.div(positionView.z.negate())), 0.0);
      const below = viewportSharedTexture(rUV).rgb;
      const trans = exp(thick.mul(vec3(1.5, 0.9, 1.15)).negate());
      const lit = lightNow();
      const under0 = below.mul(mix(0.82, 1.0, trans)).mul(trans).add(vec3(0.03, 0.055, 0.04).mul(lit).mul(float(1).sub(trans)));     // wet stones are darker
      // under the fall the water is full of driven-in air: a pale cloud below the surface, churning, that hides the bed
      const churn = bubV ? bubV.mul(mx_noise_float(vec3(q.mul(16.0), t.mul(2.2))).mul(0.35).add(0.75)).clamp(0, 1) : float(0);
      const under = mix(under0, vec3(0.50, 0.66, 0.66).mul(lit), smoothstep(0.08, 0.7, churn).mul(0.7));
      // foam: the solver says how much there is here; the carried pattern breaks it into streaks and patches
      const lace = k => mx_noise_float(vec3(k.mul(15.0), 5.0)).mul(0.55).add(mx_noise_float(vec3(k.mul(38.0), 3.0)).mul(0.45)).mul(0.5).add(0.5);
      const pat = lace(pA).mul(wA).add(lace(pB).mul(wB));
      // below the fall the foam is the live one (what is landing now), never a solid sheet: its lace always shows; the solved foam takes over downstream
      const amount = poolV ? mix(foamV.mul(1.15), min(poolV.z.mul(1.7).add(foamV.mul(0.2)), 0.86), poolV.w) : foamV.mul(1.15);
      const foam = smoothstep(float(1.02).sub(amount), float(1.34).sub(amount), pat).mul(smoothstep(0.02, 0.12, amount)).mul(pat.mul(0.35).add(0.65));
      const glint = pow(max(dot(reflect(view, n), look.sunDir), 0.0), 700.0).mul(7.0).mul(look.sunI).mul(float(1).sub(look.night)).mul(lively.mul(0.8).add(0.2));
      const col = mix(mix(under, refl, fres), vec3(0.92, 0.95, 0.96).mul(lit).mul(0.6), foam).add(look.sunCol.mul(glint));        // (foam is white, not a lamp)
      // the water's edge: where the surface meets a bank or a stone it thins to nothing
      const edge = smoothstep(0.0, 0.010, thick).mul(smoothstep(0.0, 0.006, depthV.add(foam.mul(0.01)))).mul(pondV);
      return vec4(mix(below, atmosphere(col, wp), edge), 1.0);
    })();
    // (layer 1: the main camera only. The pond's mirror must not draw this: it looks through the surface at what is already on screen.)
    const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 6; mesh.frustumCulled = false; mesh.layers.set(1); scene.add(mesh); out.surface = mesh;
  }

  // ---------------------------------------------------------------- spray where the fall lands: soft puffs that rise, drift and fade
  const foot = info.foot;
  if (foot && !live) {
    const sm = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
    const id = float(instanceIndex), h1 = hash(id.add(3.1)), h2 = hash(id.add(9.7)), wide = Math.max(0.2, (info.fall_width ?? 0.5) * 0.9);
    const life = look.t.mul(mix(0.5, 0.85, h1)).add(h2.mul(7.0)).fract();
    sm.positionNode = vec3(foot[0], foot[1], foot[2]).add(vec3(h1.sub(0.5).mul(wide), life.mul(0.42).add(0.02), h2.sub(0.5).mul(wide)))
      .add(vec3(look.windDir.x, 0, look.windDir.y).mul(life.mul(look.wind).mul(0.3)));
    sm.scaleNode = mix(0.12, 0.42, life);
    sm.colorNode = Fn(() => {
      const d = length(uv().sub(0.5)).mul(2.0);
      return vec4(lightNow().mul(0.6), smoothstep(1.0, 0.1, d).mul(sin(life.mul(3.14159))).mul(0.16));
    })();
    const s = new THREE.Sprite(sm); s.count = 16; s.frustumCulled = false; s.renderOrder = 8; scene.add(s); out.spray = s;
  }
  return out;
}
