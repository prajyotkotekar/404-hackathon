// Every sound is synthesised with Web Audio: no files to download.
// Off by default. One shared AudioContext, created on the first gesture after sound is turned on.

let ctx = null;
let master = null;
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
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

export function setOn(v) { on = !!v; if (on) ensure(); }
export function isOn() { return on; }
// Call from any user gesture so a remembered "sound on" can start.
export function wake() { if (on) ensure(); }

function tone(freq, dur, { type = 'sine', vol = 0.3, when = 0, to } = {}) {
  const c = ensure();
  if (!c) return;
  const now = c.currentTime + when;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, now);
  if (to) o.frequency.exponentialRampToValueAtTime(to, now + dur);
  g.gain.setValueAtTime(0.001, now);
  g.gain.exponentialRampToValueAtTime(Math.min(vol, 0.8), now + 0.008);
  g.gain.exponentialRampToValueAtTime(0.001, now + dur);
  o.connect(g).connect(master);
  o.start(now);
  o.stop(now + dur + 0.02);
}

// The counting voice: a small retro blip.
export const blip = (high) => tone(high ? 1320 : 880, 0.05, { type: 'triangle', vol: 0.1 });
// The torch switching on.
export const click = () => { tone(2400, 0.02, { type: 'square', vol: 0.12 }); tone(260, 0.06, { vol: 0.25, when: 0.012 }); };
// Heartbeat: lub-dub.
export const beat = () => { tone(68, 0.12, { vol: 0.55, to: 50 }); tone(58, 0.14, { vol: 0.4, when: 0.15, to: 44 }); };
// Found: a giggle that climbs.
export const giggle = () => [0, 0.08, 0.16, 0.24, 0.32].forEach((w, i) =>
  tone(620 + i * 110 + (i % 2) * 70, 0.07, { type: 'triangle', vol: 0.22, when: w, to: 820 + i * 110 }));
// Wrong spot: a soft furniture thud.
export const thud = () => tone(150, 0.16, { vol: 0.4, to: 60 });
// The page scurrying to a new spot.
export const scurry = () => { for (let i = 0; i < 7; i++) tone(1700 + Math.random() * 900, 0.025, { type: 'square', vol: 0.05, when: i * 0.035 }); };
// Caught on visit 3.
export const caught = () => { tone(520, 0.12, { type: 'sawtooth', vol: 0.15 }); tone(390, 0.28, { type: 'sawtooth', vol: 0.15, when: 0.12, to: 300 }); };
// Seen by the seeker: two sharp notes.
export const alert = () => { tone(980, 0.09, { type: 'square', vol: 0.12 }); tone(740, 0.16, { type: 'square', vol: 0.12, when: 0.1 }); };
// ---- the floppy drive and the PC speaker (RECOVER) ----
// A short band of noise: the click of the drive head stepping one track.
let noise = null;
function tick(when = 0, vol = 0.5, freq = 1800) {
  const c = ensure();
  if (!c) return;
  if (!noise) {
    noise = c.createBuffer(1, c.sampleRate * 0.5, c.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = c.currentTime + when;
  const s = c.createBufferSource();
  s.buffer = noise;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = 2.5;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
  s.connect(f).connect(g).connect(master);
  s.start(t, Math.random() * 0.4, 0.04);
}
// The head steps one track.
export const diskStep = () => tick(0, 0.45, 1600);
// Seeking across many tracks: fast chatter.
export const diskSeek = (n = 10) => { for (let i = 0; i < n; i++) tick(i * 0.028, 0.35, 1500 + (i % 3) * 200); };
// A sector that won't read: the drive retries with a grinding buzz.
export const diskRetry = () => { for (let i = 0; i < 3; i++) { tick(i * 0.16, 0.5, 900); tone(60, 0.1, { type: 'sawtooth', vol: 0.05, when: i * 0.16 }); } };
// The PC speaker's error beep.
export const diskBeep = () => tone(800, 0.22, { type: 'square', vol: 0.08 });

// A soft footstep while walking.
export const step = () => tone(110 + Math.random() * 30, 0.04, { vol: 0.12, to: 70 });
// Climbing into a hiding spot.
export const creak = () => tone(300, 0.22, { type: 'triangle', vol: 0.12, to: 180 });
