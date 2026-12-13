// Japanese garden — the waterfall as a liquid in 3D: Daedala's FLIP/APIC solver (daedala/solvers/liquid) in the fall's own
// frame (x = s: out from the lip the way the water leaves, y up, z = t: to the left facing the fall), against the same
// stonework and ground the live particles strike (the fall's distance field, fall_sdf.bin), fed at the lip with exactly what
// the stream's solve says crosses it (fall_lip: each strand a cell wide, as thick as its flow per metre over its speed), the
// plunge pool filled to the stream's level to start, and the stream leaving through the box's downstream side, so the pool
// finds its own level. The same module runs headless in the bake (scenes/water.bake.ts records it as fall_solved.bin) and
// live in the page (fall.js, ?fall=liquid), where it is coarser.
// Nothing here imports three.js itself: it takes the renderer and the solver's modules from whoever calls it, so a bake in
// Node and a page in the browser each use their own single copy.
import { createLiquid } from 'daedala/solvers/liquid';
import { createSdf } from 'daedala/solvers/sdf';

/** The fall's distance field (rgba8 [y][t][s], a = distance / range * 0.5 + 0.5) as Daedala's signed-distance volume in the
 *  fall's frame (x = s, y, z = t; metres, negative inside the stone or the ground). */
export function fallSdf(bytes, F) {
  const [ns, nt, ny] = F.res, B = F.box, data = new Float32Array(ns * nt * ny);
  for (let k = 0; k < ny; k++) for (let j = 0; j < nt; j++) for (let i = 0; i < ns; i++) data[i + ns * (k + ny * j)] = (bytes[4 * ((k * nt + j) * ns + i) + 3] / 127.5 - 1) * F.range;
  return createSdf({ data, dims: [ns, ny, nt], origin: [B.s[0], B.y[0], B.t[0]], dx: F.cell });
}

/** The lip's strands in the fall's frame: { s, y (the water's top), t, ds, dt (direction), v (m/s), th (thickness, m), q (m^2/s) }. */
export function lipStrands(F, P, aux, minFlow = 0.001) {
  const out = [], n = P.length / 3, D = F.dir;
  for (let i = 0; i < n; i++) {
    const q = aux[7 * i + 5]; if (!(q >= minFlow)) continue;
    const x = P[3 * i] - F.lip[0], z = P[3 * i + 2] - F.lip[2], dx = aux[7 * i], dz = aux[7 * i + 1], v = Math.max(aux[7 * i + 3], 0.05), h = aux[7 * i + 4];
    const ds = dx * D[0] + dz * D[1], dt = -dx * D[1] + dz * D[0], l = Math.hypot(ds, dt) || 1;
    out.push({ s: x * D[0] + z * D[1], y: P[3 * i + 1], t: -x * D[1] + z * D[0], ds: ds / l, dt: dt / l, v, th: Math.max(Math.min(q / v, h), 0.004), q });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** A liquid fall. opt: { F (meta.fall), sdf (fallSdf), lip ([strands]), pool (fall_pool aux, 4 per cell), level (start level),
 *  region: { s: [lo, hi], t: [lo, hi], y: [lo, hi] }, dx, particles (capacity), pressure, iterations, cycles, cfl, maxSubsteps,
 *  transfer, groups (page: merge neighbouring strands into at most this many emitters, fewer GPU calls) } */
export function makeFallLiquid(renderer, opt) {
  const F = opt.F, dx = opt.dx, R = opt.region, cell = F.lip_cell ?? F.cell;
  const n = [Math.round((R.s[1] - R.s[0]) / dx), Math.round((R.y[1] - R.y[0]) / dx), Math.round((R.t[1] - R.t[0]) / dx)];
  const origin = [R.s[0], R.y[0], R.t[0]];
  // the pool's water to start with: every point of the rest lattice in a pool column, below the level, clear of stone
  const [ns, nt] = F.res, B = F.box, level = opt.level ?? F.pool_level, sp = dx / 2;
  const poolAt = (s, t) => { const i = Math.floor((s - B.s[0]) / F.cell), j = Math.floor((t - B.t[0]) / F.cell); return i < 0 || j < 0 || i >= ns || j >= nt ? 0 : opt.pool[4 * (j * ns + i)]; };
  const pos = [];
  for (let s = R.s[0] + sp / 2; s < R.s[1]; s += sp) for (let t = R.t[0] + sp / 2; t < R.t[1]; t += sp) {
    if (!(poolAt(s, t) > 0)) continue;
    for (let y = R.y[0] + sp / 2; y < level; y += sp) if (opt.sdf.distanceAt(s, y, t) > sp * 0.6) pos.push(s, y, t);
  }
  const fillCount = pos.length / 3;
  const sim = createLiquid(renderer, {
    nx: n[0], ny: n[1], nz: n[2], dx, origin, particles: opt.particles ?? Math.ceil(fillCount * 1.5 + 60000), sdf: opt.sdf,
    sides: { x0: 'wall', x1: 'open', y0: 'wall', y1: 'open', z0: 'wall', z1: 'wall' },       // the stream leaves downstream; air above
    transfer: opt.transfer ?? 'flip', pressure: opt.pressure ?? 'mgpcg', iterations: opt.iterations ?? 16, cycles: opt.cycles ?? 3,
    cfl: opt.cfl ?? 1, minSubsteps: 1, maxSubsteps: opt.maxSubsteps ?? 24,
  });
  sim.setParticles(Float32Array.from(pos));
  // the lip: each strand pours its flow per substep as a slab of water just past the brink, moving at its speed
  let strands = [];
  const setLip = list => {
    let groups = list;
    if (opt.groups && list.length > opt.groups) {      // neighbours merged (flow-weighted) so a page makes few GPU calls a substep
      const per = Math.ceil(list.length / opt.groups); groups = [];
      for (let k = 0; k < list.length; k += per) {
        const g = list.slice(k, k + per), Q = g.reduce((a, x) => a + x.q, 0) || 1, w = x => x.q / Q, avg = key => g.reduce((a, x) => a + x[key] * w(x), 0);
        groups.push({ s: avg('s'), y: avg('y'), t: (g[0].t + g[g.length - 1].t) / 2, ds: avg('ds'), dt: avg('dt'), v: avg('v'), th: avg('th'), q: Q, width: (g[g.length - 1].t - g[0].t) + cell });
      }
    }
    strands = groups.map(x => ({ ...x, width: x.width ?? cell, carry: 0 }));
  };
  setLip(opt.lip);
  let inflow = 0;
  sim.hooks.substep.push(h => {
    for (const x of strands) {
      x.carry += x.q * x.width * h / sim.Vp; const k = Math.floor(x.carry); if (k <= 0) continue; x.carry -= k; inflow += k * sim.Vp;
      const run = x.v * h;
      sim.emit({ centre: [x.s + x.ds * run / 2, x.y - x.th / 2, x.t + x.dt * run / 2], half: [Math.max(Math.abs(x.ds) * run / 2, 1e-4), x.th / 2, x.width / 2 + Math.abs(x.dt) * run / 2],
        velocity: [x.ds * x.v, -0.05, x.dt * x.v], n: k });
    }
  });
  return {
    sim, setLip, fillCount, cells: n, origin, Vp: sim.Vp,
    get inflow() { return inflow; },                         // m^3 poured in at the lip so far
    /** One frame: substeps a number, or 'auto' (enough for the fastest particle of the last step to cross at most cfl cells). */
    step(dt, substeps = 'auto') { sim.step(dt, substeps); },
  };
}
