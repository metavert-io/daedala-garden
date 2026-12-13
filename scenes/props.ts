// The made things of the garden, modelled by Daedala graphs (generate + the kit), one node per prop around its own origin:
// lantern (yukimi-doro), bridge (two offset granite slabs on a pier), basin (tsukubai with its bamboo spout and ladle), deer
// scarer (shishi-odoshi: its arm a child node on its pivot at its rest rotation), veranda (engawa: deck, posts, eave, tiles,
// the stepping-off stone), fence_panel (a 1.8 m kenninji module), stone_post, koi, lily_pad, lily_flower.
// The shapes are written as kit code. Each prop is written z-up with its front toward -y and turned to y-up at the end (mesh.zUp()), so the page sees x east, y up, front toward +z.
//
// Occlusion: every prop gets COLOR_0 = sky visibility within a distance (rays from each point against the prop itself and a
// ground plane where it stands on one), points buried inside another part take their neighbours' value; some points are
// set by hand (`ao` tag: paper in the lantern, the hollow of a cut bamboo) and some tinted (`tint`: the lily's heart).
import { graph } from 'daedala';
import * as L from './layout.ts';

// ------------------------------------------------------------------ 1. lantern (yukimi-doro)
const lantern = ({ kit }) => {
  const { V: { add, sub, mul, dot, cross, norm, lerp: vl }, lerp, smooth, bezier, TAU } = kit, Z = [0, 0, 1], vn = kit.noise.vec;
  const G = kit.mesh(), rot = -Math.PI / 2;                       // a corner of the hexagon toward the front (-y)
  // four arched legs, splayed on the diagonals, rectangular in section
  const P0 = [0.085, 0.322], P1 = [0.275, 0.350], P2 = [0.288, 0.155], P3 = [0.338, 0.0];
  const rrect = (w, h, e = 0.011) => {
    const out = [], k = 1 / (1 + Math.sin(Math.PI / 4)), C = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
    for (let s = 0; s < 4; s++) {
      const c = C[s], nx = C[(s + 1) % 4], pv = C[(s + 3) % 4], dn = [nx[0] - c[0], nx[1] - c[1]], dp = [pv[0] - c[0], pv[1] - c[1]], ln = Math.hypot(...dn), lp = Math.hypot(...dp);
      const a = [c[0] + dn[0] / ln * e, c[1] + dn[1] / ln * e], b = [c[0] + dp[0] / lp * e, c[1] + dp[1] / lp * e];
      out.push(b, [c[0] + ((a[0] + b[0]) / 2 - c[0]) * k, c[1] + ((a[1] + b[1]) / 2 - c[1]) * k], a);
    }
    return out;
  };
  [1.5, -1.0, 0.8, -1.4].forEach((wob, q) => {
    const psi = (45 + 90 * q + wob) * Math.PI / 180, er = [Math.cos(psi), Math.sin(psi), 0], et = [-er[1], er[0], 0], rows = [], N = 13;
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1), [r, z] = bezier(P0, P1, P2, P3, t), [r2, z2] = bezier(P0, P1, P2, P3, Math.min(t + 0.01, 1)), [r1, z1] = bezier(P0, P1, P2, P3, Math.max(t - 0.01, 0));
      const T = norm(add(mul(er, r2 - r1), mul(Z, z2 - z1))), Nn = cross(et, T);
      const th = lerp(0.086, 0.058, smooth(t / 0.6)) + 0.012 * smooth((t - 0.75) / 0.25), w = lerp(0.118, 0.086, smooth(t / 0.5)) + 0.010 * smooth((t - 0.75) / 0.25);
      let ring = rrect(w, th).map(([a, b]) => add(add(add(mul(er, r), mul(Z, z)), mul(et, a)), mul(Nn, b)));
      if (i === N - 1) ring = ring.map(p => add(p, mul(T, -p[2] / T[2])));          // the foot is cut level with the ground
      rows.push(ring);
    }
    const leg = kit.mesh(), I = leg.grid(rows, 'granite', { wrap: true }), c0 = leg.vert(add(mul(er, P0[0]), mul(Z, P0[1]))), c1 = leg.vert(mul(er, P3[0]));
    leg.quads([new Array(12).fill(c0), I[0]], 'granite', { wrap: true }); leg.quads([I[N - 1], new Array(12).fill(c1)], 'granite', { wrap: true });
    G.add(leg.outward());
  });
  // the boss the legs grow from, and the hexagonal middle platform with its chamfered underside
  G.add(kit.lathe([[0, 0.276], [0.088, 0.276], [0.106, 0.284], [0.114, 0.300], [0.126, 0.362], [0, 0.362]], 20, { mat: 'granite', axis: 'z' }));
  G.add(kit.prism(6, [[0, 0.356], [0.150, 0.356], [0.212, 0.392], [0.232, 0.397], [0.238, 0.404], [0.238, 0.427], [0.233, 0.434], [0, 0.434]], { mat: 'granite', mids: [0.25, 0.5, 0.75], e: 0.012, rot, axis: 'z' }));
  // fire box: a hexagonal wall with six openings, their edges chamfered and their reveals through the wall
  const Rf = 0.158, zb = 0.432, zt = 0.606, wall = 0.030, side = Rf, apo = Rf * Math.cos(Math.PI / 6);
  const ww = 0.088, w0 = zb + 0.036, w1 = zt - 0.028, ch = 0.005, tw0 = 0.5 - ww / 2 / side, tw1 = 0.5 + ww / 2 / side, tc = ch / side;
  const mids = [tw0 - tc, tw1 + tc], cols = 3 + mids.length, zr = [zb, w0 - ch, w1 + ch, zt];
  const box = kit.mesh(), I = zr.map(z => kit.polyRing(6, Rf, z, { mids, e: 0.010, rot }).map(p => box.vert(p)));
  box.quads(I, 'granite', { wrap: true, skip: (i, j) => i === 1 && j % cols === 2 });
  const Ri = (apo - wall) / Math.cos(Math.PI / 6);
  for (let s = 0; s < 6; s++) {
    const a0 = rot + TAU * s / 6, a1 = rot + TAU * (s + 1) / 6, c0 = [Rf * Math.cos(a0), Rf * Math.sin(a0), 0], c1 = [Rf * Math.cos(a1), Rf * Math.sin(a1), 0], nrm = norm(mul(add(c0, c1), 0.5));
    const at = (t, z, d) => add(sub(vl(c0, c1, t), mul(nrm, d)), mul(Z, z));
    const outer = [I[1][s * cols + 2], I[1][s * cols + 3], I[2][s * cols + 3], I[2][s * cols + 2]], cs = [[tw0, w0], [tw1, w0], [tw1, w1], [tw0, w1]];
    const inner = cs.map(([t, z]) => box.vert(at(t, z, ch)));
    for (let k = 0; k < 4; k++) box.face([outer[k], outer[(k + 1) % 4], inner[(k + 1) % 4], inner[k]], 'granite');
    for (let k = 0; k < 4; k++) { const [ta, za] = cs[k], [tb, zb2] = cs[(k + 1) % 4]; box.grid([[at(ta, za, ch), at(ta, za, wall)], [at(tb, zb2, ch), at(tb, zb2, wall)]], 'granite', { flip: true }); }
    const i0 = [Ri * Math.cos(a0), Ri * Math.sin(a0), 0], i1 = [Ri * Math.cos(a1), Ri * Math.sin(a1), 0], d = norm(sub(i1, i0));
    const ins = t => add(i0, mul(d, dot(sub(sub(vl(c0, c1, t), mul(nrm, wall)), i0), d)));
    const xs = [i0, ins(tw0), ins(tw1), i1];
    box.grid([zb, w0, w1, zt].map(z => xs.map(x => add(x, mul(Z, z)))), 'granite', { flip: true, skip: (i, j) => i === 1 && j === 1 });   // inside of the wall
  }
  G.add(box);
  // the broad low roof (kasa): concave slopes, upturned corners, a thick eave, slightly hollow sides in plan
  const Rk = 0.452, zEave = 0.646, zPeak = 0.750, zUnder = 0.603;
  const plan = (p, w, s) => { const k = 1 - 0.035 * (1 - w * w) * s; return [p[0] * k, p[1] * k]; };
  const top = (p, w, R, z) => {
    const s = R / Rk; let q = plan(p, w, s); const l = Math.hypot(...q) || 1, f = 1 - smooth((s - 0.14) / 0.22);
    q = [lerp(q[0], q[0] / l * R * 0.94, f), lerp(q[1], q[1] / l * R * 0.94, f)];                                         // round where it meets the finial
    const zz = zEave + (zPeak - zEave) * (1 - s) ** 1.75 + 0.034 * s ** 2.6 * w ** 2.4 + 0.006 * smooth((w - 0.8) / 0.2) * smooth((s - 0.2) / 0.25) * (1 - 0.5 * smooth((s - 0.85) / 0.15));
    return [q[0], q[1], zz + z];
  };
  const under = (p, w, R, z) => { const s = R / Rk, q = plan(p, w, s), thick = 0.043 + 0.010 * w * w, zb_ = zEave + 0.034 * s ** 2.6 * w ** 2.4 - thick; return [q[0], q[1], lerp(zUnder, zb_, smooth((s - 0.33) / 0.67) ** 1.3) + z]; };
  const mk = [0.07, 0.17, 0.3, 0.5, 0.7, 0.83, 0.93], nk = 6 * (3 + mk.length), roof = kit.mesh(), R = [];
  const ringOf = (Rr, e, fn) => kit.polyRing(6, Rr, 0, { mids: mk, e, rot, shape: fn }).map(p => roof.vert(p));
  for (const s of [0.10, 0.165, 0.26, 0.37, 0.49, 0.61, 0.73, 0.84, 0.93, 0.985]) R.push(ringOf(Rk * s, 0.013 * s, (p, w) => top(p, w, Rk * s, 0)));
  R.push(ringOf(Rk, 0.013, (p, w) => top(p, w, Rk, -0.009)));                                   // rounded eave, top
  R.push(ringOf(Rk - 0.003, 0.013, (p, w) => under(p, w, Rk, 0.010)));                          // eave face
  R.push(ringOf(Rk - 0.014, 0.013, (p, w) => under(p, w, Rk - 0.014, 0)));
  for (const s of [0.86, 0.68, 0.5, 0.34]) R.push(ringOf(Rk * s, 0.013 * s, (p, w) => under(p, w, Rk * s, 0)));
  const rc0 = roof.vert([0, 0, zPeak]), rc1 = roof.vert([0, 0, zUnder]);
  roof.quads([new Array(nk).fill(rc0), ...R, new Array(nk).fill(rc1)], 'granite', { wrap: true });
  G.add(roof.outward());
  // collar and lotus-bud finial (hoju)
  G.add(kit.lathe([[0.070, 0.714], [0.064, 0.744], [0.054, 0.756], [0.050, 0.762], [0.056, 0.768], [0.059, 0.774], [0.054, 0.780], [0.036, 0.785], [0.032, 0.789], [0.041, 0.795],
    [0.048, 0.803], [0.050, 0.811], [0.046, 0.820], [0.036, 0.829], [0.022, 0.838], [0.011, 0.845], [0.004, 0.850], [0, 0.852]], 14, { mat: 'granite', axis: 'z' }));
  // hand-carved: nothing quite straight, nothing quite flat
  G.warp(p => add(add(add(p, mul(vn(p, 5, 1), 0.0035)), mul(vn(p, 16, 2), 0.0016)), mul(vn(p, 45, 3), 0.0007)));
  // paper in four of the six openings (the two at the sides stay open): a recessed panel facing out and one facing in
  for (let s = 0; s < 6; s++) {
    if (s === 1 || s === 4) continue;
    const a0 = rot + TAU * s / 6, a1 = rot + TAU * (s + 1) / 6, c0 = [Rf * Math.cos(a0), Rf * Math.sin(a0), 0], c1 = [Rf * Math.cos(a1), Rf * Math.sin(a1), 0], nrm = norm(mul(add(c0, c1), 0.5));
    const at = (t, z) => add(sub(vl(c0, c1, t), mul(nrm, 0.016)), mul(Z, z)), e = 0.006 / side, uv = [[[0, 0], [1, 0]], [[0, 1], [1, 1]]];
    let J = G.grid([[at(tw0 - e, w0 - 0.006), at(tw1 + e, w0 - 0.006)], [at(tw0 - e, w1 + 0.006), at(tw1 + e, w1 + 0.006)]], 'paper', { uv });
    G.tag('ao', 0.85, J.flat());                                                                     // its corners sit inside the stone: a plain value
    const bk = (t, z) => sub(at(t, z), mul(nrm, 0.003));
    J = G.grid([[bk(tw0 - e, w0 - 0.006), bk(tw1 + e, w0 - 0.006)], [bk(tw0 - e, w1 + 0.006), bk(tw1 + e, w1 + 0.006)]], 'paper', { uv, flip: true });
    G.tag('ao', 0.5, J.flat());
  }
  return G.zUp().part('lantern').build({ defaults: { ao: -1, tint: [1, 1, 1] } });
};

