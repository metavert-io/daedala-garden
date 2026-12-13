// Bake step "water": icicles under the waterfall's lip (Daedala's icicles op), and the waterfall solved as a liquid
// in 3D (Daedala's FLIP solver, daedala/solvers/liquid) and recorded for the page's "as Daedala solved it" switch.
//   node --import ./tools/register.mjs scenes/water.bake.ts [--merge] [--liquid=force|skip]   (after the stream step: it reads fall_lip, fall_pool,
//                                                                 fall_sdf.bin and meta.fall from it)
// Writes web/public/data/garden/icicles.bin, fall_solved.bin and parts/water.json (pack `icicles`, key `fall_solved`).
// The icicles: fall.js draws them in winter, grown toward where each hangs from as the season turns (its own cones without
// the pack). The liquid: two seconds of the fall in slots (the fall_solved layout), played by fall.js's
// showSolved; solved again only when its inputs change (their hash is kept in the manifest), a minute or two on a GPU.
//
// Where they hang: along the top edge of the water-falling stone's face (found in the fall's distance field, a hand's breadth
// in from its front), at the dry parts of the lip (no icicle where the full tongue runs: flow per metre above 0.012 m^2/s).
// How long: the op's rule, by the drip each gets: a seep everywhere along the lip, more beside the water that runs over it
// (the water spreading along the stone's edge), so the longest hang beside the tongue.
import { graph, cook, getGpu, closeGpu } from 'daedala';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA, writePart, n8, mergeManifest, madeFrom } from './lib/pack.ts';

const here = dirname(fileURLToPath(import.meta.url)), log = (...a: any[]) => console.log('  water:', ...a);
const CACHE = join(here, '..', '.daedala', 'cache');
const meta = JSON.parse(readFileSync(join(DATA, 'garden.json'), 'utf8')), F = meta.fall, W = meta.layout?.fall_work ?? { face: 0.03 };
if (!F || !meta.packs?.fall_lip || !existsSync(join(DATA, F.sdf))) { console.error('water: run the stream step first (bake.mjs stream): no meta.fall, fall_lip or fall_sdf.bin'); process.exit(1); }

// ---- the stream step's own outputs: the lip (points, aux 7) and the fall's distance field
const TY: any = { float32: Float32Array, uint32: Uint32Array, uint16: Uint16Array, uint8: Uint8Array, int8: Int8Array };
function readPack(name: string) {
  const e = meta.packs[name], buf = readFileSync(join(DATA, e.file)), ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), out: any = {};
  for (const [k, [dt, item, off, count]] of Object.entries(e.arrays) as any) {
    let a: any = new TY[dt](ab, off, count * item); const q = e.quant?.[k];
    if (q) { const f = new Float32Array(a.length); for (let i = 0; i < a.length; i++) { const c = i % item; f[i] = a[i] * (q[1][c] - q[0][c]) / 65535 + q[0][c]; } a = f; }
    out[k] = a;
  }
  return out;
}
const lip = readPack('fall_lip'), NE = lip.P.length / 3, A = lip.aux;
const sdf = new Uint8Array(readFileSync(join(DATA, F.sdf))), [ns, nt, ny] = F.res, B = F.box, CELL = F.cell, RANGE = F.range;
const sdfAt = (s: number, t: number, y: number) => { const i = Math.floor((s - B.s[0]) / CELL), j = Math.floor((t - B.t[0]) / CELL), k = Math.floor((y - B.y[0]) / CELL);
  return i < 0 || j < 0 || k < 0 || i >= ns || j >= nt || k >= ny ? RANGE : (sdf[4 * ((k * nt + j) * ns + i) + 3] / 127.5 - 1) * RANGE; };
// the top of the stone's face at t (the first solid cell scanning down a little inside its front), or null
const edgeAt = (t: number) => { for (let y = B.y[1] - 0.05; y > F.pool_level; y -= 0.005) if (sdfAt(W.face - 0.02, t, y) < 0) return y; return null; };
// the water crossing the lip near t (flow per metre, m^2/s): the most within a band
const flowNear = (t: number, band: number) => { let f = 0; for (let i = 0; i < NE; i++) if (Math.abs(A[7 * i + 2] - t) < band) f = Math.max(f, A[7 * i + 5]); return f; };

