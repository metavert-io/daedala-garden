// The moss, made by Daedala: three kinds modelled shoot by shoot (the `moss` op: hair-cap, cushion, feather moss), photographed
// twice with `bake`. From above, in their thousands on a patch that repeats: the ground's moss tiles (colour with the shade
// between the shoots in it; normal and height). From the side, eight clumps in a row (6 cm cells): the cards of the tufts.
// What the page reads (mosslook.js, moss.js): tex/moss.json, moss_<kind>_c/_n, moss_tuft_c; and a plain
// moss_c/_n tile (0.5 m) that the ground's material falls back to.
import { writeImage } from 'daedala';
import { execFileSync } from 'node:child_process';
import { statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

// the ground tiles: metres across, pixels, what the colour is steered to (mean, linear rgb), how much of the shade between the
// shoots goes into the colour, texels of blur before the slope is taken, webp quality
export const MOSS_TILES = {
  hair: { kind: 'haircap', metres: 0.80, px: 1024, seed: 11, mean: [0.064, 0.116, 0.026], shade: 0.62, nblur: 3.4, q: 84 },
  cushion: { kind: 'cushion', metres: 0.60, px: 512, seed: 22, mean: [0.150, 0.215, 0.105], shade: 0.85, nblur: 1.2, q: 88 },
  feather: { kind: 'feather', metres: 0.45, px: 512, seed: 33, mean: [0.105, 0.150, 0.030], shade: 0.80, nblur: 1.3, q: 88 },
  plain: { kind: 'haircap', metres: 0.50, px: 1024, seed: 44, mean: [0.054, 0.104, 0.022], shade: 0.62, nblur: 3.4, q: 88 },   // moss_c/_n
};
// the tuft cards: cells left to right (0-1 hair-cap, 1 with capsules; 2-3 dry hair-cap; 4-5 cushion; 6-7 feather)
const CELL = 0.06, CELL_PX = 256;
const CLUMPS = [
  { kind: 'haircap', seed: 101 }, { kind: 'haircap', capsules: 3, tall: 1.05, seed: 102 },
  { kind: 'haircap', dry: [0.55, 1], shoots: 30, tall: 0.72, seed: 103 }, { kind: 'haircap', dry: [0.7, 1], shoots: 24, capsules: 4, tall: 0.8, seed: 104 },
  { kind: 'cushion', seed: 105 }, { kind: 'cushion', domes: [[-0.0115, 0.0135, 0.0135], [0.012, 0.012, 0.0105]], seed: 106 },
  { kind: 'feather', seed: 107 }, { kind: 'feather', shoots: 50, rise: [0.08, 0.5], length: [0.020, 0.032], seed: 108 },
];
const CELL_KIND = ['hair', 'hair', 'dry', 'dry', 'cushion', 'cushion', 'feather', 'feather'];

export function buildMoss(g: any) {
  const out: Record<string, any> = {};
  for (const [name, t] of Object.entries(MOSS_TILES)) {
    const patch = g.moss(`moss_${name}_patch`, { kind: t.kind, form: 'patch', width: t.metres, seed: t.seed });
    out[name] = g.bake(`moss_${name}_bake`, patch, { view: 'top', mode: 'tile', frame: [0, -t.metres, t.metres, 0], res: [t.px, t.px], samples: 3, layers: ['alpha', 'Cd', 'shade', 'height', 'occlusion'], occlusion: { radius: 0.02, dirs: 12 }, name: 'moss' });
  }
  // each clump in its own cell (prim attribute cell), built about its own origin
  const clumps = CLUMPS.map((c, k) => g.wrangle(`moss_clump_${k}_cell`, g.moss(`moss_clump_${k}`, { ...c, form: 'clump' }), { reads: ['P'], writes: { cellp: 'f32' }, params: { k }, code: ({ n, cellp, params: p }) => { for (let i = 0; i < n; i++) cellp[i] = p.k; } }));
  out.tuft = g.bake('moss_tuft_bake', g.merge('moss_clumps', clumps), { view: 'front', mode: 'atlas', cells: [8, 1], cellAttrib: 'cellp', frame: [-CELL / 2, 0, CELL / 2, CELL], res: [8 * CELL_PX, CELL_PX], samples: 4, layers: ['alpha', 'Cd', 'shade'], name: 'moss' });
  return out;
}

const srgb = (x: number) => { x = Math.min(Math.max(x, 0), 1); return x < 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055; };
// Gaussian blur that runs round the edges (three box passes each way)
function blurWrap(a: Float32Array, w: number, h: number, sigma: number) {
  if (sigma <= 0) return a.slice();
  const r = Math.max(1, Math.round(Math.sqrt(12 * sigma * sigma / 3 + 1) / 2 - 0.5)), k = 1 / (2 * r + 1);
  let cur = a.slice(), tmp = new Float32Array(a.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) { let s = 0; for (let d = -r; d <= r; d++) s += cur[y * w + ((d + w) % w)]; for (let x = 0; x < w; x++) { tmp[y * w + x] = s * k; s += cur[y * w + ((x + r + 1) % w)] - cur[y * w + ((x - r + w) % w)]; } }
    for (let x = 0; x < w; x++) { let s = 0; for (let d = -r; d <= r; d++) s += tmp[((d + h) % h) * w + x]; for (let y = 0; y < h; y++) { cur[y * w + x] = s * k; s += tmp[((y + r + 1) % h) * w + x] - tmp[((y - r + h) % h) * w + x]; } }
  }
  return cur;
}

