import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackgroundProcess } from "@kenkaiiii/gg-engine/internal/core/process-manager.js";
import type { SessionContext, SseClient } from "../session-types.js";
import type { DeviceDriver } from "./devices.js";
import type { CommandRun, Spawner } from "./refresh.js";
import {
  appModeOf,
  createLivePreviewManager,
  missingToolsNote,
  findLivePreviewAssets,
  parseDevUrl,
  type LivePreviewManager,
  type LivePreviewStatus,
} from "./manager.js";

let dir: string;
let manager: LivePreviewManager;
let created: SessionContext[];
let closed: string[];
let dev: http.Server;
let devUrl: string;

function fakeCtx(
  id: string,
  cwd: string,
  processes: BackgroundProcess[] = [],
  opts: { busy?: boolean; notes?: string[]; inputs?: Array<[string, string]> } = {},
): SessionContext {
  const clients = new Set<SseClient>();
  return {
    id,
    cwd,
    clients,
    session: {
      listBackgroundProcesses: () => processes,
      notifyPreview: (text: string) => {
        opts.notes?.push(text);
        return true;
      },
      isWritingFiles: () => false,
      sendBackgroundInput: async (id: string, input: string) => {
        opts.inputs?.push([id, input]);
        return `Sent input to ${id}.`;
      },
    },
    isBusy: () => opts.busy === true,
    broadcast: (type: string, data: unknown) => {
      for (const c of clients) c.res.write(`data: ${JSON.stringify({ type, data })}\n\n`);
    },
    handle: (_req: http.IncomingMessage, res: http.ServerResponse, url: string) => {
      if (url === "/events") {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write(`data: {"type":"ready"}\n\n`);
        return;
      }
      res.writeHead(200).end("{}");
    },
  } as unknown as SessionContext;
}

function get(port: number, pathname: string, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = http.get(
      {
        host: "127.0.0.1",
        port,
        path: pathname,
        headers: { host: `localhost:${port}`, ...headers },
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (c: string) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      },
    );
    req.on("error", reject);
  });
}

// One tab's event stream: what it got up to `until` (or just its `ready` frame).
function tabEvents(framePort: number, tab: string, until = "ready") {
  return new Promise<string>((resolve, reject) => {
    const req = http.get(
      {
        host: "127.0.0.1",
        port: framePort,
        path: "/api/events",
        headers: { host: `127.0.0.1:${framePort}`, "x-gg-live": "1", "x-gg-live-tab": tab },
      },
      (res) => {
        let body = "";
        res.on("data", (c: Buffer) => {
          body += c.toString();
          // Past `ready` the replay is written in the same tick: give it a beat to arrive.
          if (body.includes(until))
            setTimeout(() => {
              req.destroy();
              resolve(body);
            }, 20);
        });
      },
    );
    req.on("error", (e) => (e.message.includes("socket hang up") ? undefined : reject(e)));
  });
}

async function framePortOf(status: { url: string | null }): Promise<number> {
  const page = await get(Number(new URL(status.url!).port), "/", { "sec-fetch-dest": "document" });
  return Number(/127\.0\.0\.1:(\d+)/.exec(page.body)![1]);
}

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "gg-live-"));
  await fs.writeFile(path.join(dir, "page.js"), "/* page */");
  await fs.writeFile(path.join(dir, "frame.html"), "<!doctype html>");
  created = [];
  closed = [];
  manager = createLivePreviewManager({
    assetsDir: dir,
    createSession: async (cwd) => {
      const ctx = fakeCtx(`preview-${created.length + 1}`, cwd);
      created.push(ctx);
      return ctx;
    },
    closeSession: async (id) => void closed.push(id),
    usage: async () => ({}),
  });
  dev = http.createServer((_req, res) =>
    res
      .writeHead(200, { "content-type": "text/html" })
      .end("<html><head></head><body>app</body></html>"),
  );
  await new Promise<void>((r) => dev.listen(0, "127.0.0.1", r));
  devUrl = `http://127.0.0.1:${(dev.address() as AddressInfo).port}/`;
});

afterEach(async () => {
  await manager.stopAll();
  dev.closeAllConnections();
  await new Promise<void>((r) => dev.close(() => r()));
  await fs.rm(dir, { recursive: true, force: true });
});

