// The bed of the stream and the pebble beach, worked the way water works a bed (Daedala's `streambed` op), from what the
// garden's other stages know: the ground (terrain.ts), every stone and settled pebble (rocks.ts), and the stream's solved
// water (stream.ts). Two patches of 1.25 cm cells, as the page's bed.js reads them: the beach square to the garden, and the
// stream's turned to lie along it. For each: grain and shaping (rg8), small stones (bed_gravel), and the twigs and dead
// leaves the current and the last wash left (bed_debris): against the upstream side of stones that break or nearly break the
// stream's surface, along the beach's drift line, in a thin line along the stream's banks.
// The page reads them in web/src/garden/bed.js.
import { graph, cook } from 'daedala';
import * as L from './layout.ts';
import { buildTerrain } from './terrain.ts';
import { buildPebbles } from './rocks.ts';
import { buildStream } from './stream.ts';
import { n8, writeRaw } from './lib/pack.ts';

export const CELL = 0.0125, DZ = [-0.020, 0.005], SIZE = [0.008, 0.046];

/** The two patches, from the terrain's masks: where pebbles lie (beach > 0.04), split by the stream's reach (1.3 m from its
 *  centreline). Each: { o: a corner, u, v: the directions of its columns and rows, nu, nv }. */
export function patchesOf(terrain: any) {
  const f = terrain.fields.get('terrain'), [N] = f.dims, hc = f.dx, beach = f.layer('beach'), stream = f.layer('stream');
  const make = (keep: (k: number) => boolean, V: number[], pad = 0.08) => {
    const l = Math.hypot(V[0], V[1]), v = [V[0] / l, V[1] / l], u = [v[1], -v[0]];
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (let k = 0; k < N * N; k++) {
      if (!keep(k)) continue;
      const x = f.origin[0] + ((k % N) + 0.5) * hc, z = f.origin[2] + (Math.floor(k / N) + 0.5) * hc, a = x * u[0] + z * u[1], b = x * v[0] + z * v[1];
      a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
    }
    a0 -= pad; b0 -= pad;
    return { o: [u[0] * a0 + v[0] * b0, u[1] * a0 + v[1] * b0], u, v, nu: Math.ceil((a1 + pad - a0) / CELL), nv: Math.ceil((b1 + pad - b0) / CELL) };
  };
  const S0 = L.STREAM[0], S1 = L.STREAM[L.STREAM.length - 1];
  return {
    beach: make(k => beach[k] > 0.04 && stream[k] >= 1.3, [0, 1]),
    stream: make(k => beach[k] > 0.04 && stream[k] < 1.3, [S1[0] - S0[0], S1[2] - S0[2]]),
  };
}

const corners = (R: any) => [[0, 0], [R.nu, 0], [0, R.nv], [R.nu, R.nv]].map(([a, b]) => [R.o[0] + (R.u[0] * a + R.v[0] * b) * CELL, R.o[1] + (R.u[1] * a + R.v[1] * b) * CELL]);

