// Synthesises the original 10s 120 BPM music bed for the hype cuts.
// Everything is generated from oscillators and noise — no samples or third-party audio.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "assets/audio");
const SR = 44100;
const DURATION = 10;
const N = SR * DURATION;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20270101);
const white = () => rand() * 2 - 1;

const midi = (n) => 440 * 2 ** ((n - 69) / 12);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function createBus() {
  return { L: new Float32Array(N), R: new Float32Array(N) };
}
function addStereo(bus, i, l, r) {
  if (i < 0 || i >= N) return;
  bus.L[i] += l;
  bus.R[i] += r;
}
function addCenter(bus, i, v) {
  if (i < 0 || i >= N) return;
  bus.L[i] += v;
  bus.R[i] += v;
}

// Sidechain envelope shared by bass, pad and arp (ducks on every kick).
function duck(t) {
  if (t < 1.0 || t >= 9.0) return 1;
  const dt = (t - 1.0) % 0.5;
  return 1 - 0.5 * Math.exp(-dt / 0.105);
}

const kicks = createBus();
const claps = createBus();
const hats = createBus();
const bass = createBus();
const pad = createBus();
const arps = createBus();
const fx = createBus();
const sub = createBus();

// ── Drums ───────────────────────────────────────────────────────────────────

function kick(time, gain = 1) {
  const start = Math.round(time * SR);
  const dur = 0.34;
  let phase = 0;
  for (let i = 0; i < dur * SR; i++) {
    const t = i / SR;
    const f = 44 + 135 * Math.exp(-t * 28);
    phase += (2 * Math.PI * f) / SR;
    const env = Math.exp(-t * 9.5) * (1 - Math.exp(-t * 1800));
    const body = Math.sin(phase) * env;
    const click = white() * Math.exp(-t * 700) * 0.28;
    addCenter(kicks, start + i, (body + click) * gain * 0.95);
  }
}

function clap(time, gain = 0.55) {
  const start = Math.round(time * SR);
  const dur = 0.28;
  let hp = 0;
  let lp = 0;
  let prev = 0;
  for (let i = 0; i < dur * SR; i++) {
    const t = i / SR;
    const n = white();
    hp = 0.92 * (hp + n - prev);
    prev = n;
    lp += 0.55 * (hp - lp);
    let env = Math.exp(-t * 19);
    env *= 0.45 + 0.75 * (Math.exp(-Math.abs(t) * 90) + Math.exp(-Math.abs(t - 0.012) * 90) + Math.exp(-Math.abs(t - 0.024) * 90));
    const body = Math.sin(2 * Math.PI * 185 * t) * Math.exp(-t * 32) * 0.4;
    const v = (lp * env * 0.9 + body) * gain;
    addStereo(claps, start + i, v * 0.97, v);
  }
}

function hat(time, gain = 0.2, open = false) {
  const start = Math.round(time * SR);
  const dur = open ? 0.16 : 0.055;
  let hp = 0;
  let prev = 0;
  let lp = 0;
  for (let i = 0; i < dur * SR; i++) {
    const t = i / SR;
    const n = white();
    const hpCoef = 0.82;
    hp = hpCoef * (hp + n - prev);
    prev = n;
    lp += 0.65 * (hp - lp);
    const env = Math.exp(-t * (open ? 20 : 70));
    const v = lp * env * gain;
    const pan = open ? 0.2 : time % 0.25 < 0.06 ? -0.25 : 0.18;
    addStereo(hats, start + i, v * (1 - Math.max(0, pan) * 0.5), v * (1 + Math.min(0, pan) * 0.5));
  }
}

function crash(time, gain = 0.35, dur = 0.9) {
  const start = Math.round(time * SR);
  let hpL = 0;
  let hpR = 0;
  let prevL = 0;
  let prevR = 0;
  for (let i = 0; i < dur * SR; i++) {
    const t = i / SR;
    const nL = white();
    const nR = white();
    hpL = 0.9 * (hpL + nL - prevL);
    prevL = nL;
    hpR = 0.9 * (hpR + nR - prevR);
    prevR = nR;
    const env = Math.exp(-t * 5.2) * (1 - Math.exp(-t * 900));
    addStereo(fx, start + i, hpL * env * gain, hpR * env * gain);
  }
}

