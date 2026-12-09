// The Studio's sound palette, synthesized with Web Audio: a dot-matrix tick
// for clicks and short, muffled square/triangle notes (an old terminal heard
// through a wall) for outcomes. Quiet and short on purpose: nothing rings on.

import { restAfter, soundContext } from "./sound-context";

export type SynthSound =
  "click" | "hover" | "done" | "warning" | "error" | "updateReady" | "xp" | "levelUp";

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
  slideFrom?: number,
): void {
  const osc = ac.createOscillator();
  osc.type = wave;
  osc.frequency.value = freq;
  if (slideFrom) {
    osc.frequency.setValueAtTime(slideFrom, at);
    osc.frequency.exponentialRampToValueAtTime(freq, at + 0.04);
  }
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

const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const A5 = 880;
const B5 = 987.77;
const C6 = 1046.5;
const D6 = 1174.66;
const E3 = 164.81;
const A3 = 220;

/** Play one cue at `volume` (0–1). Silent where Web Audio isn't available. */
export function playSynth(sound: SynthSound, volume: number): void {
  const ac = soundContext();
  if (!ac) return;
  const out = ac.createGain();
  out.gain.value = volume;
  out.connect(ac.destination);
  const t = ac.currentTime + 0.01;
  switch (sound) {
    case "hover":
      tick(ac, out, t, 5200, 0.35);
      break;
    case "click":
      tick(ac, out, t, 3400, 0.8);
      note(ac, out, t, 1760, 0.025, 0.08, "sine", 4000);
      break;
    case "done":
      // A soft "bip-boop" up a fourth, the second note slurring up into place
      // with a faint octave sparkle: a critter's happy chirp, not a printer.
      note(ac, out, t, A5, 0.07, 0.16, "triangle", 3000);
      note(ac, out, t + 0.09, D6, 0.22, 0.18, "triangle", 3000, C6);
      note(ac, out, t + 0.1, D6 * 2, 0.14, 0.025, "sine", 6000);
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
    case "xp":
      tick(ac, out, t, 4200, 0.5);
      note(ac, out, t + 0.03, B5, 0.14, 0.18, "square", 2200);
      break;
    case "levelUp":
      for (let i = 0; i < 4; i++) tick(ac, out, t + i * 0.035, 2400 + i * 600, 0.45);
      [C5, E5, G5, C6].forEach((f, i) =>
        note(ac, out, t + 0.15 + i * 0.075, f, i === 3 ? 0.4 : 0.12, 0.2, "square", 2000),
      );
      note(ac, out, t + 0.375, A5 * 2, 0.4, 0.06, "triangle", 3000);
      break;
  }
  restAfter(ac, lastStop);
}
