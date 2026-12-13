// Japanese garden — the camera on a path (Daedala's daedala/solvers/path).
// A tour is a list of keys: where the eye is and what it looks at, and how fast to go there. Daedala makes the path: a
// centripetal Catmull-Rom curve through the eye points, pushed off anything solid (the clearance comes from the same
// triangles walking and clicks use: the eye keeps 0.35 m from stones, trunks, props and the fence), smoothed as far as the
// obstacles allow, timed by arc length with a monotone cubic (an even pace that slows smoothly where a key says), and a gaze
// on a critically damped spring, so the camera never snaps round. Clearance is planned into the path, not checked afterwards.
// Any touch hands the camera back to walking.
//   K adds the current view as a key, Backspace removes the last, P plays what you have recorded; the address bar then
//   carries the path (?tour=x,y,z,tx,ty,tz;...) so it can be shared. ?tour=1 starts the garden's own tour.
import * as THREE from 'three/webgpu';
import { makePath, playPath, motion } from 'daedala/solvers/path';

// The garden's own round: veranda, stepping stones, the pebble beach, over the bridge, up the stream to the fall, round by
// the pine, the lantern and the stone court, and home. p = eye, q = what it looks at, v = pace here (1 = cruising).
export const ROUND = [
  { p: [3.6, 1.5, 12.9], q: [-0.2, 0.8, 0.0], v: 0.7 },
  { p: [1.25, 1.62, 10.3], q: [0.0, 0.5, 4.6] },
  { p: [0.0, 1.58, 7.5], q: [-1.6, 0.2, 3.0] },
  { p: [-1.3, 1.25, 5.5], q: [-4.0, 0.0, 1.0] },
  { p: [-2.5, 0.72, 4.5], q: [-5.6, 0.05, 0.2], v: 0.55 },
  { p: [0.3, 1.5, 3.7], q: [1.0, 0.4, 0.2] },
  { p: [1.1, 1.78, 1.3], q: [3.6, 0.1, -3.0] },
  { p: [1.25, 1.62, -2.7], q: [5.9, 0.15, -2.3] },
  { p: [4.35, 0.8, -0.95], q: [6.7, 0.42, -3.7], v: 0.55 },
  { p: [6.15, 1.25, -2.35], q: [7.7, 0.75, -5.5], v: 0.7 },
  { p: [7.3, 1.72, -4.9], q: [9.5, 1.45, -8.5], v: 0.7 },
  { p: [8.55, 2.02, -6.95], q: [10.0, 1.78, -9.2], v: 0.5 },
  { p: [7.5, 2.6, -6.1], q: [8.9, 1.2, -7.6], v: 0.6 },          // drawing back from the fall, and round: the gaze swings by way of the stream below
  { p: [6.2, 3.2, -5.4], q: [7.2, 0.7, -4.9], v: 0.7 },
  { p: [4.6, 3.4, -4.9], q: [5.2, 0.2, -2.0] },
  { p: [2.6, 3.2, -4.6], q: [0.6, 0.2, -1.2] },
  { p: [0.2, 2.9, -4.2], q: [-3.6, 0.6, -3.4] },
  { p: [-3.7, 2.45, -3.1], q: [-8.2, 2.3, -7.1], v: 0.8 },
  { p: [-5.1, 1.55, 2.7], q: [-6.9, 0.6, 0.9], v: 0.7 },
  { p: [-6.5, 1.5, 9.4], q: [-8.6, 0.3, 7.6] },
  { p: [-2.0, 1.6, 12.4], q: [0.4, 0.8, 4.0] },
];