describe("parseDevUrl", () => {
  it("accepts a bare host:port and refuses https and other schemes", () => {
    expect(String(parseDevUrl("localhost:3000"))).toBe("http://localhost:3000/");
    expect(String(parseDevUrl("http://0.0.0.0:8080/app"))).toBe("http://localhost:8080/app");
    expect(parseDevUrl("https://localhost:3000")).toMatchObject({
      error: expect.stringContaining("https"),
    });
    expect(parseDevUrl("ftp://x")).toMatchObject({ error: expect.any(String) });
  });
});

describe("live preview manager", () => {
  it("starts its own session in the window's folder and serves the page with the overlay", async () => {
    const window = fakeCtx("w1", "/proj");
    const status = await manager.start(window, { url: devUrl });
    expect(status.running).toBe(true);
    expect(created.map((c) => c.cwd)).toEqual(["/proj"]);
    expect(manager.isPreviewSession("preview-1")).toBe(true);
    const port = Number(new URL(status.url!).port);
    const page = await get(port, "/", { "sec-fetch-dest": "document" });
    expect(page.body).toMatch(
      /<head><script defer src="http:\/\/127\.0\.0\.1:\d+\/page\.js"><\/script><\/head>/,
    );
    const framePort = Number(/127\.0\.0\.1:(\d+)/.exec(page.body)![1]);
    const script = await get(framePort, "/page.js", { host: `127.0.0.1:${framePort}` });
    expect(script.body).toBe("/* page */");
  });

  it("finds the dev server in the window's background process logs", async () => {
    const log = path.join(dir, "dev.log");
    await fs.writeFile(log, `  Local:   ${devUrl}\n`);
    const window = fakeCtx("w1", "/proj", [
      {
        id: "b1",
        pid: 1,
        command: "pnpm dev",
        logFile: log,
        startedAt: 1,
        exitCode: null,
      } as BackgroundProcess,
    ]);
    const status = await manager.start(window);
    expect(status.target).toBe(devUrl.replace("127.0.0.1", "localhost"));
  });

  it("asks for an address when nothing is running, and explains https", async () => {
    expect(await manager.start(fakeCtx("w1", "/proj"))).toMatchObject({
      running: false,
      needsUrl: true,
    });
    expect(
      await manager.start(fakeCtx("w1", "/proj"), { url: "https://localhost:3000" }),
    ).toMatchObject({
      running: false,
      error: expect.stringContaining("https"),
    });
    expect(created).toEqual([]);
  });

  it("reuses one preview for a double start and keeps the port for the project", async () => {
    const window = fakeCtx("w1", "/proj");
    const [a, b] = await Promise.all([
      manager.start(window, { url: devUrl }),
      manager.start(window, { url: devUrl }),
    ]);
    expect(a.url).toBe(b.url);
    expect(created).toHaveLength(1);
    await manager.stop("w1");
    expect(closed).toEqual(["preview-1"]);
    expect(manager.status("w1").running).toBe(false);
    const again = await manager.start(window, { url: devUrl });
    expect(again.url).toBe(a.url);
  });

  it("tells the window when its preview starts and stops", async () => {
    const changes: Array<[string, boolean]> = [];
    const watched = createLivePreviewManager({
      assetsDir: dir,
      createSession: async (cwd) => fakeCtx("preview-x", cwd),
      closeSession: async () => {},
      usage: async () => ({}),
      onChange: (id, s) => changes.push([id, s.running]),
    });
    await watched.start(fakeCtx("w1", "/proj"), { url: devUrl });
    await watched.stop("w1");
    expect(changes).toEqual([
      ["w1", true],
      ["w1", false],
    ]);
  });

  it("stops when its window closes; a tab's own session closing resets only that tab", async () => {
    const status = await manager.start(fakeCtx("w1", "/a"), { url: devUrl });
    await manager.start(fakeCtx("w2", "/b"), { url: devUrl });
    await tabEvents(await framePortOf(status), "tab-aaaaaaaa");
    expect(manager.isPreviewSession("preview-1")).toBe(true);
    await manager.onSessionClosed("preview-1");
    expect(manager.status("w1").running).toBe(true);
    expect(manager.isPreviewSession("preview-1")).toBe(false);
    await manager.onSessionClosed("w1");
    expect(manager.status("w1").running).toBe(false);
    await manager.onSessionClosed("w2");
    expect(closed.sort()).toEqual(["preview-1", "preview-2"]);
  });

  it("gives every browser tab its own chat, and replays a tab's own chat after a reload", async () => {
    const status = await manager.start(fakeCtx("w1", "/proj"), { url: devUrl });
    const framePort = await framePortOf(status);
    // The first tab takes the session made at start.
    await tabEvents(framePort, "tab-aaaaaaaa");
    expect(created).toHaveLength(1);
    created[0].broadcast("live_preview_prompt", { text: "make it blue" });
    const other = await tabEvents(framePort, "tab-bbbbbbbb");
    expect(created.map((c) => c.cwd)).toEqual(["/proj", "/proj"]);
    expect(other).not.toContain("make it blue");
    created[1].broadcast("live_preview_prompt", { text: "make it red" });
    const reloaded = await tabEvents(framePort, "tab-aaaaaaaa", "make it blue");
    expect(reloaded).toContain("ready");
    expect(reloaded).not.toContain("make it red");
    expect(created).toHaveLength(2);
    expect(manager.isPreviewSession("preview-2")).toBe(true);
  });

  it("past the tab limit, closes the oldest idle tab and gives a new tab's parallel requests one session", async () => {
    const status = await manager.start(fakeCtx("w1", "/proj"), { url: devUrl });
    const framePort = await framePortOf(status);
    for (let i = 0; i < 8; i++) await tabEvents(framePort, `tab-old-000${i}`);
    expect(created).toHaveLength(8);
    // Each stream closed above: give the server a beat to count them gone.
    await new Promise((r) => setTimeout(r, 50));
    const state = (tab: string) =>
      get(framePort, "/api/state", {
        host: `127.0.0.1:${framePort}`,
        "x-gg-live": "1",
        "x-gg-live-tab": tab,
      });
    const replies = await Promise.all([state("tab-new-0000"), state("tab-new-0000")]);
    expect(replies.map((r) => r.status)).toEqual([200, 200]);
    expect(created).toHaveLength(9);
    expect(closed).toEqual(["preview-1"]);
    // The tab that was closed starts over on its next request, and the next-oldest makes room.
    await state("tab-old-0000");
    expect(created).toHaveLength(10);
    expect(closed).toEqual(["preview-1", "preview-2"]);
  });

  it("closes a tab's session once the tab has been gone a while, unless it's working", async () => {
    let busy = true;
    const idle = createLivePreviewManager({
      assetsDir: dir,
      createSession: async (cwd) => {
        const ctx = fakeCtx(`idle-${created.length + 1}`, cwd);
        ctx.isBusy = () => busy;
        created.push(ctx);
        return ctx;
      },
      closeSession: async (id) => void closed.push(id),
      usage: async () => ({}),
      tabIdleMs: 30,
    });
    try {
      const status = await idle.start(fakeCtx("w1", "/proj"), { url: devUrl });
      await tabEvents(await framePortOf(status), "tab-aaaaaaaa");
      await new Promise((r) => setTimeout(r, 120));
      expect(closed).toEqual([]);
      busy = false;
      await vi.waitFor(() => expect(closed).toEqual(["idle-1"]));
      expect(idle.status("w1").running).toBe(true);
    } finally {
      await idle.stopAll();
    }
  });

  it("says so when the overlay isn't in the build", async () => {
    const bare = createLivePreviewManager({
      assetsDir: null,
      createSession: async () => {
        throw new Error("should not start");
      },
      closeSession: async () => {},
      usage: async () => ({}),
    });
    expect(await bare.start(fakeCtx("w1", "/proj"), { url: devUrl })).toMatchObject({
      running: false,
      error: expect.stringContaining("isn't included"),
    });
    expect(findLivePreviewAssets([path.join(dir, "missing"), dir])).toBe(dir);
    expect(findLivePreviewAssets([path.join(dir, "missing")])).toBeNull();
  });
});

