// The garden's Japanese maples (Acer palmatum) and its Yoshino cherry: a short leaning trunk forking low into sinuous limbs, grown by space
// colonisation into flat, layered tiers of foliage; bark tubes swept around the branch curves and roughened; leaf sprays in
// opposite pairs along the thin twigs, held nearly level the way a maple holds them.
//
// Each tree grows more sprays than it keeps and is thinned to a leaf budget (15,000 on maple A, 9,000 on maple B, 13,000 on
// the cherry); the pine carries about 12,000 tuft cards. Maple A's mean spray height is about 2.8 m.
//
//   npm run daedala -- test scenes/trees.ts
//   npm run daedala -- render scenes/trees.ts maple_a_wood --view persp
import { graph } from 'daedala';
import * as L from './layout.ts';
import { buildTerrain } from './terrain.ts';

// crown tiers: (along the lean, across it, height fraction, radius along, radius across, thickness), for a 4.4 m tree.
// 0, 1: the long limb that reaches out; 2 left; 3 right; 4, 5 the leader; 6 behind
const TIERS = [[0.9, 0.0, 0.42, 1.7, 1.5, 0.34], [2.3, 0.2, 0.52, 1.5, 1.25, 0.30], [0.5, 1.45, 0.60, 1.5, 1.35, 0.34],
  [0.6, -1.35, 0.66, 1.4, 1.3, 0.34], [1.4, 0.0, 0.76, 1.8, 1.6, 0.40], [0.3, 0.1, 0.90, 1.45, 1.35, 0.42], [-0.9, -0.2, 0.68, 1.1, 1.0, 0.30]];


// old wood is never a clean cylinder: slow swellings, a few burls, and ridged roots where the trunk meets the ground
export const gnarl = ({ n, P, N, pscale, height, noise, smooth, params: p }) => {
  for (let i = 0; i < n; i++) {
    const r = pscale[i];
    if (r < p.minRadius) continue;
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], w = smooth(p.minRadius, p.minRadius * 3, r), sc = p.freq / Math.max(r * 14, 0.4);
    const swell = noise(x * sc, y * sc, z * sc) - 0.5;
    const burl = Math.max(noise(x * p.freq * 2.7 + 31, y * p.freq * 2.7 + 31, z * p.freq * 2.7 + 31) - 0.62, 0) / 0.38;
    const foot = Math.exp(-Math.max(height[i], 0) / p.footHeight) * smooth(0.03, 0.06, r);
    const ridges = noise(x * 11, y * 1.6, z * 11) - 0.35;   // long in the grain: buttress ridges
    const push = r * w * (swell * p.swell + (burl ** 1.5) * p.burl + foot * Math.max(ridges, -0.1) * p.buttress), nl = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1;
    P[i * 3] += N[i * 3] / nl * push; P[i * 3 + 1] += N[i * 3 + 1] / nl * push; P[i * 3 + 2] += N[i * 3 + 2] / nl * push;
  }
};
// bark tubes around the branch curves: thick wood gets more sides (classes: [from radius, to radius, sides]), then gnarled
export function bark(g: any, name: string, curves: any, classes: number[][]) {
  const tubes = g.merge(`${name}_tubes`, classes.map(([lo, hi, sides]) => g.sweep(`${name}_tubes_${sides}`, g.blast(`${name}_radius_${sides}`, curves, { select: `radius < ${lo} || radius >= ${hi}`, class: 'prim' }), { divisions: sides, caps: false, seam: true })));
  return g.wrangle(`${name}_wood`, tubes, { reads: ['P', 'N', 'pscale', 'height'], writes: { P: 'f32x3' }, params: { minRadius: 0.012, freq: 6, swell: 0.30, burl: 0.5, buttress: 0.9, footHeight: 0.22 }, code: gnarl });
}

