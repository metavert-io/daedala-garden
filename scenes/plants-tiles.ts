// The garden's wood textures as seamless tiles: maple bark (smooth grey skin, fine fissures, lenticels, lichen), black pine
// bark (thick plates in flaking layers, reddish furrows), green bamboo (fibres, waxy bloom, yellowing streaks) and dry bamboo
// (weathered straw to silver-grey, drying cracks). Each is a height field the size of its tile, worked out texel by texel from
// periodic noise (tnoise, tfbm and a periodic Worley built here), so every pattern repeats exactly at the tile's edges: colour
// (linear), height in mm and roughness; then the height is softened a little and turned into normals over the tile's real size.
//
// The recipes are built on Daedala's tile noise. u runs round the trunk or culm, v along it.
import { graph } from 'daedala';

export const TILES = { bark_maple: 0.30, bark_pine: 0.45, bamboo: 0.20, bamboo_dry: 0.20 };
export const RES = 1024;

// shared helpers, as source text the tile code evaluates (so it is part of every tile's cache key)
const LIB = String.raw`
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lin = h => { const c = [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16) / 255); return c.map(x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); };
const ramp = (x, stops) => { const s = stops.map(([p, h]) => [p, lin(h)]); if (x <= s[0][0]) return s[0][1]; for (let i = 1; i < s.length; i++) if (x <= s[i][0]) { const t = (x - s[i - 1][0]) / (s[i][0] - s[i - 1][0]); return s[i - 1][1].map((v, k) => v + (s[i][1][k] - v) * t); } return s[s.length - 1][1]; };
const mixc = (a, b, t) => { const c = typeof b === 'string' ? lin(b) : b; return a.map((v, k) => v + (c[k] - v) * Math.min(1, Math.max(0, t))); };
const shade = (a, k) => a.map(v => v * k);
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k / 4; };
// fractal noise around 0.5: detail octaves past the first, rough the gain; w picks another slice (a seed)
const N = (u, v, nu, nv, detail = 0, rough = 0.5, w = 0) => 0.5 + 0.62 * tfbm(u, v, nu, nv, detail + 1, rough, w);
// periodic Worley on an nu x nv lattice: nearest feature's offset (in lattice units), distances, distance to the cell's edge, randoms
const hash = (i, j, k) => { const x = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453; return x - Math.floor(x); };
const worley = (u, v, nu, nv, seed = 0, sy = 1) => {   // sy < 1 stretches the cells along v
  const x = u * nu, y = v * nv, X = Math.floor(x), Y = Math.floor(y); let d1 = 1e9, d2 = 1e9, f1 = null, f2 = null, id = null;
  for (let i = X - 2; i <= X + 2; i++) for (let j = Y - 3; j <= Y + 3; j++) {
    const wi = ((i % nu) + nu) % nu, wj = ((j % nv) + nv) % nv, fx = i + hash(wi, wj, seed + 1), fy = j + hash(wi, wj, seed + 2), d = Math.hypot(fx - x, (fy - y) * sy);
    if (d < d1) { d2 = d1; f2 = f1; d1 = d; f1 = [fx, fy]; id = [wi, wj]; } else if (d < d2) { d2 = d; f2 = [fx, fy]; }
  }
  const gx = f2[0] - f1[0], gy = (f2[1] - f1[1]) * sy, gl = Math.hypot(gx, gy);
  return { dx: x - f1[0], dy: (y - f1[1]) * sy, d1, d2, edge: (d2 * d2 - d1 * d1) / (2 * gl), r1: hash(id[0], id[1], seed + 3), r2: hash(id[0], id[1], seed + 4), r3: hash(id[0], id[1], seed + 5), q1: hash(id[0], id[1], seed + 6), q2: hash(id[0], id[1], seed + 7), q3: hash(id[0], id[1], seed + 8) };
};
const grains = (u, v, nu, nv, seed) => worley(u, v, Math.max(1, Math.round(nu)), Math.max(1, Math.round(nv)), seed).r1;
// a domain warp that keeps the tile periodic: the offset is itself tile noise
const warp = (u, v, amount, nu, nv, wu, wv, seed) => [u + (N(u, v, wu, wv, 2, 0.5, seed) - 0.5) * amount / nu, v + (N(u, v, wu, wv, 2, 0.5, seed + 17.3) - 0.5) * amount / nv];
`;

