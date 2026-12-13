// Japanese garden — sound, all made by Daedala from what makes it (daedala/sound; no recordings): the waterfall (its bubbles
// by the flow and the drop) and the stream's babble, placed in space as you walk (louder near, duller far off, from their
// side); wind in the leaves (flutter and the twigs' tone, rising with the wind); rain on the leaves and on the veranda's
// roof; a glass wind bell; the knock of the bamboo deer scarer (a pipe closed at the node); footsteps on what you walk on;
// birds by day (more in spring and summer) and crickets on warm nights (chirping at the rate the warmth sets).
// The voices are made when sound is first switched on, a few at a time, so the page does not stall.
import { createSoundscape, distanceGain, pathCutoff, fallingWater, babble, rain, windInLeaves, windBell, bambooKnock, footstep, crickets, birdSong, addBubble } from 'daedala/sound';

const FALL = { flow: 0.012, drop: 1.4, width: 0.9 };                  // the fall at its usual flow (m^3/s), its drop and lip (m)
const BELLS = [1568, 1760, 2093, 2349, 2637];                          // a pentatonic handful, G6..E7
const SURFACES = ['gravel', 'stone', 'wood', 'moss', 'earth'];

export function makeAudio() {
  let ctx = null, sc = null, on = false, nextBell = 0, nextBird = 0, nextStep = 0, building = false;
  const shots = { bell: [], knock: [], step: {}, song: { warbler: [], tit: [], sparrow: [], whiteEye: [] }, plop: [], click: [] };
  const pick = list => list.length ? list[(Math.random() * list.length) | 0] : null;
  // the voices, made one at a time between frames
  function start() {
    ctx = new (window.AudioContext || window.webkitAudioContext)(); sc = createSoundscape(ctx);
    const SR = ctx.sampleRate, jobs = [
      () => sc.loop('fall', fallingWater({ sampleRate: SR, seconds: 5, ...FALL, seed: 11 }).samples),
      () => sc.loop('stream', babble({ sampleRate: SR, seconds: 5, speed: 0.45, width: 0.7, depth: 0.08, seed: 12 }).samples),
      () => sc.loop('wind', windInLeaves({ sampleRate: SR, seconds: 7, speed: 4, gust: 0.3, twig: 0.005, seed: 13 }).samples),
      () => sc.loop('rainLeaves', rain({ sampleRate: SR, seconds: 4, rate: 5, surface: 'leaves', area: 1.5, seed: 14 }).samples),
      () => sc.loop('rainRoof', rain({ sampleRate: SR, seconds: 4, rate: 5, surface: 'roof', area: 1.5, seed: 15 }).samples),
      () => sc.loop('crickets', crickets({ sampleRate: SR, seconds: 6, temperature: 23, count: 3, seed: 16 }).samples),
      () => { BELLS.forEach((f, i) => shots.bell.push(sc.buffer(windBell({ sampleRate: SR, pitch: f, kind: 'glass', seed: 20 + i }).samples))); },
      () => { for (let i = 0; i < 3; i++) shots.knock.push(sc.buffer(bambooKnock({ sampleRate: SR, length: 0.28, radius: 0.035, seed: 30 + i }).samples)); },
      () => { for (const s of SURFACES) shots.step[s] = [0, 1, 2, 3].map(i => sc.buffer(footstep({ sampleRate: SR, surface: s, weight: 0.55, board: 170, seed: 40 + i }).samples)); },
      () => { for (const k of Object.keys(shots.song)) for (let i = 0; i < 3; i++) shots.song[k].push(sc.buffer(birdSong({ sampleRate: SR, kind: k, seed: 60 + i }).samples)); },
      () => { for (let i = 0; i < 3; i++) { const o = new Float32Array(Math.round(SR * 0.4)); addBubble(o, SR, 0, 0.004 + i * 0.0015, 1, 0.35); addBubble(o, SR, Math.round(SR * 0.03), 0.0025, 0.4, 0.3); shots.plop.push(sc.buffer(o)); } },   // a pebble into water: the big bubble it drags under
      () => { for (let i = 0; i < 3; i++) shots.click.push(sc.buffer(footstep({ sampleRate: SR, surface: 'stone', weight: 0.35, seed: 80 + i }).samples)); },
    ];
    building = true;
    const next = () => { const job = jobs.shift(); if (!job) { building = false; return; } job(); setTimeout(next, 0); };
    next();
  }
  function setOn(v) {
    if (v && !ctx) start();
    on = v; if (!ctx) return;
    sc.setOn(v, 1.2);
  }
  /** Every frame. L: {fallFlow (1 = its usual flow), fallDist, fallPan, streamDist, streamPan, rain 0..1, night 0..1, season 0..4, walking (m/s), underRoof,
   *  surface (optional: what you walk on, 'gravel' | 'stone' | 'wood' | 'moss' | 'earth')}; wind 0..1.5; gust 0..1 */
  function update(L, wind, gust) {
    if (!on || !sc) return;
    const t = ctx.currentTime;
    // the fall: its sound power goes with the flow (and the drop), so its loudness with the square root; leaves in between dull it
    sc.set('fall', { gain: 0.55 * Math.sqrt(L.fallFlow ?? 1) * distanceGain(L.fallDist, 2.2) + 0.01, pan: L.fallPan, cutoff: pathCutoff(L.fallDist, 0.05) });
    sc.set('stream', { gain: 0.09 * distanceGain(L.streamDist, 1.2, 'line'), pan: L.streamPan, cutoff: pathCutoff(L.streamDist, 0.05) });
    const w = Math.min(1, wind * (0.35 + 0.65 * gust));
    sc.set('wind', { gain: 0.02 + 0.3 * w * w, rate: 0.75 + 0.5 * w, cutoff: 900 + 8000 * w }, 0.4);      // faster wind: higher flutter and tone
    sc.set('rainLeaves', { gain: 0.12 * (L.rain || 0) }, 0.6); sc.set('rainRoof', { gain: (L.underRoof ? 0.22 : 0.05) * (L.rain || 0) }, 0.6);
    const sv = L.season ?? 2, warm = Math.max(0, 1 - Math.abs(sv - 1.4) / 1.3), snowy = sv > 2.6 && sv < 3.6;
    sc.set('crickets', { gain: 0.05 * (L.night || 0) * warm * (1 - (L.rain || 0)) }, 1.5);
    if (t > nextBell) { if (nextBell > 0 && wind > 0.05) ring(0.5 + 0.5 * Math.min(1, wind)); nextBell = t + (5 + Math.random() * 16) / (0.35 + Math.min(1.2, wind)); }
    // birds: by day, not in rain; busiest in spring, quiet in winter
    const birds = (1 - Math.min(1, (L.night || 0) * 2.5)) * (1 - (L.rain || 0)) * (snowy ? 0.15 : sv < 0.8 || sv > 3.6 ? 1 : sv < 1.8 ? 0.7 : 0.4);
    if (t > nextBird) {
      if (nextBird > 0 && Math.random() < birds) { const spring = sv < 0.8 || sv > 3.6, k = Math.random(), kind = k < (spring ? 0.4 : 0.15) ? 'warbler' : k < 0.6 ? 'tit' : k < 0.85 ? 'sparrow' : 'whiteEye', b = pick(shots.song[kind]);
        if (b) sc.play(b, { gain: 0.07 * (0.25 + Math.random() * 0.75), pan: Math.random() * 1.6 - 0.8, cutoff: 6000 + Math.random() * 8000 }); }
      nextBird = t + 2.5 + Math.random() * 7;
    }
    if ((L.walking || 0) > 0.3 && t > nextStep) {
      const s = L.surface ?? (L.underRoof ? 'wood' : 'moss'), b = pick(shots.step[s] ?? shots.step.moss ?? []);
      if (b) sc.play(b, { gain: s === 'gravel' ? 0.16 : 0.2, rate: 0.95 + Math.random() * 0.1 });
      nextStep = t + 0.62 / Math.min(2.2, L.walking / 1.3);
    }
  }
  /** The deer scarer's knock. pan -1..1, gain 0..1 */
  function knock(gain = 1, pan = 0) { const b = on && pick(shots.knock); if (b) sc.play(b, { gain: 0.9 * gain, pan }); }
  /** A pebble into water: the ring of the bubble it drags under. */
  function plop(gain = 1, pan = 0) { const b = on && pick(shots.plop); if (b) sc.play(b, { gain: 0.5 * gain, pan }); }
  /** Stone on stone: a dry click. */
  function click(gain = 1, pan = 0) { const b = on && pick(shots.click); if (b) sc.play(b, { gain: 0.45 * gain, pan, rate: 1.8 + Math.random() * 0.6 }); }
  function ring(strength = 1) { const b = on && pick(shots.bell); if (b) { sc.play(b, { gain: 0.16 * strength }); if (Math.random() < 0.45) sc.play(pick(shots.bell), { gain: 0.12 * strength, when: 0.12 + Math.random() * 0.25 }); } }
  return { setOn, update, knock, plop, click, ring, get on() { return on; }, get ready() { return !!sc && !building; } };
}
