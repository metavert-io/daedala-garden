// The grey heron for the garden as glTF: one skinned mesh, `heron`, on 31 named bones (body, neck1..neck6, head, tail,
// thigh/shank/tarsus/foot _L|_R, toeI/toeM/toeO/toeH _L|_R, wingA/B/C _L|_R). The page (web/src/garden/heron.js) places every
// bone itself each frame, reading the rest joints from the inverse bind matrices; the bones' rest turns are the identity
// (the page's arithmetic only uses turns relative to rest, so they cancel). Standing pose, wings spread; morph target 0
// 'fold' moves every wing vertex to where it lies folded (influence 1 = folded). _COL linear colour, _GLOSS 0 feathers,
// 1 horn (bill, legs, toes), 2 the eye. Node extra `rig`: a JSON string of measurements that are not joints.
// Page axes: x across (+x the bird's left), y up, bill toward +z; origin on the ground between the feet.
// The skin is Daedala's own: export with a skeleton, joints and weights per point.
import { graph } from 'daedala';

const heron = ({ detail }) => {
  const pi = Math.PI, lerp = (a, b, t) => a + (b - a) * t, sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = a => Math.hypot(a[0], a[1], a[2]), unit = a => mul(a, 1 / Math.max(len(a), 1e-12)), mix3 = (a, b, t) => [0, 1, 2].map(i => a[i] + (b[i] - a[i]) * t);
  const mean = P => mul(P.reduce(add, [0, 0, 0]), 1 / P.length), srgb = (r, g, b) => [r, g, b].map(c => (c / 255) ** 2.2);
  const interp = (x, xs, ys) => { if (x <= xs[0]) return ys[0]; if (x >= xs[xs.length - 1]) return ys[ys.length - 1]; let i = 0; while (x > xs[i + 1]) i++; return ys[i] + (ys[i + 1] - ys[i]) * (x - xs[i]) / (xs[i + 1] - xs[i]); };
  const C = { grey: srgb(112, 122, 138), grey_light: srgb(140, 149, 163), grey_dark: srgb(86, 94, 108), plume: srgb(142, 151, 165), plume_tip: srgb(174, 181, 192),
    slate: srgb(56, 60, 72), slate_tip: srgb(40, 42, 52), quill_base: srgb(98, 106, 120), black: srgb(24, 24, 28), white: srgb(238, 238, 233), neck: srgb(226, 226, 222),
    hindneck: srgb(196, 200, 206), belly: srgb(222, 222, 218), vent: srgb(190, 194, 200), trouser: srgb(206, 208, 208), bill: srgb(226, 178, 58), bill_ridge: srgb(150, 118, 60),
    bill_tip: srgb(196, 150, 60), lore: srgb(176, 172, 84), iris: srgb(244, 206, 48), pupil: srgb(6, 6, 6), leg: srgb(156, 138, 84), leg_hi: srgb(178, 156, 88), toe: srgb(120, 104, 68),
    claw: srgb(34, 30, 26), tail: srgb(112, 122, 136), tail_tip: srgb(82, 88, 102) };
  // ---- the plan of the bird
  const PITCH0 = 38.0 * pi / 180, U = [0, Math.sin(PITCH0), Math.cos(PITCH0)], WD = [0, Math.cos(PITCH0), -Math.sin(PITCH0)], HIP_C = [0, 0.450, -0.020];
  const T = (x, u, w) => add(add(add(HIP_C, [x, 0, 0]), mul(U, u)), mul(WD, w));                 // body-local (across, along, dorsal) -> page
  const TORSO = [[-0.150, 0.004, 0.012, 0.012, 0.012], [-0.132, 0.004, 0.032, 0.030, 0.030], [-0.100, 0.004, 0.048, 0.044, 0.046], [-0.055, 0.004, 0.061, 0.055, 0.061],
    [-0.005, 0.004, 0.070, 0.063, 0.073], [0.050, 0.004, 0.075, 0.067, 0.081], [0.105, 0.005, 0.075, 0.067, 0.083], [0.165, 0.007, 0.068, 0.062, 0.078]];
  const torsoAt = u => [1, 2, 3, 4].map(k => interp(u, TORSO.map(r => r[0]), TORSO.map(r => r[k])));
  const bodyHalfwidth = (u, w) => { const [wc, rx, ru, rd] = torsoAt(Math.min(Math.max(u, TORSO[0][0]), TORSO[TORSO.length - 1][0])), t = (w - wc) / (w >= wc ? ru : rd); return rx * Math.sqrt(Math.max(0, 1 - t * t)); };
  const backHeight = (u, x) => { const [wc, rx, ru] = torsoAt(Math.min(Math.max(u, TORSO[0][0]), TORSO[TORSO.length - 1][0])), t = Math.min(Math.abs(x) / rx, 0.98); return wc + ru * Math.sqrt(1 - t * t); };
  const NECK_UP = 80.0 * pi / 180, ND = [0, Math.sin(NECK_UP), Math.cos(NECK_UP)], NSEG = 0.055, NNECK = 6;
  const J = Array.from({ length: NNECK + 1 }, (_, k) => add(T(0, 0.200, 0.012), mul(ND, NSEG * k)));
  const HF = [0, -Math.sin(4 * pi / 180), Math.cos(4 * pi / 180)], HV = [0, HF[2], -HF[1]], HC = add(add(J[NNECK], mul(HV, 0.016)), mul(HF, 0.020));
  const Hd = (x, h, v) => add(add(add(HC, [x, 0, 0]), mul(HF, h)), mul(HV, v));
  const BILL_TIP = Hd(0, 0.178, -0.0062), EYE = [0.0178, 0.0245, 0.0050], LEG_X = 0.046;
  const legJoints = side => ({ hip: [side * 0.042, 0.450, -0.020], knee: [side * LEG_X, 0.405, 0.052], ankle: [side * LEG_X, 0.195, -0.012], foot: [side * LEG_X, 0.020, 0.010] });
  const SOLE = 0.020, TOES = [['toeI', -31.0, 0.072], ['toeM', 4.0, 0.094], ['toeO', 37.0, 0.080], ['toeH', 172.0, 0.046]];
  const SH = [0.058, 0.165, 0.048], SPAN = 0.84;
  const le = s => SH[1] + 0.020 + 0.065 * Math.sin(1.2 * pi * s) * (1 - s) ** 0.3 - 0.12 * s ** 3, chord = s => 0.245 + (s < 0.85 ? 0.035 * Math.sin(pi * s / 0.85) : 0);
  const camber = (s, c) => 0.024 * Math.sin(pi * Math.min(Math.max(c, 0), 1) ** 0.8) * (1 - 0.5 * s), dihedral = s => 0.020 * s - 0.05 * s * s;
  const wingPt = (s, c, lift = 0) => [SH[0] + SPAN * s, le(s) - chord(s) * c, SH[2] + dihedral(s) + camber(s, c) + lift];
  const ELBOW = wingPt(0.19, 0.30), WRIST = wingPt(0.44, 0.10), HAND_END = wingPt(0.64, 0.16);
  const wingFolded = (s, c, lift = 0) => {
    s = Math.min(Math.max(s, 0), 1); c = Math.min(Math.max(c, 0), 1);
    const fu = 0.128 + 0.060 * (1 - (2 * s - 1) ** 2) ** 0.8, fw = lerp(0.060, -0.052, s ** 0.9), ru = lerp(-0.095, -0.275, s ** 1.1), rw = lerp(0.046, -0.030, s ** 1.3);
    const k = c ** 0.9, u = lerp(fu, ru, k), w = lerp(fw, rw, k), floor = lerp(0.034, 0.011, sstep(-0.08, -0.27, u));   // behind the body the wings close over the tail
    return [Math.max(bodyHalfwidth(u, w), floor) + lift, u, w];
  };
  const wingW = s => { const a = sstep(0.14, 0.24, s), b = sstep(0.39, 0.49, s); return { wingA: 1 - a, wingB: a * (1 - b), wingC: b }; };
  // ---- a mesh builder (faces turned by a hint: a closed shell outward, or each face toward hint(its centre))
  const V = [], F = [], COL = [], GLOSS = [], WTS = [], FOLD = [];
  const addPart = (verts, faces, col, wts, gloss = 0, fold = null, hint = 'closed') => {
    const base = V.length, n = verts.length; let fs = faces.map(f => f.slice());
    if (hint === 'closed') { let vol = 0; for (const f of fs) for (let i = 1; i + 1 < f.length; i++) vol += dot(verts[f[0]], cross(verts[f[i]], verts[f[i + 1]])); if (vol < 0) fs = fs.map(f => f.reverse()); }
    else if (typeof hint === 'function') fs = fs.map(f => { let o = [0, 0, 0]; for (let i = 0; i < f.length; i++) o = add(o, cross(verts[f[i]], verts[f[(i + 1) % f.length]])); return dot(o, hint(mean(f.map(i => verts[i])))) >= 0 ? f : f.reverse(); });
    const per = v => (Array.isArray(v) && v.length === n && (Array.isArray(v[0]) || typeof v[0] === 'object') ? v : new Array(n).fill(v));
    V.push(...verts.map(v => [+v[0], +v[1], +v[2]])); F.push(...fs.map(f => f.map(i => base + i)));
    COL.push(...per(col)); GLOSS.push(...(Array.isArray(gloss) ? gloss : new Array(n).fill(gloss))); WTS.push(...(Array.isArray(wts) ? wts : new Array(n).fill(wts))); FOLD.push(...(fold ?? new Array(n).fill(null)));
    return base;
  };
  const eggRing = (c, t, rx, ru, rd, sides) => { const d = [0, t[2], -t[1]]; return Array.from({ length: sides }, (_, j) => { const a = 2 * pi * j / sides, cs = Math.cos(a); return add(add(c, [rx * Math.sin(a), 0, 0]), mul(d, (cs >= 0 ? ru : rd) * cs)); }); };
  const loftFaces = (nr, sides, cap0 = null, cap1 = null) => {
    const f = []; for (let i = 0; i < nr - 1; i++) for (let j = 0; j < sides; j++) f.push([i * sides + j, i * sides + (j + 1) % sides, (i + 1) * sides + (j + 1) % sides, (i + 1) * sides + j]);
    if (cap0 !== null) for (let j = 0; j < sides; j++) f.push([cap0, (j + 1) % sides, j]);
    if (cap1 !== null) for (let j = 0; j < sides; j++) f.push([cap1, (nr - 1) * sides + j, (nr - 1) * sides + (j + 1) % sides]);
    return f;
  };
  const tangents = cs => cs.map((_, i) => unit(sub(cs[Math.min(i + 1, cs.length - 1)], cs[Math.max(i - 1, 0)])));
  // ---- body and neck: one skin from the rump to the nape
  const SIDES = 16;
  const neckRadii = s => { const S = [0.050, 0.100, 0.150, 0.200, 0.260, 0.310, 0.350]; return [[0.034, 0.027, 0.0225, 0.0205, 0.0195, 0.0190, 0.0180], [0.032, 0.026, 0.0220, 0.0200, 0.0190, 0.0190, 0.0180], [0.040, 0.031, 0.0250, 0.0220, 0.0205, 0.0200, 0.0190]].map(k => interp(s, S, k)); };
  const neckNames = ['body', 'neck1', 'neck2', 'neck3', 'neck4', 'neck5', 'neck6', 'head'];
  const neckW = s => {                                                                               // half and half at a joint, all one bone at the middle of it
    if (s <= 0) return { body: 1 };
    const f = s / NSEG, i = Math.min(Math.floor(f), NNECK - 1), fr = f - i, own = neckNames[i + 1];
    if (fr < 0.5) { const a = 0.5 + 0.5 * sstep(0, 0.5, fr); return { [own]: a, [neckNames[i]]: 1 - a }; }
    const a = 0.5 + 0.5 * sstep(1, 0.5, fr); return { [own]: a, [neckNames[i + 2]]: 1 - a };
  };
  const tube = TORSO.map(([u, wc, rx, ru, rd]) => ({ c: T(0, u, wc), r: [rx, ru, rd], u, s: -1 }));
  { const A0 = T(0, TORSO[TORSO.length - 1][0], TORSO[TORSO.length - 1][1]), B0 = add(J[0], mul(ND, 0.050)), den = U[1] * ND[2] - U[2] * ND[1];
    const a_ = ((B0[1] - A0[1]) * ND[2] - (B0[2] - A0[2]) * ND[1]) / den, X0 = add(A0, mul(U, a_)), r0 = TORSO[TORSO.length - 1].slice(2, 5), r1 = neckRadii(0.050);
    for (const [t, kb] of [[0.25, [0.90, 0.88, 0.97]], [0.5, [0.74, 0.72, 0.84]], [0.75, [0.60, 0.59, 0.66]]]) {             // the bend from back to neck: the breast stays full under it
      const c = add(add(mul(A0, (1 - t) ** 2), mul(X0, 2 * t * (1 - t))), mul(B0, t * t));
      tube.push({ c, r: [0, 1, 2].map(k => Math.max(r0[k] * kb[k], r1[k])), u: TORSO[TORSO.length - 1][0] + 0.03 * t, s: 0.050 * t * t });
    }
    for (let s = 0.050; s < NSEG * NNECK + 0.021; s += NSEG / 4) tube.push({ c: add(J[0], mul(ND, s)), r: neckRadii(s), u: 9.0, s }); }
  { const tans = tangents(tube.map(st => st.c)); tube.forEach((st, i) => { st.t = i < TORSO.length ? U : tans[i]; }); }
  const colTube = (st, phi, j, i) => {
    const { u, s } = st;
    if (s < 0.012) { if (phi < 1.32) return C.grey; if (phi < 2.02) return -0.01 < u ? C.black : C.vent; if (u < -0.09) return C.vent; return C.belly; }
    if (phi > 2.55 && 0.06 < s && s < 0.30 && ((j === SIDES / 2) === (i % 2 === 0))) return C.black;          // broken black lines down the front of the neck
    if (phi < 1.0) return s < 0.12 ? mix3(C.grey, C.hindneck, sstep(0.02, 0.09, s)) : mix3(C.hindneck, C.neck, sstep(0.12, 0.26, s));
    return mix3(C.belly, C.neck, sstep(0.0, 0.08, s));
  };
  let tubeVerts;
  { const verts = [], cols = [], wts = [];
    tube.forEach((st, i) => eggRing(st.c, st.t, ...st.r, SIDES).forEach((p, j) => { const a = 2 * pi * j / SIDES; verts.push(p); cols.push(colTube(st, Math.min(a, 2 * pi - a), j, i)); wts.push(neckW(st.s)); }));
    const cap0 = verts.length, cap1 = cap0 + 1;
    verts.push(sub(tube[0].c, mul(U, 0.006)), add(tube[tube.length - 1].c, mul(ND, 0.004))); cols.push(C.vent, C.neck); wts.push({ body: 1 }, { head: 1 });
    addPart(verts, loftFaces(tube.length, SIDES, cap0, cap1), cols, wts); tubeVerts = verts; }
  // ---- head and bill
  { const HS = 18, HEAD = [[-0.0400, 0.0040, 0.0050, 0.0050, 0.0050], [-0.0345, 0.0034, 0.0130, 0.0138, 0.0128], [-0.0230, 0.0022, 0.0182, 0.0198, 0.0184],
      [-0.0090, 0.0010, 0.0208, 0.0224, 0.0208], [0.0050, 0.0000, 0.0214, 0.0226, 0.0210], [0.0190, -0.0010, 0.0200, 0.0206, 0.0196], [0.0330, -0.0020, 0.0170, 0.0172, 0.0172],
      [0.0450, -0.0030, 0.0136, 0.0138, 0.0142], [0.0560, -0.0038, 0.0108, 0.0116, 0.0122], [0.0850, -0.0046, 0.0086, 0.0096, 0.0098], [0.1200, -0.0054, 0.0060, 0.0068, 0.0066],
      [0.1520, -0.0060, 0.0034, 0.0040, 0.0037]], BILL_FROM = 8;
    const colHead = (h, phi) => {
      if (h >= 0.056) return mix3(phi < 0.45 ? C.bill_ridge : C.bill, C.bill_tip, sstep(0.11, 0.17, h));      // bill: yellow, a darker ridge, a duller tip
      if (h > 0.034) return 0.7 < phi && phi < 2.2 ? C.lore : C.white;                                       // bare skin between eye and bill
      if (h < -0.030) return phi < 1.35 ? C.black : C.white;                                                  // the two stripes meet on the nape
      const lo = lerp(0.38, 0.62, sstep(-0.02, 0.03, h)), hi = lerp(1.30, 0.98, sstep(-0.02, 0.03, h));
      return lo < phi && phi < hi && h < 0.030 ? C.black : C.white;
    };
    const verts = [], cols = [], gl = [];
    HEAD.forEach(([h, vc, rx, ru, rd], i) => eggRing(Hd(0, h, vc), HF, rx, ru, rd, HS).forEach((p, j) => { const a = 2 * pi * j / HS; verts.push(p); cols.push(colHead(h, Math.min(a, 2 * pi - a))); gl.push(i >= BILL_FROM ? 1 : 0); }));
    const cap0 = verts.length; verts.push(Hd(0, -0.0425, 0.0042), BILL_TIP); cols.push(C.black, C.bill_tip); gl.push(0, 1);
    addPart(verts, loftFaces(HEAD.length, HS, cap0, cap0 + 1), cols, { head: 1 }, gl);
    for (const side of [1, -1]) {                                                                          // eyes: a yellow bead with a black pupil
      const [ex, eh, ev] = EYE, R = 0.0060, ES = 10, c0 = Hd(side * (ex - 0.0030), eh, ev), vs = [add(c0, [side * R, 0, 0])], ec = [C.pupil];
      for (const [la, col] of [[0.42, C.pupil], [0.62, C.iris], [1.05, C.iris], [1.45, C.iris]]) for (let j = 0; j < ES; j++) { const a = 2 * pi * j / ES; vs.push(add(add(add(c0, [side * R * Math.cos(la), 0, 0]), mul(HV, R * Math.sin(la) * Math.cos(a))), mul(HF, R * Math.sin(la) * Math.sin(a)))); ec.push(col); }
      const ef = []; for (let j = 0; j < ES; j++) ef.push([0, 1 + j, 1 + (j + 1) % ES]); for (let r = 0; r < 3; r++) for (let j = 0; j < ES; j++) ef.push([1 + r * ES + j, 1 + (r + 1) * ES + j, 1 + (r + 1) * ES + (j + 1) % ES, 1 + r * ES + (j + 1) % ES]);
      addPart(vs, ef, ec, { head: 1 }, 2, null, c => add(sub(c, c0), [side * 0.002, 0, 0]));
    } }
  // a flat feather along points: two edges half `widths` apart along `across`, ending in a point; tilt overlaps neighbours like slats
  const ribbon = (points, widths, across, col, wts, { tip = true, gloss = 0, fold = null, hint = null } = {}) => {
    const vs = [], n = points.length, last = tip ? n - 1 : n;
    for (let i = 0; i < last; i++) { const a = unit(Array.isArray(across[0]) ? across[i] : across); vs.push(sub(points[i], mul(a, widths[i])), add(points[i], mul(a, widths[i]))); }
    const fs = []; for (let i = 0; i < last - 1; i++) fs.push([2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2]);
    if (tip) { vs.push(points[n - 1]); fs.push([2 * (last - 1), 2 * (last - 1) + 1, 2 * last]); }
    return addPart(vs, fs, Array.isArray(col[0]) ? col : new Array(vs.length).fill(col), Array.isArray(wts) ? wts : new Array(vs.length).fill(wts), gloss, fold, hint);
  };
  for (const side of [1, -1])                                                                              // the two long black plumes from the nape
    ribbon([Hd(side * 0.004, -0.036, 0.008), Hd(side * 0.006, -0.066, 0.004), Hd(side * 0.008, -0.100, -0.008), Hd(side * 0.009, -0.134, -0.026)], [0.0034, 0.0030, 0.0022], [1, 0, 0], C.black, { head: 1 }, { hint: () => HV });
  // ---- plumes on the body: long pale plumes over the back, long white plumes hanging over the breast
  for (const side of [1, -1]) for (let i = 0; i < 5; i++) {
    const x0 = 0.010 + 0.012 * i, x1 = 0.016 + 0.016 * i, u0 = 0.150 - 0.012 * i, u1 = -0.040 - 0.020 * i - 0.012 * (i % 2), ts = [0.0, 0.3, 0.62, 0.86, 1.0];
    const pts = ts.map(t => { const x = lerp(x0, x1, t), u = lerp(u0, u1, t); return T(side * x, u, backHeight(u, x * 0.8) + 0.004 + 0.012 * Math.sin(pi * t) ** 0.7 - 0.012 * t * t); });
    ribbon(pts, [0.0042, 0.0054, 0.0050, 0.0032], [1, 0, 0], [0, 0, 0.3, 0.3, 0.62, 0.62, 0.86, 0.86, 1.0].map(t => mix3(C.plume, C.plume_tip, t)), { body: 1 }, { hint: () => WD });
  }
  { const ringOf = i => tubeVerts.slice(i * SIDES, (i + 1) * SIDES), rTop = TORSO.length + 4;
    [5, 6, 7, 8, 9, 10, 11].forEach((j, n) => {
      const rows = [rTop + (n % 2), rTop - 1, rTop - 3, rTop - 4 - (n % 2)], pts = [], acr = [], ws = [];
      rows.forEach((i, k) => { const st = tube[i], p = ringOf(i)[j], out = unit(sub(p, st.c)); pts.push(add(p, mul(out, 0.003 + 0.006 * Math.sin(pi * k / 3.4)))); acr.push(unit(sub(ringOf(i)[(j + 1) % SIDES], ringOf(i)[(j - 1 + SIDES) % SIDES]))); ws.push(neckW(st.s * 0.5)); });
      const L3 = pts[3], end = sub(add(L3, mul(unit(sub(L3, pts[2])), 0.022)), mul(unit(sub(L3, tube[rows[3]].c)), 0.002)); pts.push(end);
      const wl = [...ws.flatMap(w => [w, w]), { body: 1 }], o = tube[rows[1]].c;
      ribbon(pts, [0.0050, 0.0064, 0.0058, 0.0036], [...acr, acr[3]], Array.from({ length: 9 }, (_, k) => mix3(C.neck, C.white, k / 8)), wl, { hint: c => sub(c, o) });
    }); }
  // ---- tail
  { const tv = [], tc = [], tw = [];
    for (const t of [0.0, 0.35, 0.7, 1.0]) for (const xj of [-1.0, -0.5, 0.0, 0.5, 1.0]) { tv.push(T(xj * (0.026 + 0.020 * t), -0.112 - 0.140 * t * (1 - 0.05 * Math.abs(xj)), 0.016 - 0.022 * t + 0.004 * (1 - xj * xj))); tc.push(mix3(C.tail, C.tail_tip, t)); tw.push(t > 0 ? { tail: 1 } : { tail: 0.5, body: 0.5 }); }
    const f = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) f.push([i * 5 + j, i * 5 + j + 1, (i + 1) * 5 + j + 1, (i + 1) * 5 + j]);
    addPart(tv, f, tc, tw, 0, null, () => WD); }
  // ---- wings: a sheet of coverts over a fan of flight feathers; each vertex also knows where it lies folded (the morph)
  { const S_COV = [-0.03, 0.03, 0.09, 0.15, 0.21, 0.27, 0.33, 0.39, 0.45, 0.50, 0.55, 0.60, 0.66], C_COV = [0.0, 0.035, 0.10, 0.19, 0.29, 0.40, 0.50], N_SEC = 13, N_PRI = 10;
    const sfOf = s => (s <= 0.45 ? s : 0.45 + (s - 0.45) * (0.55 / 0.21));
    const colCovert = (s, c) => { let base = mix3(C.grey_dark, C.grey, sstep(0.0, 0.12, c)); base = mix3(base, C.grey_light, sstep(0.30, 0.50, c)); if (0.385 < s && s < 0.53 && c < 0.14) return c < 0.02 && 0.40 < s && s < 0.52 ? C.white : C.black; return base; };
    for (const side of [1, -1]) {
      const mir = p => T(side * p[0], p[1], p[2]), sx = side > 0 ? '_L' : '_R', names = w => Object.fromEntries(Object.entries(w).filter(([, v]) => v > 1e-4).map(([k, v]) => [k + sx, v]));
      { const wv = [], wc = [], ww = [], wfold = [], nc = C_COV.length;
        S_COV.forEach((s, i) => { const cmax = lerp(1.0, 0.55, sstep(0.45, 0.66, s)); C_COV.forEach((c, k) => { const edge = Math.min(1, k / 1.5, (i + 0.4) / 1.4);
          wv.push(mir(wingPt(s, c * cmax, 0.0045 * edge))); wfold.push(mir(wingFolded(sfOf(s), c, lerp(-0.002, 0.0075, edge)))); wc.push(colCovert(s, c)); ww.push(names(wingW(s))); }); });
        const wf = []; for (let i = 0; i < S_COV.length - 1; i++) for (let k = 0; k < nc - 1; k++) wf.push([i * nc + k, i * nc + k + 1, (i + 1) * nc + k + 1, (i + 1) * nc + k]);
        addPart(wv, wf, wc, ww, 0, wfold, () => WD); }
      const feathers = [];
      for (let k = 0; k < N_SEC; k++) { const sb = 0.012 + 0.0345 * k; feathers.push({ base: wingPt(sb, 0.36), tip: wingPt(sb + 0.012, 1.0), hw: 0.0345 * SPAN * 0.62, sf: 0.02 + 0.41 * k / (N_SEC - 1), ds: 0.41 / (N_SEC - 1) * 0.62, sw: sb, tertial: k < 3, slot: 0 }); }
      for (let j = 0; j < N_PRI; j++) {
        const f = j / (N_PRI - 1), ang = lerp(10.0, 82.0, f ** 0.9) * pi / 180, R = lerp(0.275, 0.470, f ** 0.75), sb = 0.455 + 0.019 * j, base = wingPt(sb, lerp(0.30, 0.14, f));
        const tip = [WRIST[0] + R * Math.sin(ang), WRIST[1] - R * Math.cos(ang), 0]; tip[2] = SH[2] + dihedral((tip[0] - SH[0]) / SPAN) - 0.006;
        feathers.push({ base, tip, hw: lerp(0.030, 0.019, sstep(0.45, 0.8, f)), sf: 0.47 + 0.53 * f, ds: 0.53 / (N_PRI - 1) * 0.62, sw: 0.6, tertial: false, slot: sstep(0.45, 0.8, f) });
      }
      for (const ft of feathers) {
        const b = ft.base, tp = ft.tip, axis = unit([tp[0] - b[0], tp[1] - b[1], 0]), acr = [axis[1], -axis[0], 0];
        const rows = [[0.0, 0.34, 0.75], [0.30, 0.56, 1.0], [0.62, 0.78, 1.0 - 0.25 * ft.slot], [0.88, 0.94, 0.62 - 0.2 * ft.slot], [1.0, 1.0, 0.0]], pts = [], wd = [], cs = [];
        for (const [t, , wk] of rows) {
          const p = add(b, mul(sub(tp, b), t)), sp = (p[0] - SH[0]) / SPAN; p[2] = lerp(b[2] - 0.0035, tp[2], t) + 0.012 * Math.sin(pi * t) * (1 - sp);   // a little arched along its length
          pts.push(p); wd.push(ft.hw * wk);
          let q = mix3(C.quill_base, C.slate, sstep(0.0, 0.5, t)); q = mix3(q, C.slate_tip, sstep(0.6, 1.0, t)); if (ft.tertial) q = mix3(C.grey, C.grey_dark, t); cs.push(q);
        }
        const vs = [], fl = [];
        rows.slice(0, -1).forEach(([, cf, wk], i) => { for (const sg of [-1, 1]) {
          vs.push(mir(add(add(pts[i], mul(acr, sg * wd[i])), [0, 0, -sg * 0.10 * wd[i]])));                // slats: each feather's outer edge dips under its neighbour
          fl.push(mir(wingFolded(ft.sf + sg * ft.ds * wk, cf, 0.0035 - sg * 0.0012))); } });
        vs.push(mir(pts[pts.length - 1])); fl.push(mir(wingFolded(ft.sf, 1.0, 0.0035)));
        const nr = rows.length, fs = []; for (let i = 0; i < nr - 2; i++) fs.push([2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2]); fs.push([2 * (nr - 2), 2 * (nr - 2) + 1, 2 * (nr - 1)]);
        addPart(vs, fs, [...cs.slice(0, -1).flatMap(c => [c, c]), cs[cs.length - 1]], names(wingW(ft.sw)), 0, fl, () => WD);
      }
    } }
  // ---- legs: feathered shank, the knob of the ankle, the long bare tarsus, four toes
  const tubeSeg = (points, radii, sides, cols, wts, gloss = 1, squash = 1, up = null) => {
    const tn = tangents(points), vs = [], cl = [], wl = [];
    points.forEach((p, i) => {
      const a0 = unit(cross(tn[i], up ?? (Math.abs(tn[i][0]) < 0.9 ? [1, 0, 0] : [0, 0, 1]))), b0 = cross(tn[i], a0);
      for (let j = 0; j < sides; j++) { const a = 2 * pi * j / sides; vs.push(add(p, mul(add(mul(a0, Math.cos(a)), mul(b0, Math.sin(a) * squash)), radii[i]))); cl.push(Array.isArray(cols[0]) ? cols[i] : cols); wl.push(Array.isArray(wts) ? wts[i] : wts); }
    });
    const c0 = vs.length; vs.push(sub(points[0], mul(tn[0], radii[0] * 0.5)), add(points[points.length - 1], mul(tn[tn.length - 1], radii[radii.length - 1] * 0.8))); cl.push(cl[0], cl[cl.length - 1]); wl.push(wl[0], wl[wl.length - 1]);
    addPart(vs, loftFaces(points.length, sides, c0, c0 + 1), cl, wl, gloss);
  };
  const LS = 8;
  for (const side of [1, -1]) {
    const sx = side > 0 ? '_L' : '_R', jt = legJoints(side), K = jt.knee, Ak = jt.ankle, Ft = jt.foot, d1 = unit(sub(Ak, K)), d2 = unit(sub(Ft, Ak));
    const pts = [sub(K, mul(d1, 0.02)), add(K, mul(d1, 0.03)), add(K, mul(d1, 0.075)), add(K, mul(d1, 0.105)), add(K, mul(d1, 0.125)), sub(Ak, mul(d1, 0.022)), sub(Ak, mul(d1, 0.010)), sub(Ak, mul(d1, 0.002)), add(Ak, mul(d2, 0.008))];
    const rad = [0.0255, 0.0235, 0.0185, 0.0120, 0.0082, 0.0068, 0.0086, 0.0102, 0.0090], cl = [C.trouser, C.trouser, C.trouser, C.trouser, C.leg_hi, C.leg_hi, C.leg, C.leg, C.leg], gl = [0, 0, 0, 0, 1, 1, 1, 1, 1];
    for (const [g0, g1] of [[0, 4], [3, 9]]) tubeSeg(pts.slice(g0, g1), rad.slice(g0, g1), LS, cl.slice(g0, g1), { ['shank' + sx]: 1 }, gl[g0 + 1]);   // feathers, then bare leg
    tubeSeg([add(Ak, mul(d2, 0.002)), add(Ak, mul(d2, 0.020)), add(Ak, mul(d2, 0.06)), sub(Ft, mul(d2, 0.05)), sub(Ft, mul(d2, 0.012)), add(Ft, mul(d2, 0.002))], [0.0086, 0.0064, 0.0058, 0.0056, 0.0062, 0.0082], LS,
      [C.leg, C.leg, C.leg, C.leg, C.leg, C.toe], { ['tarsus' + sx]: 1 });
    tubeSeg([add(Ft, [0, 0.006, 0]), sub(Ft, [0, 0.004, 0]), sub(Ft, [0, 0.012, 0])], [0.0072, 0.0086, 0.0060], LS, C.toe, { ['foot' + sx]: 1 });
    for (const [name, bearing, length] of TOES) {
      const a = bearing * pi / 180 * side, d = [Math.sin(a), 0, Math.cos(a)];
      const tp = [sub(add(Ft, mul(d, 0.004)), [0, 0.010, 0]), sub(add(Ft, mul(d, 0.26 * length)), [0, SOLE - 0.0050, 0]), sub(add(Ft, mul(d, 0.60 * length)), [0, SOLE - 0.0042, 0]), sub(add(Ft, mul(d, 0.90 * length)), [0, SOLE - 0.0034, 0]), sub(add(Ft, mul(d, length)), [0, SOLE - 0.0016, 0])];
      tubeSeg(tp, [0.0056, 0.0050, 0.0042, 0.0032, 0.0012], 6, [C.toe, C.toe, C.toe, C.toe, C.claw], { [name + sx]: 1 }, 1, 0.82, [0, 1, 0]);
    }
  }
  // ---- the skeleton (rest heads are the joints)
  const BONES = [['body', null, HIP_C]];
  for (let k = 0; k < NNECK; k++) BONES.push([`neck${k + 1}`, k === 0 ? 'body' : `neck${k}`, J[k]]);
  BONES.push(['head', `neck${NNECK}`, J[NNECK]], ['tail', 'body', T(0, -0.115, 0.010)]);
  for (const side of [1, -1]) {
    const sx = side > 0 ? '_L' : '_R', jt = legJoints(side);
    BONES.push(['thigh' + sx, 'body', jt.hip], ['shank' + sx, 'thigh' + sx, jt.knee], ['tarsus' + sx, 'shank' + sx, jt.ankle], ['foot' + sx, 'tarsus' + sx, jt.foot]);
    for (const [name] of TOES) BONES.push([name + sx, 'foot' + sx, jt.foot]);
    const m = p => T(side * p[0], p[1], p[2]);
    BONES.push(['wingA' + sx, 'body', m(SH)], ['wingB' + sx, 'wingA' + sx, m(ELBOW)], ['wingC' + sx, 'wingB' + sx, m(WRIST)]);
  }
  const boneIndex = Object.fromEntries(BONES.map((b, k) => [b[0], k]));
  // ---- out: joints and weights (four a point, the largest, scaled to sum to 1), the fold as offsets, normals
  const nv = V.length, joints = new Float32Array(nv * 4), weights = new Float32Array(nv * 4), fold = new Float32Array(nv * 3), N = V.map(() => [0, 0, 0]);
  WTS.forEach((w, i) => { const e = Object.entries(w).filter(([, x]) => x > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4), tot = e.reduce((s, [, x]) => s + x, 0);
    e.forEach(([name, x], c) => { if (!(name in boneIndex)) throw new Error(`no bone ${name}`); joints[i * 4 + c] = boneIndex[name]; weights[i * 4 + c] = x / tot; }); });
  FOLD.forEach((f, i) => { if (f) for (let c = 0; c < 3; c++) fold[i * 3 + c] = f[c] - V[i][c]; });
  // smooth normals weighted by each corner's angle (area weighting leans toward the big faces of fans and caps)
  for (const f of F) {
    let fn = [0, 0, 0]; for (let k = 0; k < f.length; k++) fn = add(fn, cross(V[f[k]], V[f[(k + 1) % f.length]])); fn = unit(fn);
    for (let k = 0; k < f.length; k++) { const p = V[f[k]], a = unit(sub(V[f[(k + f.length - 1) % f.length]], p)), b = unit(sub(V[f[(k + 1) % f.length]], p)); N[f[k]] = add(N[f[k]], mul(fn, Math.acos(Math.min(1, Math.max(-1, dot(a, b)))))); }
  }
  let height = 0; for (const p of V) height = Math.max(height, p[1]);
  const rig = { pitch0: PITCH0, sole: SOLE, neck_seg: NSEG, bill_tip: BILL_TIP, head_centre: HC, eye: Hd(...EYE), toes: Object.fromEntries(TOES.map(([n, b, l]) => [n, [b, l]])), span: SPAN + SH[0],
    shoulder: T(...SH), wing_tip: T(SH[0] + SPAN, le(1.0) + 0.115, SH[2] - 0.03), tail_tip: T(0, -0.252, -0.006), height };
  detail.gltf = { skeleton: BONES.map(([name, parent, head]) => ({ name, parent, head })), nodes: { heron: { extras: { rig: JSON.stringify(rig) } } },
    materials: { heron: { color: [0.55, 0.58, 0.62], roughness: 0.7, doubleSided: true } } };
  return { P: V.flat(), polys: F,
    attribs: { N: { type: 'f32x3', data: N.map(unit).flat() }, col: { type: 'f32x3', data: COL.flat() }, gloss: GLOSS, joints: { type: 'f32x4', data: joints }, weights: { type: 'f32x4', data: weights }, fold: { type: 'f32x3', data: fold } },
    primAttribs: { part: { type: 'str', data: F.map(() => 'heron') }, mat: { type: 'str', data: F.map(() => 'heron') } } };
};

export function buildHeron(g: any, file: string) {
  const h = g.once('heron', () => g.generate('heron', { code: heron }));
  return g.export('heron_glb', h, { file, parts: 'part', material: 'mat', attributes: ['col', 'gloss'], morphs: { fold: 'fold' } });
}

export default graph('garden-heron', g => {
  const h = g.generate('heron', { code: heron });
  g.assert('heron_size', h, { expect: ['abs(bbox.max.y - 0.95) < 0.05', 'bbox.min.y > -0.005', 'abs(bbox.size.x - 1.8) < 0.1'] });
});