// how deep inside the crown each spray sits, and which way is out: the crown as a volume (a ball round the middle of every
// spray), its signed distance by an exact distance transform, smoothed; depth = distance in from the surface, hull = outward
export const canopyDepth = ({ n, P, axis, size, depth, hull, params: p }) => {
  const C = new Float64Array(n * 3), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { const v = P[i * 3 + c] + axis[i * 3 + c] * size[i] * 0.5; C[i * 3 + c] = v; lo[c] = Math.min(lo[c], v); hi[c] = Math.max(hi[c], v); }
  const h = p.voxel, pad = p.ball + 3 * h, o = lo.map(v => v - pad), dim = [0, 1, 2].map(c => Math.ceil((hi[c] - lo[c] + 2 * pad) / h) + 1), [X, Y, Z] = dim, N = X * Y * Z;
  const at = (i, j, k) => (k * Y + j) * X + i, occ = new Uint8Array(N), R = Math.ceil(p.ball / h);
  for (let s = 0; s < n; s++) {
    const ci = (C[s * 3] - o[0]) / h, cj = (C[s * 3 + 1] - o[1]) / h, ck = (C[s * 3 + 2] - o[2]) / h;
    for (let k = Math.floor(ck - R); k <= Math.ceil(ck + R); k++) for (let j = Math.floor(cj - R); j <= Math.ceil(cj + R); j++) for (let i = Math.floor(ci - R); i <= Math.ceil(ci + R); i++)
      if ((i - ci) ** 2 + (j - cj) ** 2 + (k - ck) ** 2 <= (p.ball / h) ** 2) occ[at(i, j, k)] = 1;
  }
  // squared distance (in voxels) to the nearest voxel of a kind: Felzenszwalb and Huttenlocher's 1D transform along each axis
  const edt = target => {
    const d = new Float64Array(N); for (let q = 0; q < N; q++) d[q] = occ[q] === target ? 0 : 1e20;
    const L = Math.max(X, Y, Z), f = new Float64Array(L), out = new Float64Array(L), v = new Int32Array(L), zb = new Float64Array(L + 1);
    const pass = (len, idx) => {
      for (let q = 0; q < len; q++) f[q] = d[idx(q)];
      let k = 0; v[0] = 0; zb[0] = -Infinity; zb[1] = Infinity;
      for (let q = 1; q < len; q++) {
        let sx = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
        while (sx <= zb[k]) { k--; sx = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
        k++; v[k] = q; zb[k] = sx; zb[k + 1] = Infinity;
      }
      k = 0; for (let q = 0; q < len; q++) { while (zb[k + 1] < q) k++; out[q] = (q - v[k]) ** 2 + f[v[k]]; }
      for (let q = 0; q < len; q++) d[idx(q)] = out[q];
    };
    for (let k = 0; k < Z; k++) for (let j = 0; j < Y; j++) pass(X, q => at(q, j, k));
    for (let k = 0; k < Z; k++) for (let i = 0; i < X; i++) pass(Y, q => at(i, q, k));
    for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++) pass(Z, q => at(i, j, q));
    return d;
  };
  const toEmpty = edt(0), toFull = edt(1);
  let sdf = new Float64Array(N);
  for (let q = 0; q < N; q++) sdf[q] = occ[q] ? -(Math.sqrt(toEmpty[q]) - 0.5) * h : (Math.sqrt(toFull[q]) - 0.5) * h;
  for (let it = 0; it < p.smooth; it++) {
    const s2 = sdf.slice();
    for (let k = 1; k < Z - 1; k++) for (let j = 1; j < Y - 1; j++) for (let i = 1; i < X - 1; i++) {
      let t = 0; for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) { const r = at(i - 1, j + b, k + c); t += sdf[r] + sdf[r + 1] + sdf[r + 2]; }
      s2[at(i, j, k)] = t / 27;   // a 3x3x3 box mean
    }
    sdf = s2;
  }
  const sample = (x, y, z) => {
    const fx = Math.min(Math.max((x - o[0]) / h, 0), X - 1.001), fy = Math.min(Math.max((y - o[1]) / h, 0), Y - 1.001), fz = Math.min(Math.max((z - o[2]) / h, 0), Z - 1.001);
    const i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz), tx = fx - i, ty = fy - j, tz = fz - k, q = at(i, j, k);
    const l = (a, b, t) => a + (b - a) * t;
    return l(l(l(sdf[q], sdf[q + 1], tx), l(sdf[q + X], sdf[q + X + 1], tx), ty), l(l(sdf[q + X * Y], sdf[q + X * Y + 1], tx), l(sdf[q + X * Y + X], sdf[q + X * Y + X + 1], tx), ty), tz);
  };
  for (let i = 0; i < n; i++) {
    const x = C[i * 3], y = C[i * 3 + 1], z = C[i * 3 + 2], e = h;
    depth[i] = -sample(x, y, z);
    const g = [sample(x + e, y, z) - sample(x - e, y, z), sample(x, y + e, z) - sample(x, y - e, z), sample(x, y, z + e) - sample(x, y, z - e)], gl = Math.hypot(...g);
    hull.set(gl > 1e-7 ? g.map(v => v / gl) : [0, 1, 0], i * 3);
  }
};
// the canopy pass for a tree's sprays (9 cm voxels, 30 cm balls, three smoothing passes)
export function canopy(g: any, name: string, sprays: any) {
  return g.wrangle(`${name}_canopy`, sprays, { reads: ['P', 'axis', 'size'], writes: { depth: 'f32', hull: 'f32x3' }, params: { voxel: 0.09, ball: 0.30, smooth: 3 }, code: canopyDepth });
}

