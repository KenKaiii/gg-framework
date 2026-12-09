// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

/** A Web Audio stand-in that records when each source stops. */
function fakeAudio(): { stops: number[]; started: () => number } {
  const stops: number[] = [];
  let started = 0;
  const param = () => ({
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  });
  const node = () => ({
    connect: (n: unknown) => n,
    gain: param(),
    frequency: param(),
    Q: param(),
  });
  const source = () => ({
    ...node(),
    start: () => void started++,
    stop: (at: number) => void stops.push(at),
  });
  class FakeContext {
    currentTime = 0;
    sampleRate = 8000;
    state = "running";
    destination = {};
    suspend = () => Promise.resolve();
    resume = () => Promise.resolve();
    createGain = node;
    createBiquadFilter = node;
    createOscillator = source;
    createBufferSource = source;
    createBuffer = (_c: number, len: number) => ({ getChannelData: () => new Float32Array(len) });
  }
  vi.stubGlobal("AudioContext", FakeContext);
  return { stops, started: () => started };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("ascii sounds", () => {
  it("keeps every cue short, so nothing rings on", async () => {
    const audio = fakeAudio();
    const { playSynth } = await import("./ascii-sounds");
    for (const s of ["click", "hover", "done", "warning", "error", "updateReady", "xp"] as const) {
      playSynth(s, 0.3);
    }
    expect(audio.started()).toBeGreaterThan(10);
    expect(Math.max(...audio.stops)).toBeLessThan(0.7);
  });

  it("is silent where Web Audio is missing", async () => {
    vi.stubGlobal("AudioContext", undefined);
    const { playSynth } = await import("./ascii-sounds");
    expect(() => playSynth("done", 0.5)).not.toThrow();
  });

  it("plays the turn-end cue through the synth, and nothing when sound is off", async () => {
    const audio = fakeAudio();
    const sounds = await import("./sounds");
    sounds.setSoundEnabled(true);
    sounds.playSound("done");
    const played = audio.started();
    expect(played).toBeGreaterThan(0);
    sounds.setSoundEnabled(false);
    sounds.playSound("done");
    expect(audio.started()).toBe(played);
    sounds.setSoundEnabled(true);
  });
});
