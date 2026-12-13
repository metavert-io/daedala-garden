// Small birds for the garden as glTF: one mesh, `bird`, shared by the Japanese white-eye and the Eurasian tree sparrow (they
// differ in colour, _COLA and _COLB, and a little in the bill, done in the page). About 12.5 cm from bill to tail at scale 1.
// Page axes throughout: x across, y up, nose toward +z; the origin on the ground between the feet when the bird stands.
//
// The mesh is in its FLIGHT pose (body level, wings spread). The page's vertex shader (web/src/garden/birds.js) makes every
// other pose from point attributes:
//   _FOLD  vec3   wings: offset to the wing folded against the body. Legs: where the vertex is ON ITS BONE: shin and tarsus
//                 (across, across, along 0..1), toes (x across, y above the sole, z forward)
//   _FOLDN vec3   wings: the normal when folded. Legs: the normal in the same bone space
//   _WING  float  0 = not a wing; sign = side, size = how far out along the span (0.02 root .. 1 tip)
//   _HEAD  float  0..1 = how much the vertex turns with the head; 2 = the bill
//   _TAIL  float  0 at the tail's root .. 1 at its tip
//   _LEG   float  0 = not a leg; sign = side, size = the part: 1 shin, 2 tarsus, 3 toes
//   _FLUFF float  how far the vertex moves out along its normal when the bird fluffs up
//   _COLA, _COLB  vec3  colour as a white-eye, as a tree sparrow (linear RGB)
// and the pivots as node extras (userData): hip, shoulder, neck, tail_base, bill_base, centre, tail_length, leg_root, leg_len,
// leg_pole, foot_h, stance, tuck, tuck_n, tuck_r.
// The leg arithmetic here must agree with the page's (web/src/garden/birds.js); markings are laid onto the body by casting
// rays at it.
import { graph } from 'daedala';

