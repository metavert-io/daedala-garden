// The ground's and the stones' tiles, made by Daedala: tiles that repeat seamlessly, each a unit-square height field whose
// layers a fieldwrangle paints from noise that repeats every whole tile (tnoise, tfbm, tcellular), or modelled stones
// photographed from above with `bake` (mode 'tile': whatever crosses an edge comes back in at the opposite one).
//   granite (0.80 m)    the standing stones' skin: grains of feldspar, quartz, biotite and hornblende, a few millimetres each
//   stone_dark (0.80)   the pebbles' grain: dark water-worn stone with pale specks and quartz veins
//   gravel (0.60)       the raked court: crushed granite chips, modelled one by one in three layers and baked from above
//   earth (0.60)        bare soil of the paths: crumbs, sand, small stones, pine needles
//   pond_bed (0.80)     the floor of the pond: olive silt, algae, stones, sunk leaves and twigs
//   rock (1.40)         the stones' relief (rock_n): scaling sheets, joints, cracks, pits; normal and shelter
//   lichen (0.90)       the stones' lichen (lichen_m): crusts that grew out from a point, pale grey-green and a few ochre
//   bed_sand (0.40), bed_gravel (0.40)   the stream bed and the beach: sand, and river gravel bedded in it (+ bed_h)
// Formats (tiles: _c sRGB colour, _n R,G normal (+y up the image), B roughness, A height). The page's
// tile sizes are fixed in materials.js and stonework.js: TILE below must match them.
import { writeImage } from 'daedala';
import { execFileSync } from 'node:child_process';
import { statSync, unlinkSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export const TILE = { granite: 0.80, stone_dark: 0.80, gravel: 0.60, earth: 0.60, pond_bed: 0.80, rock: 1.40, lichen: 0.90, bed_sand: 0.40, bed_gravel: 0.40 };
const hex = (h: string) => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16) / 255);

// ------------------------------------------------------------------ shared pieces (inside each painter's own source, so they are in its cache key)
// normals from the relief (mm) over the tile's real size, wrapping round its edges; +y up the image
const tileNormals = ({ nx, nz, relief, nrx, nry, params: p }) => {
  const k = 0.001 * nx / p.metres / 2;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const h = (a, b) => relief[((b + nz) % nz) * nx + ((a + nx) % nx)], gx = (h(i + 1, j) - h(i - 1, j)) * k, gy = (h(i, j + 1) - h(i, j - 1)) * k, l = Math.hypot(gx, gy, 1);
    nrx[j * nx + i] = -gx / l; nry[j * nx + i] = -gy / l;
  }
};

// ------------------------------------------------------------------ granite
const granite = ({ n, x, z, cr, cg, cb, relief, rough, tnoise, tfbm, tcellular, smooth, params: p }) => {
  const C = p.col, frac = t => t - Math.floor(t), mixc = (k, a, b) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  for (let i = 0; i < n; i++) {
    const u = x[i], v = z[i];
    // grains about 3.5 mm (230 a tile), each one mineral; smaller ones between (1.5 mm)
    const wu = u + 0.0016 * tfbm(u, v, 40, 40, 2, 0.5, 1.1), wv = v + 0.0016 * tfbm(u, v, 40, 40, 2, 0.5, 2.1);
    const [d1, d2, id] = tcellular(wu, wv, 230, 230, 0.95), [e1, e2, id2] = tcellular(wu, wv, 560, 560, 0.95);
    const small = frac(id2 * 7.13) < 0.42, r = small ? frac(id2 * 3.71) : frac(id * 3.71), t = frac((small ? id2 : id) * 13.7);
    let col, rg, rel;
    if (r < 0.07) { col = mixc(t, C.biotite, C.biotite2); rg = 0.42; rel = -0.08; }
    else if (r < 0.13) { col = mixc(t, C.horn, C.horn2); rg = 0.55; rel = -0.03; }
    else if (r < 0.45) { col = mixc(t, C.quartz, C.quartz2); rg = 0.38; rel = 0.06; }
    else { col = mixc(t, C.feld, C.feld2); if (frac(id * 5.3) < 0.1) col = mixc(0.5, col, C.pink); rg = 0.74; rel = 0.0; }
    // grain edges a shade darker (weathering opens them), cleavage glints in the feldspar
    const edge = smooth(0.0, 0.09, (small ? e2 - e1 : d2 - d1)), sh = 0.9 + 0.1 * edge;
    // slow mottling and stains, the specks of the rock flour that sits in the hollows
    const mott = tfbm(u, v, 3, 3, 4, 0.55, 3.3), stain = smooth(0.15, 0.55, tfbm(u, v, 5, 5, 3, 0.5, 4.4));
    col = col.map(c => c * sh * (1 + 0.07 * mott));
    col = mixc(stain * 0.18, col, C.stain);
    const fine = tnoise(u, v, 700, 700, 5.5) - 0.5;
    const pit = smooth(0.08, 0.02, tcellular(u, v, 60, 60, 0.9)[0]) * (frac(tcellular(u, v, 60, 60, 0.9)[2] * 9.1) < 0.12 ? 1 : 0);
    col = mixc(pit * 0.35, col, C.pit);
    cr[i] = col[0]; cg[i] = col[1]; cb[i] = col[2];
    relief[i] = rel + fine * 0.05 - (1 - edge) * 0.04 + 0.25 * tfbm(u, v, 9, 9, 3, 0.5, 6.6) - pit * 0.5;
    rough[i] = rg + 0.06 * (1 - edge) + stain * 0.05;
  }
};

// ------------------------------------------------------------------ the pebbles' dark stone
const stoneDark = ({ n, x, z, cr, cg, cb, relief, rough, tnoise, tfbm, tcellular, smooth, params: p }) => {
  const C = p.col, frac = t => t - Math.floor(t), mixc = (k, a, b) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  for (let i = 0; i < n; i++) {
    const u = x[i], v = z[i];
    const m = 0.5 + 0.5 * tfbm(u + 0.05 * tfbm(u, v, 6, 6, 2, 0.5, 1.7), v, 4, 4, 4, 0.55, 1.1);
    let col = mixc(m, C.dark, C.mid);
    col = mixc(smooth(0.55, 0.8, 0.5 + 0.5 * tfbm(u, v, 7, 7, 3, 0.5, 2.2)) * 0.3, col, C.blue);
    // pale specks (feldspar in the matrix), a few millimetres
    const [s1, , sid] = tcellular(u, v, 150, 150, 0.9), speck = smooth(0.22, 0.1, s1) * (frac(sid * 7.7) < 0.22 ? 1 : 0);
    col = mixc(speck * (0.35 + 0.4 * frac(sid * 3.1)), col, C.speck);
    // quartz veins: thin lines that wander, some broken off
    const wu = u + 0.03 * tfbm(u, v, 5, 5, 3, 0.5, 3.3), wv = v + 0.03 * tfbm(u, v, 5, 5, 3, 0.5, 4.4);
    const wu2 = u + 0.02 * tfbm(u, v, 13, 13, 2, 0.5, 3.9), wv2 = v + 0.02 * tfbm(u, v, 13, 13, 2, 0.5, 4.9);
    const [a1, a2] = tcellular(wu2, wv2, 3, 3, 1.0), vein = smooth(0.007, 0.0, a2 - a1) * smooth(0.55, 0.68, tnoise(u, v, 4, 4, 5.5));
    const [b1, b2] = tcellular(wu2, wv2, 7, 7, 1.0), hair = smooth(0.005, 0.0, b2 - b1) * smooth(0.6, 0.72, tnoise(u, v, 6, 6, 6.6));
    col = mixc(vein * 0.45, col, C.vein); col = mixc(hair * 0.25, col, C.vein);
    const grain = tnoise(u, v, 600, 600, 7.7) - 0.5;
    col = col.map(c => c * (1 + 0.06 * grain));
    cr[i] = col[0]; cg[i] = col[1]; cb[i] = col[2];
    relief[i] = 0.25 * tfbm(u, v, 12, 12, 3, 0.5, 8.8) + grain * 0.04 + vein * 0.12 + speck * 0.03;
    rough[i] = 0.5 - vein * 0.12 + 0.04 * (1 - m);
  }
};

