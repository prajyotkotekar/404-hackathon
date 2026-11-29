// The haunted sound. Every sound is synthesised with Web Audio: no files to download.
// Off by default (the visible Sound button turns it on). One shared AudioContext, created on the first gesture after
// sound is turned on, suspended while the tab is hidden or sound is off.
//
// Restraint, as the Haunted brief asks: no screams and nothing sudden at full volume. The fear is in slow things:
// a drone that thickens as the 404 closes in, its footsteps getting nearer, breathing when it's right beside you.
// Everything goes through one dark hall reverb (a generated impulse response), so even a button tap sounds like
// it happened in an empty house.

let ctx = null, master = null, verb = null, noiseBuf = null;
let on = false;

function ensure() {
  if (!on) return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.3;
    master.connect(ctx.destination);
    // the hall: 3.2 s of decaying stereo noise, darker towards the end
    const len = Math.floor(ctx.sampleRate * 3.2), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const k = i / len;
        lp += (Math.random() * 2 - 1 - lp) * (0.9 - k * 0.75); // a one-pole lowpass that closes as it decays
        d[i] = lp * Math.pow(1 - k, 2.6);
      }
    }
    const conv = ctx.createConvolver(); conv.buffer = ir;
    verb = ctx.createGain(); verb.gain.value = 0.55;
    verb.connect(conv).connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const n = noiseBuf.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended' && !document.hidden) ctx.resume().catch(() => {});
  return ctx;
}

// Send a voice to the speakers, and some of it to the hall.
function out(node, send = 0.3) {
  node.connect(master);
  if (send > 0) { const s = ctx.createGain(); s.gain.value = send; node.connect(s).connect(verb); }
}

export function setOn(v) {
  on = !!v;
  if (on) { if (ensure()) ambience(true); }
  else if (ctx) { dreadStop(true); ambience(false); ctx.suspend().catch(() => {}); }
}
export function isOn() { return on; }
// Call from any user gesture so a remembered "sound on" can start.
export function wake() { if (on && ensure()) ambience(true); }

// (guarded: server.mjs imports the game, and with it this file, in Node, where there's no document)
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) ctx.suspend().catch(() => {});
  else if (on) ctx.resume().catch(() => {});
});

// ---------- building blocks ----------
function tone(freq, dur, { type = 'sine', vol = 0.3, when = 0, to, attack = 0.008, send = 0.25, detune = 0 } = {}) {
  const c = ensure();
  if (!c) return;
  const now = c.currentTime + when;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.detune.value = detune;
  o.frequency.setValueAtTime(freq, now);
  if (to) o.frequency.exponentialRampToValueAtTime(to, now + dur);
  g.gain.setValueAtTime(0.001, now);
  g.gain.exponentialRampToValueAtTime(Math.min(vol, 0.8), now + attack);
  g.gain.exponentialRampToValueAtTime(0.001, now + dur);
  o.connect(g); out(g, send);
  o.start(now); o.stop(now + dur + 0.05);
}

function noise(dur, { type = 'bandpass', freq = 1000, to, q = 1, vol = 0.2, when = 0, attack = 0.004, send = 0.25 } = {}) {
  const c = ensure();
  if (!c) return;
  const now = c.currentTime + when;
  const s = c.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
  const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(freq, now);
  if (to) f.frequency.exponentialRampToValueAtTime(to, now + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.001, now);
  g.gain.exponentialRampToValueAtTime(Math.min(vol, 0.8), now + attack);
  g.gain.exponentialRampToValueAtTime(0.001, now + dur);
  s.connect(f).connect(g); out(g, send);
  s.start(now, Math.random() * 1.5); s.stop(now + dur + 0.05);
}

// A low bell: FM with an inharmonic ratio, the way a cracked church bell sounds.
function bell(freq, dur, vol, when = 0) {
  const c = ensure();
  if (!c) return;
  const now = c.currentTime + when;
  const car = c.createOscillator(), mod = c.createOscillator(), mg = c.createGain(), g = c.createGain();
  car.frequency.value = freq; mod.frequency.value = freq * 1.41;
  mg.gain.setValueAtTime(freq * 2.2, now); mg.gain.exponentialRampToValueAtTime(freq * 0.05, now + dur);
  mod.connect(mg).connect(car.frequency);
  g.gain.setValueAtTime(0.001, now);
  g.gain.exponentialRampToValueAtTime(vol, now + 0.006);
  g.gain.exponentialRampToValueAtTime(0.001, now + dur);
  car.connect(g); out(g, 0.6);
  car.start(now); mod.start(now); car.stop(now + dur + 0.05); mod.stop(now + dur + 0.05);
}

// ---------- the page's sounds (same names as before, so game.js and main.js call them unchanged) ----------

