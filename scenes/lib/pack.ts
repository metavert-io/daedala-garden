// Writing the page's data: "packs" (raw little-endian arrays in one .bin each, described in the manifest garden.json) and the
// manifest itself. The page reads them in web/src/garden/pack.js:
//   packs[name] = { file, bytes, arrays: { key: [dtype, itemSize, byteOffset, count] }, quant?: { key: [[lo...], [hi...]] }, ...meta }
// Float arrays named in QUANT are stored as uint16 steps between each column's min and max; unit vectors as int8 x 4 (x127).
//
// Several bake steps write data; each writes its own part of the manifest (web/public/data/garden/parts/<step>.json, the same
// shape as garden.json: { packs: {...}, <other keys> }) and `mergeManifest` joins the parts into garden.json, so steps never
// overwrite each other's entries.
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { recordOutput } from 'daedala';

// What the next files are made from (a graph, or { graph, nodes }), for output provenance: .daedala/outputs.json, read by
// `daedala outputs`. The bake steps set it after each cook.
let source: any = [];
export const madeFrom = (from: any) => { source = from ?? []; };

export const DATA = new URL('../../web/public/data/garden/', import.meta.url).pathname;
export const QUANT = new Set(['P', 'uv', 'wind', 'aux', 'misc']);
export type Arr = { data: ArrayLike<number>, item: number, type?: 'float32' | 'int8' | 'uint8' | 'uint16' | 'uint32' | 'int32', quant?: boolean };

/** One pack: arrays in order, each 4-byte aligned; float arrays named in QUANT (or with quant: true) as uint16 steps. */
export function pack(arrays: Record<string, Arr>) {
  const parts: Uint8Array[] = [], table: Record<string, any> = {}, quant: Record<string, any> = {};
  let off = 0;
  for (const [k, a] of Object.entries(arrays)) {
    const count = a.data.length / a.item;
    let bytes: Uint8Array, dtype: string;
    const typed = { int8: Int8Array, uint8: Uint8Array, uint16: Uint16Array, uint32: Uint32Array, int32: Int32Array } as const;
    if (a.type && a.type !== 'float32') { const b = (typed as any)[a.type].from(a.data); bytes = new Uint8Array(b.buffer); dtype = a.type; }
    else if ((a.quant ?? QUANT.has(k)) && count && a.type !== 'float32') {
      const lo = Array(a.item).fill(Infinity), hi = Array(a.item).fill(-Infinity);
      for (let i = 0; i < a.data.length; i++) { const c = i % a.item; lo[c] = Math.min(lo[c], a.data[i]); hi[c] = Math.max(hi[c], a.data[i]); }
      const span = lo.map((v, c) => (hi[c] > v ? hi[c] - v : 1)), q = new Uint16Array(a.data.length);
      for (let i = 0; i < a.data.length; i++) { const c = i % a.item; q[i] = Math.round((a.data[i] - lo[c]) / span[c] * 65535); }
      quant[k] = [lo, lo.map((v, c) => v + span[c])]; bytes = new Uint8Array(q.buffer); dtype = 'uint16';
    } else { const b = Float32Array.from(a.data); bytes = new Uint8Array(b.buffer); dtype = 'float32'; }
    const pad = (4 - (off % 4)) % 4; if (pad) { parts.push(new Uint8Array(pad)); off += pad; }
    table[k] = [dtype, a.item, off, count]; parts.push(bytes); off += bytes.length;
  }
  const blob = new Uint8Array(off); let o = 0; for (const p of parts) { blob.set(p, o); o += p.length; }
  return { blob, table, quant };
}

/** Unit vectors (xyz triples) as int8 x 4 (x127, w 0): the packs' N, axis and hull. */
export const n8 = (v: ArrayLike<number>) => { const m = v.length / 3, o = new Int8Array(m * 4); for (let i = 0; i < m; i++) { const l = Math.hypot(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]) || 1; for (let c = 0; c < 3; c++) o[i * 4 + c] = Math.max(-127, Math.min(127, Math.round(v[i * 3 + c] / l * 127))); } return o; };

/** A manifest part: packs written as .bin files beside it, plus any other top-level keys. Returns one line per pack. */
export function writePart(step: string, packs: [string, Record<string, Arr>, Record<string, any>][], extra: Record<string, any> = {}) {
  mkdirSync(join(DATA, 'parts'), { recursive: true });
  const part: Record<string, any> = { packs: {}, ...extra }, report: string[] = [];
  for (const [name, arrays, meta] of packs) {
    const { blob, table, quant } = pack(arrays);
    writeFileSync(join(DATA, name + '.bin'), blob);
    recordOutput(join(DATA, name + '.bin'), source);
    part.packs[name] = { file: name + '.bin', bytes: blob.length, arrays: table, ...(Object.keys(quant).length ? { quant } : {}), ...meta };
    report.push(`${name}: ${Object.entries(table).map(([k, t]) => `${k} ${t[3]}`).join(', ')} (${(blob.length / 1e6).toFixed(2)} MB)`);
  }
  writeFileSync(join(DATA, 'parts', step + '.json'), JSON.stringify(part, null, 1));
  recordOutput(join(DATA, 'parts', step + '.json'), source);
  return report;
}

/** Raw bytes (height maps, masks, volumes) written beside the packs. */
export const writeRaw = (file: string, data: ArrayBufferView) => { mkdirSync(DATA, { recursive: true }); writeFileSync(join(DATA, file), new Uint8Array(data.buffer, data.byteOffset, data.byteLength)); recordOutput(join(DATA, file), source); return data.byteLength; };

/** Join every part into garden.json (packs merged by name; other keys: later parts win, objects merged one level). */
export function mergeManifest() {
  const dir = join(DATA, 'parts'), out: Record<string, any> = { packs: {} };
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    const p = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    for (const [k, v] of Object.entries(p)) {
      if (k === 'packs') Object.assign(out.packs, v);
      else if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object') Object.assign(out[k], v);
      else out[k] = v;
    }
  }
  writeFileSync(join(DATA, 'garden.json'), JSON.stringify(out, null, 1));
  recordOutput(join(DATA, 'garden.json'), [], { note: 'merged from parts/*.json' });
  return out;
}
