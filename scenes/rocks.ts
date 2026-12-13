// The garden's stones: standing stones and boulders from the plan, stepping stones along the paths, and the pebbles of the
// beach and the stream bed, dropped with rigid-body physics so they settle against each other. Every stone starts as
// a round blank that is chipped against random planes (flat faces and edges, like split rock), lumped with noise, weathered by
// smoothing, then set into the ground; one is raised or sunk until its top is at an exact level (the waterfall's lip).
//
//   npm run daedala -- test scenes/rocks.ts
//   npm run daedala -- render scenes/rocks.ts stones --view persp
import { graph } from 'daedala';
import * as L from './layout.ts';
import { buildTerrain } from './terrain.ts';

const KIND = { boulder: 0, tall: 1, flat: 2, step: 3, pebble: 4, block: 5 };

// chip the round blank: whatever sticks out past a random plane is pushed back onto it
export const chip = ({ n, P, kind, seed, randf, lerp, params: p }) => {
  for (let i = 0; i < n; i++) {
    const k = Math.round(kind[i]), sd = Math.round(seed[i]);
    const cuts = k === 4 ? 5 : k === 3 ? 9 : k === 2 ? 14 : k === 5 ? 12 : 20;
    let x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    for (let c = 0; c < cuts; c++) {
      let dx = randf(sd * 13.1 + c * 7.7) - 0.5, dy = (randf(sd * 3.3 + c * 5.1) - 0.5) * (k === 1 ? 0.5 : 1), dz = randf(sd * 9.7 + c * 2.3) - 0.5;
      const len = Math.hypot(dx, dy, dz); dx /= len; dy /= len; dz /= len;
      const r = randf(sd * 1.7 + c * 11.3);
      const d = k === 5 ? lerp(0.74, 0.96, r) : k === 4 ? lerp(0.8, 0.97, r) : k === 3 ? lerp(0.62, 0.95, r) : lerp(p.cutMin, p.cutMax, r);
      const over = x * dx + y * dy + z * dz - d;
      if (over > 0) { x -= dx * over; y -= dy * over; z -= dz * over; }
    }
    if (k === 2 && y > 0.42) y = 0.42;          // flat stones get a level top
    if (k === 3 && y > 0.28) y = 0.28;          // and stepping stones
    if (k === 5 && y > 0.55) y = 0.55;          // the water-falling stone: a tall block with a level top
    P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
  }
};

// lumps, hollows and bedding planes at several scales, then the stone's proportions S
export const lump = ({ n, P, kind, seed, size, squash, S, noise, randf, smooth, params: p }) => {
  for (let i = 0; i < n; i++) {
    const k = Math.round(kind[i]), sd = Math.round(seed[i]), x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    const qx = x * 1.1 + sd * 17.3, qy = y * 1.1 + sd * 17.3, qz = z * 1.1 + sd * 17.3;
    const level = k === 2 || k === 3 ? (1 - smooth(0.02, 0.2, y)) * 0.94 + 0.06 : k === 5 ? (1 - smooth(0.3, 0.5, y)) * 0.96 + 0.04 : 1;   // tops stay level
    const amt = k === 4 ? 0.35 : k === 3 ? 0.5 : k === 5 ? 0.6 : 1;
    const len = Math.hypot(x, y, z) || 1;
    const big = noise(qx, qy, qz) - 0.5;
    const ridged = 0.5 - Math.abs(noise(qx * 2.3 + 3, qy * 2.3 + 3, qz * 2.3 + 3) - 0.5) * 2;                      // creases
    const strata = Math.sin((y + 0.25 * noise(qx * 0.8, qy * 0.8, qz * 0.8)) * p.strataFreq + sd) * 0.5;           // faint bedding
    const fine = noise(qx * 6 + 9, qy * 6 + 9, qz * 6 + 9) - 0.5;
    const push = (big * p.lump + ridged * p.lump * 0.45 + strata * p.strata + fine * p.lump * 0.14) * level * amt / len;
    P[i * 3] += x * push; P[i * 3 + 1] += y * push; P[i * 3 + 2] += z * push;
    const kv = k === 1 ? [0.74, 1.9, 0.6] : k === 5 ? [1, 1, 0.86] : [1, 1, 0.78 + 0.25 * randf(sd + 3)];
    S[i * 3] = 0.5 * size[i] * kv[0]; S[i * 3 + 1] = 0.5 * size[i] * squash[i] * kv[1]; S[i * 3 + 2] = 0.5 * size[i] * kv[2];
  }
};