const RECIPES: Record<string, string> = {
  bark_maple: String.raw`
    const [wu1, wv1] = warp(u, v, 0.28, 40, 4, 9, 3, 1.2);
    const n1 = N(wu1, wv1, 40, 4, 2, 0.5, 1.0), where = sstep(0.38, 0.60, N(u, v, 9, 4, 2, 0.5, 1.5));
    const fis = sstep(0.028, 0.004, Math.abs(n1 - 0.5)) * where;                    // thin fissures along the level lines of a stretched noise
    const hair = sstep(0.020, 0.0, Math.abs(N(u, v, 80, 9, 1, 0.5, 1.8) - 0.5)) * sstep(0.45, 0.60, N(u, v, 12, 6, 1, 0.5, 1.9));
    const lent = sstep(0.67, 0.75, N(u, v, 60, 22, 1, 0.5, 2.0));                      // short pale dashes (lenticels)
    const [tu, tv] = warp(u, v, 0.5, 12, 5, 30, 12, 2.7), tone = N(tu, tv, 12, 5, 4, 0.6, 2.5);
    let col = ramp(tone, [[0.25, '#6a655d'], [0.5, '#858076'], [0.75, '#9e988c']]);
    col = mixc(col, '#8a7862', sstep(0.4, 0.7, N(u, v, 5, 3, 2, 0.5, 3.0)) * 0.5);
    const streak = N(u, v, 150, 9, 2, 0.65, 3.3), fibc = grains(u, v, 250, 30, 34), pore = grains(u, v, 300, 220, 36);
    col = shade(col, streak * 0.20 + fibc * 0.12 + pore * 0.24 + 0.72);
    col = mixc(col, '#aaa598', sstep(0.56, 0.70, N(u, v, 26, 5, 2, 0.5, 3.9)) * 0.12);
    col = mixc(col, '#beb8a8', lent * 0.5); col = mixc(col, '#3a322b', fis * 0.85); col = mixc(col, '#4b423a', hair * 0.35);
    col = mixc(col, '#7c876a', sstep(0.50, 0.75, N(u, v, 4, 3, 3, 0.6, 4.8)) * 0.25);      // a soft algal film
    const [lu, lv] = warp(u, v, 0.45, 7, 7, 25, 25, 4.31), lv0 = N(lu, lv, 7, 7, 3, 0.55, 4.0) + (N(u, v, 180, 180, 2, 0.6, 4.57) - 0.5) * 0.16;
    const lm = sstep(0.635, 0.67, lv0), li = sstep(0.635, 0.775, lv0);              // crusty lichen with ragged, lobed edges
    col = mixc(col, ramp(grains(u, v, 150, 150, 45), [[0.0, '#788368'], [0.5, '#949d84'], [1.0, '#b9bea9']]), lm * 0.78);
    const height = N(u, v, 5, 3, 1, 0.5, 5.0) * 0.9 - fis * 1.1 - hair * 0.25 + lent * 0.16 + lm * 0.12 + li * 0.10 + (streak - 0.5) * 0.05;
    return [col, height, 0.76 + lm * 0.12 + fis * 0.10 + (tone - 0.5) * 0.15];`,
  bark_pine: String.raw`
    const wob = N(u, v, 24, 10, 2, 0.55, 1.8), chip = N(u, v, 64, 30, 1, 0.5, 1.9);
    const [pu, pv] = warp(u, v, 0.34, 4, 2, 15, 7, 1.4), P = worley(pu, pv, 4, 2, 10, 0.5);   // (half the lattice count: the plates come out about twice the lattice cell)
    const e = P.edge + (chip - 0.5) * 0.03 + (wob - 0.5) * 0.05;               // ragged, chipped plate edges
    const fw = N(u, v, 5, 3, 1, 0.5, 1.6) * 0.06 + 0.025;                              // the furrows widen and pinch along the trunk
    const plate = sstep(fw * 0.35, fw, e), shoulder = sstep(fw * 0.5, fw + 0.17, e), deep = sstep(fw * 0.5, 0, e);
    const [cu, cv] = warp(u, v, 0.4, 3, 3, 12, 9, 1.65), C = worley(cu, cv, 3, 3, 20);
    const split = (C.edge < 0.02 ? 1 : 0) * plate;                                      // thinner breaks across the plates
    const t = P.edge * 2.4 + wob * 1.7 + P.r1 * 0.7, LV = 3.4, step = Math.floor(t * LV), fr = t * LV - step;
    const terr = (step + sstep(0.0, 0.10, fr)) / LV;                                    // flaking layers with sharp scalloped edges
    const [ku, kv] = warp(u, v, 0.3, 15, 7, 60, 30, 2.3), K = worley(ku, kv, 15, 7, 30);
    const crack = sstep(0.045, 0, K.edge) * plate;
    const grain = N(u, v, 120, 36, 3, 0.65, 2.6), fibc = grains(u, v, 230, 40, 28);
    const height = plate * 6.0 + shoulder * 2.6 + plate * P.r3 * 2.0 + plate * terr * 3.0 - split * 2.0 - crack * 0.5;
    const tone = (step * 0.37 + P.r2 * 0.6) % 1;
    let col = ramp(tone, [[0.0, '#4b4749'], [0.25, '#343036'], [0.5, '#5f5b5c'], [0.75, '#3d383d'], [1.0, '#7b7672']]);
    col = shade(col, grain * 0.60 + fibc * 0.22 + 0.58);
    col = mixc(col, '#684634', sstep(0.16, 0.0, fr) * plate * 0.40);                   // freshly exposed flake edges
    const inner = shade(ramp(e / fw, [[0.0, '#38231b'], [0.5, '#4f3428'], [1.0, '#5e4638']]), fibc * 0.3 + 0.85);
    col = mixc(col, inner, sstep(fw * 0.95, fw * 0.45, e));                            // reddish-brown inner bark in the furrows
    col = mixc(col, '#3a251d', split * 0.8); col = mixc(col, '#262020', crack * 0.55);
    return [col, height, 0.90 + (wob - 0.5) * 0.10 + deep * 0.05];`,
  bamboo: String.raw`
    const fibc = grains(u, v, 340, 3, 10), fib = N(u, v, 250, 2, 2, 0.65, 1.05), fib2 = N(u, v, 110, 2, 1, 0.5, 1.2);
    const band = N(u, v, 40, 1, 2, 0.55, 1.3), streak = N(u, v, 9, 1, 3, 0.5, 1.6);
    const [au, av] = warp(u, v, 0.5, 4, 2, 9, 5, 2.2), patch = N(au, av, 4, 2, 4, 0.65, 2.0), mott = N(u, v, 90, 40, 2, 0.65, 2.5);
    const S = worley(u, v, 30, 30, 40), rad = S.r2 * 0.08 + 0.03, speck = sstep(rad, rad * 0.5, S.d1) * (S.r1 < 0.25 ? 1 : 0);
    let col = ramp(band * 0.45 + streak * 0.55, [[0.34, '#235222'], [0.5, '#30652a'], [0.66, '#457b33']]);
    col = shade(col, fibc * 0.16 + fib * 0.36 + fib2 * 0.24 + 0.62);
    col = mixc(col, '#869244', sstep(0.56, 0.80, streak) * sstep(0.35, 0.65, N(u, v, 5, 3, 2, 0.5, 1.8)) * 0.30);   // yellowing streaks
    const bloom = sstep(0.48, 0.70, patch + (fib2 - 0.5) * 0.25) * Math.min(1, Math.max(0, mott * 1.2 + 0.1));
    col = mixc(col, '#a9c2b0', bloom * 0.36); col = mixc(col, '#2c3a20', speck * 0.5);   // waxy bloom; dark specks
    const height = (fibc - 0.5) * 0.03 + (fib - 0.5) * 0.06 + (fib2 - 0.5) * 0.06 + (band - 0.5) * 0.08 - speck * 0.04;
    return [col, height, 0.27 + bloom * 0.15 + (band - 0.5) * 0.08 + speck * 0.12];`,
  bamboo_dry: String.raw`
    const fibc = grains(u, v, 340, 3, 10), fib = N(u, v, 250, 2, 2, 0.65, 1.05), fib2 = N(u, v, 110, 2, 1, 0.5, 1.2);
    const band = N(u, v, 40, 1, 2, 0.55, 1.3), streak = N(u, v, 9, 1, 3, 0.5, 1.6);
    const [au, av] = warp(u, v, 0.5, 4, 2, 9, 5, 2.2), patch = N(au, av, 4, 2, 4, 0.65, 2.0);
    const S = worley(u, v, 30, 30, 40), rad = S.r2 * 0.08 + 0.03, speck = sstep(rad, rad * 0.5, S.d1) * (S.r1 < 0.45 ? 1 : 0);
    let col = ramp(band * 0.45 + streak * 0.55, [[0.34, '#a08257'], [0.5, '#bfa26f'], [0.66, '#d3ba89']]);
    const grey = sstep(0.42, 0.66, patch);
    col = mixc(col, ramp(band, [[0.35, '#82796c'], [0.65, '#a8a092']]), grey * 0.6);      // weathered silver-grey
    col = shade(col, fibc * 0.30 + fib * 0.50 + fib2 * 0.36 + 0.42);
    col = mixc(col, '#86633f', sstep(0.58, 0.78, streak) * 0.35);                         // brown water stains
    const F = worley(u, v, 22, 2, 50), a = F.dy / (0.42 * (F.q1 * 0.5 + 0.6)), b = F.dx / (0.03 * (F.q2 * 0.5 + 0.6));   // drying cracks along the culm
    const f = smin(1 - a * a - b * b, (F.edge - 0.02) * 8, 0.2);
    const slit = sstep(0.0, 0.25, f) * (F.r1 < 0.30 ? 1 : 0);
    col = mixc(col, '#3d3024', slit * 0.85); col = mixc(col, '#3a342c', speck * 0.6);
    const height = (fibc - 0.5) * 0.08 + (fib - 0.5) * 0.14 + (fib2 - 0.5) * 0.14 + (band - 0.5) * 0.15 - slit * 0.55 - speck * 0.04;
    return [col, height, 0.70 + grey * 0.10 + (fib2 - 0.5) * 0.15 + slit * 0.1];`,
};

