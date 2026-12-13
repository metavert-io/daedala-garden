// Japanese garden — the moss as a surface. Daedala's moss (the moss op, baked by the bake op): three tiles made of thousands of
// modelled shoots (hair-cap, cushion, feather) and a strip of clumps seen from the side. Here: a map of where each kind grows,
// worked out once when the page loads (shade, damp, footfall, slow noise); the ground's moss built from the tiles, kind by kind,
// with a raised ragged lip and a shadow wherever it meets earth, gravel, water or stone; and the moss on the stones.
// terrain.js and stones.js ask here for colour, relief and edges; moss.js stands the tufts up.
import * as THREE from 'three/webgpu';
import { float, int, vec2, vec3, texture, positionWorld, normalWorld, cameraPosition, attribute, varying, mix, smoothstep, max, min, dot, length, dFdx, dFdy } from 'three/tsl';
import { season } from './env.js';

/** Filled in by setupMoss(); `ready` stays false when the moss has not been baked or is switched off (?off=moss). */
export const mossLook = { ready: false };
const FR = 512;                                                       // the map's cells across the whole ground (8 cm each)
const KINDS = ['hair', 'cushion', 'feather'];

export async function loadMoss(dir) {
  let meta; try { const r = await fetch(dir + 'moss.json'); if (!r.ok) return null; meta = await r.json(); } catch { return null; }
  if (!meta.tuft || KINDS.some(k => !meta.tiles?.[k])) return null;
  try {
    const loader = new THREE.TextureLoader(), L = Math.max(...KINDS.map(k => meta.tiles[k].pixels));
    // The ground's material is already at WebGPU's limit of sixteen textures (and the old painted moss took two of them), so the
    // three kinds travel as the six layers of one texture: colour, colour, colour, then normal + height three times. Each picture
    // is drawn to a canvas at the largest tile's size and its bytes copied in. Colour is stored as the square root of the linear
    // value (the layers share one plain format); the shader squares it.
    const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(L, L) : Object.assign(document.createElement('canvas'), { width: L, height: L }), ctx = cv.getContext('2d', { willReadFrequently: true });
    const root = Uint8Array.from({ length: 256 }, (_, b) => { const x = b / 255; return Math.round(Math.sqrt(x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4) * 255); });
    const data = new Uint8Array(L * L * 4 * KINDS.length * 2);
    const imgs = await Promise.all([...KINDS.map(k => loader.loadAsync(dir + meta.tiles[k].files.c)), ...KINDS.map(k => loader.loadAsync(dir + meta.tiles[k].files.n))]);
    imgs.forEach((t, i) => {
      ctx.setTransform(1, 0, 0, -1, 0, L); ctx.clearRect(0, 0, L, L); ctx.drawImage(t.image, 0, 0, L, L); t.dispose();      // (row 0 = the bottom of the picture)
      const px = ctx.getImageData(0, 0, L, L).data, o = i * L * L * 4;
      if (i < KINDS.length) for (let k = 0; k < px.length; k++) data[o + k] = root[px[k]]; else data.set(px, o);
    });
    const layers = new THREE.DataArrayTexture(data, L, L, KINDS.length * 2); layers.format = THREE.RGBAFormat; layers.type = THREE.UnsignedByteType; layers.colorSpace = THREE.NoColorSpace;
    layers.wrapS = layers.wrapT = THREE.RepeatWrapping; layers.magFilter = THREE.LinearFilter; layers.minFilter = THREE.LinearMipmapLinearFilter; layers.generateMipmaps = true; layers.anisotropy = 8; layers.needsUpdate = true;
    const tc = await loader.loadAsync(dir + meta.tuft.files.c);
    tc.colorSpace = THREE.SRGBColorSpace; tc.wrapS = tc.wrapT = THREE.ClampToEdgeWrapping; tc.anisotropy = 4; tc.needsUpdate = true;
    const tiles = Object.fromEntries(KINDS.map((k, i) => [k, { layer: i, size: meta.tiles[k].tile_metres[0], relief: meta.tiles[k].relief_mm / 1000 }]));
    return { meta, layers, tiles, tuft: { c: tc, ...meta.tuft } };
  } catch (e) { console.warn('moss', e); return null; }
}

