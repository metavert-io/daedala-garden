// Japanese garden — the waterfall, live, on Daedala's solvers.
// The stream's solve says how much water crosses each cell of the lip, how deep and how fast (fall_lip: the brink, where the
// water spills over the stone; or, with useStream, the live stream's own brink read from its solver every second). That
// water is thrown out as particles (daedala/solvers/particles, an emitter decided on the GPU) and left to gravity: it falls,
// tears as it falls, strikes the stonework (a signed distance field of the real stones, fall_sdf: the particles' sdf, with
// a skin), bursts into spray or clings and runs off the stone, and lands in the pool, where every landing is counted into
// the pool's ripples (daedala/solvers/ripples: rings, foam carried by the pool's current, bubbles driven under). Every touch
// of water on stone wets it (daedala/solvers/wet: a 3D field that creeps a little, dries in about a minute and stays wet
// under the pool's waterline), which the stones, pebbles and ground read: the rock is dark where the water really strikes
// it. Nothing here is a recording: the wind bends the fall, rain swells it, winter thins it and hangs ice from its lip
// (Daedala's icicles op, baked: icicles.bin), a hand or a thrown pebble parts it.
// Two other ways to see it, through the same drawing: the same fall solved as a liquid in 3D by Daedala's FLIP solver in the
// bake and played back (meta.fall_solved: showSolved, ?fall=solved), and that solver running live here, coarser (showLiquid,
// ?fall=liquid: web/src/garden/fall-liquid.js; a few milliseconds a frame more).
//   s, t, y: the fall's own frame (s metres out from the lip the way the water leaves, t metres to the left facing it).
//   A compute stage may bind eight storage buffers at most: the particles' step binds their position, velocity, kind, extra
//   data, hardest strike and counts, the ripples' landings and the wetness's touches (the stone's distance field, the pool's
//   level and the lip are textures).
import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, float, int, uint, ivec2, vec2, vec3, vec4, uniform, uniformArray, instanceIndex, texture3DLevel, textureLoad, texture, hash, mix, select, max, min,
  smoothstep, clamp, floor, abs, dot, normalize, length, pow, sin, cos, positionGeometry, cameraPosition, cameraViewMatrix,
  cameraProjectionMatrix, varying, uv, attribute, mx_noise_float, mx_noise_vec3, screenUV, viewportSharedTexture, instancedArray,
  viewportDepthTexture, perspectiveDepthToViewZ, viewZToPerspectiveDepth, cameraNear, cameraFar, positionWorld, positionView, reflect, Discard, sqrt, cross,
  cameraProjectionMatrixInverse, cameraWorldMatrix, positionLocal,
} from 'three/tsl';
import { createParticles } from 'daedala/solvers/particles';
import { createRipples } from 'daedala/solvers/ripples';
import { createWet } from 'daedala/solvers/wet';
import { makeFallLiquid, fallSdf, lipStrands } from './fall-liquid.js';
import { look, skyColor, atmosphere, season } from './env.js';

const G = 9.81, T = 1.2, LIFE = 2.2, FLOW_MAX = 1.9, SKIN = 0.008, LUTN = 512, NE_MAX = 256, TRIES = 2048;   // T: the cycle in which every slot of the pool may leave the lip once; LIFE: the longest a drop may take (water running slowly off a stone misses a turn)

/** packs: fall_lip, fall_pool, fall_tongue, icicles (optional); meta: garden.json; opt: { sdf: Uint8Array (fall_sdf.bin), sun: the DirectionalLight whose
 *  shadow map shades the water, dir: the data folder (for a recorded loop), count: particle slots, shadow: false to leave the shadow out } */
