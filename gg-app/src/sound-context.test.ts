// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A context whose clock and state the test drives. */
class FakeContext {
  static made: FakeContext[] = [];
  currentTime = 0;
  state: "running" | "suspended" = "running";
  suspend = vi.fn(() => {
    this.state = "suspended";
    return Promise.resolve();
  });
  resume = vi.fn(() => {
    this.state = "running";
    return Promise.resolve();
  });
  constructor() {
    FakeContext.made.push(this);
  }
}

beforeEach(() => {
  FakeContext.made = [];
  vi.useFakeTimers();
  vi.stubGlobal("AudioContext", FakeContext);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("sound context", () => {
  it("rests once the cue has rung out, not before", async () => {
    const { restAfter, soundContext } = await import("./sound-context");
    const ac = soundContext() as unknown as FakeContext;
    restAfter(ac as unknown as AudioContext, 0.6);

    vi.advanceTimersByTime(600);
    expect(ac.suspend).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600);
    expect(ac.suspend).toHaveBeenCalledTimes(1);
  });

  it("stays awake for a cue that starts before the last one ends", async () => {
    const { restAfter, soundContext } = await import("./sound-context");
    const ac = soundContext() as unknown as FakeContext;
    restAfter(ac as unknown as AudioContext, 0.5);
    vi.advanceTimersByTime(400);
    // A longer cue scheduled 0.4 s in.
    ac.currentTime = 0.4;
    restAfter(ac as unknown as AudioContext, 0.4 + 3);

    vi.advanceTimersByTime(2900);
    expect(ac.suspend).not.toHaveBeenCalled();
    vi.advanceTimersByTime(700);
    expect(ac.suspend).toHaveBeenCalledTimes(1);
  });

  it("never cuts a long cue short for a shorter one that follows", async () => {
    const { restAfter, soundContext } = await import("./sound-context");
    const ac = soundContext() as unknown as FakeContext;
    restAfter(ac as unknown as AudioContext, 4);
    vi.advanceTimersByTime(100);
    ac.currentTime = 0.1;
    restAfter(ac as unknown as AudioContext, 0.1 + 0.04);

    vi.advanceTimersByTime(3000);
    expect(ac.suspend).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1500);
    expect(ac.suspend).toHaveBeenCalledTimes(1);
  });

  it("wakes the same context for the next cue", async () => {
    const { restAfter, soundContext } = await import("./sound-context");
    const ac = soundContext() as unknown as FakeContext;
    restAfter(ac as unknown as AudioContext, 0.1);
    vi.advanceTimersByTime(700);
    expect(ac.state).toBe("suspended");

    expect(soundContext()).toBe(ac);
    expect(ac.resume).toHaveBeenCalledTimes(1);
    expect(ac.state).toBe("running");
    expect(FakeContext.made).toHaveLength(1);
  });

  it("is one context for every cue", async () => {
    const { soundContext } = await import("./sound-context");
    expect(soundContext()).toBe(soundContext());
    expect(FakeContext.made).toHaveLength(1);
  });

  it("is null where Web Audio is missing", async () => {
    vi.stubGlobal("AudioContext", undefined);
    const { soundContext } = await import("./sound-context");
    expect(soundContext()).toBeNull();
  });
});

describe("synth cues", () => {
  it("let the context rest after every cue", async () => {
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
    const source = () => ({ ...node(), start: vi.fn(), stop: vi.fn() });
    class Synth extends FakeContext {
      sampleRate = 8000;
      destination = {};
      createGain = node;
      createBiquadFilter = node;
      createOscillator = source;
      createBufferSource = source;
      createBuffer = (_c: number, len: number, rate: number) => ({
        duration: len / rate,
        getChannelData: () => new Float32Array(len),
      });
    }
    vi.stubGlobal("AudioContext", Synth);
    const { playSynth } = await import("./ascii-sounds");
    for (const cue of ["click", "done", "updateReady"] as const) {
      playSynth(cue, 0.3);
      const ac = FakeContext.made[0];
      expect(ac?.state).toBe("running");
      // Every cue is under a second; the context is resting two seconds on.
      vi.advanceTimersByTime(2000);
      expect(ac?.state, cue).toBe("suspended");
    }
    expect(FakeContext.made).toHaveLength(1);
  });
});