// ------------------------------------------------------------------ 2. bridge of two offset slabs, on a pier
const bridge = ({ kit, params: p }) => {
  const fbm = kit.noise.fbm, smooth = kit.smooth, G = kit.mesh(), W = p.width, T = p.thick, Ln = 2.05;
  [[W / 4, -Ln / 2 - 0.006, 0.5], [-W / 4, Ln / 2 + 0.006, -0.7]].forEach(([cx, cy, yaw], k) => {
    const g = kit.rbox(W, Ln, T, { r: 0.028, seg: [6, 20, 2], mat: 'granite' });
    g.warp(q => {                                                                                 // hewn, not sawn: the long edges wander, the ends are out of square
      const sx = q[0] > 0 ? 1 : -1, sy = q[1] > 0 ? 1 : -1, ex = smooth((Math.abs(q[0]) - W * 0.2) / (W * 0.25)), ey = smooth((Math.abs(q[1]) - Ln * 0.40) / (Ln * 0.09));
      const dx = 0.016 * fbm([sx * 3.0, q[1], k * 3.1], 1.9, 30 + k, 3) + 0.007 * fbm([sx * 3.0, q[1], k + 0.5], 8.0, 31 + k, 2);
      const dy = 0.018 * fbm([q[0], sy * 3.0, k * 2.3], 3.5, 32 + k, 2) + 0.05 * (q[0] / W) * ((k + (sy > 0 ? 1 : 0)) % 2 ? 0.5 : -0.4);
      return [q[0] + dx * ex, q[1] + dy * ey, q[2]];
    });
    g.push((q, n) => {
      const side = 1 - Math.abs(n[2]);
      let d = side * (0.007 * fbm(q, 9.0, 20 + k, 3) + 0.004 * fbm([q[0], q[1], q[2] * 6], 5.0, 21 + k, 2) - 0.003);                  // chisel marks on the sides and ends
      if (n[2] > 0.5) d += -0.008 * (1 - (2 * q[0] / W) ** 2) * (0.5 + 0.5 * Math.cos(q[1] / Ln * 2.4)) + 0.003 * fbm(q, 3.0, 40 + k, 2) - 0.002;   // worn hollow along the walking line
      if (n[2] < -0.5) d += 0.010 * fbm(q, 5.0, 50 + k, 3);
      return d;
    });
    G.add(g.rot('z', yaw).move(cx, cy, -T / 2 - (k === 0 ? 0 : 0.005)));
  });
  G.move(0, 0, -G.bbox().max[2]);
  const pier = kit.stone(0.70, 0.50, 0.60, { r: 0.05, seg: [5, 4, 4], seed: 61, lump: 0.016, rough: 0.006, flatTop: 0.9, cuts: 3, taper: -0.12, wob: 0.05, skip: [], shave: 0.95 });
  G.add(pier.move(0, 0, -T - 0.004 - pier.bbox().max[2]));
  return G.zUp().part('bridge').build({ defaults: { ao: -1, tint: [1, 1, 1] } });
};

// ------------------------------------------------------------------ 3. water basin (tsukubai) with spout and ladle
const basin = ({ kit, detail }) => {
  const { V: { add, mul, norm, dot }, lerp, smooth, TAU, M4 } = kit, fbm = kit.noise.fbm, vn = kit.noise.vec, rng = kit.rng(3), G = kit.mesh(), n = 44, rim = 0.380;
  const Rout = a => 0.262 * (1 + 0.08 * Math.sin(a * 2 + 0.6) + 0.06 * Math.sin(a * 3 + 2.1) + 0.03 * Math.sin(a * 5 + 4.0)) / Math.hypot(Math.cos(a), Math.sin(a) / 0.9);
  const hollow = [[0.0, rim - 0.090], [0.055, rim - 0.0895], [0.100, rim - 0.085], [0.128, rim - 0.070], [0.143, rim - 0.045], [0.149, rim - 0.018], [0.151, rim - 0.006], [0.157, rim + 0.001], [0.170, rim + 0.002]];
  const outer = [[0.45, rim + 0.001, 0.15], [0.72, rim - 0.008, 0.5], [0.90, rim - 0.035, 1.0], [1.03, rim - 0.085, 1.0], [1.07, rim - 0.150, 1.0], [1.09, 0.150, 1.0], [1.085, 0.075, 1.0], [1.06, 0.02, 1.0], [1.03, -0.03, 1.0]];
  const g = kit.mesh(), I = [];
  for (const [r, z] of hollow) I.push(r === 0 ? new Array(n).fill(g.vert([0, 0, z])) : Array.from({ length: n }, (_, j) => g.vert([r * Math.cos(TAU * j / n), r * Math.sin(TAU * j / n), z])));
  for (const [f, z, k] of outer) I.push(Array.from({ length: n }, (_, j) => {
    const a = TAU * j / n, rr = lerp(0.172, Math.max(Rout(a), 0.20), f); let q = [rr * Math.cos(a), rr * Math.sin(a), z];
    const d = norm([Math.cos(a), Math.sin(a), z > 0.3 ? 0.35 : 0]);
    q = add(q, mul(d, k * (0.026 * fbm(q, 4.0, 7, 3) + 0.006 * fbm(q, 15.0, 8, 3))));
    q[2] += (0.006 * fbm(q, 5.0, 9, 2) + 0.006 * q[0] / 0.25) * (z > 0.3 ? 1 : 0) * Math.min(k * 3, 1);
    return g.vert(q);
  }));
  g.quads(I, 'granite', { wrap: true, flip: true });
  for (const [a_, t_] of [[0.5, 0.90], [2.4, 0.93], [3.9, 0.88], [5.3, 0.92]]) {                // a few flatter faces, as a boulder has
    const n_ = norm([Math.cos(a_), Math.sin(a_), 0.25]), d_ = Math.max(...g.P.map(q => dot(q, n_))) * t_;
    g.warp(q => add(q, mul(n_, -Math.max(0, dot(q, n_) - d_) * 0.8)));
  }
  g.warp(q => add(q, mul(vn(q, 30.0, 4), 0.0012 * smooth((Math.hypot(q[0], q[1]) - 0.15) / 0.03))));
  G.add(g);
  // kakei: an upright culm behind the basin, a thinner pipe through it ending over the hollow
  const py = 0.405, pr = 0.035, sz = 0.640, sr = 0.0175, tilt = 4.0 * Math.PI / 180;
  G.add(kit.culm(0.75 + 0.06, pr, { sides: 14, nodes: [0.11, 0.33, 0.56, 0.80], top: 'node', rand: rng }).move(0, py, -0.06));
  const tipY = 0.012, slen = (py + pr + 0.055 - tipY) / Math.cos(tilt);
  const sp = kit.culm(slen, sr, { sides: 10, nodes: [0.035, 0.215, 0.39], top: 'bore', cut: 1.0, cutDir: Math.PI / 2, bore: 0.09, bottom: 'flat', rand: rng, ridge: 0.07 });
  const Mt = M4.mul(M4.translate(0, py + pr + 0.055, sz + (py + pr + 0.055 - tipY) * Math.tan(tilt)), M4.rotate('x', Math.PI / 2 + tilt));
  G.add(sp, Mt);                                                                                  // the pipe's +z now runs toward -y, dipping 4 degrees
  const tip = M4.apply(Mt, [0, -sr, slen - 2 * sr]), jz = M4.apply(Mt, [0, 0, pr + 0.055])[2];
  for (const dz of [-0.032, 0.032]) G.add(kit.lashing(pr * 1.01, { turns: 3, cord: 0.0038, sides: 10 }).move(0, py, jz + dz));
  G.add(kit.knot(0.009, { tails: 0.06, rand: rng }).move(0, py - pr - 0.005, jz - 0.034));
  // hishaku: the ladle's cup upside-down on the rim, its handle across the hollow to the far rim
  const Lm = kit.mesh(), cr = 0.035, chh = 0.062;
  Lm.add(kit.culm(chh, cr, { sides: 14, nodes: [chh - 0.012], top: null, ridge: 0.04, extra: 1.0, rand: rng }));
  Lm.add(kit.lathe([[cr, chh], [cr * 0.9, chh + 0.002], [0, chh + 0.0025]], 14, { mat: 'bamboo', axis: 'z' }));     // the closed end, now on top
  Lm.add(kit.lathe([[cr, 0.0], [cr - 0.004, 0.0], [cr - 0.004, 0.012]], 14, { mat: 'bamboo', axis: 'z' }).flip());   // the wall's thickness at the mouth
  const hl = 0.40;
  Lm.add(kit.beam(hl, 0.012, 0.0065, { grain: [1, 0, 0], r: 0.002, seg: [4, 1, 1], mat: 'bamboo', rand: rng }).move(hl / 2 - cr + 0.004, 0, 0).rot('y', 5.2).move(0, 0, chh * 0.52));
  G.add(Lm.rot('z', 188).move(0.186, -0.045, rim + 0.003));
  // where the water stands and where the spout's thread leaves it
  const e1 = G.vert(tip), e2 = G.vert([0, 0, rim - 0.02]);
  G.tag('name', 'basin_spout_tip', [e1]).tag('name', 'basin_water', [e2]).tag('part', 'basin', [e1, e2]);
  detail.gltf = { nodes: { basin: { extras: { rim, water_level: rim - 0.02, hollow_radius: 0.15 } } } };
  return G.zUp().part('basin').build({ defaults: { ao: -1, tint: [1, 1, 1] } });
};