// ---- drip points along the dry parts of the lip, a few centimetres apart (seeded, so every bake is the same)
const P: number[] = [], rate: number[] = [];
let rs = 7; const rand = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
const SEEP = 0.0015, DRY = 0.012;                        // m^2/s: water seeping along the whole lip; above DRY the lip runs full (no icicle)
for (let t = B.t[0] + 0.4; t < B.t[1] - 0.4; t += 0.02 + rand() * 0.03) {
  const y = edgeAt(t), q = flowNear(t, 0.03); if (y === null || y < F.lip[1] - 0.25 || q > DRY) continue;
  const near = Math.max(flowNear(t, 0.05), flowNear(t - 0.1, 0.03) * 0.6, flowNear(t + 0.1, 0.03) * 0.6);
  const s = W.face + 0.004 - rand() * 0.02;              // just under the front edge
  P.push(F.lip[0] + F.dir[0] * s - F.dir[1] * t, y - 0.008, F.lip[2] + F.dir[1] * s + F.dir[0] * t);
  rate.push(SEEP + near);
}
if (!rate.length) { console.error('water: no dry part of the lip found for icicles'); process.exit(1); }

// ---- the icicles (Daedala's icicles op): longest at a drip of 6 mm^2/s per metre (beside the tongue), shorter where it only seeps
const scene = graph('garden-water', g => {
  const drips = g.generate('icicle_drips', { params: { P, rate }, code: ({ params }: any) => ({ P: params.P, attribs: { rate: { type: 'f32', data: params.rate } } }) });
  g.output(g.icicles('icicles', drips, { peak: 0.006, length: 0.3, cold: 1, minLength: 0.03, jitter: 0.35, radius: 0.005, thick: 0.05, ripple: 0.013, rippleDepth: 0.06, lean: 0.05, sides: 8, step: 0.004, seed: 3 }));
});
scene.file = join(here, 'water.bake.ts');
const { values } = await cook(scene, { cacheDir: CACHE, log: (m: string) => { if (process.env.VERBOSE) log(m); } });
madeFrom(scene);
const ice = values.get('icicles'), n = ice.pointCount, Pp = ice.P, N = ice.points.data('N'), root = ice.points.data('root'), along = ice.points.data('along');
const tris: number[] = []; for (let f = 0; f < ice.primCount; f++) for (let k = ice.primStart[f]; k < ice.primStart[f + 1]; k++) tris.push(ice.vertPoint[k]);
const aux = new Float32Array(n * 4); for (let i = 0; i < n; i++) aux.set([root[i * 3], root[i * 3 + 1], root[i * 3 + 2], along[i]], i * 4);
const d = ice.detail.icicles;
log(`${d.count} icicles from ${rate.length} drips along the lip, ${(d.totalLength).toFixed(2)} m of ice, longest ${(d.longest * 100).toFixed(1)} cm, ${ice.primCount} triangles`);

// ---- the fall as a liquid (see web/src/garden/fall-liquid.js, the same code the page runs with ?fall=liquid)
const LQ = { dx: 0.015, region: { s: [-0.1, 1.15], t: [-0.65, 0.65], y: [1.05, 2.40] }, warm: 8.0, record: 2.0, fps: 30, slots: 12000, surface: 0.015, touch: 0.02, transfer: 'flip', version: 1 };
const pool = readPack('fall_pool');
const inputHash = createHash('sha256').update(readFileSync(join(DATA, F.sdf))).update(readFileSync(join(DATA, meta.packs.fall_lip.file))).update(readFileSync(join(DATA, meta.packs.fall_pool.file)))
  .update(JSON.stringify({ LQ, fall: F })).update(readFileSync(join(here, '..', 'web', 'src', 'garden', 'fall-liquid.js'))).digest('hex').slice(0, 16);