// The count: a cracked bell tolls each number; the last three ring higher.
export const blip = (high) => { bell(high ? 233 : 196, 1.3, high ? 0.2 : 0.14); };
// A heavy knock on wood (the opening handing over, sound switched on).
export const click = () => {
  noise(0.09, { freq: 190, q: 2.2, vol: 0.5, send: 0.5 });
  tone(82, 0.16, { vol: 0.35, to: 52, send: 0.4 });
};
// Any button or link: a muffled knuckle-tap somewhere in the house, never quite the same twice.
export const tap = () => {
  const p = 0.92 + Math.random() * 0.16;
  noise(0.05, { freq: 420 * p, q: 3, vol: 0.45, send: 0.55 });
  tone(120 * p, 0.08, { vol: 0.22, to: 80 * p, send: 0.4 });
};
// Heartbeat: lub-dub, low and close (dry).
export const beat = () => {
  tone(55, 0.14, { vol: 0.6, to: 40, send: 0.05 }); noise(0.07, { type: 'lowpass', freq: 120, vol: 0.25, send: 0 });
  tone(49, 0.16, { vol: 0.42, when: 0.16, to: 36, send: 0.05 });
};
// Found (or survived): a music box in a minor key, slightly out of tune, fading into the hall.
export const giggle = () => [659.3, 784, 987.8, 932.3, 784, 622.3].forEach((f, i) => {
  tone(f, 0.7, { type: 'triangle', vol: 0.12, when: i * 0.15, detune: (Math.random() - 0.5) * 22, send: 0.7 });
  tone(f * 2.01, 0.25, { vol: 0.03, when: i * 0.15, send: 0.7 });
});
// Wrong spot: something heavy settling.
export const thud = () => { tone(130, 0.28, { vol: 0.42, to: 48, send: 0.45 }); noise(0.12, { type: 'lowpass', freq: 300, vol: 0.2, send: 0.4 }); };
// The page scurrying to a new spot: claws on boards.
export const scurry = () => {
  for (let i = 0, w = 0; i < 9; i++, w += 0.025 + Math.random() * 0.05)
    noise(0.022, { type: 'highpass', freq: 2600 + Math.random() * 1800, vol: 0.09, when: w, send: 0.35 });
};
// Caught: a low dissonant blow and a long fall (a minor second beating against itself). No scream.
export const caught = () => {
  tone(55, 2.2, { vol: 0.35, send: 0.6 }); tone(58.3, 2.2, { vol: 0.3, send: 0.6 });
  tone(220, 1.6, { type: 'sawtooth', vol: 0.06, to: 55, attack: 0.02, send: 0.7 });
  noise(0.5, { type: 'lowpass', freq: 400, to: 60, vol: 0.4, send: 0.6 });
};
// Seen by the hunter: a sting. A low boom under a cluster of close notes that swells and dies.
export const alert = () => {
  tone(70, 1.1, { vol: 0.45, to: 34, send: 0.5 });
  for (const f of [233.1, 246.9, 329.6, 349.2]) tone(f, 1.3, { type: 'sawtooth', vol: 0.025, attack: 0.25, send: 0.8 });
  noise(0.9, { freq: 300, to: 2400, q: 4, vol: 0.06, attack: 0.3, send: 0.8 });
};
// Your own footstep: a soft board, and now and then the board complains.
export const step = () => {
  noise(0.05, { type: 'lowpass', freq: 380, vol: 0.4, send: 0.2 });
  if (Math.random() < 0.12) creak(0.5, 0.04);
};
// Climbing into a hiding spot: a door hinge, slowly.
export function creak(dur = 0.9, vol = 0.09) {
  const c = ensure();
  if (!c) return;
  const now = c.currentTime;
  const o = c.createOscillator(); o.type = 'sawtooth'; // a slow pulse train: each cycle is one click of the hinge
  const n = 24, curve = new Float32Array(n);
  for (let i = 0, f = 22; i < n; i++) { f = Math.max(9, Math.min(60, f + (Math.random() - 0.45) * 12)); curve[i] = f; }
  o.frequency.setValueCurveAtTime(curve, now, dur);
  const b1 = c.createBiquadFilter(); b1.type = 'bandpass'; b1.frequency.value = 950; b1.Q.value = 9;
  const b2 = c.createBiquadFilter(); b2.type = 'bandpass'; b2.frequency.value = 1900; b2.Q.value = 7;
  const g = c.createGain();
  g.gain.setValueAtTime(0.001, now);
  g.gain.exponentialRampToValueAtTime(vol * 6, now + dur * 0.2);
  g.gain.exponentialRampToValueAtTime(0.001, now + dur);
  o.connect(b1).connect(g); o.connect(b2).connect(g); out(g, 0.5);
  o.start(now); o.stop(now + dur + 0.05);
}