// ------------------------------------------------------------------ 4. deer scarer (shishi-odoshi)
const deerScarer = ({ kit, detail }) => {
  const { M4 } = kit, rng = kit.rng(4), G = kit.mesh(), PIV = 0.25, REST = 38.0 * Math.PI / 180;
  for (const sx of [-0.09, 0.09]) {
    G.add(kit.culm(0.60 + 0.06, 0.025, { sides: 10, nodes: [0.115 + 0.2 * sx, 0.385 + 0.25 * sx, 0.648], mat: 'bamboo_dry', top: 'node', rand: rng }).rot('z', rng() * 360).move(sx, 0, -0.06));
    G.add(kit.lashing(0.0255, { turns: 2, cord: 0.003, sides: 8 }).move(sx, 0, PIV - 0.022)); G.add(kit.lashing(0.0255, { turns: 2, cord: 0.003, sides: 8 }).move(sx, 0, PIV + 0.022));
  }
  G.add(kit.tube([[-0.135, 0, PIV], [0.135, 0, PIV]], 0.0065, { sides: 8, mat: 'bamboo_dry' }));                 // the cross-pin
  // the rocking arm, modelled level about its pivot (closed end toward the front, -y), then turned to its rest
  const A = kit.mesh(), ar = 0.030;
  const arm = kit.culm(0.60, ar, { sides: 14, nodes: [0.014, 0.225, 0.43], mat: 'bamboo_dry', top: 'bore', cut: 1.15, cutDir: Math.PI / 2, bore: 0.10, rand: rng });
  arm.add(kit.lathe([[0, -0.001], [ar * 0.6, -0.002], [ar * 0.93, 0.0], [ar, 0.004]], 14, { mat: 'bamboo_dry', axis: 'z' }));     // the node closing the striking end
  A.add(arm.rot('x', -90).move(0, -0.20, 0));
  A.xf(M4.mul(M4.translate(0, 0, PIV), M4.rotate('x', REST)));                                    // at rest: open end up, closed end down on the stone
  G.add(A.part('deer_scarer_arm'));
  const c = Math.cos(REST), s = Math.sin(REST), rest = (y, z) => [0, y * c - z * s, PIV + y * s + z * c];
  const strike = rest(-0.20, -ar);
  const st = kit.stone(0.38, 0.30, 0.14, { r: 0.035, seg: [4, 3, 1], seed: 71, lump: 0.014, rough: 0.004, flatTop: 0.95, mat: 'stone_dark', cuts: 6, taper: 0.16, wob: 0.12 });
  G.add(st.rot('z', 12).move(0.01, strike[1] - 0.045, strike[2] - st.bbox().max[2] - 0.001));
  const mouth = rest(0.40 - ar * 1.15, 0.0);
  // feed: an upright culm behind, a thin pipe through it ending 0.12 above the raised mouth
  const fy = 0.80, fr = 0.030, sr = 0.0165, tilt = 5.0 * Math.PI / 180, ftip = [0, mouth[1] + 0.035, mouth[2] + 0.12 + sr];
  G.add(kit.culm(0.86 + 0.06, fr, { sides: 12, nodes: [0.14, 0.40, 0.63, 0.905], top: 'node', rand: rng }).move(0, fy, -0.06));
  const slen = (fy + fr + 0.05 - ftip[1]) / Math.cos(tilt);
  const Mt = M4.mul(M4.translate(0, fy + fr + 0.05, ftip[2] + (fy + fr + 0.05 - ftip[1]) * Math.tan(tilt)), M4.rotate('x', Math.PI / 2 + tilt));
  G.add(kit.culm(slen, sr, { sides: 10, nodes: [0.03, 0.24, 0.45], top: 'bore', cut: 1.0, cutDir: Math.PI / 2, bore: 0.08, bottom: 'flat', rand: rng, ridge: 0.07 }), Mt);
  const feed = M4.apply(Mt, [0, -sr, slen - 2 * sr]), jz = M4.apply(Mt, [0, 0, 0.05 + fr])[2];
  for (const dz of [-0.029, 0.029]) G.add(kit.lashing(fr * 1.01, { turns: 3, cord: 0.0036, sides: 10 }).move(0, fy, jz + dz));
  G.add(kit.knot(0.008, { tails: 0.05, rand: rng }).move(0, fy - fr - 0.004, jz - 0.02));
  for (const f of G.F) f.part ??= 'deer_scarer';
  const e = G.vert(feed); G.tag('name', 'deer_scarer_feed_tip', [e]).tag('part', 'deer_scarer', [e]);
  // the arm's node: on the pivot axis (x), at its rest rotation; the page animates rotation.x from there
  const page = q => [q[0], q[2], -q[1]];
  detail.gltf = { nodes: { deer_scarer_arm: { parent: 'deer_scarer', translation: [0, PIV, 0], rotation: [REST, 0, 0], extras: { rest_rotation_x: REST, dump_rotation_x: -24 * Math.PI / 180, open_end_local: [0, 0, -0.40], closed_end_local: [0, 0, 0.20] } },
    deer_scarer: { extras: { pivot_height: PIV, mouth_at_rest: page(mouth).map(v => +v.toFixed(4)), strike_point: page(strike).map(v => +v.toFixed(4)) } } } };
  return G.zUp().build({ defaults: { ao: -1, tint: [1, 1, 1] } });
};

// ------------------------------------------------------------------ 5. fence panel (kenninji-gaki), a 1.8 m module
const fencePanel = ({ kit }) => {
  const rng = kit.rng(5), G = kit.mesh(), Wd = 1.80, H = 1.75, pr = 0.045, x0 = pr - 0.004, x1 = Wd - pr + 0.004, ns = 42, pitch = (x1 - x0) / ns;
  let xs = [x0]; for (let k = 0; k < ns; k++) xs.push(xs[xs.length - 1] + pitch * (1 + 0.16 * (rng() - 0.5)));
  xs = xs.map(x => x0 + (x - x0) * (x1 - x0) / (xs[xs.length - 1] - x0));
  const zrow = [-0.08, 0.09, H - 0.085, H - 0.035];                                              // below ground, clear of the first rail, under the cap, inside the cap
  for (let k = 0; k < ns; k++) {                                                                 // split-bamboo slats: flat arcs of four facets, edge to edge
    const a = xs[k], b = xs[k + 1], w = b - a, d = 0.010 + 0.005 * rng(), y0 = 0.003 * (rng() - 0.5), lean = 0.0015 * (rng() - 0.5), u0 = rng() * 3, v0 = rng() * 3;
    const rows = zrow.map(z => { const xo = lean * z / H; return [[a + xo, y0, z], [a + w * 0.2 + xo, y0 - d * 0.72, z], [a + w * 0.5 + xo, y0 - d, z], [a + w * 0.8 + xo, y0 - d * 0.72, z], [b + xo, y0, z]]; });
    const uv = zrow.map(z => [0, 0.25, 0.5, 0.75, 1].map(t => [u0 + t * w * 1.15, v0 + z]));
    const I = G.grid(rows, 'bamboo_dry', { uv }); G.tag('ao', 0.4, I[I.length - 1]);
  }
  G.grid([[[x1, 0.004, -0.08], [x0, 0.004, -0.08]], [[x1, 0.004, H - 0.035], [x0, 0.004, H - 0.035]]], 'bamboo_dry');   // closes the back
  const halfRound = (Lh, r, nseg, nf) => {                                                       // a split culm along +x, round side toward -y
    const g = kit.mesh(), u0 = rng() * 3, v0 = rng() * 3, rows = [], uv = [];
    for (let i = 0; i <= nseg; i++) { const x = Lh * i / nseg; rows.push(Array.from({ length: nf + 1 }, (_, j) => [x, -r * Math.sin(Math.PI * j / nf), -r * Math.cos(Math.PI * j / nf)])); uv.push(Array.from({ length: nf + 1 }, (_, j) => [u0 + Math.PI * r * j / nf, v0 + x])); }
    g.grid(rows, 'bamboo_dry', { uv, flip: true }); return g;
  };
  [0.20, 0.62, 1.04, 1.46].forEach((z, k) => {                                                   // four rails across the front, tied with cord
    const rr = 0.021 + 0.002 * rng(), tiltz = 0.004 * (rng() - 0.5);
    G.add(halfRound(x1 - x0 + 0.012, rr, 4, 4).rot('y', -tiltz / Wd * 180 / Math.PI).move(x0 - 0.006, -0.012, z));
    for (let i = 0; i < 5; i++) {
      const x = 0.20 + 0.35 * i + 0.03 * (rng() - 0.5) + (k % 2 ? 0.09 : 0.0), kn = kit.mesh();
      const loop = []; for (const a of [0.15, 1.0, Math.PI / 2, Math.PI - 1.0, Math.PI - 0.15]) for (const t of [0, 1]) loop.push([-0.004 + 0.008 * t, -(rr + 0.002) * Math.sin(a), -(rr + 0.002) * Math.cos(a)]);
      kn.grid([loop.filter((_, q) => q % 2 === 0), loop.filter((_, q) => q % 2 === 1)], 'cord', { flip: true });
      kn.add(kit.lathe([[0, -0.008], [0.0075, 0.0], [0, 0.008]], 4, { mat: 'cord', axis: 'z' }).rot('x', 90).move(0, -rr - 0.004, 0.002));
      for (const sgn of [-1, 1]) {
        const tx = sgn * (0.016 + 0.01 * rng()), tz = 0.026 + 0.012 * rng();
        kn.grid([[[0, -rr - 0.006, 0.004], [sgn * 0.004, -rr - 0.007, 0.0]], [[tx, -rr - 0.011, tz], [tx + sgn * 0.004, -rr - 0.010, tz - 0.004]]], 'cord', { flip: sgn < 0 });
      }
      G.add(kn.move(x, -0.012, z));
    }
  });
  const cap = kit.mesh(), rc = 0.040, u0 = rng(), angs = [-100, -66, -33, 0, 33, 66, 100];                 // a split-bamboo cap rail astride the top
  const crow = [0.0, 0.45, 0.9, 1.35, x1 - x0 + 0.01].map(x => angs.map(t => [x, rc * Math.sin(t * Math.PI / 180) * 0.92, rc * Math.cos(t * Math.PI / 180)]));
  cap.grid(crow, 'bamboo_dry', { uv: crow.map(r => angs.map(t => [u0 + (t + 100) * Math.PI / 180 * rc, r[0][0]])), flip: true });
  for (const x of [0.34, 0.86, 1.38]) {
    const loop = []; for (const q of [-100, -50, 0, 50, 100]) for (const t of [-1, 1]) loop.push([x - x0 + 0.005 * t - 0.0025, (rc + 0.0025) * Math.sin(q * Math.PI / 180) * 0.92, (rc + 0.0025) * Math.cos(q * Math.PI / 180)]);
    cap.grid([loop.filter((_, q) => q % 2 === 0), loop.filter((_, q) => q % 2 === 1)], 'cord', { flip: true });
    cap.add(kit.knot(0.008, { tails: 0.05, droop: 0.15, rand: rng }).move(x - x0, -rc * 0.80, rc * 0.55));
  }
  G.add(cap.move(x0 - 0.005, 0.0, H - rc));
  G.add(kit.culm(1.90 + 0.08, pr, { sides: 10, nodes: [0.21, 0.56, 0.93, 1.30, 1.66, 1.966], mat: 'bamboo_dry', top: 'node', rand: rng, extra: 0.5 }).move(0, 0, -0.08));   // the post at the left edge
  return G.zUp().part('fence_panel').build({ defaults: { ao: -1, tint: [1, 1, 1] } });
};