export function buildStones(g: any) {
  return g.once('stones', () => {
    const { terrain } = buildTerrain(g);

    // the plan: one point per standing stone at its place
    const plan = g.points('stone_plan', {
      positions: L.ROCKS.map(([x, z]) => [x, 0, z]),
      attribs: {
        size: L.ROCKS.map(r => r[2]), squash: L.ROCKS.map(r => r[3]), yaw: L.ROCKS.map(r => r[4]), kind: L.ROCKS.map(r => KIND[r[5]]),
        seed: L.ROCKS.map((_, i) => i + 1), want_top: L.ROCKS.map(([x, z]) => L.ROCK_TOPS.find(t => Math.abs(t.x - x) < 1e-6 && Math.abs(t.z - z) < 1e-6)?.top ?? -1000),
      },
    });

    // stepping stones along the paths, staggered left and right (chidori), none in the water
    const paths = [L.PATH_MAIN, L.PATH_FAR, L.PATH_BEACH].map((pts, k) => g.resample(`step_spacing_${k}`, g.line(`step_path_${k}`, { points: pts.map(([x, z]) => [x, 0, z]) }), { length: 0.64, shape: 'interpolate' }));
    const stepAt = g.wrangle('stepping_stones', [g.merge('step_positions', paths), terrain], {
      reads: ['P'], writes: { P: 'f32x3', size: 'f32', squash: 'f32', yaw: 'f32', kind: 'f32', seed: 'f32', want_top: 'f32', keep: 'f32' },
      code: ({ n, P, size, squash, yaw, kind, seed, want_top, keep, input, randf, lerp }) => {
        const t0 = P.slice(), ground = input(1);
        for (let k = 0; k < n; k++) {
          const a = Math.max(k - 1, 0), b = Math.min(k + 1, n - 1);
          let tx = t0[b * 3] - t0[a * 3], tz = t0[b * 3 + 2] - t0[a * 3 + 2]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
          const off = k % 2 ? 0.09 : -0.09;   // side = t x up = (-tz, 0, tx)
          P[k * 3] = t0[k * 3] - tz * off + (randf(k + 3.1) - 0.5) * 0.06;
          P[k * 3 + 2] = t0[k * 3 + 2] + tx * off + (randf(k + 7.7) - 0.5) * 0.06;
          keep[k] = ground.sample('shore', P[k * 3], P[k * 3 + 2]) < 0.22 ? 0 : 1;
          size[k] = lerp(0.46, 0.66, randf(k + 1)); squash[k] = 0.42; yaw[k] = randf(k + 5) * 360; kind[k] = 3; seed[k] = 500 + k; want_top[k] = -1000;
        }
      },
    });
    const steps = g.blast('dry_steps_only', stepAt, { select: 'keep < 0.5', class: 'point' });

    // one natural stone per point, made at its place by Daedala's stone op (its middle at the point; y 0 here): per-stone
    // options from the plan (thin, fine; the two stones in the fall's pool keep the shape the solved water breaks on)
    const pool = [L.FALL_STONES.breaker, L.FALL_STONES.foot];
    // The breaker (the stone half way down that the fall breaks on) takes its own seed: with its place's seed (14) the stone
    // op chipped it down to 0.08 m^2 at 17 cm below its top on the side the main tongue falls past (reaching only t -0.04 in
    // the fall's frame), so most of the fall missed it (a ballistic test from the lip: 31 % of its flow struck the stones).
    // Seed 1047 (searched among 60) gives 0.17 m^2, t -0.35..+0.12, s 0.06..0.56, and a bottom 0.54 m below its top.
    const BREAKER_SEED = 1047;
    const withOpts = g.wrangle('stone_options', g.merge('all_stones', [plan, steps]), {
      reads: ['P'], writes: { thin: 'f32', fine: 'f32', breaks: 'f32', bare: 'f32', seed: 'f32', head: 'f32' }, params: { opts: L.ROCK_OPTS, pool, breaker: L.FALL_STONES.breaker, breakerSeed: BREAKER_SEED, flanks: [L.FALL_STONES.left, L.FALL_STONES.right], falling: L.FALL_STONES.falling },
      code: ({ n, P, thin, fine, breaks, bare, seed, head, params: p }) => {
        for (let i = 0; i < n; i++) {
          const x = P[i * 3], z = P[i * 3 + 2], o = p.opts.find(r => Math.abs(r.x - x) < 1e-3 && Math.abs(r.z - z) < 1e-3)?.opts ?? {};
          thin[i] = o.thin ?? 1; fine[i] = o.fine ?? 0; bare[i] = o.bare ?? 0;
          breaks[i] = p.pool.some(q => Math.abs(q[0] - x) < 1e-3 && Math.abs(q[1] - z) < 1e-3) ? 0 : 1;
          if (Math.abs(x - p.breaker[0]) < 1e-3 && Math.abs(z - p.breaker[1]) < 1e-3) seed[i] = p.breakerSeed;
          // the two stones that flank the fall keep their heads (blunt, mossed), not broken on a slant
          head[i] = p.flanks.some(q => Math.abs(q[0] - x) < 1e-3 && Math.abs(q[1] - z) < 1e-3) ? 0 : 1;
          // the left flank from a blank whose head stays blunt and broad (seed 127 of 60 tried: 0.91 of its middle's width at 90 %
          // of its height, a slab; the seed of its place gave a shard with a pointed head)
          if (Math.abs(x - p.flanks[0][0]) < 1e-3 && Math.abs(z - p.flanks[0][1]) < 1e-3) seed[i] = 127;
          // the water-falling stone is not washed bare all over: only where the water runs (the moss rule below); lichen on its dry parts
          if (Math.abs(x - p.falling[0]) < 1e-3 && Math.abs(z - p.falling[1]) < 1e-3) bare[i] = 0;
        }
      },
    });
    // the water-falling stone dressed by Daedala's stone op (FALL_WORK, in the fall's own frame): a rough split face leaning back
    // under the lip with bedding ledges and chipped arrises, a level top, the two channels the water leaves by cut as worn
    // dishes (full depth across their width, rising gently beyond it, so the sheet spreads), the lip worn round
    const fallSeed = L.ROCKS.findIndex(([x, z]) => Math.abs(x - L.FALL_STONES.falling[0]) < 1e-6 && Math.abs(z - L.FALL_STONES.falling[1]) < 1e-6) + 1;
    const shaped = g.stone('shaped_stones', withOpts, { dress: [{ seed: fallSeed, dir: L.FALL.dir, origin: [L.FALL.lip[0], L.FALL.lip[2]], face: L.FALL_WORK.face, lean: L.FALL_WORK.lean,
      // (the thread's channel cut a little shallower than the plan's 0.125 m: deeper, the shallow-water solve sends more of the
      // spring down the side channel, and the main tongue then misses the breaker)
      channels: [L.FALL_WORK.notches[0], [L.FALL_WORK.notches[1][0], L.FALL_WORK.notches[1][1], 0.085]], rough: 0.03, ledge: 0.013, steps: 0.026, wear: 0.024, wearAll: 0.35, chips: 34, chip: [0.025, 0.085] }] });
    // set each stone into the ground (or the pond bed): down by its kind's share of its half height (S.y) from the ground
    // under its middle; stones standing in the pond keep their heads above water
    const placed0 = g.wrangle('set_in_ground', [shaped, terrain], {
      reads: ['P', 'S', 'place', 'kind', 'seed'], writes: { P: 'f32x3' }, params: { stepHeight: 0.085 },
      code: ({ n, P, S, place, kind, seed, input, params: p }) => {
        const t = input(1), cache = new Map();
        for (let i = 0; i < n; i++) {
          let cy = cache.get(seed[i]);
          if (cy === undefined) {
            const k = Math.round(kind[i]), Sy = S[i * 3 + 1], ground = t.sample('height', place[i * 3], place[i * 3 + 2]);
            cy = k === 1 ? ground + Sy * 0.5 : k === 2 ? ground + Sy * 0.18 : k === 3 ? ground + p.stepHeight - 0.28 * Sy : ground + Sy * 0.3;
            if (ground < -0.05 && k !== 3) cy = Math.max(cy, -0.22 * Sy);
            cache.set(seed[i], cy);
          }
          P[i * 3 + 1] += cy - place[i * 3 + 1];
        }
      },
    });
    // no stone may hang over the ground: the lowest it reaches in each of 16 directions round its middle, against the ground
    // there; if even that is in the air, it is sunk until it is a finger deep all round (stepping stones keep their height)
    const placed = g.wrangle('seat_stones', [placed0, terrain], {
      reads: ['P', 'place', 'seed', 'kind'], writes: { P: 'f32x3' }, params: { bury: 0.015, most: 0.2 },
      code: ({ n, P, place, seed, kind, input, params: p }) => {
        const t = input(1), low = new Map();
        for (let i = 0; i < n; i++) {
          const s = Math.floor((Math.atan2(P[i * 3 + 2] - place[i * 3 + 2], P[i * 3] - place[i * 3]) + Math.PI) / (2 * Math.PI) * 16) % 16, key = seed[i] * 16 + s;
          low.set(key, Math.min(low.get(key) ?? 1e9, P[i * 3 + 1] - t.sample('height', P[i * 3], P[i * 3 + 2])));
        }
        const drop = new Map();
        for (const [key, v] of low) { const sd = Math.floor(key / 16); drop.set(sd, Math.max(drop.get(sd) ?? -1e9, v)); }
        // (stones standing in the pond are not sunk: their heads stay above the water; their feet are drawn down to the bed instead, below)
        const inPond = new Map(); for (let i = 0; i < n; i++) if (!inPond.has(seed[i])) inPond.set(seed[i], t.sample('height', place[i * 3], place[i * 3 + 2]) < -0.05);
        for (let i = 0; i < n; i++) { if (Math.round(kind[i]) === 3 || inPond.get(seed[i])) continue; const d = Math.min(Math.max((drop.get(seed[i]) ?? 0) + p.bury, 0), p.most); P[i * 3 + 1] -= d; }
        // a pond stone's foot reaches the bed: the points of its lower part are drawn down onto the ground under them
        const ext = new Map(); for (let i = 0; i < n; i++) { const e = ext.get(seed[i]) ?? [Infinity, -Infinity]; e[0] = Math.min(e[0], P[i * 3 + 1]); e[1] = Math.max(e[1], P[i * 3 + 1]); ext.set(seed[i], e); }
        for (let i = 0; i < n; i++) {
          if (!inPond.get(seed[i])) continue;
          const g0 = t.sample('height', P[i * 3], P[i * 3 + 2]), e = ext.get(seed[i]);
          const below = P[i * 3 + 1] - (e[0] + e[1]) / 2;                                   // under the stone's middle: how far
          if (below < 0 && P[i * 3 + 1] > g0 - 0.03) { const k = Math.min(1, -below / 0.25); P[i * 3 + 1] = P[i * 3 + 1] * (1 - k) + (g0 - 0.03) * k; }
        }
      },
    });
    // a stone given a level in the plan is raised or sunk until its highest point is exactly there
    const leveled = g.wrangle('set_exact_tops', placed, {
      reads: ['P', 'seed', 'want_top'], writes: { P: 'f32x3' },
      code: ({ n, P, seed, want_top }) => {
        const top = new Map();
        for (let i = 0; i < n; i++) if (want_top[i] > -100) top.set(seed[i], Math.max(top.get(seed[i]) ?? -1e9, P[i * 3 + 1]));
        for (let i = 0; i < n; i++) if (want_top[i] > -100) P[i * 3 + 1] += want_top[i] - top.get(seed[i]);
      },
    });
    // moss grows on the level, sheltered tops; nothing on stepping stones or the waterfall's block
    // moss grows on the level, sheltered tops; nothing on stepping stones. The water-falling stone has its own: moss and algae
    // on its dry top beside the channels and down its side arrises near the top, none where the water runs or on its split face
    const stones = g.wrangle('moss_and_lichen', leveled, {
      reads: ['P', 'N', 'kind', 'rockh', 'bare', 'place'], writes: { moss: 'f32' }, params: { falling: L.FALL_STONES.falling, lip: L.FALL.lip, dir: L.FALL.dir, work: L.FALL_WORK },
      code: ({ n, P, N, kind, rockh, bare, place, moss, noise, smooth, params: p }) => {
        const W = p.work, dl = Math.hypot(p.dir[0], p.dir[1]), Dx = p.dir[0] / dl, Dz = p.dir[1] / dl;
        let ftop = -1e9; for (let i = 0; i < n; i++) if (Math.abs(place[i * 3] - p.falling[0]) < 1e-3 && Math.abs(place[i * 3 + 2] - p.falling[1]) < 1e-3) ftop = Math.max(ftop, P[i * 3 + 1]);
        for (let i = 0; i < n; i++) {
          const k = Math.round(kind[i]), up = smooth(0.35, 0.9, N[i * 3 + 1]), patch = smooth(0.28, 0.62, noise(P[i * 3] * 2.3 + 40, P[i * 3 + 1] * 2.3 + 40, P[i * 3 + 2] * 2.3 + 40));
          if (Math.abs(place[i * 3] - p.falling[0]) < 1e-3 && Math.abs(place[i * 3 + 2] - p.falling[1]) < 1e-3) {
            const rx = P[i * 3] - p.lip[0], rz = P[i * 3 + 2] - p.lip[2], s = rx * Dx + rz * Dz, t = -rx * Dz + rz * Dx, down = ftop - P[i * 3 + 1];
            let wet = 0; for (const [tc, hw] of W.notches) wet = Math.max(wet, 1 - smooth(hw, hw * 2.1 + 0.08, Math.abs(t - tc)));
            const onFace = smooth(W.face - 0.08, W.face - 0.02, s + W.lean * down);
            const fine = smooth(0.3, 0.6, noise(P[i * 3] * 7 + 9, P[i * 3 + 1] * 7, P[i * 3 + 2] * 7 + 9));
            // dry top and upper arrises: moss; on the split face beside the water (splashed, never dry): a thin film of algae
            const splash = (1 - wet) * smooth(0.55, 0.15, Math.min(...W.notches.map(([tc, hw]) => Math.abs(Math.abs(t - tc) - hw * 1.5)))) * smooth(0.9, 0.2, down);
            moss[i] = Math.max(Math.max(up * 0.95, 0.55 * smooth(0.25, 0.0, down)) * (1 - wet) * (1 - onFace) * Math.max(patch, fine * 0.8), onFace * splash * 0.42 * (0.6 + 0.4 * fine));
            continue;
          }
          moss[i] = k === 3 || k === 5 || bare[i] > 0.5 ? 0 : up * patch * smooth(-0.6, 0.2, rockh[i]);
        }
      },
    });
    return { terrain, stones, steps };
  });
}

