// The plan of the Japanese garden: the shared numbers every stage reads (terrain, stones, stream, trees...).
// The waterfall's stonework has its own frame: FALL_WORK, FALL_STONES, ROCK_TOPS, ROCK_OPTS.
// Axes: x east, y up, z south (toward the viewer on the veranda); metres.
export const SIZE = 40;            // side of the square height field, centred on the origin
export const RES = 1024;           // cells along a side
export const WATER = 0;            // pond surface height
export const GARDEN = { xmin: -13.6, xmax: 13.6, zmin: -12.6, zmax: 11.4 };   // inside of the fence; the veranda sits at zmax

// Pond outline, counter-clockwise seen from above: a gourd (hyotan) with a narrow waist the bridge crosses.
export const POND: [number, number][] = [[-7.6, -0.8], [-7.0, 1.4], [-5.4, 2.9], [-3.2, 3.3], [-1.0, 2.6], [0.4, 1.5], [1.6, 1.9], [3.2, 2.9], [5.0, 2.6],
  [6.2, 1.2], [6.3, -0.4], [5.2, -1.6], [3.4, -1.7], [1.4, -1.0], [0.2, -1.9], [-1.0, -3.6], [-3.0, -4.6], [-5.4, -4.3], [-7.0, -2.8]];
export const POND_DEPTH = 0.75;

// The waterfall: water wells up in a basin among the rocks on top of the hill, crosses the lip and drops into a plunge
// pool; the stream leaves the pool over a sill. dir: the way the water leaves the lip (x, z).
export const FALL = { lip: [10.19, 2.30, -9.34], dir: [-0.591, 0.806], stone: [10.40, -9.62], spring: [10.72, -10.05], spring_r: 0.30, spring_level: 2.25,
  pool: [9.93, -8.98], pool_r: 0.55, pool_bed: 1.08, sill: 1.27, flow: 0.014, top: [10.19, 2.30, -9.34], foot: [9.97, 1.33, -9.04], width: 0.6 };

const round3 = (v: number) => Math.round(v * 1000) / 1000;
/** A place in the fall's own frame: s metres out from the lip the way the water leaves, t metres to the left of someone facing the fall. */
export function fall_xz(s: number, t: number): [number, number] {
  let [dx, dz] = FALL.dir; const n = Math.hypot(dx, dz); dx /= n; dz /= n;
  return [round3(FALL.lip[0] + dx * s - dz * t), round3(FALL.lip[2] + dz * s + dx * t)];
}
// Its stonework (taki-ishigumi), in that frame. The water-falling stone is dressed: its front is split to a rough plane that
// leans back under the lip, so the water leaps clear of it, and its top is cut with the channels the water leaves by.
export const FALL_WORK = { top: 2.33,                     // the highest point of the water-falling stone: no water crosses the lip where it stands this high
  face: 0.03, lean: 0.10,                                  // its front: s at the lip, and how far it leans back for every metre down
  notches: [[0.06, 0.19, 0.105], [-0.36, 0.06, 0.125]],    // (t, half-width, depth below the top): the main tongue, and a thread to its right
  cut_back: -0.12, way: [-0.04, 0.33, 0.42] };             // the hill is cut down behind the face; the level way the stone stands in: its middle (t), and half-widths (full, none)
export const FALL_STONES = { falling: fall_xz(-0.10, 0.0), left: fall_xz(0.0, 1.02), right: fall_xz(0.08, -1.0), breaker: fall_xz(0.25, -0.13), foot: fall_xz(0.52, 0.24) };
// Stream centreline (x, bank-line y, z) from the plunge pool to the pond mouth; the floor lies STREAM_DEPTH below this line.
export const STREAM: [number, number, number][] = [[9.93, 1.24, -8.98], [9.76, 1.30, -8.78], [9.60, 1.43, -8.60], [9.0, 1.40, -7.7], [8.55, 1.37, -7.05],
  [8.42, 1.33, -6.86], [8.30, 1.00, -6.66], [8.2, 0.98, -6.5], [7.8, 0.95, -5.7], [7.35, 0.93, -4.98], [7.22, 0.89, -4.78], [7.08, 0.58, -4.56],
  [7.0, 0.56, -4.4], [6.6, 0.53, -3.7], [6.25, 0.51, -3.08], [6.14, 0.47, -2.86], [6.04, 0.18, -2.62], [6.0, 0.16, -2.5], [5.7, 0.10, -2.0], [5.5, 0.0, -1.5]];
export const STREAM_WIDTH = 0.62;
export const STREAM_DEPTH = 0.16;
export const STREAM_POOLS: [number, number, number, number][] = [[8.14, -6.36, 0.42, 0.09], [6.96, -4.26, 0.42, 0.09], [5.96, -2.36, 0.40, 0.06]];   // x, z, radius, extra depth