describe("live preview with many windows open", () => {
  it("keeps each window on its own project's dev server, session and link", async () => {
    const other = http.createServer((_req, res) =>
      res
        .writeHead(200, { "content-type": "text/html" })
        .end("<html><head></head><body>blog</body></html>"),
    );
    await new Promise<void>((r) => other.listen(0, "127.0.0.1", r));
    const otherUrl = `http://127.0.0.1:${(other.address() as AddressInfo).port}/`;
    try {
      const windowFor = async (id: string, cwd: string, url: string) => {
        const log = path.join(dir, `${id}.log`);
        await fs.writeFile(log, `  Local:   ${url}\n`);
        return fakeCtx(id, cwd, [
          {
            id: `${id}-dev`,
            pid: 1,
            command: "npm run dev",
            logFile: log,
            startedAt: 1,
            exitCode: null,
          } as BackgroundProcess,
        ]);
      };
      const shop = await windowFor("w-shop", "/work/shop", devUrl);
      const blog = await windowFor("w-blog", "/work/blog", otherUrl);
      const shop2 = await windowFor("w-shop-2", "/work/shop", devUrl);
      const [a, b, c] = await Promise.all([
        manager.start(shop),
        manager.start(blog),
        manager.start(shop2),
      ]);
      expect(a.target).toBe(devUrl.replace("127.0.0.1", "localhost"));
      expect(b.target).toBe(otherUrl.replace("127.0.0.1", "localhost"));
      expect(c.target).toBe(a.target);
      expect(new Set([a.url, b.url, c.url]).size).toBe(3);
      expect(created.map((s) => s.cwd).sort()).toEqual(["/work/blog", "/work/shop", "/work/shop"]);
      const blogPage = await get(Number(new URL(b.url!).port), "/", {
        "sec-fetch-dest": "document",
      });
      expect(blogPage.body).toContain("blog");

      await manager.stop("w-blog");
      expect(manager.status("w-blog").running).toBe(false);
      expect(manager.status("w-shop").running).toBe(true);
      expect(manager.status("w-shop-2").running).toBe(true);
    } finally {
      other.closeAllConnections();
      await new Promise<void>((r) => other.close(() => r()));
    }
  });

  it("finds a server the user started in the project when the window started none", async () => {
    const scanned: string[] = [];
    const scanning = createLivePreviewManager({
      assetsDir: dir,
      createSession: async (cwd) => fakeCtx("preview-s", cwd),
      closeSession: async () => {},
      usage: async () => ({}),
      scan: async (cwd) => (
        scanned.push(cwd),
        cwd === "/work/shop" ? [Number(new URL(devUrl).port)] : []
      ),
      probe: async () => "html",
    });
    try {
      expect((await scanning.start(fakeCtx("w1", "/work/shop"))).running).toBe(true);
      expect(await scanning.start(fakeCtx("w2", "/work/blog"))).toMatchObject({
        running: false,
        needsUrl: true,
      });
      expect(scanned).toEqual(["/work/shop", "/work/blog"]);
    } finally {
      await scanning.stopAll();
    }
  });
});