/** One tile: a height field `size` metres square at RES texels with layers r, g, b (linear albedo), height_mm (about its
 *  mean), rough, A (height mapped to 0..1 over relief_mm), normal_x, normal_y (the slope over the tile's real size). */
export function buildTile(g: any, name: string, { blur = 0.8, rblur = 2.0 } = {}) {
  return g.once(`tile_${name}`, () => {
    const size = TILES[name as keyof typeof TILES], hf = g.heightfield(`${name}_tile`, { size: [size, size], dx: size / RES, name: 'tile', layers: { height: 0 } });
    const raw = g.fieldwrangle(`${name}_pattern`, hf, {
      writes: ['r', 'g', 'b', 'hmm', 'rough'], params: { lib: LIB, recipe: RECIPES[name] },
      code: ({ n, nx, nz, params, tnoise, tfbm, r, g: gg, b, hmm, rough }: any) => {
        const tile = new Function('tnoise', 'tfbm', `${params.lib}\nreturn (u, v) => {${params.recipe}\n};`)(tnoise, tfbm);
        for (let i = 0; i < n; i++) {
          const u = ((i % nx) + 0.5) / nx, v = (Math.floor(i / nx) + 0.5) / nz, [c, h, ro] = tile(u, v);
          r[i] = c[0]; gg[i] = c[1]; b[i] = c[2]; hmm[i] = h; rough[i] = ro;
        }
      },
    });
    // soften the height (blur px) and roughness (rblur px), wrapping; normals as the true slope over the tile's real size
    return g.fieldwrangle(`${name}_finish`, raw, {
      reads: ['hmm'], writes: ['rough', 'height_mm', 'A', 'normal_x', 'normal_y'], params: { blur, rblur, mmPerPx: size * 1000 / RES },
      code: ({ n, nx: W, nz: H, params: p, hmm, rough, height_mm, A, normal_x, normal_y, detail }: any) => {
        const gauss = (src: Float32Array, sigma: number) => {
          if (sigma <= 0) return Float32Array.from(src);
          const R = Math.ceil(sigma * 3), k = Array.from({ length: 2 * R + 1 }, (_, i) => Math.exp(-((i - R) ** 2) / (2 * sigma * sigma))), ks = k.reduce((a, b) => a + b, 0);
          const tmp = new Float32Array(n), out = new Float32Array(n);
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let j = -R; j <= R; j++) s += src[y * W + ((x + j + W) % W)] * k[j + R]; tmp[y * W + x] = s / ks; }
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let j = -R; j <= R; j++) s += tmp[((y + j + H) % H) * W + x] * k[j + R]; out[y * W + x] = s / ks; }
          return out;
        };
        const h = gauss(hmm, p.blur), ro = gauss(rough, p.rblur);
        let mean = 0; for (let i = 0; i < n; i++) mean += h[i]; mean /= n;
        let ext = 0; for (let i = 0; i < n; i++) { h[i] -= mean; ext = Math.max(ext, Math.abs(h[i])); }
        const relief = 2 * ext * 1.02;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const i = y * W + x, dx = (h[y * W + (x + 1) % W] - h[y * W + (x - 1 + W) % W]) / (2 * p.mmPerPx), dy = (h[((y + 1) % H) * W + x] - h[((y - 1 + H) % H) * W + x]) / (2 * p.mmPerPx), inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
          height_mm[i] = h[i]; A[i] = 0.5 + h[i] / relief; normal_x[i] = -dx * inv; normal_y[i] = -dy * inv; rough[i] = Math.min(1, Math.max(0, ro[i]));
        }
        detail.tile = { relief_mm: +relief.toFixed(3), mm_per_px: p.mmPerPx };
      },
    });
  });
}

export default graph('garden-tiles', g => {
  for (const name of Object.keys(TILES)) {
    const t = buildTile(g, name, name.startsWith('bamboo') ? { blur: 0.8, rblur: 1.0 } : {});
    g.output(t);
    g.assert(`${name}_relief`, t, { expect: ['detail.tile.relief_mm > 0.05', 'fields.tile.layers.r.mean > 0.01'], values: ['detail.tile', 'fields.tile.layers.r.mean'] });
  }
});
