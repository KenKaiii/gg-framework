import http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import type { DeviceDriver } from "./devices.js";
import {
  ansiToHtml,
  capOutput,
  createMirrorServer,
  parseInput,
  pickable,
  type MirrorServer,
} from "./mirror.js";

const JPEG = (n: number) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, n]);
const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

describe("ansiToHtml", () => {
  it("keeps colours and weight, escapes HTML, drops other escapes", () => {
    expect(ansiToHtml("\x1b[1;32mok\x1b[0m <b>")).toBe(
      '<span style="color:#98c379;font-weight:700">ok</span> &lt;b&gt;',
    );
    expect(ansiToHtml("\x1b[2K\x1b[1Ghi")).toBe("hi");
    expect(ansiToHtml("\x1b[38;5;196mred")).toContain("color:rgb(255,0,0)");
    expect(ansiToHtml("\x1b[38;2;1;2;3mx")).toContain("color:rgb(1,2,3)");
  });

  it("shows a progress line's last rewrite", () => {
    expect(ansiToHtml("10%\r50%\r100%\ndone")).toBe("100%\ndone");
  });
});

describe("mirror helpers", () => {
  it("keeps the latest output when it's too long", () => {
    const capped = capOutput("a\n".repeat(50) + "end", 20);
    expect(capped.startsWith("[earlier output trimmed]\n")).toBe(true);
    expect(capped.endsWith("end")).toBe(true);
    expect(capOutput("short", 20)).toBe("short");
  });

  it("accepts only well-formed input", () => {
    expect(parseInput({ type: "tap", x: 0.5, y: 0.2 })).toEqual({ type: "tap", x: 0.5, y: 0.2 });
    expect(parseInput({ type: "tap", x: 2, y: 0 })).toBeNull();
    expect(parseInput({ type: "swipe", x1: 0, y1: 0, x2: 1, y2: 1, ms: 99_999 })).toMatchObject({
      ms: 3000,
    });
    expect(parseInput({ type: "text", text: "x".repeat(501) })).toBeNull();
    expect(parseInput({ type: "key", key: "enter" })).toEqual({ type: "key", key: "enter" });
    expect(parseInput({ type: "key", key: "rm -rf" })).toBeNull();
    expect(parseInput("tap")).toBeNull();
  });

  it("skips boxes that cover the whole screen or nothing", () => {
    const el = (w: number, h: number) => ({ role: "View", label: "", x: 0, y: 0, w, h });
    expect(pickable([el(1, 1), el(0.5, 0.1), el(0.001, 0.5)])).toEqual([el(0.5, 0.1)]);
  });
});

function fakeDriver() {
  let shots = 0;
  const taps: Array<[number, number]> = [];
  const driver: DeviceDriver = {
    device: { platform: "ios", id: "U1", name: "iPhone 17 Pro" },
    canInput: true,
    canInspect: true,
    screenshot: async () => JPEG(++shots),
    elements: async () => [{ role: "Button", label: "Order", x: 0.1, y: 0.1, w: 0.8, h: 0.05 }],
    tap: async (x, y) => void taps.push([x, y]),
    swipe: async () => {},
    type: async () => {},
    key: async () => {},
  };
  return { driver, taps, shots: () => shots };
}

async function start(server: MirrorServer): Promise<number> {
  const port = await server.listen(0);
  closers.push(server.close);
  return port;
}

function events(port: number, until: (body: string) => boolean) {
  let req!: http.ClientRequest;
  const body = new Promise<string>((resolve, reject) => {
    req = http.get({ host: "127.0.0.1", port, path: "/__mirror/events", agent: false }, (res) => {
      let buf = "";
      res.on("data", (c: Buffer) => {
        buf += c.toString();
        if (until(buf)) resolve(buf);
      });
    });
    req.on("error", (e) => (e.message.includes("hang up") ? undefined : reject(e)));
  });
  return { body, stop: () => req.destroy() };
}

function request(port: number, method: string, pathname: string, body?: string, headers = {}) {
  return new Promise<{ status: number; type: string; body: Buffer }>((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, path: pathname, method, headers, agent: false },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            type: String(res.headers["content-type"] ?? ""),
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

describe("device mirror", () => {
  it("shows the screen and its elements, and sends taps to the device", async () => {
    const fake = fakeDriver();
    const mirror = createMirrorServer({
      mode: "device",
      title: "iPhone",
      connect: async () => fake.driver,
    });
    const port = await start(mirror);
    const page = await request(port, "GET", "/");
    expect(page.body.toString()).toContain("/__mirror/events");

    const stream = events(port, (b) => b.includes("event: elements"));
    const got = await stream.body;
    expect(got).toContain("event: frame");
    expect(got).toContain('"label":"Order"');
    const shot = await request(port, "GET", "/__mirror/frame?seq=1");
    expect(shot.type).toBe("image/jpeg");

    const tap = await request(
      port,
      "POST",
      "/__mirror/input",
      JSON.stringify({ type: "tap", x: 0.5, y: 0.5 }),
      {
        origin: `http://localhost:${port}`,
      },
    );
    expect(tap.status).toBe(204);
    expect(fake.taps).toEqual([[0.5, 0.5]]);
    const evil = await request(
      port,
      "POST",
      "/__mirror/input",
      JSON.stringify({ type: "tap", x: 0, y: 0 }),
      {
        origin: "https://evil.example",
      },
    );
    expect(evil.status).toBe(403);
    stream.stop();
  });

  it("stops taking screenshots once nobody watches", async () => {
    const fake = fakeDriver();
    const mirror = createMirrorServer({
      mode: "device",
      title: "iPhone",
      connect: async () => fake.driver,
    });
    const port = await start(mirror);
    expect(fake.shots()).toBe(0);
    const stream = events(port, (b) => b.includes("event: frame"));
    await stream.body;
    stream.stop();
    await new Promise((r) => setTimeout(r, 100));
    expect(mirror.watching()).toBe(0);
    const after = fake.shots();
    await new Promise((r) => setTimeout(r, 600));
    expect(fake.shots()).toBe(after);
  });

  it("says when no simulator runs, and refuses other Host names", async () => {
    const mirror = createMirrorServer({
      mode: "device",
      title: "iPhone",
      connect: async () => null,
    });
    const port = await start(mirror);
    const stream = events(port, (b) => b.includes("No simulator or emulator is running"));
    expect(await stream.body).toContain("No simulator");
    stream.stop();
    expect((await request(port, "GET", "/", undefined, { host: "evil.example" })).status).toBe(403);
  });
});

describe("terminal mirror", () => {
  it("shows a command-line app's output", async () => {
    const mirror = createMirrorServer({ mode: "terminal", title: "cargo run" });
    const port = await start(mirror);
    mirror.setTerminal({
      command: "cargo run",
      output: "\x1b[31merror\x1b[0m",
      running: false,
      exitCode: 1,
    });
    const stream = events(port, (b) => b.includes("event: terminal"));
    const got = await stream.body;
    expect(got).toContain("cargo run");
    expect(got).toContain("color:#e06c75");
    expect(got).toContain('"exitCode":1');
    stream.stop();
  });
});