type TreeOptions = { tiers?: number[][], grow?: Record<string, number>, leaves?: Record<string, number> };

// A maple-like tree (the cherry grows the same way with its own tiers, growth and leaf settings).
export function buildTree(g: any, name: string, spec: L.TreeSpec, terrain: any, attractors: number, opts: TreeOptions = {}) {
  const tiers = opts.tiers ?? TIERS;
  const STEP = 0.06;
  // the drawn wood: a short S-curved trunk leaning the way the tree reaches, and five limbs through the undersides of the tiers
  const drawn = g.generate(`${name}_drawn`, [terrain], {
    params: { spec, tiers, step: STEP }, seed: spec.seed,
    code: ({ input, params: p, spline, randf }) => {
      const sp = p.spec, h = sp.height, k = h / 4.4, y0 = input(1).sample('height', sp.x, sp.z) - 0.04;
      const ln = Math.hypot(sp.lean[0], sp.lean[1]), lx = sp.lean[0] / ln, lz = sp.lean[1] / ln, sx = -lz, sz = lx;
      const at = (a, b, c) => [sp.x + (a * lx + c * sx) * k, y0 + b * k, sp.z + (a * lz + c * sz) * k];
      const trunk = spline([at(0, 0, 0), at(0.04, 0.22, 0.03), at(0.13, 0.46, -0.05), at(0.26, 0.70, -0.03), at(0.36, 0.92, 0.04)], p.step);
      const pts = trunk.slice(), parents = trunk.map((_, i) => i - 1);
      const T = p.tiers.map(([a, b, f, ra, rb, th]) => ({ x: sp.x + (a * lx + b * sx) * k, y: f * h, z: sp.z + (a * lz + b * sz) * k, th: th * k }));
      const under = i => [T[i].x, y0 + T[i].y - T[i].th * 0.45, T[i].z];
      let draw = 0;
      const uni = (lo, hi) => lo + (hi - lo) * randf(++draw * 1.37 + 0.5);
      // a limb from an existing node through the given points, with a wandering line
      const limb = (start, targets) => {
        let par = start, prev = pts[par];
        for (const tgt of targets) {
          const d = [0, 1, 2].map(c => tgt[c] - prev[c]), Ld = Math.hypot(...d), side = [-d[2] / Ld, 0, d[0] / Ld];
          const s1 = uni(-0.16, 0.16), u1 = uni(0.05, 0.16), s2 = uni(-0.14, 0.14), u2 = uni(-0.02, 0.10);
          const m1 = [0, 1, 2].map(c => prev[c] + d[c] * 0.33 + side[c] * s1 * Ld + (c === 1 ? u1 * Ld : 0));
          const m2 = [0, 1, 2].map(c => prev[c] + d[c] * 0.68 + side[c] * s2 * Ld + (c === 1 ? u2 * Ld : 0));
          for (const q of spline([prev, m1, m2, tgt], p.step).slice(1)) { pts.push(q); parents.push(par); par = pts.length - 1; }
          prev = tgt;
        }
      };
      const nt = trunk.length;
      limb(nt - 1, [under(4), under(5)]);                     // the leader: up through the big middle tier to the top
      limb(Math.floor(nt * 0.72), [under(0), under(1)]);      // the long limb that reaches out over the water
      limb(Math.floor(nt * 0.86), [under(2)]);                // left
      limb(Math.floor(nt * 0.80), [under(3)]);                // right
      limb(Math.floor(nt * 0.62), [under(6)]);                // the short counterweight behind
      return { P: pts.flat(), attribs: { parent: { type: 'i32', data: parents } } };
    },
  });
  // the crown: flattened ellipsoid tiers, filled evenly with attraction points
  const crown = g.generate(`${name}_attraction`, [terrain], {
    params: { spec, tiers, count: attractors }, seed: spec.seed,
    code: ({ input, params: p, randf }) => {
      const sp = p.spec, h = sp.height, k = h / 4.4, y0 = input(1).sample('height', sp.x, sp.z) - 0.04;
      const ln = Math.hypot(sp.lean[0], sp.lean[1]), lx = sp.lean[0] / ln, lz = sp.lean[1] / ln, sx = -lz, sz = lx;
      const E = p.tiers.map(([a, b, f, ra, rb, th]) => ({ c: [sp.x + (a * lx + b * sx) * k, y0 + f * h, sp.z + (a * lz + b * sz) * k], r: [ra * k, th * k, rb * k] }));
      const inside = q => E.some(({ c, r }) => { const dx = q[0] - c[0], dy = q[1] - c[1], dz = q[2] - c[2], u = dx * lx + dz * lz, v = dx * sx + dz * sz; return (u / r[0]) ** 2 + (dy / r[1]) ** 2 + (v / r[2]) ** 2 <= 1; });
      const lo = [0, 1, 2].map(c => Math.min(...E.map(e => e.c[c] - Math.max(...e.r)))), hi = [0, 1, 2].map(c => Math.max(...E.map(e => e.c[c] + Math.max(...e.r))));
      const P = [];
      for (let i = 0; P.length < p.count * 3 && i < p.count * 200; i++) {
        const q = [0, 1, 2].map(c => lo[c] + (hi[c] - lo[c]) * randf(i * 3 + c + 0.25));
        if (inside(q)) P.push(...q);
      }
      return { P };
    },
  });
  const grow = { step: STEP, influence: 1.15, reach: 0.11, iterations: 110, wander: 0.42, wanderFreq: 0.9, inertia: 0.75, tropism: 0.06, seed: spec.seed, forkGap: 3, forkAngle: 38, budChance: 0.6, sag: 0.10, sagRadius: 0.012, ...opts.grow };
  const { sag, sagRadius, ...growth } = grow;
  const grown = g.colonize(`${name}_grown`, [drawn, crown], growth);
  const shape = { baseRadius: 0.115 * spec.height / 4.4, tipRadius: 0.0016, segmentGain: 0.035, rootFlare: 0.75, flareHeight: 0.22, smoothIterations: 5, sag, sagRadius, minBranchRadius: 0.0012, segmentPerRadius: 5, minSegment: 0.055, maxSegment: 0.2, twigSmooth: 0.38 };
  const curves = g.treeskeleton(`${name}_branches`, grown, { ...shape, output: 'curves' });
  const nodes = g.treeskeleton(`${name}_nodes`, grown, { ...shape, output: 'graph' });

  const wood = bark(g, name, curves, [[0, 0.006, 3], [0.006, 0.014, 5], [0.014, 0.04, 7], [0.04, 1e9, 12]]);

  // leaf sprays: opposite pairs along the thin twigs, nearly level, drooping a little toward the tip
  const sprays = g.generate(`${name}_sprays`, [nodes], {
    params: { twigRadius: 0.0058, sprays: 2, tilt: 1.1, wild: 0.3, sizeMin: 0.20, sizeMax: 0.34, variants: 4, budget: 0, ...opts.leaves }, seed: spec.seed,
    code: ({ input, params: p, randf, lerp }) => {
      const gr = input(1), Pn = gr.P, rad = gr.attr('pscale'), mainc = gr.attr('mainc'), par = gr.attr('parent'), path = gr.attr('path');
      const out = { P: [], axis: [], N: [], size: [], variant: [], path: [], tint: [], height: [] };
      const at = i => [Pn[i * 3], Pn[i * 3 + 1], Pn[i * 3 + 2]], unit = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
      const r = (i, k, c) => randf(i * 131.7 + k * 17.3 + c * 3.1);
      for (let i = 0; i < gr.n; i++) {
        if (rad[i] > p.twigRadius) continue;
        const P = at(i), t = unit(mainc[i] >= 0 ? at(mainc[i]).map((v, c) => v - P[c]) : P.map((v, c) => v - at(Math.max(par[i], 0))[c])), side = unit([-t[2], 0, t[0]]);
        for (let k = 0; k < p.sprays; k++) {
          const r1 = r(i, k, 3), r2 = r(i, k, 7), r3 = r(i, k, 11), r4 = r(i, k, 17), sgn = k % 2 ? 1 : -1, a = lerp(25, 75, r1) * Math.PI / 180;
          let axis = unit([0, 1, 2].map(c => t[c] * Math.cos(a) + side[c] * sgn * Math.sin(a)));
          axis[1] = axis[1] * 0.45 - lerp(0.05, 0.35, r2);   // level, then weighed down
          if (r4 < p.wild) axis = unit([axis[0] + (r(i, k, 21) - 0.5) * 1.6, axis[1] + (r(i, k, 22) - 0.2) * 1.6, axis[2] + (r(i, k, 23) - 0.5) * 1.6]);
          axis = unit(axis);
          let nr = unit([(r2 - 0.5) * p.tilt, 1, (r3 - 0.5) * p.tilt]);
          const dn = nr[0] * axis[0] + nr[1] * axis[1] + nr[2] * axis[2];
          nr = unit(nr.map((v, c) => v - axis[c] * dn));
          out.P.push(...P.map((v, c) => v + axis[c] * 0.01)); out.axis.push(...axis); out.N.push(...nr);
          out.size.push(lerp(p.sizeMin, p.sizeMax, r3 * r3)); out.variant.push(Math.floor(r(i, k, 23.5) * p.variants)); out.path.push(path[i]); out.tint.push(r4); out.height.push(P[1] - Pn[1]);
        }
      }
      // thin to the budget (each spray kept with the same chance) after growing the crown
      const m = out.size.length, keep = p.budget && m > p.budget ? p.budget / m : 1;
      const kept = [...Array(m).keys()].filter(i => keep >= 1 || randf(i * 1.618 + 0.5) < keep);
      const col = (a, w) => kept.flatMap(i => a.slice(i * w, i * w + w));
      return { P: col(out.P, 3), attribs: { axis: { type: 'f32x3', data: col(out.axis, 3) }, N: { type: 'f32x3', data: col(out.N, 3) }, size: col(out.size, 1), variant: col(out.variant, 1), path: col(out.path, 1), tint: col(out.tint, 1), height: col(out.height, 1) } };
    },
  });
  return { drawn, crown, grown, curves, nodes, wood, sprays: canopy(g, name, sprays) };
}

