// Beyond the fence: a wood of Japanese cedars (sugi) and, behind it, hills (the borrowed scenery, shakkei).
// Hills: a height field of layered noise that rises with distance from the garden, read out on a polar grid (fine near, coarse
// far). Cedars: each a straight trunk with whorls of drooping boughs; plumes of foliage hang along every bough.
// About 12,300 cedar plumes (mean size about 1 m); the highest hill about 157 m; mean hill heights by distance in the checks.
//
//   npm run daedala -- test scenes/backdrop.ts
import { graph } from 'daedala';
import * as L from './layout.ts';

export function buildBackdrop(g: any) {
  return g.once('backdrop', () => {
    const G = L.GARDEN;
    // ranges (sharp-crested, mostly low with tall peaks) and spurs on them; level ground round the garden, foothills from
    // 40 m, the ranges beyond; the valley stays open ahead of the veranda (where the sun sets); well under the garden's own ground
    const grid = g.heightfield('hills_grid', { size: [720, 720], dx: 1.5, layers: { height: 0 } });
    const field = g.fieldwrangle('rise_from_the_garden', grid, {
      writes: ['height'], params: { ranges: 150, rangeSize: 260, spurs: 26, spurSize: 60, garden: [G.xmin, G.xmax, G.zmin, G.zmax + 4] }, seed: 4,
      code: ({ n, x, z, height, fbm, noise, smooth, lerp, params: p }) => {
        const [gx0, gx1, gz0, gz1] = p.garden;
        for (let i = 0; i < n; i++) {
          const X = x[i], Z = z[i];
          const ridge = 1 - Math.abs(fbm(X / p.rangeSize + 3.1, 0.5, Z / p.rangeSize + 1.7, 5, 0.5) * 1.6);
          const ranges = p.ranges * Math.max(0, 0.5 + fbm(X / p.rangeSize, 0, Z / p.rangeSize, 5, 0.5) * 1.3) ** 1.5 * (0.55 + 0.45 * ridge);
          const spurs = p.spurs * Math.max(0, 0.5 + fbm(X / p.spurSize + 9, 7, Z / p.spurSize + 9, 4, 0.55));
          const r = Math.hypot(X, Z + 0.6), rise = smooth(34, 150, r) * 0.55 + smooth(120, 330, r) * 0.6;
          let h = (ranges + spurs) * rise + smooth(26, 70, r) * 3.5;
          const ang = Math.atan2(X + 60, -Z);   // the gap lies a little left of straight ahead
          h *= lerp(0.38, 1, smooth(0.10, 0.5, Math.abs(ang)));
          h = 0.14 + h + 0.25 * (noise(X * 0.08, 0, Z * 0.08) - 0.5) * smooth(15, 30, r);
          const inside = Math.max(gx0 - X, X - gx1, gz0 - Z, Z - gz1);
          height[i] = h - 1.2 * (1 - smooth(0.4, 1.6, inside));
        }
      },
    });
    // read the hills out on a polar grid: 1 m rings by the fence, widening with distance (alternate rings offset half a sector)
    const hills = g.normal('hills', g.generate('polar_grid', [field], {
      params: { rings: 56, sectors: 120, inner: 15, outer: 350 },
      code: ({ input, params: p, detail }) => {
        const P = [], polys = [];
        for (let i = 0; i <= p.rings; i++) {
          const r = p.inner * (p.outer / p.inner) ** (i / p.rings);
          for (let j = 0; j < p.sectors; j++) { const a = 6.2832 * (j + 0.5 * (i % 2)) / p.sectors, x = Math.cos(a) * r, z = Math.sin(a) * r - 0.6; P.push(x, input(1).sample('height', x, z), z); }
        }
        const S = p.sectors;
        for (let i = 0; i < p.rings; i++) for (let j = 0; j < S; j++) {
          const a = i * S + j, b = i * S + (j + 1) % S, c = (i + 1) * S + j, d = (i + 1) * S + (j + 1) % S;
          if (i % 2) polys.push([a, d, c], [a, b, d]); else polys.push([a, b, c], [b, d, c]);   // counter-clockwise from above: normals up
        }
        // mean height by distance from the garden, for the checks
        const bands = [[15, 30], [30, 60], [60, 120], [120, 240], [240, 1e9]], sum = bands.map(() => [0, 0]);
        for (let i = 0; i < P.length; i += 3) { const r = Math.hypot(P[i], P[i + 2] + 0.6), k = bands.findIndex(([lo, hi]) => r >= lo && r < hi); if (k >= 0) { sum[k][0] += P[i + 1]; sum[k][1]++; } }
        detail.profile = Object.fromEntries(bands.map(([lo], k) => [`from${lo}`, sum[k][0] / Math.max(sum[k][1], 1)]));
        return { P, polys };
      },
    }));
    // where the cedars stand: a band 2.2 to 12 m outside the fence, behind and to both sides; taller further out
    const plan = g.generate('cedar_plan', [field], {
      params: { garden: G, count: 62 }, seed: 21,
      code: ({ input, params: p, randf, lerp }) => {
        const G = p.garden, out = []; let c = 0; const rnd = () => randf(c++ + 0.5);
        for (let t = 0; t < 6000 && out.length < p.count; t++) {
          const x = lerp(G.xmin - 12, G.xmax + 12, rnd()), z = lerp(G.zmin - 12, G.zmax + 4, rnd()), d = Math.max(G.xmin - x, x - G.xmax, G.zmin - z);
          if (d < 2.2 || d > 12 || out.some(q => (x - q[0]) ** 2 + (z - q[1]) ** 2 < 2.7 ** 2)) continue;
          const near = 1 - Math.min(1, (d - 2.2) / 8);
          out.push([x, z, lerp(9.5, 12.5, rnd()) + 3.5 * (1 - near) * rnd(), lerp(0.16, 0.24, rnd())]);
        }
        return { P: out.flatMap(([x, z]) => [x, input(1).sample('height', x, z) - 0.1, z]), attribs: { H: out.map(q => q[2]), r0: out.map(q => q[3]) } };
      },
    });
    // one cedar: the trunk (a polyline), then whorl after whorl of boughs, each carrying three hanging plumes (loose points, spray = 1)
    const grown = g.generate('grow_cedars', [plan], {
      params: { whorlSpacing: 0.62, spread: 0.2 }, seed: 21,
      code: ({ input, params: p, randf, lerp, clamp }) => {
        const pl = input(1), HH = pl.attr('H'), R0 = pl.attr('r0');
        const unit = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return v.map(x => x / l); };
        const P = [], pscale = [], path = [], height = [], spray = [], axis = [], N = [], hull = [], size = [], variant = [], depth = [], tint = [], polys = [];
        const add = (q, a) => { P.push(...q); pscale.push(a.pscale ?? 0); path.push(a.path); height.push(a.height); spray.push(a.spray ?? 0); axis.push(...(a.axis ?? [0, 0, 0])); N.push(...(a.N ?? [0, 1, 0])); hull.push(...(a.hull ?? [0, 1, 0])); size.push(a.size ?? 0); variant.push(a.variant ?? 0); depth.push(a.depth ?? 0); tint.push(a.tint ?? 0); return pscale.length - 1; };
        for (let s = 0; s < pl.n; s++) {
          const H = HH[s], r0 = R0[s], base = [pl.P[s * 3], pl.P[s * 3 + 1], pl.P[s * 3 + 2]], r = k => randf(s * 1009 + k);
          const lean = [(r(1) - 0.5) * H * 0.05, 0, (r(2) - 0.5) * H * 0.05], pts = [];
          for (let i = 0; i <= 9; i++) { const u = i / 9; pts.push(add([base[0] + lean[0] * u * u, base[1] + H * u, base[2] + lean[2] * u * u], { pscale: r0 * (1 - 0.93 * u), path: H * u * 0.45, height: H * u })); }
          polys.push(pts);
          const clear = H * lerp(0.16, 0.30, r(3)), whorls = Math.floor((H - clear) / p.whorlSpacing);   // bare trunk below the crown
          for (let w = 0; w < whorls; w++) {
            const h = clear + (H - clear) * (w + r(10 + w)) / whorls, t = (h - clear) / (H - clear);
            const Lb = H * p.spread * (1 - 0.86 * t) * lerp(0.75, 1.12, r(100 + w));   // long boughs low down, short at the tip: a spire
            const nb = 4 + (r(200 + w) < 0.5 ? 1 : 0), f = (h / H) ** 2, c0 = [base[0] + lean[0] * f, base[1] + h, base[2] + lean[2] * f];
            for (let b = 0; b < nb; b++) {
              const a = 6.2832 * (b + r(300 + w * 11 + b) * 0.6) / nb + w * 1.3, out = [Math.cos(a), 0, Math.sin(a)];
              for (let k = 0; k < 3; k++) {
                const u = (k + 1) / 3, r1 = r(1000 + (w * 8 + b) * 10 + k), r2 = r(1000 + (w * 8 + b) * 10 + k + 5);
                const c = [c0[0] + out[0] * Lb * u, c0[1] + Lb * (0.14 * u - 0.42 * u * u), c0[2] + out[2] * Lb * u];   // boughs sweep down, tips lift a little
                const ax = unit([out[0] * 0.9 + (r1 - 0.5) * 0.5, -0.3 - 0.45 * u, out[2] * 0.9 + (r2 - 0.5) * 0.5]);
                let nr = unit([out[0] * 0.35 + (r2 - 0.5) * 0.7, 1, out[2] * 0.35 + (r1 - 0.5) * 0.7]);
                const dd = nr[0] * ax[0] + nr[1] * ax[1] + nr[2] * ax[2]; nr = unit(nr.map((v, q) => v - ax[q] * dd));
                const sz = clamp(Lb * lerp(0.6, 0.9, r1), 0.6, 2.0);
                add(c.map((v, q) => v - ax[q] * sz * 0.4), { spray: 1, axis: ax, N: nr, hull: unit([out[0], 0.7, out[2]]), size: sz, variant: Math.floor(r2 * 4), path: h * 0.45 + Lb * u * 1.5, height: c[1] - base[1], depth: lerp(0.52, 0.2, u), tint: r1 });
              }
            }
          }
        }
        const f3 = d => ({ type: 'f32x3', data: d });
        return { P, polys, closed: false, attribs: { pscale, path, height, spray, axis: f3(axis), N: f3(N), hull: f3(hull), size, variant, depth, tint } };
      },
    });
    const trunks = g.sweep('trunk_tubes', g.blast('trunks', grown, { select: 'spray > 0.5', class: 'point' }), { divisions: 7, caps: false, seam: true });
    const plumes = g.blast('plumes', grown, { select: 'spray > 0.5', class: 'point', keep: true });
    return { field, hills, plan, trunks, plumes };
  });
}