/** The graph's nodes for the bed: per patch an axis-aligned field of cells over its box, worked by streambed. */
export function buildBed(g: any, rects: any, gravelPerM2 = 2800) {
  return g.once('bed', () => {
    const { terrain } = buildTerrain(g), { stones, pebbles } = buildPebbles(g), { flow } = buildStream(g);
    const solids = g.merge('bed_solids', [stones, pebbles]);
    const centre = g.resample('bed_centreline', g.line('bed_stream_line', { points: L.STREAM }), { length: 0.05 });
    const out: Record<string, any> = {};
    for (const [name, R] of Object.entries(rects) as [string, any][]) {
      const c = corners(R), x0 = Math.min(...c.map(p => p[0])), x1 = Math.max(...c.map(p => p[0])), z0 = Math.min(...c.map(p => p[1])), z1 = Math.max(...c.map(p => p[1]));
      const nx = Math.ceil((x1 - x0) / CELL), nz = Math.ceil((z1 - z0) / CELL);
      const cells0 = g.heightfield(`bed_${name}_box`, { size: [nx * CELL, nz * CELL], dx: CELL, center: [x0 + nx * CELL / 2, z0 + nz * CELL / 2], name: 'bed', layers: { height: 0 } });
      // the ground here, and where small stones may lie: the beach mask, on this patch's side of the stream's reach, inside its rectangle
      const cells = g.fieldwrangle(`bed_${name}_cells`, [cells0, terrain], {
        writes: ['height', 'shore', 'cover', 'beach', 'centre'], params: { R, cell: CELL, side: name === 'stream' ? 1 : 0 },
        code: ({ n, x, z, height, shore, cover, beach, centre, input, smooth, params: p }) => {
          const t = input(1), R = p.R;
          for (let i = 0; i < n; i++) {
            height[i] = t.sample('height', x[i], z[i]); shore[i] = t.sample('shore', x[i], z[i]); beach[i] = t.sample('beach', x[i], z[i]); centre[i] = t.sample('stream', x[i], z[i]);
            const rx = x[i] - R.o[0], rz = z[i] - R.o[1], a = (rx * R.u[0] + rz * R.u[1]) / p.cell, b = (rx * R.v[0] + rz * R.v[1]) / p.cell;
            const inside = a >= 0 && b >= 0 && a <= R.nu && b <= R.nv ? 1 : 0, side = p.side ? 1 - smooth(1.25, 1.35, centre[i]) : smooth(1.25, 1.35, centre[i]);
            cover[i] = beach[i] * side * inside;
          }
        },
      });
      let area = 0; // gravel count by the patch's pebbly area (cells with cover): estimated from the rect, refined by density in the op
      area = R.nu * R.nv * CELL * CELL * 0.55;
      out[name] = g.streambed(`bed_${name}`, [cells, flow, solids, centre], { level: L.WATER, gravel: Math.round(area * gravelPerM2), seed: name === 'stream' ? 11 : 12 });
    }
    // two shapes for the small stones (coarse, fine): broken rock only half worn, brought to a unit box about their centre
    out.shapes = g.generate('bed_gravel_shapes', { seed: 5, params: { shapes: [[8, 0.6, 0.95, 3.0], [6, 0.6, 0.95, 8.0]] }, code: ({ params: p, rand }) => {
      const t = (1 + Math.sqrt(5)) / 2; let B = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(v => { const l = Math.hypot(...v); return v.map(c => c / l); });
      let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
      const mid = new Map(), m = (a, b) => { const k = a < b ? a * 1000 + b : b * 1000 + a; if (!mid.has(k)) { const v = B[a].map((c, q) => c + B[b][q]), l = Math.hypot(...v); mid.set(k, B.push(v.map(c => c / l)) - 1); } return mid.get(k); };
      F = F.flatMap(([a, b, c]) => { const ab = m(a, b), bc = m(b, c), ca = m(c, a); return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]; });
      const P: number[] = [], polys: number[][] = [], shape: number[] = [];
      p.shapes.forEach(([cuts, c0, c1, sd], s) => {
        const base = P.length / 3, Q = B.map(w => w.slice());
        for (let c = 0; c < cuts; c++) {
          let d = [rand(sd * 13 + c, 1) - 0.5, rand(sd * 13 + c, 2) - 0.5, rand(sd * 13 + c, 3) - 0.5]; const l = Math.hypot(...d); d = d.map(q => q / l);
          const off = c0 + (c1 - c0) * rand(sd * 13 + c, 4);
          for (const q of Q) { const o = q[0] * d[0] + q[1] * d[1] + q[2] * d[2] - off; if (o > 0) { q[0] -= d[0] * o; q[1] -= d[1] * o; q[2] -= d[2] * o; } }
        }
        // half worn: each point a little toward its neighbours' middle, three times
        const nb = Q.map(() => new Set<number>()); for (const [a, b, c] of F) { nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
        for (let it = 0; it < 3; it++) { const W = Q.map((q, i) => { const s2 = [0, 0, 0]; for (const j of nb[i]) for (let k = 0; k < 3; k++) s2[k] += Q[j][k] / nb[i].size; return q.map((v, k) => v + (s2[k] - v) * 0.35); }); W.forEach((w, i) => Q[i] = w); }
        const lo = [0, 1, 2].map(k => Math.min(...Q.map(q => q[k]))), hi = [0, 1, 2].map(k => Math.max(...Q.map(q => q[k])));
        for (const q of Q) { P.push(...[0, 1, 2].map(k => (q[k] - lo[k]) / (hi[k] - lo[k]) - 0.5)); shape.push(s); }
        for (const f of F) polys.push(f.map(v => base + v));
      });
      return { P, polys, attribs: { shape: { type: 'f32', data: shape } } };
    } });
    out.shapeNormals = g.normal('bed_gravel_shape_normals', out.shapes);
    return out;
  });
}