// ------------------------------------------------------------------ earth: bare soil
const earth = ({ n, nx, x, z, cr, cg, cb, relief, rough, tnoise, tfbm, tcellular, rand, smooth, params: p }) => {
  const C = p.col, frac = t => t - Math.floor(t), mixc = (k, a, b) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  // things stamped on with wrap-round: small stones (ellipses), and pine needles and bits of twig (thin strands)
  const thing = new Float32Array(n), kind = new Float32Array(n), tone = new Float32Array(n), hgt = new Float32Array(n);
  const stamp = (cx, cz, ax, az, a, k, t, h, sharp) => {
    const r = Math.max(ax, az) + 2 / nx, i0 = Math.floor((cx - r) * nx), i1 = Math.ceil((cx + r) * nx), j0 = Math.floor((cz - r) * nx), j1 = Math.ceil((cz + r) * nx), c = Math.cos(a), s = Math.sin(a);
    for (let j = j0; j <= j1; j++) for (let q = i0; q <= i1; q++) {
      const qx = (q + 0.5) / nx - cx, qz = (j + 0.5) / nx - cz, lx = (qx * c + qz * s) / ax, lz = (-qx * s + qz * c) / az, d = lx * lx + lz * lz;
      if (d > 1) continue;
      const idx = ((j % nx) + nx) % nx * nx + ((q % nx) + nx) % nx, m = sharp ? 1 : Math.sqrt(1 - d);
      if (h * m > hgt[idx] || thing[idx] === 0) { thing[idx] = sharp ? 1 : smooth(0, 0.25, 1 - d); kind[idx] = k; tone[idx] = t; hgt[idx] = h * m; }
    }
  };
  for (let k = 0; k < p.stones; k++) { const s = 0.002 + 0.007 * rand(k, 3) ** 2; stamp(rand(k, 0), rand(k, 1), s * 1.2, s * (0.6 + 0.3 * rand(k, 4)), rand(k, 2) * Math.PI, 1, rand(k, 5), s * 400, false); }
  for (let k = 0; k < p.needles; k++) { const L = 0.02 + 0.04 * rand(k, 13); stamp(rand(k, 10), rand(k, 11), L / 2, 0.0006 + 0.0004 * rand(k, 14), rand(k, 12) * Math.PI, 2, rand(k, 15), 0.6, true); }
  for (let k = 0; k < p.chips; k++) { const s = 0.004 + 0.006 * rand(k, 23); stamp(rand(k, 20), rand(k, 21), s, s * 0.7, rand(k, 22) * Math.PI, 3, rand(k, 24), 0.4, true); }
  for (let i = 0; i < n; i++) {
    const u = x[i], v = z[i];
    const m = 0.5 + 0.5 * tfbm(u + 0.04 * tfbm(u, v, 5, 5, 2, 0.5, 1.2), v, 3, 3, 4, 0.55, 1.1), damp = smooth(0.45, 0.75, 0.5 + 0.5 * tfbm(u, v, 4, 4, 3, 0.5, 2.3));
    let col = mixc(m, C.dark, C.mid);
    col = mixc(damp * 0.5, col, C.damp);
    const [c1, c2, cid] = tcellular(u, v, 90, 90, 0.9), crumb = smooth(0.0, 0.25, c2 - c1);              // crumbs of soil, each its own shade
    col = col.map(c => c * (0.82 + 0.3 * frac(cid * 5.7)) * (0.85 + 0.15 * crumb));
    const [g1, , gid] = tcellular(u, v, 420, 420, 0.9), sand = smooth(0.3, 0.12, g1) * (frac(gid * 3.3) < 0.18 ? 1 : 0);
    col = mixc(sand * 0.6, col, C.sand);
    let rel = crumb * 0.9 + 0.6 * tfbm(u, v, 6, 6, 3, 0.5, 3.3) + sand * 0.1, rg = 0.84 - damp * 0.06;
    if (thing[i] > 0) {
      const t = tone[i], k = kind[i];
      const tc = k === 1 ? mixc(t, C.pebble0, C.pebble1) : k === 2 ? mixc(t, C.needle0, C.needle1) : mixc(t, C.bark0, C.bark1);
      col = mixc(thing[i] * (k === 1 ? 0.95 : 0.85), col, tc.map(c => c * (k === 1 ? 0.75 + 0.3 * (hgt[i] / Math.max(hgt[i], 1e-6)) : 1)));
      rel += hgt[i]; rg = k === 1 ? 0.6 : 0.75;
    }
    cr[i] = col[0]; cg[i] = col[1]; cb[i] = col[2]; relief[i] = rel; rough[i] = rg;
  }
};

// ------------------------------------------------------------------ the pond's floor
const pondBed = ({ n, nx, x, z, cr, cg, cb, relief, rough, tnoise, tfbm, tcellular, rand, smooth, params: p }) => {
  const C = p.col, mixc = (k, a, b) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const thing = new Float32Array(n), kind = new Float32Array(n), tone = new Float32Array(n), hgt = new Float32Array(n);
  const stamp = (cx, cz, ax, az, a, k, t, h, lobes) => {
    const r = Math.max(ax, az) * 1.2 + 2 / nx, i0 = Math.floor((cx - r) * nx), i1 = Math.ceil((cx + r) * nx), j0 = Math.floor((cz - r) * nx), j1 = Math.ceil((cz + r) * nx), c = Math.cos(a), s = Math.sin(a);
    for (let j = j0; j <= j1; j++) for (let q = i0; q <= i1; q++) {
      const qx = (q + 0.5) / nx - cx, qz = (j + 0.5) / nx - cz, lx = (qx * c + qz * s) / ax, lz = (-qx * s + qz * c) / az;
      let d = lx * lx + lz * lz;
      if (lobes) { const ang = Math.atan2(lz, lx); d /= (1 + 0.14 * Math.cos(ang * lobes + t * 6)) ** 2; }   // a leaf's lobes
      if (d > 1) continue;
      const idx = ((j % nx) + nx) % nx * nx + ((q % nx) + nx) % nx, m = Math.sqrt(1 - d);
      if (h * m >= hgt[idx]) { thing[idx] = smooth(0, 0.2, 1 - d); kind[idx] = k; tone[idx] = t; hgt[idx] = h * m; }
    }
  };
  for (let k = 0; k < p.leaves; k++) { const s = 0.012 + 0.018 * rand(k, 3); stamp(rand(k, 0), rand(k, 1), s, s * (0.45 + 0.3 * rand(k, 4)), rand(k, 2) * Math.PI, 2, rand(k, 5), 0.4, rand(k, 6) < 0.3 ? 5 : 0); }
  for (let k = 0; k < p.stones; k++) { const s = 0.003 + 0.012 * rand(k, 13) ** 2; stamp(rand(k, 10), rand(k, 11), s * 1.2, s * (0.7 + 0.3 * rand(k, 14)), rand(k, 12) * Math.PI, 1, rand(k, 15), s * 500, 0); }
  for (let k = 0; k < p.twigs; k++) { const L = 0.03 + 0.06 * rand(k, 23); stamp(rand(k, 20), rand(k, 21), L / 2, 0.0012, rand(k, 22) * Math.PI, 3, rand(k, 24), 0.8, 0); }
  for (let i = 0; i < n; i++) {
    const u = x[i], v = z[i];
    const silt = 0.5 + 0.5 * tfbm(u + 0.05 * tfbm(u, v, 4, 4, 2, 0.5, 1.4), v, 3, 3, 4, 0.55, 1.2);
    let col = mixc(silt, C.silt0, C.silt1);
    const algae = smooth(0.5, 0.75, 0.5 + 0.5 * tfbm(u, v, 5, 5, 4, 0.55, 2.5));
    col = mixc(algae * 0.55, col, C.algae);
    const dark = smooth(0.55, 0.8, 0.5 + 0.5 * tfbm(u, v, 8, 8, 3, 0.5, 3.6));
    col = mixc(dark * 0.35, col, C.dark);
    const grain = tnoise(u, v, 500, 500, 4.4) - 0.5; col = col.map(c => c * (1 + 0.08 * grain));
    let rel = 0.5 * tfbm(u, v, 7, 7, 3, 0.5, 5.5) + grain * 0.05, rg = 0.78 - algae * 0.08;
    if (thing[i] > 0) {
      const t = tone[i], k = kind[i];
      const tc = k === 1 ? mixc(t, C.stone0, C.stone1) : k === 2 ? mixc(t, C.leaf0, C.leaf1) : mixc(t, C.twig0, C.twig1);
      col = mixc(thing[i] * (k === 2 ? 0.8 : 0.9), col, mixc(0.25, tc, C.silt0));      // a film of silt on everything
      rel += hgt[i]; rg = k === 1 ? 0.55 : 0.7;
    }
    cr[i] = col[0]; cg[i] = col[1]; cb[i] = col[2]; relief[i] = rel; rough[i] = rg;
  }
};

