// Render Velvet once at its original 48 kHz so even the noise attack matches on every device.
const RATE = 48_000;
const TAU = Math.PI * 2;
type Cue = "click" | "done";
const buffers: Partial<Record<Cue, AudioBuffer>> = {};

export function velvetBuffer(ac: AudioContext, cue: Cue): AudioBuffer {
  return (buffers[cue] ??= render(ac, cue));
}

function render(ac: AudioContext, cue: Cue): AudioBuffer {
  // Preset 01's frame counts and loudness trims, before the shared playback gain.
  const frames = cue === "click" ? 4380 : 43037;
  const trim = cue === "click" ? 0.21641876 : 0.29744567;
  const buffer = ac.createBuffer(2, frames, RATE);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);

  // Times in ms. The pitch settles first, then the resonance fades to silence.
  function tone(
    at: number,
    hz: number,
    level: number,
    decay: number,
    attack: number,
    { bend = 0, glide = 8, pan = 0, phase = 0 } = {},
  ) {
    const start = Math.round((at * RATE) / 1000);
    const length = Math.ceil(((attack + 6 * decay) * RATE) / 1000);
    const rise = (attack * RATE) / 1000;
    const l = level * Math.sqrt(1 - pan);
    const r = level * Math.sqrt(1 + pan);
    const settle = Math.exp(-1000 / (glide * RATE));
    const fade = Math.exp(-1000 / (decay * RATE));
    let delta = hz * bend;
    let amplitude = 1;
    for (let i = 0; i < length; i++) {
      const env = i < rise ? 0.5 - 0.5 * Math.cos((Math.PI * i) / rise) : amplitude;
      const sample = Math.sin(phase) * env * Math.min(1, (length - i - 1) / 240);
      left[start + i] += sample * l;
      right[start + i] += sample * r;
      phase += ((hz + delta) * TAU) / RATE;
      delta *= settle;
      if (i >= rise) amplitude *= fade;
    }
  }

  // The two upper partials keep the bass audible on small speakers.
  function bass(
    hz: number,
    decay: number,
    attack: number,
    bend: number,
    glide: number,
    warmth: number,
  ) {
    tone(0, hz, 1, decay, attack, { bend, glide });
    tone(0, hz * 2, warmth, decay * 0.79, attack * 0.85, { bend, glide, phase: 0.4 });
    tone(0, hz * 3, 0.15, decay * 0.54, attack * 0.7, { bend, glide, phase: 0.9 });
  }

  function key(
    at: number,
    hz: number,
    level: number,
    decay: number,
    pan: number,
    attack: number,
    bend = 0,
  ) {
    tone(at, hz, level, decay, attack, { pan, bend, glide: 18 });
    tone(at, hz * 2.001, level * 0.19, decay * 0.52, attack * 0.6, {
      pan,
      bend,
      glide: 18,
      phase: 0.4,
    });
    tone(at + 9, hz * 1.004, level * 0.18, decay * 1.15, attack * 2, {
      pan: -pan,
      bend,
      glide: 18,
    });
  }

  if (cue === "click") {
    bass(115, 15, 1.25, 0.98, 6, 0.5);
    tone(0, 535, 0.36, 5, 0.65, { bend: 0.14, glide: 4 });
    contact(left, right);
  } else {
    bass(73.42, 119, 4, 0.52, 11, 0.38);
    key(4, 220, 0.37, 94, -0.27, 4);
    key(39, 293.66, 0.33, 120, 0.24, 7, -0.06);
    key(83, 369.99, 0.23, 114, -0.18, 9);
    key(88, 554.37, 0.1, 95, 0.34, 15);
  }
  for (const channel of [left, right]) {
    for (let i = 0; i < frames; i++) channel[i] = Math.tanh(channel[i] * trim);
  }
  return buffer;
}

// A short burst of seeded noise through a 1.25 kHz bandpass gives the click its tactile edge.
function contact(left: Float32Array, right: Float32Array) {
  const w = (TAU * 1250) / RATE;
  const a = 0.42 * Math.sin(w);
  const decay = (3.6 * RATE) / 1000;
  let seed = 3661;
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  for (let i = 0; i < 6 * decay; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const x = seed / 2147483648 - 1;
    const y = (a * (x - x2) + 2 * Math.cos(w) * y1 - (1 - a) * y2) / (1 + a);
    const sample = y * 0.41 * Math.min(1, i / 20) * Math.exp(-i / decay);
    left[i] += sample;
    right[i] += sample;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
  }
}