describe("live preview in the app's own panel", () => {
  it("makes no spare session, and marks the window so later starts open no browser", async () => {
    const window = fakeCtx("w1", "/proj");
    expect(await manager.start(window, { inApp: true })).toMatchObject({
      running: false,
      needsUrl: true,
      inApp: true,
    });
    // The agent starts it later (the live_preview tool passes no inApp).
    const status = await manager.start(window, { url: devUrl });
    expect(status).toMatchObject({ running: true, inApp: true });
    expect(created).toEqual([]);
    expect(manager.isPreviewSession("preview-1")).toBe(false);
    // The browser chat still gets a session when a tab opens.
    await tabEvents(await framePortOf(status), "tab-aaaaaaaa");
    expect(created.map((c) => c.cwd)).toEqual(["/proj"]);
    // Opening it in the browser from the deck clears the mark.
    expect((await manager.start(window, { inApp: false })).inApp).toBeUndefined();
  });

  it("checks whether the dev server still answers", async () => {
    const window = fakeCtx("w1", "/proj");
    expect(await manager.check("w1")).toEqual({ running: false, url: null, target: null });
    await manager.start(window, { url: devUrl, inApp: true });
    expect(await manager.check("w1")).toMatchObject({ running: true, up: true, inApp: true });
    expect(manager.status("w1").up).toBeUndefined();
    dev.closeAllConnections();
    await new Promise<void>((r) => dev.close(() => r()));
    expect(await manager.check("w1")).toMatchObject({ running: true, up: false });
    // afterEach closes it again.
    dev = http.createServer();
    await new Promise<void>((r) => dev.listen(0, "127.0.0.1", r));
  });
});