function boom(time, gain = 0.65) {
  const start = Math.round(time * SR);
  const dur = 0.9;
  let phase = 0;
  for (let i = 0; i < dur * SR; i++) {
    const t = i / SR;
    const f = 42 + 50 * Math.exp(-t * 9);
    phase += (2 * Math.PI * f) / SR;
    const env = Math.exp(-t * 4.2) * (1 - Math.exp(-t * 900));
    addCenter(sub, start + i, Math.sin(phase) * env * gain);
  }
}

function noiseSweep(time, dur, { from = 400, to = 6000, gain = 0.22, reverse = false } = {}) {
  const start = Math.round((time - dur / 2) * SR);
  let lpL = 0;
  let lpR = 0;
  let hpL = 0;
  let hpR = 0;
  for (let i = 0; i < dur * SR; i++) {
    const u = i / (dur * SR);
    const x = reverse ? 1 - u : u;
    const cut = from * (to / from) ** x;
    const coef = clamp(1 - Math.exp((-2 * Math.PI * cut) / SR), 0.001, 0.999);
    const nL = white();
    const nR = white();
    lpL += coef * (nL - lpL);
    lpR += coef * (nR - lpR);
    hpL += 0.02 * (lpL - hpL);
    hpR += 0.02 * (lpR - hpR);
    const env = Math.sin(Math.PI * clamp(u, 0, 1)) ** 2;
    addStereo(fx, start + i, (lpL - hpL) * env * gain, (lpR - hpR) * env * gain);
  }
}

// Intro: high impact at 0, half-time kicks, snare roll and a riser into the drop.
kick(0.0, 0.85);
kick(0.5, 0.78);
boom(0.0, 0.5);
crash(0.0, 0.22, 0.6);
for (let step = 0; step < 16; step++) {
  const t = 0.5 + step * 0.03125;
  const g = 0.05 + 0.2 * (step / 15) ** 2;
  const start = Math.round(t * SR);
  for (let i = 0; i < 0.05 * SR; i++) {
    const tt = i / SR;
    const v = white() * Math.exp(-tt * 90) * g;
    addStereo(fx, start + i, v, v * 0.92);
  }
}
noiseSweep(0.55, 1.05, { from: 500, to: 9000, gain: 0.2 });

// Main groove 1.0 → 9.0.
for (let t = 1.0; t < 8.99; t += 0.5) kick(t, 1);
for (let t = 1.5; t < 8.6; t += 1) clap(t, 0.55);
for (let t = 1.0; t < 8.99; t += 0.125) {
  const step = Math.round((t - 1.0) / 0.125) % 8;
  if (step === 2 || step === 6) hat(t, 0.12, true);
  else if (step % 2 === 0) hat(t, 0.087, false);
  else if (step === 1 || step === 5) hat(t, 0.04, false);
}
crash(1.0, 0.34, 1.1);
boom(1.0, 0.62);
crash(9.0, 0.4, 1.0);
boom(9.0, 0.75);
kick(9.0, 1);

// ── Harmony / bass ─────────────────────────────────────────────────────────

// Bars of 4 beats (2s) starting at 1.0: D | A | Bm | G, resolving to D at 9.0.
const BARS = [
  { start: 1.0, root: 38, chord: [62, 66, 69] }, // D2 | D4 F#4 A4
  { start: 3.0, root: 33, chord: [57, 61, 64] }, // A1 | A3 C#4 E4
  { start: 5.0, root: 35, chord: [59, 62, 66] }, // B1 | B3 D4 F#4
  { start: 7.0, root: 31, chord: [55, 59, 62] }, // G1 | G3 B3 D4
];

function saw(phase) {
  const p = phase - Math.floor(phase);
  return 2 * p - 1;
}
function lowpassSample(state, x, coef) {
  state.v += coef * (x - state.v);
  return state.v;
}

// Bass: 8th-note pulse with occasional octave jumps.
for (const bar of BARS) {
  const fRoot = midi(bar.root);
  const steps = [
    [0, 1.0, fRoot],
    [2, 0.85, fRoot],
    [4, 0.9, fRoot],
    [6, 0.85, fRoot * 2],
    [8, 1.0, fRoot],
    [10, 0.85, fRoot],
    [12, 0.9, fRoot],
    [14, 0.85, fRoot * 1.5],
  ];
  for (const [step, amp, f] of steps) {
    const time = bar.start + step * 0.125;
    const start = Math.round(time * SR);
    const dur = 0.30;
    let ph = 0;
    const lp = { v: 0 };
    for (let i = 0; i < dur * SR; i++) {
      const t = i / SR;
      const tt = time + t;
      ph += f / SR;
      const raw = 0.6 * saw(ph) + 0.55 * Math.sin(2 * Math.PI * ph);
      const filtered = lowpassSample(lp, raw, 0.045);
      const env = (1 - Math.exp(-t * 400)) * Math.exp(-t * 7.5);
      const v = filtered * env * 0.62 * amp * duck(tt);
      addCenter(bass, start + i, v);
    }
  }
}
// Final sustained bass note.
{
  const start = Math.round(9.0 * SR);
  const f = midi(38);
  let ph = 0;
  const lp = { v: 0 };
  for (let i = 0; i < 1.0 * SR; i++) {
    const t = i / SR;
    ph += f / SR;
    const raw = 0.55 * saw(ph) + 0.6 * Math.sin(2 * Math.PI * ph);
    const env = (1 - Math.exp(-t * 300)) * Math.exp(-t * 3.2);
    addCenter(bass, start + i, lowpassSample(lp, raw, 0.055) * env * 0.65);
  }
}

