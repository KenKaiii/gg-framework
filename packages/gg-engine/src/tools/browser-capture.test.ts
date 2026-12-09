import os from "node:os";
import path from "node:path";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { afterEach, describe, expect, it } from "vitest";
import { PageCapture, Recording, type CdpLike } from "./browser-capture.js";

class FakeCdp implements CdpLike {
  sent: { method: string; params?: Record<string, unknown> }[] = [];
  handlers = new Map<string, Set<(p: never) => void>>();
  detached = false;
  async send(method: string, params?: Record<string, unknown>): Promise<unknown> {
    this.sent.push({ method, params });
    return {};
  }
  on(event: string, fn: (p: never) => void): void {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)!.add(fn);
  }
  off(event: string, fn: (p: never) => void): void {
    this.handlers.get(event)?.delete(fn);
  }
  async detach(): Promise<void> {
    this.detached = true;
  }
  frame(sessionId: number, timestamp: number): void {
    const payload = {
      data: Buffer.from(`jpeg-${sessionId}`).toString("base64"),
      sessionId,
      metadata: { timestamp, deviceWidth: 1280, deviceHeight: 800 },
    };
    for (const fn of this.handlers.get("Page.screencastFrame") ?? []) fn(payload as never);
  }
  methods(): string[] {
    return this.sent.map((s) => s.method);
  }
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("PageCapture", () => {
  it("runs the screencast only while someone listens and acks every frame", async () => {
    const cdp = new FakeCdp();
    const cap = new PageCapture(cdp);
    expect(cap.active).toBe(false);
    const got: number[] = [];
    const off = cap.subscribe((f) => got.push(f.t));
    await tick();
    expect(cdp.methods()).toEqual(["Page.startScreencast"]);
    cdp.frame(7, 1000.5);
    expect(got).toEqual([1_000_500]);
    expect(cdp.sent.at(-1)).toEqual({
      method: "Page.screencastFrameAck",
      params: { sessionId: 7 },
    });
    expect(cap.latest).toMatchObject({ width: 1280, height: 800 });
    const off2 = cap.subscribe(() => {});
    off();
    await tick();
    expect(cdp.methods()).not.toContain("Page.stopScreencast");
    off2();
    await tick();
    expect(cdp.methods()).toContain("Page.stopScreencast");
    expect(cap.active).toBe(false);
  });

  it("keeps feeding other consumers when one throws, and detaches on close", async () => {
    const cdp = new FakeCdp();
    const cap = new PageCapture(cdp);
    const got: number[] = [];
    cap.subscribe(() => {
      throw new Error("bad consumer");
    });
    cap.subscribe((f) => got.push(f.t));
    cdp.frame(1, 2);
    expect(got).toHaveLength(1);
    expect(cap.owner).toBe("agent");
    await cap.close();
    expect(cdp.detached).toBe(true);
    cdp.frame(2, 3);
    expect(got).toHaveLength(1);
    await expect(cap.input("Input.insertText", { text: "x" })).rejects.toThrow(/closed/);
  });
});

describe("Recording", () => {
  let dir: string;
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("writes frames to disk, seeds the current picture and follows a new tab", async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "gg-rec-"));
    let clock = 5_000;
    const now = () => clock;
    const a = new FakeCdp();
    const capA = new PageCapture(a, { now });
    a.frame(1, 4); // painted before the recording started
    const rec = new Recording(path.join(dir, "r"), now);
    await rec.init();
    rec.follow(capA);
    expect(rec.frames).toHaveLength(1);
    expect(rec.frames[0]!.t).toBe(5_000);
    clock = 6_000;
    rec.note("Testing login");
    rec.click(10, 20);
    a.frame(2, 6.5);
    const b = new FakeCdp();
    const capB = new PageCapture(b, { now });
    rec.follow(capB);
    await tick();
    expect(a.methods()).toContain("Page.stopScreencast");
    b.frame(3, 7);
    a.frame(4, 8); // old tab: ignored
    await rec.stop();
    b.frame(5, 9); // after stop: ignored
    expect(rec.frames.map((f) => f.t)).toEqual([5_000, 6_500, 7_000]);
    expect(rec.events).toEqual([
      { t: 6_000, kind: "note", text: "Testing login" },
      { t: 6_000, kind: "click", x: 10, y: 20 },
    ]);
    for (const f of rec.frames) expect(existsSync(f.file)).toBe(true);
  });
});
