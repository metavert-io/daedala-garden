// The iris in flower (kakitsubata, Iris laevigata), about 10 cm across, on top of its stalk: three broad falls that arch out
// and hang, three narrow standards between them, three short style arms over the throats of the falls, two green valves
// sheathing the foot, the flower's tube, and a stalk one unit long hanging below y = 0 (the page stretches it to each plant's
// height). Every point also knows where it sits in the closed bud (the petals furled round a spindle): the page opens the
// flower from there. part: 0 stalk, 1 sheath, 2 fall, 3 standard, 4 style arm; uv across each piece (0..1, 0.5 the midline) and
// along it (base 0 to tip 1).
//
// Modelled with Daedala's generate, finely enough that a close-up shows smooth petals with their ruffled
// edges.
import { graph } from 'daedala';

export function buildIris(g: any) {
  return g.once('iris', () => {
    const flower = g.generate('iris_flower_model', {
      params: { res: 2 },
      code: ({ params: p }) => {
        const P: number[] = [], Pb: number[] = [], uv: number[] = [], part: number[] = [], polys: number[][] = [];
        const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
        const lerp = (a: number, b: number, t: number) => a + (b - a) * t, rad = (d: number) => d * Math.PI / 180;
        const add = (q: number[], b: number[], u: number[], k: number) => { const i = P.length / 3; P.push(...q); Pb.push(...b); uv.push(...u); part.push(k); return i; };
        // a tube round the y axis: rings from y0 to y1, radius r0 to r1
        const tube = (k: number, y0: number, y1: number, r0: number, r1: number, nr: number, ns: number) => {
          let prev: number[] = [];
          for (let i = 0; i < nr; i++) {
            const t = i / (nr - 1), cur: number[] = [];
            for (let j = 0; j < ns; j++) { const a = 6.2832 * j / ns, r = lerp(r0, r1, t), q = [Math.cos(a) * r, lerp(y0, y1, t), Math.sin(a) * r]; cur.push(add(q, q, [j / ns, t], k)); }
            if (prev.length) for (let j = 0; j < ns; j++) { const j1 = (j + 1) % ns; polys.push([prev[j], prev[j1], cur[j1]], [prev[j], cur[j1], cur[j]]); }
            prev = cur;
          }
        };
        // a petal: its midline leaves the axis at elevation e0 and has turned to e1 at the tip (degrees); a narrow claw, then the
        // blade, widest at `peak`; cup bends the edges up (+) or down (-); budr, budh: the spindle it is furled round in the bud
        const piece = (k: number, ang: number, L: number, Wd: number, e0: number, e1: number, pw: number, claw: number, peak: number, cup: number, ruffle: number, y0: number, budr: number, budh: number, nu: number, nv: number) => {
          const out = [Math.cos(ang), 0, Math.sin(ang)], sd = [-Math.sin(ang), 0, Math.cos(ang)];
          const c = [out[0] * 0.003, y0, out[2] * 0.003];
          let prev: number[] = [];
          for (let i = 0; i < nu; i++) {
            const t = i / (nu - 1), e = rad(lerp(e0, e1, t ** pw));
            if (i > 0) { const em = rad(lerp(e0, e1, Math.max(t - 0.5 / (nu - 1), 0) ** pw)); for (const m of [0, 1, 2]) c[m] += (m === 1 ? Math.sin(em) : out[m] * Math.cos(em)) * L / (nu - 1); }
            const N = [-out[0] * Math.sin(e), Math.cos(e), -out[2] * Math.sin(e)];
            const s = Math.min(1, Math.max(0, (t - claw * 0.5) / (1 - claw * 0.5)));
            const w = Wd * (0.14 * (1 - smooth(0.8, 1.0, t)) + 0.86 * Math.sin(Math.PI * s ** peak) ** 0.7);
            const cur: number[] = [];
            for (let j = 0; j < nv; j++) {
              const v = 2 * j / (nv - 1) - 1, lift = w * (cup * v * v + ruffle * Math.sin(v * 5 + t * 7 + ang * 3) * t * Math.abs(v) * 4);
              const q = [0, 1, 2].map(m => c[m] + sd[m] * v * w + N[m] * lift);
              const rb = budr * Math.sin(Math.PI * Math.min(1, Math.max(0, 0.1 + 0.9 * t))) ** 0.8, ab = ang + v * 1.3 + t * 1.1;
              const b = budh > 0 ? [Math.cos(ab) * rb, y0 + budh * t, Math.sin(ab) * rb] : q;
              cur.push(add(q, b, [0.5 + 0.5 * v, t], k));
            }
            if (prev.length) for (let j = 0; j < nv - 1; j++) polys.push([prev[j], prev[j + 1], cur[j + 1]], [prev[j], cur[j + 1], cur[j]]);
            prev = cur;
          }
        };
        const R = p.res, n = (x: number) => Math.round((x - 1) * R) + 1;   // more rows and columns as res rises, the same shapes
        tube(0, -1.0, 0.0, 0.0042, 0.0034, 9, 8);                                                                  // the stalk, one unit long
        tube(1, -0.004, 0.022, 0.0038, 0.0052, 4, 8);                                                              // the tube of the flower
        for (let k = 0; k < 2; k++) piece(1, k * Math.PI + 0.4, 0.056, 0.0075, 87, 80, 1, 0, 0.8, 0.9, 0, -0.036, 0, 0, n(5), n(3));   // the two valves of the sheath
        for (let k = 0; k < 3; k++) {
          const a = k * 2.0944;
          piece(2, a, 0.078, 0.021, 38, -78, 1.5, 0.30, 1.15, -0.30, 0.05, 0.020, 0.0085, 0.062, n(9), n(7) - 2);          // a fall
          piece(3, a + 1.0472, 0.058, 0.0068, 84, 66, 1.0, 0.25, 0.9, 0.5, 0, 0.020, 0.0045, 0.058, n(7), n(3) + 2);   // a standard
          piece(4, a, 0.030, 0.0058, 46, 18, 1.0, 0, 0.7, -0.9, 0, 0.024, 0.0025, 0.045, n(4) + 2, n(3));               // a style arm
        }
        return { P, polys, attribs: { Pb: { type: 'f32x3', data: Pb }, uv: { type: 'f32x2', data: uv }, part } };
      },
    });
    return { flower: g.normal('iris_flower', flower) };
  });
}

export default graph('garden-iris', g => {
  const { flower } = buildIris(g);
  g.output(flower);
  g.assert('iris_flower_parts', flower, { expect: ['points > 1000', 'point.part.max == 4', 'bbox.size.y > 1'], values: ['points', 'prims', 'bbox.size'] });
});