// ------------------------------------------------------------------ the stones' relief (rock_n)
// Height in mm: sheets of the stone's skin standing at different heights (scaling), with a scarp where each broke off; open
// joints wide at the mouth and deep in the middle; fine cracks and hairlines; pits and pocks where the stone is weakest; the
// swell of the surface and its grit. Nothing has a direction: the page lays it on from three sides.
const rockRelief = ({ n, nx, x, z, relief, tnoise, tfbm, tcellular, smooth, params: p }) => {
  const frac = t => t - Math.floor(t);
  const cells = (u, v, k, wseed) => { const wu = u + 0.55 / k * tfbm(u, v, k * 2, k * 2, 2, 0.55, wseed), wv = v + 0.55 / k * tfbm(u, v, k * 2, k * 2, 2, 0.55, wseed + 0.5); return tcellular(wu, wv, k, k, 1.0); };
  const crack = (u, v, k, width, seed) => { const wu = u + 0.3 / k * tfbm(u, v, k * 2, k * 2, 3, 0.5, seed), wv = v + 0.3 / k * tfbm(u, v, k * 2, k * 2, 3, 0.5, seed + 0.7); const [a, b] = tcellular(wu, wv, k, k, 1.0); return smooth(width, 0, (b - a) / k); };
  for (let i = 0; i < n; i++) {
    const u = x[i], v = z[i];
    const where = smooth(0.4, 0.62, 0.5 + 0.5 * tfbm(u, v, 4, 4, 2, 0.5, 2.5));
    const big = frac(cells(u, v, 5, 1.0)[2] * 7.31), mid = frac(cells(u, v, 11, 1.5)[2] * 3.17), flake = frac(cells(u, v, 27, 2.0)[2] * 5.73);
    const sheets = big * 4.5 + mid * 2.6 * (where * 0.7 + 0.3) + flake * 1.1 * where;
    const wide = smooth(0.42, 0.56, tnoise(u, v, 3, 3, 3.0));
    const joint = crack(u, v, 3, 0.0030 / 1.4 * 3, 3.2) * wide, cleft = crack(u, v, 3, 0.0012 / 1.4 * 3, 3.2) * wide;
    const fine = crack(u, v, 7, 0.0011 / 1.4 * 7, 3.6) * smooth(0.5, 0.6, tnoise(u, v, 4, 4, 3.9));
    const hair = crack(u, v, 15, 0.0006 / 1.4 * 15, 4.0) * smooth(0.52, 0.62, tnoise(u, v, 6, 6, 4.4));
    const pitted = smooth(0.46, 0.66, tnoise(u, v, 5, 5, 4.8));
    const [pr, , pid] = tcellular(u, v, 30, 30, 0.9), prad = frac(pid * 3.3) ** 2 * 0.34 + 0.05, pit = smooth(prad, prad * 0.35, pr) * (frac(pid * 7.7) < pitted * 0.26 + 0.03 ? 1 : 0);
    const [qr, , qid] = tcellular(u, v, 95, 95, 0.9), qrad = frac(qid * 3.3) * 0.22 + 0.1, pock = smooth(qrad, qrad * 0.4, qr) * (frac(qid * 7.7) < pitted * 0.3 + 0.06 ? 1 : 0);
    const dish = smooth(0.56, 0.82, tnoise(u, v, 12, 12, 5.8));
    const swell = 0.5 + 0.5 * tfbm(u, v, 4, 4, 3, 0.5, 6.0), lump = tnoise(u, v, 13, 13, 6.3), grit = tnoise(u, v, 85, 85, 6.6), crystal = frac(tcellular(u, v, 190, 190, 0.9)[2] * 9.9);
    relief[i] = sheets + swell * 5.0 + lump * 2.2 + (grit - 0.5) * 0.9 + (crystal - 0.5) * 0.5 - joint * 3.0 - cleft * 6.0 - fine * 3.2 - hair * 1.2 - pit * 3.0 - pock * 0.9 - dish * 1.6;
  }
  // a touch of blur (0.7 texel), wrapping round, so the scarps are steep but not cliffs a texel high
  const tmp = new Float32Array(n), w = [0.25, 0.5, 0.25];
  for (let j = 0; j < nx; j++) for (let i = 0; i < nx; i++) { let s = 0; for (let d = -1; d <= 1; d++) s += w[d + 1] * relief[j * nx + ((i + d + nx) % nx)]; tmp[j * nx + i] = s; }
  for (let j = 0; j < nx; j++) for (let i = 0; i < nx; i++) { let s = 0; for (let d = -1; d <= 1; d++) s += w[d + 1] * tmp[((j + d + nx) % nx) * nx + i]; relief[j * nx + i] = s; }
  let mean = 0; for (let i = 0; i < n; i++) mean += relief[i] / n; for (let i = 0; i < n; i++) relief[i] -= mean;
};
// shelter: how far each spot stands above or below its surroundings (blurred over about 7 mm): 0.5 level, lower in hollows
const rockShelter = ({ n, nx, relief, shelter, params: p }) => {
  const r = Math.max(1, Math.round(0.007 / p.metres * nx)), tmp = new Float32Array(n), blur = new Float32Array(n), k = 1 / (2 * r + 1);
  for (let j = 0; j < nx; j++) { let s = 0; for (let d = -r; d <= r; d++) s += relief[j * nx + ((d + nx) % nx)]; for (let i = 0; i < nx; i++) { tmp[j * nx + i] = s * k; s += relief[j * nx + ((i + r + 1) % nx)] - relief[j * nx + ((i - r + nx) % nx)]; } }
  for (let i = 0; i < nx; i++) { let s = 0; for (let d = -r; d <= r; d++) s += tmp[((d + nx) % nx) * nx + i]; for (let j = 0; j < nx; j++) { blur[j * nx + i] = s * k; s += tmp[((j + r + 1) % nx) * nx + i] - tmp[((j - r + nx) % nx) * nx + i]; } }
  for (let i = 0; i < n; i++) shelter[i] = Math.min(1, Math.max(0, 0.5 + (relief[i] - blur[i]) / 5));
};

