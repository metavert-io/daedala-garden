// The stream's water, from the spring on the hill to the pond: a steady flow solved over the ground on a fine grid around
// the stream. The spring adds the waterfall's flow; the pond's cells are held at its level, so whatever arrives there leaves.
// Run long enough, the flow stops changing: where it runs, how deep, how fast, where it backs up into pools.
// The bed is the ground, the stones and the settled pebbles.
// Mean depth about 8.7 cm, speed median about 0.29 m/s, 90th percentile about 0.91 m/s.
//
//   npm run daedala -- test scenes/stream.ts
//   npm run daedala -- render scenes/stream.ts flow --view persp
import { graph } from 'daedala';
import * as L from './layout.ts';
import { buildPebbles } from './rocks.ts';

export const DX = 0.025;
const xs = [...L.STREAM.map(p => p[0]), L.FALL.spring[0], L.FALL.lip[0]], zs = [...L.STREAM.map(p => p[2]), L.FALL.spring[1], L.FALL.lip[2]];
export const X0 = Math.min(...xs) - 1.2, Z0 = Math.min(...zs) - 0.9;
export const NX = Math.round((Math.max(...xs) + 1.2 - X0) / DX), NZ = Math.round((Math.max(...zs) + 0.8 - Z0) / DX);

export function buildStream(g: any, seconds = 75) {
  const { terrain, stones, pebbles } = buildPebbles(g);
  const solid = g.merge('stones_and_pebbles', [stones, pebbles]);
  const cells = g.heightfield('stream_cells', { size: [NX * DX, NZ * DX], dx: DX, center: [X0 + NX * DX / 2, Z0 + NZ * DX / 2], name: 'stream', layers: { height: 0 } });
  const mouth = L.STREAM[L.STREAM.length - 1];
  // what the water meets: the ground, or the top of a stone or pebble lying on it (a ray cast down onto them)
  const bed = g.fieldwrangle('stream_bed', [cells, terrain, solid], {
    writes: ['height', 'shore', 'centre', 'pond', 'water'], params: { water: L.WATER, mouth: [mouth[0], mouth[2]] },
    code: ({ n, x, z, height, shore, centre, pond, water, input, params: p }) => {
      const t = input(1), st = input(2);
      for (let i = 0; i < n; i++) {
        const ground = t.sample('height', x[i], z[i]), hit = st.intersect(x[i], 6, z[i], 0, -12, 0);
        height[i] = hit ? Math.max(ground, hit.y) : ground; shore[i] = t.sample('shore', x[i], z[i]); centre[i] = t.sample('stream', x[i], z[i]);
        pond[i] = shore[i] < -0.03 && ground < p.water && Math.hypot(x[i] - p.mouth[0], z[i] - p.mouth[1]) < 3.5 ? 1 : 0;
        water[i] = pond[i] ? Math.max(p.water - ground, 0) : 0;
      }
    },
  });
  const flow = g.shallow('flow', bed, {
    seconds, manning: 0.035,
    sources: [{ at: L.FALL.spring, radius: L.FALL.spring_r * 0.6, flow: L.FALL.flow }],
    hold: { layer: 'pond', level: L.WATER },
    foam: { make: 1.2, life: 2.5, froude: [0.7, 1.4], slope: [0.25, 0.6] },
  });
  return { bed, flow };
}

export default graph('garden-stream', g => {
  const { flow } = buildStream(g);
  g.output(flow);
  // the water balance: what the spring gave = what is stored now - what was there + what the pond took; and once steady,
  // the pond takes what the spring gives (0.014 m^3/s)
  g.assert('water_balance', flow, { expect: 'approx(detail.shallow.inflow, detail.shallow.volume - detail.shallow.volume0 + detail.shallow.drained, 1e-3)', values: ['detail.shallow.inflow', 'detail.shallow.volume - detail.shallow.volume0', 'detail.shallow.drained'] });
  g.assert('steady', flow, { expect: 'approx(detail.shallow.drainRate, 0.014, 0.01)', values: ['detail.shallow.drainRate'] });
  g.assert('stream_runs', flow, { expect: ['fields.stream.layers.water.max > 0.05', 'fields.stream.layers.speed.max > 0.5'], values: ['fields.stream.layers.water.max', 'fields.stream.layers.speed.max', 'detail.shallow.substeps'] });
});