// ---------- the house when nothing is happening: wind under the door, very quiet ----------
let amb = null;
function ambience(start) {
  if (start) {
    if (amb || !ctx) return;
    const now = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 480; f.Q.value = 1.6;
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.07; lg.gain.value = 260;
    lfo.connect(lg).connect(f.frequency);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.001, now); g.gain.exponentialRampToValueAtTime(0.13, now + 3);
    s.connect(f).connect(g); out(g, 0.4);
    const hum = ctx.createOscillator(), hg = ctx.createGain(); hum.frequency.value = 41.2; hg.gain.value = 0.04;
    hum.connect(hg).connect(g);
    s.start(now); lfo.start(now); hum.start(now);
    amb = { g, nodes: [s, lfo, hum] };
  } else if (amb) {
    const now = ctx.currentTime, a = amb; amb = null;
    a.g.gain.setTargetAtTime(0.001, now, 0.2);
    a.nodes.forEach((n) => n.stop(now + 1));
  }
}

// ---------- the hunt: a score that follows how close the 404 is ----------
// dread(level, mode): call on every change of the proximity level ('none' when a round starts).
// In "You hide" the 404 is hunting you: drone, its footsteps coming nearer, breathing when it's right there.
// In "You seek" it's quieter: the same drone, thinner, rising as you get warm.
const LV = { none: 0, cold: 1, cool: 2, warm: 3, hot: 4, burning: 5 };
let bed = null;
export function dread(level, mode) {
  const c = ensure();
  if (!c) return;
  const i = LV[level] ?? 0, hunt = mode === 'hide', k = hunt ? 1 : 0.6;
  const now = c.currentTime;
  if (!bed) {
    const g = c.createGain(); g.gain.value = 0.001;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 140; lp.Q.value = 3;
    const a = c.createOscillator(); a.frequency.value = 41.2;                       // E1
    const b = c.createOscillator(); b.type = 'sawtooth'; b.frequency.value = 58.27; // B♭1: the tritone above
    const b2 = c.createOscillator(); b2.type = 'sawtooth'; b2.frequency.value = 58.27; b2.detune.value = 9;
    a.connect(lp); b.connect(lp); b2.connect(lp); lp.connect(g); out(g, 0.35);
    // high strings: three notes a semitone apart, trembling
    const tg = c.createGain(); tg.gain.value = 0.001;
    const trem = c.createGain(); trem.gain.value = 1;
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 5.5; lg.gain.value = 0.5;
    lfo.connect(lg).connect(trem.gain);
    const strings = [622.25, 659.26, 698.46].map((f) => { const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = f; o.connect(trem); return o; });
    trem.connect(tg); out(tg, 0.8);
    const all = [a, b, b2, lfo, ...strings];
    all.forEach((o) => o.start(now));
    bed = { g, lp, tg, all, mode, level: 0, timer: 0, breath: 0 };
  }
  bed.mode = mode; bed.level = i;
  bed.g.gain.setTargetAtTime([0.07, 0.09, 0.12, 0.16, 0.21, 0.27][i] * k, now, 0.6);
  bed.lp.frequency.setTargetAtTime([140, 170, 230, 330, 500, 760][i], now, 0.6);
  bed.tg.gain.setTargetAtTime(Math.max(0.001, [0, 0, 0, 0.02, 0.04, 0.065][i] * k), now, 0.8);
  if (hunt && !bed.timer) footsteps();
}

// The hunter's footsteps: heavy, slow, far away and wet with reverb at first; closer, faster and drier near you.
function footsteps() {
  if (!bed || bed.mode !== 'hide') { if (bed) bed.timer = 0; return; }
  const i = bed.level;
  const gap = [0, 1300, 1050, 850, 680, 560][i];
  if (i >= 1 && on && !document.hidden) {
    const near = i / 5;
    tone(62, 0.22, { vol: 0.08 + near * 0.32, to: 38, send: 0.9 - near * 0.6 });
    noise(0.1, { type: 'lowpass', freq: 160 + near * 240, vol: 0.06 + near * 0.22, send: 0.9 - near * 0.6 });
    if (i >= 4 && Date.now() > bed.breath) { breathe(i === 5 ? 0.09 : 0.055); bed.breath = Date.now() + 2600; }
  }
  bed.timer = setTimeout(footsteps, gap || 700);
}

// Breathing: a slow inhale and a longer exhale, close to your ear.
function breathe(vol) {
  noise(0.8, { freq: 700, to: 1100, q: 1.3, vol, attack: 0.55, send: 0.15 });
  noise(1.1, { freq: 900, to: 520, q: 1.1, vol: vol * 0.9, attack: 0.35, when: 0.9, send: 0.15 });
}

// The round is over (or sound went off): let the score die away.
export function dreadStop(now_) {
  if (!bed) return;
  const b = bed; bed = null;
  clearTimeout(b.timer);
  if (!ctx) return;
  const t = ctx.currentTime, fade = now_ ? 0.05 : 0.8;
  b.g.gain.setTargetAtTime(0.001, t, fade); b.tg.gain.setTargetAtTime(0.001, t, fade);
  b.all.forEach((o) => o.stop(t + fade * 5 + 0.1));
}