// ------------------------------------------------------------------ 6. veranda (engawa)
const veranda = ({ kit, params: V }) => {
  const { V: { add, sub, mul }, lerp, TAU, M4 } = kit, rng = kit.rng(6), uni = (a, b) => a + (b - a) * rng(), G = kit.mesh();
  const xa = V.xmin, xb = V.xmax, depth = V.depth, top = V.height, Lx = xb - xa, xm = (xa + xb) / 2, edgeD = 0.14, edgeH = 0.15, bt = 0.032;
  // a beam, post or rafter: its own log too (seed), with its points placed across it and down from its upper face for the rings
  const beam = (sx, sy, sz, grain, r, seg) => {
    const m = kit.beam(sx, sy, sz, { grain, r, seg, mat: 'wood', rand: rng }), g = grain.map(Math.abs), ax = g[0] > 0.5 ? [1, 2] : g[1] > 0.5 ? [0, 2] : [0, 1];
    const hiB = Math.max(...m.P.map(q => q[ax[1]])); m.tag('board', rng()); m.P.forEach((q, i) => m.tag('grain', [q[ax[0]], hiB - q[ax[1]]], [i]));
    return m;
  };
  G.add(beam(Lx, edgeD, edgeH, [1, 0, 0], 0.007, [16, 1, 1]).move(xm, -edgeD / 2, top - edgeH / 2));             // the edge beam along the garden side
  // boards along x: separate planks, butt joints staggered, each a little high, low or tilted
  const rowsN = 18, bw = (depth - edgeD) / rowsN, gap = 0.004, zb = top - bt;
  for (let r = 0; r < rowsN; r++) {
    const ya = -edgeD - r * bw - gap / 2, yb = ya - bw + gap; let x = xa, first = true;
    while (x < xb - 1e-6) {
      const ln = uni(2.6, 4.4) * (first ? uni(0.3, 0.9) : 1.0); first = false;
      let xe = Math.min(x + ln, xb); if (xb - xe < 0.9) xe = xb;
      const dz = uni(-0.0016, 0.0012), tilt = uni(-0.004, 0.004), c = 0.003, ph = rng() * 10;
      const prof = [[ya, zb], [ya, top - c], [ya - c, top], [yb + c, top], [yb, top - c], [yb, zb]];
      const nseg = Math.max(2, Math.round((xe - x) / 1.1)), xs = Array.from({ length: nseg + 1 }, (_, i) => lerp(x + 0.001, xe - 0.001, i / nseg));
      const zz = (xx, y, z) => z + (z > zb ? dz + tilt * (y - (ya + yb) / 2) + 0.0008 * Math.sin(xx * 1.7 + ph) : 0);
      const b = kit.mesh(), I = b.grid(prof.map(([y, z]) => xs.map(xx => [xx, y, zz(xx, y, z)])), 'wood', { flip: true });
      b.tag('ao', 0.05, [...I[0], ...I[I.length - 1]]);
      b.face(prof.map(([y, z]) => b.vert([xs[0], y, zz(xs[0], y, z)])).reverse(), 'wood'); b.face(prof.map(([y, z]) => b.vert([xs[nseg], y, zz(xs[nseg], y, z)])), 'wood');
      b.tag('ao', 0.05, [b.count - 12, b.count - 7, b.count - 6, b.count - 1]);
      // each board its own log (Daedala's woodGrain in the page reads these): a seed, and where each point is across the board
      // and how far below its face (the rings are drawn from them)
      const seed = rng(), ym = (ya + yb) / 2; b.tag('board', seed); b.P.forEach((q, i) => b.tag('grain', [q[1] - ym, Math.max(0, top - q[2])], [i]));
      G.add(b.uvGrain([1, 0, 0], [rng() * 4, rng() * 4]));
      x = xe;
    }
  }
  // under the boards: darkness seen through the gaps, the underside of the floor, the house's footing behind
  { const g = kit.mesh(); g.grid([[[xa, -depth, zb + 0.001], [xb, -depth, zb + 0.001]], [[xa, -edgeD, zb + 0.001], [xb, -edgeD, zb + 0.001]]], 'wood'); G.add(g.tag('ao', 0.03).uvGrain([1, 0, 0])); }
  { const g = kit.mesh(); g.grid(Array.from({ length: 4 }, (_, j) => Array.from({ length: 9 }, (_, i) => [lerp(xa, xb, i / 8), lerp(-edgeD, -depth, j / 3), zb - 0.004])), 'wood'); G.add(g.uvGrain([1, 0, 0])); }
  { const g = kit.mesh(); g.grid([zb, 0.25, -0.05].map(z => Array.from({ length: 9 }, (_, i) => [lerp(xa, xb, i / 8), -depth, z])), 'stone_dark'); G.add(g); }
  // short posts on foundation stones under the edge, a bearer and posts further in
  const footing = (x, y, seed, big = true) => {
    const s = kit.stone(big ? 0.34 : 0.28, big ? 0.30 : 0.26, 0.20, { r: 0.07, seg: big ? [2, 2, 1] : [1, 1, 1], seed, lump: 0.022, rough: 0.004, flatTop: 0.7 });
    G.add(s.rot('z', rng() * 360).move(x, y, 0.10 - s.bbox().max[2]));
  };
  const tall = [xa + 0.06, 1.0, xb - 0.06];
  [-4.25, -2.5, -0.75, 2.75, 4.5, 6.25].forEach((x, k) => { G.add(beam(0.11, 0.11, top - edgeH - 0.10 + 0.004, [0, 0, 1], 0.005, [1, 1, 2]).move(x, -edgeD / 2, (top - edgeH + 0.10) / 2)); footing(x, -edgeD / 2, 80 + k); });
  G.add(beam(Lx - 0.1, 0.10, 0.11, [1, 0, 0], 0.005, [8, 1, 1]).move(xm, -1.70, zb - 0.004 - 0.055));
  [-5.5, -2.2, 1.0, 4.3, 7.5].forEach((x, k) => { G.add(beam(0.10, 0.10, zb - 0.114 - 0.09, [0, 0, 1], 0.005, [1, 1, 1]).move(x, -1.70, (zb - 0.114 + 0.09) / 2)); footing(x, -1.70, 90 + k, false); });
  tall.forEach((x, k) => { G.add(beam(0.12, 0.12, 2.50 - 0.10 + 0.002, [0, 0, 1], 0.006, [1, 1, 9]).move(x, -edgeD / 2, (2.50 + 0.10) / 2)); footing(x, -edgeD / 2, 100 + k); });
  const eo = 0.22;                                                                                // how far the eave runs past the deck at each end
  G.add(beam(Lx + 2 * eo, 0.13, 0.25, [1, 0, 0], 0.007, [16, 1, 1]).move(xm, -edgeD / 2, 2.625));
  // the eave from below: rafters, sheathing boards, a lip board, and the first course of tiles
  const tanp = 0.27, pitch = Math.atan(tanp), cp = Math.cos(pitch), sp = Math.sin(pitch), ts = [0, cp, -sp], nsl = [0, sp, cp];
  const zr = y => 2.50 + (0.90 - y) * tanp, base = y => [0, y, zr(y)];
  const rw = 0.048, rh = 0.062, yt = 0.80, nraf = 33, stations = [yt, 0.03, -0.17, -1.65, -depth];
  const xr = Array.from({ length: nraf }, (_, k) => lerp(xa - eo + 0.04, xb + eo - 0.04, k / (nraf - 1)));
  for (const x of xr) {
    const c = 0.004, prof = [[-rw / 2, rh], [-rw / 2, c], [-rw / 2 + c, 0], [rw / 2 - c, 0], [rw / 2, c], [rw / 2, rh]], r = kit.mesh();
    r.grid(prof.map(([a, d]) => stations.map(y => add(add(base(y), [x + a, 0, 0]), mul(nsl, d)))), 'wood', { flip: true });
    r.face(prof.map(([a, d]) => r.vert(add(add(base(yt), [x + a, 0, 0]), mul(nsl, d)))).reverse(), 'wood');
    G.add(r.uvGrain(ts, [rng() * 4, rng() * 4]));
  }
  { const sh = kit.mesh(), cols = [xa - eo]; for (let k = 0; k + 1 < xr.length; k++) cols.push(xr[k], (xr[k] + xr[k + 1]) / 2); cols.push(xr[xr.length - 1], xb + eo);
    sh.grid([yt + 0.02, ...stations.slice(1)].map(y => cols.map(x => add(add(base(y), [x, 0, 0]), mul(nsl, rh)))), 'wood'); G.add(sh.uvGrain([1, 0, 0], [0.3, 0.7])); }
  const lip = beam(Lx + 2 * eo, 0.11, 0.036, [1, 0, 0], 0.004, [16, 1, 1]);                     // the lip board on the rafter ends
  G.add(lip.xf(M4.mul(M4.translate(...add(sub(add(add(base(0.857), [xm, 0, 0]), mul(nsl, rh + 0.018)), mul(ts, 0.055)), [0, 0, 0])), M4.rotate('x', -pitch))));
  const tb = rh + 0.036 + 0.004, yFront = 0.860, nt = Math.round((Lx + 2 * eo) / 0.265), tp = (Lx + 2 * eo) / nt;   // tiles sit on the lip board
  const wave = [[0.0, 0.013], [0.17, 0.002], [0.40, 0.001], [0.60, 0.015], [0.73, 0.043], [0.88, 0.041]];
  const tiles = kit.mesh(), front = base(yFront), back = base(-depth), topRows = [[], []];
  for (let k = 0; k <= nt; k++) for (const [u, h] of (k < nt ? wave : wave.slice(0, 1))) {
    const x = xa - eo + (k + u) * tp;
    topRows[0].push(add(add(front, [x, 0, 0]), mul(nsl, tb + 0.018 + h))); topRows[1].push(add(add(back, [x, 0, 0]), mul(nsl, tb + 0.018 + h)));
  }
  tiles.grid(topRows, 'rooftile', { flip: true });
  for (let k = 0; k < nt; k++) {                                                                   // eave-end tiles: a pendant under each pan, a disc on each roll
    const xk = xa - eo + k * tp, pan = [...wave, [1.0, wave[0][1]]];
    tiles.grid([pan.map(([u, h]) => add(add(add(front, [xk + u * tp, 0, 0]), mul(nsl, tb + 0.018 + h)), mul(ts, 0.002))), pan.map(([u]) => add(add(add(front, [xk + u * tp, 0, 0]), mul(nsl, tb - 0.030 + 0.004 * Math.sin(u * 5.2))), mul(ts, 0.004)))], 'rooftile');
    const cx = xk + 0.80 * tp, cz = tb + 0.018, rd = 0.046, ctr = add(add(add(front, [cx, 0, 0]), mul(nsl, cz)), mul(ts, 0.014));
    const ring = Array.from({ length: 8 }, (_, j) => { const a = TAU * j / 8; return add(add(add(front, [cx + rd * Math.cos(a), 0, 0]), mul(nsl, cz + rd * Math.sin(a))), mul(ts, 0.003)); });
    const I = tiles.grid([ring], 'rooftile'), c = tiles.vert(ctr); tiles.quads([I[0], new Array(8).fill(c)], 'rooftile', { wrap: true, flip: true });
  }
  tiles.grid([[add(add(front, [xa - eo, 0, 0]), mul(nsl, tb)), add(add(front, [xb + eo, 0, 0]), mul(nsl, tb))], [add(add(sub(front, mul(ts, 0.06)), [xa - eo, 0, 0]), mul(nsl, tb)), add(add(sub(front, mul(ts, 0.06)), [xb + eo, 0, 0]), mul(nsl, tb))]], 'rooftile');   // under the overhang
  G.add(tiles);
  const sl = (yFront + depth) / cp, mid = base((yFront - depth) / 2);                             // barge boards close the roof at each end
  for (const x of [xa - eo - 0.013, xb + eo + 0.013]) {
    const bb = beam(sl + 0.02, 0.026, tb + 0.05, [1, 0, 0], 0.004, [4, 1, 1]);
    const Mb = [0, 1, 0, 0, -ts[1], 0, nsl[1], 0, -ts[2], 0, nsl[2], 0, 0, 0, 0, 1];
    G.add(bb.xf(M4.mul(M4.translate(...add(add(mid, [x, 0, 0]), mul(nsl, (tb + 0.05) / 2 - 0.012))), Mb)));
  }
  // the house front at the back of the deck: posts on a sill, a pair of shoji in every bay (frames,
  // a wooden kick panel, kumiko lattice in front of the paper), a head beam and a nageshi over them, a clay wall up to a plate
  // under the rafters
  if (V.house) {
    const yw = -depth + 0.07, zt = zr(-depth) - 0.004, nb = V.bays, bay = Lx / nb, hp = 1.80, zs = top + 0.045, zh = zs + hp, zn = zh + 0.05, zp = zt - 0.15;
    const bar = (x0, x1, y0, y1, z0, z1, mat = 'wood', back = false) => {                        // a plain box, its back left open unless asked
      const b = kit.mesh(), v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]].map(q => b.vert(q));
      for (const f of [[0, 1, 2, 3], [7, 6, 5, 4], [1, 5, 6, 2], [0, 3, 7, 4], [3, 2, 6, 7], ...(back ? [[0, 4, 5, 1]] : [])]) b.face(f.map(i => v[i]).reverse(), mat);
      const ext = [x1 - x0, y1 - y0, z1 - z0], g = ext.indexOf(Math.max(...ext));
      return b.uvGrain(g === 0 ? [1, 0, 0] : g === 1 ? [0, 1, 0] : [0, 0, 1], [rng() * 4, rng() * 4]);
    };
    G.add(beam(Lx, 0.11, 0.045, [1, 0, 0], 0.004, [16, 1, 1]).move(xm, yw, top + 0.0225));                     // sill (shikii), two grooves' worth of wood
    G.add(beam(Lx, 0.11, 0.05, [1, 0, 0], 0.004, [16, 1, 1]).move(xm, yw, zh + 0.025));                       // head (kamoi)
    G.add(beam(Lx, 0.13, 0.11, [1, 0, 0], 0.005, [16, 1, 1]).move(xm, yw + 0.012, zn + 0.13));                // nageshi
    G.add(beam(Lx + 0.12, 0.14, 0.15, [1, 0, 0], 0.005, [16, 1, 1]).move(xm, yw, zt - 0.075));                // plate under the rafters
    for (let k = 0; k <= nb; k++) { const x = Math.min(Math.max(xa + k * bay, xa + 0.06), xb - 0.06); G.add(beam(0.12, 0.12, zt - 0.15 - top, [0, 0, 1], 0.005, [1, 1, 6]).move(x, yw, (top + zt - 0.15) / 2)); }
    for (let k = 0; k < nb; k++) {
      const x0 = xa + k * bay + 0.06, x1 = xa + (k + 1) * bay - 0.06;
      { const w = kit.mesh(); w.grid([[[x0, yw - 0.02, zh + 0.05], [x1, yw - 0.02, zh + 0.05]], [[x0, yw - 0.02, zp], [x1, yw - 0.02, zp]]], 'plaster', { flip: true }); G.add(w); }   // clay wall from the head beam up (the nageshi stands in front of it), facing the garden (+y here)
      const pw = (x1 - x0) / 2 + 0.015;
      for (const [xl, y] of [[x0, yw + 0.016], [x1 - pw, yw - 0.016]]) {                          // two panels on two tracks, overlapping in the middle
        const xr = xl + pw, f = 0.03, kick = 0.20, d = 0.03, y0 = y - d / 2, y1 = y + d / 2;
        G.add(bar(xl, xl + f, y0, y1, zs, zh)); G.add(bar(xr - f, xr, y0, y1, zs, zh));              // stiles
        G.add(bar(xl + f, xr - f, y0, y1, zh - 0.035, zh)); G.add(bar(xl + f, xr - f, y0, y1, zs, zs + kick, 'wood', true));   // top rail; kick panel
        const pz0 = zs + kick, pz1 = zh - 0.035, py = y - 0.004;
        G.grid([[[xl + f, py, pz0], [xr - f, py, pz0]], [[xl + f, py, pz1], [xr - f, py, pz1]]], 'shoji', { uv: [[[0, 0], [1, 0]], [[0, 1], [1, 1]]], flip: true });   // the paper, facing the garden
        for (const t of [0.25, 0.5, 0.75]) { const x = xl + f + (xr - xl - 2 * f) * t; G.add(bar(x - 0.006, x + 0.006, py, py + 0.012, pz0, pz1)); }
        for (let r = 1; r < 9; r++) { const z = pz0 + (pz1 - pz0) * r / 9; G.add(bar(xl + f, xr - f, py, py + 0.012, z - 0.006, z + 0.006)); }
      }
    }
  }
  // the stepping-off stone (kutsunugi-ishi)
  const ks = kit.stone(1.40, 0.68, 0.36, { r: 0.08, seg: [10, 5, 2], seed: 113, lump: 0.034, rough: 0.006, flatTop: 0.93, cuts: 9, taper: 0.17, wob: 0.11, shave: 0.74 });
  G.add(ks.move(1.0, 0.40, 0.30 - ks.bbox().max[2]));
  // every other piece of wood (rafters, sheathing, lip and barge boards, the house front's frames) its own log as well: each
  // connected piece found from the faces, a seed, and its points across it and down from its upper side along its length
  { const parent = G.P.map((_, i) => i), find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    for (const f of G.F) if (f.mat === 'wood') for (let k = 1; k < f.v.length; k++) { const a = find(f.v[0]), b = find(f.v[k]); if (a !== b) parent[b] = a; }
    const pieces = new Map(), tagged = G.A.board ?? new Map();
    for (const f of G.F) if (f.mat === 'wood') for (const v of f.v) if (!tagged.has(v)) { const r = find(v); if (!pieces.has(r)) pieces.set(r, new Set()); pieces.get(r).add(v); }
    for (const vs of pieces.values()) {
      const idx = [...vs], lo = [0, 1, 2].map(c => Math.min(...idx.map(i => G.P[i][c]))), hi = [0, 1, 2].map(c => Math.max(...idx.map(i => G.P[i][c])));
      const ext = [0, 1, 2].map(c => hi[c] - lo[c]), order = [0, 1, 2].sort((a, b) => ext[b] - ext[a]), [, ac, dc] = order;   // along the longest; across the next; down the least
      G.tag('board', rng(), idx); for (const i of idx) G.tag('grain', [G.P[i][ac] - (lo[ac] + hi[ac]) / 2, hi[dc] - G.P[i][dc]], [i]);
    } }
  return G.zUp().part('veranda').build({ defaults: { ao: -1, tint: [1, 1, 1], board: 0, grain: [0, 0] } });
};