// Hills (tsukiyama): x, z, height, radius
export const MOUNDS: [number, number, number, number][] = [[-8.4, -7.4, 1.35, 4.6], [10.68, -9.72, 2.65, 4.4], [0.5, -10.6, 0.8, 5.5], [5.8, 5.4, 0.5, 3.2],
  [-11.4, 0.5, 0.65, 3.0], [11.2, 1.0, 0.7, 3.4], [-3.0, -8.6, 0.55, 2.8]];

// Raked gravel court (front left) and its rock islands (x, z, radius).
export const COURT = { xmin: -12.6, xmax: -4.2, zmin: 5.4, zmax: 11.0, round: 1.2, level: 0.175 };
export const COURT_ISLANDS: [number, number, number][] = [[-9.6, 7.4, 0.95], [-6.4, 9.2, 0.6]];
// Pebble beach (suhama) on the south shore of the big lobe.
export const BEACH = { x: -3.3, z: 3.6, r: 3.4 };
// Stepping-stone paths.
export const PATH_MAIN: [number, number][] = [[1.2, 10.6], [0.9, 9.0], [0.0, 7.5], [-0.4, 6.0], [0.3, 4.6], [1.2, 3.4], [1.3, 2.4]];
export const PATH_FAR: [number, number][] = [[0.8, -2.3], [0.2, -3.6], [-0.6, -5.0], [-2.0, -6.0], [-3.8, -6.4], [-5.4, -6.0]];
export const PATH_BEACH: [number, number][] = [[-0.4, 6.0], [-1.6, 5.2], [-2.6, 4.4]];