const partFile = join(DATA, 'parts', 'water.json'), old = existsSync(partFile) ? JSON.parse(readFileSync(partFile, 'utf8')) : {};
const want = (process.argv.find(a => a.startsWith('--liquid=')) ?? '').split('=')[1];
let solved = old.fall_solved && old.fall_solved.inputs === inputHash && existsSync(join(DATA, 'fall_solved.bin')) && want !== 'force' ? old.fall_solved : null;
if (want === 'skip') solved = old.fall_solved ?? null;
if (!solved) solved = await solveFall();
else log(`fall_solved.bin: inputs unchanged (${inputHash}), kept`);

const report = writePart('water', [
  ['icicles', { P: { data: Pp, item: 3 }, N: { data: n8(N), item: 4, type: 'int8' }, aux: { data: aux, item: 4, type: 'float32' }, idx: { data: tris, item: 1, type: 'uint32' } },
    { kind: 'mesh', count: d.count, longest: d.longest, about: "Daedala's icicles op under the waterfall's lip: closed meshes; aux = where each hangs from (x, y, z) and how far down it is (0 top .. 1 tip), so the page grows them toward their roots" }],
], solved ? { fall_solved: solved } : {});
for (const l of report) log(l);
if (process.argv.includes('--merge')) { mergeManifest(); log('garden.json merged'); }
await closeGpu();
process.exit(0);