// Pad: warm detuned saw stack with slow attack and sidechain pump.
for (const bar of [
  ...BARS,
  { start: 9.0, root: 38, chord: [62, 66, 69, 74], final: true },
]) {
  const dur = bar.final ? 1.0 : 2.05;
  const start = Math.round(bar.start * SR);
  for (const note of bar.chord) {
    const base = midi(note);
    const detunes = [-0.006, 0.004, 0.009];
    for (let d = 0; d < detunes.length; d++) {
      const f = base * (1 + detunes[d]);
      const pan = (d - 1) * 0.55;
      let ph = d * 0.27 + note * 0.13;
      const lp = { v: 0 };
      for (let i = 0; i < dur * SR; i++) {
        const t = i / SR;
        const tt = bar.start + t;
        ph += f / SR;
        const raw = saw(ph) * 0.5 + saw(ph * 0.5) * 0.18;
        const filtered = lowpassSample(lp, raw, 0.055 + 0.025 * Math.sin(t * 1.6 + d));
        const attack = bar.final ? 1 - Math.exp(-t * 90) : 1 - Math.exp(-t * 22);
        const release = bar.final ? Math.exp(-t * 2.4) : Math.min(1, (dur - t) / 0.25);
        const env = attack * release;
        const side = bar.final ? 1 : duck(tt);
        const gain = (bar.final ? 0.12 : 0.082) * env * side;
        addStereo(pad, start + i, filtered * gain * (1 - Math.max(0, pan)), filtered * gain * (1 + Math.min(0, pan)));
      }
    }
  }
}

// Arp: 16th-note plucks over a ping-pong delay (added afterwards).
const arpBus = createBus();
const ARP_PATTERN = [0, 2, 1, 2, 3, 2, 1, 2, 0, 2, 1, 2, 3, 2, 1, 0];
const ARP_VEL = [1, 0.55, 0.82, 0.55, 0.92, 0.55, 0.8, 0.5, 1, 0.55, 0.82, 0.55, 0.92, 0.6, 0.82, 0.72];
const ARP_TONES = [
  [74, 78, 81, 86], // D5 F#5 A5 D6
  [69, 73, 76, 81], // A4 C#5 E5 A5
  [71, 74, 78, 83], // B4 D5 F#5 B5
  [67, 71, 74, 79], // G4 B4 D5 G5
];
for (let b = 0; b < 4; b++) {
  const bar = BARS[b];
  const tones = ARP_TONES[b];
  for (let step = 0; step < 16; step++) {
    const time = bar.start + step * 0.125;
    const f = midi(tones[ARP_PATTERN[step]]);
    const vel = ARP_VEL[step];
    const start = Math.round(time * SR);
    const dur = 0.22;
    let ph = 0;
    const pan = step % 2 === 0 ? -0.42 : 0.42;
    for (let i = 0; i < dur * SR; i++) {
      const t = i / SR;
      ph += f / SR;
      const triangle = 4 * Math.abs((ph - Math.floor(ph + 0.75)) - 0.5) - 1;
      const pulse = saw(ph + 0.25) * 0.35;
      const env = (1 - Math.exp(-t * 900)) * Math.exp(-t * 16);
      const bright = Math.exp(-t * 60) * 0.35 + 0.65;
      const v = (triangle * bright + pulse) * env * vel * 0.115;
      addStereo(arpBus, start + i, v * (1 - Math.max(0, pan)), v * (1 + Math.min(0, pan)));
    }
  }
}
// Ping-pong delay for arps.
{
  const delayL = Math.round(0.375 * SR);
  const delayR = Math.round(0.1875 * SR);
  for (let i = 0; i < N; i++) {
    const l = arpBus.L[i] + (i >= delayL ? arps.R[i - delayL] * 0.42 : 0);
    const r = arpBus.R[i] + (i >= delayR ? arps.L[i - delayR] * 0.35 : 0);
    arps.L[i] = l;
    arps.R[i] = r;
  }
}
for (let i = 0; i < N; i++) {
  const t = i / SR;
  const side = 0.82 + 0.18 * duck(t);
  arps.L[i] *= side;
  arps.R[i] *= side;
}