// ------------------------------------------------------------------ lichen (lichen_m)
// Crustose lichen: round patches grown out from a point that ran into each other, lobed at the edge, at three sizes. R: how
// far in from the growing edge (0 at the edge .. 1 well inside: the page decides by a threshold how far each has spread),
// G: tone inside a patch (pale rim, crazed into plates, dark fruiting dots), B: kind (0 the grey-green crust, 1 the ochre one).
const lichen = ({ n, x, z, grown, tone, kind, rand, tnoise, tcellular, smooth, params: p }) => {
  const frac = t => t - Math.floor(t);
  // patches at k cells a tile: in each cell (by chance) one, its centre, radius and lobes; f = 1 - d / r (+ lobes) at a point
  const patches = (u0, v0, k, density, rmin, rmax, seed) => {
    // the plane is warped first at three times the patches' own frequency, a quarter of a cell: blotches, not discs
    const u = u0 + 0.5 / k * (tnoise(u0, v0, 3 * k, 3 * k, seed + 0.1) - 0.5), v = v0 + 0.5 / k * (tnoise(u0, v0, 3 * k, 3 * k, seed + 0.6) - 0.5);
    const ci = Math.floor(u * k), cj = Math.floor(v * k); let best = -9, bq = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const a = ((ci + di) % k + k) % k, b = ((cj + dj) % k + k) % k, h = a * 7919 + b * 104729 + seed * 1000003;
      if (rand(h, 0) >= density) continue;
      const cx = (ci + di + 0.5 + (rand(h, 1) - 0.5) * 0.8) / k, cz = (cj + dj + 0.5 + (rand(h, 2) - 0.5) * 0.8) / k, rad = (rmin + (rmax - rmin) * rand(h, 3)) / k;
      const dx = u - cx, dz = v - cz, d = Math.hypot(dx, dz), lobes = Math.cos(Math.atan2(dz, dx) * (5 + Math.floor(rand(h, 4) * 4)) + rand(h, 5) * 6.2832);
      const f = 1 - d / rad + lobes * 0.05;
      if (f > best) { best = f; bq = rand(h, 6); }
    }
    return [best, bq];
  };
  for (let i = 0; i < n; i++) {
    const u = x[i], v = z[i];
    const wu = u + 0.012 * (tnoise(u, v, 15, 15, 1.1) - 0.5), wv = v + 0.012 * (tnoise(u, v, 15, 15, 2.2) - 0.5);
    const [fa, qa] = patches(wu, wv, 5, 0.55, 0.12, 0.34, 1), [fb, qb] = patches(wu, wv, 11, 0.45, 0.11, 0.32, 2), [fc0, qc0] = patches(wu, wv, 26, 0.42, 0.11, 0.30, 3), [fd, qd] = patches(wu, wv, 52, 0.3, 0.12, 0.3, 4);
    const fc = Math.max(fc0, fd), qc = fc0 >= fd ? qc0 : qd;
    const ragged = tnoise(u, v, 34, 34, 4.0) - 0.5, crumb = tnoise(u, v, 150, 150, 4.3) - 0.5, lobe = tnoise(u, v, 70, 70, 4.6) - 0.5;
    const f = Math.max(fa, fb * 0.9, fc * 0.8) - ragged * 0.3 - crumb * 0.14 - lobe * 0.12;
    // an old crust dies back from its middle, leaving a ring (and bare islands within it)
    const age2 = Math.max(fa, fb, fc), hollow = smooth(0.55, 0.85, age2) * smooth(0.45, 0.65, tnoise(u, v, 21, 21, 7.7));
    grown[i] = smooth(0.0, 0.5, f) * (1 - 0.85 * hollow);
    const rim = smooth(0.0, 0.07, f) * (1 - smooth(0.07, 0.22, f));
    const [c1, c2] = tcellular(u, v, 105, 105, 0.9), craze = smooth(0.06, 0.0, c2 - c1) * smooth(0.04, 0.14, f);
    const [d1, , did] = tcellular(u, v, 140, 140, 0.9), dots = smooth(0.3, 0.16, d1) * (frac(did * 5.1) < 0.18 ? 1 : 0) * smooth(0.08, 0.2, f);
    const plate = frac(tcellular(u, v, 105, 105, 0.9)[2] * 3.7), age = tnoise(u, v, 9, 9, 6.5);
    tone[i] = Math.min(1, Math.max(0, 0.5 + rim * 0.3 - craze * 0.3 - dots * 0.38 + (plate - 0.5) * 0.14 + (age - 0.5) * 0.25 + crumb * 0.08));
    // the few ochre ones: whichever patch is on top here decides
    const top = fa >= fb * 0.9 && fa >= fc * 0.8 ? qa < 0.10 : fb * 0.9 >= fc * 0.8 ? qb < 0.14 : qc < 0.18;
    kind[i] = top ? 1 : 0;
  }
};

// ------------------------------------------------------------------ sand of the stream bed (bed_sand)
const bedSand = ({ n, nx, x, z, cr, cg, cb, relief, rough, tnoise, tfbm, tcellular, smooth, params: p }) => {
  const C = p.col, frac = t => t - Math.floor(t), mixc = (k, a, b) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const ramp = (t, s) => { if (t <= s[0][0]) return s[0][1]; for (let k = 1; k < s.length; k++) if (t <= s[k][0]) return mixc((t - s[k - 1][0]) / (s[k][0] - s[k - 1][0]), s[k - 1][1], s[k][1]); return s[s.length - 1][1]; };
  for (let i = 0; i < n; i++) {
    const u = x[i], v = z[i];
    const [g1, , gid] = tcellular(u, v, 500, 500, 0.95);                                   // one colour per grain, under a millimetre
    let col = ramp(frac(gid * 5.13), C.grains);
    const mott = tnoise(u, v, 42, 42, 1.4), tn = 0.5 + 0.5 * tfbm(u + 0.05 * tfbm(u, v, 11, 11, 2, 0.5, 1.9), v, 5, 5, 3, 0.55, 1.7);
    col = col.map(c => c * (mott * 0.3 + tn * 0.22 + 0.74));
    col = mixc(smooth(0.52, 0.78, tn) * 0.35, col, C.drift);
    // granules: small stones, two sizes, a few
    const [s1, , sid] = tcellular(u, v, 74, 74, 0.9), gr1 = smooth(0.32, 0.22, s1) * (frac(sid * 3.3) < 0.2 ? 1 : 0);
    const [t1, , tid] = tcellular(u, v, 26, 26, 0.9), gr2 = smooth(0.25, 0.17, t1) * (frac(tid * 3.3) < 0.07 ? 1 : 0);
    if (gr1 > 0) col = mixc(gr1, col, ramp(frac(sid * 9.1), C.river).map(c => c * (0.75 + 0.3 * frac(sid * 2.7))));
    if (gr2 > 0) col = mixc(gr2, col, ramp(frac(tid * 9.1), C.river).map(c => c * (0.75 + 0.3 * frac(tid * 2.7))));
    // scraps of leaf and bark the water left
    const [b1, b2, bid] = tcellular(u, v, 60, 60, 0.9), scrap = smooth(0.12, 0.07, b2 - b1 < 0.05 ? 1 : b1) * 0 + (frac(bid * 4.4) < 0.05 ? smooth(0.32, 0.25, b1) : 0);
    col = mixc(scrap * 0.85, col, mixc(frac(bid * 1.7), C.scrap0, C.scrap1));
    const swell = tnoise(u, v, 9, 9, 3.5);
    cr[i] = col[0]; cg[i] = col[1]; cb[i] = col[2];
    relief[i] = swell * 1.4 + gr1 * Math.sqrt(Math.max(0, 1 - (s1 / 0.32) ** 2)) * 1.5 + gr2 * Math.sqrt(Math.max(0, 1 - (t1 / 0.25) ** 2)) * 3.2 + (frac(gid * 2.2) - 0.5) * 0.2 + scrap * 0.25;
    rough[i] = 0.93 - gr1 * 0.15 - gr2 * 0.22 - scrap * 0.1;
  }
};

