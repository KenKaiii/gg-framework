import { isSoundEnabled } from "./sounds";

const MUTE = "gg-setup-music-muted";
const chords = [
  [50, 57, 61, 66],
  [47, 54, 57, 62],
  [43, 50, 57, 59],
  [45, 52, 59, 62],
];
const lights = [
  [1.5, 81],
  [2.25, 85],
  [9, 78],
  [14, 83],
  [15.5, 81],
  [21, 76],
];

export function musicMuted(): boolean {
  try {
    return localStorage.getItem(MUTE) === "1";
  } catch {
    return false;
  }
}

export function rememberMute(muted: boolean): void {
  try {
    localStorage.setItem(MUTE, muted ? "1" : "0");
  } catch {
    // The switch still works for this setup.
  }
}

// A private clock: sound-context suspends as soon as the UI clicks die away.
export function startMusic(): (() => void) | undefined {
  if (!isSoundEnabled() || document.hidden || !window.AudioContext) return;
  let ac: AudioContext | undefined;
  try {
    const ctx = new AudioContext();
    ac = ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.gain.linearRampToValueAtTime(0.034, ctx.currentTime + 1);
    out.connect(ctx.destination);
    const low = ctx.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 540;
    low.connect(out);
    let stopped = false;
    function voice(at: number, key: number, high: boolean): OscillatorNode {
      const tone = ctx.createOscillator();
      tone.frequency.value = 440 * 2 ** ((key - 69) / 12);
      tone.type = high ? "sine" : "triangle";
      const env = ctx.createGain();
      const end = at + (high ? 1.6 : 7.5);
      env.gain.setValueAtTime(0, at);
      env.gain.linearRampToValueAtTime(high ? 0.13 : 0.48, at + (high ? 0.035 : 1.7));
      env.gain.linearRampToValueAtTime(0, end);
      tone.connect(env).connect(high ? out : low);
      tone.start(at);
      tone.stop(end);
      return tone;
    }
    function phrase(start: number): void {
      if (stopped) return;
      chords.forEach((keys, i) => keys.forEach((key) => voice(start + i * 6, key, false)));
      for (const [offset, key] of lights) {
        const note = voice(start + offset, key, true);
        if (offset === 21) note.onended = () => phrase(start + 24);
      }
    }
    phrase(ctx.currentTime);
    const close = () => {
      stopped = true;
      void ctx.close().catch(() => {});
    };
    function stop(): void {
      if (stopped) return;
      stopped = true;
      out.gain.cancelScheduledValues(ctx.currentTime);
      out.gain.setTargetAtTime(0, ctx.currentTime, 0.045);
      window.setTimeout(close, 300);
    }
    void ctx.resume().catch(stop);
    return stop;
  } catch {
    void ac?.close().catch(() => {});
    return;
  }
}