// Final sparkle: rising D major arpeggio after the last hit.
for (const [k, note] of [86, 90, 93, 98].entries()) {
  const time = 9.0 + k * 0.0625;
  const f = midi(note);
  const start = Math.round(time * SR);
  let ph = 0;
  for (let i = 0; i < 0.5 * SR; i++) {
    const t = i / SR;
    ph += f / SR;
    const v = Math.sin(2 * Math.PI * ph) * Math.exp(-t * 12) * 0.055;
    addStereo(arps, start + i, v * 0.9, v);
  }
}

// Transition whooshes on the major cuts.
noiseSweep(3.0, 0.45, { from: 600, to: 5000, gain: 0.16 });
noiseSweep(5.0, 0.4, { from: 700, to: 6500, gain: 0.15 });
noiseSweep(7.0, 0.4, { from: 500, to: 5500, gain: 0.16 });
noiseSweep(9.0, 0.6, { from: 400, to: 8500, gain: 0.2 });

// ── Mix / master ────────────────────────────────────────────────────────────

const mix = createBus();
for (let i = 0; i < N; i++) {
  mix.L[i] =
    kicks.L[i] * 0.9 +
    claps.L[i] * 0.8 +
    hats.L[i] * 0.85 +
    bass.L[i] * 0.95 +
    pad.L[i] * 0.95 +
    arps.L[i] * 1.0 +
    fx.L[i] * 0.78 +
    sub.L[i] * 0.8;
  mix.R[i] =
    kicks.R[i] * 0.9 +
    claps.R[i] * 0.8 +
    hats.R[i] * 0.85 +
    bass.R[i] * 0.95 +
    pad.R[i] * 0.95 +
    arps.R[i] * 1.0 +
    fx.R[i] * 0.78 +
    sub.R[i] * 0.8;
}

// Gentle master bus: DC removal, soft saturation, peak normalise, tiny fades.
let peak = 0;
let energy = 0;
for (let i = 0; i < N; i++) {
  const l = Math.tanh(mix.L[i] * 1.15);
  const r = Math.tanh(mix.R[i] * 1.15);
  mix.L[i] = l;
  mix.R[i] = r;
  peak = Math.max(peak, Math.abs(l), Math.abs(r));
  energy += l * l + r * r;
}
const gain = 0.9 / peak;
const rms = Math.sqrt(energy / (2 * N)) * gain;
for (let i = 0; i < N; i++) {
  const t = i / SR;
  const fadeIn = Math.min(1, t / 0.006);
  const fadeOut = Math.min(1, (DURATION - t) / 0.09);
  const g = gain * Math.min(fadeIn, fadeOut);
  mix.L[i] *= g;
  mix.R[i] *= g;
}

await fs.mkdir(OUT_DIR, { recursive: true });
const wavPath = path.join(OUT_DIR, "flyby-hype.wav");
const data = Buffer.alloc(44 + N * 4);
data.write("RIFF", 0);
data.writeUInt32LE(36 + N * 4, 4);
data.write("WAVE", 8);
data.write("fmt ", 12);
data.writeUInt32LE(16, 16);
data.writeUInt16LE(1, 20);
data.writeUInt16LE(2, 22);
data.writeUInt32LE(SR, 24);
data.writeUInt32LE(SR * 4, 28);
data.writeUInt16LE(4, 32);
data.writeUInt16LE(16, 34);
data.write("data", 36);
data.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) {
  const l = Math.round(clamp(mix.L[i], -1, 1) * 32767);
  const r = Math.round(clamp(mix.R[i], -1, 1) * 32767);
  data.writeInt16LE(l, 44 + i * 4);
  data.writeInt16LE(r, 44 + i * 4 + 2);
}
await fs.writeFile(wavPath, data);
console.log(`wrote ${path.relative(ROOT, wavPath)}  peak=${peak.toFixed(3)}  masterGain=${gain.toFixed(3)}  rms=${(20 * Math.log10(rms)).toFixed(1)} dBFS`);