// ------------------------------------------------------------------ 7. koi (built y-up: nose at z = +0.275)
const koi = ({ kit }) => {
  const { V: { add, sub, mul, norm, cross, ortho, slerp }, lerp, smooth, curve, TAU } = kit, G = kit.mesh(), Lk = 0.55, Lb = 0.440, zn = Lk / 2;
  const S = [0.0, 0.03, 0.08, 0.15, 0.24, 0.36, 0.50, 0.64, 0.78, 0.90, 1.0];
  const hh = curve(S, [0.005, 0.024, 0.037, 0.048, 0.057, 0.062, 0.057, 0.046, 0.033, 0.025, 0.022]);
  const hw = curve(S, [0.005, 0.021, 0.032, 0.041, 0.047, 0.049, 0.043, 0.031, 0.019, 0.011, 0.0065]);
  const cy = curve(S, [-0.010, -0.007, -0.003, 0.0, 0.001, 0.0, 0.0, 0.002, 0.004, 0.005, 0.005]);
  const n = 18, rings = 28;
  const sect = (s, th) => {
    const c = Math.cos(th), sn = Math.sin(th), x = hw(s) * sn * (1 - 0.16 * Math.max(0, -c) ** 2 + 0.05 * Math.max(0, c) * Math.abs(sn)), y = cy(s) - hh(s) * c;
    const gill = 1 + 0.035 * Math.exp(-(((s - 0.215) / 0.012) ** 2)) * Math.abs(sn) ** 0.5 - 0.02 * Math.exp(-(((s - 0.245) / 0.012) ** 2)) * Math.abs(sn) ** 0.5;
    return [x * gill, cy(s) + (y - cy(s)) * (1 + (gill - 1) * 0.5), zn - s * Lb];
  };
  const ss = Array.from({ length: rings }, (_, i) => 0.012 + (1 - 0.012) * (i / (rings - 1)) ** 1.08);
  const body = kit.mesh(), I = [new Array(n).fill(body.vert([0, cy(0) - 0.001, zn]))], uv = [Array.from({ length: n + 1 }, (_, j) => [0, j / n])];
  for (const s of ss) { I.push(Array.from({ length: n }, (_, j) => body.vert(sect(s, TAU * j / n)))); uv.push(Array.from({ length: n + 1 }, (_, j) => [s * Lb / Lk, j / n])); }
  I.push(new Array(n).fill(body.vert([0, cy(1), zn - Lb - 0.004]))); uv.push(Array.from({ length: n + 1 }, (_, j) => [(Lb + 0.004) / Lk, j / n]));
  body.quads(I, 'koi', { uv, wrap: true, flip: true });
  G.add(body);
  const fin = (P, v) => { const g = kit.mesh(); g.grid(P, 'koi', { uv: P.map(row => row.map(q => [(zn - q[2]) / Lk, v])) }); return g.tag('fin', 1.0); };
  // tail: forked, lobes rounded, in the median plane
  const zr = zn - Lb + 0.022, root = [0, cy(1.0), zr], nb = 11, na = 5;
  const lobe = b => (0.60 + 0.40 * Math.abs(b) ** 1.25) * (1 - 0.30 * smooth((Math.abs(b) - 0.72) / 0.28) ** 2), ang = b => (41 * b + 2) * Math.PI / 180;
  let D = 0; for (let k = 0; k <= 100; k++) { const b = k / 50 - 1; D = Math.max(D, lobe(b) * Math.cos(ang(b))); } D = (Lk / 2 + zr) / D;
  const trows = Array.from({ length: na }, (_, a) => { const t = a / (na - 1); return Array.from({ length: nb }, (_, k) => { const b = 2 * k / (nb - 1) - 1, d = D * lobe(b) * t ** 0.92, y0 = b * hh(0.96) * 0.9 * (1 - t) ** 1.5; return [0.0025 * Math.sin(b * 2.6) * t, root[1] + y0 + Math.sin(ang(b)) * d, zr - Math.cos(ang(b)) * d]; }); });
  { const tail = kit.mesh(); tail.grid(trows, 'koi', { uv: trows.map(row => row.map((q, k) => [(zn - q[2]) / Lk, 0.5 * k / (nb - 1)])) }); G.add(tail.tag('fin', 1.0)); }
  // dorsal: long, tallest toward the front, sweeping back
  { const cols = 10, s0 = 0.355, s1 = 0.735, rows = [[], [], []];
    for (let k = 0; k < cols; k++) { const q = k / (cols - 1), s = lerp(s0, s1, q), h = 0.034 * (q < 0.16 ? (q / 0.16) ** 0.6 : 1 - 0.66 * ((q - 0.16) / 0.84) ** 0.75), bp = [0, cy(s) + hh(s) - 0.004, zn - s * Lb];
      for (let a = 0; a < 3; a++) { const t = a / 2; rows[a].push(add(bp, [0.002 * Math.sin(q * 9) * t, (h + 0.004) * t, -(0.020 + 0.012 * q) * t ** 1.3])); } }
    G.add(fin(rows, 0.5)); }
  // anal fin
  { const rows = [[], [], []];
    for (let k = 0; k < 4; k++) { const q = k / 3, s = lerp(0.725, 0.815, q), h = 0.034 * (1 - q) ** 0.7 * (0.35 + 0.65 * Math.min(1, q * 4 + 0.5)), bp = [0, cy(s) - hh(s) + 0.004, zn - s * Lb];
      for (let a = 0; a < 3; a++) rows[a].push(add(bp, [0, -(h + 0.004) * a / 2, -0.018 * (a / 2) ** 1.2])); }
    G.add(fin(rows, 0.0).flip()); }
  // paired fins: broad rounded fans, pectorals low behind the gill covers, pelvics under the belly
  const fan = (s, th, lead, trail, length, rootW, cols, rowsN, v) => {
    for (const sgn of [1, -1]) {
      const b0 = sect(s, sgn > 0 ? th : TAU - th); b0[0] -= sgn * 0.003;
      const a = norm([lead[0] * sgn, lead[1], lead[2]]), b = norm([trail[0] * sgn, trail[1], trail[2]]), P = [];
      for (let r = 0; r < rowsN; r++) { const t = r / (rowsN - 1); P.push(Array.from({ length: cols }, (_, c) => { const q = c / (cols - 1), d = slerp(a, b, q), ln = length * (0.72 + 0.28 * Math.sin(Math.PI * q ** 0.8)) * (1 - 0.25 * q);
        const p = add(add(b0, mul([0, 0, -rootW * q], 1 - t)), mul(d, ln * t ** 0.9)); p[1] -= 0.004 * Math.sin(Math.PI * t) * (1 - q); return p; })); }
      const g = fin(P, sgn > 0 ? v : 1 - v); G.add(sgn > 0 ? g : g.flip());
    }
  };
  fan(0.262, 58 * Math.PI / 180, [0.92, -0.22, -0.32], [0.34, -0.20, -0.92], 0.100, 0.018, 7, 4, 0.16);
  fan(0.53, 24 * Math.PI / 180, [0.62, -0.62, -0.48], [0.10, -0.34, -0.94], 0.050, 0.012, 4, 3, 0.07);
  // eyes (dark through the occlusion colour) and two short barbels
  for (const sgn of [1, -1]) {
    const th = 108 * Math.PI / 180, s = 0.088, c = sect(s, sgn > 0 ? th : TAU - th);
    const nrm = norm(add(norm(sub(c, [0, cy(s), zn - s * Lb])), [0, 0, 0.35])), a = ortho(nrm), b = cross(nrm, a), e = kit.mesh(), R = 0.0085;
    const EI = [[1.0, -0.001], [0.72, 0.0026], [0.38, 0.0042]].map(([k, h]) => Array.from({ length: 8 }, (_, j) => e.vert(add(add(c, mul(add(mul(a, Math.cos(TAU * j / 8)), mul(b, Math.sin(TAU * j / 8))), R * k)), mul(nrm, h)))));
    const cc = e.vert(add(c, mul(nrm, 0.0047))), euv = [s * Lb / Lk, sgn > 0 ? 0.3 : 0.7];
    e.quads([...EI, new Array(8).fill(cc)], 'koi', { uv: Array.from({ length: 4 }, () => new Array(9).fill(euv)), wrap: true });
    e.tag('ao', 0.55, EI[0]); e.tag('ao', 0.04, [...EI[1], ...EI[2], cc]); G.add(e);
    const m = sect(0.02, sgn > 0 ? 40 * Math.PI / 180 : TAU - 40 * Math.PI / 180);
    const bb = kit.tube([m, add(m, [sgn * 0.006, -0.008, -0.004]), add(m, [sgn * 0.009, -0.016, -0.012])], [0.0016, 0.0013, 0.0006], { sides: 3, mat: 'koi', caps: false });
    for (const f of bb.F) f.uv = f.v.map(() => [0.02, sgn > 0 ? 0.1 : 0.9]);
    G.add(bb);
  }
  return G.part('koi').build({ defaults: { ao: -1, tint: [1, 1, 1] } });
};