// Standing stones: x, z, size, squash, yaw (degrees), kind. The kind picks the shape family.
export type StoneKind = 'boulder' | 'tall' | 'flat' | 'block';
export const ROCKS: [number, number, number, number, number, StoneKind][] = [
  // island triad in the big lobe (sanzon: tall, medium, low)
  [-4.2, -1.7, 1.05, 1.2, 20, 'tall'], [-3.2, -1.25, 0.8, 0.8, 75, 'boulder'], [-4.9, -1.0, 0.6, 0.5, 140, 'flat'],
  // waterfall group
  // waterfall group: the tall stone behind the spring, the two flanking stones that stand taller than the lip (the right one the taller), and the lower stones about them
  [11.3, -10.5, 1.5, 1.25, 15, 'tall'], [...FALL_STONES.left, 2.0, 1.05, 54, 'tall'], [...FALL_STONES.right, 2.3, 1.1, 14, 'tall'],
  [9.2, -8.9, 0.8, 0.7, 30, 'boulder'], [10.6, -8.3, 0.7, 0.6, 310, 'boulder'],
  [...fall_xz(0.42, 1.0), 0.85, 0.75, 70, 'boulder'], [...fall_xz(-0.95, -1.0), 1.0, 0.8, 250, 'boulder'], [10.05, -10.85, 1.5, 0.9, 140, 'boulder'],
  [...fall_xz(0.30, -1.5), 0.9, 0.8, 200, 'boulder'],
  // the water-falling stone (a block with a level top: see ROCK_TOPS and FALL_WORK), the stone half way down that part of the water breaks on, the stone at
  // its foot that the rest divides round, and the sill stones of the three cascades
  [...FALL_STONES.falling, 1.78, 1.3, 36, 'block'], [...FALL_STONES.breaker, 0.62, 1.25, 80, 'boulder'], [...FALL_STONES.foot, 0.4, 0.9, 200, 'boulder'],
  [8.59, -6.76, 0.28, 0.75, 20, 'boulder'], [8.25, -6.96, 0.24, 0.8, 130, 'boulder'],
  [7.39, -4.67, 0.27, 0.75, 60, 'boulder'], [7.05, -4.89, 0.24, 0.8, 200, 'boulder'],
  [6.32, -2.78, 0.26, 0.75, 10, 'boulder'], [5.96, -2.94, 0.23, 0.8, 300, 'boulder'],
  [8.6, -7.9, 0.55, 0.55, 210, 'boulder'], [9.9, -7.4, 0.5, 0.5, 20, 'flat'], [8.9, -5.6, 0.45, 0.5, 160, 'boulder'],
  // stream banks
  [8.9, -6.6, 0.6, 0.7, 40, 'boulder'], [7.6, -6.6, 0.5, 0.6, 90, 'boulder'], [7.9, -4.3, 0.55, 0.6, 10, 'boulder'],
  [6.4, -4.4, 0.6, 0.65, 150, 'boulder'], [6.8, -2.4, 0.5, 0.55, 260, 'boulder'], [5.2, -2.5, 0.6, 0.6, 60, 'boulder'],
  // pond edge
  [-7.9, 0.4, 0.9, 0.75, 35, 'boulder'], [-6.6, 2.5, 0.7, 0.5, 300, 'flat'], [6.7, 0.6, 0.85, 0.8, 110, 'boulder'],
  [3.5, 3.4, 0.7, 0.6, 20, 'boulder'], [-1.8, -4.4, 0.8, 0.9, 170, 'tall'], [-6.4, -4.1, 0.75, 0.6, 220, 'boulder'],
  [2.3, -1.9, 0.55, 0.5, 80, 'flat'], [-0.3, 2.7, 0.5, 0.4, 250, 'flat'],
  // the lantern's rock, pine hill, maple foot, court islands
  [-6.9, 0.9, 0.9, 0.32, 15, 'flat'], [-7.2, -6.0, 0.9, 0.7, 190, 'boulder'], [-9.6, -6.4, 0.6, 0.6, 320, 'boulder'],
  [6.6, 6.2, 0.6, 0.5, 45, 'boulder'], [4.6, 6.4, 0.45, 0.4, 130, 'flat'],
  [-9.6, 7.4, 0.95, 1.1, 25, 'tall'], [-9.0, 7.9, 0.5, 0.45, 200, 'flat'], [-6.4, 9.2, 0.6, 0.5, 70, 'boulder'],
  // groups that break up the open moss: front right, between path and court, right middle, back
  [7.6, 9.1, 0.75, 0.7, 40, 'boulder'], [8.5, 9.7, 0.5, 0.4, 120, 'flat'], [6.9, 9.9, 0.4, 0.5, 250, 'boulder'],
  [-2.7, 8.3, 0.65, 0.65, 300, 'boulder'], [-3.5, 9.0, 0.45, 0.4, 80, 'flat'],
  [10.9, 2.5, 0.8, 1.0, 15, 'tall'], [11.7, 3.3, 0.5, 0.5, 190, 'boulder'], [10.2, 3.4, 0.4, 0.4, 100, 'flat'],
  [-11.6, -7.6, 0.7, 0.7, 60, 'boulder'], [1.6, -9.1, 0.8, 0.8, 140, 'boulder'], [2.5, -9.7, 0.5, 0.45, 20, 'flat'],
  [3.2, 7.6, 0.5, 0.5, 210, 'boulder'], [-11.9, 2.9, 0.55, 0.6, 330, 'boulder'],
  // the stones set round the water basin (front stone to stand on, and its two companions)
  [9.25, 9.25, 0.62, 0.3, 20, 'flat'], [10.25, 8.95, 0.42, 0.45, 110, 'boulder'], [8.95, 8.15, 0.4, 0.5, 280, 'boulder'],
];
// Stones set to an exact height: the level of the top, by position.
export const ROCK_TOPS: { x: number, z: number, top: number }[] = [{ x: FALL_STONES.falling[0], z: FALL_STONES.falling[1], top: FALL_WORK.top },
  { x: FALL_STONES.left[0], z: FALL_STONES.left[1], top: 2.95 }, { x: FALL_STONES.right[0], z: FALL_STONES.right[1], top: 3.30 },
  { x: FALL_STONES.breaker[0], z: FALL_STONES.breaker[1], top: 1.72 }, { x: FALL_STONES.foot[0], z: FALL_STONES.foot[1], top: 1.41 }];
// Per-stone options, by position. thin: front-to-back depth as a share of the kind's own; dress: the mason's cuts of FALL_WORK;
// bare: washed by the fall, so no moss holds on it; fine: seen close, beside the fall, so shaped from a finer blank that keeps the edges of its chips.
export type RockOpts = { thin?: number, dress?: number, bare?: number, fine?: number };
export const ROCK_OPTS: { x: number, z: number, opts: RockOpts }[] = [
  { x: FALL_STONES.falling[0], z: FALL_STONES.falling[1], opts: { thin: 0.75, dress: 1, bare: 1 } },
  { x: FALL_STONES.breaker[0], z: FALL_STONES.breaker[1], opts: { bare: 1, fine: 1 } }, { x: FALL_STONES.foot[0], z: FALL_STONES.foot[1], opts: { bare: 1, fine: 1 } },
  { x: FALL_STONES.left[0], z: FALL_STONES.left[1], opts: { fine: 1 } }, { x: FALL_STONES.right[0], z: FALL_STONES.right[1], opts: { fine: 1 } },
  ...[fall_xz(0.42, 1.0), fall_xz(0.30, -1.5), [9.2, -8.9], [10.6, -8.3]].map(([x, z]) => ({ x, z, opts: { fine: 1 } })),
];
export const rockOpts = (x: number, z: number): RockOpts => ROCK_OPTS.find(r => Math.abs(r.x - x) < 1e-3 && Math.abs(r.z - z) < 1e-3)?.opts ?? {};