export default graph('garden-backdrop', g => {
  const { field, hills, plan, trunks, plumes } = buildBackdrop(g);
  g.output(hills, trunks, plumes);
  g.assert('cedar_count', plan, { expect: 'points == 62', values: ['points'] });
  // about 12,300 plumes, from the random whorl counts and bough numbers
  g.assert('plumes_count', plumes, { expect: ['points > 11000', 'points < 13000'], values: ['points', 'point.size.mean'] });
  // the hills rise with distance: mean heights about 0 m 15-30 m out, 2 (30-60), 12 (60-120), 45 (120-240) and 85 m
  // beyond, the highest 100-220 m; any seed of the noise lands within these ranges
  g.assert('hills_shape', hills, { expect: ['bbox.max.y > 100', 'bbox.max.y < 220', 'point.P.min.y > -2', 'within(detail.profile.from15, -0.3, 0.3)',
    'within(detail.profile.from30, 1, 4)', 'within(detail.profile.from60, 8, 20)', 'within(detail.profile.from120, 30, 60)', 'within(detail.profile.from240, 60, 110)', 'point.N.min.y > 0'], values: ['bbox.max.y', 'detail.profile', 'point.N.min.y'] });
  g.assert('garden_kept_below', field, { expect: 'fields.terrain.layers.height.min < -0.5', values: ['fields.terrain.layers.height'] });
});