// ------------------------------------------------------------------ 8. water lily: pad and flower
const lilyPad = ({ kit }) => {
  const G = kit.mesh(), R = 0.11, n = 36, notch = 9 * Math.PI / 180, rr = [0.10, 0.30, 0.52, 0.72, 0.88, 0.97, 1.0];
  const c = G.vert([0, 0, 0.0030]), I = [new Array(n + 1).fill(c)];
  for (const f of rr) I.push(Array.from({ length: n + 1 }, (_, j) => {
    const q = j / n, a = -Math.PI / 2 + notch + (2 * Math.PI - 2 * notch) * q, edge = Math.min(q, 1 - q) * n;     // the notch opens toward the front (-y)
    const rad = R * f * (1 + 0.022 * Math.sin(3 * a + 1.0) * f + 0.014 * Math.sin(7 * a + 2.0) * f) * (1 - 0.10 * f * f * Math.max(0, 1 - edge / 2.2) ** 2);
    const vein = 0.0017 * (j % 2 === 0 ? 1 : -1) * Math.max(0, Math.sin(Math.PI * Math.min(f * 1.15, 1.0))) ** 0.8;
    const z = 0.0030 + vein - 0.0012 * f + 0.0045 * f ** 5 + 0.0020 * f ** 3 * Math.sin(5 * a + 0.7) + 0.0012 * f ** 3 * Math.sin(11 * a);
    return G.vert([rad * Math.cos(a), rad * Math.sin(a), Math.max(z, 0.0012)]);
  }));
  G.quads(I, 'lily', { flip: true });
  for (const f of G.F) f.uv = f.v.map(i => [G.P[i][0] / (2 * R) + 0.5, G.P[i][1] / (2 * R) + 0.5]);
  return G.zUp().part('lily_pad').build({ defaults: { ao: -1, tint: [1, 1, 1] } });
};
const lilyFlower = ({ kit }) => {
  const rng = kit.rng(8), uni = (a, b) => a + (b - a) * rng(), G = kit.mesh(), cs = [-1.0, -0.5, 0.0, 0.5, 1.0];
  const petal = (length, width, elev, curl, r0, z0, cup, twist) => {
    const rows = [], na = 5;
    for (let i = 0; i < na; i++) {
      const t = i / (na - 1), w = width * Math.sin(Math.PI * Math.min(t * 0.60 + 0.10, 1.0)) ** 0.75 * (1 - t ** 4.0) + 0.0002;
      let r = r0, z = z0;                                                                          // the midrib leaves at elev and curls upward
      for (let k = 0; k < 20; k++) { const a = (elev + curl * (t * (k + 0.5) / 20) ** 1.4) * Math.PI / 180; r += length * t / 20 * Math.cos(a); z += length * t / 20 * Math.sin(a); }
      const a = (elev + curl * t ** 1.4) * Math.PI / 180, up = [-Math.sin(a), 0, Math.cos(a)];
      rows.push(cs.map(c => { const k = cup * w * c * c * (1 - 0.6 * t); return [r + up[0] * k, c * w / 2, z + up[2] * k]; }));
    }
    const g = kit.mesh(), I = rows.slice(0, -1).map(row => row.map(p => g.vert(p))), tip = g.vert(rows[na - 1][2]); I.push(new Array(cs.length).fill(tip));
    g.quads(I, 'flower', { uv: Array.from({ length: na }, (_, i) => cs.map(c => [0.5 + c * 0.5 * (1 - i / (na - 1)), i / (na - 1)])), flip: true });
    return g.rot('x', twist);
  };
  for (const [cnt, ln, wd, el, cu, r0, z0, cup, ph] of [[9, 0.057, 0.026, 10, 22, 0.006, 0.004, 0.40, 0.0], [9, 0.049, 0.023, 30, 24, 0.007, 0.007, 0.45, 0.5], [7, 0.037, 0.018, 50, 24, 0.010, 0.010, 0.50, 0.25]])
    for (let k = 0; k < cnt; k++) { const a = 360 * (k + ph) / cnt + uni(-5, 5); G.add(petal(ln * uni(0.93, 1.05), wd, el + uni(-4, 4), cu, r0, z0, cup, uni(-6, 6)).rot('z', a)); }
  // the yellow heart: a low dome with a ring of stamens
  const c = kit.lathe([[0.0125, 0.008], [0.0120, 0.016], [0.0075, 0.021], [0, 0.022]], 8, { mat: 'flower', axis: 'z' });
  for (let k = 0; k < 11; k++) { const a = 2 * Math.PI * k / 11, d = [Math.cos(a), Math.sin(a), 0], b = [d[0] * 0.0105, d[1] * 0.0105, 0.015], s = 0.0150 + 0.002 * rng(), tz = 0.0255 + 0.003 * rng(); c.add(kit.tube([b, [d[0] * s, d[1] * s, tz]], [0.0026, 0.0011], { sides: 3, mat: 'flower', caps: false })); }
  G.add(c.tag('tint', [1.0, 0.74, 0.10]));
  G.add(kit.lathe([[0, 0.0], [0.012, 0.003], [0.011, 0.009]], 8, { mat: 'flower', axis: 'z' }).tag('tint', [0.75, 0.80, 0.45]));      // the base under the petals
  return G.zUp().part('lily_flower').build({ defaults: { ao: -1, tint: [1, 1, 1] } });
};

// ------------------------------------------------------------------ 9. stone post
const stonePost = ({ kit }) => {
  const { V: { add, mul } } = kit, vn = kit.noise.vec;
  const g = kit.prism(4, [[0.127 * 1.03, -0.03], [0.127 * 1.015, 0.03], [0.127, 0.22], [0.127 * 0.985, 0.462], [0.118, 0.476], [0.062, 0.520], [0.018, 0.546], [0, 0.550]], { mat: 'granite', mids: [0.33, 0.67], e: 0.016, rot: Math.PI / 4, axis: 'z' });
  g.warp(p => add(add(add(p, mul(vn(p, 7.0, 12), 0.004)), mul(vn(p, 22.0, 13), 0.0018)), [0.012 * p[2] / 0.55, -0.006 * p[2] / 0.55, 0]));
  return g.zUp().part('stone_post').build({ defaults: { ao: -1, tint: [1, 1, 1] } });
};