// ------------------------------------------------------------------ pebbles
export function buildPebbles(g: any) {
  return g.once('pebbles', () => {
    const stoneStage = buildStones(g), { terrain, stones } = stoneStage;
    // eight pebble shapes: small blanks chipped a little, lumped, and worn smooth by water; variant numbers them
    const NV = 8;
    const plan = g.points('pebble_shapes_plan', { positions: Array.from({ length: NV }, () => [0, 0, 0]), attribs: { size: Array(NV).fill(1), squash: Array(NV).fill(1), kind: Array(NV).fill(KIND.pebble), seed: Array.from({ length: NV }, (_, i) => 900 + i) } });
    const blanks = g.copytopoints('one_blank_per_shape', [g.sphere('pebble_blank', { radius: 1, rows: 8, cols: 16 }), plan], { align: 'none' });
    const pchip = g.wrangle('pebble_chip', blanks, { reads: ['P', 'kind', 'seed'], writes: { P: 'f32x3' }, params: { cutMin: 0.8, cutMax: 0.97 }, code: chip });
    const plump = g.wrangle('pebble_lump', pchip, { reads: ['P', 'kind', 'seed', 'size', 'squash'], writes: { P: 'f32x3', S: 'f32x3' }, params: { lump: 0.22, strata: 0, strataFreq: 1 }, code: lump });
    const worn = g.normal('pebble_round_normals', g.smooth('pebble_water_worn', plump, { iterations: 30, strength: 0.5 }));
    const shapes = g.wrangle('pebble_shape_number', worn, { reads: ['copynum'], writes: { variant: 'f32' }, code: ({ n, copynum, variant }) => { for (let i = 0; i < n; i++) variant[i] = copynum[i]; } });

    // where they lie: a staggered lattice over the garden, kept where the beach mask says pebbles (fewer and smaller where the
    // stream runs), never under a standing stone
    const G = L.GARDEN, SP = 0.068, cols = Math.floor((G.xmax - G.xmin) / SP), rows = Math.floor((G.zmax - G.zmin) / (SP * 0.866));
    const lattice = g.grid('pebble_lattice', { size: [G.xmax - G.xmin, G.zmax - G.zmin], center: [(G.xmax + G.xmin) / 2, 0, (G.zmax + G.zmin) / 2], rows: rows - 1, cols: cols - 1 });   // quads: one fewer than points
    const laid = g.wrangle('lay_pebbles', [lattice, terrain, stones], {
      reads: ['P'], writes: { P: 'f32x3', N: 'f32x3', inwater: 'f32', keep: 'f32' }, params: { spacing: SP, jitter: 0.55, z0: G.zmin, channelKeep: 0.42 },
      code: ({ n, P, N, inwater, keep, input, randf, smooth, lerp, params: p }) => {
        const t = input(1), st = input(2), e = 0.02;
        for (let i = 0; i < n; i++) {
          const row = Math.floor((P[i * 3 + 2] - p.z0) / (p.spacing * 0.866) + 0.5);
          let x = P[i * 3] + (row % 2) * p.spacing * 0.5 + (randf(i + 1.5) - 0.5) * p.spacing * p.jitter, z = P[i * 3 + 2] + (randf(i + 2.5) - 0.5) * p.spacing * p.jitter;
          P[i * 3] = x; P[i * 3 + 2] = z;
          const m = t.sample('beach', x, z);
          const wet = (1 - smooth(0.14, 0.30, t.sample('stream', x, z))) * (1 - smooth(0.5, 1.3, -t.sample('shore', x, z)));   // down to where the stream is lost in the pond
          inwater[i] = wet;
          keep[i] = m < 0.25 || randf(i + 9.5) > (smooth(0.25, 0.6, m) + 0.15) * lerp(1, p.channelKeep, wet) ? 0 : 1;
          if (!keep[i]) continue;
          const ground = t.sample('height', x, z);
          if (st.intersect(x, ground - 0.05, z, 0, 4, 0)) { keep[i] = 0; continue; }   // nothing under or inside a standing stone
          const gx = (t.sample('height', x + e, z) - t.sample('height', x - e, z)) / (2 * e), gz = (t.sample('height', x, z + e) - t.sample('height', x, z - e)) / (2 * e), l = Math.hypot(gx, 1, gz);
          N[i * 3] = -gx / l; N[i * 3 + 1] = 1 / l; N[i * 3 + 2] = -gz / l;
          if (N[i * 3 + 1] < 0.6) keep[i] = 0;   // none on faces steeper than about 53 degrees (the rest lie tilted to the bank, as they would after sliding)
        }
      },
    });
    const spots = g.blast('pebble_spots', laid, { select: 'keep < 0.5', class: 'point' });
    // Each pebble: which shape and how big (flatter than wide, water-worn, smaller in the stream), lying on the ground with a
    // little tilt; then set on the ground by Daedala's settle (bedded, never floating, never through each
    // other or a stone). settle scales uniformly, so each shape comes in two proportions (flat, plump): 16 templates standing
    // on their own lowest points.
    const ASPECT = [[1, 0.42, 0.78], [1, 0.58, 0.95]];
    const templates = [];
    for (let k = 0; k < NV * 2; k++) templates.push(g.wrangle(`pebble_template_${k}`, g.blast(`pebble_shape_${k}`, shapes, { select: `abs(variant - ${k >> 1}) > 0.5`, class: 'point' }), {
      reads: ['P'], writes: { P: 'f32x3' }, params: { a: ASPECT[k & 1] },
      code: ({ n, P, params: q }) => { let lo = Infinity; for (let i = 0; i < n; i++) lo = Math.min(lo, P[i * 3 + 1] * q.a[1]); for (let i = 0; i < n; i++) { P[i * 3] *= q.a[0]; P[i * 3 + 1] = P[i * 3 + 1] * q.a[1] - lo; P[i * 3 + 2] *= q.a[2]; } },
    }));
    const cands = g.wrangle('pebble_candidates', [spots, terrain], {
      reads: ['P', 'N', 'inwater'], writes: { P: 'f32x3', variant: 'f32', tpl: 'i32', scale: 'f32', orient: 'f32x4', tint: 'f32', shore: 'f32', priority: 'f32' }, params: { variants: NV, sizeMin: 0.07, sizeMax: 0.135, tilt: 0.4 },
      code: ({ n, P, N, inwater, variant, tpl, scale, orient, tint, shore, priority, input, randf, lerp, quat, params: p }) => {
        const t = input(1);
        for (let i = 0; i < n; i++) {
          variant[i] = Math.floor(randf(i * 3.17 + 1) * p.variants); tpl[i] = variant[i] * 2 + (randf(i + 21) > 0.5 ? 1 : 0);
          scale[i] = lerp(p.sizeMin, p.sizeMax, randf(i + 11) ** 1.8) * 0.5 * lerp(1, 0.72, inwater[i]); priority[i] = randf(i + 91);      // (in a random order: the sizes as drawn, not the big ones first)
          const nx = N[i * 3] + (randf(i + 41) - 0.5) * p.tilt, ny = N[i * 3 + 1], nz = N[i * 3 + 2] + (randf(i + 51) - 0.5) * p.tilt, l = Math.hypot(nx, ny, nz);
          orient.set(quat.mul(quat.fromUp(nx / l, ny / l, nz / l), quat.axis(0, 1, 0, randf(i + 61) * 6.2832)), i * 4);
          const x = P[i * 3], z = P[i * 3 + 2]; P[i * 3 + 1] = t.sample('height', x, z);
          tint[i] = randf(i + 71); shore[i] = t.sample('shore', x, z);
        }
      },
    });
    const laidDown = g.settle('pebbles_settle', [cands, terrain, ...templates], { tol: 0.004, embed: 0.3, bury: 0.42, float: 0.01, maxTilt: 38, minScale: 0.4, jitter: 12, reach: 0.7, cells: 3, seed: 7 });
    // the page's record: the pebble's middle (the template stood on its lowest point), its turn, its size in x, y, z
    const settled = g.wrangle('pebbles_settled', laidDown, {
      reads: ['P', 'orient', 'scale', 'tpl'], writes: { P: 'f32x3', scale3: 'f32x3' }, params: { a: ASPECT },
      code: ({ n, P, orient, scale, tpl, scale3, detail, params: q }) => {
        const T = detail.settle.templates;
        for (let i = 0; i < n; i++) {
          const a = q.a[tpl[i] & 1], s = scale[i], up = 0.5 * T[tpl[i]].height * s;      // the middle: half the template's height above its foot
          const [x, y, z, w] = [orient[i * 4], orient[i * 4 + 1], orient[i * 4 + 2], orient[i * 4 + 3]];
          P[i * 3] += 2 * (x * y - w * z) * up; P[i * 3 + 1] += (1 - 2 * (x * x + z * z)) * up; P[i * 3 + 2] += 2 * (y * z + w * x) * up;   // along the pebble's own up
          scale3[i * 3] = s * a[0]; scale3[i * 3 + 1] = s * a[1]; scale3[i * 3 + 2] = s * a[2];
        }
      },
    });
    const check = settled;
    // the same pebbles as meshes (for rays: the stream's bed, the bed under the beach)
    const targets = g.generate('pebble_targets', [settled], {
      code: ({ input }) => { const s = input(1); return { P: Array.from(s.P), attribs: { orient: { type: 'f32x4', data: Array.from(s.attr('orient')) }, scale: { type: 'f32x3', data: Array.from(s.attr('scale3')) }, variant: { type: 'f32', data: Array.from(s.attr('variant')) } } }; },
    });
    const pebbleMesh = g.copytopoints('pebble_meshes', [shapes, targets], { variant: 'variant', align: 'orient', targetAttribs: [] });
    return { ...stoneStage, pebbles: pebbleMesh, pebblePoints: settled, shapes, check };
  });
}

export default graph('garden-rocks', g => {
  const { stones, steps, pebbles, check } = buildPebbles(g);
  g.output(stones, pebbles);
  g.assert('pebbles', check, { expect: ['points > 4000', 'detail.settle.overlaps == 0', 'detail.settle.floating == 0', 'detail.settle.buried == 0'], values: ['points', 'detail.settle.kept', 'detail.settle.shrunk', 'detail.settle.moved', 'detail.settle.rejected'] });
  g.assert('stones', stones, { expect: ['point.moss.max > 0.5', 'prims > 100000'], values: ['prims', 'points'] });      // (open edges are expected: the points are split along sharp edges, each side its own normal)
  g.assert('enough_steps', steps, { expect: 'points > 25', values: ['points'] });
  g.assert('waterfall_lip', g.blast('the_block', stones, { select: 'kind != 5', class: 'point' }), { expect: `within(bbox.max.y, ${L.FALL_WORK.top}, 0.01)`, values: ['bbox.max.y'] });
  g.assert('falling_stone_dressed', stones, { expect: 'detail.stone.perStone.length > 90', values: ['detail.stone.sharpEdges'] });
});