// File watching can lag on a loaded machine.
const WAIT = { timeout: 5000 };

/** macOS can drop a change made just as the watcher starts: save again until one lands. */
async function saveUntil(file: string, content: string, landed: () => boolean) {
  await vi.waitFor(
    async () => {
      if (landed()) return;
      await fs.writeFile(file, content);
      throw new Error(`No reaction yet to saving ${path.basename(file)}`);
    },
    // Spaced past the settle window, so each save gets to land.
    { ...WAIT, interval: 500 },
  );
}

describe("live preview keeps itself current", () => {
  let project: string;
  let statuses: Array<{ windowId: string; status: LivePreviewStatus }>;
  let live: LivePreviewManager;
  let up: boolean;

  beforeEach(async () => {
    project = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "gg-live-proj-")));
    await fs.mkdir(path.join(project, "public"));
    await fs.writeFile(
      path.join(project, "public", "index.html"),
      "<html><head></head><body>v1</body></html>",
    );
    statuses = [];
    up = true;
    live = createLivePreviewManager({
      assetsDir: dir,
      createSession: async (cwd) => fakeCtx("preview-x", cwd),
      closeSession: async () => {},
      usage: async () => ({}),
      onChange: (windowId, status) => statuses.push({ windowId, status }),
      settleMs: 60,
      downCheckMs: 50,
      isUp: async () => up,
    });
  });

  afterEach(async () => {
    await live.stopAll();
    await fs.rm(project, { recursive: true, force: true });
  });

  // The page's reload channel: `ready` once open, `reloaded` on the first reload event.
  function nextReload(port: number) {
    let onOpen!: () => void;
    let onReload!: () => void;
    const ready = new Promise<void>((r) => (onOpen = r));
    const reloaded = new Promise<void>((r) => (onReload = r));
    const req = http.get(
      {
        host: "127.0.0.1",
        port,
        path: "/__gg_live/events",
        headers: { host: `localhost:${port}` },
      },
      (res) => {
        onOpen();
        res.on("data", (c: Buffer) => {
          if (c.toString().includes("event: reload")) onReload();
        });
      },
    );
    req.on("error", () => {});
    return { ready, reloaded: () => reloaded, stop: () => req.destroy() };
  }

  it("serves project folders itself and reloads the page when they change", async () => {
    const window = fakeCtx("w1", project);
    const status = await live.start(window, { serve: ["public"], inApp: true });
    expect(status.running).toBe(true);
    const port = Number(new URL(status.url!).port);
    expect(status.target).toBe(`http://localhost:${port}/`);
    const page = await get(port, "/", { "sec-fetch-dest": "document" });
    expect(page.body).toContain("v1");
    expect(page.body).toContain("page.js");

    const channel = nextReload(port);
    await channel.ready;
    let reloaded = false;
    void channel.reloaded().then(() => (reloaded = true));
    await saveUntil(
      path.join(project, "public", "index.html"),
      "<html><head></head><body>v2</body></html>",
      () => reloaded,
    );
    channel.stop();
    expect((await get(port, "/", { "sec-fetch-dest": "document" })).body).toContain("v2");
    await vi.waitFor(
      () => expect(statuses.at(-1)?.status.activity).toMatchObject({ state: "reloaded" }),
      WAIT,
    );
    // The same folders again keep the same preview.
    expect((await live.start(window, { serve: ["public"] })).url).toBe(status.url);
  });

  it("refuses folders outside the project or missing", async () => {
    const window = fakeCtx("w1", project);
    expect(await live.start(window, { serve: ["../"] })).toMatchObject({
      running: false,
      error: expect.stringContaining("outside the project"),
    });
    expect(await live.start(window, { serve: ["nope"] })).toMatchObject({
      error: expect.stringContaining("isn't a folder"),
    });
  });

  it("tells working agents about a page error once, and never an idle one", async () => {
    const busyNotes: string[] = [];
    const idleNotes: string[] = [];
    const window = fakeCtx("w1", project, [], { busy: true, notes: busyNotes });
    const status = await live.start(window, { serve: ["public"], inApp: true });
    const port = Number(new URL(status.url!).port);
    const report = (message: string) =>
      new Promise<number>((resolve, reject) => {
        const req = http.request(
          {
            host: "127.0.0.1",
            port,
            path: "/__gg_live/report",
            method: "POST",
            // A kept-alive socket would outlive the restarted proxy.
            agent: false,
            headers: { host: `localhost:${port}`, origin: `http://localhost:${port}` },
          },
          (res) => {
            res.resume();
            resolve(res.statusCode ?? 0);
          },
        );
        req.on("error", reject);
        req.end(JSON.stringify({ kind: "error", message, page: "/" }));
      });
    expect(await report("TypeError: x is undefined")).toBe(204);
    expect(await report("TypeError: x is undefined")).toBe(204);
    await vi.waitFor(() => expect(busyNotes).toHaveLength(1), WAIT);
    expect(busyNotes[0]).toContain("TypeError: x is undefined");
    expect(live.status("w1").activity).toMatchObject({
      state: "failed",
      message: "TypeError: x is undefined",
    });

    await live.stop("w1");
    const idle = fakeCtx("w2", project, [], { busy: false, notes: idleNotes });
    const again = await live.start(idle, { serve: ["public"], inApp: true });
    const port2 = Number(new URL(again.url!).port);
    expect(port2).toBe(port);
    expect(await report("ReferenceError: y")).toBe(204);
    await vi.waitFor(() => expect(live.status("w2").activity?.state).toBe("failed"), WAIT);
    expect(idleNotes).toEqual([]);
  });

  it("says when the dev server stopped answering after a change", async () => {
    const notes: string[] = [];
    const window = fakeCtx("w1", project, [], { busy: true, notes });
    await live.start(window, { url: devUrl, inApp: true });
    up = false;
    await saveUntil(path.join(project, "public", "app.css"), "body{}", () => notes.length > 0);
    // Told once, however many changes it took to notice.
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain("stopped answering");
    expect(live.status("w1").activity).toMatchObject({ state: "failed" });
  });
});

