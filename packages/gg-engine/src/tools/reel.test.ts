import os from "node:os";
import path from "node:path";
import { statSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import type { Browser } from "playwright";
import {
  buildSegments,
  CAPTION_MS,
  IDLE_CAP_MS,
  INTRO_MS,
  NOTE_HOLD_MS,
  OUTRO_MS,
  planReel,
  renderReel,
  sourceToOut,
  TAIL_MS,
  toWebVtt,
} from "./reel.js";
import type { RecordedFrame } from "./browser-capture.js";

const frame = (t: number, width = 1280, height = 800): RecordedFrame => ({
  file: `/x/${t}.jpg`,
  t,
  width,
  height,
});

describe("buildSegments", () => {
  it("caps idle frames, holds at notes and keeps a tail on the last frame", () => {
    const frames = [frame(0), frame(100), frame(5000)];
    const segs = buildSegments(frames, [{ t: 200, kind: "note", text: "Testing" }], 5200);
    expect(segs.map((s) => s.outDur)).toEqual([
      100,
      IDLE_CAP_MS + NOTE_HOLD_MS,
      Math.min(200, IDLE_CAP_MS) + TAIL_MS,
    ]);
    expect(segs.map((s) => s.outStart)).toEqual([0, 100, 100 + IDLE_CAP_MS + NOTE_HOLD_MS]);
  });

  it("maps source moments into the compressed timeline", () => {
    const frames = [frame(0), frame(3000)];
    const segs = buildSegments(frames, [{ t: 100, kind: "note", text: "n" }], 3000);
    expect(sourceToOut(segs, 50)).toBe(50);
    expect(sourceToOut(segs, 150)).toBe(150 + NOTE_HOLD_MS);
    // Deep in an idle stretch: clamped to the cap.
    expect(sourceToOut(segs, 2900)).toBe(IDLE_CAP_MS + NOTE_HOLD_MS);
    expect(sourceToOut(segs, 3000)).toBe(IDLE_CAP_MS + NOTE_HOLD_MS);
  });
});

describe("planReel", () => {
  const base = {
    source: { kind: "frames" as const, frames: [frame(0), frame(400), frame(800)] },
    events: [
      { t: 300, kind: "click" as const, x: 640, y: 400 },
      { t: 500, kind: "note" as const, text: "Saved" },
    ],
    startedAt: 0,
    stoppedAt: 900,
    intro: { title: "Login works" },
    outro: { title: "Passed", tone: "pass" as const },
  };

  it("adds intro and outro slides around the body", () => {
    const plan = planReel(base);
    const body = 400 + 400 + NOTE_HOLD_MS + 100 + TAIL_MS;
    expect(plan.durationMs).toBe(INTRO_MS + body + OUTRO_MS);
    expect(plan.states[0]!.slide).toBe("intro");
    expect(plan.states.at(-1)!.slide).toBe("outro");
    expect(plan.states[plan.posterIndex]!.slide).toBeUndefined();
    expect(plan.width % 2).toBe(0);
  });

  it("moves the cursor to the click, ripples and zooms toward it", () => {
    const plan = planReel(base);
    const at = INTRO_MS + 300;
    const idx = Math.round(at / (1000 / 30));
    const clickState = plan.states[idx + 1]!;
    expect(clickState.cursor![0]).toBeCloseTo(640, 0);
    expect(clickState.ripple).toBeDefined();
    expect(clickState.zoom![0]).toBeGreaterThan(1.2);
    const first = plan.states.find((s) => !s.slide)!;
    expect(first.zoom?.[0] ?? 1).toBeLessThan(clickState.zoom![0]);
    expect(plan.states.find((s) => s.slide === "outro")!.zoom).toBeUndefined();
  });

  it("captions notes until the next one or the end of the body", () => {
    const plan = planReel(base);
    expect(plan.cues).toHaveLength(1);
    const cue = plan.cues[0]!;
    expect(cue.start).toBe(INTRO_MS + 400 + 100);
    expect(cue.end - cue.start).toBeLessThanOrEqual(CAPTION_MS);
    expect(plan.states.some((s) => s.caption === "Saved")).toBe(true);
    expect(toWebVtt(plan.cues)).toMatch(
      /^WEBVTT\n\n1\n00:00:02\.300 --> 00:00:0\d\.\d{3}\nSaved\n$/,
    );
  });

  it("plays a clip at real speed with taps scaled into the canvas", () => {
    const plan = planReel({
      source: { kind: "video", path: "/x.mp4", durationMs: 2000, width: 390, height: 844 },
      events: [{ t: 1000, kind: "click", x: 195, y: 422 }],
      startedAt: 0,
      stoppedAt: 2000,
    });
    expect(plan.durationMs).toBe(2000);
    expect(plan.height).toBe(1280);
    const s = plan.states[31]!;
    expect(s.v).toBe(Math.round((31 * 1000) / 30));
    expect(s.cursor![0]).toBeCloseTo(plan.width / 2, 0);
  });
});

async function launch(): Promise<Browser | undefined> {
  try {
    const name: string = "playwright";
    const { chromium } = (await import(name)) as {
      chromium: { launch(o: object): Promise<Browser> };
    };
    // Headless runs use the headless shell, which may be present without full Chromium.
    return await chromium.launch({ headless: true });
  } catch {
    return undefined;
  }
}
const browser = await launch();

describe.skipIf(!browser)("renderReel in a real browser", { timeout: 60_000 }, () => {
  let dir: string;
  afterAll(async () => {
    await browser?.close();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("encodes frames into a playable video with a poster and captions", async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "gg-reel-"));
    const page = await browser!.newPage({ viewport: { width: 320, height: 200 } });
    const frames: RecordedFrame[] = [];
    for (const [i, color] of ["red", "green", "blue"].entries()) {
      await page.setContent(`<body style="margin:0;background:${color}"></body>`);
      const file = path.join(dir, `f${i}.jpg`);
      await writeFile(file, await page.screenshot({ type: "jpeg" }));
      frames.push({ file, t: i * 300, width: 320, height: 200 });
    }
    await page.close();
    const out = await renderReel(
      {
        source: { kind: "frames", frames },
        events: [{ t: 350, kind: "note", text: "Turns green" }],
        startedAt: 0,
        stoppedAt: 700,
      },
      {
        newPage: async (width, height) =>
          (await browser!.newContext({ viewport: { width, height } })).newPage(),
        outBase: path.join(dir, "reel"),
      },
    );
    expect(out.mediaType).toMatch(/^video\//);
    expect(statSync(out.path).size).toBeGreaterThan(1000);
    expect(statSync(out.poster).size).toBeGreaterThan(100);
    expect(statSync(out.vtt).size).toBeGreaterThan(10);
  });
});