// ---------------------------------------------------------------- where each kind grows (CPU, once)
const hash2 = (x, y, s) => { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const vnoise = (x, y, s) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s); return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v; };
const fbm = (x, y, s) => 0.5 * vnoise(x, y, s) + 0.3 * vnoise(x * 2.1 + 5.2, y * 2.1 + 1.3, s + 1) + 0.2 * vnoise(x * 4.3 + 9.1, y * 4.3 + 7.7, s + 2);      // 0..1, about 0.5
const sst = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const blur = (src, n, r) => {                                         // box blur, r cells each way
  const tmp = new Float32Array(n * n), out = new Float32Array(n * n), k = 1 / (2 * r + 1);
  for (let j = 0; j < n; j++) { let s = 0; for (let i = -r; i <= r; i++) s += src[j * n + Math.min(Math.max(i, 0), n - 1)];
    for (let i = 0; i < n; i++) { tmp[j * n + i] = s * k; s += src[j * n + Math.min(i + r + 1, n - 1)] - src[j * n + Math.max(i - r, 0)]; } }
  for (let i = 0; i < n; i++) { let s = 0; for (let j = -r; j <= r; j++) s += tmp[Math.min(Math.max(j, 0), n - 1) * n + i];
    for (let j = 0; j < n; j++) { out[j * n + i] = s * k; s += tmp[Math.min(j + r + 1, n - 1) * n + i] - tmp[Math.max(j - r, 0) * n + i]; } }
  return out;
};