export function makeTour({ walker, onChange = () => {}, cruise = 0.95, collider = null }) {
  let path = null, playing = false, clock = 0, name = '';
  const mine = [];                                                    // the keys the visitor has recorded
  const P = new THREE.Vector3(), Q = new THREE.Vector3();
  // room round the eye: the nearest solid triangle (stones, wood, props, fence) through the collider, when it is built
  const WANT = 0.35, clearance = () => {
    const core = collider?.core; if (!core) return undefined;
    return { slack(p) { const n = core.nearest(p, WANT + 0.6); if (!n) return [Infinity, [0, 1, 0]]; const d = [p[0] - n.point[0], p[1] - n.point[1], p[2] - n.point[2]], l = Math.hypot(...d) || 1; return [n.distance - WANT, d.map(c => c / l)]; } };
  };
  /** Keys -> a timed path: each key's time from the distance to it at its pace (1 = cruising, about a metre a second). */
  function build(keys, closed) {
    const ks = closed ? [...keys, keys[0]] : keys.slice(), keyed = []; let t = 0;
    ks.forEach((k, i) => {
      if (i) { const a = ks[i - 1], d = Math.hypot(k.p[0] - a.p[0], k.p[1] - a.p[1], k.p[2] - a.p[2]), v = cruise * ((a.v ?? 1) + (k.v ?? 1)) / 2; t += d / Math.max(v, 0.1); }
      keyed.push([t, k.p.slice(), k.q.slice()]);
    });
    const t0 = performance.now(), built = makePath({ keys: keyed, clearance: clearance(), spacing: 0.6, iterations: 300, passes: 80, hz: 30, gaze: 2.4 });
    const pt = { closed, keys, made: built, play: playPath(built), end: built.end, total: built.samples.reduce((a, s, i, S) => a + (i ? Math.hypot(s[1] - S[i - 1][1], s[2] - S[i - 1][2], s[3] - S[i - 1][3]) : 0), 0), ms: performance.now() - t0 };
    pt.report = built.report;
    return pt;
  }
  /** Eye and gaze at time T along the path. */
  function at(pt, T, eye, gaze) { const r = pt.play(pt.closed ? ((T % pt.end) + pt.end) % pt.end : Math.max(0, Math.min(pt.end, T))); eye.set(...r.eye); gaze.set(...r.look); return 1; }
  function play(keys, closed, label) {
    if (!keys || keys.length < 2) return false;
    path = build(keys, closed); clock = 0; playing = true; name = label; onChange(true, name); return true;
  }
  function stop(release = true) { if (!playing) return; playing = false; if (release) walker.release(); onChange(false, name); }
  function update(dt) {
    if (!playing) return false;
    clock += dt;
    if (!path.closed && clock >= path.end) { at(path, path.end, P, Q); walker.pose(P, Q); stop(); return false; }
    at(path, clock, P, Q); walker.pose(P, Q); return true;
  }
  // ---- recording, and the address bar
  const round2 = v => Math.round(v * 100) / 100;
  const encode = keys => keys.map(k => [...k.p, ...k.q].map(round2).join(',')).join(';');
  const decode = str => str.split(';').map(t => t.split(',').map(Number)).filter(a => a.length === 6 && a.every(Number.isFinite)).map(a => ({ p: a.slice(0, 3), q: a.slice(3) }));
  function share() { const u = new URL(location.href); if (mine.length >= 2) u.searchParams.set('tour', encode(mine)); else u.searchParams.delete('tour'); history.replaceState(null, '', u.toString().replace(/%2C/g, ',').replace(/%3B/g, ';')); }
  function addKey() { const p = walker.position, q = walker.lookTarget(new THREE.Vector3(), 4); mine.push({ p: [p.x, p.y, p.z], q: [q.x, q.y, q.z] }); share(); return mine.length; }
  function dropKey() { mine.pop(); share(); return mine.length; }
  function load(str) { mine.length = 0; mine.push(...decode(str)); return mine.length; }

  return { update, stop, addKey, dropKey, load, build, at, ROUND,
    playRound() { return play(ROUND, true, 'round'); }, playMine() { return play(mine, false, 'mine'); },
    get playing() { return playing; }, get keys() { return mine; }, get name() { return name; }, get progress() { return path ? (clock % path.end) / path.end : 0; }, get path() { return path; }, motion: () => path ? motion(path.play, path.end) : null, get length() { return path ? path.total : 0; } };
}
