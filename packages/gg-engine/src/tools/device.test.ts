import os from "node:os";
import path from "node:path";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import type { StructuredToolResult, ToolContext } from "@kenkaiiii/gg-agent";
import {
  createDeviceTool,
  DeviceState,
  FRAME_POLL_MS,
  findElement,
  imageSize,
  type DeviceElementInfo,
  type DeviceHandler,
  type DeviceSession,
  type DeviceTarget,
} from "./device.js";

const ctx: ToolContext = { signal: new AbortController().signal, toolCallId: "t" };
const textOf = (r: string | StructuredToolResult): string =>
  typeof r === "string"
    ? r
    : (r.content as { text?: string }[]).map((c) => c.text ?? "").join("\n");

const png = (color: string, width = 80, height = 160): Promise<Buffer> =>
  sharp({ create: { width, height, channels: 3, background: color } })
    .png()
    .toBuffer();

const ELEMENTS: DeviceElementInfo[] = [
  { role: "Button", label: "Sign in", x: 0.1, y: 0.8, w: 0.8, h: 0.1 },
  { role: "TextField", label: "Email", x: 0.1, y: 0.3, w: 0.8, h: 0.05 },
  { role: "Other", label: "", x: 0, y: 0, w: 1, h: 1 },
];

function fakeHandler(targets: DeviceTarget[], opts: { canInspect?: boolean } = {}) {
  const calls: string[] = [];
  let shot = 0;
  const colors = ["red", "green", "blue", "orange"];
  const handler: DeviceHandler = {
    list: async () => targets,
    open: async (id): Promise<DeviceSession> => {
      const target = targets.find((t) => t.id === id)!;
      return {
        target,
        canInput: true,
        canInspect: opts.canInspect ?? true,
        screenshot: () => png(colors[shot++ % colors.length]!),
        elements: async () => ELEMENTS,
        tap: async (x, y) => void calls.push(`tap ${x.toFixed(2)} ${y.toFixed(2)}`),
        swipe: async (x1, y1, x2, y2) => void calls.push(`swipe ${x1} ${y1} ${x2} ${y2}`),
        type: async (t) => void calls.push(`type ${t}`),
        key: async (k) => void calls.push(`key ${k}`),
      };
    },
  };
  return { handler, calls };
}

describe("device helpers", () => {
  it("does not throttle fallback window recordings to four screenshots a second", () => {
    expect(FRAME_POLL_MS).toBeLessThanOrEqual(34);
  });

  it("reads PNG and JPEG sizes", async () => {
    expect(imageSize(await png("red", 30, 20))).toEqual({ width: 30, height: 20 });
    const jpg = await sharp({ create: { width: 33, height: 17, channels: 3, background: "red" } })
      .jpeg()
      .toBuffer();
    expect(imageSize(jpg)).toEqual({ width: 33, height: 17 });
    expect(imageSize(Buffer.from("nope"))).toBeUndefined();
  });

  it("finds elements by exact label before substrings", () => {
    const els = [
      { role: "b", label: "Sign in with Apple", x: 0, y: 0, w: 0, h: 0 },
      { role: "b", label: "Sign in", x: 0, y: 0, w: 0, h: 0 },
    ];
    expect(findElement(els, "sign in")?.label).toBe("Sign in");
    expect(findElement(els, "apple")?.label).toBe("Sign in with Apple");
    expect(findElement(els, "nothing")).toBeUndefined();
  });
});

