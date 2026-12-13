// How much of the sky each part of the garden sees (Daedala's occlusion op): the ground under stones, trees and shrubs, the
// creases of the stones, the inside of the trees' crowns: rays against the same meshes the page draws. Leaf cards are given as quads that let part of the sky through.
import * as L from './layout.ts';
import { buildTerrain } from './terrain.ts';
import { buildStones } from './rocks.ts';
import { buildTrees } from './trees.ts';
import { buildShrubs } from './shrubs.ts';
import { buildBamboo } from './bamboo.ts';

// the leaf sprays as the quads the page draws them as (near enough): a card from the stem point along its axis
const cardsOf = (g: any, name: string, sprays: any, aspect = 0.8) => g.generate(`${name}_cards`, [sprays], {
  params: { aspect },
  code: ({ input, params }) => {
    const s = input(1), n = s.n, P = s.P, A = s.attr('axis'), N = s.attr('N'), size = s.attr('size'), out: number[] = [], polys: number[][] = [];
    for (let i = 0; i < n; i++) {
      const ax = A[i * 3], ay = A[i * 3 + 1], az = A[i * 3 + 2], nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2];
      let sx = ay * nz - az * ny, sy = az * nx - ax * nz, sz = ax * ny - ay * nx; const sl = Math.hypot(sx, sy, sz) || 1;
      const L0 = size[i], w = L0 * params.aspect * 0.5; sx = sx / sl * w; sy = sy / sl * w; sz = sz / sl * w;
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], k = out.length / 3;
      out.push(x - sx, y - sy, z - sz, x + sx, y + sy, z + sz, x + sx + ax * L0, y + sy + ay * L0, z + sz + az * L0, x - sx + ax * L0, y - sy + ay * L0, z - sz + az * L0);
      polys.push([k, k + 1, k + 2, k + 3]);
    }
    return { P: out, polys };
  },
});

export function buildOcclusion(g: any) {
  return g.once('occlusion', () => {
    const { terrain } = buildTerrain(g), { stones } = buildStones(g), t = buildTrees(g), sh = buildShrubs(g), bb = buildBamboo(g);
    const trees = { maple_a: t.a, maple_b: t.b, cherry: t.c, pine: t.pine };
    const cards: Record<string, any> = {};
    for (const [k, tr] of Object.entries(trees)) cards[k] = cardsOf(g, k, tr.sprays);
    cards.bamboo = cardsOf(g, 'bamboo', bb.sprays, 0.35); cards.azalea = cardsOf(g, 'azalea', sh.shoots, 0.7);
    const solids = g.merge('ao_solids', [stones, sh.body, ...Object.values(trees).map((tr: any) => tr.wood), bb.wood]);
    const leaves = g.merge('ao_leaves', Object.values(cards));
    // the ground: every second cell of the 1024 grid (the page reads 512), rays out to 3 m
    const ground = g.occlusion('ground_ao', [terrain, solids, leaves], { rays: 24, distance: 3, opacity: [1, 0.5], step: 2, heightStep: 2, margin: 0.5 });
    // the stones: their creases and feet (the ground and the other stones), out to 1.2 m
    const stonesAo = g.occlusion('stones_ao', [stones, terrain], { rays: 40, distance: 1.2, heightStep: 1, margin: 1.3 });
    // the wood: inside each crown it is dark; the ground under the trunk; out to 2 m
    const wood: Record<string, any> = {};
    for (const [k, tr] of Object.entries(trees)) wood[k] = g.occlusion(`${k}_wood_ao`, [tr.wood, cards[k], terrain], { rays: 20, distance: 2, opacity: [0.45, 1], heightStep: 2, margin: 2.1 });
    wood.bamboo = g.occlusion('bamboo_wood_ao', [bb.wood, cards.bamboo, terrain], { rays: 12, distance: 1.5, opacity: [0.4, 1], heightStep: 2, margin: 1.6 });
    return { ground, stones: stonesAo, wood };
  });
}