/** tex: loadMoss()'s result. src: { meta (garden.json), masks, ao, stream, h16, stones (the stones pack) } */
export function setupMoss(tex, src) {
  if (!tex) return;
  const T = src.meta.terrain, W = T.size, N = T.res, MR = T.mask_res ?? T.res, hS = (T.hmax - T.hmin) / 65535, n2 = FR * FR, C = W / FR;
  const masks = src.masks, AR = src.meta.ground_ao?.res ?? 0, ao = AR ? src.ao : null, sm = src.meta.stream?.map, strm = sm ? src.stream : null;
  const at = (arr, res, stride, ch, i, j) => arr[stride * (Math.min((j * res / FR) | 0, res - 1) * res + Math.min((i * res / FR) | 0, res - 1)) + ch];      // the nearest cell of another grid
  const hgt = new Float32Array(n2), court = new Float32Array(n2), beach = new Float32Array(n2), path = new Float32Array(n2), shore = new Float32Array(n2), open = new Float32Array(n2),
    wet = new Float32Array(n2), deep = new Float32Array(n2), stone = new Float32Array(n2);
  for (let j = 0; j < FR; j++) for (let i = 0; i < FR; i++) {
    const k = j * FR + i, x = (i + 0.5) * C - W / 2, z = (j + 0.5) * C - W / 2;
    hgt[k] = at(src.h16, N, 1, 0, i, j) * hS + T.hmin;
    court[k] = at(masks, MR, 4, 0, i, j) / 255; beach[k] = at(masks, MR, 4, 1, i, j) / 255; path[k] = at(masks, MR, 4, 2, i, j) / 255; shore[k] = (at(masks, MR, 4, 3, i, j) / 255 - 0.5) * 8;
    open[k] = ao ? at(ao, AR, 1, 0, i, j) / 255 : 1;
    if (strm) { const a = Math.floor((x - sm.x0) / sm.cell), b = Math.floor((z - sm.z0) / sm.cell); if (a >= 0 && b >= 0 && a < sm.w && b < sm.h) { deep[k] = strm[2 * (b * sm.w + a)] / 255; wet[k] = strm[2 * (b * sm.w + a) + 1] / 255; } }
  }
  // the stones' feet: every point of a stone within a hand of the ground marks its cell
  const SP = src.stones?.P;
  if (SP) for (let v = 0; v < SP.length; v += 3) {
    const i = Math.floor((SP[v] + W / 2) / C), j = Math.floor((SP[v + 2] + W / 2) / C); if (i < 0 || j < 0 || i >= FR || j >= FR) continue;
    const d = SP[v + 1] - hgt[j * FR + i]; if (d > -0.06 && d < 0.3) stone[j * FR + i] = 1;
  }
  const hollowOf = blur(hgt, FR, 6), nearPath = blur(path.map((p, k) => Math.max(p, 0.7 * court[k], 0.5 * beach[k])), FR, 4), nearStone = blur(stone, FR, 2), shadeWide = blur(open, FR, 3);
  const f1 = new Uint8Array(n2 * 4), f2 = new Uint8Array(n2 * 4), cover = new Float32Array(n2);
  const CT = src.meta.layout?.court;
  for (let j = 0; j < FR; j++) for (let i = 0; i < FR; i++) {
    const k = j * FR + i, x = (i + 0.5) * C - W / 2, z = (j + 0.5) * C - W / 2;
    const shade = 1 - shadeWide[k], pond = shore[k] > 0 ? sst(1.5, 0.1, shore[k]) : 1, hollow = Math.min(Math.max((hollowOf[k] - hgt[k]) * 14, 0), 1);
    const damp = Math.min(1, 0.8 * pond + 1.2 * wet[k] + 0.45 * hollow + 0.3 * shade);
    const wear = Math.min(1, nearPath[k] * 2.4) * (1 - path[k]);
    const island = CT && x > CT.xmin - 0.3 && x < CT.xmax + 0.3 && z > CT.zmin - 0.3 && z < CT.zmax + 0.3 ? 1 : 0;      // the mossy swellings in the gravel court
    const nA = fbm(x * 0.42, z * 0.42, 11), nB = fbm(x * 0.7 + 31, z * 0.7 + 7, 23), nC = fbm(x * 0.27 + 3, z * 0.27 + 19, 37), nD = fbm(x * 1.9, z * 1.9, 51);
    // cushions: colonies in the shade and on the court's islands, never where it is wet or walked on
    const wC = sst(0.42, 0.54, 0.62 * nA + 0.40 * shade + 0.30 * island + 0.08 * nD - 0.45 * damp - 0.6 * wear);
    // feather moss: the damp places, by the water, at the feet of stones
    const wF = sst(0.40, 0.60, 0.70 * damp + 0.50 * nB + 0.45 * Math.min(1, nearStone[k] * 2.5) - 0.25 * wear) * (1 - 0.85 * wC);
    // dry and thin: beside the paths, and here and there where the sun bakes it
    const wD = Math.min(1, sst(0.25, 0.8, wear) + sst(0.60, 0.78, nC) * (1 - shade) * (1 - damp) * 0.9 + sst(0.74, 0.86, nD) * 0.35 * (1 - damp));
    const land = sst(0.03, 0.10, shore[k]) * (1 - sst(0.02, 0.14, deep[k]));
    cover[k] = (1 - court[k]) * (1 - beach[k]) * (1 - path[k]) * land;
    const tone = Math.min(1, Math.max(0, 0.5 + 0.9 * (fbm(x * 0.55 + 77, z * 0.55 + 13, 71) - 0.5) + 0.28 * (0.5 - damp) + 0.12 * (0.5 - shade)));      // dark and wet .. light
    const warm = Math.min(1, Math.max(0, 0.5 + 1.1 * (fbm(x * 0.19 + 5, z * 0.19 + 41, 89) - 0.5) + 0.25 * (0.4 - shade)));                     // blue-green .. yellow-green
    f1[4 * k] = wC * 255; f1[4 * k + 1] = wF * 255; f1[4 * k + 2] = wD * 255;
    f2[4 * k] = tone * 255; f2[4 * k + 1] = warm * 255; f2[4 * k + 3] = open[k] * 255;                                             // (alpha: how open to the sky: shade, and where snow lies)
  }
  // edges: where moss stops, and round the feet of stones, it grows thicker and the tufts crowd
  const coverSoft = blur(cover, FR, 1);
  for (let k = 0; k < n2; k++) {
    const rim = Math.min(1, Math.max(0, 1 - Math.abs(coverSoft[k] - 0.5) * 2.6)), ring = Math.min(1, nearStone[k] * 3.2) * (1 - stone[k] * 0.5);
    f1[4 * k + 3] = cover[k] * 255; f2[4 * k + 2] = Math.max(rim, ring * cover[k]) * 255;
  }
  const mk = d => { const t = new THREE.DataTexture(d, FR, FR, THREE.RGBAFormat, THREE.UnsignedByteType); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
  const F1 = mk(f1), F2 = mk(f2), tiles = tex.tiles;
  const colourOf = (k, uv) => { const c = texture(tex.layers, uv).depth(int(tiles[k].layer)).rgb; return c.mul(c); };       // one kind's tile: its colour
  const dataOf = (k, uv) => texture(tex.layers, uv).depth(int(KINDS.length + tiles[k].layer));                              // and its normal x, y and height
  const cell = (x, z) => Math.min(Math.max(Math.floor((z + W / 2) / C), 0), FR - 1) * FR + Math.min(Math.max(Math.floor((x + W / 2) / C), 0), FR - 1);
  const heightAt = (x, z) => {                                          // the ground's height, as terrain.js reads it
    const fx = Math.min(Math.max((x / W + 0.5) * N - 0.5, 0), N - 1.001), fz = Math.min(Math.max((z / W + 0.5) * N - 0.5, 0), N - 1.001), i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, k = j * N + i, H = src.h16;
    return ((H[k] * (1 - tx) + H[k + 1] * tx) * (1 - tz) + (H[k + N] * (1 - tx) + H[k + N + 1] * tx) * tz) * hS + T.hmin;
  };
  const fuv = p => p.xz.div(W).add(0.5);
  // a tile laid at an angle, so its rows never line up with the garden's; and a slope read from it turned back
  const turn = (p, deg, size) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c))).div(size); };
  const unturn = (d, deg) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return vec2(d.x.mul(c).add(d.y.mul(s)), d.y.mul(c).sub(d.x.mul(s))); };
  const tint = f => mix(0.78, 1.20, f.r).mul(mix(vec3(0.90, 1.0, 0.92), vec3(1.22, 1.08, 0.78), f.g));      // the slow drifts: dark and damp to light, blue-green to yellow-green
  const straw = c => mix(c, vec3(1.5, 1.3, 0.62).mul(dot(c, vec3(0.3, 0.55, 0.15))), 0.72);                 // the same moss dried out
  // Where moss stops. cv: how much moss the masks allow here (0..1); the edge is drawn where that falls to a half, pushed in and
  // out by clumps a hand across (the cushion tile's domes, borrowed) and, for the ground, by the height of the very shoots.
  const clumpAt = xz => dataOf('cushion', turn(xz, 71, 0.31)).b;
  const cvOf = (cover, dry) => smoothstep(0.28, 0.72, cover).mul(float(1).sub(dry.mul(0.62)));
  const edgeOf = (cv, clump, fine) => cv.add(clump.sub(0.5).mul(0.5)).add(fine).sub(0.5);

  Object.assign(mossLook, { ready: true, tex, F1, F2, W, fuv, tint, straw, clumpAt, cvOf, edgeOf, stones: src.stones ?? null, heightAt, coverAt: (x, z) => cover[cell(x, z)], field: { f1, f2, FR, cell },

    /** The ground's moss, for terrain.js: built once, the same nodes serve colour, normal and roughness. g: { maskTex, wuv, streamWet }.
     *  The map reaches the ground's shader through its vertices (see attach): a texture would be one too many. */
    ground(g) {
      const wp = positionWorld, f1n = varying(attribute('aMossA', 'vec4')), f2n = varying(attribute('aMossB', 'vec4')), m = texture(g.maskTex, g.wuv(wp));
      const A = { hair: 27, cushion: -19, feather: 63 }, U = Object.fromEntries(KINDS.map(k => [k, turn(wp.xz, A[k], tiles[k].size)]));
      const cs = Object.fromEntries(KINDS.map(k => [k, colourOf(k, U[k])])), ns = Object.fromEntries(KINDS.map(k => [k, dataOf(k, U[k])]));
      // each kind claims the ground by how much of it grows here plus how tall it stands at this very spot: the kinds meet tuft against tuft
      const wC = f1n.r, wF = f1n.g, wH = float(1).sub(wC).sub(wF).max(0.0);
      const aH = wH.add(ns.hair.b.mul(0.5)), aC = wC.add(ns.cushion.b.mul(0.5)), aF = wF.add(ns.feather.b.mul(0.5)), top = max(aH, max(aC, aF)).sub(0.12);
      const bH = aH.sub(top).max(0.0), bC = aC.sub(top).max(0.0), bF = aF.sub(top).max(0.0), inv = float(1).div(bH.add(bC).add(bF));
      const kH = bH.mul(inv), kC = bC.mul(inv), kF = bF.mul(inv);
      const dry = f1n.b;
      const base = cs.hair.mul(kH).add(cs.cushion.mul(kC)).add(cs.feather.mul(kF));
      const hgt = ns.hair.b.mul(kH).add(ns.cushion.b.mul(kC)).add(ns.feather.b.mul(kF));                    // 0..1 up the moss
      // near the camera real tufts stand on this ground: what shows between them is the floor of the moss, in their shade
      const floor = mix(0.6, 1.0, smoothstep(1.6, 5.0, length(wp.sub(cameraPosition))));
      const colour = mix(base, straw(base), dry.mul(mix(0.35, 0.9, hgt)).mul(float(1).sub(kC.mul(0.6)))).mul(tint(f2n)).mul(season.moss).mul(mix(floor, 1.0, kC.mul(0.7)));
      const sl = k => unturn(ns[k].rg.mul(2).sub(1), A[k]);
      const slope = sl('hair').mul(kH.mul(0.5)).add(sl('cushion').mul(kC.mul(1.5))).add(sl('feather').mul(kF.mul(0.6)));      // the cushions stand proud
      // where the moss stops: its own height decides, tuft by tuft, so the edge is ragged; a little short of the water, and of the stream
      const w = float(1).sub(m.r).mul(float(1).sub(m.g)).mul(float(1).sub(m.b)), shore = m.a.sub(0.5).mul(8.0);
      const free = g.streamWet ? float(1).sub(smoothstep(0.02, 0.14, g.streamWet(wp).x)) : float(1);
      const cv = cvOf(w.mul(smoothstep(0.0, 0.08, shore)).mul(free), dry);
      const e = edgeOf(cv, clumpAt(wp.xz), hgt.sub(0.5).mul(0.22)), on = smoothstep(-0.035, 0.035, e);
      return {
        colour, rough: mix(0.97, 1.9, season.wet),                                                          // (rain makes the ground 0.4 times as rough: moss soaks it up and stays matt)
        slope: vec2(slope.x, slope.y.negate()),                                                             // (terrain.js adds x and -y to the normal)
        /** Gives the ground's mesh the map of the moss at each of its points. */
        attach(geo) {
          const P = geo.attributes.position.array, n = P.length / 3, a = new Uint8Array(n * 4), b = new Uint8Array(n * 4);
          for (let v = 0; v < n; v++) {
            const fx = Math.min(Math.max((P[3 * v] + W / 2) / C - 0.5, 0), FR - 1.001), fz = Math.min(Math.max((P[3 * v + 2] + W / 2) / C - 0.5, 0), FR - 1.001), i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, k = 4 * (j * FR + i);
            for (let ch = 0; ch < 4; ch++) {
              a[4 * v + ch] = (f1[k + ch] * (1 - tx) + f1[k + 4 + ch] * tx) * (1 - tz) + (f1[k + 4 * FR + ch] * (1 - tx) + f1[k + 4 * FR + 4 + ch] * tx) * tz;
              b[4 * v + ch] = (f2[k + ch] * (1 - tx) + f2[k + 4 + ch] * tx) * (1 - tz) + (f2[k + 4 * FR + ch] * (1 - tx) + f2[k + 4 * FR + 4 + ch] * tx) * tz;
            }
          }
          geo.setAttribute('aMossA', new THREE.BufferAttribute(a, 4, true)); geo.setAttribute('aMossB', new THREE.BufferAttribute(b, 4, true));
        },
        /** c: the ground's colour with moss blended in softly by the masks; moss: the moss colour that went in; earth: what lies under it */
        lip(c, moss, earth) {
          const rest = c.sub(moss.mul(w)).div(max(float(1).sub(w), 0.03)).max(0.0);                         // the ground here without its moss (c = moss * w + the rest * (1 - w), as the lines above it mix it)
          const under = mix(earth.mul(0.8), rest, smoothstep(0.03, 0.14, float(1).sub(w)));
          const foot = mix(0.5, 1.0, smoothstep(0.0, 0.3, e.negate()));                                   // the shadow under the lip
          const rim = mix(0.66, 1.0, smoothstep(0.0, 0.16, e));                                             // and the moss's own edge, thin and dark where it curls under
          return mix(under.mul(foot), moss.mul(rim), on);
        },
        /** added to the ground's normal: the lip faces outward all the way round */
        lipNormal() {
          const px = dFdx(wp.xz), py = dFdy(wp.xz), ex = dFdx(cv), ey = dFdy(cv), det = px.x.mul(py.y).sub(px.y.mul(py.x));
          const gr = vec2(ex.mul(py.y).sub(ey.mul(px.y)), ey.mul(px.x).sub(ex.mul(py.x))).div(max(det.abs(), 1e-9).mul(det.sign()));      // which way the moss thickens, per metre
          const band = on.mul(float(1).sub(smoothstep(0.0, 0.4, e)));
          const t = gr.mul(-0.05), l = length(t);
          return vec3(t.x, 0, t.y).mul(min(l, 0.9).div(max(l, 1e-5))).mul(band);
        },
      };
    },

    /** Per stone vertex: how far the ground's moss climbs its foot (0..1). */
    stoneFoot(pack) {
      const P = pack.P, out = new Float32Array(P.length / 3);
      for (let v = 0, k = 0; v < P.length; v += 3, k++) {
        const x = P[v], z = P[v + 2], d = P[v + 1] - heightAt(x, z), c = Math.max(cover[cell(x, z)], cover[cell(x + 0.1, z)], cover[cell(x - 0.1, z)], cover[cell(x, z + 0.1)], cover[cell(x, z - 0.1)]);
        out[k] = sst(0.13, 0.0, d) * c * (0.45 + 0.75 * fbm(x * 2.3, z * 2.3, 97));
      }
      return out;
    },

    /** The moss on a stone, for stones.js. aux: the stone's (moss, height up the stone). Returns how much to mix in and what. */
    stone(aux) {
      const p = positionWorld, foot = varying(attribute('aMossFoot', 'float')), t = tiles.feather;
      // seen from above on the tops, from the side on the steep faces
      const upw = smoothstep(0.35, 0.62, normalWorld.y), uT = turn(p.xz, 40, t.size * 0.9), uS = vec2(p.x.add(p.z).mul(0.7071), p.y).div(t.size * 0.9);
      const c = mix(colourOf('feather', uS), colourOf('feather', uT), upw), n = mix(dataOf('feather', uS), dataOf('feather', uT), upw);
      const grow = max(aux.x.mul(1.3), foot);
      const e = grow.add(n.b.sub(0.5).mul(0.62)).sub(0.5), on = smoothstep(-0.045, 0.045, e);
      const shade = smoothstep(-0.26, -0.02, e).mul(float(1).sub(on));                                       // the stone just outside the moss lies in its shadow
      const m = max(on, shade.mul(0.6));
      const col = c.mul(mix(0.62, 1.12, smoothstep(0.0, 0.3, e))).mul(vec3(0.92, 1.0, 0.9)).mul(season.moss);
      return { m, moss: mix(vec3(0.016, 0.017, 0.012), col, on.div(max(m, 1e-3))), on };
    },
  });
}
