// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

/** A Web Audio stand-in that records when each source stops. */
function fakeAudio() {
  const stops: number[] = [];
  const buffers: Float32Array[][] = [];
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
    createBuffer = (count: number, len: number, rate: number) => {
      const channels = Array.from({ length: count }, () => new Float32Array(len));
      buffers.push(channels);
      return { duration: len / rate, getChannelData: (i: number) => channels[i] };
    };
  }
  vi.stubGlobal("AudioContext", FakeContext);
  return { stops, buffers, started: () => started };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("ascii sounds", () => {
  it("keeps every cue short, so nothing rings on", async () => {
    const audio = fakeAudio();
    const { playSynth } = await import("./ascii-sounds");
    for (const s of [
      "click",
      "hover",
      "done",
      "warning",
      "input",
      "error",
      "updateReady",
      "lift",
      "slot",
      "drop",
    ] as const) {
      playSynth(s, 0.3);
    }
    expect(audio.started()).toBeGreaterThan(10);
    expect(Math.max(...audio.stops)).toBeLessThan(0.7);
  });

  it("reuses the Velvet click and lets its stereo completion chord fade out", async () => {
    const audio = fakeAudio();
    const { playSynth } = await import("./ascii-sounds");
    for (const cue of ["click", "click", "done", "done"] as const) playSynth(cue, 0.55);
    expect(audio.started()).toBe(4);
    expect(audio.buffers).toHaveLength(2);
    const [[click], [left, right]] = audio.buffers;
    expect(click).toHaveLength(4380);
    expect(left).toHaveLength(43037);
    expect(click[624]).toBeCloseTo(0.10428, 4);
    expect(left[4320]).toBeCloseTo(-0.0205, 4);
    expect(right[4320]).toBeCloseTo(-0.02568, 4);
    for (const channel of [left, right]) {
      expect(channel.subarray(33600).every((sample) => Math.abs(sample) < 0.002)).toBe(true);
      expect(channel[channel.length - 1]).toBe(0);
    }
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

it("honors a mute from another window without muting other session cues", async () => {
  const audio = fakeAudio();
  const sounds = await import("./sounds");
  sounds.setSoundEnabled(true);
  sounds.playSound("done");
  const before = audio.started();
  localStorage.setItem("gg.sound.done", "0");
  window.dispatchEvent(new StorageEvent("storage", { key: "gg.sound.done", newValue: "0" }));
  sounds.playSound("done");
  expect(audio.started()).toBe(before);
  sounds.playSound("input");
  expect(audio.started()).toBeGreaterThan(before);
  localStorage.removeItem("gg.sound.done");
});