describe("device tool", () => {
  let cwd: string;
  beforeAll(async () => {
    cwd = await mkdtemp(path.join(os.tmpdir(), "gg-device-"));
  });
  afterAll(async () => {
    await rm(cwd, { recursive: true, force: true });
  });

  it("picks the booted phone, lists its tree and taps by label, ref and position", async () => {
    const { handler, calls } = fakeHandler([
      { id: "w1", name: "Notes", kind: "window", app: "Notes" },
      { id: "SIM-1", name: "iPhone 17", kind: "ios" },
    ]);
    const tool = createDeviceTool(cwd, handler);
    const out = textOf(
      await tool.execute(
        {
          code: `log(await tree());
log(await tap("sign in"));
log(await tap("d1"));
log(await tap({ x: 0.5, y: 0.5 }));
await type("a@b.co"); await key("enter"); await swipe("up");
return await devices();`,
        },
        ctx,
      ),
    );
    expect(out).toContain('d0 Button "Sign in" at (0.50, 0.85)');
    expect(out).not.toMatch(/d2 Other/);
    expect(out).toContain('Tapped Button "Sign in".');
    expect(out).toContain('Tapped TextField "Email".');
    expect(out).toContain("SIM-1: iPhone 17 [iOS Simulator]");
    expect(calls).toEqual([
      "tap 0.50 0.85",
      "tap 0.50 0.33",
      "tap 0.50 0.50",
      "type a@b.co",
      "key enter",
      "swipe 0.5 0.75 0.5 0.25",
    ]);
  });

  it("explains a missing label, bad swipe and a target without a tree", async () => {
    const { handler } = fakeHandler(
      [{ id: "w1", name: "Calc", kind: "window", app: "Calculator" }],
      {
        canInspect: false,
      },
    );
    const tool = createDeviceTool(cwd, handler);
    expect(textOf(await tool.execute({ code: `await tap("x");` }, ctx))).toMatch(
      /No booted iOS Simulator/,
    );
    const out = textOf(
      await tool.execute(
        { code: `log(await use("calculator")); log(await tree()); await tap("7");` },
        ctx,
      ),
    );
    expect(out).toContain("Using w1: Calc (Calculator) [desktop window]");
    expect(out).toContain("can't be read");
    expect(out).toMatch(/Script failed: .*tap\(\{x, y\}\)/);
    expect(
      textOf(await tool.execute({ code: `await swipe({ from: [0, 0], to: [2, 1] });` }, ctx)),
    ).toMatch(/fractions/);
  });

  it("removes a partial native recording on failed start, not adjacent evidence", async () => {
    const { handler } = fakeHandler([{ id: "w1", name: "App", kind: "window" }]);
    const state = new DeviceState();
    state.session = await handler.open("w1");
    let scratch = "";
    const neighbor = path.join(cwd, ".gg", "device", "rec-existing");
    await mkdir(neighbor, { recursive: true });
    const kept = path.join(neighbor, "clip.mp4");
    await writeFile(kept, "keep");
    state.session.startRecording = async (file) => {
      scratch = path.dirname(file);
      await writeFile(file, "partial");
      throw new Error("encoder failed");
    };
    const result = await createDeviceTool(cwd, handler, state).execute(
      { code: "await record();" },
      ctx,
    );
    expect(textOf(result)).toContain("encoder failed");
    expect(state.recording).toBeUndefined();
    expect(existsSync(scratch)).toBe(false);
    expect(await readFile(kept, "utf8")).toBe("keep");
  });

  it("stops native capture on cancellation between calls, exactly once", async () => {
    const { handler } = fakeHandler([{ id: "w1", name: "App", kind: "window" }]);
    const state = new DeviceState();
    const controller = new AbortController();
    const stop = vi.fn(async () => ({ path: "unused" }));
    state.session = await handler.open("w1");
    state.session.startRecording = async () => ({ stop });
    const tool = createDeviceTool(cwd, handler, state);
    const call = new AbortController();
    await tool.execute(
      { code: "await record();" },
      { ...ctx, signal: call.signal, runSignal: controller.signal },
    );
    const dir = state.recording!.dir;
    call.abort(new DOMException("Deadline", "TimeoutError"));
    expect(state.recording?.dir).toBe(dir);
    controller.abort();
    await state.shutdown();
    expect(state.recording).toBeUndefined();
    expect(stop).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(existsSync(dir)).toBe(false));
  });

  it("attaches screenshots with previews", async () => {
    const { handler } = fakeHandler([{ id: "E1", name: "Pixel", kind: "android" }]);
    const r = (await createDeviceTool(cwd, handler).execute(
      { code: `return await screenshot();` },
      ctx,
    )) as StructuredToolResult;
    const blocks = r.content as { type: string; text?: string }[];
    expect(blocks[0]!.text).toMatch(/^Screenshots → .*\.gg[\\/]device[\\/]shot-\d+-1\.png$/);
    expect(blocks.some((b) => b.type === "image")).toBe(true);
  });
});

async function canLaunch(): Promise<boolean> {
  try {
    const name: string = "playwright";
    const { chromium } = (await import(name)) as {
      chromium: { launch(o: object): Promise<{ close(): Promise<void> }> };
    };
    await (await chromium.launch({ headless: true })).close();
    return true;
  } catch {
    return false;
  }
}
const noBrowser = !(await canLaunch());

describe.skipIf(noBrowser)("device recording", { timeout: 60_000 }, () => {
  it("records a window frame by frame and composites it into a video", async () => {
    const cwd = await mkdtemp(path.join(os.tmpdir(), "gg-device-rec-"));
    const state = new DeviceState();
    try {
      const { handler } = fakeHandler([{ id: "w1", name: "App", kind: "window", app: "App" }]);
      const tool = createDeviceTool(cwd, handler, state);
      await tool.execute(
        { code: `await use("w1"); return await record({ title: "Tapping" });` },
        ctx,
      );
      expect(state.recording).toBeDefined();
      const r = (await tool.execute(
        {
          code: `await note("Tap"); await tap({ x: 0.5, y: 0.5 }); await wait(600); return await stop({ verdict: "pass" });`,
        },
        ctx,
      )) as StructuredToolResult;
      const videos = (r.details as { videos: { path: string }[] }).videos;
      expect(existsSync(videos[0]!.path)).toBe(true);
      expect(state.recording).toBeUndefined();
    } finally {
      await state.shutdown();
      await rm(cwd, { recursive: true, force: true });
    }
  });
});
