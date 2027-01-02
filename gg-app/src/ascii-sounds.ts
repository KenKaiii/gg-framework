import { restAfter, soundContext } from "./sound-context";
import { velvetBuffer } from "./velvet";

export type SynthSound =
  | "click"
  | "hover"
  | "input"
  | "done"
  | "warning"
  | "error"
  | "updateReady"
  | "lift"
  | "slot"
  | "drop";

let noise: AudioBuffer | null = null;
/** When the last source scheduled stops, in context seconds. */
let lastStop = 0;

function noiseBuffer(ac: AudioContext): AudioBuffer {
  if (noise) return noise;
  noise = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.05), ac.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noise;
}

/** A printer-head tick: a few ms of band-passed noise. */
function tick(ac: AudioContext, out: AudioNode, at: number, freq: number, gain: number): void {
  const src = ac.createBufferSource();
  src.buffer = noiseBuffer(ac);
  const band = ac.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = freq;
  band.Q.value = 1.4;
  const env = ac.createGain();
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(gain, at + 0.002);
  env.gain.exponentialRampToValueAtTime(0.0001, at + 0.03);
  src.connect(band).connect(env).connect(out);
  src.start(at);
  src.stop(at + 0.04);
  lastStop = Math.max(lastStop, at + 0.04);
}

/** One muffled note: soft attack, quick exponential fall. */
function note(
  ac: AudioContext,
  out: AudioNode,
  at: number,
  freq: number,
  length: number,
  gain: number,
  wave: OscillatorType = "square",
  cutoff = 1800,
): void {
  const osc = ac.createOscillator();
  osc.type = wave;
  osc.frequency.value = freq;
  const low = ac.createBiquadFilter();
  low.type = "lowpass";
  low.frequency.value = cutoff;
  low.Q.value = 0.4;
  const env = ac.createGain();
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(gain, at + 0.006);
  env.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(low).connect(env).connect(out);
  osc.start(at);
  osc.stop(at + length + 0.02);
  lastStop = Math.max(lastStop, at + length + 0.02);
}

/** A sine that bends from `from` to `to` Hz over its first `bend` seconds: the body of a pick-up or a set-down. */
function glide(
  ac: AudioContext,
  out: AudioNode,
  at: number,
  from: number,
  to: number,
  length: number,
  gain: number,
  bend = length * 0.5,
): void {
  const osc = ac.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + bend);
  const env = ac.createGain();
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(gain, at + 0.004);
  env.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(env).connect(out);
  osc.start(at);
  osc.stop(at + length + 0.02);
  lastStop = Math.max(lastStop, at + length + 0.02);
}

const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const E3 = 164.81;
const A3 = 220;

/** Play one cue at `volume` (0–1), `delay` seconds from now. Silent where Web Audio isn't available. */
export function playSynth(sound: SynthSound, volume: number, delay = 0): void {
  const ac = soundContext();
  if (!ac) return;
  const out = ac.createGain();
  out.gain.value = volume;
  out.connect(ac.destination);
  const t = ac.currentTime + 0.01 + delay;
  switch (sound) {
    case "hover":
      tick(ac, out, t, 5200, 0.35);
      break;
    case "click":
    case "done": {
      const src = ac.createBufferSource();
      src.buffer = velvetBuffer(ac, sound);
      src.connect(out);
      src.start(t);
      lastStop = Math.max(lastStop, t + src.buffer.duration);
      break;
    }
    case "input":
      note(ac, out, t, C5, 0.16, 0.28, "sine");
      note(ac, out, t + 0.12, G5, 0.28, 0.26, "sine");
      break;
    case "warning":
      note(ac, out, t, E5, 0.09, 0.22, "triangle", 2200);
      note(ac, out, t + 0.12, E5, 0.12, 0.2, "triangle", 2200);
      break;
    case "error":
      tick(ac, out, t, 1800, 0.5);
      note(ac, out, t + 0.02, A3, 0.12, 0.3, "square", 900);
      note(ac, out, t + 0.14, E3, 0.22, 0.3, "square", 700);
      break;
    case "updateReady":
      tick(ac, out, t, 3400, 0.5);
      note(ac, out, t + 0.04, C5, 0.12, 0.2, "triangle", 2400);
      note(ac, out, t + 0.12, E5, 0.12, 0.2, "triangle", 2400);
      note(ac, out, t + 0.2, G5, 0.3, 0.22, "triangle", 2400);
      break;
    // Drag to reorder: picked up, passing each neighbour, then set down in its slot.
    case "lift":
      tick(ac, out, t, 4600, 0.22);
      glide(ac, out, t, 280, 470, 0.075, 0.42);
      glide(ac, out, t, 560, 940, 0.05, 0.1);
      break;
    case "slot":
      tick(ac, out, t, 3000, 0.32);
      note(ac, out, t, 1320, 0.025, 0.07, "triangle", 4000);
      break;
    case "drop":
      // A soft wooden thock, then the click of it seating.
      tick(ac, out, t, 1500, 0.55);
      glide(ac, out, t, 200, 112, 0.12, 0.75, 0.04);
      glide(ac, out, t, 400, 230, 0.06, 0.18, 0.04);
      note(ac, out, t + 0.004, 760, 0.045, 0.1, "triangle", 3200);
      tick(ac, out, t + 0.05, 2600, 0.22);
      break;
  }
  restAfter(ac, lastStop);
}