// ------------------------------------------------------------------ after cooking: the maps, the small stones, the debris
const sstep = (a: number, b: number, x: number) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const hash = (i: number, k: number) => { const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); };

/** The rotated map of one patch: rg8 (height offset across DZ, grain), sampled from the op's axis-aligned field. */
function mapOf(f: any, R: any) {
  const [nx, nz] = f.dims, dz = f.layer('dz'), grain = f.layer('grain'), out = new Uint8Array(R.nu * R.nv * 2);
  const bil = (arr: Float32Array, x: number, z: number) => { const fx = Math.min(Math.max((x - f.origin[0]) / f.dx - 0.5, 0), nx - 1.001), fz = Math.min(Math.max((z - f.origin[2]) / f.dx - 0.5, 0), nz - 1.001), i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j, k = j * nx + i; return (arr[k] * (1 - tx) + arr[k + 1] * tx) * (1 - tz) + (arr[k + nx] * (1 - tx) + arr[k + nx + 1] * tx) * tz; };
  for (let j = 0; j < R.nv; j++) for (let i = 0; i < R.nu; i++) {
    const a = (i + 0.5) * CELL, b = (j + 0.5) * CELL, x = R.o[0] + R.u[0] * a + R.v[0] * b, z = R.o[1] + R.u[1] * a + R.v[1] * b, k = 2 * (j * R.nu + i);
    out[k] = Math.round(Math.min(Math.max((bil(dz, x, z) - DZ[0]) / (DZ[1] - DZ[0]), 0), 1) * 255); out[k + 1] = Math.round(Math.min(Math.max(bil(grain, x, z), 0), 1) * 255);
  }
  return out;
}