// The cloud-pruned black pine (niwaki): a drawn, leaning S-curve trunk; flat cloud pads on the outside of its bends, each
// reached by a drawn limb; space colonisation from the wood into the pads; upright needle tufts on the thin shoots, mostly on
// top of each pad (the undersides are pruned bare).
const PINE_TRUNK = [[0, 0, 0], [0.05, 0.09, 0.02], [0.17, 0.20, 0.03], [0.27, 0.33, -0.03], [0.25, 0.47, -0.11], [0.16, 0.60, -0.10], [0.13, 0.72, -0.01], [0.20, 0.83, 0.07], [0.29, 0.93, 0.07], [0.33, 0.99, 0.04]];
// pads: height fraction, bearing from the lean (degrees), reach, radius, thickness
const PINE_PADS = [[0.33, 15, 2.25, 0.95, 0.20], [0.31, -5, 1.15, 0.50, 0.15], [0.45, 205, 1.55, 0.80, 0.19], [0.55, 105, 1.45, 0.75, 0.18], [0.63, 300, 1.30, 0.70, 0.18],
  [0.73, 35, 1.25, 0.70, 0.18], [0.82, 185, 0.95, 0.60, 0.17], [0.90, 275, 0.75, 0.55, 0.16], [1.02, 60, 0.30, 0.70, 0.20]];
