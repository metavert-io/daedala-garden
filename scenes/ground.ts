// What grows and lies on the garden's ground: fern clumps by the rocks and in the shade, dwarf bamboo along the fences, irises
// in the pond's shallows, tufts of hakone and mondo grass by the stones and paths, lily pads on the quiet water, and the leaves
// the maples (and petals the cherry) have dropped.
//
// About 1,370 fern fronds, 1,100 dwarf-bamboo shoots, 11,700 blades (135,000 points), 38 lily pads, 4,450 fallen maple
// leaves and 7,700 cherry petals.
//
//   npm run daedala -- test scenes/ground.ts
import { graph } from 'daedala';
import * as L from './layout.ts';
import { buildTerrain } from './terrain.ts';
import { buildTrees } from './trees.ts';

// kinds in the plan: blades 0 iris, 1 hakone grass, 2 mondo grass; 10 fern clump, 11 dwarf-bamboo patch, 20 lily pad
export function buildGround(g: any) {
  return g.once('ground', () => {
    const { terrain } = buildTerrain(g);
    const trees = buildTrees(g);
    const layout = { GARDEN: L.GARDEN, COURT: L.COURT, BEACH: L.BEACH, POND: L.POND, STREAM: L.STREAM, ROCKS: L.ROCKS.map(r => [r[0], r[1], r[2]]), AZALEAS: L.AZALEAS,
      TREES: [L.PINE, L.MAPLE_A, L.MAPLE_B, L.CHERRY].map(t => [t.x, t.z]), PATHS: [L.PATH_MAIN, L.PATH_FAR, L.PATH_BEACH],
      LILIES: [[-5.7, -2.9, 12, 0.85], [-6.0, 0.4, 9, 0.7], [-1.7, 1.5, 8, 0.6], [4.5, 1.5, 9, 0.65]], QUIET_BAYS: [15, 16, 17, 18, 0, 1, 9, 10] };
    // where small plants like to grow: weights for the lee of rocks, the fence line, tree shade, the stream banks and the paths;
    // each kind is scattered by trying random spots against its weight, never too near what is already there
    const plan = g.generate('ground_plan', [terrain], {
      params: layout, seed: 12,
      code: ({ input, params: p, randf }) => {
        let ctr = 0; const rnd = () => randf(ctr++ + 0.5), uni = (a, b) => a + (b - a) * rnd();
        const shore = (x, z) => input(1).sample('shore', x, z), G = p.GARDEN, C = p.COURT;
        const free = (x, z, minShore = 0.35) => shore(x, z) >= minShore && !(C.xmin - 0.3 < x && x < C.xmax + 0.3 && C.zmin - 0.3 < z && z < C.zmax + 0.3)
          && G.xmin + 0.5 < x && x < G.xmax - 0.5 && G.zmin + 0.5 < z && z < G.zmax - 1.2;
        const segDist = (x, z, pts) => { let d = 1e9; for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1], ax = a[0], az = a[a.length - 1], ex = b[0] - ax, ez = b[b.length - 1] - az, t = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez + 1e-9))); d = Math.min(d, Math.hypot(x - ax - ex * t, z - az - ez * t)); } return d; };
        const band = (d, lo, hi) => d < lo ? 1 : Math.max(0, 1 - (d - lo) / (hi - lo));
        const pathD = (x, z) => Math.min(...p.PATHS.map(q => segDist(x, z, q)));
        const rockW = (x, z) => Math.max(...p.ROCKS.map(r => band(Math.hypot(x - r[0], z - r[1]) - r[2] * 0.5, 0.3, 0.9)));
        const fenceW = (x, z) => band(Math.min(x - G.xmin, G.xmax - x, z - G.zmin), 0.9, 2.2);
        const shadeW = (x, z) => Math.max(...p.TREES.map(t => band(Math.hypot(x - t[0], z - t[1]), 1.4, 3.2)));
        const streamW = (x, z) => band(Math.abs(segDist(x, z, p.STREAM) - 0.95), 0.3, 0.8);
        const taken = [...p.ROCKS.map(r => [r[0], r[1]]), ...p.AZALEAS.map(a => [a[0], a[1]]), ...p.TREES];
        const scatter = (n, weight, minD, minShore = 0.3, offPath = 0.55, tries = 9000) => {
          const out = [];
          for (let k = 0; k < tries && out.length < n; k++) {
            const x = uni(G.xmin + 0.6, G.xmax - 0.6), z = uni(G.zmin + 0.6, G.zmax - 0.9);
            if (!free(x, z, minShore) || pathD(x, z) < offPath || rnd() > weight(x, z)) continue;
            if (taken.some(([a, b]) => (x - a) ** 2 + (z - b) ** 2 < minD * minD) || out.some(([a, b]) => (x - a) ** 2 + (z - b) ** 2 < minD * minD)) continue;
            out.push([x, z]);
          }
          taken.push(...out); return out;
        };
        const P = [], kind = [], scale = [], yaw = [], flower = [];
        const put = (x, z, k, s, y = 0, f = 0) => { P.push(x, 0, z); kind.push(k); scale.push(s); yaw.push(y); flower.push(f); };
        for (const [x, z] of scatter(150, (x, z) => Math.min(1, 0.95 * rockW(x, z) + 0.75 * fenceW(x, z) + 0.6 * shadeW(x, z) + streamW(x, z) + 0.02), 0.5)) put(x, z, 10, uni(0.8, 1.3));
        for (const [x, z] of scatter(95, (x, z) => Math.min(1, 1.1 * fenceW(x, z) + 0.25 * shadeW(x, z)), 0.5)) put(x, z, 11, uni(0.85, 1.35));
        // irises stand in the shallows all round the pond, thickest in the quiet bays
        const pond = p.POND;
        for (let i = 0; i < pond.length; i++) {
          const a = pond[i], b = pond[(i + 1) % pond.length], m = p.QUIET_BAYS.includes(i) ? 4 : 2;
          for (let j = 0; j < m; j++) {
            const t = rnd(), x = a[0] + (b[0] - a[0]) * t + uni(-0.2, 0.2), z = a[1] + (b[1] - a[1]) * t + uni(-0.2, 0.2), sd = shore(x, z);
            if (sd > -0.45 && sd < 0.2 && Math.hypot(x - p.BEACH.x, z - p.BEACH.z) > p.BEACH.r * 0.8 && !(Math.abs(x - 1) < 1.1 && Math.abs(z) < 2.6)) put(x, z, 0, uni(0.8, 1.25));
          }
        }
        // mondo grass edges the stepping stones
        for (const pts of p.PATHS) for (let i = 0; i < pts.length - 1; i++) {
          const d = [pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]], l = Math.hypot(d[0], d[1]), nr = [-d[1] / l, d[0] / l];
          for (let t = 0; t < 1 - 1e-9; t += 0.16) for (const sg of [-1, 1]) {
            if (rnd() >= 0.7) continue;
            const o = uni(0.5, 0.8), x = pts[i][0] + d[0] * t + nr[0] * sg * o, z = pts[i][1] + d[1] * t + nr[1] * sg * o;
            if (free(x, z, 0.3)) put(x, z, 2, uni(0.8, 1.3));
          }
        }
        for (const [x, z] of scatter(90, (x, z) => Math.min(1, 0.9 * rockW(x, z) + 0.2 * band(pathD(x, z), 0.8, 1.6) + 0.05), 0.4)) put(x, z, 1, uni(0.8, 1.35));   // hakone grass round the stones
        for (const [x, z] of scatter(140, (x, z) => 0.5 * shadeW(x, z) + 0.5 * fenceW(x, z) + 0.6 * rockW(x, z) + 0.06, 0.32, 0.3, 0.4)) put(x, z, 2, uni(0.9, 1.5));   // drifts of mondo grass
        // lily pads on the quiet water, never overlapping
        const pads = [];
        for (const [cx, cz, n, r] of p.LILIES) {
          for (let got = 0, tries = 0; got < n && tries < 400; tries++) {
            const a = uni(0, 6.283), rr = r * Math.sqrt(rnd()), x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr, sc = uni(0.75, 1.5);
            if (shore(x, z) > -0.3 || pads.some(q => (x - q[0]) ** 2 + (z - q[1]) ** 2 < (0.115 * (sc + q[2])) ** 2)) continue;
            pads.push([x, z, sc]); put(x, z, 20, sc, uni(0, 360), rnd() < 0.14 ? 1 : 0); got++;
          }
        }
        return { P, attribs: { kind, scale, yaw, flower } };
      },
    });
    const pick = (name, sel) => g.blast(name, plan, { select: sel, keep: true });
    // sprays (cards) shared by the ferns and the dwarf bamboo
    const sprayAttribs = (o) => ({ axis: { type: 'f32x3', data: o.axis }, N: { type: 'f32x3', data: o.N }, hull: { type: 'f32x3', data: o.hull }, size: o.size, variant: o.variant, tint: o.tint, path: o.path, height: o.height, depth: o.depth });
    // a fern clump: fronds leave the crown in a ring, rise, then arch over under their own weight
    const ferns = g.generate('fern_fronds', [pick('fern_clumps', 'kind == 10'), terrain], {
      params: { frondsMin: 7, frondsMax: 12, lengthMin: 0.38, lengthMax: 0.62 },
      code: ({ input, params: p, randf, lerp }) => {
        const c = input(1), sc = c.attr('scale'), o = { P: [], axis: [], N: [], hull: [], size: [], variant: [], tint: [], path: [], height: [], depth: [] };
        for (let i = 0; i < c.n; i++) {
          const r = k => randf(i * 211 + k), x = c.P[i * 3], z = c.P[i * 3 + 2], ground = input(2).sample('height', x, z), n = Math.floor(lerp(p.frondsMin, p.frondsMax, r(1))), a0 = r(2) * 6.2832;
          for (let k = 0; k < n; k++) {
            const q = j => randf(i * 211 + k * 13 + j + 100);
            const a = a0 + 6.2832 * (k + q(3) * 0.7) / n, rise = lerp(38, 72, q(5)) * Math.PI / 180, ox = Math.cos(a), oz = Math.sin(a);
            const ax = [ox * Math.cos(rise), Math.sin(rise), oz * Math.cos(rise)], nr = [-ox * Math.sin(rise), Math.cos(rise), -oz * Math.sin(rise)], hl = Math.hypot(nr[0], nr[1] + 0.5, nr[2]);
            o.P.push(x + ox * 0.02, ground + 0.01, z + oz * 0.02); o.axis.push(...ax); o.N.push(...nr); o.hull.push(nr[0] / hl, (nr[1] + 0.5) / hl, nr[2] / hl);
            o.size.push(sc[i] * lerp(p.lengthMin, p.lengthMax, q(7))); o.variant.push(Math.floor(q(9) * 4)); o.tint.push(q(11)); o.path.push(1.2); o.height.push(0.1); o.depth.push(0.3);
          }
        }
        return { P: o.P, attribs: sprayAttribs(o) };
      },
    });
    // dwarf bamboo (kumazasa): a low thicket of leafy shoots leaning out from the middle of each patch
    const sasa = g.generate('dwarf_bamboo', [pick('dwarf_bamboo_patches', 'kind == 11'), terrain], {
      code: ({ input, randf, lerp }) => {
        const c = input(1), sc = c.attr('scale'), o = { P: [], axis: [], N: [], hull: [], size: [], variant: [], tint: [], path: [], height: [], depth: [] };
        const unit = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return v.map(x => x / l); };
        for (let i = 0; i < c.n; i++) {
          const x = c.P[i * 3], z = c.P[i * 3 + 2], ground = input(2).sample('height', x, z), n = Math.floor(lerp(9, 15, randf(i * 307 + 1)));
          for (let k = 0; k < n; k++) {
            const q = j => randf(i * 307 + k * 11 + j + 50);
            const a = 6.2832 * q(1), rr = 0.22 * sc[i] * Math.sqrt(q(2)), ox = Math.cos(a), oz = Math.sin(a), rise = lerp(40, 80, q(3)) * Math.PI / 180;
            const ax = [ox * Math.cos(rise), Math.sin(rise), oz * Math.cos(rise)];
            let nr = unit([-ox * Math.sin(rise) + (q(4) - 0.5) * 0.6, Math.cos(rise), -oz * Math.sin(rise) + (q(5) - 0.5) * 0.6]);
            const d = nr[0] * ax[0] + nr[1] * ax[1] + nr[2] * ax[2]; nr = unit(nr.map((v, j) => v - ax[j] * d));
            o.P.push(x + ox * rr, ground - 0.01, z + oz * rr); o.axis.push(...ax); o.N.push(...nr); o.hull.push(...unit([nr[0], nr[1] + 0.8, nr[2]]));
            o.size.push(sc[i] * lerp(0.30, 0.46, q(6))); o.variant.push(Math.floor(q(7) * 4)); o.tint.push(q(8)); o.path.push(1.4); o.height.push(0.15); o.depth.push(0.28);
          }
        }
        return { P: o.P, attribs: sprayAttribs(o) };
      },
    });
    // blades: the tufts the plan put down (iris, hakone grass, mondo grass)
    const tufts = pick('tuft_plan', 'kind < 5');
    // The blades (the page rebuilds them from their points and one record per blade): every tuft spreads its blades' roots
    // by its kind's rules (an iris's leaves stand in a fan, in one plane; hakone grass is combed one way; mondo grass is
    // low and dark; last year's leaves lie dead round the foot of every tuft), and Daedala's blades op makes the strips: iris
    // leaves sword-shaped and folded along the keel, hakone blades widest a third up and folded deeper, mondo grass flat strips.
    const roots = g.generate('blade_roots', [tufts, terrain], {
      code: ({ input, randf, lerp }) => {
        const c = input(1), kd = c.attr('kind'), sc = c.attr('scale');
        const arcF = a => { let s = 0; for (let i = 0; i <= 32; i++) s += Math.hypot(1 - 0.7 * a * i / 32, 1.4 * a * i / 32) * (i === 0 || i === 32 ? 1 : i % 2 ? 4 : 2); return s / 96; };   // blade length per unit height (as the blades op)
        const P = [], at = { dir: [], side: [], length: [], width: [], fold: [], arch: [], twist: [], twist0: [], kind: [], tint: [], dead: [], set: [] };
        for (let i = 0; i < c.n; i++) {
          const K = Math.round(kd[i]), s = sc[i], n = K === 0 ? 9 : K === 1 ? 38 : 26, nd = K === 0 ? 3 : K === 1 ? 5 : 2;
          const H = (K === 0 ? 0.62 : K === 1 ? 0.34 : 0.15) * s, W = K === 0 ? 0.026 : K === 1 ? 0.011 : 0.006;
          const x = c.P[i * 3], z = c.P[i * 3 + 2], ground = Math.max(input(2).sample('height', x, z), K === 0 ? -0.12 : -10), comb = randf(i + 1) * 6.2832;   // hakone grass leans one way, like combed hair
          for (let k = 0; k < n + nd; k++) {
            const dead = k >= n ? 1 : 0, q = j => randf(i * 4099 + k * 37 + j + 0.5), r1 = q(1), r2 = q(2), r3 = q(3), r4 = q(4), r5 = q(5), r6 = q(6);
            const a = K === 1 ? comb + (r1 - 0.5) * (dead ? 4.6 : 2.4) : r1 * 6.2832, out = [Math.cos(a), 0, Math.sin(a)];
            const h = H * (dead ? lerp(0.28, 0.58, r2) : lerp(0.6, 1.0, r2));
            const arch = dead ? lerp(1.7, 2.5, r3) : K === 0 ? lerp(0.03, 0.22, r3 * r3) : K === 1 ? lerp(0.75, 1.25, r3) : lerp(0.5, 1.1, r3);   // how far the tip travels out, in blade heights
            let side = [-out[2], 0, out[0]];
            if (K === 0 && !dead) { const v = side.map((sv, j) => sv * 0.3 + out[j] * (r4 > 0.5 ? 0.95 : -0.95)), l = Math.hypot(...v); side = v.map(sv => sv / l); }   // iris leaves lie in the fan's plane
            const off = K === 0 ? 0.02 : 0.045 * s, fan = K === 0 && !dead ? (k - n / 2) * 0.012 : 0;
            P.push(x + out[0] * off * r4 + side[0] * fan, ground - 0.01, z + out[2] * off * r4 + side[2] * fan);
            at.dir.push(...out); at.side.push(...side); at.length.push(h * arcF(arch)); at.arch.push(arch);
            at.width.push(2 * W * s * (dead ? 0.7 : lerp(0.72, 1.25, r5)));                     // every blade its own width
            at.fold.push(dead ? 0.12 : K === 0 ? lerp(0.10, 0.20, r6) : K === 1 ? lerp(0.25, 0.45, r6) : lerp(0.40, 0.60, r6));   // depth of the V in half-widths
            at.twist0.push((r6 - 0.5) * (K === 0 ? 0.3 : 0.8)); at.twist.push((r5 - 0.5) * (dead ? 6.0 : K === 0 ? 0.9 : 2.4));
            at.kind.push(K); at.tint.push(r2); at.dead.push(dead);
            at.set.push(dead ? (K === 0 ? 1 : 4) : K === 0 ? 0 : K === 1 ? 2 : 3);           // which blades node makes it
          }
        }
        return { P, attribs: { ...at, dir: { type: 'f32x3', data: at.dir }, side: { type: 'f32x3', data: at.side } } };
      },
    });
    // six kinds of strip: live iris (sword, folded, 6 rows), dead iris, live hakone (grass, folded), live mondo (flat), dead grass
    const strip = (name, sel, o) => g.blades(name, [g.blast(`${name}_roots`, roots, { select: sel, keep: true }), terrain], { floor: 0, clearance: 0.006, ...o });
    const blades = g.merge('blade_strips', [
      strip('iris_leaves', 'set == 0', { profile: 'sword', cols: 3, rows: 6 }),
      strip('iris_dead', 'set == 1', { profile: 'sword', cols: 2, rows: 4 }),
      strip('hakone_blades', 'set == 2', { profile: 'grass', cols: 3, rows: 5 }),
      strip('mondo_blades', 'set == 3', { profile: 'grass', cols: 2, rows: 5 }),
      strip('grass_dead', 'set == 4', { profile: 'grass', cols: 2, rows: 4 }),
    ]);
    // where the irises flower: on about six tufts in ten, one stalk or two among the leaves, a little taller than them
    const irisStalks = g.generate('iris_stalks', [tufts, terrain], {
      code: ({ input, randf, lerp }) => {
        const c = input(1), kd = c.attr('kind'), sc = c.attr('scale'), P = [], at = { yaw: [], stalk: [], lean: [], rank: [], tint: [], size: [] };
        for (let i = 0; i < c.n; i++) {
          if (Math.round(kd[i]) !== 0 || randf(i + 71.5) > 0.62) continue;
          const x = c.P[i * 3], z = c.P[i * 3 + 2], ground = Math.max(input(2).sample('height', x, z), -0.12), n = randf(i + 72.5) < 0.35 ? 2 : 1;
          for (let k = 0; k < n; k++) {
            const q = j => randf(i * 811 + k * 17 + j + 0.25), a = q(73) * 6.2832, r = 0.035 * sc[i] * q(74);
            P.push(x + Math.cos(a) * r, ground - 0.01, z + Math.sin(a) * r);
            at.stalk.push(0.62 * sc[i] * lerp(0.92, 1.18, q(75))); at.yaw.push(q(76) * 6.2832);
            const l = lerp(0.02, 0.10, q(77)); at.lean.push(Math.cos(a) * l, 0, Math.sin(a) * l);
            at.rank.push(q(78)); at.tint.push(q(79)); at.size.push(lerp(0.85, 1.15, q(80)));   // rank: early or late to open
          }
        }
        return { P, attribs: { ...at, lean: { type: 'f32x3', data: at.lean } } };
      },
    });
    const lilies = g.blast('lily_pads', plan, { select: 'kind == 20', keep: true });
    // leaves let go from the sprays and come to rest: on the moss, the stones' feet or the water; the cherry snows petals
    const fallen = (name, sprays, s) => g.generate(name, [sprays, terrain], {
      params: s,
      code: ({ input, params: p, randf, lerp, quat, detail }) => {
        const src = input(1), T = input(2), o = { P: [], orient: [], size: [], variant: [], tint: [], tree: [], onwater: [], shore: [] };
        for (let c = 0; c < p.copies; c++) for (let k = 0; k < src.n; k++) {
          const i = c * src.n + k, r = j => randf(i * 17 + j + p.seed * 1000);
          if (r(0) > p.fraction) continue;
          const x = src.P[k * 3] + (r(1) - 0.5) * p.drift * 2 + p.wind[0] * r(3), z = src.P[k * 3 + 2] + (r(2) - 0.5) * p.drift * 2 + p.wind[1] * r(3);
          const ground = T.sample('height', x, z), wet = ground < -0.01, e = 0.04;
          const gx = (T.sample('height', x + e, z) - T.sample('height', x - e, z)) / (2 * e), gz = (T.sample('height', x, z + e) - T.sample('height', x, z - e)) / (2 * e);
          let nr = wet ? [0, 1, 0] : [-gx + (r(4) - 0.5) * 0.7, 1, -gz + (r(5) - 0.5) * 0.7]; const l = Math.hypot(...nr); nr = nr.map(v => v / l);
          o.P.push(x, Math.max(ground, 0) + 0.012, z); o.orient.push(...quat.mul(quat.fromUp(nr[0], nr[1], nr[2]), quat.axis(0, 1, 0, r(6) * 6.2832)));
          o.size.push(lerp(p.sizeMin, p.sizeMax, r(7))); o.variant.push(Math.floor(r(8) * 4)); o.tint.push(r(9)); o.tree.push(p.tree); o.onwater.push(wet ? 1 : 0); o.shore.push(T.sample('shore', x, z));
        }
        detail.fallen = { sources: src.n * p.copies, expected: src.n * p.copies * p.fraction };   // the share of the sprays that let go
        const { P, orient, ...rest } = o;
        return { P, attribs: { orient: { type: 'f32x4', data: orient }, ...rest } };
      },
    });
    const dropA = fallen('maple_a_fallen', trees.a.sprays, { seed: 0, copies: 1, fraction: 0.2, drift: 0.55, wind: [0.5, 0.25], tree: 0, sizeMin: 0.055, sizeMax: 0.085 });
    const dropB = fallen('maple_b_fallen', trees.b.sprays, { seed: 7, copies: 1, fraction: 0.16, drift: 0.55, wind: [0.5, 0.25], tree: 1, sizeMin: 0.055, sizeMax: 0.085 });
    const leaves = g.merge('fallen_leaves', [dropA, dropB]);
    const petals = fallen('cherry_fallen', trees.c.sprays, { seed: 3, copies: 3, fraction: 0.2, drift: 1.1, wind: [1.6, 0.5], tree: 2, sizeMin: 0.02, sizeMax: 0.03 });
    return { plan, ferns, sasa, blades, irisStalks, lilies, leaves, drops: [dropA, dropB, petals], petals };
  });
}