const bird = ({ detail }) => {
  const pi = Math.PI, lerp = (a, b, t) => a + (b - a) * t, sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = a => Math.hypot(a[0], a[1], a[2]), unit = a => mul(a, 1 / Math.max(len(a), 1e-12)), mix3 = (a, b, t) => [0, 1, 2].map(i => a[i] + (b[i] - a[i]) * t);
  const mean = P => mul(P.reduce(add, [0, 0, 0]), 1 / P.length);
  const srgb = (r, g, b) => [r, g, b].map(c => (c / 255) ** 2.2);
  // ---- pivots (metres)
  const HIP = [0.0, 0.026, -0.004], SHOULDER = [0.009, 0.0505, 0.013], NECK = [0.0, 0.0455, 0.025], TAIL_BASE = [0.0, 0.0418, -0.029], TAIL_LEN = 0.041;
  const BILL_BASE = [0.0, 0.0465, 0.0476], CENTRE = [0.0, 0.040, 0.0], LEG_ROOT = [0.0072, 0.0330, -0.0035], LEG_LEN = [0.0145, 0.0160], LEG_POLE = [0.0, 0.2, -1.0];
  const FOOT_H = 0.0009, STANCE = [0.0082, 0.0, 0.0010], TUCK = [0.0075, 0.0205, 0.0015], TUCK_N = [0.0, 0.94, 0.35], TUCK_R = 0.0035, FLAT = 1000.0;
  // ---- the body: rings along the spine, bill end first: z, y centre, rx, r up, r down
  const STN = [[0.0488, 0.0466, 0.0028, 0.0028, 0.0028], [0.0466, 0.0470, 0.0068, 0.0070, 0.0064], [0.0432, 0.0476, 0.0098, 0.0102, 0.0090], [0.0390, 0.0480, 0.0116, 0.0120, 0.0108],
    [0.0340, 0.0480, 0.0124, 0.0124, 0.0118], [0.0288, 0.0470, 0.0124, 0.0120, 0.0124], [0.0235, 0.0450, 0.0132, 0.0122, 0.0140], [0.0165, 0.0425, 0.0152, 0.0140, 0.0168],
    [0.0075, 0.0405, 0.0170, 0.0162, 0.0188], [-0.0025, 0.0398, 0.0176, 0.0170, 0.0186], [-0.0125, 0.0400, 0.0164, 0.0160, 0.0166], [-0.0215, 0.0407, 0.0136, 0.0132, 0.0130],
    [-0.0290, 0.0414, 0.0100, 0.0092, 0.0088], [-0.0350, 0.0419, 0.0064, 0.0050, 0.0046], [-0.0395, 0.0421, 0.0034, 0.0020, 0.0018]];
  const SEG = 16, NS = STN.length, zsAsc = STN.map(r => r[0]).reverse();
  const interp = (x, xs, ys) => { if (x <= xs[0]) return ys[0]; if (x >= xs[xs.length - 1]) return ys[ys.length - 1]; let i = 0; while (x > xs[i + 1]) i++; return ys[i] + (ys[i + 1] - ys[i]) * (x - xs[i]) / (xs[i + 1] - xs[i]); };
  const station = z => [1, 2, 3, 4].map(k => interp(z, zsAsc, STN.map(r => r[k]).reverse()));
  const bodyHalfwidth = (z, y) => { if (z > STN[0][0] || z < STN[NS - 1][0]) return 0; const [yc, rx, ru, rd] = station(z), t = (y - yc) / (y >= yc ? ru : rd); return rx * Math.sqrt(Math.max(0, 1 - t * t)); };
  const headW = z => sstep(0.019, 0.033, z), fluffW = z => sstep(0.032, 0.018, z) * sstep(-0.037, -0.027, z);
  // ---- colours
  const A = { olive: srgb(116, 134, 50), crown: srgb(138, 152, 52), yellow: srgb(226, 204, 58), pale: srgb(222, 216, 202), flank: srgb(188, 166, 140), quill: srgb(64, 66, 40),
    quill_tip: srgb(48, 48, 34), under: srgb(165, 165, 150), ring: srgb(248, 248, 244), lore: srgb(26, 25, 23), bill: srgb(44, 44, 50), bill_low: srgb(120, 120, 126),
    leg: srgb(62, 62, 68), tail: srgb(74, 78, 44), tail_edge: srgb(112, 126, 50) };
  const B = { cap: srgb(128, 66, 40), cheek: srgb(236, 232, 224), black: srgb(30, 27, 25), back: srgb(152, 110, 68), streak: srgb(42, 33, 27), rump: srgb(146, 118, 82),
    under: srgb(208, 198, 182), flank: srgb(186, 168, 146), covert: srgb(140, 78, 42), bar: srgb(240, 234, 222), bar2: srgb(204, 174, 128), quill: srgb(76, 58, 45),
    quill_edge: srgb(134, 100, 68), wing_under: srgb(168, 158, 142), bill: srgb(28, 26, 24), leg: srgb(170, 128, 104), tail: srgb(84, 62, 46), tail_edge: srgb(142, 112, 82) };
  const EYE = srgb(7, 6, 5);
  const colABody = (z, phi) => {                                       // white-eye; phi: round the body from the top (0) to the underside (pi)
    const top = mix3(A.olive, A.crown, sstep(0.030, 0.042, z));
    let low = z > 0.021 ? A.yellow : z > -0.017 ? mix3(A.flank, A.pale, sstep(1.9, 2.6, phi)) : A.yellow;
    if (-0.017 < z && z <= 0.021 && z > 0.012) low = mix3(low, A.yellow, 0.35);
    return phi < (z > 0.026 ? 1.83 : 1.66) ? top : low;
  };
  const colBBody = (z, phi, column) => {                               // tree sparrow
    if (z > 0.0262) { if (phi < 0.95) return B.cap; if (phi > 2.4 && z > 0.030) return B.black; return B.cheek; }
    if (z > 0.0200) { if (phi < 0.6) return mix3(B.cap, B.back, 0.5); return phi < 2.1 ? B.cheek : B.under; }
    if (phi < 1.5) { if (z < -0.017) return B.rump; return column % 2 === 1 ? B.streak : B.back; }
    return phi < 2.1 ? B.flank : B.under;
  };
  // ---- a mesh builder: faces turned by a hint (a closed shell outward, or each face toward hint(its centre))
  const V = [], F = [], at = { fold: [], wing: [], head: [], tail: [], leg: [], fluff: [], cola: [], colb: [], nrm: [] };
  const each = a => ({ each: a });
  const addPart = (verts, faces, hint, o = {}) => {
    const base = V.length, n = verts.length;
    let fs = faces.map(f => f.slice());
    if (hint === 'closed') {
      let vol = 0; for (const f of fs) for (let i = 1; i + 1 < f.length; i++) vol += dot(verts[f[0]], cross(verts[f[i]], verts[f[i + 1]]));
      if (vol < 0) fs = fs.map(f => f.reverse());
    } else {
      fs = fs.map(f => { let o3 = [0, 0, 0]; for (let i = 0; i < f.length; i++) o3 = add(o3, cross(verts[f[i]], verts[f[(i + 1) % f.length]])); return dot(o3, hint(mean(f.map(i => verts[i])))) >= 0 ? f : f.reverse(); });
    }
    V.push(...verts.map(v => [+v[0], +v[1], +v[2]])); F.push(...fs.map(f => f.map(i => base + i)));
    const per = (v, d) => (v === undefined ? new Array(n).fill(d) : v && v.each ? v.each : new Array(n).fill(v));
    at.fold.push(...per(o.fold, [0, 0, 0])); at.cola.push(...per(o.cola, [0.5, 0.5, 0.5])); at.colb.push(...per(o.colb, [0.5, 0.5, 0.5])); at.nrm.push(...per(o.nrm, [0, 0, 0]));
    for (const k of ['wing', 'head', 'tail', 'leg', 'fluff']) at[k].push(...per(o[k], 0));
    return base;
  };
  // ---- body
  { const verts = [], faces = [], heads = [], fluffs = [], ca = [], cb = [];
    STN.forEach(([z, yc, rx, ru, rd]) => { for (let j = 0; j < SEG; j++) { const a = 2 * pi * j / SEG, phi = Math.min(a, 2 * pi - a);
      verts.push([rx * Math.sin(a), yc + (Math.cos(a) >= 0 ? ru : rd) * Math.cos(a), z]); heads.push(headW(z)); fluffs.push(fluffW(z)); ca.push(colABody(z, phi)); cb.push(colBBody(z, phi, Math.min(j, SEG - j))); } });
    for (let i = 0; i < NS - 1; i++) for (let j = 0; j < SEG; j++) faces.push([i * SEG + j, i * SEG + (j + 1) % SEG, (i + 1) * SEG + (j + 1) % SEG, (i + 1) * SEG + j]);
    const front = verts.length, back = front + 1;
    verts.push([0, STN[0][1], STN[0][0] + 0.0006], [0, STN[NS - 1][1], STN[NS - 1][0] - 0.0006]); heads.push(1, 0); fluffs.push(0, 0); ca.push(ca[0], ca[ca.length - 1]); cb.push(cb[0], cb[cb.length - 1]);
    for (let j = 0; j < SEG; j++) { faces.push([front, (j + 1) % SEG, j]); faces.push([back, (NS - 1) * SEG + j, (NS - 1) * SEG + (j + 1) % SEG]); }
    addPart(verts, faces, 'closed', { head: each(heads), fluff: each(fluffs), cola: each(ca), colb: each(cb) }); }
  const nbody = V.length, tris = [];
  for (const f of F) for (let k = 1; k + 1 < f.length; k++) tris.push([f[0], f[k], f[k + 1]]);
  const bn = V.map(() => [0, 0, 0]);
  for (const t of tris) { const n = cross(sub(V[t[1]], V[t[0]]), sub(V[t[2]], V[t[0]])); for (const i of t) bn[i] = add(bn[i], n); }
  for (let i = 0; i < nbody; i++) bn[i] = unit(bn[i]);
  // the body as something to stick markings onto: a ray gives a point, the body's smooth normal there and its own values
  const onBody = (origin, direction, lift = 0.0004) => {
    const d = unit(direction); let best = 0.2, hit = null;
    for (const t of tris) {
      const p0 = V[t[0]], e1 = sub(V[t[1]], p0), e2 = sub(V[t[2]], p0), pv = cross(d, e2), det = dot(e1, pv); if (Math.abs(det) < 1e-18) continue;
      const s = sub(origin, p0), u = dot(s, pv) / det; if (u < 0 || u > 1) continue;
      const q = cross(s, e1), v = dot(d, q) / det; if (v < 0 || u + v > 1) continue;
      const tt = dot(e2, q) / det; if (tt >= 0 && tt < best) { best = tt; hit = { t, b: [1 - u - v, u, v] }; }
    }
    if (!hit) throw new Error(`a marking missed the body at ${origin}`);
    const { t, b } = hit, h = add(origin, mul(d, best)), blend = k => (Array.isArray(at[k][t[0]]) ? [0, 1, 2].map(c => b[0] * at[k][t[0]][c] + b[1] * at[k][t[1]][c] + b[2] * at[k][t[2]][c]) : b[0] * at[k][t[0]] + b[1] * at[k][t[1]] + b[2] * at[k][t[2]]);
    const sn = unit(add(add(mul(bn[t[0]], b[0]), mul(bn[t[1]], b[1])), mul(bn[t[2]], b[2])));
    return { pos: add(h, mul(sn, lift)), n: sn, sa: blend('cola'), sb: blend('colb'), h: blend('head'), f: blend('fluff') };
  };
  // ---- bill: a slim, faintly down-curved cone
  { const bv = [], bca = [];
    for (const [z, yc, rx, ry] of [[BILL_BASE[2], BILL_BASE[1], 0.0030, 0.0029], [0.0535, 0.0462, 0.0017, 0.0016]]) for (let j = 0; j < 6; j++) { const a = 2 * pi * j / 6; bv.push([rx * Math.sin(a), yc + ry * Math.cos(a), z]); bca.push(Math.cos(a) > -0.3 || z > 0.05 ? A.bill : A.bill_low); }
    bv.push([0, 0.0454, 0.0595]); bca.push(A.bill);
    const bf = []; for (let j = 0; j < 6; j++) bf.push([j, (j + 1) % 6, 6 + (j + 1) % 6, 6 + j]); for (let j = 0; j < 6; j++) bf.push([6 + j, 6 + (j + 1) % 6, 12]);
    addPart(bv, bf, c => [c[0], c[1] - 0.046, 0.002], { head: 2.0, cola: each(bca), colb: B.bill }); }
  // ---- eyes: beads standing a little proud of the head
  const EYE_Z = 0.0402, EYE_Y = 0.0493, EYE_R = 0.0020, eyeX = bodyHalfwidth(EYE_Z, EYE_Y) - 0.0013;
  for (const side of [1, -1]) {
    const ev = [[side * (eyeX + EYE_R), EYE_Y, EYE_Z]], ef = [], lats = [0.55, 1.15, 1.9];
    for (const la of lats) for (let j = 0; j < 6; j++) { const a = 2 * pi * j / 6; ev.push([side * (eyeX + EYE_R * Math.cos(la)), EYE_Y + EYE_R * Math.sin(la) * Math.cos(a), EYE_Z + EYE_R * Math.sin(la) * Math.sin(a)]); }
    for (let j = 0; j < 6; j++) ef.push([0, 1 + j, 1 + (j + 1) % 6]);
    for (let r = 0; r < lats.length - 1; r++) for (let j = 0; j < 6; j++) ef.push([1 + r * 6 + j, 1 + (r + 1) * 6 + j, 1 + (r + 1) * 6 + (j + 1) % 6, 1 + r * 6 + (j + 1) % 6]);
    addPart(ev, ef, c => (Math.abs(c[0]) > eyeX + EYE_R * 0.8 ? [side, 0, 0] : [c[0] - side * eyeX, c[1] - EYE_Y, c[2] - EYE_Z]), { head: 1.0, cola: EYE, colb: EYE });
  }
  // ---- markings laid on the head: the white-eye's ring, the dark line from eye to bill, the sparrow's cheek spot and bib
  for (const side of [1, -1]) {
    const out = unit([side, 0.12, 0.10]); let fwd = [0, 0, 1]; fwd = unit(sub(fwd, mul(out, dot(fwd, out)))); const up = mul(cross(fwd, out), side), centre = [side * eyeX, EYE_Y, EYE_Z];
    const patch = (points, faces, cola = null, colb = null, lift = 0.0004) => {
      const vs = [], c1 = [], c2 = [], hw = [], fw = [], ns = [];
      points.forEach((p, i) => { const o = onBody(add(p, mul(out, 0.02)), mul(out, -1), lift); vs.push(o.pos); hw.push(Math.max(o.h, 0)); fw.push(o.f); ns.push(o.n); c1.push(cola?.[i] ?? o.sa); c2.push(colb?.[i] ?? o.sb); });
      addPart(vs, faces, () => out, { head: each(hw), fluff: each(fw), cola: each(c1), colb: each(c2), nrm: each(ns) });
    };
    { const NR = 12, pts = [], ca = [], cb = [];                                // eye ring: white for the white-eye, broken at the front; for the sparrow only its dark front
      for (const r of [0.0016, 0.0037]) for (let j = 0; j < NR; j++) { const a = 2 * pi * j / NR; pts.push(add(centre, mul(add(mul(fwd, Math.cos(a)), mul(up, Math.sin(a))), r))); ca.push(Math.cos(a) > 0.80 ? A.lore : A.ring); cb.push(Math.cos(a) > 0.3 ? B.black : null); }
      patch(pts, Array.from({ length: NR }, (_, j) => [j, (j + 1) % NR, NR + (j + 1) % NR, NR + j]), ca, cb, 0.0005); }
    { const pts = []; for (const [d, k] of [[0.0026, 1.0], [0.0046, 0.8], [0.0066, 0.45]]) for (const w of [0.0011, -0.0011]) pts.push(add(add(centre, mul(fwd, d)), mul(up, w * k - 0.0002)));   // eye to bill
      patch(pts, [[0, 1, 3, 2], [2, 3, 5, 4]], new Array(6).fill(A.lore), new Array(6).fill(B.black), 0.0006); }
    { const cc = add(add(centre, mul(fwd, -0.0062)), mul(up, -0.0052)), NR = 10, pts = [cc];     // cheek spot (sparrow)
      for (let j = 0; j < NR; j++) pts.push(add(cc, mul(add(mul(fwd, Math.cos(2 * pi * j / NR) * 1.15), mul(up, Math.sin(2 * pi * j / NR))), 0.0029)));
      patch(pts, Array.from({ length: NR }, (_, j) => [0, 1 + j, 1 + (j + 1) % NR]), null, new Array(NR + 1).fill(B.black), 0.0005); }
  }
  { const rows = [[0.0470, 0.0020], [0.0445, 0.0040], [0.0405, 0.0052], [0.0360, 0.0056], [0.0315, 0.0048], [0.0282, 0.0026]], pv = [], pa = [], ph = [], pf = [], pn = [];   // bib (sparrow), cast up from below
    for (const [z, w] of rows) for (const k of [-1, -0.5, 0, 0.5, 1]) { const o = onBody([k * w, 0.0, z], [0, 1, 0], 0.0005); pv.push(o.pos); pa.push(o.sa); ph.push(o.h); pf.push(o.f); pn.push(o.n); }
    const bibf = []; for (let r = 0; r < rows.length - 1; r++) for (let k = 0; k < 4; k++) bibf.push([r * 5 + k, r * 5 + k + 1, (r + 1) * 5 + k + 1, (r + 1) * 5 + k]);
    addPart(pv, bibf, () => [0, -1, 0.3], { head: each(ph), fluff: each(pf), cola: each(pa), colb: B.black, nrm: each(pn) }); }
  // ---- wings: thin, two skins each. Spread, a rounded songbird wing; folded, the feathers still point back: the inner wing lies
  //      along the top of the flank, the long outer feathers run below it to cross over the rump.
  const SPAN = 0.085, S_ST = [0.0, 0.14, 0.28, 0.42, 0.56, 0.70, 0.82, 0.92, 1.0], C_TOP = [0.0, 0.12, 0.22, 0.27, 0.32, 0.42, 0.50, 0.56, 0.75, 1.0], C_LOW = [0.0, 0.25, 0.5, 0.75, 1.0];
  const wingSpread = (s, c, side, skin) => {
    const zle = SHOULDER[2] + 0.009 + 0.010 * Math.sin(1.25 * pi * s) * (1 - s) ** 0.3 - 0.019 * s ** 3, chord = (0.037 + (s < 0.85 ? 0.009 * Math.sin(pi * s / 0.85) : 0)) * Math.sqrt(Math.max(1 - s ** 5, 0.02));
    const notch = 0.0012 * Math.sin(s * 7 * pi) ** 2 * c ** 3 * (s > 0.2 ? 1 : 0);
    return [side * (SHOULDER[0] + SPAN * s), SHOULDER[1] + 0.003 * s + 0.0035 * Math.sin(pi * c) * (1 - 0.6 * s) + skin * 0.0005, zle - chord * c + notch];
  };
  const wingFolded = (s, c, side, skin) => {
    if (skin < 0) { s = lerp(0.08, 0.92, s); c = lerp(0.08, 0.92, c); }
    const fz = 0.0205 - 0.008 * (2 * s - 1) ** 2, fy = lerp(0.0535, 0.0335, s ** 0.9), rz = lerp(-0.020, -0.044, s ** 1.2), ry = lerp(0.0500, 0.0434, s ** 1.2), k = c ** 0.9, z = lerp(fz, rz, k), y = lerp(fy, ry, k);
    return [side * (Math.max(bodyHalfwidth(z, y), 0.0022) + 0.0013 + skin * 0.0005), y, z];
  };
  const wingColA = (s, c) => mix3(A.olive, mix3(A.quill, A.quill_tip, sstep(0.5, 1.0, s) * sstep(0.5, 1.0, c)), sstep(0.24, 0.5, c));
  const wingColB = (s, c) => { const inner = s <= 0.62; if (c <= 0.23) return B.covert; if (c <= 0.28) return B.black; if (c <= 0.33) return inner ? B.bar : B.quill; if (c <= 0.43) return B.streak; if (c <= 0.51) return inner ? B.bar2 : B.quill; if (c <= 0.57) return B.quill; return c < 0.9 ? B.quill_edge : B.quill; };
  for (const side of [1, -1]) for (const [skin, cst] of [[1, C_TOP], [-1, C_LOW]]) {
    const wv = [], fold = [], wing = [], c1 = [], c2 = [], wf = [], nc = cst.length;
    for (const s of S_ST) for (const c of cst) {
      const p = wingSpread(s, c, side, skin), q = wingFolded(s, c, side, skin);
      wv.push(p); fold.push(sub(q, p)); wing.push(side * Math.max(s, 0.02));
      c1.push(skin > 0 ? wingColA(s, c) : mix3(A.under, A.quill, 0.5 * c)); c2.push(skin > 0 ? wingColB(s, c) : mix3(B.wing_under, B.quill, 0.5 * c));
    }
    for (let i = 0; i < S_ST.length - 1; i++) for (let j = 0; j < nc - 1; j++) wf.push([i * nc + j, i * nc + j + 1, (i + 1) * nc + j + 1, (i + 1) * nc + j]);
    addPart(wv, wf, () => [0, skin, 0], { fold: each(fold), wing: each(wing), cola: each(c1), colb: each(c2) });
  }
  // ---- tail: a narrow fan, faintly notched, two skins
  { const T_X = [-1.0, -0.5, 0.0, 0.5, 1.0], T_T = [0.0, 0.3, 0.65, 1.0];
    for (const skin of [1, -1]) {
      const tv = [], tw = [], c1 = [], c2 = [], tf = [];
      for (const t of T_T) for (const xj of T_X) {
        const length = TAIL_LEN * (1 - 0.055 * (1 - Math.abs(xj)) - 0.03 * (Math.abs(xj) === 1 ? 1 : 0)), e = Math.abs(xj) === 1;
        tv.push([xj * (0.0052 + 0.0043 * t), 0.0420 - 0.0015 * t + 0.0008 * (1 - xj * xj) * skin + skin * 0.0005, TAIL_BASE[2] + 0.002 - length * t]); tw.push(t);
        c1.push(mix3(e ? A.tail_edge : A.tail, A.under, skin < 0 ? 0.45 : 0)); c2.push(mix3(e ? B.tail_edge : B.tail, B.wing_under, skin < 0 ? 0.45 : 0));
      }
      for (let i = 0; i < T_T.length - 1; i++) for (let j = 0; j < T_X.length - 1; j++) tf.push([i * 5 + j, i * 5 + j + 1, (i + 1) * 5 + j + 1, (i + 1) * 5 + j]);
      addPart(tv, tf, () => [0, skin, 0], { tail: each(tw), cola: each(c1), colb: each(c2) });
    } }
  // ---- legs and feet: solved, not posed. Stored where they stand at rest on flat ground; _FOLD holds their bone coordinates.
  const legSolve = (root, sole, n) => {
    const [l1, l2] = LEG_LEN, v = sub(add(sole, mul(n, FOOT_H)), root), dist = Math.max(len(v), 1e-9), u = mul(v, 1 / dist);
    const d = Math.min(Math.max(dist, Math.abs(l1 - l2) + 0.0004), (l1 + l2) * 0.985), a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
    const pole = [LEG_POLE[0] * Math.sign(root[0]), LEG_POLE[1], LEG_POLE[2]], w = unit(sub(pole, mul(u, dot(pole, u))));
    return [add(add(root, mul(u, a)), mul(w, h)), add(root, mul(u, d))];
  };
  const boneFrame = (a, b) => { const e = unit(sub(b, a)), s1 = unit(cross(e, [1, 0, 0])); return [e, s1, cross(e, s1)]; };
  const footFrame = (n, yaw = 0) => { n = unit(n); let f = [Math.sin(yaw), 0, Math.cos(yaw)]; f = unit(sub(f, mul(n, dot(f, n)))); return [cross(n, f), n, f]; };
  const legVertices = (coords, normals, part, root, sole, n, yaw = 0, radius = FLAT) => {
    const [ankle, joint] = legSolve(root, sole, n), P = [], N = [];
    coords.forEach((c, i) => {
      const nn = normals[i];
      if (part === 1 || part === 2) { const [a, b] = part === 1 ? [root, ankle] : [ankle, joint], [e, s1, s2] = boneFrame(a, b);
        P.push(add(add(add(a, mul(sub(b, a), c[2])), mul(s1, c[0])), mul(s2, c[1]))); N.push(add(add(mul(s1, nn[0]), mul(s2, nn[1])), mul(e, nn[2]))); }
      else { const [x, up, f] = footFrame(n, yaw), th = c[2] / radius, ct = Math.cos(th), st = Math.sin(th), base = sub(joint, mul(up, FOOT_H));
        P.push(add(add(add(base, mul(x, c[0])), mul(up, (radius + c[1]) * ct - radius)), mul(f, (radius + c[1]) * st)));
        N.push(add(add(add(add(mul(x, nn[0]), mul(up, ct * nn[1])), mul(f, st * nn[1])), mul(f, ct * nn[2])), mul(up, -st * nn[2]))); }
    });
    return [P, N];
  };
  const LEG_BASE = V.length, legCoord = [], legNrm = [];
  const addLegPart = (side, part, coords, normals, faces, hint, cola, colb) => {
    const root = [side * LEG_ROOT[0], LEG_ROOT[1], LEG_ROOT[2]], [P, N] = legVertices(coords, normals, part, root, [side * STANCE[0], STANCE[1], STANCE[2]], [0, 1, 0]);
    addPart(P, faces, hint(P), { leg: side * part, cola, colb, nrm: each(N) }); legCoord.push(...coords); legNrm.push(...normals);
  };
  const tube = (radii, n = 4) => { const cs = [], ns = []; for (const [t, r] of [[0, radii[0]], [1, radii[1]]]) for (let j = 0; j < n; j++) { const a = 2 * pi * (j + 0.5) / n; cs.push([r * Math.cos(a), r * Math.sin(a), t]); ns.push([Math.cos(a), Math.sin(a), 0]); }
    return [cs, ns, Array.from({ length: n }, (_, j) => [j, (j + 1) % n, n + (j + 1) % n, n + j])]; };
  const awayFromAxis = (P, n = 4) => { const a = mean(P.slice(0, n)), b = mean(P.slice(n, 2 * n)), e = unit(sub(b, a)), L = len(sub(b, a));
    return c => { const t = dot(sub(c, a), e); if (t < 1e-6) return mul(e, -1); if (t > L - 1e-6) return e; return sub(c, add(a, mul(e, t))); }; };
  const TOES = [[0.0, 0.0105, 3], [0.45, 0.0090, 3], [-0.45, 0.0090, 3], [pi, 0.0078, 2]];      // angle from straight ahead, length, segments (the last is the hind toe)
  for (const side of [1, -1]) {
    { const [cs, ns, fs] = tube([0.0021, 0.0012]); fs.push([4, 5, 6, 7]);                      // the shin: feathered where it leaves the flank, bare at the ankle
      addLegPart(side, 1, cs, ns, fs, awayFromAxis, each([...new Array(4).fill(mix3(A.flank, A.pale, 0.4)), ...new Array(4).fill(A.leg)]), each([...new Array(4).fill(B.flank), ...new Array(4).fill(B.leg)])); }
    { const [cs, ns, fs] = tube([0.00095, 0.0008]); fs.push([0, 1, 2, 3]); addLegPart(side, 2, cs, ns, fs, awayFromAxis, A.leg, B.leg); }   // the tarsus
    for (const [ang, ln, seg] of TOES) {                                                          // toes: three forward, one back; flat under, ridged above, a claw's point
      const d = [Math.sin(ang), 0, Math.cos(ang)], across = [Math.cos(ang), 0, -Math.sin(ang)], up = [0, 1, 0], cs = [], ns = [], fs = [];
      for (let j = 0; j < seg; j++) { const t = j / seg, c = mul(d, ln * t), w = lerp(0.0008, 0.0005, t), hgt = lerp(0.0016, 0.0009, t);
        cs.push(add(c, mul(up, hgt)), add(sub(c, mul(across, w)), mul(up, 0.0001)), add(add(c, mul(across, w)), mul(up, 0.0001))); ns.push([0, 1, 0], unit(add(mul(across, -1), mul(up, 0.35))), unit(add(across, mul(up, 0.35)))); }
      cs.push(add(mul(d, ln), mul(up, 0.0001))); ns.push(unit(add(d, mul(up, 0.6)))); const tip = 3 * seg;
      for (let j = 0; j < seg - 1; j++) for (let k = 0; k < 3; k++) fs.push([3 * j + k, 3 * j + (k + 1) % 3, 3 * (j + 1) + (k + 1) % 3, 3 * (j + 1) + k]);
      for (let k = 0; k < 3; k++) fs.push([3 * (seg - 1) + k, 3 * (seg - 1) + (k + 1) % 3, tip]);
      const toeHint = P => { const a = mean(P.slice(0, 3)), b = P[P.length - 1], e = unit(sub(b, a)); return c => sub(c, add(a, mul(e, dot(sub(c, a), e)))); };
      addLegPart(side, 3, cs, ns, fs, toeHint, A.leg, B.leg);
    }
  }
  // ---- normals of both poses (area-weighted); given ones win; legs keep their bone-space values in _FOLD/_FOLDN
  const normalsOf = Q => { const N = Q.map(() => [0, 0, 0]); for (const f of F) for (let k = 1; k + 1 < f.length; k++) { const n = cross(sub(Q[f[k]], Q[f[0]]), sub(Q[f[k + 1]], Q[f[0]])); for (const i of [f[0], f[k], f[k + 1]]) N[i] = add(N[i], n); } return N.map(unit); };
  const FOLD = at.fold.map(v => v.slice()), N0 = normalsOf(V), FOLDN = normalsOf(V.map((p, i) => add(p, FOLD[i])));
  at.nrm.forEach((g, i) => { if (len(g) > 0.5) { N0[i] = g; FOLDN[i] = g; } });
  FOLD.forEach((f, i) => { if (len(f) < 1e-9) FOLDN[i] = N0[i]; });
  legCoord.forEach((c, k) => { FOLD[LEG_BASE + k] = c; FOLDN[LEG_BASE + k] = legNrm[k]; });
  const flat = a => a.flat(), nv = V.length;
  detail.gltf = { nodes: { bird: { extras: { hip: HIP, shoulder: SHOULDER, neck: NECK, tail_base: TAIL_BASE, bill_base: BILL_BASE, centre: CENTRE, leg_root: LEG_ROOT, leg_len: LEG_LEN,
    leg_pole: LEG_POLE, stance: STANCE, tuck: TUCK, tuck_n: TUCK_N, tail_length: TAIL_LEN, foot_h: FOOT_H, tuck_r: TUCK_R } } }, materials: { feathers: { color: [0.45, 0.45, 0.3], roughness: 0.7 } } };
  return {
    P: flat(V), polys: F,
    attribs: { N: { type: 'f32x3', data: flat(N0) }, fold: { type: 'f32x3', data: flat(FOLD) }, foldn: { type: 'f32x3', data: flat(FOLDN) }, wing: at.wing, head: at.head, tail: at.tail, leg: at.leg, fluff: at.fluff,
      cola: { type: 'f32x3', data: flat(at.cola) }, colb: { type: 'f32x3', data: flat(at.colb) } },
    primAttribs: { part: { type: 'str', data: F.map(() => 'bird') }, mat: { type: 'str', data: F.map(() => 'feathers') } },
  };
};

export const BIRD_ATTRIBUTES = ['fold', 'foldn', 'wing', 'head', 'tail', 'leg', 'fluff', 'cola', 'colb'];
export function buildBirds(g: any, file: string) {
  const b = g.once('bird', () => g.generate('bird', { code: bird }));
  return g.export('birds_glb', b, { file, parts: 'part', material: 'mat', attributes: BIRD_ATTRIBUTES });
}

export default graph('garden-birds', g => {
  const b = g.generate('bird', { code: bird });
  g.assert('bird_size', b, { expect: ['abs(bbox.size.z - 0.125) < 0.01', 'bbox.min.y > -0.002', 'abs(bbox.size.x - 0.19) < 0.02'] });
});
