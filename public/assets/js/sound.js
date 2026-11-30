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

// Send a voice to the speakers (or to dest, e.g. a panner on its way there), and some of it to the hall.
function out(node, send = 0.3, dest = master) {
  node.connect(dest);
  if (send > 0) { const s = ctx.createGain(); s.gain.value = send; node.connect(s).connect(verb); }
}

export function setOn(v) {
  on = !!v;
  if (on) { if (ensure()) ambience(true); }
  else if (ctx) { ambience(false); dreadStop(true); ctx.suspend().catch(() => {}); }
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
function tone(freq, dur, { type = 'sine', vol = 0.3, when = 0, to, attack = 0.008, send = 0.25, detune = 0, dest } = {}) {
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
  o.connect(g); out(g, send, dest);
  o.start(now); o.stop(now + dur + 0.05);
}

function noise(dur, { type = 'bandpass', freq = 1000, to, q = 1, vol = 0.2, when = 0, attack = 0.004, send = 0.25, dest } = {}) {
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
  s.connect(f).connect(g); out(g, send, dest);
  s.start(now, Math.random() * 1.5); s.stop(now + dur + 0.05);
}

// A short-lived stereo panner for one sound, -1 left .. 1 right (falls back to the centre where there's none).
function panner(pan) {
  if (!ctx.createStereoPanner) return master;
  const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); p.connect(master);
  setTimeout(() => p.disconnect(), 3000);
  return p;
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
// Caught: the hunter lunges (a rush of air), a blade slashes (a bright hiss with a short metallic ring), the blow
// lands (a deep thud), and a dissonant brass stab falls away under a long low minor second. Sharp and final, but
// short, with no scream.
export const caught = () => {
  noise(0.16, { freq: 500, to: 3200, q: 1.4, vol: 0.32, attack: 0.1, send: 0.2 });                       // lunge
  noise(0.09, { type: 'highpass', freq: 3800, to: 1400, vol: 0.55, when: 0.13, attack: 0.003, send: 0.35 }); // slash
  for (const [f, v] of [[2960, 0.08], [4170, 0.055], [5630, 0.03]]) tone(f, 0.45, { vol: v, when: 0.14, attack: 0.002, send: 0.5 }); // the blade rings
  tone(118, 0.42, { vol: 0.8, to: 36, when: 0.16, attack: 0.004, send: 0.3 });                            // the blow
  tone(72, 0.5, { vol: 0.6, to: 30, when: 0.16, attack: 0.004, send: 0.2 });
  noise(0.22, { type: 'lowpass', freq: 520, to: 90, vol: 0.65, when: 0.16, attack: 0.003, send: 0.3 });
  for (const [f, d] of [[98, 0], [103.8, 6], [146.8, -4]]) tone(f, 1.4, { type: 'sawtooth', vol: 0.11, to: f * 0.84, when: 0.17, attack: 0.012, detune: d, send: 0.6 }); // stab, falling
  tone(55, 2.4, { vol: 0.28, when: 0.2, attack: 0.08, send: 0.6 }); tone(58.3, 2.4, { vol: 0.24, when: 0.2, attack: 0.08, send: 0.6 });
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

// ---------- the house when nothing is happening: steady rain outside, a little wind under the door ----------
// The rain is two long stereo loops made once (7.3 s and 9.1 s, so together they only line up every few minutes):
// a soft pink-noise hiss with hundreds of separate drops in it, each with its own pitch, size and side. Each loop's
// end is crossfaded into its start, so it never clicks or gaps, and nothing about it rises and falls: it's one
// continuous fall of rain. (The old wind swept its filter down to almost nothing every 14 s; that was the "breaking".)
let amb = null, rainBufs = null, hush = false;
const RAIN = 0.85, WIND = 0.04; // the house's levels: rain quiet and in the background
// During a round only the game is heard: the rain and wind fade out, and come back when the round ends.
function houseQuiet(v) {
  hush = v;
  if (!amb || !ctx) return;
  const now = ctx.currentTime;
  amb.gains.forEach((g, i) => { g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(v ? 0.001 : [WIND, RAIN][i], now, v ? 0.25 : 0.8); });
}
function rainBuffer(sec) {
  const sr = ctx.sampleRate, len = Math.floor(sr * sec), X = Math.floor(sr * 0.4); // X: the crossfade at the loop
  const b = ctx.createBuffer(2, len, sr);
  const tmp = [new Float32Array(len + X), new Float32Array(len + X)];
  for (const d of tmp) { // pink noise (Paul Kellet's filter): the hiss of rain on everything
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + w * 0.5362) * 0.032; // a thin hiss, so the drops come through clearly
    }
  }
  for (let k = 0; k < 2; k++) { // fold the overhang back over the start: a seamless loop
    const d = b.getChannelData(k), t = tmp[k];
    for (let i = 0; i < len; i++) d[i] = t[i];
    for (let i = 0; i < X; i++) { const m = i / X; d[i] = t[i] * m + t[len + i] * (1 - m); }
  }
  // the drops: a quick decaying ping each, high and small mostly, now and then a fat low plop; any side
  const L = b.getChannelData(0), R = b.getChannelData(1), n = Math.floor(sec * 55);
  for (let j = 0; j < n; j++) {
    const at = Math.floor(Math.random() * len), plop = Math.random() < 0.14;
    const f = plop ? 500 + Math.random() * 700 : 1800 + Math.random() * 5200, tau = (plop ? 0.012 : 0.0035) * (0.6 + Math.random() * 0.8);
    const amp = (plop ? 0.05 : 0.03) * (0.25 + Math.pow(Math.random(), 2.2) * 1.6), pan = Math.random();
    const gl = amp * Math.sqrt(1 - pan), gr = amp * Math.sqrt(pan), steps = Math.floor(tau * 6 * sr);
    for (let i = 0; i < steps; i++) {
      const e = Math.exp(-i / (tau * sr)) * Math.sin((2 * Math.PI * f * i) / sr), q = (at + i) % len; // wraps round the loop
      L[q] += e * gl; R[q] += e * gr;
    }
  }
  return b;
}
function ambience(start) {
  if (start) {
    if (amb || !ctx) return;
    const now = ctx.currentTime;
    rainBufs ||= [rainBuffer(7.3), rainBuffer(9.1)];
    // rain: both loops -> trim the rumble below and the fizz above -> a touch of presence around 4 kHz
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 260;
    const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 4200; pk.Q.value = 0.7; pk.gain.value = 3;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 9500;
    const rain = ctx.createGain(); rain.gain.setValueAtTime(0.001, now); if (!hush) rain.gain.exponentialRampToValueAtTime(RAIN, now + 2.5);
    const srcs = rainBufs.map((buf, i) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.connect(hp); s.start(now, i * 3.1); return s; });
    hp.connect(pk).connect(lp).connect(rain); out(rain, 0.07); // mostly dry: crisp drops, not a wash
    // on the roof: the same rain, deep and soft (kept low so it doesn't muddy the drops)
    const roof = ctx.createBiquadFilter(); roof.type = 'lowpass'; roof.frequency.value = 320;
    const rg = ctx.createGain(); rg.gain.value = 0.35; srcs[1].connect(roof).connect(rg).connect(rain);
    // wind under the door, much quieter now, and it never dies away
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 520; f.Q.value = 1.4;
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.07; lg.gain.value = 140;
    lfo.connect(lg).connect(f.frequency);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.001, now); if (!hush) g.gain.exponentialRampToValueAtTime(WIND, now + 3);
    s.connect(f).connect(g); out(g, 0.4);
    const hum = ctx.createOscillator(), hg = ctx.createGain(); hum.frequency.value = 41.2; hg.gain.value = 0.06;
    hum.connect(hg).connect(g);
    s.start(now); lfo.start(now); hum.start(now);
    amb = { gains: [g, rain], nodes: [s, lfo, hum, ...srcs] };
  } else if (amb) {
    const now = ctx.currentTime, a = amb; amb = null;
    a.gains.forEach((g) => g.gain.setTargetAtTime(0.001, now, 0.2));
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
  if (!hush) houseQuiet(true); // a round is on: only the game's sounds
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
    bed = { g, lp, tg, all, mode, level: 0 };
  }
  bed.mode = mode; bed.level = i;
  bed.g.gain.setTargetAtTime([0.07, 0.09, 0.12, 0.16, 0.21, 0.27][i] * k, now, 0.6);
  bed.lp.frequency.setTargetAtTime([140, 170, 230, 330, 500, 760][i], now, 0.6);
  bed.tg.gain.setTargetAtTime(Math.max(0.001, [0, 0, 0, 0.02, 0.04, 0.065][i] * k), now, 0.8);
}

