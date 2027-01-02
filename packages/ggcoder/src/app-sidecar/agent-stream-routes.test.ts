import { afterEach, describe, expect, it } from "vitest";
import type { AgentStreamFrame } from "@kenkaiiii/gg-protocol";
import { AgentStream, type StreamCapture, type StreamPage } from "./agent-stream.js";
import { parseStreamInput } from "./agent-stream-routes.js";

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

class FakeCapture implements StreamCapture {
  owner: "agent" | "human" = "agent";
  sent: [string, Record<string, unknown>][] = [];
  listeners = new Set<(f: { data: string; t: number; width: number; height: number }) => void>();
  subscribe(fn: (f: { data: string; t: number; width: number; height: number }) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  async input(method: string, params: Record<string, unknown>) {
    this.sent.push([method, params]);
  }
  paint(data: string) {
    for (const fn of this.listeners) fn({ data, t: Date.now(), width: 1280, height: 800 });
  }
}

const page = (url: string): StreamPage => ({
  url: () => url,
  title: async () => "T",
  isClosed: () => false,
});

describe("AgentStream", () => {
  let stop: (() => void) | undefined;
  afterEach(() => stop?.());

  it("streams the active tab, throttled, and follows a new tab", async () => {
    const a = page("http://a/");
    const b = page("http://b/");
    const caps = new Map([
      [a, new FakeCapture()],
      [b, new FakeCapture()],
    ]);
    let active: StreamPage = a;
    const stream = new AgentStream({
      browser: () => ({ activePage: active, capture: async (p) => caps.get(p)! }),
      fps: 10,
      followMs: 10_000,
    });
    const frames: AgentStreamFrame[] = [];
    stop = stream.watch((f) => frames.push(f));
    await tick(5);
    expect(stream.source).toBe("browser");
    caps.get(a)!.paint("1");
    caps.get(a)!.paint("2");
    caps.get(a)!.paint("3");
    await tick(150);
    const data = frames.filter((f) => f.type === "frame").map((f) => (f as { data: string }).data);
    // First goes at once; the burst collapses to the newest.
    expect(data).toEqual(["1", "3"]);
    active = b;
    await stream.tick();
    expect(caps.get(a)!.listeners.size).toBe(0);
    caps.get(b)!.paint("b1");
    await tick(150);
    expect(frames.at(-1)).toMatchObject({ type: "frame", data: "b1", url: "http://b/" });
  });

  it("keeps one hold through multiple watchers and ignores late wakeups after a restart", async () => {
    const p = page("http://localhost/");
    const cap = new FakeCapture();
    const stale = new FakeCapture();
    const pending: ((value: FakeCapture) => void)[] = [];
    let holds = 0;
    const stream = new AgentStream({
      browser: () => ({
        activePage: p,
        acquire() {
          holds++;
          return () => {
            holds--;
          };
        },
        capture: () => new Promise<FakeCapture>((r) => pending.push(r)),
      }),
      followMs: 10000,
    });
    const off = stream.watch(() => {});
    expect(holds).toBe(1);
    off();
    expect(holds).toBe(0);
    stop = stream.watch(() => {});
    const second = stream.watch(() => {});
    expect(holds).toBe(1);
    pending[0]!(stale);
    pending[1]!(cap);
    pending[2]!(cap);
    await tick();
    expect(stale.listeners.size).toBe(0);
    expect(cap.listeners.size).toBe(1);
    second();
    expect(holds).toBe(1);
    stop();
    expect(holds).toBe(0);
    expect(cap.listeners.size).toBe(0);
  });

  it("takes over, maps input to CDP, and gives back when the last watcher leaves", async () => {
    const p = page("http://a/");
    const cap = new FakeCapture();
    const stream = new AgentStream({
      browser: () => ({ activePage: p, capture: async () => cap }),
    });
    const frames: AgentStreamFrame[] = [];
    const off = stream.watch((f) => frames.push(f));
    await tick(5);
    await expect(stream.input({ type: "text", text: "x" })).rejects.toThrow(/Take over first/);
    await stream.input({ type: "take" });
    expect(cap.owner).toBe("human");
    expect(frames).toContainEqual({ type: "owner", owner: "human" });
    await stream.input({ type: "mouse", action: "down", x: 10, y: 20 });
    await stream.input({ type: "key", action: "down", key: "a", text: "a" });
    await stream.input({ type: "key", action: "down", key: "Enter" });
    await stream.input({ type: "text", text: "hello" });
    expect(cap.sent).toEqual([
      [
        "Input.dispatchMouseEvent",
        { type: "mousePressed", x: 10, y: 20, button: "left", clickCount: 1 },
      ],
      ["Input.dispatchKeyEvent", { type: "keyDown", key: "a", text: "a" }],
      ["Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Enter" }],
      ["Input.insertText", { text: "hello" }],
    ]);
    off();
    expect(cap.owner).toBe("agent");
  });

  it("polls the device when there is no browser, taps by fraction, and says idle otherwise", async () => {
    const taps: number[][] = [];
    let dev:
      | {
          canInput: boolean;
          screenshot(): Promise<Buffer>;
          tap(x: number, y: number): Promise<void>;
          type(): Promise<void>;
        }
      | undefined = {
      canInput: true,
      screenshot: async () => {
        const png = Buffer.alloc(24);
        png.writeUInt32BE(0x89504e47, 0);
        png.writeUInt32BE(390, 16);
        png.writeUInt32BE(844, 20);
        return png;
      },
      tap: async (x, y) => void taps.push([x, y]),
      type: async () => {},
    };
    const stream = new AgentStream({
      browser: () => undefined,
      device: () => ({ session: dev }),
      devicePollMs: 20,
      followMs: 10_000,
    });
    const frames: AgentStreamFrame[] = [];
    stop = stream.watch((f) => frames.push(f));
    await tick(40);
    expect(frames[0]).toMatchObject({ type: "frame", source: "device", width: 390, height: 844 });
    await stream.input({ type: "take" });
    await stream.input({ type: "mouse", action: "up", x: 195, y: 211 });
    expect(taps).toEqual([[0.5, 0.25]]);
    dev = undefined;
    await stream.tick();
    expect(frames.at(-1)).toEqual({ type: "idle" });
  });
});

describe("parseStreamInput", () => {
  it("keeps only well-formed messages", () => {
    expect(parseStreamInput({ type: "take" })).toEqual({ type: "take" });
    expect(parseStreamInput({ type: "mouse", action: "down", x: 1, y: 2, button: "evil" })).toEqual(
      {
        type: "mouse",
        action: "down",
        x: 1,
        y: 2,
      },
    );
    expect(parseStreamInput({ type: "mouse", action: "drag", x: 1, y: 2 })).toBeNull();
    expect(parseStreamInput({ type: "key", action: "down", key: "x".repeat(40) })).toBeNull();
    expect(parseStreamInput({ type: "text", text: 5 })).toBeNull();
    expect(parseStreamInput("take")).toBeNull();
  });
});
