// Small life for the garden as glTF: a red autumn darter (dragonfly), a butterfly, and a glass wind bell (furin) with its paper
// strip as a child node. Wings carry _WING (-1 left, +1 right, 0 body; the page beats them about the body's axis x = 0).
// Bodies point +z, y up. The wings are shaped (a dragonfly's narrow, nodus-kinked blades; a butterfly's rounded fore and hind wings), not plain.
import { graph } from 'daedala';

// A creature: ellipsoids for the body, wings as thin blades from roots along x (side +1 or -1).
//   body: [[centre], [rx, ry, rz]]; wings: [root, length, width, sweep (z per x), side, lift (y at the tip), shape]
const creature = ({ kit, params: p }) => {
  const m = kit.mesh(), TAU = kit.TAU;
  for (const [c, r] of p.body) m.add(kit.ellipsoid(c, r, { seg: 10, rings: 6, mat: p.mat }));
  for (const [root, length, width, sweep, side, lift, shape] of p.wings) {
    const n = 12, top = [], bot = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      // half-chord along the span: a rounded blade, or a dragonfly's: narrow at the root, widest near the nodus, a blunt tip
      const w = shape === 'darter' ? width * 0.5 * (0.45 + 0.55 * Math.sin(Math.PI * Math.min(1, t * 0.95 + 0.04)) ** 0.6) * (1 - 0.35 * t ** 6)
        : shape === 'fore' ? width * 0.5 * Math.sin(Math.PI * Math.min(1, t ** 0.7 * 0.98 + 0.02)) ** 0.55
        : width * 0.5 * Math.sin(Math.PI * t ** 0.75) ** 0.8;
      const lead = shape === 'fore' ? 0.18 * width * t * t : 0;                                     // a butterfly's forewing sweeps its leading edge forward
      const x = root[0] + side * length * t, y = root[1] + lift * t + 0.0008 * Math.sin(Math.PI * t), z = root[2] + sweep * length * t + lead;
      top.push(m.vert([x, y, z + w])); bot.push(m.vert([x, y, z - w]));
    }
    for (let i = 0; i < n; i++) m.face(side > 0 ? [top[i], bot[i], bot[i + 1], top[i + 1]] : [top[i], top[i + 1], bot[i + 1], bot[i]], p.mat);
    m.tag('wing', side, [...top, ...bot]);
  }
  return m.part(p.name).build({ uvs: false });
};

// The wind bell: a glass dome open below with a flared lip, the cord through it, a glass bead, the hanging cord above.
const furin = ({ kit }) => {
  const m = kit.mesh(), seg = 20, rings = 12, R = 0.036, I = [];
  for (let i = 0; i <= rings; i++) {                                                             // a sphere cut below z = -0.012 (z up here; turned at the end)
    const th = Math.PI * i / rings, z = R * Math.cos(th); if (z < -0.0121) break;
    const zz = z * 1.05, k = 1 + 0.12 * Math.max(0, -zz / 0.012), r = R * Math.sin(th) * k;
    I.push(i === 0 ? new Array(seg).fill(m.vert([0, 0, zz])) : Array.from({ length: seg }, (_, j) => m.vert([r * Math.cos(kit.TAU * j / seg), r * Math.sin(kit.TAU * j / seg), zz])));
  }
  m.quads(I, 'glass', { wrap: true, flip: true });
  m.add(kit.tube([[0, 0, -0.0125 - 0.0425], [0, 0, -0.0125 + 0.0425]], 0.0006, { sides: 5, mat: 'glass', caps: false }));     // the cord through the bell
  m.add(kit.ellipsoid([0, 0, -0.004], [0.0045, 0.0045, 0.0045], { seg: 8, rings: 5, mat: 'glass' }));                       // the clapper bead
  m.add(kit.tube([[0, 0, 0.035], [0, 0, 0.085]], 0.0006, { sides: 5, mat: 'glass', caps: false }));                        // the hanging cord
  return m.zUp().part('furin').build({ uvs: false });
};
// the paper strip (tanzaku): 3 x 14 cm, hanging from its top edge at its node's origin, which sits 5.8 cm under the bell's
const paper = ({ kit }) => {
  const m = kit.mesh(), rows = Array.from({ length: 7 }, (_, i) => [[-0.015, -0.058 - 0.14 * i / 6, 0], [0.015, -0.058 - 0.14 * i / 6, 0]]);
  m.grid(rows, 'tanzaku');
  return m.part('furin_paper').build({ uvs: false });
};

export const DRAGONFLY = { name: 'dragonfly', mat: 'dragonfly',                                  // 5.5 cm long, 9 cm across
  body: [[[0, 0, 0.012], [0.0045, 0.0045, 0.0045]], [[0, 0, 0.002], [0.004, 0.0045, 0.008]], [[0, -0.0005, -0.022], [0.0016, 0.0016, 0.019]]],
  wings: [[[0.002, 0.003, 0.004], 0.044, 0.011, 0.06, 1, 0.004, 'darter'], [[-0.002, 0.003, 0.004], 0.044, 0.011, 0.06, -1, 0.004, 'darter'],
    [[0.002, 0.003, -0.003], 0.041, 0.013, -0.12, 1, 0.003, 'darter'], [[-0.002, 0.003, -0.003], 0.041, 0.013, -0.12, -1, 0.003, 'darter']] };
export const BUTTERFLY = { name: 'butterfly', mat: 'butterfly',                                  // 5.5 cm across
  body: [[[0, 0, 0.0], [0.0016, 0.0016, 0.011]]],
  wings: [[[0.001, 0.001, 0.004], 0.028, 0.026, 0.25, 1, 0.0, 'fore'], [[-0.001, 0.001, 0.004], 0.028, 0.026, 0.25, -1, 0.0, 'fore'],
    [[0.001, 0.001, -0.003], 0.021, 0.024, -0.45, 1, 0.0, 'hind'], [[-0.001, 0.001, -0.003], 0.021, 0.024, -0.45, -1, 0.0, 'hind']] };

export function buildLife(g: any, file: string) {
  const parts = [g.generate('life_dragonfly', { params: DRAGONFLY, code: creature }), g.generate('life_butterfly', { params: BUTTERFLY, code: creature }),
    g.generate('life_furin', { code: furin }), g.generate('life_furin_paper', { code: paper })];
  return g.export('life_glb', parts, { file, parts: 'part', material: 'mat', attributes: ['wing'],
    nodes: { furin_paper: { parent: 'furin', translation: [0, -0.058, 0] } },
    materials: { dragonfly: { color: [0.75, 0.12, 0.05], doubleSided: true }, butterfly: { color: [0.95, 0.9, 0.55], doubleSided: true },
      glass: { color: [0.75, 0.9, 0.95], roughness: 0.05, opacity: 0.45, doubleSided: true }, tanzaku: { color: [0.93, 0.90, 0.80], doubleSided: true } } });
}

export default graph('garden-life', g => {
  const df = g.generate('life_dragonfly', { params: DRAGONFLY, code: creature }), bf = g.generate('life_butterfly', { params: BUTTERFLY, code: creature });
  g.assert('dragonfly_size', df, { expect: ['abs(bbox.size.x - 0.09) < 0.01', 'abs(bbox.size.z - 0.055) < 0.01'] });
  g.assert('butterfly_span', bf, { expect: 'abs(bbox.size.x - 0.058) < 0.01' });
});