/** Where drifting things come to rest on one patch, and what lies there: leaves (litter layout) and twigs. */
function debrisOf(f: any, seed: number, P: any) {
  const [nx, nz] = f.dims, n = nx * nz, L2 = (k: string) => f.layer(k);
  const depth = L2('depth'), speed = L2('speed'), ux = L2('ux'), uz = L2('uz'), near = L2('near'), covered = L2('covered'), crown = L2('crown'), level = L2('level'), margin = L2('margin');
  const H = L2('height'), dz = L2('dz'), top = L2('top'), beach = L2('beach'), shore = L2('shore'), centre = L2('centre'), cover = L2('cover'), TX = L2('tx'), TZ = L2('tz');
  const leaves: number[] = [], twigs: number[] = [], counts = [0, 0, 0];
  const quatUp = (nx2: number, ny: number, nz2: number, yaw: number) => {     // the turn taking +y to n, after a turn of yaw about +y
    const ax = nz2, az = -nx2, s = Math.hypot(ax, az), a = Math.atan2(s, ny), q1 = s < 1e-9 ? [0, 0, 0, 1] : [ax / s * Math.sin(a / 2), 0, az / s * Math.sin(a / 2), Math.cos(a / 2)], q2 = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];
    return [q1[3] * q2[0] + q1[0] * q2[3] + q1[1] * q2[2] - q1[2] * q2[1], q1[3] * q2[1] - q1[0] * q2[2] + q1[1] * q2[3] + q1[2] * q2[0], q1[3] * q2[2] + q1[0] * q2[1] - q1[1] * q2[0] + q1[2] * q2[3], q1[3] * q2[3] - q1[0] * q2[0] - q1[1] * q2[1] - q1[2] * q2[2]];
  };
  for (let k = 0; k < n; k++) {
    if (cover[k] < 0.15) continue;
    const i = k % nx, j = Math.floor(k / nx), x = f.origin[0] + (i + 0.5) * f.dx, z = f.origin[2] + (j + 0.5) * f.dx;
    const tx = TX[k], tz = TZ[k];                                         // the way to the nearest stone
    const fdx = speed[k] > 1e-4 ? ux[k] / speed[k] : 0, fdz = speed[k] > 1e-4 ? uz[k] / speed[k] : 0;
    let w = -1;
    if (covered[k] < 0.5 && depth[k] > 0.006 && speed[k] > P.leastCurrent && near[k] < P.against && tx * fdx + tz * fdz > 0.3 && crown[k] > level[k] - P.snagDepth) w = 0;
    const e = H[k] + dz[k] - L.WATER, line = P.driftHeight + 0.008 * (hash(Math.floor(x * 1.7 * 9), Math.floor(z * 1.7 * 9)) - 0.5) * 2;
    if (w < 0 && beach[k] > 0.25 && shore[k] < 0.6 && centre[k] > 1.3 && Math.abs(e - line) < P.driftWidth) w = 1;
    if (w < 0 && depth[k] < 0.002 && margin[k] > 0.1 && margin[k] < 0.3 && beach[k] > 0.3 && centre[k] < 1.3) w = 2;
    if (w < 0) continue;
    const r = hash(k * 1.37 + seed, 5), clump = sstep(0.38, 0.7, hash(Math.floor(x * 4.3), Math.floor(z * 4.3) + 0.5));
    const pl = P.leafy[w] * (0.25 + 1.5 * clump), pt = P.twiggy[w];
    if (r >= pl + pt) continue;
    counts[w]++;
    const bed = top[k] + dz[k], tint = hash(k, 23), rank = hash(k, 29), sodden = w === 0 ? 1 : 0;
    if (r < pl) {
      const size = 0.045 + 0.037 * hash(k, 31), variant = Math.floor(hash(k, 37) * 4);
      let px = x, pz = z, y = bed + 0.004, nrm = [0, 1, 0];
      if (w === 0) {                                                       // held against the stone by the current, at the surface or sunk in the hollow
        px += tx * near[k] * (0.3 + 0.7 * hash(k, 9)); pz += tz * near[k] * (0.3 + 0.7 * hash(k, 9));
        const sunk = hash(k, 13) < 0.3; if (!sunk) y = Math.min(level[k], crown[k]) - 0.003 + 0.005 * hash(k, 15);
        const t2 = sunk ? 0.1 : 0.25 + 0.6 * hash(k, 17); nrm = [-fdx * t2, 1 - t2 + 0.35 * t2, -fdz * t2];
      } else nrm = [(hash(k, 41) - 0.5) * 0.3, 1, (hash(k, 43) - 0.5) * 0.3];
      const l = Math.hypot(...nrm), q = quatUp(nrm[0] / l, nrm[1] / l, nrm[2] / l, hash(k, 19) * 6.2832);
      leaves.push(px, y, pz, ...q, size, variant, tint, sodden, 0);
    } else {
      const len = 0.09 + 0.18 * hash(k, 47) ** 1.6, shape = Math.floor(hash(k, 53) * P.twigShapes);
      const sgx = shore[Math.min(k + 1, n - 1)] - shore[Math.max(k - 1, 0)], sgz = shore[Math.min(k + nx, n - 1)] - shore[Math.max(k - nx, 0)];
      const along = w === 0 ? [-fdz, fdx] : w === 1 ? [-sgz, sgx] : [-tz, tx];                 // across the current; along the shore; along the bank
      const yaw0 = Math.atan2(-along[1], along[0]) + (hash(k, 59) - 0.5) * (w === 0 ? 0.9 : 0.7) + (hash(k, 61) < 0.5 ? 0 : Math.PI);
      let px = x, pz = z; if (w === 0) { px += tx * near[k] * 0.5; pz += tz * near[k] * 0.5; }
      let y = bed + P.twigRadius * len; if (w === 0) y = Math.max(Math.min(level[k], crown[k] + 0.01) + 0.002, bed - 0.01);
      const qy = [0, Math.sin(yaw0 / 2), 0, Math.cos(yaw0 / 2)], roll = hash(k, 67) * 6.2832, qx = [Math.sin(roll / 2), 0, 0, Math.cos(roll / 2)];
      const q = [qy[3] * qx[0] + qy[0] * qx[3] + qy[1] * qx[2] - qy[2] * qx[1], qy[3] * qx[1] - qy[0] * qx[2] + qy[1] * qx[3] + qy[2] * qx[0], qy[3] * qx[2] + qy[0] * qx[1] - qy[1] * qx[0] + qy[2] * qx[3], qy[3] * qx[3] - qy[0] * qx[0] - qy[1] * qx[1] - qy[2] * qx[2]];
      twigs.push(px, y, pz, ...q, len, shape, tint, rank, sodden);
    }
  }
  return { leaves, twigs, counts };
}