// ------------------------------------------------------------------ modelled stones for the gravel tiles
// Small stones as meshes (a subdivided icosahedron chipped by planes, or worn round), each a colour, laid in layers over one
// tile and wrapped round its edges: what `bake` photographs from above.
const gravelStones = ({ params: p, rand, noise }) => {
  // the blank: an icosahedron split once (42 points, 80 triangles), on the unit sphere
  const t = (1 + Math.sqrt(5)) / 2, B = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(v => { const l = Math.hypot(...v); return v.map(c => c / l); });
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let lv = 0; lv < p.level; lv++) {
    const mid = new Map(), m = (a, b) => { const k = a < b ? a * 1000 + b : b * 1000 + a; if (!mid.has(k)) { const v = B[a].map((c, q) => c + B[b][q]), l = Math.hypot(...v); mid.set(k, B.push(v.map(c => c / l)) - 1); } return mid.get(k); };
    F = F.flatMap(([a, b, c]) => { const ab = m(a, b), bc = m(b, c), ca = m(c, a); return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]; });
  }
  const ramp = (x, s) => { if (x <= s[0][0]) return s[0][1]; for (let k = 1; k < s.length; k++) if (x <= s[k][0]) { const f = (x - s[k - 1][0]) / (s[k][0] - s[k - 1][0]); return s[k - 1][1].map((c, q) => c + (s[k][1][q] - c) * f); } return s[s.length - 1][1]; };
  const P = [], polys = [], Cd = [], what = [];
  for (let k = 0; k < p.count; k++) {
    const layer = k < p.count * p.top ? 0 : k < p.count * (p.top + p.second) ? 1 : 2;
    const size = p.size[0] + (p.size[1] - p.size[0]) * rand(k, 1) ** p.sizePow * (layer === 2 ? 0.8 : 1);
    const cx = rand(k, 2) * p.tile, cz = rand(k, 3) * p.tile, cy = p.base - layer * size * 0.45 + (rand(k, 4) - 0.5) * size * 0.2;
    // the stone's own shape: flatter than wide; chipped (crushed rock) or worn round (river gravel)
    const sx = size * 0.5, sy = size * 0.5 * (0.45 + 0.3 * rand(k, 5)), sz = size * 0.5 * (0.6 + 0.35 * rand(k, 6));
    const planes = []; for (let c = 0; c < p.cuts; c++) { let d = [rand(k * 31 + c, 7) - 0.5, rand(k * 31 + c, 8) - 0.5, rand(k * 31 + c, 9) - 0.5]; const l = Math.hypot(...d) || 1; planes.push([...d.map(q => q / l), p.cut[0] + (p.cut[1] - p.cut[0]) * rand(k * 31 + c, 10)]); }
    const yaw = rand(k, 11) * 6.2832, tilt = (rand(k, 12) - 0.5) * p.tilt, ca = Math.cos(yaw), sa = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt);
    const base = P.length / 3;
    for (const w of B) {
      let q = w.slice();
      for (const [nx, ny, nz, d] of planes) { const o = q[0] * nx + q[1] * ny + q[2] * nz - d; if (o > 0) { q[0] -= nx * o; q[1] -= ny * o; q[2] -= nz * o; } }
      const r = 1 + p.lump * (noise(q[0] * 2 + k * 3.1, q[1] * 2, q[2] * 2) - 0.5);
      let lx = q[0] * sx * r, ly = q[1] * sy * r, lz = q[2] * sz * r;
      const y1 = ly * ct - lx * st, x1 = lx * ct + ly * st;                  // tipped a little about z, then turned about y
      P.push(cx + x1 * ca + lz * sa, cy + y1, cz - x1 * sa + lz * ca);
    }
    for (const f of F) polys.push(f.map(v => base + v));
    const tone = rand(k, 13), shade = 0.85 + 0.3 * rand(k, 14), col = ramp(tone, p.palette).map(c => c * shade);
    for (let v = 0; v < B.length; v++) { Cd.push(...col); what.push(1); }
  }
  return { P, polys, attribs: { Cd: { type: 'f32x3', data: Cd }, stone: { type: 'f32', data: what } } };
};
// Things lying on bare ground, modelled: small stones (chipped or worn), pine needles (thin flat strips along a gentle bend),
// bits of twig (five-sided tubes), crumbs of soil (rounded clods) and dead leaves (lobed outlines, a little cupped, lying
// flat); each a colour, over one tile. `thing` is 1 on them (the floor under them, added below, is 0).
const litter = ({ params: p, rand }) => {
  const P = [], polys = [], Cd = [], thing = [], T = p.tile;
  const ramp = (x, s) => { if (x <= s[0][0]) return s[0][1]; for (let k = 1; k < s.length; k++) if (x <= s[k][0]) { const f = (x - s[k - 1][0]) / (s[k][0] - s[k - 1][0]); return s[k - 1][1].map((c, q) => c + (s[k][1][q] - c) * f); } return s[s.length - 1][1]; };
  const put = (pts, faces, col) => { const b = P.length / 3; for (const q of pts) { P.push(q[0], q[1], q[2]); Cd.push(...col); thing.push(1); } for (const f of faces) polys.push(f.map(v => b + v)); };
  // an octahedron split once, for stones and clods
  const t = (1 + Math.sqrt(5)) / 2; const B = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(v => { const l = Math.hypot(...v); return v.map(c => c / l); });
  const F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const blob = (k, cx, cz, size, flat, sink, cuts, col) => {
    const yaw = rand(k, 1) * 6.2832, ca = Math.cos(yaw), sa = Math.sin(yaw), planes = [];
    for (let c = 0; c < cuts; c++) { let d = [rand(k * 17 + c, 2) - 0.5, rand(k * 17 + c, 3) - 0.5, rand(k * 17 + c, 4) - 0.5]; const l = Math.hypot(...d) || 1; planes.push([...d.map(q => q / l), 0.55 + 0.4 * rand(k * 17 + c, 5)]); }
    const pts = B.map(w => { const q = w.slice(); for (const [nx, ny, nz, d] of planes) { const o = q[0] * nx + q[1] * ny + q[2] * nz - d; if (o > 0) { q[0] -= nx * o; q[1] -= ny * o; q[2] -= nz * o; } } const lx = q[0] * size * 0.5, ly = q[1] * size * 0.5 * flat, lz = q[2] * size * 0.5 * (0.65 + 0.3 * rand(k, 6)); return [cx + lx * ca + lz * sa, ly - sink * size * flat, cz - lx * sa + lz * ca]; });
    put(pts, F, col);
  };
  for (let k = 0; k < p.stones; k++) { const sz = p.stoneSize[0] + (p.stoneSize[1] - p.stoneSize[0]) * rand(k, 10) ** 2.2; blob(k, rand(k, 11) * T, rand(k, 12) * T, sz, 0.55 + 0.25 * rand(k, 13), 0.35, p.stoneCuts, ramp(rand(k, 14), p.stonePal).map(c => c * (0.85 + 0.3 * rand(k, 15)))); }
  for (let k = 0; k < p.crumbs; k++) { const kk = k + 50000, sz = 0.002 + 0.005 * rand(kk, 10) ** 1.5; blob(kk, rand(kk, 11) * T, rand(kk, 12) * T, sz, 0.5, 0.45, 3, p.crumb.map(c => c * (0.7 + 0.6 * rand(kk, 13)))); }
  // needles: a flat strip of four bends, lying on the ground (or partly on others)
  for (let k = 0; k < p.needles; k++) {
    const kk = k + 90000, L = p.needleLen[0] + (p.needleLen[1] - p.needleLen[0]) * rand(kk, 1), w = 0.0008 + 0.0004 * rand(kk, 2), a = rand(kk, 3) * 6.2832, bend = (rand(kk, 4) - 0.5) * 0.6;
    const cx = rand(kk, 5) * T, cz = rand(kk, 6) * T, y0 = 0.0004 + 0.003 * rand(kk, 7) ** 3, pts = [], faces = [];
    for (let i = 0; i <= 4; i++) { const u = i / 4 - 0.5, ang = a + bend * u, x = cx + Math.cos(a) * u * L + Math.cos(ang + 1.5708) * bend * u * u * L * 0.3, z = cz + Math.sin(a) * u * L + Math.sin(ang + 1.5708) * bend * u * u * L * 0.3, nx = -Math.sin(ang) * w / 2, nz = Math.cos(ang) * w / 2, ww = 1 - 0.6 * Math.abs(u * 2) ** 3; pts.push([x - nx * ww, y0, z - nz * ww], [x + nx * ww, y0 + 0.0002, z + nz * ww]); }
    for (let i = 0; i < 4; i++) faces.push([2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2]);
    put(pts, faces, ramp(rand(kk, 8), p.needlePal));
  }
  // twigs: five-sided tubes, tapering, lying on the ground
  for (let k = 0; k < p.twigs; k++) {
    const kk = k + 120000, L = p.twigLen[0] + (p.twigLen[1] - p.twigLen[0]) * rand(kk, 1), r0 = 0.0008 + 0.0014 * rand(kk, 2), a = rand(kk, 3) * 6.2832, cx = rand(kk, 4) * T, cz = rand(kk, 5) * T, pts = [], faces = [];
    const dx = Math.cos(a), dz = Math.sin(a), wob = (rand(kk, 6) - 0.5) * 0.15;
    for (let i = 0; i <= 5; i++) { const u = i / 5 - 0.5, r = r0 * (1 - 0.4 * (u + 0.5)), x = cx + dx * u * L - dz * wob * u * u * L, z = cz + dz * u * L + dx * wob * u * u * L; for (let sd = 0; sd < 5; sd++) { const th = sd / 5 * 6.2832; pts.push([x - dz * Math.cos(th) * r, r * 0.6 + Math.sin(th) * r, z + dx * Math.cos(th) * r]); } }
    for (let i = 0; i < 5; i++) for (let sd = 0; sd < 5; sd++) { const q0 = i * 5 + sd, q1 = i * 5 + (sd + 1) % 5; faces.push([q0, q1, q1 + 5, q0 + 5]); }
    put(pts, faces, ramp(rand(kk, 7), p.twigPal));
  }
  // dead leaves: a lobed outline as a fan, cupped a little, lying flat and partly sunk in silt
  for (let k = 0; k < p.leaves; k++) {
    const kk = k + 150000, s = p.leafSize[0] + (p.leafSize[1] - p.leafSize[0]) * rand(kk, 1), a = rand(kk, 2) * 6.2832, cx = rand(kk, 3) * T, cz = rand(kk, 4) * T, lr = rand(kk, 5), lobes = lr < 0.2 ? 5 : lr < 0.32 ? 7 : lr < 0.4 ? 3 : 0, N = 28;
    const pts = [[cx, 0.0012, cz]], faces = [];
    for (let i = 0; i < N; i++) { const th = i / N * 6.2832, rr = s * 0.5 * (1 + (lobes ? 0.16 * Math.cos(th * lobes) + 0.05 * Math.cos(th * lobes * 2) : 0)) * (lobes ? 1 : Math.pow(0.35 + 0.65 * Math.abs(Math.cos(th)), 0.8) * (1 + 0.25 * Math.cos(th))), lx = Math.cos(th) * rr, lz = Math.sin(th) * rr * (lobes ? 0.95 : 0.6); pts.push([cx + lx * Math.cos(a) - lz * Math.sin(a), 0.0012 + 0.0025 * (rr / (s * 0.5)) ** 2 * (rand(kk, 6) - 0.2), cz + lx * Math.sin(a) + lz * Math.cos(a)]); }
    for (let i = 0; i < N; i++) faces.push([0, 1 + i, 1 + (i + 1) % N]);
    const lc = ramp(rand(kk, 7), p.leafPal), b0 = P.length / 3;
    put(pts, faces, lc);
    for (let i = 0; i <= N; i++) { const q = (b0 + i) * 3, kk2 = i === 0 ? 1.18 : 0.78 + 0.12 * rand(kk * 31 + i, 9); Cd[q] = lc[0] * kk2; Cd[q + 1] = lc[1] * kk2; Cd[q + 2] = lc[2] * kk2; }   // paler in the middle, darker at the edge
  }
  return { P, polys, attribs: { Cd: { type: 'f32x3', data: Cd }, thing: { type: 'f32', data: thing } } };
};
const litterFloor = ({ params: p }) => {
  const T = p.tile, m = 0.02, P = [-m, 0, -m, T + m, 0, -m, T + m, 0, T + m, -m, 0, T + m];
  return { P, polys: [[0, 3, 2, 1]], attribs: { Cd: { type: 'f32x3', data: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, thing: { type: 'f32', data: [0, 0, 0, 0] } } };
};
// the floor the stones lie in (a sheet of sand or fines, gently uneven), one tile with a margin
const gravelFloor = ({ params: p, tnoise }) => {
  const N = p.cells, P = [], polys = [], Cd = [], what = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { const u = i / N, v = j / N; P.push(u * p.tile, p.floor + p.swell * (tnoise(u, v, 6, 6, 1.3) - 0.5), v * p.tile); Cd.push(...p.col); what.push(0); }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i; polys.push([a, a + N + 1, a + N + 2, a + 1]); }
  return { P, polys, attribs: { Cd: { type: 'f32x3', data: Cd }, stone: { type: 'f32', data: what } } };
};