// ------------------------------------------------------------------ occlusion
// Sky visibility within `dist` from each point: rays over the hemisphere round its normal (cosine-weighted, a Fibonacci spiral
// turned a little at every point so neighbours do not band) against input(1) (the prop and the ground it stands on). Points
// no ray leaves (buried in another part or under the ground) take the mean of their neighbours, a little darker. Then the `ao` tag overrides where it is set (>= 0) and `tint` multiplies: COLOR_0 for the page.
export const occlusion = ({ n, P, N, Cd, input, detail, params: p }) => {
  const occ = input(1), geo = occ.geo, K = p.rays, dirs = [];
  const ao = geo.points.has('ao') ? geo.points.data('ao') : null, tint = geo.points.has('tint') ? geo.points.data('tint') : null;
  for (let k = 0; k < K; k++) { const u = (k + 0.5) / K, r = Math.sqrt(u), a = k * 2.399963229728653; dirs.push([r * Math.cos(a), r * Math.sin(a), Math.sqrt(Math.max(0, 1 - u))]); }
  const val = new Float32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2]; if (!(Math.hypot(nx, ny, nz) > 0.5)) { val[i] = 1; continue; }
    const t = Math.abs(nx) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    let bx = ny * t[2] - nz * t[1], by = nz * t[0] - nx * t[2], bz = nx * t[1] - ny * t[0]; const bl = Math.hypot(bx, by, bz); bx /= bl; by /= bl; bz /= bl;
    const cx = ny * bz - nz * by, cy = nz * bx - nx * bz, cz = nx * by - ny * bx, tw = ((i * 0.6180339887) % 1) * 6.283185307, ct = Math.cos(tw), st = Math.sin(tw);
    const ox = P[i * 3] + nx * p.eps, oy = P[i * 3 + 1] + ny * p.eps, oz = P[i * 3 + 2] + nz * p.eps;
    let open = 0;
    for (const [d0, d1, d2] of dirs) {
      const a = d0 * ct - d1 * st, b = d0 * st + d1 * ct;
      const wx = (bx * a + cx * b + nx * d2) * p.dist, wy = (by * a + cy * b + ny * d2) * p.dist, wz = (bz * a + cz * b + nz * d2) * p.dist;
      if (!occ.intersect(ox, oy, oz, wx, wy, wz)) open++;
    }
    val[i] = open / K > 0.004 ? open / K : -1;
  }
  let tris = 0; for (let q = 0; q < geo.primCount; q++) if (geo.vertPoint[geo.primStart[q]] < n) tris += geo.primStart[q + 1] - geo.primStart[q] - 2;
  detail.triangles = tris;
  // buried points: from their live neighbours (edges of the polygons), inward
  const nb = Array.from({ length: n }, () => []);
  for (let q = 0; q < geo.primCount; q++) { const a = geo.primStart[q], b = geo.primStart[q + 1]; for (let k = a; k < b; k++) { const u = geo.vertPoint[k], v = geo.vertPoint[k + 1 < b ? k + 1 : a]; if (u < n && v < n) { nb[u].push(v); nb[v].push(u); } } }
  // copies of one point (split where uvs differ) are neighbours too
  { const at = new Map(); for (let i = 0; i < n; i++) { const key = `${Math.round(P[i * 3] * 1e5)},${Math.round(P[i * 3 + 1] * 1e5)},${Math.round(P[i * 3 + 2] * 1e5)}`; const j = at.get(key); if (j === undefined) at.set(key, i); else { nb[i].push(j); nb[j].push(i); } } }
  for (let it = 0; it < 24; it++) {
    const upd = []; for (let i = 0; i < n; i++) if (val[i] < 0) { let s = 0, c = 0; for (const j of nb[i]) if (val[j] >= 0) { s += val[j]; c++; } if (c) upd.push([i, s / c * 0.92]); }
    if (!upd.length) break; for (const [i, v] of upd) val[i] = v;
  }
  for (let i = 0; i < n; i++) {
    let v = val[i] < 0 ? 0.3 : val[i]; v = p.floor + (1 - p.floor) * Math.min(1, Math.max(0, v));
    if (ao && ao[i] >= 0) v = ao[i];
    for (let c = 0; c < 3; c++) Cd[i * 3 + c] = v * (tint ? tint[i * 3 + c] : 1);
  }
};
// a square of ground under a prop, as something the rays meet
const groundPlane = ({ params: p }) => ({ P: [-p.r, p.y, -p.r, p.r, p.y, -p.r, p.r, p.y, p.r, -p.r, p.y, p.r], polys: [[0, 3, 2, 1]] });

// name, builder, AO distance, ground height (null: none), floor of the occlusion, triangle budget, params
export const PROPS: [string, Function, number, number | null, number, number, Record<string, any>][] = [
  ['lantern', lantern, 0.4, 0, 0, 9000, {}],
  ['bridge', bridge, 0.6, -L.BRIDGE.thick - 0.60, 0, 3000, { width: L.BRIDGE.width, thick: L.BRIDGE.thick }],
  ['basin', basin, 0.45, 0, 0, 6000, {}],
  ['deer_scarer', deerScarer, 0.35, 0, 0, 4000, {}],
  ['fence_panel', fencePanel, 0.4, 0, 0, 2500, {}],
  ['veranda', veranda, 1.4, 0, 0, 20000, { xmin: L.VERANDA.xmin, xmax: L.VERANDA.xmax, depth: L.VERANDA.depth, height: L.VERANDA.height, house: true, bays: 8 }],
  ['koi', koi, 0.12, null, 0, 1800, {}],
  ['lily_pad', lilyPad, 0.05, null, 0, 500, {}],
  ['lily_flower', lilyFlower, 0.05, null, 0.45, 900, {}],
  ['stone_post', stonePost, 0.4, 0, 0, 300, {}],
];
// placeholder looks per material slot (the page makes its own shaders by slot name; these are for other viewers)
export const MATERIALS = {
  granite: { color: [0.43, 0.42, 0.40], roughness: 0.85 }, stone_dark: { color: [0.14, 0.14, 0.15], roughness: 0.8 }, wood: { color: [0.36, 0.22, 0.12], roughness: 0.7 },
  bamboo: { color: [0.30, 0.42, 0.14], roughness: 0.45 }, bamboo_dry: { color: [0.62, 0.49, 0.27], roughness: 0.55 }, cord: { color: [0.025, 0.022, 0.02], roughness: 0.9 },
  plaster: { color: [0.85, 0.82, 0.75], roughness: 0.9 }, shoji: { color: [0.86, 0.83, 0.74], roughness: 0.9 }, rooftile: { color: [0.10, 0.11, 0.125], roughness: 0.45 }, paper: { color: [0.95, 0.86, 0.66], roughness: 0.9 },
  copper: { color: [0.72, 0.43, 0.25], roughness: 0.4, metalness: 1 }, koi: { color: [0.92, 0.42, 0.14], roughness: 0.35, doubleSided: true },
  lily: { color: [0.13, 0.33, 0.10], roughness: 0.4, doubleSided: true }, flower: { color: [0.97, 0.80, 0.86], roughness: 0.5, doubleSided: true },
};

/** Every prop as a node with its occlusion baked into Cd; returns { name: node }. */
export function buildProps(g: any, rays = 96) {
  return g.once('props', () => {
    const out: Record<string, any> = {};
    for (const [name, code, dist, ground, floor, , params] of PROPS) {
      const raw = g.generate(`prop_${name}`, { params, code });
      const occluder = ground === null ? raw : g.merge(`prop_${name}_stage`, [raw, g.generate(`prop_${name}_ground`, { params: { y: ground, r: 60 }, code: groundPlane })]);
      out[name] = g.wrangle(`prop_${name}_ao`, [raw, occluder], { reads: ['P', 'N'], writes: { Cd: 'f32x3' }, params: { dist, floor, rays, eps: 0.0006 }, code: occlusion });
    }
    return out;
  });
}

export default graph('garden-props', g => {
  const props = buildProps(g, 32);
  for (const [name, , , , , budget] of PROPS) {
    g.assert(`${name}_budget`, props[name], { expect: `detail.triangles <= ${budget}` });
  }
  g.assert('lantern_size', props.lantern, { expect: ['abs(bbox.max.y - 0.851) < 0.02', 'bbox.min.y > -0.01', 'abs(bbox.size.x - 0.78) < 0.06'] });
  g.assert('koi_length', props.koi, { expect: 'abs(bbox.size.z - 0.55) < 0.01' });
});