export function writeMoss(values: Map<string, any>, dir: string) {
  const lines: string[] = [], tiles: Record<string, any> = {}, png = (f: string) => join(dir, f + '.png');
  const webp = (name: string, args: string[]) => { execFileSync('cwebp', ['-quiet', ...args, png(name), '-o', join(dir, name + '.webp')]); unlinkSync(png(name)); return statSync(join(dir, name + '.webp')).size; };
  for (const [name, t] of Object.entries(MOSS_TILES)) {
    const f = values.get(`moss_${name}_bake`).fields.get('moss'), [W, H] = f.dims, n = W * H;
    const Cr = f.layer('Cd_r'), Cg = f.layer('Cd_g'), Cb = f.layer('Cd_b'), occ = f.layer('occlusion'), sh = f.layer('shade'), hgt = f.layer('height');
    // lit: the colour, darkened where little sky reaches (the gaps between the shoots) and by how deep in the moss it sits
    const lit = new Float32Array(n * 3); const m = [0, 0, 0];
    for (let i = 0; i < n; i++) { const k = (1 - t.shade * (1 - occ[i]) ** 1.1) * (0.55 + 0.45 * sh[i]); lit[i * 3] = Cr[i] * k; lit[i * 3 + 1] = Cg[i] * k; lit[i * 3 + 2] = Cb[i] * k; for (let c = 0; c < 3; c++) m[c] += lit[i * 3 + c] / n; }
    const steer = (t.mean[0] / m[0] + t.mean[1] / m[1] + t.mean[2] / m[2]) / 3;                  // the brightness steered, the hue the shoots were given kept
    // height: mm above the lowest thing seen (0.5 .. 99.8 per cent), and the slope of it softened (leaf edges are cliffs)
    const hmm = Float32Array.from(hgt, v => v * 1000), sorted = Float32Array.from(hmm).sort(), lo = sorted[Math.floor(n * 0.005)], hi = sorted[Math.floor(n * 0.998)], relief = hi - lo;
    const hs = blurWrap(hmm, W, H, t.nblur), px = t.metres * 1000 / W, nx = new Float32Array(n), ny = new Float32Array(n);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, dx = (hs[y * W + (x + 1) % W] - hs[y * W + (x - 1 + W) % W]) / (2 * px), dy = (hs[((y + 1) % H) * W + x] - hs[((y - 1 + H) % H) * W + x]) / (2 * px), inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      nx[i] = -dx * inv; ny[i] = -dy * inv;
    }
    const file = name === 'plain' ? 'moss' : `moss_${name}`;
    writeImage(f, { r: (_: any, i: number) => srgb(lit[i * 3] * steer), g: (_: any, i: number) => srgb(lit[i * 3 + 1] * steer), b: (_: any, i: number) => srgb(lit[i * 3 + 2] * steer) }, png(file + '_c'));
    if (name === 'plain') writeImage(f, { r: (_: any, i: number) => nx[i] * 0.5 + 0.5, g: (_: any, i: number) => ny[i] * 0.5 + 0.5, b: 0.96, a: (_: any, i: number) => (hmm[i] - lo) / relief }, png(file + '_n'));
    else writeImage(f, { r: (_: any, i: number) => nx[i] * 0.5 + 0.5, g: (_: any, i: number) => ny[i] * 0.5 + 0.5, b: (_: any, i: number) => (hmm[i] - lo) / relief }, png(file + '_n'));
    const cs = webp(file + '_c', ['-q', String(t.q)]), ns = webp(file + '_n', ['-lossless', '-exact']);
    if (name !== 'plain') tiles[name] = { files: { c: file + '_c.webp', n: file + '_n.webp' }, tile_metres: [t.metres, t.metres], pixels: W, relief_mm: +relief.toFixed(2), mean_linear: t.mean };
    lines.push(`tex/${file}_c.webp ${(cs / 1024).toFixed(0)} KB, ${file}_n.webp ${(ns / 1024).toFixed(0)} KB (${t.metres} m, relief ${relief.toFixed(1)} mm, open sky ${(occ.reduce((s: number, v: number) => s + v, 0) / n).toFixed(2)})`);
  }
  // the tuft cards
  const f = values.get('moss_tuft_bake').fields.get('moss'), [W, H] = f.dims, cw = W / 8, A = f.layer('alpha'), Cr = f.layer('Cd_r'), Cg = f.layer('Cd_g'), Cb = f.layer('Cd_b'), sh = f.layer('shade');
  const lit = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, v = (y + 0.5) / H, k = (0.45 + 0.55 * sh[i]) * (0.55 + 0.45 * (v <= 0.02 ? 0 : v >= 0.42 ? 1 : ((v - 0.02) / 0.4) ** 2 * (3 - 2 * (v - 0.02) / 0.4)));      // deep in the clump its neighbours shade it too
    lit[i * 3] = Cr[i] * k; lit[i * 3 + 1] = Cg[i] * k; lit[i * 3 + 2] = Cb[i] * k;
  }
  // each clump as bright in its upper part as the tile of its kind is on average, and a little more: the tips catch the light
  const lum = (r: number, g: number, b: number) => r * 0.25 + g * 0.6 + b * 0.15, top: number[] = [];
  for (let c = 0; c < 8; c++) {
    const kind = CELL_KIND[c], mean = MOSS_TILES[kind === 'dry' ? 'hair' : kind as 'hair'].mean, want = lum(mean[0], mean[1], mean[2]) * (kind === 'dry' ? 1.3 : 1.08);
    let rows = -1; for (let y = H - 1; y >= 0 && rows < 0; y--) { let k = 0; for (let x = c * cw; x < (c + 1) * cw; x++) if (A[y * W + x] > 0.5) k++; if (k > 0.02 * cw) rows = y; }
    top.push(+((rows + 1) / H).toFixed(3));
    let s = 0, cnt = 0; for (let y = Math.floor(rows / 3); y <= rows; y++) for (let x = c * cw; x < (c + 1) * cw; x++) { const i = y * W + x; if (A[i] > 0.6) { s += lum(lit[i * 3], lit[i * 3 + 1], lit[i * 3 + 2]); cnt++; } }
    const k = cnt ? want / (s / cnt) : 1;
    for (let y = 0; y < H; y++) for (let x = c * cw; x < (c + 1) * cw; x++) { const i = y * W + x; lit[i * 3] *= k; lit[i * 3 + 1] *= k; lit[i * 3 + 2] *= k; }
  }
  writeImage(f, { r: (_: any, i: number) => srgb(lit[i * 3]), g: (_: any, i: number) => srgb(lit[i * 3 + 1]), b: (_: any, i: number) => srgb(lit[i * 3 + 2]), a: (_: any, i: number) => (A[i] - 0.04) / 0.9 }, png('moss_tuft_c'));
  const ts = webp('moss_tuft_c', ['-q', '90', '-exact', '-alpha_q', '100']);
  lines.push(`tex/moss_tuft_c.webp ${(ts / 1024).toFixed(0)} KB (${W} x ${H}; tops ${top.join(' ')})`);
  const json = {
    tiles, tuft: { files: { c: 'moss_tuft_c.webp' }, width: W, height: H, cols: 8, rows: 1, cell_metres: [CELL, CELL], top, foot_v: 0.0, cells: ['hair-cap clump', 'hair-cap clump with spore capsules', 'dry hair-cap, short', 'dry hair-cap with old capsules', 'cushion, one dome', 'cushion, two small domes', 'feather moss, fronds rising', 'feather moss, low mat'], note: 'RGBA, straight alpha; colour carries the clump\'s own shade; the ground is at the bottom edge of each cell' },
    about: { c: 'sRGB colour; the shade between the shoots (sky seen from each point, from the height) is already in it', n: 'R,G normal x,y as n*0.5+0.5 (+Y up); B height, 0..1 over relief_mm', tuft: 'cards: one cell per clump, left to right', made: 'Daedala moss op (shoots modelled leaf by leaf) and bake op' },
  };
  return { json, lines };
}