const GRAVEL_PALETTE = [[0, hex('#77746f')], [0.12, hex('#9e9b95')], [0.4, hex('#c3c0b8')], [0.7, hex('#dcd9d1')], [0.88, hex('#e9e6de')], [0.93, hex('#c0a184')], [0.97, hex('#9597a2')], [1, hex('#b3b0aa')]];
const RIVER_PALETTE = [[0.0, hex('#2a2c30')], [0.10, hex('#3d4147')], [0.30, hex('#565c64')], [0.50, hex('#6e747a')], [0.62, hex('#8a8d8c')], [0.72, hex('#9a8d78')], [0.82, hex('#7b6a55')], [0.90, hex('#5d4a3b')], [0.95, hex('#948d80')], [1.0, hex('#aaa59a')]];

const SPECS = {
  granite: { code: granite, seed: 21, params: { col: { feld: hex('#cfcdc6'), feld2: hex('#b9b6ae'), pink: hex('#d3c1b4'), quartz: hex('#9c9e9d'), quartz2: hex('#b4b6b5'), biotite: hex('#1e1f21'), biotite2: hex('#3a3936'), horn: hex('#4d4c48'), horn2: hex('#67655f'), stain: hex('#9a9283'), pit: hex('#5d5a54') } } },
  stone_dark: { code: stoneDark, seed: 22, params: { col: { dark: hex('#2f363e'), mid: hex('#45505b'), blue: hex('#4a5868'), speck: hex('#7c8590'), vein: hex('#9aa0a6') } } },
  earth: { code: earth, seed: 23, params: { stones: 0, needles: 0, chips: 0, col: { dark: hex('#2a1f16'), mid: hex('#47382a'), damp: hex('#21180f'), sand: hex('#7d6a52'), pebble0: hex('#8b8780'), pebble1: hex('#c4c0b8'), needle0: hex('#7a4f25'), needle1: hex('#a8743c'), bark0: hex('#4b3522'), bark1: hex('#77593a') } } },
  pond_bed: { code: pondBed, seed: 24, params: { leaves: 0, stones: 0, twigs: 0, col: { silt0: hex('#5e5631'), silt1: hex('#71683c'), algae: hex('#4a5326'), dark: hex('#3a3520'), stone0: hex('#8d8a7e'), stone1: hex('#b8b4a8'), leaf0: hex('#4a3015'), leaf1: hex('#7a5528'), twig0: hex('#2a1e12'), twig1: hex('#4b3522') } } },
  bed_sand: { code: bedSand, seed: 25, params: { col: { grains: [[0.0, hex('#2b261f')], [0.08, hex('#463d32')], [0.3, hex('#665b4b')], [0.55, hex('#807263')], [0.8, hex('#9b8f7e')], [0.95, hex('#b5ac9e')], [1.0, hex('#d1cbc0')]], drift: hex('#4a4335'), river: RIVER_PALETTE, scrap0: hex('#1f1810'), scrap1: hex('#4a3824') } } },
};

