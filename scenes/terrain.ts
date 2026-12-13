// The ground of a Japanese garden: hills -> undulation -> stream channel and waterfall -> pond basin -> gravel court,
// beach and paths -> moss cushions; then the pond's slow current. Layers: height, stream (distance to the stream's
// centreline), shore (signed distance to the shoreline, negative in the water), court, beach, path.
//
//   npm run daedala -- test scenes/terrain.ts
//   npm run daedala -- render scenes/terrain.ts terrain --view top
import { graph } from 'daedala';
import * as L from './layout.ts';

// The terrain's nodes, added to any graph (the stream and later stages build on them; the cache shares the results).
export function buildTerrain(g: any) {
  return g.once('terrain', () => {
    const grid = g.heightfield('grid', { size: [L.SIZE, L.SIZE], dx: L.SIZE / L.RES, layers: { height: 0 } });

    // tsukiyama: soft hills with slightly irregular outlines
    const hills = g.fieldwrangle('raise_hills', grid, {
      writes: ['height'], params: { mounds: L.MOUNDS, floor: 0.17 },
      code: ({ n, x, z, height, noise, smooth, params }) => {
        for (let i = 0; i < n; i++) {
          let h = params.floor;
          params.mounds.forEach(([mx, mz, mh, r], k) => {
            const d = Math.hypot(x[i] - mx, z[i] - mz) / r + 0.22 * (noise(x[i] * 0.33 + k * 7.1, k * 7.1, z[i] * 0.33 + k * 7.1) - 0.5);
            const f = 1 - smooth(0, 1, d);
            h += mh * f * f;
          });
          height[i] = h;
        }
      },
    });
    const undulation = g.fieldnoise('undulation', hills, { amplitude: 0.22, size: 7, octaves: 3, roughness: 0.45, seed: 1 });
    const lumps = g.fieldnoise('lumps', undulation, { amplitude: 0.045, size: 0.9, octaves: 4, roughness: 0.55, seed: 2 });

    // the stream: a channel deep enough to hold its water, with a level floor that follows the curve (the cascades are the
    // steep steps in it), a deeper pool below each cascade, and banks that blend back into the hill; then the waterfall's
    // basin behind the lip and the cut down to the plunge pool in front of it
    const centre = g.resample('stream_resample', g.line('stream_centreline', { points: L.STREAM }), { length: 0.08 });
    const flat = g.wrangle('stream_flatten', centre, { reads: ['P'], writes: { P: 'f32x3', bed: 'f32' }, code: ({ n, P, bed }) => { for (let i = 0; i < n; i++) { bed[i] = P[i * 3 + 1]; P[i * 3 + 1] = 0; } } });
    const stream = g.fieldwrangle('carve_stream', [lumps, flat], {
      reads: ['height'], writes: ['height', 'stream'],
      params: { width: L.STREAM_WIDTH, depth: L.STREAM_DEPTH, pools: L.STREAM_POOLS, fall: L.FALL, work: L.FALL_WORK },
      code: ({ n, x, z, height, stream, input, noise, smooth, lerp, params: p }) => {
        const c = input(1), F = p.fall, dl = Math.hypot(F.dir[0], F.dir[1]), Dx = F.dir[0] / dl, Dz = F.dir[1] / dl, Sx = -Dz, Sz = Dx;
        for (let i = 0; i < n; i++) {
          const qx = x[i], qz = z[i], near = c.nearest(qx, 0, qz), d = near.dist, bed = near.at('bed');
          const w = p.width * 0.5 * (0.85 + 0.5 * noise(qx * 0.9 + 4, 4, qz * 0.9 + 4));
          let chan = bed - p.depth * (1 - smooth(0.45 * w, 1.15 * w, d)) + 0.02 * (noise(qx * 5, 0, qz * 5) - 0.5);
          for (const [px, pz, r, extra] of p.pools) chan -= extra * (1 - smooth(0.4 * r, r, Math.hypot(qx - px, qz - pz)));
          const around = lerp(Math.max(height[i], bed + 0.28), height[i], smooth(w + 0.5, w + 1.8, d));
          let h = lerp(chan, around, smooth(w * 0.9, w + 0.75, d));
          stream[i] = d;
          const s = (qx - F.lip[0]) * Dx + (qz - F.lip[2]) * Dz, t = (qx - F.lip[0]) * Sx + (qz - F.lip[2]) * Sz;
          const bowl = 1 - smooth(F.spring_r * 0.7, F.spring_r * 1.25, Math.hypot(qx - F.spring[0], qz - F.spring[1]));
          // (the level way the water-falling stone stands in, centred on FALL_WORK.way, and the cut behind its face)
          const W = p.work, way = (1 - smooth(W.way[1], W.way[2], Math.abs(t - W.way[0]))) * smooth(-1.05, -0.85, s) * (1 - smooth(W.cut_back - 0.04, W.cut_back, s));
          h = lerp(h, Math.min(h, F.spring_level), Math.max(bowl, way));
          // the basin's rim stays 15 cm above the spring's level, except along the way to the lip, so the water leaves only over
          // the lip (part of the plan, not left to the hill's noise)
          const ds = Math.hypot(qx - F.spring[0], qz - F.spring[1]);
          const rim = smooth(F.spring_r * 1.05, F.spring_r * 1.4, ds) * (1 - smooth(F.spring_r * 2.6, F.spring_r * 3.4, ds)) * (1 - smooth(0.02, 0.3, way));
          h = Math.max(h, lerp(h, F.spring_level + 0.15, rim));
          if (s > p.work.cut_back) {                   // (behind the stone's face, so the cut itself is hidden in the stonework)
            const dp = Math.hypot(qx - F.pool[0], qz - F.pool[1]), pr = F.pool_r;
            h = Math.min(h, lerp(F.pool_bed, F.sill, smooth(0.35 * pr, pr, dp)) + 1.8 * Math.max(dp - pr, 0) + 0.02 * (noise(qx * 6, 0, qz * 6) - 0.5));
          }
          height[i] = h;
        }
      },
    });

    // the pond: signed distance to the shoreline (negative in the water), then a bank / shelf / bowl profile
    const shoreline = g.resample('pond_shoreline', g.line('pond_outline', { points: L.POND.map(([px, pz]) => [px, 0, pz]), closed: true }), { length: 0.12, shape: 'interpolate' });
    const pond = g.fieldwrangle('carve_pond', [stream, shoreline], {
      reads: ['height', 'stream'], writes: ['height', 'shore'], params: { depth: L.POND_DEPTH },
      code: ({ n, x, z, height, stream, shore, input, noise, smooth, lerp, params: p }) => {
        const sl = input(1);
        for (let i = 0; i < n; i++) {
          const qx = x[i], qz = z[i], d = sl.nearest(qx, 0, qz).dist;
          const sd = (sl.inside(qx, qz) ? -d : d) + 0.16 * (noise(qx * 1.1 + 3.3, 3.3, qz * 1.1 + 3.3) - 0.5) + 0.05 * (noise(qx * 4 + 9, 9, qz * 4 + 9) - 0.5);
          shore[i] = sd;
          if (sd < 0) {
            const bed = 0.02 - 0.15 * smooth(0, 0.4, -sd) - (p.depth - 0.13) * smooth(0.45, 2.9, -sd);
            height[i] = bed + 0.035 * (noise(qx * 2.2 + 1, 1, qz * 2.2 + 1) - 0.5) * smooth(0.2, 1.0, -sd);
          } else {
            const bank = 0.02 + 0.12 * smooth(0, 0.4, sd) + 0.02 * (noise(qx * 3, 0, qz * 3) - 0.5);
            // the stream runs into the pond: keep its channel where it is lower than the bank
            height[i] = Math.min(lerp(bank, height[i], smooth(0.25, 1.9, sd)), stream[i] < 0.9 ? Math.max(height[i], 0.02) : 1e9);
          }
        }
      },
    });

    // what covers the ground where: the raked gravel court with its mossy islands, the pebble beach and stream bed, the paths
    const paths = g.resample('paths_smooth', g.merge('paths', [L.PATH_MAIN, L.PATH_FAR, L.PATH_BEACH].map((pts, k) => g.line(`path_${k}`, { points: pts.map(([px, pz]) => [px, 0, pz]) }))), { length: 0.1, shape: 'interpolate' });
    const masks = g.fieldwrangle('paint_masks', [pond, paths], {
      reads: ['height', 'shore', 'stream'], writes: ['height', 'court', 'beach', 'path'],
      params: { court: L.COURT, islands: L.COURT_ISLANDS, beach: L.BEACH },
      code: ({ n, x, z, height, shore, stream, court, beach, path, input, noise, smooth, lerp, params: p }) => {
        const C = p.court, cx = (C.xmin + C.xmax) / 2, cz = (C.zmin + C.zmax) / 2, ex = (C.xmax - C.xmin) / 2 - C.round, ez = (C.zmax - C.zmin) / 2 - C.round, pth = input(1);
        for (let i = 0; i < n; i++) {
          const qx = x[i], qz = z[i];
          const dqx = Math.abs(qx - cx) - ex, dqz = Math.abs(qz - cz) - ez;
          const sdc = Math.hypot(Math.max(dqx, 0), Math.max(dqz, 0)) + Math.min(Math.max(dqx, dqz), 0) - C.round + 0.25 * (noise(qx * 0.7 + 2, 2, qz * 0.7 + 2) - 0.5);
          const crt = 1 - smooth(-0.08, 0.08, sdc);
          let isl = 0, h = height[i];
          p.islands.forEach(([ix, iz, r], k) => {
            const di = Math.hypot(qx - ix, qz - iz) - r - 0.12 * (noise(qx * 2 + k * 3, k * 3, qz * 2 + k * 3) - 0.5);
            isl = Math.max(isl, 1 - smooth(-0.05, 0.1, di));
            h += 0.16 * (1 - smooth(-r, 0.15, di)) * crt;   // the islands are low mossy swellings
          });
          h = lerp(h, C.level + isl * (h - C.level), crt * (1 - isl));
          court[i] = crt * (1 - isl);
          const bd = Math.hypot(qx - p.beach.x, qz - p.beach.z);
          const bch = (1 - smooth(p.beach.r * 0.55, p.beach.r, bd + 0.8 * (noise(qx * 0.8 + 5, 5, qz * 0.8 + 5) - 0.5))) * (1 - smooth(0.7, 1.6, shore[i])) * smooth(-2.2, -0.9, shore[i]);
          beach[i] = Math.max(bch, (1 - smooth(0.3, 0.75, stream[i])) * smooth(-0.6, 0.1, shore[i]));
          const pd = pth.nearest(qx, 0, qz).dist;
          path[i] = (1 - smooth(0.32, 0.7, pd + 0.2 * (noise(qx * 1.7, 0, qz * 1.7) - 0.5))) * (1 - crt) * smooth(0.1, 0.5, shore[i]);
          height[i] = h - 0.02 * path[i];
        }
      },
    });

    // moss grows in cushions: soft mounds a hand or two across, only where moss covers the ground
    const terrain = g.fieldwrangle('moss_cushions', masks, {
      reads: ['height', 'court', 'beach', 'path', 'shore'], writes: ['height'], params: { freq: 1.6, height: 0.055 },
      code: ({ n, x, z, height, court, beach, path, shore, noise, smooth, cellular, params: p }) => {
        for (let i = 0; i < n; i++) {
          const moss = (1 - court[i]) * (1 - beach[i]) * (1 - path[i]) * smooth(0.25, 0.9, shore[i]);
          if (moss <= 0) continue;
          const [d1, d2] = cellular(x[i] * p.freq, 0, z[i] * p.freq, 0.9);
          height[i] += moss * (smooth(0, 0.55, d2 - d1) * p.height + (noise(x[i] * 9, 0, z[i] * 9) - 0.5) * 0.012);
        }
      },
    });
    // the pond filled to its level (a water layer, as shallow reads it): what the next stage runs the stream over
    const filled = g.fieldwrangle('pond_water', terrain, { reads: ['height'], writes: ['water'], params: { level: L.WATER }, code: ({ n, height, water, params }) => { for (let i = 0; i < n; i++) water[i] = Math.max(params.level - height[i], 0); } });

    // the pond's slow current: water enters at the stream mouth and leaves by the far (west) bay. Potential flow on the
    // pond's cells (banks are walls): relax Laplace's equation, then the current runs down the potential's slope.
    const coarse = g.heightfield('current_grid', { size: [L.SIZE, L.SIZE], dx: L.SIZE / 256, layers: { height: 0 } });
    const current = g.fieldwrangle('pond_current', [coarse, terrain], {
      writes: ['wet', 'u', 'v'], params: { mouth: [L.STREAM[L.STREAM.length - 1][0], L.STREAM[L.STREAM.length - 1][2]], outlet: [-7.0, -0.9], iterations: 6000 },
      code: ({ n, nx, nz, dx, x, z, wet, u, v, input, params: p }) => {
        const t = input(1);
        for (let i = 0; i < n; i++) wet[i] = t.sample('shore', x[i], z[i]) < -0.05 ? 1 : 0;
        const src = new Uint8Array(n), snk = new Uint8Array(n);
        for (let i = 0; i < n; i++) if (wet[i]) { src[i] = Math.hypot(x[i] - p.mouth[0], z[i] - p.mouth[1]) < 0.9 ? 1 : 0; snk[i] = Math.hypot(x[i] - p.outlet[0], z[i] - p.outlet[1]) < 0.9 ? 1 : 0; }
        let phi = new Float32Array(n), next = new Float32Array(n);
        for (let i = 0; i < n; i++) phi[i] = src[i];
        for (let it = 0; it < p.iterations; it++) {
          for (let k = 0; k < nz; k++) for (let j = 0; j < nx; j++) {
            const i = k * nx + j;
            if (!wet[i]) { next[i] = 0; continue; }
            if (src[i]) { next[i] = 1; continue; }
            if (snk[i]) { next[i] = 0; continue; }
            const nb = (jj, kk) => { if (jj < 0 || jj >= nx || kk < 0 || kk >= nz) return phi[i]; const q = kk * nx + jj; return wet[q] ? phi[q] : phi[i]; };   // a bank reflects
            next[i] = (nb(j - 1, k) + nb(j + 1, k) + nb(j, k - 1) + nb(j, k + 1)) / 4;
          }
          [phi, next] = [next, phi];
        }
        const sp = new Float32Array(n), speeds = [];
        for (let k = 0; k < nz; k++) for (let j = 0; j < nx; j++) {
          const i = k * nx + j;
          if (!wet[i]) continue;
          const at = (jj, kk) => phi[Math.min(nz - 1, Math.max(0, kk)) * nx + Math.min(nx - 1, Math.max(0, jj))];
          const gx = (at(j + 1, k) - at(j - 1, k)) / ((j > 0 && j < nx - 1 ? 2 : 1) * dx), gz = (at(j, k + 1) - at(j, k - 1)) / ((k > 0 && k < nz - 1 ? 2 : 1) * dx);
          u[i] = -gx; v[i] = -gz; sp[i] = Math.hypot(u[i], v[i]); speeds.push(sp[i]);
        }
        // soften the range: fast at the mouth, never zero in the bays
        speeds.sort((a, b) => a - b);
        const ref = speeds[Math.floor(speeds.length * 0.92)] + 1e-9;
        for (let i = 0; i < n; i++) if (wet[i]) { const kk = Math.min(1, sp[i] / ref) ** 0.6 / (sp[i] + 1e-9); u[i] *= kk; v[i] *= kk; }
      },
    });

    return { terrain, filled, current };
  });
}

export default graph('garden-terrain', g => {
  const { terrain, filled, current } = buildTerrain(g);
  g.output(filled, current);

  // checks: the shapes the plan asks for
  g.assert('pond_depth', terrain, { expect: ['within(fields.terrain.layers.height.min, -0.75, 0.1)', 'fields.terrain.layers.shore.min < -3'], values: ['fields.terrain.layers.height.min', 'fields.terrain.layers.height.max', 'fields.terrain.layers.shore.min'] });
  g.assert('masks_cover_ground', terrain, { expect: ['fields.terrain.layers.court.max > 0.99', 'fields.terrain.layers.beach.mean > 0.005', 'fields.terrain.layers.path.mean > 0.005'], values: ['fields.terrain.layers.court.mean', 'fields.terrain.layers.beach.mean', 'fields.terrain.layers.path.mean'] });
  g.assert('current_flows', current, { expect: ['fields.terrain.layers.wet.mean > 0.03', 'fields.terrain.layers.u.max > 0.5'], values: ['fields.terrain.layers.wet.mean'] });
});