const DEBRIS = { leastCurrent: 0.1, against: 0.035, snagDepth: 0.03, driftHeight: 0.018, driftWidth: 0.006, leafy: [0.14, 0.1, 0.012], twiggy: [0.03, 0.028, 0.004], twigShapes: 5, twigRadius: 0.012 };

// five twig shapes along x (-0.5 .. 0.5), a unit long, tapering, most with one side shoot: tubes of five sides
function twigShapes() {
  const P: number[] = [], N: number[] = [], I: number[] = [], ranges: number[][] = [];
  const tube = (path: number[][], rad: number[]) => {
    const base = P.length / 3, m = path.length, sides = 5;
    for (let i = 0; i < m; i++) {
      const a = path[Math.max(i - 1, 0)], b = path[Math.min(i + 1, m - 1)], t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], tl = Math.hypot(...t), T = t.map(c => c / tl);
      const ref = Math.abs(T[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], d = ref[0] * T[0] + ref[1] * T[1] + ref[2] * T[2], U = [ref[0] - T[0] * d, ref[1] - T[1] * d, ref[2] - T[2] * d], ul = Math.hypot(...U), Un = U.map(c => c / ul), Bn = [T[1] * Un[2] - T[2] * Un[1], T[2] * Un[0] - T[0] * Un[2], T[0] * Un[1] - T[1] * Un[0]];
      for (let s = 0; s < sides; s++) { const ang = s / sides * 2 * Math.PI, c = Math.cos(ang), sn = Math.sin(ang), nn = [Un[0] * c + Bn[0] * sn, Un[1] * c + Bn[1] * sn, Un[2] * c + Bn[2] * sn]; P.push(path[i][0] + nn[0] * rad[i], path[i][1] + nn[1] * rad[i], path[i][2] + nn[2] * rad[i]); N.push(...nn); }
    }
    for (let i = 0; i < m - 1; i++) for (let s = 0; s < sides; s++) { const a = base + i * sides + s, b = base + i * sides + (s + 1) % sides, c = a + sides, d = b + sides; I.push(a, c, b, b, c, d); }
  };
  const nz = (x: number, y: number, z: number) => Math.sin(x * 3.1 + y * 5.7 + z * 1.3) * 0.5 + Math.sin(x * 7.3 - y * 2.1 + z * 4.4) * 0.3;
  for (let v = 0; v < 5; v++) {
    const start = I.length, stem: number[][] = [], rad: number[] = [];
    for (let i = 0; i < 7; i++) { const u = i / 6; stem.push([u - 0.5, 0.05 * nz(u * 2.3, v * 7.1, 0.5), 0.08 * nz(u * 1.9, v * 3.3, 4.5)]); rad.push(0.012 * (1 - 0.6 * u)); }
    tube(stem, rad);
    if (v % 3 !== 2) {
      const at = 2 + v % 2, b = stem[at], side = v % 2 ? 1 : -1, shoot: number[][] = [], r2: number[] = [];
      for (let i = 0; i < 4; i++) { const u = i / 3; shoot.push([b[0] + u * 0.2, b[1] + 0.03 * u * u, b[2] + side * u * (0.2 + 0.1 * hash(v, 3))]); r2.push(0.012 * (0.6 - 0.35 * u)); }
      tube(shoot, r2);
    }
    ranges.push([start, I.length - start]);
  }
  return { P, N, I, ranges };
}