/** The painted tiles: name -> the node with layers cr, cg, cb, relief (mm), rough, nrx, nry (and for rock: shelter; lichen: grown, tone, kind). */
export function buildGroundTiles(g: any, res = 1024) {
  const out: Record<string, any> = {};
  const unit = (name: string, r: number) => g.heightfield(`gt_${name}_unit`, { size: [1, 1], dx: 1 / r, center: [0.5, 0.5], name: 'tile', layers: { height: 0 } });
  for (const [name, spec] of Object.entries(SPECS)) {
    const r = name === 'bed_sand' ? 512 : res;
    const painted = g.fieldwrangle(`gt_${name}_paint`, unit(name, r), { writes: ['cr', 'cg', 'cb', 'relief', 'rough'], params: spec.params, seed: spec.seed, code: spec.code });
    out[name] = g.fieldwrangle(`gt_${name}_normals`, painted, { reads: ['relief'], writes: ['nrx', 'nry'], params: { metres: (TILE as any)[name] }, code: tileNormals });
  }
  const rock = g.fieldwrangle('gt_rock_relief', unit('rock', res), { writes: ['relief'], seed: 31, code: rockRelief });
  out.rock = g.fieldwrangle('gt_rock_normals', g.fieldwrangle('gt_rock_shelter', rock, { reads: ['relief'], writes: ['shelter'], params: { metres: TILE.rock }, code: rockShelter }), { reads: ['relief'], writes: ['nrx', 'nry'], params: { metres: TILE.rock }, code: tileNormals });
  out.lichen = g.fieldwrangle('gt_lichen', unit('lichen', res), { writes: ['grown', 'tone', 'kind'], seed: 32, code: lichen });
  // the gravel tiles: modelled stones baked from above
  const bakeOf = (name: string, stones: any, floor: any, tile: number, r: number) => g.bake(`gt_${name}_bake`, g.normal(`gt_${name}_n`, g.merge(`gt_${name}_all`, [stones, floor])), {
    view: 'top', mode: 'tile', frame: [0, -tile, tile, 0], res: [r, r], samples: 3, layers: ['alpha', 'normal', 'height', 'occlusion', 'Cd', 'stone'], occlusion: { radius: tile / 40, dirs: 12 }, name: 'tile',
  });
  out.gravel = bakeOf('gravel',
    g.generate('gt_gravel_stones', { seed: 41, params: { count: 12500, top: 0.5, second: 0.32, size: [0.008, 0.024], sizePow: 1.4, tile: TILE.gravel, base: 0.0, tilt: 0.6, cuts: 10, cut: [0.35, 0.8], lump: 0.06, level: 1, palette: GRAVEL_PALETTE }, code: gravelStones }),
    g.generate('gt_gravel_floor', { seed: 42, params: { cells: 60, tile: TILE.gravel, floor: -0.010, swell: 0.004, col: hex('#8a8478') }, code: gravelFloor }), TILE.gravel, res);
  out.bed_gravel = bakeOf('bed_gravel',
    g.generate('gt_bedgravel_stones', { seed: 43, params: { count: 3200, top: 0.6, second: 0.3, size: [0.006, 0.03], sizePow: 2.0, tile: TILE.bed_gravel, base: -0.002, tilt: 0.4, cuts: 3, cut: [0.8, 0.97], lump: 0.18, level: 2, palette: RIVER_PALETTE }, code: gravelStones }),
    g.generate('gt_bedgravel_floor', { seed: 44, params: { cells: 40, tile: TILE.bed_gravel, floor: -0.004, swell: 0.003, col: hex('#5d5344') }, code: gravelFloor }), TILE.bed_gravel, res);
  const things = (name: string, params: any) => g.bake(`gt_${name}_things_bake`, g.normal(`gt_${name}_things_n`, g.merge(`gt_${name}_things_all`, [g.generate(`gt_${name}_things`, { seed: 51, params: { tile: (TILE as any)[name], ...params }, code: litter }), g.generate(`gt_${name}_floor`, { params: { tile: (TILE as any)[name] }, code: litterFloor })])), {
    view: 'top', mode: 'tile', frame: [0, -(TILE as any)[name], (TILE as any)[name], 0], res: [res, res], samples: 3, layers: ['alpha', 'normal', 'height', 'occlusion', 'Cd', 'thing'], occlusion: { radius: 0.012, dirs: 12 }, name: 'tile',
  });
  out.earth_things = things('earth', { stones: 260, stoneSize: [0.003, 0.016], stoneCuts: 5, stonePal: [[0, hex('#6f6b64')], [0.5, hex('#9a958c')], [0.85, hex('#c2bdb3')], [1, hex('#a88f72')]], crumbs: 2600, crumb: hex('#3d3024'),
    needles: 420, needleLen: [0.025, 0.06], needlePal: [[0, hex('#6b4220')], [0.5, hex('#8f5c2c')], [1, hex('#b07a3e')]], twigs: 55, twigLen: [0.03, 0.09], twigPal: [[0, hex('#3d2b1c')], [1, hex('#6e5138')]], leaves: 0, leafSize: [0.02, 0.04], leafPal: [[0, hex('#000000')], [1, hex('#000000')]] });
  out.pond_things = things('pond_bed', { stones: 210, stoneSize: [0.004, 0.026], stoneCuts: 3, stonePal: [[0, hex('#6d6a60')], [0.5, hex('#8d8a7e')], [1, hex('#b3afa2')]], crumbs: 0, crumb: hex('#000000'),
    needles: 60, needleLen: [0.03, 0.06], needlePal: [[0, hex('#2c2414')], [1, hex('#4a3a22')]], twigs: 50, twigLen: [0.04, 0.12], twigPal: [[0, hex('#24190f')], [1, hex('#45321f')]], leaves: 120, leafSize: [0.022, 0.05], leafPal: [[0, hex('#3f2912')], [0.5, hex('#5e4220')], [1, hex('#7a5a2e')]] });
  return out;
}