async function solveFall() {
  const { makeFallLiquid, fallSdf, lipStrands } = await import('../web/src/garden/fall-liquid.js');
  const gpu = await getGpu(), t0 = performance.now();
  const sdfV = fallSdf(sdf, F), strands = lipStrands(F, lip.P, lip.aux), Q = strands.reduce((a, x) => a + x.q * (F.lip_cell ?? CELL), 0);
  const L = makeFallLiquid(gpu.renderer, { F, sdf: sdfV, lip: strands, pool: pool.aux, region: LQ.region, dx: LQ.dx, transfer: LQ.transfer, maxSubsteps: 40 });
  const sim = L.sim, NP = sim.NP;
  log(`liquid: ${L.cells.join(' x ')} cells of ${LQ.dx * 100} cm, ${L.fillCount} particles in the pool to start, room for ${NP}; ${strands.length} lip strands, ${(Q * 1000).toFixed(2)} l/s`);
  // the breaker (the stone the fall breaks on): stone within 2 cm, above the pool, within 0.45 m of its axis
  const BR = [0.25, -0.13];
  const nearBreaker = (s: number, y: number, t: number, lvl: number) => y > lvl + 0.03 && y < 2.0 && s > 0.06 && Math.hypot(s - BR[0], t - BR[1]) < 0.45 && sdfV.distanceAt(s, y, t) < LQ.touch;
  const uid = new Int32Array(NP).fill(-1), fromLip = new Uint8Array(NP), struck = new Uint8Array(NP), landed = new Uint8Array(NP), prevAge = new Float32Array(NP).fill(-1);
  const prevP = new Float32Array(NP * 3);
  let nextUid = 0;
  const frames = Math.round((LQ.warm + LQ.record) * LQ.fps), NW = Math.round(LQ.warm * LQ.fps), lipTop = Math.max(...strands.map(x => x.y));
  const rec: { ids: Int32Array, P: Float32Array }[] = [], lands: number[][] = [], widths: Record<string, number[]> = { '2.1': [], '1.9': [], '1.7': [], '1.5': [] }, levels: number[] = [], counts: number[] = [];
  let born = 0, bornRec = 0, subs = 0;
  for (let f = 1; f <= frames; f++) {
    sim.step(1 / LQ.fps, 'auto'); subs += sim.substepsFor(1 / LQ.fps);
    if (f < NW - 15) { if (f % 15 === 0) await gpu.device.queue.onSubmittedWorkDone(); continue; }       // (the first seconds: let it settle without looking)
    const { pos, vel } = await sim.readback();
    // the pool's level: the top of the water in a quiet stretch downstream of the plunge
    const calm: number[] = [];
    for (let i = 0; i < NP; i++) if (pos[i * 4 + 3] > 0.5) { const s = pos[i * 4], y = pos[i * 4 + 1], t = pos[i * 4 + 2]; if (s > 0.75 && s < 0.95 && t > -0.3 && t < 0.1 && y < F.pool_level + 0.1) calm.push(y); }
    calm.sort((a, b) => a - b); const lvl = calm.length > 50 ? calm[Math.floor(calm.length * 0.99)] + LQ.dx / 4 : F.pool_level; levels.push(lvl);
    const ids: number[] = [], Pf: number[] = [];
    for (let i = 0; i < NP; i++) {
      if (!(pos[i * 4 + 3] > 0.5)) { prevAge[i] = -1; continue; }
      const s = pos[i * 4], y = pos[i * 4 + 1], t = pos[i * 4 + 2], age = vel[i * 4 + 3];
      if (prevAge[i] < 0 || age < prevAge[i]) {                      // a new particle in this slot
        uid[i] = nextUid++; struck[i] = 0; landed[i] = 0; fromLip[i] = y > lipTop - 0.25 && s < 0.25 ? 1 : 0; if (fromLip[i]) { born++; if (f > NW) bornRec++; }
        prevP.set([s, y, t], i * 3);
      }
      prevAge[i] = age;
      if (fromLip[i] && !landed[i]) {
        // struck the breaker on the way down: checked along the path since the last frame (five points), not only here
        if (!struck[i]) for (let k = 1; k <= 5 && !struck[i]; k++) { const a = k / 5; if (nearBreaker(prevP[i * 3] + (s - prevP[i * 3]) * a, prevP[i * 3 + 1] + (y - prevP[i * 3 + 1]) * a, prevP[i * 3 + 2] + (t - prevP[i * 3 + 2]) * a, lvl)) struck[i] = 1; }
        if (y <= lvl) {                                               // landed: where it crossed the level since the last frame
          landed[i] = 1; const py = prevP[i * 3 + 1], a = py > y ? Math.min(Math.max((py - lvl) / (py - y), 0), 1) : 1;
          if (f > NW) lands.push([prevP[i * 3] + (s - prevP[i * 3]) * a, prevP[i * 3 + 2] + (t - prevP[i * 3 + 2]) * a, age - (1 - a) / LQ.fps, struck[i]]);
        } else if (f > NW) for (const h of Object.keys(widths)) if (Math.abs(y - +h) < 0.015) widths[h].push(t);
      }
      prevP.set([s, y, t], i * 3);
      // in the fall: above the pool, in the fall's box
      if (f > NW && y > lvl + LQ.surface && s > B.s[0] && s < B.s[1] && t > B.t[0] && t < B.t[1] && y < B.y[1]) { ids.push(uid[i]); Pf.push(s, t, y); }
    }
    if (f > NW) { rec.push({ ids: Int32Array.from(ids), P: Float32Array.from(Pf) }); counts.push(ids.length); }
    if (f % 30 === 0) { const st = await sim.stats(); log(`liquid: ${(f / LQ.fps).toFixed(1)} s, ${st.alive} particles (${st.left} gone downstream), ${ids.length} in the fall, pool ${lvl.toFixed(3)} m, ${sim.substepsFor(1 / LQ.fps)} substeps, ${((performance.now() - t0) / 1000).toFixed(0)} s`); }
  }
  // ---- the slots: a particle keeps one from the frame it enters the fall to the frame it leaves; more than SLOTS: the same share every frame, by id
  const key = (id: number) => ((Math.imul(id, 2654435761) >>> 0) / 4294967296);
  const need = Math.max(...counts); let kept = 1;
  if (need > LQ.slots) { let lo = 0, hi = 1; for (let it = 0; it < 30; it++) { const mid = (lo + hi) / 2; if (Math.max(...rec.map(r => { let c = 0; for (const id of r.ids) if (key(id) < mid) c++; return c; })) <= LQ.slots) lo = mid; else hi = mid; } kept = lo; }
  const NF = rec.length, out = new Uint16Array(NF * LQ.slots * 4), slotOf = new Map<number, number>(), free: number[] = []; for (let k = LQ.slots - 1; k >= 0; k--) free.push(k);
  const lo3 = [B.s[0], B.t[0], B.y[0]], span = [B.s[1] - B.s[0], B.t[1] - B.t[0], B.y[1] - B.y[0]];
  rec.forEach((r, f) => {
    const here = new Set<number>(); for (const id of r.ids) if (kept >= 1 || key(id) < kept) here.add(id);
    for (const [id, k] of [...slotOf]) if (!here.has(id)) { slotOf.delete(id); free.push(k); }
    for (let j = 0; j < r.ids.length; j++) {
      const id = r.ids[j]; if (!here.has(id)) continue;
      let k = slotOf.get(id), flags = 1;
      if (k === undefined) { if (!free.length) continue; k = free.pop()!; slotOf.set(id, k); flags = 3; }
      if (f === 0) flags = 3;
      const o = (f * LQ.slots + k) * 4;
      for (let c = 0; c < 3; c++) out[o + c] = Math.max(0, Math.min(65535, Math.round((r.P[j * 3 + c] - lo3[c]) / span[c] * 65535)));
      out[o + 3] = flags;
    }
  });
  writeFileSync(join(DATA, 'fall_solved.bin'), new Uint8Array(out.buffer));
  // ---- what it looks like in numbers, to set beside the live particles
  const pct = (a: number[], p: number) => { const b = a.slice().sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(p * b.length))]; };
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(a.length, 1);
  const L4 = lands.length ? lands : [[NaN, NaN, NaN, NaN]];
  const report = {
    lands: { particles: lands.length, s: mean(L4.map(l => l[0])), t: mean(L4.map(l => l[1])), s_5_95: [pct(L4.map(l => l[0]), 0.05), pct(L4.map(l => l[0]), 0.95)], t_5_95: [pct(L4.map(l => l[1]), 0.05), pct(L4.map(l => l[1]), 0.95)] },
    lip_to_pool_seconds: { median: pct(L4.map(l => l[2]), 0.5), p5_p95: [pct(L4.map(l => l[2]), 0.05), pct(L4.map(l => l[2]), 0.95)] },
    strikes_breaker_share: mean(L4.map(l => l[3])),
    width_t: Object.fromEntries(Object.entries(widths).map(([h, a]) => [h, a.length > 20 ? +(pct(a, 0.95) - pct(a, 0.05)).toFixed(3) : null])),
    pool_level: { stream_solve: F.pool_level, mean: mean(levels), min: Math.min(...levels), max: Math.max(...levels) },
    flow_litres: { lip: Q * 1000, solved: bornRec * L.Vp * LQ.fps / NF * 1000 },
    particles_in_fall: { mean: mean(counts), max: need }, kept_share: kept,
  };
  const secs = (performance.now() - t0) / 1000;
  log(`liquid: solved in ${secs.toFixed(0)} s (${(subs / frames).toFixed(1)} substeps a frame); lands s ${report.lands.s.toFixed(2)} t ${report.lands.t.toFixed(2)} after ${report.lip_to_pool_seconds.median.toFixed(2)} s, ${(100 * report.strikes_breaker_share).toFixed(0)}% strikes the breaker; width ${JSON.stringify(report.width_t)}; ${report.particles_in_fall.mean.toFixed(0)} in the fall (kept ${(100 * kept).toFixed(0)}% in ${LQ.slots} slots); pool ${report.pool_level.mean.toFixed(3)} (stream solve ${F.pool_level.toFixed(3)}); ${report.flow_litres.solved.toFixed(1)} l/s from the lip`);
  return { file: 'fall_solved.bin', bytes: out.byteLength, frames: NF, fps: LQ.fps, slots: LQ.slots, box: B,
    layout: 'uint16 x 4 per slot, slots x frames, frame after frame: s, t, y as 0..65535 across box; flags: bit 0 = the slot holds a particle in this frame, bit 1 = not the particle that was in this slot the frame before (set on every particle of frame 0, where the loop starts again)',
    solver: `Daedala liquid (daedala/solvers/liquid, ${LQ.transfer.toUpperCase()}, mgpcg pressure), cells ${LQ.dx} m, region ${JSON.stringify(LQ.region)}, settled ${LQ.warm} s then ${LQ.record} s recorded`,
    report, solve_seconds: +secs.toFixed(1), inputs: inputHash,
    note: 'the fall solved as a liquid by Daedala (scenes/water.bake.ts with web/src/garden/fall-liquid.js); the same frame and box as fall. The loop is two seconds of a steady flow, not a seamless cycle.' };
}