// ------------------------------------------------------------------ tiles for the props: wood (0.60 m) and plaster (1.0 m)
// A tile is a height field one unit square (x = u across, z = v up the image, 1024 cells a side) whose layers a fieldwrangle
// fills from noise that repeats every whole tile (tnoise, tfbm, tcellular): colour (sRGB, as the page reads _c), a relief in
// millimetres, roughness. A second wrangle takes the relief's slope over the tile's real size (wrapping round its edges) as
// the normal. Wood: weathered, silvering timber, growth rings across u (grain along v, as the props' wood uvs run), the rings
// flowing round three knots, latewood ridges, fibres, pores and checks. Plaster: a warm clay wall, trowel marks, sand and
// grit, pocks, cracks and hairlines, chopped straw.
const hex = (h: string) => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16) / 255);
const woodTile = ({ n, x, z, cr, cg, cb, relief, rough, tnoise, smooth, params: p }) => {
  const sm = (t, a, b) => (a < b ? smooth(a, b, t) : 1 - smooth(b, a, t)), mixc = (k, a, b) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const ramp = (t, stops) => { if (t <= stops[0][0]) return stops[0][1]; for (let k = 1; k < stops.length; k++) if (t <= stops[k][0]) return mixc((t - stops[k - 1][0]) / (stops[k][0] - stops[k - 1][0]), stops[k - 1][1], stops[k][1]); return stops[stops.length - 1][1]; };
  const wrap = d => d - Math.round(d), C = p.col, K = 44;
  for (let i = 0; i < n; i++) {
    const u = x[i], v = z[i];
    const wig = tnoise(u, v, 3, 1, 0.3), wid = tnoise(u, v, 9, 1, 1.3);                                  // the grain wanders; ring widths vary across
    let t = u * K + (wig - 0.5) * 5 + (wid - 0.5) * 6, kmask = 0, kring = 0;
    for (const [ku, kv, kr] of p.knots) {                                                               // rings flow round the knots
      const du = wrap(u - ku), dv = wrap(v - kv), d = Math.sqrt(du * du + dv * dv * 0.4);
      t -= du * K * 0.92 * Math.exp(-((d / (kr * 3.2)) ** 2));
      const m = sm(d, kr * 1.05, kr * 0.80); kmask = Math.max(kmask, m); kring = Math.max(kring, (Math.sin(d / kr * 9) * 0.5 + 0.5) * m);
    }
    const fr = t - Math.floor(t), late = sm(fr, 0.50, 0.86) * sm(fr, 1.0, 0.93), ridge = sm(fr, 0.55, 0.82) * sm(fr, 1.0, 0.90);
    const fibc = tnoise(u, v, 330, 3, 2.0), fib2 = tnoise(u, v, 120, 4, 2.2), pore = sm(tnoise(u, v, 200, 10, 2.3), 0.64, 0.72);
    const cn = tnoise(u, v, 64, 1, 2.6), chk = sm(Math.abs(cn - 0.5), 0.010, 0.002) * sm(tnoise(u, v, 4, 3, 2.8), 0.60, 0.70);   // weather checks: thin slits along the grain
    const silver = sm(tnoise(u + 0.08 * (tnoise(u, v, 8, 3, 3.2) - 0.5), v, 3, 1, 3.0), 0.36, 0.66);
    let col = ramp(late, [[0, C.early], [0.5, C.mid], [1, C.late]]);
    col = mixc(silver * 0.62, col, ramp(late, [[0, C.silver], [1, C.silverLate]]));
    const sh = fibc * 0.30 + fib2 * 0.35 + 0.68; col = col.map(c => c * sh);
    col = mixc(pore * 0.35, col, C.pore);
    col = mixc(kmask, col, ramp(kring, [[0, C.knotDark], [1, C.knot]]));
    col = mixc(chk * 0.85, col, C.check);
    cr[i] = col[0]; cg[i] = col[1]; cb[i] = col[2];
    relief[i] = ridge * 0.30 + (fibc - 0.5) * 0.10 + (fib2 - 0.5) * 0.10 - chk * 0.9 + kmask * 0.3 - pore * 0.06;
    rough[i] = 0.82 - late * 0.08 + silver * 0.05 - kmask * 0.1;
  }
};
const plasterTile = ({ n, nx, x, z, cr, cg, cb, relief, rough, tnoise, tfbm, tcellular, rand, smooth, params: p }) => {
  const sm = (t, a, b) => (a < b ? smooth(a, b, t) : 1 - smooth(b, a, t)), mixc = (k, a, b) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const ramp = (t, stops) => { if (t <= stops[0][0]) return stops[0][1]; for (let k = 1; k < stops.length; k++) if (t <= stops[k][0]) return mixc((t - stops[k - 1][0]) / (stops[k][0] - stops[k - 1][0]), stops[k - 1][1], stops[k][1]); return stops[stops.length - 1][1]; };
  const C = p.col, straw = new Float32Array(n), strawTone = new Float32Array(n);
  // chopped straw: short strands at every angle, stamped with wrap-round (a strand that leaves one edge comes back at the other)
  for (let k = 0; k < p.straws; k++) {
    const cx = rand(k, 0), cz = rand(k, 1), a = rand(k, 2) * Math.PI, L = 0.005 + 0.013 * rand(k, 3) ** 2, w = 0.0008 + 0.0005 * rand(k, 4), tone = rand(k, 5);
    const dx = Math.cos(a), dz = Math.sin(a), r = L / 2 + w * 2, i0 = Math.floor((cx - r) * nx), i1 = Math.ceil((cx + r) * nx), j0 = Math.floor((cz - r) * nx), j1 = Math.ceil((cz + r) * nx);
    for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
      const qx = (ii + 0.5) / nx - cx, qz = (j + 0.5) / nx - cz, along = qx * dx + qz * dz, across = Math.abs(-qx * dz + qz * dx);
      if (Math.abs(along) > L / 2) continue;
      const m = sm(across, w, w * 0.4) * sm(Math.abs(along), L / 2, L / 2 - w * 2), idx = ((j % nx) + nx) % nx * nx + ((ii % nx) + nx) % nx;
      if (m > straw[idx]) { straw[idx] = m; strawTone[idx] = tone; }
    }
  }
  for (let i = 0; i < n; i++) {
    const u = x[i], v = z[i];
    const tone = 0.5 + 0.5 * tfbm(u + 0.06 * tfbm(u, v, 11, 11, 3, 0.5, 1.2), v + 0.06 * tfbm(u, v, 11, 11, 3, 0.5, 1.3), 5, 5, 5, 0.6, 1.0);
    let col = ramp(tone, [[0.25, C.dark], [0.5, C.mid], [0.75, C.light]]);
    col = mixc(sm(0.5 + 0.5 * tfbm(u, v, 3, 3, 3, 0.5, 1.6), 0.5, 0.75) * 0.32, col, C.stain);
    col = mixc(sm(0.5 + 0.5 * tfbm(u, v, 7, 7, 3, 0.5, 1.9), 0.6, 0.8) * 0.3, col, C.pale);
    const sand = tnoise(u, v, 480, 480, 2.2), grit = tnoise(u, v, 150, 150, 2.3), sh = sand * 0.18 + grit * 0.12 + 0.86; col = col.map(c => c * sh);
    const [d1, , id] = tcellular(u, v, 110, 110, 0.9), prad = (id % 97) / 97 * 0.14 + 0.08, pock = sm(d1, prad, prad * 0.5) * ((id % 89) / 89 < 0.12 ? 1 : 0);
    col = mixc(pock * 0.45, col, C.pock);
    const trowel = tnoise(u + 0.05 * (tnoise(u, v, 5, 5, 2.7) - 0.5), v, 9, 3, 2.5);
    // cracks: the edges of big warped cells, a pixel or two wide, only where a slow noise lets them; finer hairlines likewise
    const [e1, e2] = tcellular(u + 0.05 * tfbm(u, v, 6, 6, 3, 0.5, 3.2), v + 0.05 * tfbm(u, v, 6, 6, 3, 0.5, 3.3), 3, 3, 1.0);
    const crack = sm(e2 - e1, 0.008, 0.0015) * sm(tnoise(u, v, 3, 3, 3.5), 0.57, 0.64);
    const [h1, h2] = tcellular(u + 0.025 * tfbm(u, v, 12, 12, 2, 0.5, 3.9), v + 0.025 * tfbm(u, v, 12, 12, 2, 0.5, 4.0), 7, 7, 1.0), hair = sm(h2 - h1, 0.012, 0.003) * sm(tnoise(u, v, 4, 4, 4.1), 0.60, 0.67);
    col = mixc(crack * 0.75, col, C.crack); col = mixc(hair * 0.45, col, C.hair);
    col = mixc(straw[i] * 0.75, col, ramp(strawTone[i], [[0, C.straw0], [0.3, C.straw1], [0.7, C.straw2], [1, C.straw3]]));
    cr[i] = col[0]; cg[i] = col[1]; cb[i] = col[2];
    relief[i] = trowel * 1.0 + (grit - 0.5) * 0.12 - crack * 1.0 - hair * 0.4 + straw[i] * 0.2 - pock * 0.25;
    rough[i] = 0.90 - straw[i] * 0.15 + (tone - 0.5) * 0.08;
  }
};
// normals from the relief (mm) over the tile's real size, wrapping round the edges; +y up the image (OpenGL)
const tileNormals = ({ n, nx, nz, relief, nrx, nry, params: p }) => {
  const k = 0.001 * nx / p.metres / 2;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const h = (a, b) => relief[((b + nz) % nz) * nx + ((a + nx) % nx)], gx = (h(i + 1, j) - h(i - 1, j)) * k, gy = (h(i, j + 1) - h(i, j - 1)) * k, l = Math.hypot(gx, gy, 1);
    nrx[j * nx + i] = -gx / l; nry[j * nx + i] = -gy / l;
  }
};
export const TILES = {
  wood: { metres: 0.60, steps: [2, 4, 1], code: woodTile, params: { knots: [[0.23, 0.31, 0.011], [0.71, 0.78, 0.008], [0.56, 0.08, 0.006]],
    col: { early: hex('#b5a691'), mid: hex('#9b8b76'), late: hex('#6b5b4b'), silver: hex('#b4b0a8'), silverLate: hex('#75716a'), pore: hex('#5a4e42'), knotDark: hex('#3f2c20'), knot: hex('#6a4a33'), check: hex('#352d27') } } },
  plaster: { metres: 1.0, steps: [2, 8, 2], code: plasterTile, params: { straws: 1400,
    col: { dark: hex('#c2a270'), mid: hex('#d2b786'), light: hex('#dfc99d'), stain: hex('#b08e5d'), pale: hex('#e9dab9'), pock: hex('#8a6f47'), crack: hex('#6b5234'), hair: hex('#8a6d44'),
      straw0: hex('#9c7d48'), straw1: hex('#bfa160'), straw2: hex('#e2cb8a'), straw3: hex('#efe0b0') } } },
};
export function buildTiles(g: any, res = 1024) {
  return Object.entries(TILES).map(([name, t]) => {
    const f = g.heightfield(`tile_${name}`, { size: [1, 1], dx: 1 / res, center: [0.5, 0.5], name: 'tile', layers: { height: 0 } });
    const filled = g.fieldwrangle(`tile_${name}_paint`, f, { writes: ['cr', 'cg', 'cb', 'relief', 'rough'], params: t.params, seed: name === 'wood' ? 7 : 11, code: t.code });
    return g.fieldwrangle(`tile_${name}_normals`, filled, { reads: ['relief'], writes: ['nrx', 'nry'], params: { metres: t.metres }, code: tileNormals });
  });
}
// PNGs from the cooked tiles, then WebP (colour lossy at 92, the normal/roughness/height map lossless)
export async function writeTiles(values: Map<string, any>, dir: string) {
  const { writeImage } = await import('daedala'), { execFileSync } = await import('node:child_process'), { join } = await import('node:path'), { unlinkSync, statSync } = await import('node:fs');
  const out: string[] = [];
  for (const name of Object.keys(TILES)) {
    const geo = values.get(`tile_${name}_normals`); if (!geo) continue;
    const f = geo.fields.get('tile'), rel = f.layer('relief'); let lo = Infinity, hi = -Infinity; for (const v of rel) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const c = join(dir, `${name}_c.png`), nm = join(dir, `${name}_n.png`);
    writeImage(f, { r: 'cr', g: 'cg', b: 'cb' }, c);
    // 8-bit values rounded to steps (finer where the eye notices): far fewer distinct values, a much smaller lossless file
    const q = TILES[name].steps, step = (v, k) => Math.min(255, Math.round(Math.min(1, Math.max(0, v)) * 255 / k) * k) / 255;
    writeImage(f, { r: (at) => step(at('nrx') * 0.5 + 0.5, q[0]), g: (at) => step(at('nry') * 0.5 + 0.5, q[0]), b: (at) => step(at('rough'), q[1]), a: (at) => step((at('relief') - lo) / (hi - lo), q[2]) }, nm);
    execFileSync('cwebp', ['-quiet', '-q', '92', c, '-o', join(dir, `${name}_c.webp`)]);
    execFileSync('cwebp', ['-quiet', '-lossless', '-exact', nm, '-o', join(dir, `${name}_n.webp`)]);
    unlinkSync(c); unlinkSync(nm);
    out.push(`tex/${name}_c.webp ${(statSync(join(dir, `${name}_c.webp`)).size / 1024).toFixed(0)} KB, ${name}_n.webp ${(statSync(join(dir, `${name}_n.webp`)).size / 1024).toFixed(0)} KB (relief ${(hi - lo).toFixed(2)} mm over ${TILES[name].metres} m)`);
  }
  return out;
}