/** PNGs of the cooked tiles, then WebP into dir. Returns one line per file. */
export function writeGroundTiles(values: Map<string, any>, nodes: Record<string, any>, dir: string) {
  const lines: string[] = [], tmp = (f: string) => join(dir, f + '.png');
  const webp = (name: string, lossless: boolean) => { execFileSync('cwebp', ['-quiet', ...(lossless ? ['-lossless', '-exact'] : ['-q', '90']), tmp(name), '-o', join(dir, name + '.webp')]); unlinkSync(tmp(name)); return statSync(join(dir, name + '.webp')).size; };
  const range = (d: Float32Array) => { let lo = Infinity, hi = -Infinity; for (const v of d) { lo = Math.min(lo, v); hi = Math.max(hi, v); } return [lo, hi]; };
  const field = (name: string) => values.get(nodes[name].name ?? nodes[name].toString()).fields.get('tile');
  const meta: Record<string, any> = {};
  for (const name of ['earth', 'pond_bed']) {
    const f = field(name), tb = values.get(`gt_${name}_things_bake`).fields.get('tile'), W = f.dims[0], thing = tb.layer('thing'), occ = tb.layer('occlusion'), th = tb.layer('height');
    // (the bake's image rows run from z = tile at the bottom; the painted field's rows from z = 0: flip to match)
    const at = (i: number) => { const x = i % W, y = Math.floor(i / W); return (W - 1 - y) * W + x; };
    const k = name === 'pond_bed' ? 0.5 : 0.55, soilMM = f.layer('relief');
    // (a texel's values are its samples' mean: the things' share of it is `thing`, the floor (black, level) the rest, which the
    // painted floor fills in: no stair at the edges)
    const height = new Float32Array(W * W); for (let i = 0; i < W * W; i++) { const j = at(i); height[i] = Math.max(th[j] * 1000, soilMM[i]) * thing[j] + soilMM[i] * (1 - thing[j]); }
    const [lo, hi] = range(height), shade = (i: number) => 1 - k * (1 - occ[at(i)]) ** 1.1;
    const film = name === 'pond_bed' ? 0.3 : 0;                         // a film of silt over everything on the pond's floor
    const pick = (soil: string, obj: string) => (_: any, i: number) => (tb.layer(obj)[at(i)] * (1 - film) + (1 - thing[at(i)] * (1 - film)) * f.layer(soil)[i]) * shade(i);
    writeImage(f, { r: pick('cr', 'Cd_r'), g: pick('cg', 'Cd_g'), b: pick('cb', 'Cd_b') }, tmp(name + '_c'));
    const nrm = (soil: string, obj: string) => (_: any, i: number) => (tb.layer(obj)[at(i)] + (1 - thing[at(i)]) * f.layer(soil)[i]) * 0.5 + 0.5;
    writeImage(f, { r: nrm('nrx', 'normal_x'), g: nrm('nry', 'normal_y'), b: (_: any, i: number) => 0.62 * thing[at(i)] + f.layer('rough')[i] * (1 - thing[at(i)]), a: (_: any, i: number) => (height[i] - lo) / (hi - lo) }, tmp(name + '_n'));
    const c = webp(name + '_c', false), nn = webp(name + '_n', true);
    meta[name] = { files: { c: name + '_c.webp', n: name + '_n.webp' }, tile_metres: [(TILE as any)[name], (TILE as any)[name]], relief_mm: +(hi - lo).toFixed(3) };
    lines.push(`tex/${name}_c.webp ${(c / 1024).toFixed(0)} KB, ${name}_n.webp ${(nn / 1024).toFixed(0)} KB (relief ${(hi - lo).toFixed(2)} mm over ${(TILE as any)[name]} m; modelled things on the painted floor)`);
  }
  for (const name of ['granite', 'stone_dark']) {
    const f = field(name), [lo, hi] = range(f.layer('relief'));
    writeImage(f, { r: 'cr', g: 'cg', b: 'cb' }, tmp(name + '_c'));
    writeImage(f, { r: ['nrx', -1, 1], g: ['nry', -1, 1], b: 'rough', a: ['relief', lo, hi] }, tmp(name + '_n'));
    const c = webp(name + '_c', false), nn = webp(name + '_n', true);
    meta[name] = { files: { c: name + '_c.webp', n: name + '_n.webp' }, tile_metres: [(TILE as any)[name], (TILE as any)[name]], relief_mm: +(hi - lo).toFixed(3) };
    lines.push(`tex/${name}_c.webp ${(c / 1024).toFixed(0)} KB, ${name}_n.webp ${(nn / 1024).toFixed(0)} KB (relief ${(hi - lo).toFixed(2)} mm over ${(TILE as any)[name]} m)`);
  }
  { // rock_n: R, G normal, B shelter
    const f = field('rock'), [lo, hi] = range(f.layer('relief'));
    writeImage(f, { r: ['nrx', -1, 1], g: ['nry', -1, 1], b: 'shelter' }, tmp('rock_n'));
    const s = webp('rock_n', true); meta.rock = { files: { n: 'rock_n.webp' }, tile_metres: [TILE.rock, TILE.rock], height_range_mm: [+lo.toFixed(2), +hi.toFixed(2)], channels: 'normal x, normal y, shelter (0.5 level; lower in hollows, higher on rims)' };
    lines.push(`tex/rock_n.webp ${(s / 1024).toFixed(0)} KB (relief ${lo.toFixed(1)}..${hi.toFixed(1)} mm over ${TILE.rock} m)`);
  }
  { // lichen_m: R lichen, G tone, B kind
    const f = field('lichen');
    writeImage(f, { r: 'grown', g: 'tone', b: 'kind' }, tmp('lichen_m'));
    let cov = 0; const gr = f.layer('grown'); for (const v of gr) if (v > 0.5) cov++;
    const s = webp('lichen_m', true); meta.lichen = { files: { m: 'lichen_m.webp' }, tile_metres: [TILE.lichen, TILE.lichen], channels: 'lichen (edge 0 .. middle 1), tone, kind (0 grey-green, 1 ochre)', cover_at_half: +(cov / gr.length).toFixed(3) };
    lines.push(`tex/lichen_m.webp ${(s / 1024).toFixed(0)} KB (covers ${(100 * cov / gr.length).toFixed(0)} % at half spread)`);
  }
  // the gravel tiles: colour with the sky it sees in it (one bounce from a white sky), normal and height from the bake
  const gravel = (name: string, file: string, shadeK: number, rough: (at: any) => number) => {
    const f = values.get(`gt_${name}_bake`).fields.get('tile'), [lo, hi] = range(f.layer('height'));
    const shade = (at: any) => 1 - shadeK * (1 - at('occlusion')) ** 1.1;
    const W = f.dims[0], speck = (i: number) => { const h = Math.sin((i % W) * 12.9898 + Math.floor(i / W) * 78.233) * 43758.5453, r = h - Math.floor(h); return r < 0.025 ? 0.7 : r > 0.97 ? 1.08 : 0.96 + 0.06 * r; };      // grains in each chip
    writeImage(f, { r: { fn: (at: any, i: number) => at('Cd_r') * shade(at) * (at('stone') > 0.5 ? speck(i) : 1), srgb: false }, g: { fn: (at: any, i: number) => at('Cd_g') * shade(at) * (at('stone') > 0.5 ? speck(i) : 1) }, b: { fn: (at: any, i: number) => at('Cd_b') * shade(at) * (at('stone') > 0.5 ? speck(i) : 1) } }, tmp(file + '_c'));
    writeImage(f, { r: ['normal_x', -1, 1], g: ['normal_y', -1, 1], b: rough, a: ['height', lo, hi] }, tmp(file + '_n'));
    const c = webp(file + '_c', false), nn = webp(file + '_n', true);
    meta[file] = { files: { c: file + '_c.webp', n: file + '_n.webp' }, tile_metres: [(TILE as any)[name], (TILE as any)[name]], relief_mm: +((hi - lo) * 1000).toFixed(2) };
    lines.push(`tex/${file}_c.webp ${(c / 1024).toFixed(0)} KB, ${file}_n.webp ${(nn / 1024).toFixed(0)} KB (relief ${((hi - lo) * 1000).toFixed(1)} mm over ${(TILE as any)[name]} m)`);
    return { f, lo, hi };
  };
  gravel('gravel', 'gravel', 0.45, at => 0.86 - 0.12 * at('stone') * at('occlusion'));
  // the bed's sand and gravel: bed_sand from the painter; bed_gravel from the bake, sand showing between its stones; bed_h
  {
    const f = field('bed_sand'), [lo, hi] = range(f.layer('relief'));
    writeImage(f, { r: 'cr', g: 'cg', b: 'cb' }, tmp('bed_sand_c'));
    writeImage(f, { r: ['nrx', -1, 1], g: ['nry', -1, 1], b: 'rough' }, tmp('bed_sand_n'));
    const c = webp('bed_sand_c', false), nn = webp('bed_sand_n', true);
    meta.bed_sand = { files: { c: 'bed_sand_c.webp', n: 'bed_sand_n.webp', h: 'bed_h.webp' }, tile_metres: [TILE.bed_sand, TILE.bed_sand], relief_mm: +(hi - lo).toFixed(3), height_channel: 'r' };
    lines.push(`tex/bed_sand_c.webp ${(c / 1024).toFixed(0)} KB, bed_sand_n.webp ${(nn / 1024).toFixed(0)} KB`);
    const bg = values.get('gt_bed_gravel_bake').fields.get('tile'), [glo, ghi] = range(bg.layer('height')), W = bg.dims[0], sw = f.dims[0];
    const sandAt = (layer: string, i: number) => { const x = i % W, y = Math.floor(i / W), sx = Math.floor(x * sw / W), sy = Math.floor(y * sw / W); return f.layer(layer)[sy * sw + sx]; };
    const shade = (at: any) => 1 - 0.55 * (1 - at('occlusion')) ** 1.1;
    const mixS = (ch: string, sc: string) => (at: any, i: number) => (at('stone') > 0.5 ? at(ch) : sandAt(sc, i) * 0.9) * shade(at);
    // (steered to a warm river-gravel mean, sRGB 91, 86, 78: the beach and the stream bed are washed granite and its sand, not slate)
    const meanOf = (fn: any) => { let m = 0; const W2 = bg.dims[0] * bg.dims[1]; for (let i = 0; i < W2; i += 7) m += fn(null, i); return m / Math.ceil(W2 / 7); };
    const at0 = (k: string) => (_: any, i: number) => bg.layer(k)[i];
    const mR = meanOf((_: any, i: number) => (bg.layer('stone')[i] > 0.5 ? bg.layer('Cd_r')[i] : sandAt('cr', i) * 0.9) * (1 - 0.55 * (1 - bg.layer('occlusion')[i]) ** 1.1));
    const mG = meanOf((_: any, i: number) => (bg.layer('stone')[i] > 0.5 ? bg.layer('Cd_g')[i] : sandAt('cg', i) * 0.9) * (1 - 0.55 * (1 - bg.layer('occlusion')[i]) ** 1.1));
    const mB = meanOf((_: any, i: number) => (bg.layer('stone')[i] > 0.5 ? bg.layer('Cd_b')[i] : sandAt('cb', i) * 0.9) * (1 - 0.55 * (1 - bg.layer('occlusion')[i]) ** 1.1));
    const kR = 91 / 255 / mR, kG = 86 / 255 / mG, kB = 78 / 255 / mB;
    writeImage(bg, { r: (a: any, i: number) => mixS('Cd_r', 'cr')(a, i) * kR, g: (a: any, i: number) => mixS('Cd_g', 'cg')(a, i) * kG, b: (a: any, i: number) => mixS('Cd_b', 'cb')(a, i) * kB }, tmp('bed_gravel_c'));
    writeImage(bg, { r: ['normal_x', -1, 1], g: ['normal_y', -1, 1], b: (at: any) => at('stone') > 0.5 ? 0.62 + 0.1 * (1 - at('occlusion')) : 0.92 }, tmp('bed_gravel_n'));
    const c2 = webp('bed_gravel_c', false), n2 = webp('bed_gravel_n', true);
    meta.bed_gravel = { files: { c: 'bed_gravel_c.webp', n: 'bed_gravel_n.webp', h: 'bed_h.webp' }, tile_metres: [TILE.bed_gravel, TILE.bed_gravel], relief_mm: +((ghi - glo) * 1000).toFixed(2), height_channel: 'g' };
    lines.push(`tex/bed_gravel_c.webp ${(c2 / 1024).toFixed(0)} KB, bed_gravel_n.webp ${(n2 / 1024).toFixed(0)} KB (relief ${((ghi - glo) * 1000).toFixed(1)} mm)`);
    // bed_h: R the sand's height, G the gravel's, B the gravel's blurred (G - B: how deep a gap between stones is)
    const gh = bg.layer('height'), blur = new Float32Array(gh.length), tmpb = new Float32Array(gh.length), r = 7, k = 1 / (2 * r + 1);
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { let s = 0; for (let d = -r; d <= r; d++) s += gh[y * W + ((x + d + W) % W)]; tmpb[y * W + x] = s * k; }
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { let s = 0; for (let d = -r; d <= r; d++) s += tmpb[((y + d + W) % W) * W + x]; blur[y * W + x] = s * k; }
    writeImage(bg, { r: (at: any, i: number) => (sandAt('relief', i) - lo) / (hi - lo), g: ['height', glo, ghi], b: (at: any, i: number) => (blur[i] - glo) / (ghi - glo) }, tmp('bed_h'));
    const h = webp('bed_h', true); lines.push(`tex/bed_h.webp ${(h / 1024).toFixed(0)} KB`);
  }
  return { lines, meta };
}