describe("live preview of apps that aren't web pages", () => {
  let project: string;
  let live: LivePreviewManager;
  let runs: Array<{
    command: string;
    finish: (code: number, output?: string) => void;
    cancelled: boolean;
  }>;
  let devices: Array<{ platform: "ios" | "android"; id: string; name: string }>;
  let taps: Array<[number, number]>;

  const spawn: Spawner = (command, _cwd, onOutput) => {
    let resolve!: (r: { code: number | null; output: string; cancelled: boolean }) => void;
    const entry = {
      command,
      cancelled: false,
      finish: (code: number, output = "") => {
        if (output) onOutput(output);
        resolve({ code, output, cancelled: entry.cancelled });
      },
    };
    runs.push(entry);
    const run: CommandRun = {
      done: new Promise((r) => (resolve = r)),
      cancel: () => {
        entry.cancelled = true;
        setTimeout(() => entry.finish(137), 1);
      },
    };
    return run;
  };

  const driver = (): DeviceDriver => ({
    device: devices[0]!,
    canInput: true,
    canInspect: false,
    screenshot: async () => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]),
    elements: async () => [],
    tap: async (x, y) => void taps.push([x, y]),
    swipe: async () => {},
    type: async () => {},
    key: async () => {},
  });

  beforeEach(async () => {
    project = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "gg-live-app-")));
    await fs.mkdir(path.join(project, "lib"));
    runs = [];
    devices = [];
    taps = [];
    live = createLivePreviewManager({
      assetsDir: dir,
      createSession: async (cwd) => fakeCtx("preview-x", cwd),
      closeSession: async () => {},
      usage: async () => ({}),
      settleMs: 60,
      spawn,
      devices: {
        detect: async () => ({ simctl: true, idb: null, adb: null }),
        list: async () => devices,
        driver: () => driver(),
      },
    });
  });

  afterEach(async () => {
    await live.stopAll();
    await fs.rm(project, { recursive: true, force: true });
  });

  it("checks what an app start asks for", () => {
    expect(appModeOf({})).toBeNull();
    expect(appModeOf({ device: true, rebuild: " make " })).toEqual({
      device: true,
      rebuild: "make",
    });
    expect(appModeOf({ run: "x", device: true })).toMatchObject({ error: expect.any(String) });
    expect(appModeOf({ run: "x".repeat(2001) })).toMatchObject({ error: expect.any(String) });
  });

  it("says plainly which device tools are missing", () => {
    expect(missingToolsNote({ simctl: false, idb: null, adb: null }, "darwin")).toContain("Xcode");
    expect(missingToolsNote({ simctl: true, idb: null, adb: "/adb" }, "darwin")).toBeNull();
    expect(missingToolsNote({ simctl: false, idb: null, adb: null }, "linux")).toContain(
      "needs a Mac",
    );
  });

  it("re-runs a command-line app after each change and shows its output", async () => {
    const window = fakeCtx("w1", project);
    const status = await live.start(window, { run: "cargo run", inApp: true });
    expect(status.running).toBe(true);
    await vi.waitFor(() => expect(runs).toHaveLength(1), WAIT);
    const port = Number(new URL(status.url!).port);
    const page = await get(port, "/", { "sec-fetch-dest": "document" });
    expect(page.body).toContain("/__mirror/events");
    expect(page.body).toContain("page.js");

    runs.at(-1)!.finish(0, "hello\n");
    const before = runs.length;
    await saveUntil(
      path.join(project, "lib", "main.rs"),
      "fn main() {}",
      () => runs.length > before,
    );
    // A plain start later shows the same app the same way.
    expect((await live.start(window, {})).url).toBe(status.url);
    await live.stop("w1");
    expect(runs.at(-1)!.cancelled).toBe(true);
  });

  it("tells a working agent when the rebuild fails, with its last lines", async () => {
    const notes: string[] = [];
    const window = fakeCtx("w1", project, [], { busy: true, notes });
    await live.start(window, { rebuild: "swift build", inApp: true });
    await saveUntil(path.join(project, "lib", "App.swift"), "struct A {}", () => runs.length > 0);
    expect(live.status("w1").activity?.state).toBe("rebuilding");
    // A late duplicate file event starts a newer build (cancelling this one): fail whichever is current.
    const failed = new Set<number>();
    await vi.waitFor(() => {
      const last = runs.length - 1;
      if (!failed.has(last)) {
        failed.add(last);
        runs[last]!.finish(1, "error: cannot find 'Foo' in scope\n");
      }
      expect(notes).toHaveLength(1);
    }, WAIT);
    expect(notes[0]).toContain("rebuild failed");
    expect(notes[0]).toContain("cannot find 'Foo' in scope");
    expect(live.status("w1").activity).toMatchObject({ state: "failed" });
  });

  it("mirrors the simulator, and hot reloads Flutter through flutter run", async () => {
    await fs.writeFile(path.join(project, "pubspec.yaml"), "name: app\nflutter:\n");
    devices = [{ platform: "ios", id: "U1", name: "iPhone 17 Pro" }];
    const inputs: Array<[string, string]> = [];
    const flutter = {
      id: "b1",
      pid: 1,
      command: "flutter run -d U1",
      logFile: "/dev/null",
      startedAt: 1,
      exitCode: null,
    } as BackgroundProcess;
    const window = fakeCtx("w1", project, [flutter], { inputs });
    const status = await live.start(window, { device: true, inApp: true });
    const port = Number(new URL(status.url!).port);
    const page = await get(port, "/", { "sec-fetch-dest": "document" });
    expect(page.body).toContain("The device's screen");

    await saveUntil(
      path.join(project, "lib", "main.dart"),
      "void main() {}",
      () => inputs.length > 0,
    );
    await vi.waitFor(() => expect(live.status("w1").activity?.state).toBe("reloaded"), WAIT);
    // Let any late duplicate event for main.dart land before counting.
    await new Promise((r) => setTimeout(r, 300));
    expect(inputs.every(([id, key]) => id === "b1" && key === "r")).toBe(true);
    const sent = inputs.length;
    // Not Dart: nothing to hot reload.
    await fs.writeFile(path.join(project, "lib", "notes.md"), "x");
    await new Promise((r) => setTimeout(r, 300));
    expect(inputs).toHaveLength(sent);
  });
});
