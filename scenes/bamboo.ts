// The garden's bamboo groves (madake) against the fences. Each culm is drawn node by node: short internodes at the foot, long
// ones a third of the way up, short again at the nodding tip; a ring at every node; from 42% up, two branches per node on
// alternating sides, each rising and then drooping under drooping leaf sprays.
// About 17,100 leaf sprays and 2,600 culm nodes; the highest node about 8.5 m up its culm, the mean about 3.3 m.
//
//   npm run daedala -- test scenes/bamboo.ts
import { graph } from 'daedala';
import * as L from './layout.ts';
import { buildTerrain } from './terrain.ts';

export function buildBamboo(g: any) {
  return g.once('bamboo', () => {
    const { terrain } = buildTerrain(g);
    // each grove: culm feet spread evenly over its rectangle (random, then pushed apart), and for each culm how tall, how
    // thick and which way it leans (toward the open garden, where the light is)
    const plan = g.generate('culm_plan', [terrain], {
      params: { groves: L.BAMBOO, heightMin: 5.2, heightMax: 8.6, relax: 8 },
      code: ({ input, params: p, randf, lerp }) => {
        const P = [], H = [], r0 = [], lean = [], culm = [];
        let id = 0;
        for (const gr of p.groves) {
          const w = gr.xmax - gr.xmin, d = gr.zmax - gr.zmin, R = Math.sqrt(w * d / gr.n) * 0.9, s = gr.seed * 1000;
          const q = Array.from({ length: gr.n }, (_, i) => [gr.xmin + w * randf(s + i * 2), gr.zmin + d * randf(s + i * 2 + 1)]);
          for (let it = 0; it < p.relax; it++) {
            const push = q.map(() => [0, 0]);
            for (let i = 0; i < q.length; i++) for (let j = 0; j < q.length; j++) {
              if (i === j) continue;
              const dx = q[i][0] - q[j][0], dz = q[i][1] - q[j][1], l = Math.hypot(dx, dz);
              if (l < R && l > 1e-6) { const f = (R - l) / l * 0.5; push[i][0] += dx * f; push[i][1] += dz * f; }
            }
            q.forEach((v, i) => { v[0] = Math.min(Math.max(v[0] + push[i][0], gr.xmin), gr.xmax); v[1] = Math.min(Math.max(v[1] + push[i][1], gr.zmin), gr.zmax); });
          }
          for (const [x, z] of q) {
            const r1 = randf(id * 7 + 1), r2 = randf(id * 7 + 2);
            let tx = -x + (randf(id * 7 + 3) - 0.5) * 1.2, tz = -1 - z + (randf(id * 7 + 4) - 0.5) * 1.2;
            const tl = Math.hypot(tx, tz) || 1, k = lerp(0.06, 0.20, randf(id * 7 + 5));
            tx /= tl; tz /= tl;
            P.push(x, input(1).sample('height', x, z) - 0.05, z);
            H.push(lerp(p.heightMin, p.heightMax, r1)); r0.push(lerp(0.022, 0.040, r1 ** 1.5) * lerp(0.85, 1.15, r2));
            lean.push(tx * k, 0, tz * k); culm.push(id++);
          }
        }
        return { P, attribs: { H, r0, lean: { type: 'f32x3', data: lean }, culm } };
      },
    });
    // the culms, node by node: three points a node make its ring (the middle one a little thicker); the branch starts are
    // loose points (branch = 1) that the next stage grows from
    const drawn = g.generate('culms_drawn', [plan], {
      params: { firstBranch: 0.42 },
      code: ({ input, params: p, randf, lerp, smooth }) => {
        const pl = input(1), H0 = pl.attr('H'), R0 = pl.attr('r0'), LE = pl.attr('lean'), C = pl.P;
        const P = [], pscale = [], order = [], height = [], path = [], culm = [], branch = [], side = [], blen = [], polys = [];
        const add = (c, ps, o, h, id, b = 0, sd = [0, 0, 0], bl = 0) => { P.push(...c); pscale.push(ps); order.push(o); height.push(h); path.push(h * 0.75); culm.push(id); branch.push(b); side.push(...sd); blen.push(bl); return pscale.length - 1; };
        for (let i = 0; i < pl.n; i++) {
          const H = H0[i], r0 = R0[i], lean = [LE[i * 3], LE[i * 3 + 1], LE[i * 3 + 2]], base = [C[i * 3], C[i * 3 + 1], C[i * 3 + 2]];
          const turn = randf(i * 101 + 21) * 6.2832, pts = [];
          let h = 0, k = 0;
          while (h < H) {
            const t = h / H, r = r0 * (1 - 0.82 * t ** 1.6);
            // the culm arches over: a little all the way up, a lot in the last third (the nodding tip)
            const bend = H * (t * t + 1.8 * t ** 5), off = lean.map(v => v * bend), ol = Math.hypot(...off);
            const c = [base[0] + off[0], base[1] + h + off[1] - ol * ol / (2 * H), base[2] + off[2]];
            for (let j = -1; j <= 1; j++) pts.push(add([c[0], c[1] + j * r * 0.45, c[2]], j === 0 ? r * 1.13 : r, j === 0 ? 1 : 0, h, i));
            // two branches a node from the first branch height up, on alternating sides, the pair's plane turning slowly
            if (t > p.firstBranch && t < 0.985) {
              const a = turn + k * Math.PI + k * 0.35, f = (t - p.firstBranch) / (1 - p.firstBranch);
              for (let b = 0; b < 2; b++) {
                const a2 = a + (b === 0 ? 0 : (randf(i * 101 + k + 31) > 0.5 ? 0.6 : -0.6));
                const len = lerp(1.25, 0.35, f ** 1.3) * lerp(0.75, 1.15, randf(i * 101 + k * 2 + b + 41)) * (b === 0 ? 1 : 0.62) * (H / 7.5);
                add(c, Math.max(r * 0.16, 0.0022), 0, h, i, 1, [Math.cos(a2), 0, Math.sin(a2)], len);
              }
            }
            // internode length: short at the foot, longest a third of the way up, short at the tip
            h += lerp(0.13, 0.36, smooth(0, 0.3, t)) * lerp(1, 0.45, smooth(0.6, 1, t)) * lerp(0.9, 1.1, randf(i * 101 + k + 51)) * (H / 7.5 * 0.5 + 0.5);
            k++;
          }
          polys.push(pts);
        }
        return { P, polys, closed: false, attribs: { pscale, order, height, path, culm, branch, side: { type: 'f32x3', data: side }, blen } };
      },
    });
    const culmCurves = g.blast('culm_curves', drawn, { select: 'branch > 0.5', class: 'point' });
    const starts = g.blast('branch_starts', drawn, { select: 'branch > 0.5', class: 'point', keep: true });
    // each branch rises from its node at about 50 degrees, then droops; leaf sprays (loose points, spray = 1) along its
    // outer part, to both sides
    const grown = g.generate('branches_drawn', [starts, culmCurves], {
      params: { keep: 0.8, sizeMin: 0.26, sizeMax: 0.36, segments: 4 },
      code: ({ input, params: p, randf, lerp }) => {
        const st = input(1), S = st.P, SD = st.attr('side'), BL = st.attr('blen'), PS = st.attr('pscale'), HT = st.attr('height'), CU = st.attr('culm');
        const wood = input(2).P; let y0 = Infinity; for (let i = 1; i < wood.length; i += 3) y0 = Math.min(y0, wood[i]);
        const unit = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return v.map(x => x / l); };
        const P = [], pscale = [], height = [], path = [], culm = [], spray = [], axis = [], N = [], hull = [], depth = [], size = [], variant = [], tint = [], polys = [];
        // hull: halfway between up and the spray's face; depth in the canopy: a constant quarter (the groves are thin)
        const add = (q, ps, h, pa, id, sp = 0, ax = [0, 0, 0], nr = [0, 1, 0], sz = 0, va = 0, ti = 0) => { P.push(...q); pscale.push(ps); height.push(h); path.push(pa); culm.push(id); spray.push(sp); axis.push(...ax); N.push(...nr); hull.push(...unit([nr[0], nr[1] + 1, nr[2]])); depth.push(0.25); size.push(sz); variant.push(va); tint.push(ti); return pscale.length - 1; };
        for (let b = 0; b < st.n; b++) {
          const sd = [SD[b * 3], 0, SD[b * 3 + 2]], len = BL[b], o = [S[b * 3], S[b * 3 + 1], S[b * 3 + 2]], pts = [];
          for (let i = 0; i <= p.segments; i++) {
            const s = i / p.segments;
            const q = [0, 1, 2].map(c => o[c] + (sd[c] * 0.72 + (c === 1 ? 0.70 : 0)) * len * s - (c === 1 ? len * 0.55 * s * s : 0) + sd[c] * len * 0.15 * s * s);
            const pa = HT[b] * 0.75 + len * s * 2.2;
            pts.push(add(q, PS[b] * (1 - 0.6 * s), HT[b], pa, CU[b]));
            if (i < 1) continue;
            for (let k = 0; k < 2; k++) {
              const r = j => randf(b * 977 + i * 31 + k * 7 + j);
              if (r(0) > p.keep) continue;
              const sg = k === 0 ? 1 : -1, fwd = unit([sd[0] * 0.72, 0.70 - 1.1 * s, sd[2] * 0.72]), lat = unit([-fwd[2], 0, fwd[0]]);
              const ax = unit([0, 1, 2].map(c => fwd[c] * 0.6 + lat[c] * sg * lerp(0.3, 0.9, r(3)) - (c === 1 ? lerp(0.2, 0.75, r(5)) : 0)));
              let nr = unit([(r(7) - 0.5) * 1.2, 1, (r(9) - 0.5) * 1.2]);
              const dd = nr[0] * ax[0] + nr[1] * ax[1] + nr[2] * ax[2]; nr = unit(nr.map((v, c) => v - ax[c] * dd));
              add(q, 0, q[1] - y0, pa, CU[b], 1, ax, nr, lerp(p.sizeMin, p.sizeMax, r(11)), Math.floor(r(13) * 4), r(15));
            }
          }
          polys.push(pts);
        }
        const f3 = d => ({ type: 'f32x3', data: d });
        return { P, polys, closed: false, attribs: { pscale, height, path, culm, spray, axis: f3(axis), N: f3(N), hull: f3(hull), depth, size, variant, tint } };
      },
    });
    const branchCurves = g.blast('branch_curves', grown, { select: 'spray > 0.5', class: 'point' });
    const sprays = g.blast('sprays', grown, { select: 'spray > 0.5', class: 'point', keep: true });
    const wood = g.merge('bamboo_wood', [g.sweep('culm_tubes', culmCurves, { divisions: 6, caps: false, seam: true }), g.sweep('branch_tubes', branchCurves, { divisions: 3, caps: false, seam: true })]);
    return { plan, culms: culmCurves, wood, sprays };
  });
}

export default graph('garden-bamboo', g => {
  const { plan, wood, sprays } = buildBamboo(g);
  g.output(wood, sprays);
  g.assert('culm_count', plan, { expect: `points == ${L.BAMBOO.reduce((t, b) => t + b.n, 0)}`, values: ['points'] });
  // about 17,100 sprays: the culms' heights, branch rules and spray spacing set the count
  g.assert('sprays_count', sprays, { expect: ['points > 15500', 'points < 19000'], values: ['points'] });
  g.assert('culms_tall', wood, { expect: ['bbox.size.y > 7', 'bbox.size.y < 10'], values: ['points', 'bbox.size.y'] });
});