// The made things.
export const BRIDGE = { a: [1.25, 2.05], b: [0.85, -1.75], width: 0.62, thick: 0.16, top: 0.34 };   // two offset granite slabs
export const LANTERN = { x: -6.9, z: 0.9, yaw: 35 };          // yukimi-doro on its flat rock at the pond's edge
export const BASIN = { x: 9.6, z: 8.6, yaw: -30 };            // tsukubai (water basin) with its bamboo spout
export const DEER_SCARER = { x: 6.9, z: -1.6, yaw: 200 };     // shishi-odoshi by the stream mouth
export const VERANDA = { z: 11.4, depth: 3.2, height: 0.52, xmin: -6.0, xmax: 8.0 };

// Trees: position, height (m), the way the crown leans (x, z), seed.
export type TreeSpec = { x: number, z: number, height: number, lean: [number, number], seed: number };
export const MAPLE_A: TreeSpec = { x: 5.1, z: 4.5, height: 4.4, lean: [-0.75, -0.65], seed: 11 };    // the red one that reaches over the water
export const MAPLE_B: TreeSpec = { x: -2.6, z: -8.9, height: 3.5, lean: [0.35, 0.9], seed: 23 };     // smaller, gold, at the back
// The Yoshino cherry on the west hill, arching toward the lantern and the water; its own crown tiers (see trees.ts).
export const CHERRY: TreeSpec & { tiers: number[][] } = { x: -10.7, z: -0.4, height: 4.7, lean: [0.95, 0.2], seed: 31,
  tiers: [[1.0, 0.0, 0.46, 1.6, 1.4, 0.40], [2.3, 0.3, 0.50, 1.4, 1.2, 0.34], [0.3, 1.5, 0.62, 1.4, 1.3, 0.40], [0.4, -1.4, 0.66, 1.4, 1.3, 0.40],
    [1.2, 0.1, 0.76, 1.8, 1.6, 0.46], [0.3, 0.0, 0.93, 1.5, 1.4, 0.46], [-0.9, 0.2, 0.70, 1.2, 1.1, 0.36]] };
export const PINE: TreeSpec = { x: -8.3, z: -7.0, height: 4.6, lean: [0.8, 0.55], seed: 5 };   // the cloud-pruned black pine on its hill

// Clipped azalea domes (karikomi): x, z, radius, height.
export const AZALEAS: [number, number, number, number][] = [[-9.2, 3.2, 0.95, 0.75], [-10.4, 2.0, 0.7, 0.6], [-8.4, 4.3, 0.55, 0.45],
  [7.6, -2.6, 0.8, 0.65], [8.7, -3.5, 1.0, 0.8], [8.3, -1.5, 0.5, 0.42],
  [-5.0, -7.9, 0.85, 0.7], [-3.9, -9.0, 0.6, 0.5], [2.6, -6.0, 0.75, 0.6], [3.7, -6.7, 0.5, 0.4],
  [9.2, 6.4, 0.9, 0.7], [10.3, 5.2, 0.6, 0.5], [8.3, 7.5, 0.5, 0.42], [-12.0, -4.2, 0.8, 0.65], [11.6, -5.2, 0.7, 0.55],
  [-1.6, 9.6, 0.7, 0.55], [-0.7, 10.3, 0.45, 0.38], [11.9, 9.4, 0.8, 0.65], [12.4, 8.2, 0.5, 0.42], [-12.2, 4.4, 0.6, 0.5],
  [0.6, -11.3, 0.8, 0.6], [-0.5, -11.6, 0.5, 0.42], [12.3, -1.2, 0.6, 0.5]];

// Bamboo groves (madake) against the fences: a rectangle each (x from..to, z from..to), how many culms, seed.
export const BAMBOO: { xmin: number, xmax: number, zmin: number, zmax: number, n: number, seed: number }[] = [
  { xmin: 2.5, xmax: 13.2, zmin: -12.3, zmax: -10.9, n: 44, seed: 3 }, { xmin: -13.3, xmax: -11.9, zmin: -9.5, zmax: -1.5, n: 18, seed: 7 },
  { xmin: 12.2, xmax: 13.3, zmin: -8.0, zmax: 3.0, n: 16, seed: 9 }, { xmin: -13.2, xmax: -7.5, zmin: -12.3, zmax: -11.2, n: 16, seed: 13 }];