// The hunter's footsteps, one per real step it takes (game.js calls this as it walks, in "You hide").
// near: 0 (far, through walls) .. 1 (right beside you). pan: -1 it's to your left .. 1 to your right.
// Each step is a heel strike (a low thump) then the sole rolling off (a short scuff), alternating feet. Far away it
// is soft, muffled and mostly echo; close it's loud, dry and sharp, and you hear which side it's on.
let foot = 0, breathAt = 0;
export function hunterStep(near, pan = 0) {
  const c = ensure();
  if (!c || document.hidden) return;
  near = Math.max(0, Math.min(1, near));
  foot ^= 1;
  const dest = panner(pan * (0.35 + near * 0.55));
  const v = 0.035 + near * near * 0.4, wet = 0.85 - near * 0.65, p = foot ? 1 : 0.93; // the two feet differ a little
  tone(96 * p, 0.13, { vol: v, to: 44, attack: 0.003, send: wet, dest });                                              // heel
  noise(0.07, { type: 'lowpass', freq: (220 + near * 420) * p, vol: v * 0.8, attack: 0.002, send: wet, dest });
  noise(0.045, { freq: (900 + near * 1800) * p, q: 1.8, vol: v * (0.25 + near * 0.35), when: 0.055 + Math.random() * 0.02, attack: 0.003, send: wet, dest }); // scuff
  if (near > 0.72 && Date.now() > breathAt) { breathe(near > 0.85 ? 0.09 : 0.055); breathAt = Date.now() + 2600; }
}

// Breathing: a slow inhale and a longer exhale, close to your ear.
function breathe(vol) {
  noise(0.8, { freq: 700, to: 1100, q: 1.3, vol, attack: 0.55, send: 0.15 });
  noise(1.1, { freq: 900, to: 520, q: 1.1, vol: vol * 0.9, attack: 0.35, when: 0.9, send: 0.15 });
}

// The round is over (or sound went off): let the score die away.
export function dreadStop(now_) {
  if (hush) houseQuiet(false); // the rain comes back between rounds
  if (!bed) return;
  const b = bed; bed = null;
  if (!ctx) return;
  const t = ctx.currentTime, fade = now_ ? 0.05 : 0.8;
  b.g.gain.setTargetAtTime(0.001, t, fade); b.tg.gain.setTargetAtTime(0.001, t, fade);
  b.all.forEach((o) => o.stop(t + fade * 5 + 0.1));
}
