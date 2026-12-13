// The garden's clipped azalea domes (karikomi): each a lumpy dome set into the ground, its surface covered with small leafy
// shoots that point up and out, the way a sheared satsuki azalea looks close up.
//
// About 15,000 leafy shoots: the count comes from the domes' area at 280 a square metre.
//
//   npm run daedala -- test scenes/shrubs.ts
import { graph } from 'daedala';
import * as L from './layout.ts';
import { buildTerrain } from './terrain.ts';

// shoots per square metre of dome surface, and the total that makes (an ellipsoid's area, Thomsen's formula)
const DENSITY = 280;
const area = (a: number, b: number, c: number) => { const p = 1.6075; return 4 * Math.PI * (((a * b) ** p + (a * c) ** p + (b * c) ** p) / 3) ** (1 / p); };

export function buildShrubs(g: any) {
  return g.once('shrubs', () => {
    const { terrain } = buildTerrain(g);
    const plan = g.points('dome_plan', { positions: L.AZALEAS.map(([x, z]) => [x, 0, z]), attribs: { r: L.AZALEAS.map(a => a[2]), h: L.AZALEAS.map(a => a[3]), seed: L.AZALEAS.map((_, i) => i) } });
    // a dome is a ball squashed to the shrub's height, its middle at ground level, turned at random
    const placed = g.wrangle('dome_sizes', [plan, terrain], {
      reads: ['P', 'r', 'h'], writes: { P: 'f32x3', scale: 'f32x3', orient: 'f32x4' },
      code: ({ n, P, r, h, scale, orient, input, randf, quat }) => {
        for (let i = 0; i < n; i++) {
          P[i * 3 + 1] = input(1).sample('height', P[i * 3], P[i * 3 + 2]) - 0.03;
          scale[i * 3] = r[i]; scale[i * 3 + 1] = h[i]; scale[i * 3 + 2] = r[i] * (0.85 + 0.15 * randf(i + 3));
          orient.set(quat.axis(0, 1, 0, randf(i + 1) * 6.2832), i * 4);
        }
      },
    });
    const domes = g.copytopoints('domes', [g.sphere('unit_ball', { radius: 1, rows: 16, cols: 32 }), placed], { align: 'orient' });
    // the sheared surface is never a perfect dome: soft lumps
    const lumpy = g.wrangle('sheared_lumps', [domes, placed], {
      reads: ['P', 'seed', 'r'], writes: { P: 'f32x3' },
      code: ({ n, P, seed, r, input, noise }) => {
        const c = input(1);
        for (let i = 0; i < n; i++) {
          const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
          let k = 0, bd = Infinity; for (let j = 0; j < c.n; j++) { const d = Math.hypot(x - c.P[j * 3], y - c.P[j * 3 + 1], z - c.P[j * 3 + 2]); if (d < bd) { bd = d; k = j; } }
          const dx = x - c.P[k * 3], dy = y - c.P[k * 3 + 1], dz = z - c.P[k * 3 + 2], l = Math.hypot(dx, dy, dz) || 1;
          const push = ((noise(x * 2.6 + seed[i] * 9.1, y * 2.6 + seed[i] * 9.1, z * 2.6 + seed[i] * 9.1) - 0.5) * 0.14 + (noise(x * 6.5 + 3, y * 6.5 + 3, z * 6.5 + 3) - 0.5) * 0.04) * r[i];
          P[i * 3] += dx / l * push; P[i * 3 + 1] += dy / l * push; P[i * 3 + 2] += dz / l * push;
        }
      },
    });
    const body = g.normal('dome_bodies', lumpy);
    const count = Math.round(L.AZALEAS.reduce((t, [, , r, h]) => t + area(r, h, r * 0.93), 0) * DENSITY);
    const spots = g.scatter('shoot_positions', body, { count, seed: 2 });
    // one leafy shoot per point: it leaves the dome pointing up and out; none under the ground
    const shoots = g.wrangle('leafy_shoots', [spots, terrain], {
      reads: ['P', 'N'], writes: { P: 'f32x3', axis: 'f32x3', N: 'f32x3', hull: 'f32x3', size: 'f32', variant: 'f32', tint: 'f32', height: 'f32', path: 'f32', depth: 'f32', keep: 'f32' },
      params: { tilt: 0.9, sizeMin: 0.11, sizeMax: 0.16 },
      code: ({ n, P, N, axis, hull, size, variant, tint, height, path, depth, keep, input, randf, lerp, smooth, params: p }) => {
        const unit = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return v.map(x => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
        for (let i = 0; i < n; i++) {
          const nn = unit([N[i * 3], N[i * 3 + 1], N[i * 3 + 2]]), a = randf(i + 1) * 6.2832;
          const t1 = unit(cross(nn, Math.abs(nn[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0])), t2 = cross(nn, t1), tang = [0, 1, 2].map(c => t1[c] * Math.cos(a) + t2[c] * Math.sin(a));
          const ax = unit([0, 1, 2].map(c => tang[c] * lerp(0.35, 0.9, randf(i + 2)) + nn[c] * lerp(0.5, 0.9, randf(i + 3)) + (c === 1 ? 0.25 : 0)));
          let nr = unit([0, 1, 2].map(c => nn[c] - tang[c] * 0.4 + (randf(i + 4 + c) - 0.5) * p.tilt));
          const d = nr[0] * ax[0] + nr[1] * ax[1] + nr[2] * ax[2]; nr = unit(nr.map((v, c) => v - ax[c] * d));
          axis.set(ax, i * 3); N.set(nr, i * 3); hull.set(nn, i * 3);
          size[i] = lerp(p.sizeMin, p.sizeMax, randf(i + 7)); variant[i] = Math.floor(randf(i + 8) * 4); tint[i] = randf(i + 9);
          const ground = input(1).sample('height', P[i * 3], P[i * 3 + 2]);
          height[i] = P[i * 3 + 1] - ground; path[i] = 0.6 + height[i] * 0.8; keep[i] = height[i] < 0.01 ? 0 : 1;
          depth[i] = lerp(0.42, 0.2, smooth(0, 0.35, height[i])) + 0.1 * (1 - nn[1]) * 0.5;   // darker low down and underneath
          P[i * 3] -= nn[0] * 0.025; P[i * 3 + 1] -= nn[1] * 0.025; P[i * 3 + 2] -= nn[2] * 0.025;
        }
      },
    });
    return { body, shoots: g.blast('shoots', shoots, { select: 'keep < 0.5', class: 'point' }) };
  });
}

export default graph('garden-shrubs', g => {
  const { body, shoots } = buildShrubs(g);
  g.output(body, shoots);
  g.assert('domes_closed', body, { expect: 'mesh.openEdges == 0', values: ['prims'] });
  g.assert('shoots_above_ground', shoots, { expect: ['points > 10000', 'point.height.min >= 0.01'], values: ['points'] });
});
