// Japanese garden — how you move: you stand in the garden and look around from where you are, on Daedala's walker
// (daedala/walk). Drag to look, scroll (or pinch) to step forward and back, W A S D / arrow keys to walk (Shift to stride),
// double-click the ground to walk there. Eyes stay a set height above whatever you stand on. With the collider (collide.js)
// the walker is an upright capsule against the garden's real triangles: it steps up onto anything knee-high or lower
// (stepping stones, flat stones, low boulders) and slides round everything taller (stones, trunks, bamboo, shrubs, lantern,
// basin, posts). What is the garden's own is here: the floor (the deck and the bridge count as ground, the pond's surface
// is where you would stop), where you may stand (inside the fence, on the shore, the deck within its posts), and the discs
// round the tall stones used until the collider is ready.
import { createWalker } from 'daedala/walk';

export function makeWalker(camera, dom, { heightAt, shoreAt, layout, waterY, stones = [], collider = null, onInput = () => {}, surfaceAt = null }) {
  const G = layout.garden, V = layout.veranda, B = layout.bridge;
  const deckY = heightAt(0, V.z) - 0.02 + V.height;
  const onDeck = (x, z) => z > V.z - 0.05 && x > V.xmin && x < V.xmax;
  const onBridge = (x, z) => {                                         // within half a slab's width of the line the bridge follows
    const ax = B.a[0], az = B.a[1], bx = B.b[0], bz = B.b[1], ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez;
    const t = Math.min(1.06, Math.max(-0.06, ((x - ax) * ex + (z - az) * ez) / L2));
    return Math.hypot(x - ax - ex * t, z - az - ez * t) < 0.5;
  };
  const baseAt = (x, z) => onDeck(x, z) ? deckY : onBridge(x, z) ? Math.max(B.top, heightAt(x, z)) : Math.max(heightAt(x, z), waterY);
  const canStand = (x, z) => {
    if (x < G.xmin + 0.55 || x > G.xmax - 0.55 || z < G.zmin + 0.55 || z > V.z + V.depth - 0.4) return false;
    if (z > V.z && !(x > V.xmin + 0.3 && x < V.xmax - 0.3)) return false;
    return onDeck(x, z) || onBridge(x, z) || shoreAt(x, z) > -0.08;
  };
  // before the collider is ready: the tall stones as discs to walk round
  const blockers = stones.filter(r => r.size && r.kind !== 'flat' && r.top - heightAt(r.x, r.z) > 0.3).map(r => ({ x: r.x, z: r.z, r: Math.max(0.16, r.size * (r.kind === 'tall' ? 0.3 : 0.4)) }));
  const walker = createWalker(camera, dom, {
    collider: collider?.core ?? collider, floorAt: baseAt, exactFloor: (x, z) => onDeck(x, z) || onBridge(x, z), canStand, terrainAt: heightAt, blockers, onInput,
    stepUp: 0.34, radius: 0.2, eye: 1.55,
  });
  walker.baseAt = baseAt;                                              // the plain ground (the capture tool films walks on it)
  // what your feet are on, for the footsteps: boards on the deck and the bridge, stone on a stone, else the ground's own kind
  // (surfaceAt(x, z) -> 'gravel' | 'moss' | 'earth' from the ground's masks, if the page gives it; moss without)
  Object.defineProperty(walker, 'surface', { get() { const q = walker.position, u = walker.underfoot;
    return onDeck(q.x, q.z) || onBridge(q.x, q.z) || u === 'bridge' || u === 'veranda' ? 'wood' : u === 'stone' ? 'stone' : surfaceAt ? surfaceAt(q.x, q.z) : 'moss'; } });
  return walker;
}