export default graph('garden-ground', g => {
  const { plan, ferns, sasa, blades, irisStalks, lilies, leaves, drops, petals } = buildGround(g);
  g.output(ferns, sasa, blades, irisStalks, lilies, leaves, petals);
  // the tufts' blades and last year's dead leaves: 9 + 3 per iris tuft, 38 + 5 hakone, 26 + 2 mondo
  g.assert('iris_stalks_count', irisStalks, { expect: ['points > 20', 'points < 200'], values: ['points'] });
  // about 1,370 fern fronds, 1,100 dwarf-bamboo shoots, 4,450 fallen maple leaves
  g.assert('ferns_count', ferns, { expect: ['points > 1150', 'points < 1600'], values: ['points'] });
  g.assert('sasa_count', sasa, { expect: ['points > 950', 'points < 1250'], values: ['points'] });
  g.assert('blades_count', blades, { expect: ['points > 120000', 'points < 150000', 'mesh.degenerate == 0'], values: ['points', 'prims'] });   // rows x cols points per blade
  g.assert('lily_pads_on_water', lilies, { expect: ['points >= 30', 'points <= 38', 'point.P.max.y < 0.01'], values: ['points'] });
  // fallen leaves are a share of the trees' sprays
  for (const d of drops) g.assert(`${d.name}_share`, d, { expect: 'approx(points, detail.fallen.expected, 0.04)', values: ['points', 'detail.fallen'] });
  g.assert('leaves_count', leaves, { expect: 'approx(points, 4409, 0.05)', values: ['points', 'point.onwater.mean'] });
  g.assert('petals_count', petals, { expect: 'approx(points, 7845, 0.05)', values: ['points'] });
  g.assert('plan_kinds', plan, { expect: 'point.kind.max == 20', values: ['points'] });
});