/** Writes bed_beach.bin, bed_stream.bin and returns the packs (bed_gravel, bed_debris) and the manifest entry `bed`. */
export function writeBed(values: Map<string, any>, rects: any) {
  const info: Record<string, any> = { cell: CELL, dz: DZ.slice(), note: 'rg8 per patch: height offset between dz[0] and dz[1] metres, grain (0 silt, 1/3 sand, 2/3 fine gravel, 1 coarse); a world point (x, z) is at column ((x, z) - o) . u / cell and row ((x, z) - o) . v / cell' };
  const lines: string[] = [], gx: number[] = [], size: number[] = [], yaw: number[] = [], up: number[] = [];
  let leaves: number[] = [], twigs: number[] = [];
  for (const [name, R] of Object.entries(rects) as [string, any][]) {
    const geo = values.get(`bed_${name}`), f = geo.fields.get('bed'), d = geo.detail.streambed;
    const bytes = writeRaw(`bed_${name}.bin`, mapOf(f, R));
    info[name] = { file: `bed_${name}.bin`, w: R.nu, h: R.nv, o: R.o, u: R.u, v: R.v };
    lines.push(`bed_${name}.bin ${R.nu} x ${R.nv} (${(bytes / 1048576).toFixed(2)} MB): open bed silt ${(100 * d.silt).toFixed(0)} %, sand ${(100 * d.sand).toFixed(0)} %, fine gravel ${(100 * d.fineGravel).toFixed(0)} %, coarse ${(100 * d.coarse).toFixed(0)} %; shaped ${(d.dzMin * 1000).toFixed(1)} .. ${(d.dzMax * 1000).toFixed(1)} mm; ${d.gravel} small stones`);
    const P = geo.P, sz = geo.points.data('size'), yw = geo.points.data('yaw'), upA = geo.points.data('up');
    for (let i = 0; i < geo.pointCount; i++) { gx.push(P[i * 3], P[i * 3 + 2]); size.push(sz[i]); yaw.push(yw[i]); up.push(upA[i * 3], upA[i * 3 + 1], upA[i * 3 + 2]); }
    const db = debrisOf(f, name === 'stream' ? 1 : 2, DEBRIS);
    leaves = leaves.concat(db.leaves); twigs = twigs.concat(db.twigs);
    lines.push(`  debris on the ${name}: ${db.leaves.length / 12} leaves, ${db.twigs.length / 12} twigs (places: against stones ${db.counts[0]}, drift line ${db.counts[1]}, banks ${db.counts[2]})`);
  }
  // bed_gravel: two shapes (coarse, fine), each stone 8 bytes: x, z as 16-bit steps; size, yaw, the face's x and z
  const sh = values.get('bed_gravel_shape_normals'), shape = sh.points.data('shape'), sP = sh.P, sN = sh.points.data('N'), Pv: number[] = [], Nv: number[] = [], idx: number[] = [], ranges: number[][] = [];
  for (const s of [0, 1]) {
    const map = new Map<number, number>(), start = idx.length;
    for (let p = 0; p < sh.primCount; p++) {
      const vs = [0, 1, 2].map(k => sh.vertPoint[sh.primStart[p] + k]); if (Math.round(shape[vs[0]]) !== s) continue;
      for (const v of vs) { let j = map.get(v); if (j === undefined) { j = Pv.length / 3; map.set(v, j); Pv.push(sP[v * 3], sP[v * 3 + 1], sP[v * 3 + 2]); Nv.push(sN[v * 3], sN[v * 3 + 1], sN[v * 3 + 2]); } idx.push(j); }
    }
    ranges.push([start, idx.length - start]);
  }
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (let i = 0; i < gx.length; i += 2) for (const c of [0, 1]) { lo[c] = Math.min(lo[c], gx[i + c]); hi[c] = Math.max(hi[c], gx[i + c]); }
  lo[0] -= 0.01; lo[1] -= 0.01; hi[0] += 0.01; hi[1] += 0.01;
  const m = size.length, at = new Uint16Array(m * 2), how = new Uint8Array(m * 4);
  for (let i = 0; i < m; i++) {
    for (const c of [0, 1]) at[i * 2 + c] = Math.round((gx[i * 2 + c] - lo[c]) / (hi[c] - lo[c]) * 65535);
    how[i * 4] = Math.round(Math.min(Math.max((size[i] - SIZE[0]) / (SIZE[1] - SIZE[0]), 0), 1) * 255);
    how[i * 4 + 1] = Math.round(((yaw[i] / (2 * Math.PI)) % 1 + 1) % 1 * 255) % 256;
    how[i * 4 + 2] = Math.round(Math.min(Math.max(up[i * 3] * 127 + 128, 0), 255)); how[i * 4 + 3] = Math.round(Math.min(Math.max(up[i * 3 + 2] * 127 + 128, 0), 255));
  }
  const coarse = size.filter(s => s >= 0.02).length;
  info.gravel = { count: m, coarse };
  const gravelPack: [string, any, any] = ['bed_gravel', { P: { data: Pv, item: 3 }, N: { data: n8(Nv), item: 4, type: 'int8' }, idx: { data: idx, item: 1, type: 'uint32' }, at: { data: at, item: 2, type: 'uint16' }, how: { data: how, item: 4, type: 'uint8' } },
    { kind: 'instances', ranges, at_range: [lo, hi], size_range: SIZE.slice(), at: 'x, z as 16-bit steps across at_range', how: 'bytes: size across size_range, yaw (turns), the x and z of the way its flat face points (n * 127 + 128)', note: 'shapes: coarse, fine (ranges); each fits a unit box' }];
  const tw = twigShapes();
  const debrisPack: [string, any, any] = ['bed_debris', { P: { data: tw.P, item: 3 }, N: { data: n8(tw.N), item: 4, type: 'int8' }, idx: { data: tw.I, item: 1, type: 'uint32' }, leaves: { data: leaves, item: 12, type: 'float32' }, twigs: { data: twigs, item: 12, type: 'float32' } },
    { kind: 'instances', ranges: tw.ranges, leaves: 'x, y, z, quaternion xyzw, size, variant, tint, sodden (1 in the stream), 0', twigs: 'x, y, z, quaternion xyzw, length, shape, tint, rank (0..1: the lowest stay all year), sodden', note: 'twig shapes lie along x, one unit long' }];
  info.debris = { leaves: leaves.length / 12, twigs: twigs.length / 12 };
  lines.push(`bed_gravel: ${m} small stones (${coarse} of 2 cm and over); shapes ${ranges[0][1] / 3} and ${ranges[1][1] / 3} triangles. bed_debris: ${leaves.length / 12} leaves, ${twigs.length / 12} twigs`);
  return { info, packs: [gravelPack, debrisPack], lines };
}

export { buildTerrain };