export function buildPine(g: any, terrain: any) {
  const spec = L.PINE, name = 'pine', STEP = 0.07, frame = { spec, trunk: PINE_TRUNK, pads: PINE_PADS, step: STEP };
  // the trunk and the pads: each pad a point with its shape and where its limb leaves the trunk
  const pads = g.generate(`${name}_pads`, [terrain], { params: frame, code: args => {
    const sp = args.params.spec, h = sp.height, y0 = args.input(1).sample('height', sp.x, sp.z) - 0.05, ln = Math.hypot(sp.lean[0], sp.lean[1]), lx = sp.lean[0] / ln, lz = sp.lean[1] / ln, sx = -lz, sz = lx;
    const trunk = args.spline(args.params.trunk.map(([a, b, c]) => [sp.x + (a * lx + c * sx) * h, y0 + b * h, sp.z + (a * lz + c * sz) * h]), args.params.step);
    const near = y => { let best = 0; trunk.forEach((q, i) => { if (Math.abs(q[1] - y) < Math.abs(trunk[best][1] - y)) best = i; }); return best; };
    const out = { P: [], ra: [], th: [], rb: [], yaw: [], ti: [], f: [], reach: [], dx: [], dz: [] };
    for (const [f, bearing, reach, rad, th] of args.params.pads) {
      const a = bearing * Math.PI / 180, dx = lx * Math.cos(a) - lz * Math.sin(a), dz = lx * Math.sin(a) + lz * Math.cos(a);
      const ti = near(y0 + (Math.min(f, 0.985) - (reach > 0.5 ? 0.035 : 0)) * h), c = trunk[ti], droop = f < 0.5 ? 0.10 * reach : 0.03 * reach;
      out.P.push(c[0] + dx * reach, y0 + f * h - droop, c[2] + dz * reach);
      out.ra.push(rad); out.th.push(th); out.rb.push(rad * 0.9); out.yaw.push(Math.atan2(-dz, dx)); out.ti.push(ti); out.f.push(f); out.reach.push(reach); out.dx.push(dx); out.dz.push(dz);
    }
    const { P, ...attribs } = out;
    return { P, attribs };
  } });
  // the drawn wood: the trunk, and a limb from it to the underside of each pad (that is not on the trunk itself)
  const drawn = g.generate(`${name}_drawn`, [terrain, pads], { params: frame, seed: spec.seed, code: ({ input, params: p, spline, randf }) => {
    const sp = p.spec, h = sp.height, y0 = input(1).sample('height', sp.x, sp.z) - 0.05, ln = Math.hypot(sp.lean[0], sp.lean[1]), lx = sp.lean[0] / ln, lz = sp.lean[1] / ln, sx = -lz, sz = lx;
    const trunk = spline(p.trunk.map(([a, b, c]) => [sp.x + (a * lx + c * sx) * h, y0 + b * h, sp.z + (a * lz + c * sz) * h]), p.step);
    const pd = input(2), C = pd.P, A = k => pd.attr(k);
    const pts = trunk.slice(), parents = trunk.map((_, i) => i - 1);
    let draw = 0;
    for (let k = 0; k < pd.n; k++) {
      const reach = A('reach')[k], dx = A('dx')[k], dz = A('dz')[k], rad = A('ra')[k], th = A('th')[k], f = A('f')[k], ti = A('ti')[k];
      if (reach < 0.5) continue;   // the crown pad sits on the trunk itself
      const c = trunk[ti], end = [C[k * 3] - dx * rad * 0.35, C[k * 3 + 1] - th * 0.6, C[k * 3 + 2] - dz * rad * 0.35];
      const sd = (randf(++draw * 1.37) - 0.5) * 0.36 * reach, mid = [0, 1, 2].map(q => c[q] + (end[q] - c[q]) * 0.45 + (q === 1 ? (f >= 0.5 ? 0.10 : -0.02) * reach : 0) + (q === 0 ? -dz * sd : q === 2 ? dx * sd : 0));
      const bend = [0, 1, 2].map(q => c[q] + (mid[q] - c[q]) * 0.5 + (q === 1 ? 0.05 * reach : 0));
      let par = ti;
      for (const pt of spline([c, bend, mid, end], p.step).slice(1)) { pts.push(pt); parents.push(par); par = pts.length - 1; }
    }
    return { P: pts.flat(), attribs: { parent: { type: 'i32', data: parents } } };
  } });
  // attraction points fill the pads (flattened ellipsoids turned toward their reach)
  const crown = g.generate(`${name}_attraction`, [pads], { params: { count: 11500 }, seed: spec.seed, code: ({ input, params: p, randf }) => {
    const q = input(1), ra = q.attr('ra'), th = q.attr('th'), rb = q.attr('rb'), yaw = q.attr('yaw'), C = q.P, n = q.n;
    const inside = v => { for (let k = 0; k < n; k++) { const dx = v[0] - C[k * 3], dy = v[1] - C[k * 3 + 1], dz = v[2] - C[k * 3 + 2], c = Math.cos(yaw[k]), s = Math.sin(yaw[k]), u = dx * c - dz * s, w = dx * s + dz * c; if ((u / ra[k]) ** 2 + (dy / th[k]) ** 2 + (w / rb[k]) ** 2 <= 1) return true; } return false; };
    const lo = [0, 1, 2].map(c => Math.min(...Array.from({ length: n }, (_, k) => C[k * 3 + c] - ra[k]))), hi = [0, 1, 2].map(c => Math.max(...Array.from({ length: n }, (_, k) => C[k * 3 + c] + ra[k])));
    const P = [];
    for (let i = 0; P.length < p.count * 3 && i < p.count * 400; i++) { const v = [0, 1, 2].map(c => lo[c] + (hi[c] - lo[c]) * randf(i * 3 + c + 0.5)); if (inside(v)) P.push(...v); }
    return { P };
  } });
  const grown = g.colonize(`${name}_grown`, [drawn, crown], { step: STEP, influence: 0.75, reach: 0.05, iterations: 100, wander: 0.30, wanderFreq: 1.1, inertia: 0.6, tropism: 0.02, seed: spec.seed, forkGap: 2, forkAngle: 42, budChance: 0.7 });
  const shape = { baseRadius: 0.17, tipRadius: 0.0038, segmentGain: 0.05, rootFlare: 0.9, flareHeight: 0.3, smoothIterations: 6, sag: 0, minBranchRadius: 0.0022, segmentPerRadius: 5, minSegment: 0.07, maxSegment: 0.22, maxExponent: 2.6, twigSmooth: 0.5 };
  const curves = g.treeskeleton(`${name}_branches`, grown, { ...shape, output: 'curves' });
  const nodes = g.treeskeleton(`${name}_nodes`, grown, { ...shape, output: 'graph' });
  const wood = bark(g, name, curves, [[0, 0.009, 4], [0.009, 0.02, 6], [0.02, 0.05, 8], [0.05, 1e9, 14]]);
  // needle tufts on the thin shoots: two crossed upright cards and one seen from above; at a pad's rim they lean outward;
  // shoots below a pad's middle are pruned clean (most of them); no more than a budget of cards in all
  const tufts = g.generate(`${name}_tufts`, [nodes, pads], { params: { shoot: 0.0085, sizeMin: 0.15, sizeMax: 0.20, budget: 21000 }, seed: spec.seed, code: ({ input, params: p, randf, lerp }) => {
    const gr = input(1), pd = input(2), Pn = gr.P, rad = gr.attr('pscale'), path = gr.attr('path'), C = pd.P, ra = pd.attr('ra');
    const unit = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return v.map(x => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const shoots = [];
    for (let i = 0; i < gr.n; i++) {
      if (rad[i] > p.shoot) continue;
      const P = [Pn[i * 3], Pn[i * 3 + 1], Pn[i * 3 + 2]];
      let k = 0, bd = Infinity; for (let j = 0; j < pd.n; j++) { const d = Math.hypot(P[0] - C[j * 3], P[1] - C[j * 3 + 1], P[2] - C[j * 3 + 2]); if (d < bd) { bd = d; k = j; } }
      if (P[1] < C[k * 3 + 1] - 0.02 && randf(i + 3) > 0.12) continue;
      shoots.push([i, k]);
    }
    const keep = Math.min(1, p.budget / (shoots.length * 3));
    const out = { P: [], axis: [], N: [], variant: [], size: [], path: [], tint: [], height: [] };
    for (const [i, k] of shoots) {
      if (randf(i * 1.618 + 0.5) > keep) continue;
      const P = [Pn[i * 3], Pn[i * 3 + 1], Pn[i * 3 + 2]], o = [P[0] - C[k * 3] + 0.001, 0, P[2] - C[k * 3 + 2]], rim = Math.min(1, Math.hypot(o[0], o[2]) / ra[k]), on = unit(o);
      const up = unit([on[0] * rim * rim * 0.9 + (randf(i + 1) - 0.5) * 0.5, 1, on[2] * rim * rim * 0.9 + (randf(i + 2) - 0.5) * 0.5]);
      const size = lerp(p.sizeMin, p.sizeMax, randf(i + 4)), yaw = randf(i + 5) * Math.PI, h1 = unit(cross(up, [Math.cos(yaw), 0, Math.sin(yaw)])), h2 = unit(cross(up, h1));
      for (let c = 0; c < 3; c++) {
        if (c < 2) { out.P.push(...P); out.axis.push(...up); out.N.push(...(c === 0 ? h1 : h2)); out.variant.push(Math.floor(randf(i + 6 + c) * 2)); out.size.push(size); }
        else { out.P.push(...P.map((v, q) => v + up[q] * size * 0.45 - h1[q] * size * 0.55)); out.axis.push(...h1); out.N.push(...up); out.variant.push(2); out.size.push(size * 1.1); }
        out.path.push(path[i]); out.tint.push(randf(i + 9 + c)); out.height.push(P[1] - Pn[1]);
      }
    }
    return { P: out.P, attribs: { axis: { type: 'f32x3', data: out.axis }, N: { type: 'f32x3', data: out.N }, variant: out.variant, size: out.size, path: out.path, tint: out.tint, height: out.height } };
  } });
  return { pads, drawn, crown, grown, curves, nodes, wood, sprays: canopy(g, name, tufts) };
}

// All four trees, once per graph (the ground cover reads their sprays for fallen leaves).
export function buildTrees(g: any) {
  return g.once('trees', () => {
    const { terrain } = buildTerrain(g);
    // leaf budgets: each crown grows more sprays than this and is thinned to these counts
    const a = buildTree(g, 'maple_a', L.MAPLE_A, terrain, 16000, { leaves: { budget: 15000 } });
    const b = buildTree(g, 'maple_b', L.MAPLE_B, terrain, 10000, { leaves: { budget: 9000 } });
    // the cherry: broader and rounder, sprays set alternately and less level, twigs that hang a little at their tips
    const c = buildTree(g, 'cherry', L.CHERRY, terrain, 14000, { tiers: L.CHERRY.tiers, grow: { sag: 0.2, sagRadius: 0.014, wander: 0.5 }, leaves: { variants: 2, sizeMin: 0.24, sizeMax: 0.36, tilt: 1.6, wild: 0.5, budget: 13000 } });
    return { a, b, c, pine: buildPine(g, terrain) };
  });
}

export default graph('garden-trees', g => {
  const { a, b, c, pine } = buildTrees(g);
  g.output(a.wood, a.sprays, b.wood, b.sprays, c.wood, c.sprays, pine.wood, pine.sprays);
  g.assert('pine_tuft_budget', pine.sprays, { expect: ['points > 5000', 'points <= 21000'], values: ['points'] });
  for (const [name, t, h] of [['maple_a', a, 4.4], ['maple_b', b, 3.5], ['cherry', c, 4.7], ['pine', pine, 4.6]] as const) {
    g.assert(`${name}_grew`, t.grown, { expect: ['detail.colonize.attractorsLeft < detail.colonize.attractors * 0.1', `detail.colonize.grown > 1000`], values: ['detail.colonize'] });
    g.assert(`${name}_shape`, t.nodes, { expect: [`approx(bbox.size.y, ${h}, 0.15)`, 'detail.skeleton.maxOrder >= 4'], values: ['bbox.size.y', 'detail.skeleton'] });
    const expected = { maple_a: 14990, maple_b: 8934, cherry: 13100, pine: 12894 }[name];
    g.assert(`${name}_leaves`, t.sprays, { expect: `approx(points, ${expected}, 0.08)`, values: ['points'] });
    // canopy depths: the outermost sprays 0.12 to 0.17 m in; mean 0.205 m (pine), 0.38 m (maples, cherry)
    g.assert(`${name}_canopy_surface`, t.sprays, { expect: 'within(point.depth.min, 0.1, 0.2)', values: ['point.depth'] });
    g.assert(`${name}_canopy_depth`, t.sprays, { expect: `approx(point.depth.mean, ${name === 'pine' ? 0.205 : 0.38}, 0.2)`, values: ['point.depth.mean'] });
  }
});