export function makeFall(scene, renderer, packs, meta, opt = {}) {
  const F = meta.fall, lipE = packs.fall_lip, poolP = packs.fall_pool;
  if (!F || !lipE || !poolP || !opt.sdf) return null;
  const [ns, nt, ny] = F.res, B = F.box, CELL = F.cell, RANGE = F.range, NC = ns * nt;
  const s0 = B.s[0], s1 = B.s[1], t0 = B.t[0], t1 = B.t[1], y0 = B.y[0], y1 = B.y[1];
  const lip2 = vec2(F.lip[0], F.lip[2]), Dn = vec2(F.dir[0], F.dir[1]), Sn = vec2(-F.dir[1], F.dir[0]), D3 = vec3(F.dir[0], 0, F.dir[1]);
  const toFrame = p => { const q = p.xz.sub(lip2); return vec3(dot(q, Dn), dot(q, Sn), p.y); };
  const boxUV = p => { const f = toFrame(p); return vec3(f.x.sub(s0).div(s1 - s0), f.y.sub(t0).div(t1 - t0), f.z.sub(y0).div(y1 - y0)); };
  const corner = [F.lip[0] + F.dir[0] * s0 - F.dir[1] * t0, F.lip[2] + F.dir[1] * s0 + F.dir[0] * t0];      // the box's (s0, t0) corner in the world
  const sdfTex = new THREE.Data3DTexture(opt.sdf, ns, nt, ny);
  Object.assign(sdfTex, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping, wrapR: THREE.ClampToEdgeWrapping, colorSpace: THREE.NoColorSpace, unpackAlignment: 1 }); sdfTex.needsUpdate = true;
  // the stonework as Daedala's particles take it: the distance (m, negative inside) and the outward normal at a world point,
  // from the baked volume (its normals are baked beside the distances: one fetch each)
  const stone = { distance: p => texture3DLevel(sdfTex, boxUV(p), 0).w.mul(2).sub(1).mul(RANGE), normal: p => normalize(texture3DLevel(sdfTex, boxUV(p), 0).xyz.mul(2).sub(1)) };

  // ---------------------------------------------------------------- the lip: emitters, and a table that picks one in proportion to its flow
  // (a texture: two texels of four numbers per emitter, then the table; a texture binds no storage buffer)
  const lipData = new Float32Array((2 * NE_MAX + LUTN) * 4), lipTex = new THREE.DataTexture(lipData, 2 * NE_MAX + LUTN, 1, THREE.RGBAFormat, THREE.FloatType);
  lipTex.minFilter = lipTex.magFilter = THREE.NearestFilter;
  let NE = 0, A = null, lipP = null;
  /** Set the emitters: P (xyz per emitter, the water's surface on the lip), aux (7 per emitter: dir x, z; t across; speed; depth; flow per metre; bed). */
  function setLip(P, aux) {
    NE = Math.min(NE_MAX, P.length / 3); A = aux; lipP = P; lipData.fill(0);
    let total = 0; for (let i = 0; i < NE; i++) total += aux[7 * i + 5];
    for (let i = 0, acc = 0, k = 0; i < NE; i++) {
      lipData.set([P[3 * i], P[3 * i + 1], P[3 * i + 2], aux[7 * i + 4], aux[7 * i], aux[7 * i + 1], aux[7 * i + 3], aux[7 * i + 2]], 8 * i);
      acc += aux[7 * i + 5] / Math.max(total, 1e-9); while (k < LUTN && (k + 0.5) / LUTN <= acc + 1e-6) lipData[4 * (2 * NE_MAX + k++)] = i;
      if (i === NE - 1) while (k < LUTN) lipData[4 * (2 * NE_MAX + k++)] = i;
    }
    lipTex.needsUpdate = true;
    return total;
  }
  const lipFlow0 = setLip(lipE.P, lipE.aux);           // (the baked brink's flow per metre summed: the yardstick for the live one)
  const lipAt = i => textureLoad(lipTex, ivec2(int(i), 0));

  // ---------------------------------------------------------------- the pool: its level on the box's cells (a texture), its ripples and foam
  const poolLevel = new Float32Array(NC), poolMask = new Uint8Array(NC), poolVel = new Float32Array(NC * 2);
  for (let i = 0; i < NC; i++) { const a = poolP.aux; poolLevel[i] = a[4 * i]; poolMask[i] = a[4 * i] > 0 ? 1 : 0; poolVel[2 * i] = a[4 * i + 1] * F.dir[0] - a[4 * i + 2] * F.dir[1]; poolVel[2 * i + 1] = a[4 * i + 1] * F.dir[1] + a[4 * i + 2] * F.dir[0]; }
  const levelTex = new THREE.DataTexture(poolLevel, ns, nt, THREE.RedFormat, THREE.FloatType); levelTex.minFilter = levelTex.magFilter = THREE.NearestFilter; levelTex.needsUpdate = true;
  const poolLevelAt = p => { const f = toFrame(p), i = int(floor(f.x.sub(s0).div(CELL))), j = int(floor(f.y.sub(t0).div(CELL)));
    const inside = i.greaterThanEqual(0).and(i.lessThan(ns)).and(j.greaterThanEqual(0)).and(j.lessThan(nt)), l = textureLoad(levelTex, ivec2(i.clamp(0, ns - 1), j.clamp(0, nt - 1))).x;
    return select(inside.and(l.greaterThan(0.0)), l, float(-1e9)); };
  // A small wave equation over the pool's cells, struck by every landing (4 for a drop of the fall, 1 for spray: dents that push
  // the water aside); foam made where they land, carried by the pool's own solved current and fading as its bubbles burst; air
  // driven down under the surface. The stream's surface reads them back (poolAt, poolLift, poolBubbles).
  const ripples = createRipples(renderer, { nx: ns, nz: nt, dx: CELL, origin: corner, axes: [F.dir, [-F.dir[1], F.dir[0]]], mask: poolMask, level: F.pool_level ?? 0,
    speed: 0.6, life: 1.1, dent: 0.0004, jitter: 0.77, foam: { life: 0.95, make: 0.014, velocity: poolVel, bubbles: { make: 0.0035, life: 1.3, spread: 0.2 } } });

  // ---------------------------------------------------------------- wet stone: every touch of water on stone, in the box's cells
  // The stone is wet where water is really striking or running over it, a little beyond (splash and creep: a hand's breadth
  // away it is still damp), and along the pool's waterline; it dries in about a minute and a half if the water stops coming.
  const levels = new Float32Array(NC); for (let i = 0; i < NC; i++) levels[i] = poolLevel[i] > 0 ? poolLevel[i] : -1e9;
  const wet = createWet(renderer, { dims: [ns, nt, ny], dx: CELL, origin: [corner[0], y0, corner[1]], axes: [[F.dir[0], 0, F.dir[1]], [-F.dir[1], 0, F.dir[0]], [0, 1, 0]],
    dry: 90, reach: CELL / -Math.log(0.84), levels, margin: 0.03 });
  const wetAt = wp => smoothstep(0.06, 0.55, wet.wetAt(wp));

  /** For the stone's own material: the thin water that runs down a stone the fall keeps wet. wp: world position, n: the stone's
   *  normal there, w: how wet it is (wetAt). Returns (a nudge to the normal x, y, z; how much of a thread is here 0..1).
   *  The threads are a pattern in space drawn out along the plumb line, sliding down, so they do not depend on the normal (a
   *  pattern laid out along the surface's own downhill breaks into a maze wherever a chipped stone changes its facing); the
   *  normal only says where the stone is steep enough to carry them, and which way across a thread lies. */
  const filmAt = (wp, n, w = wetAt(wp)) => Fn(() => {
    const out = vec4(0).toVar();
    If(w.greaterThan(0.5), () => {                                        // (four readings of noise: only where the stone is wet enough to carry any)
      const flat = vec3(n.z.negate(), 0, n.x), c = flat.div(max(length(flat), 1e-3));      // level, along the face: across the threads
      const q = vec3(wp.x.mul(120.0), wp.y.mul(5.0).add(look.t.mul(1.3)), wp.z.mul(120.0));       // threads under a centimetre across, a hand long, sliding down at a quarter of a metre a second
      const hold = mx_noise_float(vec3(wp.x.mul(8.0), wp.y.mul(1.6).add(look.t.mul(0.1)), wp.z.mul(8.0)));       // where on the stone the threads have gathered just now
      const at_ = d => mx_noise_float(q.add(c.mul(d))).mul(0.5).add(0.5);
      const riv = smoothstep(0.60, 0.74, at_(0.0).add(hold.mul(0.22))).mul(smoothstep(0.55, 0.95, w)).mul(smoothstep(0.80, 0.50, abs(n.y)));
      out.assign(vec4(c.mul(at_(0.4).sub(at_(-0.4)).mul(riv).mul(1.1)), riv));
    });
    return out;
  })();

  // ---------------------------------------------------------------- the particles (Daedala's): leaving the lip, falling, striking stone, landing
  const N = opt.count ?? 60000;
  const uDt = uniform(1 / 60), uT = uniform(0), uSeed = uniform(0, 'uint'), uFlow = uniform(1), uWind = uniform(new THREE.Vector3()), uRate = uniform(0);
  const uLive = uniform(0), uOver = uniform(opt.surface !== false && opt.camera ? 0.6 : 1.0);       // uLive: the live brink's flow against the baked one (0: the baked lip, scaled by uFlow); uOver: how strongly the strokes are laid over the water's surface (alone, they carry it all)
  const parts = uniformArray([new THREE.Vector4(0, -99, 0, 0.1), new THREE.Vector4(0, -99, 0, 0.1), new THREE.Vector4(0, -99, 0, 0.1)]);        // things in the water's way: xyz, radius
  // Water does not leave a stone evenly: it bursts in patches that come and go, and what stays runs off in tongues, turned a
  // little this way or that by the stone's own roughness (a slow pattern over the stone, so the tongues hold for a moment).
  const patch = p => mx_noise_float(p.mul(13.0).add(vec3(0, uT.mul(1.1), 0))).mul(0.5).add(0.5);
  const sim = createParticles(renderer, {
    count: N, gravity: G, extra: true, stats: true,
    sdf: stone, skin: SKIN, settle: 0.07,
    burst: { speed: 0.9, chance: p => { const q = patch(p); return q.mul(q).mul(0.75).add(0.06); }, kind: 1, keep: 0.55, throw: [0.06, 0.34], scatter: 0.3 },
    cling: { speed: 0.4, kind: 2, loss: 0.22, drag: 1.2, adhesion: 0, turn: p => mx_noise_float(p.mul(17.0).add(vec3(5.0, uT.mul(0.6), 2.0))).mul(0.9), vary: p => mix(0.55, 1.25, patch(p)) },
    onSurface: p => { wet.touch(p, 0.36); },
    landing: { level: poolLevelAt, onLand: (p, v, kind) => { ripples.hit(p, select(kind.equal(1), float(1), float(4))); }, splash: { chance: 0.12, max: 0.55, up: [0.6, 2.2], out: 0.75, kind: 1 } },
    keep: p => { const u = boxUV(p); return u.x.greaterThanEqual(0).and(u.x.lessThanEqual(1)).and(u.y.greaterThanEqual(0)).and(u.y.lessThanEqual(1)).and(u.z.greaterThanEqual(0)).and(u.z.lessThanEqual(1)); },
    // the air it passes through is damp with its finest spray
    onStep: p => { If(hash(uint(instanceIndex).add(uSeed.mul(uint(7919)))).lessThan(0.25), () => { wet.touch(p, 0.03); }); },
    // the air: falling water tears and wanders the longer it falls; spray is light, and the wind takes it; something in the
    // way (a thrown pebble, a hand) and the water goes round it; water lying on a stone is pushed on by what arrives behind it
    forceNode: (p, v, kind, age, ex) => {
      const light = select(kind.equal(1), float(1), float(0));
      const acc = mx_noise_vec3(p.mul(vec3(11.0, 5.0, 11.0)).add(vec3(ex.x.mul(3.0), uT.mul(1.7), 0))).mul(mix(1.6, 6.0, light)).mul(smoothstep(0.04, 0.35, age)).toVar();
      acc.addAssign(uWind.mul(mix(0.6, 4.0, light)));
      acc.subAssign(v.mul(length(v)).mul(mix(0.015, 0.55, light)));
      Loop(3, ({ i: k }) => {
        const pk = parts.element(k), dv = p.sub(pk.xyz), dd = length(dv);
        If(dd.lessThan(pk.w), () => { acc.addAssign(dv.div(max(dd, 1e-3)).mul(float(1).sub(dd.div(pk.w)).mul(110.0))); });
      });
      If(kind.equal(2), () => { acc.addAssign(D3.mul(2.0)); });
      return vec4(acc, 0);
    },
  });
  // leaving the lip: each try picks an emitter in proportion to its flow and leaves with the share of the pool that may leave
  // this frame; it left at its own moment within the frame (so the water leaves evenly, not in frames)
  const emit = sim.emitter((k, rand) => {
    const e = lipAt(uint(2 * NE_MAX).add(uint(rand(1).mul(LUTN)))).x;
    const a = lipAt(e.mul(2)), b = lipAt(e.mul(2).add(1));
    const surge = mx_noise_float(vec3(b.w.mul(6.0), uT.mul(0.8), 3.0)).mul(0.5).add(0.5);      // the flow over each part of the lip is never quite even
    const live = uLive.greaterThan(0.0), flow = select(live, uLive, uFlow.div(FLOW_MAX));
    const deep = select(live, float(1), pow(uFlow, 0.667)), fast = select(live, float(1), pow(uFlow, 0.333));       // (baked: more water crosses deeper and a little faster)
    const dir = vec3(b.x, 0, b.y), across = vec3(b.y.negate(), 0, b.x), since = rand(9).sub(1).mul(uDt);      // (-dt..0: the step that follows carries it on)
    const vel = dir.mul(b.z.mul(fast).mul(mix(0.86, 1.12, rand(3)))).add(across.mul(rand(4).sub(0.5).mul(0.07))).add(vec3(0, rand(5).sub(0.5).mul(0.05), 0));
    const at = a.xyz.add(across.mul(rand(6).sub(0.5).mul(F.lip_cell ?? CELL))).sub(vec3(0, a.w.mul(deep).mul(rand(7)), 0));
    return { chance: uRate.mul(flow).mul(mix(0.6, 1.0, surge)), at: at.add(vel.mul(since)).sub(vec3(0, 0.5 * G, 0).mul(since.mul(since))), velocity: vel.sub(vec3(0, G, 0).mul(since)),
      kind: 0, extra: vec4(b.w, a.y, rand(8), 0) };      // extra: place across the lip (its strand), the lip's height (how far it has fallen), a number of its own
  }, { tries: TRIES, life: [LIFE, LIFE] });

  // ---------------------------------------------------------------- the pool's surface for the stream's (its vertex stage)
  /** (slope x, slope z, foam 0..1, how far inside the live pool's grid 0..1) at a world position. */
  const poolAt = pw => { const inside = ripples.insideAt(pw); return vec4(ripples.slopeAt(pw).mul(inside), ripples.foamAt(pw).mul(inside), inside); };
  /** The bubbles under the pool's surface at a world position, 0..1. */
  const poolBubbles = pw => ripples.bubblesAt(pw).mul(ripples.insideAt(pw));
  /** The height of the pool's rings at a world position, and the mound the water heaps into where it drives down. */
  const poolLift = pw => ripples.heightAt(pw).add(ripples.bubblesAt(pw).mul(0.028)).mul(ripples.insideAt(pw));

  // ---------------------------------------------------------------- drawing: every particle a streak along its own velocity
  // The sun's own shadow map, read where each drop is: the fall is bright where the sun reaches it and blue-grey in the shade
  // of the stones and the trees, like everything round it. (The map exists once the first frame has been drawn.)
  const sunShade = sun => {
    const dtex = sun?.shadow?.map?.depthTexture; if (!dtex) return () => float(1);
    const sm = uniform(sun.shadow.matrix);
    return wp => { const c = sm.mul(vec4(wp, 1)), sc = c.xyz.div(c.w); return texture(dtex, vec2(sc.x, sc.y.oneMinus())).compare(sc.z.sub(0.0015)); };
  };
  const day = () => float(1).sub(season.rain.mul(0.5));
  let mesh = null, tongue = null, mist = null, icicles = null, grown = -1, streaks = null, solved = null, skin = null, drawSurface = null;
  // the particles as the drawing reads them (attributes of Daedala's pool: position and age, velocity and life, kind, extra, hardest strike)
  const drops = () => {
    const b = sim.buffers, p = b.pos.toAttribute(), v = b.vel.toAttribute(), kind = b.kind.toAttribute(), x = b.extra.toAttribute(), hit = b.struck.toAttribute();
    const spray = select(kind.equal(1), float(1), float(0)), aer = max(spray, select(hit.greaterThan(0.4), clamp(hit.mul(0.6), 0.35, 1.0), float(0)));      // broken by spraying or by a hard strike
    return { p, v, kind, alive: v.w.greaterThan(0.0), spray, aer, fell: max(x.y.sub(p.y), 0.0), lipT: x.x, rnd: x.z };
  };
  function build() {
    const shade = sunShade(opt.shadow === false ? null : opt.sun);
    // Every drop is drawn as a streak along its own velocity. src: where it is, how it moves, whether it is in the air, whether it is
    // spray (0 or 1), how white (0 glassy .. 1 broken), a number of its own, its strand's weight, and how much of it to draw (0..1).
    streaks = src => {
      const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
      const shutter = mix(0.028, 0.011, src.spray);                       // how long the eye's shutter is open: falling water draws out into threads, spray stays as drops
      const a = cameraViewMatrix.mul(vec4(src.pos, 1)).xyz, b = cameraViewMatrix.mul(vec4(src.pos.sub(src.vel.mul(shutter)), 1)).xyz;
      const d2 = b.xy.sub(a.xy), len = length(d2), dir = select(len.greaterThan(1e-4), d2.div(max(len, 1e-4)), vec2(0, 1)), perp = vec2(dir.y.negate(), dir.x);
      const dist = a.z.negate(), halfW0 = mix(0.0055, 0.0105, src.rnd).mul(mix(1.0, 0.5, src.spray)), halfW = max(halfW0, dist.mul(look.pixel).mul(0.85));
      const end = positionGeometry.x.add(0.5), side = positionGeometry.y.mul(2.0);
      const c = mix(a, b, end).add(vec3(perp.mul(side).mul(halfW).add(dir.mul(end.mul(2).sub(1)).mul(halfW)), 0));
      mat.vertexNode = cameraProjectionMatrix.mul(vec4(select(src.alive, c, vec3(0, 0, 9)), 1));
      const vWhite = varying(src.white), vRnd = varying(src.rnd), vThin = varying(halfW0.div(halfW)), vSide = varying(vec2(end, side)), vPos = varying(src.pos), vSpray = varying(src.spray), vShow = varying(src.show), vStrand = varying(src.strand);
      mat.colorNode = Fn(() => {
        // a streak with round ends
        const across = float(1).sub(vSide.y.mul(vSide.y)), along = float(1).sub(pow(abs(vSide.x.mul(2).sub(1)), 4.0));
        const sunlit = shade(vPos).mul(float(1).sub(look.night)).mul(day());
        const amb = look.ambSky.mul(look.ambI), sun = look.sunCol.mul(look.sunI).mul(sunlit);
        // a drop in the sun now and then throws the sun straight back
        const glint = smoothstep(mix(0.996, 0.93, vSpray), 1.0, hash(vRnd.mul(977.0).add(floor(look.t.mul(24.0))))).mul(sunlit).mul(2.5).mul(mix(smoothstep(0.45, 0.0, abs(vSide.x.sub(0.2))), 1.0, vSpray));
        // glassy as it leaves the lip; white once it has fallen a little, torn, or struck something
        const clear = vec3(0.16, 0.24, 0.23).mul(amb.mul(0.7).add(sun.mul(0.12)));
        const body = vec3(0.90, 0.94, 0.97).mul(amb.mul(0.50).add(sun.mul(0.24))).add(look.sunCol.mul(glint));       // (white water in full sun is bright, not burnt out)
        // spray is clear drops, not paint: faint bodies, bright where one catches the light
        const alpha = mix(0.07, mix(0.36, 0.2, vSpray), vWhite).mul(mix(vStrand, 1.0, vSpray)).mul(mix(uOver, 1.0, vSpray)).add(glint.mul(0.25)).mul(across.mul(across)).mul(along).mul(vThin).mul(vShow);
        return vec4(atmosphere(mix(clear, body, vWhite), vPos), alpha);
      })();
      return mat;
    };
    {
      const d = drops(), p = d.p;
      // water from one part of the lip falls together: each strand has its own weight, slowly changing, so the fall is threads and gaps, not an even veil
      const strand = mix(0.45, 1.0, smoothstep(0.25, 0.75, mx_noise_float(vec3(d.lipT.mul(42.0), look.t.mul(0.35), 5.0)).mul(0.5).add(0.5)));
      const mat = streaks({ pos: p.xyz, vel: d.v.xyz, alive: d.alive, spray: d.spray, rnd: d.rnd, strand,
        white: max(d.aer, smoothstep(0.02, 0.36, d.fell.add(d.rnd.mul(0.14)))).clamp(0, 1), show: smoothstep(0.0, 0.03, p.w).mul(smoothstep(LIFE, LIFE - 0.2, p.w)) });
      mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat); mesh.count = N; mesh.frustumCulled = false; mesh.renderOrder = 7; mesh.layers.set(1); scene.add(mesh);
    }

    // ---- the water as one body. Strokes alone read as strokes: so the unbroken water is also drawn as a surface. Each drop is
    // splatted as a small ball into a half-size picture that keeps, per pixel, how far the nearest water is and how white it is;
    // that picture is smoothed, and a last pass turns it into a skin: its slope gives a normal, the stone behind shows through it
    // bent, the sky lies on it, the sun glints off it, and it whitens where the water is broken. Spray stays as separate drops.
    if (opt.surface !== false && opt.camera) {
      const rtA = new THREE.RenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: true }), rtB = new THREE.RenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
      rtA.texture.minFilter = rtA.texture.magFilter = THREE.NearestFilter; rtB.texture.minFilter = rtB.texture.magFilter = THREE.LinearFilter;
      const texel = uniform(new THREE.Vector2(1, 1)), fluidScene = new THREE.Scene();
      {
        const d = drops(), p = d.p, v = d.v, body = d.alive.and(d.kind.lessThan(0.5).or(d.kind.greaterThan(1.5)));
        // (each ball is drawn out along the way it is moving, as far as it travels in a fortieth of a second: falling water is ropes, not beads)
        const c0 = cameraViewMatrix.mul(vec4(p.xyz, 1)).xyz, c1 = cameraViewMatrix.mul(vec4(p.xyz.sub(v.xyz.mul(0.025)), 1)).xyz, r = mix(0.014, 0.022, d.rnd).mul(smoothstep(0.0, 0.05, p.w).mul(0.5).add(0.5)).mul(smoothstep(LIFE, LIFE - 0.25, p.w));
        const d2v = c1.xy.sub(c0.xy), lenv = length(d2v), dirv = select(lenv.greaterThan(1e-4), d2v.div(max(lenv, 1e-4)), vec2(0, 1)), perpv = vec2(dirv.y.negate(), dirv.x);
        const endv = positionGeometry.x.add(0.5), sidev = positionGeometry.y.mul(2.0), along = endv.mul(2).sub(1);
        const sm = new THREE.NodeMaterial();
        sm.vertexNode = cameraProjectionMatrix.mul(vec4(select(body, mix(c0, c1, endv).add(vec3(perpv.mul(sidev).mul(r).add(dirv.mul(along).mul(r)), 0)), vec3(0, 0, 9)), 1));
        // across the rope its face is round; its two ends are rounded off
        const half = lenv.mul(0.5).div(r), vUV = varying(vec2(sidev, max(abs(along).mul(half.add(1.0)).sub(half), 0.0))), vZ = varying(mix(c0.z, c1.z, endv).negate()), vR = varying(r);
        const vW = varying(max(d.aer, smoothstep(0.12, 0.7, d.fell.add(d.rnd.mul(0.2)))).clamp(0, 1));
        sm.fragmentNode = Fn(() => { const d2 = dot(vUV, vUV); Discard(d2.greaterThan(1.0)); return vec4(vZ.sub(vR.mul(sqrt(float(1).sub(d2)))), vW, 1, 1); })();
        const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sm); m.count = N; m.frustumCulled = false; fluidScene.add(m);
      }
      // smoothing: a weighted mean over two rings of neighbours, counting only pixels that hold water
      const bm = new THREE.NodeMaterial();
      bm.fragmentNode = Fn(() => {
        const u0 = uv(), sumD = float(0).toVar(), sumW = float(0).toVar(), sumC = float(0).toVar(), wsum = float(0).toVar();
        const tap = (dx, dy, w) => { const t = texture(rtA.texture, u0.add(vec2(dx, dy).mul(texel))); sumD.addAssign(t.r.mul(t.b).mul(w)); sumW.addAssign(t.g.mul(t.b).mul(w)); sumC.addAssign(t.b.mul(w)); wsum.addAssign(w); };
        tap(0, 0, 1.0);
        for (let k = 0; k < 6; k++) { const a = k / 6 * 6.2832; tap(Math.cos(a) * 1.6, Math.sin(a) * 1.6, 0.8); }
        for (let k = 0; k < 8; k++) { const a = (k + 0.5) / 8 * 6.2832; tap(Math.cos(a) * 3.4, Math.sin(a) * 3.4, 0.45); }
        return vec4(sumD.div(max(sumC, 1e-4)), sumW.div(max(sumC, 1e-4)), sumC.div(wsum), 1);
      })();
      const blur = new THREE.QuadMesh(bm);
      // the skin, drawn in the garden itself on the inside of a box round the fall (so it is there from any side, and from within)
      const cm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.BackSide });
      const at = (dx, dy) => texture(rtB.texture, screenUV.add(vec2(dx, dy).mul(texel)));
      const here = at(0, 0), vDepth = here.r;
      cm.colorNode = Fn(() => {
        const cov = here.b; Discard(cov.lessThan(0.06));
        // where the surface is, in the eye's own space, here and one pixel to each side
        const eyeAt = (dx, dy, f) => { const ndc = screenUV.add(vec2(dx, dy).mul(texel)).mul(2).sub(1), ray = cameraProjectionMatrixInverse.mul(vec4(ndc.x, ndc.y.negate(), 1, 1)), d = select(f.b.greaterThan(0.06), f.r, vDepth); return ray.xyz.div(ray.z.negate()).mul(d); };
        const pc = eyeAt(0, 0, here), px = eyeAt(1, 0, at(1, 0)).sub(eyeAt(-1, 0, at(-1, 0))), py = eyeAt(0, 1, at(0, 1)).sub(eyeAt(0, -1, at(0, -1)));
        const ne = normalize(cross(py, px)).toVar(); ne.assign(select(ne.z.lessThan(0.0), ne.negate(), ne));
        const white = here.g, wp = cameraWorldMatrix.mul(vec4(pc, 1)).xyz;
        // broken water is rough: its skin is grainy, not glass
        const grain = vec3(mx_noise_float(wp.mul(vec3(140.0, 60.0, 140.0)).add(vec3(0, look.t.mul(9.0), 0))), mx_noise_float(wp.mul(vec3(140.0, 60.0, 140.0)).add(vec3(7.0, look.t.mul(9.0), 3.0))), 0).mul(white.mul(0.5));
        const n = normalize(cameraWorldMatrix.mul(vec4(normalize(ne.add(grain)), 0)).xyz), view = normalize(wp.sub(cameraPosition));
        const fres = pow(float(1).sub(max(dot(view.negate(), n), 0.0)), 5.0).mul(0.9).add(0.04);
        const r = reflect(view, n).toVar(); r.y.assign(abs(r.y));
        const sunlit = shade(wp).mul(float(1).sub(look.night)).mul(day());
        const amb = look.ambSky.mul(look.ambI), sun = look.sunCol.mul(look.sunI).mul(sunlit);
        const behind = viewportSharedTexture(screenUV.add(ne.xy.mul(0.035).mul(float(1).sub(white)))).rgb;
        const glint = pow(max(dot(reflect(view, n), look.sunDir), 0.0), 180.0).mul(4.0).mul(look.sunI).mul(sunlit);
        const clear = mix(behind.mul(vec3(0.86, 0.94, 0.93)), skyColor(r), fres);
        const body = vec3(0.90, 0.94, 0.97).mul(amb.mul(0.50).add(sun.mul(0.24).mul(max(dot(n, look.sunDir), 0.0).mul(0.6).add(0.4))));
        const col = mix(clear, body, white.mul(0.7)).add(look.sunCol.mul(glint));
        return vec4(atmosphere(col, wp), smoothstep(0.06, 0.6, cov).mul(mix(0.92, 0.85, white)));       // (thin at its ragged edges: no hard rim)
      })();
      cm.depthNode = viewZToPerspectiveDepth(vDepth.negate(), cameraNear, cameraFar);
      const cx = (s0 + s1) / 2, ct = (t0 + t1) / 2, bw = new THREE.Vector3(F.lip[0] + F.dir[0] * cx - F.dir[1] * ct, (y0 + y1) / 2, F.lip[2] + F.dir[1] * cx + F.dir[0] * ct);
      skin = new THREE.Mesh(new THREE.BoxGeometry(s1 - s0, y1 - y0, t1 - t0), cm); skin.position.copy(bw); skin.rotation.y = -Math.atan2(F.dir[1], F.dir[0]);
      skin.frustumCulled = false; skin.renderOrder = 6.8; skin.layers.set(1); scene.add(skin);
      const size = new THREE.Vector2(), keep = new THREE.Color();
      drawSurface = () => {
        if (!skin.visible) return;
        renderer.getDrawingBufferSize(size); const w = Math.max(4, Math.ceil(size.x / 2)), h = Math.max(4, Math.ceil(size.y / 2));
        if (rtA.width !== w || rtA.height !== h) { rtA.setSize(w, h); rtB.setSize(w, h); texel.value.set(1 / w, 1 / h); }
        const prev = renderer.getRenderTarget(), alpha = renderer.getClearAlpha(); renderer.getClearColor(keep);
        renderer.setClearColor(0x000000, 0); renderer.setRenderTarget(rtA); renderer.render(fluidScene, opt.camera);
        renderer.setRenderTarget(rtB); blur.render(renderer);
        renderer.setRenderTarget(prev); renderer.setClearColor(keep, alpha);
      };
    }

    // ---- the tongue: the glassy sheet that rounds the lip, before it breaks. The stone shows through it, bent; the sky lies on it.
    const tp = packs.fall_tongue;
    if (tp) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(tp.P, 3)); g.setAttribute('aAux', new THREE.BufferAttribute(tp.aux, 4)); g.setIndex(new THREE.BufferAttribute(tp.idx, 1));
      g.computeVertexNormals(); g.computeBoundingSphere();
      const TAU = tp.meta.seconds ?? 0.13; let c0 = 1e9, c1 = -1e9; for (let i = 1; i < tp.aux.length; i += 4) { c0 = Math.min(c0, tp.aux[i]); c1 = Math.max(c1, tp.aux[i]); }
      const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
      const aux = attribute('aAux', 'vec4'), tauV = varying(aux.x), crossV = varying(aux.y), shareV = varying(aux.z), nrmV = varying(attribute('normal', 'vec3'));
      m.colorNode = Fn(() => {
        const wp = positionWorld, fallen = tauV.div(TAU), born = tauV.sub(look.t);
        const rip = vec2(mx_noise_float(vec3(crossV.mul(46.0), born.mul(6.0), 1.0)), mx_noise_float(vec3(crossV.mul(46.0), born.mul(6.0), 7.0))).add(vec2(mx_noise_float(vec3(crossV.mul(13.0), born.mul(2.4), 4.0)), 0).mul(0.8));
        const view = normalize(wp.sub(cameraPosition)), n = normalize(normalize(nrmV).add(vec3(rip.x, 0, rip.y).mul(0.35)));
        const fres = pow(float(1).sub(abs(dot(view, n))), 4.0).mul(0.8).add(0.05);
        const r = reflect(view, n).toVar(); r.y.assign(abs(r.y));
        const sunlit = shade(wp).mul(float(1).sub(look.night)).mul(day());
        const below = viewportSharedTexture(screenUV.add(n.xz.mul(0.012))).rgb;
        const glint = pow(max(dot(reflect(view, n), look.sunDir), 0.0), 260.0).mul(5.0).mul(look.sunI).mul(sunlit);
        const threads = smoothstep(0.35, 0.8, mx_noise_float(vec3(crossV.mul(70.0), born.mul(9.0), 2.0)).mul(0.5).add(0.5).add(fallen.mul(0.45)).sub(0.25));
        const white = threads.mul(smoothstep(0.25, 1.0, fallen));
        const lit = look.ambSky.mul(look.ambI).mul(0.5).add(look.sunCol.mul(look.sunI).mul(sunlit).mul(0.3));
        const col = mix(mix(below.mul(vec3(0.86, 0.93, 0.92)), skyColor(r), fres), vec3(0.90, 0.94, 0.97).mul(lit), white.mul(0.7)).add(look.sunCol.mul(glint));
        const sides = smoothstep(0.0, 0.03, crossV.sub(c0)).mul(smoothstep(0.0, 0.03, float(c1).sub(crossV)));
        const alpha = sides.mul(smoothstep(0.04, 0.4, shareV.mul(uFlow))).mul(float(1).sub(smoothstep(0.55, 1.0, fallen.add(threads.mul(0.25)))));
        return vec4(atmosphere(col, wp), alpha);
      })();
      tongue = new THREE.Mesh(g, m); tongue.renderOrder = 6.5; tongue.frustumCulled = false; tongue.layers.set(1); scene.add(tongue);
    }

    // ---- mist: where the water strikes (the pool, and the stone it breaks on) the finest of it hangs in the air, rises and drifts off on the wind
    const sites = [F.foot ?? [F.lip[0], F.pool_level, F.lip[2]]], br = meta.layout?.fall_stones?.breaker, top = meta.stones?.rocks?.find(r => br && Math.abs(r.x - br[0]) < 0.01 && Math.abs(r.z - br[1]) < 0.01)?.top;
    if (br && top) sites.push([br[0] + F.dir[0] * 0.12, top + 0.02, br[1] + F.dir[1] * 0.12]);
    const NM = 150, sm = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
    const id = float(instanceIndex), h1 = hash(id.add(3.1)), h2 = hash(id.add(9.7)), h3 = hash(id.add(17.3)), atStone = sites.length > 1 ? h3.greaterThan(0.72) : h3.greaterThan(2.0);
    const site = select(atStone, vec3(...(sites[1] ?? sites[0])), vec3(...sites[0]));
    // (two kinds of puff: small quick ones thrown up where the water strikes, and a few wide slow ones that hang over the pool and drift off downwind)
    const veil = sites.length ? select(id.greaterThan(NM - 46.5), float(1), float(0)) : float(0);
    const life = look.t.mul(mix(mix(0.34, 0.6, h1), mix(0.12, 0.2, h1), veil)).add(h2.mul(11.0)).fract(), ang = h2.mul(6.2832).add(id);
    const out = vec3(cos(ang), 0, sin(ang)).mul(mix(0.04, 0.3, h1).add(life.mul(mix(0.22, 0.6, veil))));
    const centre = mix(site, vec3(...sites[0]), veil).add(out).add(vec3(0, life.mul(mix(mix(0.12, 0.42, h3), mix(0.25, 0.6, h3), veil)).add(0.04), 0)).add(vec3(look.windDir.x, 0, look.windDir.y).mul(life.mul(life).mul(look.wind).mul(mix(0.9, 1.8, veil))));
    sm.positionNode = centre; sm.scaleNode = mix(mix(0.14, 0.5, life), mix(0.45, 1.25, life), veil).mul(mix(0.8, 1.25, h3));
    const vVeil = varying(veil);
    const vC = varying(centre), vLife = varying(life);
    sm.colorNode = Fn(() => {
      const d = length(uv().sub(0.5)).mul(2.0), sunlit = shade(vC).mul(float(1).sub(look.night)).mul(day());
      const view = normalize(vC.sub(cameraPosition)), fwd = pow(max(dot(view, look.sunDir), 0.0), 3.0);      // looking toward the sun, mist glows
      const col = look.ambSky.mul(look.ambI).mul(0.75).add(look.sunCol.mul(look.sunI).mul(sunlit).mul(fwd.mul(1.4).add(0.3)));
      const sceneZ = perspectiveDepthToViewZ(viewportDepthTexture(screenUV).r, cameraNear, cameraFar), soft = smoothstep(0.0, 0.22, positionView.z.sub(sceneZ));      // no hard line where a puff meets a stone
      const a = smoothstep(1.0, 0.0, d).mul(sin(vLife.mul(3.14159))).mul(mix(0.055, 0.026, vVeil)).mul(soft).mul(smoothstep(0.25, 0.9, length(vC.sub(cameraPosition)))).mul(clamp(uFlow, 0.3, 1.6));
      return vec4(atmosphere(col, vC), a);
    })();
    mist = new THREE.Sprite(sm); mist.count = NM; mist.frustumCulled = false; mist.renderOrder = 8; mist.layers.set(1); scene.add(mist);

    // ---- winter: icicles under the lip, longest beside the water that feeds them (none where the full tongue runs). Baked by
    // Daedala's icicles op (icicles.bin: tapered, rippled, closed meshes; each vertex knows where its icicle hangs from and how
    // far down it is, so the season grows them toward their roots); without the pack, the page's own cones.
    const ip = packs.icicles;
    if (ip) {
      const g = new THREE.BufferGeometry(), aux = ip.aux;
      g.setAttribute('position', new THREE.BufferAttribute(ip.P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(ip.N, 4, true));
      g.setAttribute('aRoot', new THREE.BufferAttribute(aux, 4)); g.setIndex(new THREE.BufferAttribute(ip.idx, 1)); g.computeBoundingSphere();
      const im = new THREE.MeshStandardNodeMaterial({ roughness: 0.08, metalness: 0, transparent: true, opacity: 0.86 }); im.colorNode = vec3(0.80, 0.88, 0.94);
      const grow = uniform(1), r4 = attribute('aRoot', 'vec4'), root = r4.xyz, rs = grow.mul(0.6).add(0.4);
      im.positionNode = root.add(positionLocal.sub(root).mul(vec3(rs, grow, rs)));       // grown toward where it hangs from
      const m = new THREE.Mesh(g, im); m.frustumCulled = false; m.layers.set(1); m.visible = false; scene.add(m);
      icicles = { mesh: m, count: ip.meta.count ?? 0, grow, get visible() { return m.visible; }, set visible(v) { m.visible = v; } };
    } else {
      const lipY = t => { for (let y = y1 - 0.05; y > F.pool_level; y -= 0.005) if (sdfAt((meta.layout?.fall_work?.face ?? 0.03) - 0.02, t, y) < 0) return y; return null; };
      const flowAt = t => { let f = 0; for (let i = 0; i < NE; i++) if (Math.abs(A[7 * i + 2] - t) < 0.03) f = Math.max(f, A[7 * i + 5]); return f; };
      const ice = []; let rs = 7; const rand = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
      for (let t = t0 + 0.4; t < t1 - 0.4; t += 0.02 + rand() * 0.03) {
        const y = lipY(t), q = flowAt(t); if (y === null || y < F.lip[1] - 0.25 || q > 0.012) continue;
        const near = Math.max(flowAt(t - 0.05), flowAt(t + 0.05), flowAt(t - 0.1) * 0.6, flowAt(t + 0.1) * 0.6), len = (0.05 + rand() * 0.12) * (near > 0.004 ? 2.2 : 1) * (0.6 + rand() * 0.8);
        const sF = (meta.layout?.fall_work?.face ?? 0.03) + 0.004 - rand() * 0.02; ice.push([F.lip[0] + F.dir[0] * sF - F.dir[1] * t, y - 0.012, F.lip[2] + F.dir[1] * sF + F.dir[0] * t, len, 0.008 + len * 0.045]);
      }
      if (ice.length) {
        const cone = new THREE.ConeGeometry(1, 1, 6, 1, true); cone.rotateX(Math.PI); cone.translate(0, -0.5, 0);      // hanging: its base at the origin, its point below
        const im = new THREE.MeshStandardNodeMaterial({ roughness: 0.08, metalness: 0, transparent: true, opacity: 0.86 }); im.colorNode = vec3(0.80, 0.88, 0.94);
        const inst = new THREE.InstancedMesh(cone, im, ice.length), m4 = new THREE.Matrix4();
        ice.forEach(([x, y, z, len, r], k) => { inst.setMatrixAt(k, m4.makeScale(r, len, r).setPosition(x, y, z)); });
        inst.userData.ice = ice; inst.frustumCulled = false; inst.layers.set(1); inst.visible = false; scene.add(inst);
        icicles = inst;
      }
    }
  }


  let seed = 1, tick = 0, wetDt = 0;
  function advance(dt, t) {
    uDt.value = dt; uT.value = t; uSeed.value = seed = (seed * 1664525 + 1013904223) >>> 0 & 0xfffff;
    uRate.value = Math.min(1, N / T * dt / TRIES);                       // every slot of the pool may leave once in T
    if (mode === 'liquid' && lq) { lq.step(dt); renderer.compute(lq.touch); } else { emit(); sim.step(dt); }
    ripples.step(dt);
    wetDt += dt; if ((tick++ & 1) === 0) { wet.step(wetDt); wetDt = 0; }       // wetness changes slowly: every other frame is plenty (touches are counted in between)
  }
  let warmed = false, waited = 0;
  // Out of sight, the fall is neither advanced nor drawn: it costs a millisecond and more a frame, and from most of the garden it
  // cannot be seen. It stops as it is and goes on from there when the camera turns back (the water in the air is still in the air).
  const ball = new THREE.Sphere(new THREE.Vector3(F.lip[0] + F.dir[0] * (s0 + s1) / 2 - F.dir[1] * (t0 + t1) / 2, (y0 + y1) / 2, F.lip[2] + F.dir[1] * (s0 + s1) / 2 + F.dir[0] * (t0 + t1) / 2),
    Math.hypot(s1 - s0, t1 - t0, y1 - y0) / 2 + 0.7), frustum = new THREE.Frustum(), pv = new THREE.Matrix4();
  let seen = true, mode = 'live';      // 'live': the particles; 'solved': the bake's liquid solve played back; 'liquid': the liquid solved here
  const inView = () => { const c = opt.camera; if (!c || opt.always) return true; c.updateMatrixWorld(); frustum.setFromProjectionMatrix(pv.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse), c.coordinateSystem, c.reversedDepth); return frustum.intersectsSphere(ball); };
  const show = () => { if (mesh) mesh.visible = seen && mode === 'live'; if (skin) skin.visible = seen && mode === 'live'; if (solved) solved.visible = seen && mode === 'solved'; if (lq?.mesh) lq.mesh.visible = seen && mode === 'liquid';
    if (tongue) tongue.visible = seen; if (mist) mist.visible = seen; };

  // ---------------------------------------------------------------- the live stream's own brink (useStream)
  // The stream is solved live (stream.js, daedala/solvers/swe): its spill (the cells where its water pours over the lip stone,
  // and how much) is read back every second and becomes the lip the particles leave from, so a wave a hand sends down the
  // stream, or the spring rising with the rain, reaches the fall as it reaches the lip. Until the first reading, the baked lip.
  let spill = null, spillDrop = 0.2, lastSpill = -1e9, busy = false;
  /** Throw the fall from a live shallow-water solver's brink (its spill()), read every `every` seconds while the fall is seen. */
  function useStream(swe, { drop = 0.2, every = 1 } = {}) {
    if (!swe?.spill) return false;
    spill = swe.spill({ drop, depth: 0.002, brink: 'critical' });      // (the free overfall's brink: a shallow solve over-speeds the sheet over the worn lip) spillDrop = drop; spill.every = every; return true;
  }
  async function readSpill() {
    busy = true;
    try {
      spill.update(); const { points } = await spill.read();
      const mine = points.map(q => ({ q, f: frameOf(q.x, q.z) })).filter(({ q, f }) => f[0] > -0.45 && f[0] < 0.45 && f[1] > t0 + 0.05 && f[1] < t1 - 0.05 && q.y > F.lip[1] - 0.25 && q.drop > spillDrop)
        .sort((a, b) => a.f[1] - b.f[1]);
      if (mine.length >= 3) {
        const P = new Float32Array(mine.length * 3), aux = new Float32Array(mine.length * 7);
        mine.forEach(({ q, f }, k) => {
          let d = [q.dir[0] * 0.5 + F.dir[0] * 0.5, q.dir[1] * 0.5 + F.dir[1] * 0.5]; const l = Math.hypot(d[0], d[1]) || 1; d = [d[0] / l, d[1] / l];      // (half its own way, half the fall's)
          P.set([q.x, q.y, q.z], 3 * k); aux.set([d[0], d[1], f[1], Math.max(q.speed, 1.25 * Math.sqrt(G * q.depth)), q.depth, q.q, q.y - q.depth], 7 * k);       // (at the brink the water runs at least critically fast)
        });
        const total = setLip(P, aux); lq?.liquid.setLip(lipStrands(F, P, aux));
        uLive.value = Math.min(1, total / Math.max(lipFlow0, 1e-9) / FLOW_MAX);      // the same share of the pool as the baked lip at a flow of 1, in proportion
        state.live = { emitters: mine.length, litres: total * CELL * 1000 };
      }
    } finally { busy = false; }
  }
  const state = { live: null };

  /** Every frame. env: { wind: [x, z] metres a second, flow: 0..1.9 } */
  function update(dt, t, env = {}) {
    if (!warmed) { warmed = true; for (let k = 90; k > 0; k--) advance(1 / 60, t - k / 60); }       // so the fall is already falling in the first frame
    if (!mesh && (opt.shadow === false || !opt.sun || opt.sun.shadow?.map?.depthTexture || ++waited > 3)) { build(); if (opt.liquid ?? /[?&]fall=liquid\b/.test(globalThis.location?.search ?? '')) showLiquid(true); }
    if (env.flow !== undefined) uFlow.value = env.flow;
    if (env.wind) uWind.value.set(env.wind[0], 0, env.wind[1]);
    const g = Math.round(Math.min(1, Math.max(0, (season.snow.value - 0.35) / 0.5)) * 50) / 50;      // icicles lengthen as winter comes on and drip away as it goes
    if (icicles && g !== grown) {
      grown = g; icicles.visible = g > 0;
      if (icicles.grow) icicles.grow.value = g;
      else { const m4 = new THREE.Matrix4(); icicles.userData.ice.forEach(([x, y, z, len, r], k) => icicles.setMatrixAt(k, m4.makeScale(r * (0.4 + 0.6 * g), len * g, r * (0.4 + 0.6 * g)).setPosition(x, y, z))); icicles.instanceMatrix.needsUpdate = true; }
    }
    for (let k = 0; k < 3; k++) if (held[k] > 0 && (held[k] -= dt) <= 0) parts.array[k].set(0, -99, 0, 0.1);
    seen = inView(); show();
    if (spill && seen && !busy && t - lastSpill > spill.every) { lastSpill = t; readSpill(); }
    if (dt > 0 && seen) advance(Math.min(dt, 1 / 30), t);
    if (seen) drawSurface?.();
  }

  // ---------------------------------------------------------------- a recorded solve of the same fall (meta.fall_solved, when there is one)
  // For each slot and frame, a place in the fall's frame and two flags (bit 0: a drop is here; bit 1: it is not the drop that
  // was in this slot a frame ago). The loop is drawn twice, half a loop apart, each copy fading out as the other fades in, so
  // the join never shows. Same drawing as the live fall.
  async function loadSolved(url, entry) {
    const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status);
    const u = new Uint16Array(await r.arrayBuffer()), K = entry.slots, NF = entry.frames, bx = entry.box, data = new Float32Array(K * NF * 4);
    for (let i = 0; i < K * NF; i++) { const o = 4 * i; data[o] = bx.s[0] + u[o] / 65535 * (bx.s[1] - bx.s[0]); data[o + 1] = bx.t[0] + u[o + 1] / 65535 * (bx.t[1] - bx.t[0]); data[o + 2] = bx.y[0] + u[o + 2] / 65535 * (bx.y[1] - bx.y[0]); data[o + 3] = u[o + 3]; }
    const BUF = instancedArray(data, 'vec4'), loop = NF / entry.fps;
    const slot = instanceIndex.mod(uint(K)), copy = float(instanceIndex.div(uint(K))), ph = look.t.div(loop).add(copy.mul(0.5)).fract(), ff = ph.mul(NF - 1), f0 = floor(ff), fr = ff.sub(f0);
    const A0 = BUF.element(uint(f0).mul(uint(K)).add(slot)), A1 = BUF.element(uint(f0).add(uint(1)).mul(uint(K)).add(slot));
    const on = A0.w.mod(2.0).greaterThan(0.5), same = A1.w.mod(2.0).greaterThan(0.5).and(floor(A1.w.div(2.0)).mod(2.0).lessThan(0.5));
    const vf = select(same, A1.xyz.sub(A0.xyz).mul(entry.fps), vec3(0.25, 0, -2.5)), pf = A0.xyz.add(vf.mul(fr.div(entry.fps)));      // in the fall's frame: s, t, y
    const world = f => vec3(Dn.x.mul(f.x).add(Sn.x.mul(f.y)), f.z, Dn.y.mul(f.x).add(Sn.y.mul(f.y)));
    const pos = world(pf).add(vec3(F.lip[0], 0, F.lip[2])), vel = world(vf), rnd = hash(slot.add(uint(31)));
    const fallen = float(F.lip[1]).sub(pf.z), spray = select(vf.z.greaterThan(0.2).or(length(vf.xy).greaterThan(1.6)), float(1), float(0));
    const mat = streaks({ pos, vel, alive: on, spray, rnd, strand: float(0.85), white: max(spray, smoothstep(0.03, 0.4, fallen.add(rnd.mul(0.14)))), show: float(1).sub(ph.mul(2).sub(1).abs()) });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat); m.count = 2 * K; m.frustumCulled = false; m.renderOrder = 7; m.layers.set(1); m.visible = false; scene.add(m);
    return m;
  }
  /** Show the recorded solve of the fall in place of the live one (or go back). Returns a promise of whether it is showing. */
  async function showSolved(on) {
    if (on && !solved && meta.fall_solved && opt.dir) { if (!streaks) build(); solved = await loadSolved(opt.dir + meta.fall_solved.file, meta.fall_solved); }
    mode = on && solved ? 'solved' : 'live'; uOver.value = mode === 'live' && opt.surface !== false && opt.camera ? 0.6 : 1.0; show();      // (the recorded solve is strokes alone: the surface is drawn from the live drops)
    return !!(on && solved);
  }

  // ---------------------------------------------------------------- the same fall solved as a liquid, live (fall-liquid.js)
  // Daedala's FLIP solver in the fall's frame at 3 cm (the bake's is 1.5 cm), its pool filled to the stream's level, fed from the
  // same lip as the particles (the live brink with useStream). Its drops above the pool are drawn as the particles are; where
  // they land they ring the pool's ripples, where they touch stone they wet it. Made the first time it is asked for, and run
  // for a second at once so the water has reached the pool by the next frame.
  let lq = null;
  function makeLiquidLive() {
    const liquid = makeFallLiquid(renderer, { F, sdf: fallSdf(opt.sdf, F), lip: lipStrands(F, lipP, A), pool: poolP.aux, region: { s: [-0.1, 1.15], t: [-0.65, 0.65], y: [1.05, 2.40] },
      dx: 0.03, pressure: 'multigrid', cycles: 3, maxSubsteps: 6, groups: 8, transfer: 'flip' });
    const L = liquid.sim, NP = L.NP, b = L.buffers;
    const toWorld = f => vec3(Dn.x.mul(f.x).add(Sn.x.mul(f.z)), f.y, Dn.y.mul(f.x).add(Sn.y.mul(f.z)));      // a vector of the fall's frame (s, y, t) in the world
    const touch = Fn(() => {
      const p4 = b.pos.element(instanceIndex), v4 = b.vel.element(instanceIndex);
      If(p4.w.greaterThan(0.5), () => {
        const wp = toWorld(p4.xyz).add(vec3(F.lip[0], 0, F.lip[2])), lvl = poolLevelAt(wp);
        If(lvl.greaterThan(-1e8).and(p4.y.lessThan(lvl)).and(p4.y.greaterThan(lvl.sub(0.05))).and(v4.y.lessThan(-0.8)), () => { ripples.hit(wp, 4); });      // landing in the pool
        If(stone.distance(wp).lessThan(0.025), () => { wet.touch(wp, 0.12); });
      });
    })().compute(NP);
    const p = b.pos.toAttribute(), v = b.vel.toAttribute(), f = p.xyz, vel = toWorld(v.xyz), rnd = hash(instanceIndex.add(uint(31)));
    const above = f.y.greaterThan(float(F.pool_level - 0.005)).and(f.x.greaterThan(s0)).and(f.x.lessThan(s1)).and(f.z.greaterThan(t0)).and(f.z.lessThan(t1));      // (the pool itself is the stream's surface)
    const spray = select(v.y.greaterThan(0.2).or(length(v.xz).greaterThan(1.6)), float(1), float(0)), fallen = float(F.lip[1]).sub(f.y);
    const mat = streaks({ pos: toWorld(f).add(vec3(F.lip[0], 0, F.lip[2])), vel, alive: p.w.greaterThan(0.5).and(above), spray, rnd, strand: float(0.85),
      white: max(spray, smoothstep(0.03, 0.4, fallen.add(rnd.mul(0.14)))), show: float(1) });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat); m.count = NP; m.frustumCulled = false; m.renderOrder = 7; m.layers.set(1); m.visible = false; scene.add(m);
    // (substeps: the fall reaches about 5.5 m/s at the pool, and a particle may cross one cell of 3 cm in a substep)
    const step = dt => liquid.step(dt, Math.min(6, Math.max(2, Math.ceil(5.5 * dt / 0.03))));
    for (let k = 0; k < 60; k++) step(1 / 60);
    return { liquid, mesh: m, touch, step };
  }
  /** Run the same fall as a liquid solved live in its place (or go back to the particles). Returns whether it is showing. */
  function showLiquid(on) {
    if (on && !lq) { if (!streaks) build(); lq = makeLiquidLive(); }
    mode = on ? 'liquid' : 'live'; uOver.value = mode === 'live' && opt.surface !== false && opt.camera ? 0.6 : 1.0; show();
    return on;
  }

  // ---------------------------------------------------------------- the same stonework and water, for questions asked on the CPU
  const sdfAt = (s, t, y) => {                                           // metres to the nearest stone or ground at a place in the fall's frame (nearest cell)
    const i = Math.floor((s - s0) / CELL), j = Math.floor((t - t0) / CELL), k = Math.floor((y - y0) / CELL);
    return i < 0 || j < 0 || k < 0 || i >= ns || j >= nt || k >= ny ? RANGE : (opt.sdf[4 * ((k * nt + j) * ns + i) + 3] / 127.5 - 1) * RANGE; };
  const frameOf = (x, z) => { const dx = x - F.lip[0], dz = z - F.lip[2]; return [dx * F.dir[0] + dz * F.dir[1], -dx * F.dir[1] + dz * F.dir[0]]; };
  /** The level of the water below the fall at (x, z), or 0 where there is none. */
  const levelAt = (x, z) => { const [s, t] = frameOf(x, z), i = Math.floor((s - s0) / CELL), j = Math.floor((t - t0) / CELL); return i < 0 || j < 0 || i >= ns || j >= nt ? 0 : poolLevel[j * ns + i]; };
  // the fall as the lip throws it (each strand's own curve, until it meets stone or water), for rays: a string of small spheres
  const beads = [];
  for (let i = 0; i < NE; i++) {      // (from the baked lip)
    const o = 7 * i, flow = A[o + 5]; if (flow < 0.004) continue;
    for (let tau = 0.02; tau < 0.6; tau += 0.03) {
      const x = lipE.P[3 * i] + A[o] * A[o + 3] * tau, y = lipE.P[3 * i + 1] - A[o + 4] * 0.5 - 0.5 * G * tau * tau, z = lipE.P[3 * i + 2] + A[o + 1] * A[o + 3] * tau, [s, t] = frameOf(x, z);
      if (sdfAt(s, t, y) < 0.01 || (levelAt(x, z) > 0 && y < levelAt(x, z))) break;
      beads.push(x, y, z);
    }
  }
  /** Where a ray first passes through the falling water: its distance along the ray, or Infinity. */
  function pick(o, d, tMax = 80) {
    let best = Infinity; const r2 = 0.045 * 0.045;
    for (let i = 0; i < beads.length; i += 3) {
      const px = beads[i] - o.x, py = beads[i + 1] - o.y, pz = beads[i + 2] - o.z, along = px * d.x + py * d.y + pz * d.z; if (along <= 0 || along > tMax || along > best + 0.05) continue;
      const off2 = px * px + py * py + pz * pz - along * along; if (off2 < r2) best = Math.min(best, along - Math.sqrt(r2 - off2));
    }
    return best;
  }
  // things in the water's way: three places at a time, each for a moment
  const held = [0, 0, 0];
  /** Something is in the water at (x, y, z), `radius` across, for `seconds`: the fall goes round it. Slot 0 and 1 are for moving things (set every frame), 2 for a touch. */
  function part(x, y, z, radius = 0.1, seconds = 0.6, slot = 2) { parts.array[slot].set(x, y, z, radius); held[slot] = seconds; }
  const inBox = (x, y, z) => { const [s, t] = frameOf(x, z); return s > s0 && s < s1 && t > t0 && t < t1 && y > y0 && y < y1; };
  /** What became of the water since the page loaded (counts of particles: left the lip, landed in the pool, left the box, ran
   *  out of time, burst on stone, thrown back up, struck a stone on its way down), and the particles themselves, read back from
   *  the GPU (P: xyz and age, -1 for an empty slot; V: velocity and kind 0 falling, 1 spray, 2 running off a stone). */
  async function readback() {
    const [r, st, w] = await Promise.all([sim.readback(), sim.readStats(), wet.readback()]);
    const P = new Float32Array(N * 4), V = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      const on = r.vel[i * 4 + 3] > 0;
      P[i * 4] = r.pos[i * 4]; P[i * 4 + 1] = r.pos[i * 4 + 1]; P[i * 4 + 2] = r.pos[i * 4 + 2]; P[i * 4 + 3] = on ? r.pos[i * 4 + 3] : -1;
      V[i * 4] = r.vel[i * 4]; V[i * 4 + 1] = r.vel[i * 4 + 1]; V[i * 4 + 2] = r.vel[i * 4 + 2]; V[i * 4 + 3] = r.kind[i];
    }
    const wetAtFrame = (s, t, y) => { const i = Math.floor((s - s0) / CELL), j = Math.floor((t - t0) / CELL), k = Math.floor((y - y0) / CELL); return i < 0 || j < 0 || k < 0 || i >= ns || j >= nt || k >= ny ? 0 : w.wet[(k * nt + j) * ns + i]; };
    return { P, V, counts: [st.emitted, st.landed, st.left, st.expired, st.burst, st.splashed, st.struck], wetAtFrame };
  }
  return { update, useStream, showSolved, showLiquid, get mode() { return mode; }, hasSolved: !!meta.fall_solved, get solved() { return mode === 'solved'; }, get liquid() { return lq?.liquid ?? null; }, get seen() { return seen; }, poolAt, poolLift, poolBubbles, wetAt, filmAt, sdfAt, frameOf, levelAt, pick, part, inBox, readback,
    box: B, lip: F.lip, dir: F.dir, poolLevel: F.pool_level, get emitters() { return NE; }, get icicles() { return icicles; }, flow: uFlow, parts, count: N, get live() { return state.live; },
    particles: sim, ripples, wet, buffers: sim.buffers, get mesh() { return mesh; }, get tongue() { return tongue; } };
}
