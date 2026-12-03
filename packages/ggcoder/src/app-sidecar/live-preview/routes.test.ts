import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionContext } from "../session-types.js";
import type { LivePreviewManager } from "./manager.js";
import { handleLivePreviewRoutes, pathAnswers } from "./routes.js";

let server: http.Server;
let port: number;
let manager: LivePreviewManager;
let ctx: SessionContext;
let passed: string[];

beforeEach(async () => {
  passed = [];
  ctx = { id: "w1", mode: "code", cwd: "/proj" } as unknown as SessionContext;
  manager = {
    start: vi.fn(async (_w: SessionContext, opts?: { url?: string }) => ({
      running: true,
      url: "http://localhost:4100/",
      target: opts?.url ?? "http://localhost:5173/",
    })),
    stop: vi.fn(async () => ({ running: false, url: null, target: null })),
    status: vi.fn(() => ({ running: false, url: null, target: null })),
    check: vi.fn(async () => ({ running: true, url: "u", target: "t", up: false })),
    onSessionClosed: vi.fn(async () => {}),
    isPreviewSession: vi.fn((id: string) => id === "preview"),
    stopAll: vi.fn(async () => {}),
  };
  server = http.createServer((req, res) => {
    const url = req.url ?? "/";
    if (
      handleLivePreviewRoutes(manager, ctx, req, res, url, req.method ?? "GET", async (cwd) => ({
        pages: [{ route: "/", name: "Home", group: "", file: `${cwd}/index.html` }],
        stack: { kind: "web" },
        hasWebApp: true,
        devCommand: "pnpm dev",
        appDir: "",
      }))
    )
      return;
    passed.push(url);
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});

afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

async function call(pathname: string, method = "GET", body?: string) {
  const res = await fetch(`http://127.0.0.1:${port}${pathname}`, { method, body });
  return {
    status: res.status,
    body: (await res.json().catch(() => null)) as Record<string, unknown>,
  };
}

describe("live preview routes", () => {
  it("starts with a typed address, or detects one without", async () => {
    expect(
      (await call("/live-preview/start", "POST", JSON.stringify({ url: "localhost:3000" }))).body,
    ).toMatchObject({
      running: true,
      target: "localhost:3000",
    });
    expect(manager.start).toHaveBeenLastCalledWith(ctx, { url: "localhost:3000" });
    await call("/live-preview/start", "POST", "");
    expect(manager.start).toHaveBeenLastCalledWith(ctx, {});
    await call("/live-preview/start", "POST", JSON.stringify({ url: null, inApp: true }));
    expect(manager.start).toHaveBeenLastCalledWith(ctx, { inApp: true });
  });

  it("rejects bad bodies and starts from preview or non-code sessions", async () => {
    expect((await call("/live-preview/start", "POST", "{")).status).toBe(400);
    expect((await call("/live-preview/start", "POST", JSON.stringify({ url: 3 }))).status).toBe(
      400,
    );
    expect(
      (await call("/live-preview/start", "POST", JSON.stringify({ inApp: "yes" }))).status,
    ).toBe(400);
    ctx = { ...ctx, id: "preview" } as SessionContext;
    expect((await call("/live-preview/start", "POST", "{}")).status).toBe(400);
    ctx = { ...ctx, id: "w2", mode: "chat" } as SessionContext;
    expect((await call("/live-preview/start", "POST", "{}")).status).toBe(400);
    expect(manager.start).not.toHaveBeenCalled();
  });

  it("reports a failed start as an error", async () => {
    vi.mocked(manager.start).mockRejectedValueOnce(new Error("EADDRINUSE"));
    const r = await call("/live-preview/start", "POST", "{}");
    expect(r.status).toBe(500);
    expect(r.body.error).toContain("EADDRINUSE");
  });

  it("stops and reports status for the window session", async () => {
    expect((await call("/live-preview/stop", "POST")).body).toMatchObject({ running: false });
    expect(manager.stop).toHaveBeenCalledWith("w1");
    expect((await call("/live-preview/status")).body).toMatchObject({ up: false });
    expect(manager.check).toHaveBeenCalledWith("w1");
    expect((await call("/live-preview/nope")).status).toBe(404);
  });

  it("lists the window project's pages", async () => {
    expect((await call("/live-preview/pages")).body).toEqual({
      pages: [{ route: "/", name: "Home", group: "", file: "/proj/index.html" }],
      stack: { kind: "web" },
      hasWebApp: true,
      devCommand: "pnpm dev",
      appDir: "",
    });
  });

  it("leaves every other route to the session", async () => {
    await call("/state");
    expect(passed).toEqual(["/state"]);
  });

  it("asks the dev server which paths it serves, without following redirects", async () => {
    const dev = http.createServer((req, res) => {
      if (req.url === "/index.html") res.writeHead(200).end("ok");
      else if (req.url === "/moved") res.writeHead(301, { location: "/index.html" }).end();
      else res.writeHead(404).end();
    });
    await new Promise<void>((r) => dev.listen(0, "127.0.0.1", r));
    const answers = pathAnswers(
      new URL(`http://127.0.0.1:${(dev.address() as AddressInfo).port}/`),
    );
    try {
      expect(await answers("/index.html")).toBe(true);
      expect(await answers("/moved")).toBe(false);
      expect(await answers("/showcase/index.html")).toBe(false);
    } finally {
      await new Promise<void>((r) => dev.close(() => r()));
    }
    expect(await answers("/index.html")).toBe(false);
  });
});

describe("live preview start: serving folders", () => {
  it("passes valid folders on and refuses anything else", async () => {
    const ok = await call("/live-preview/start", "POST", JSON.stringify({ serve: ["public"] }));
    expect(ok.status).toBe(200);
    expect(manager.start).toHaveBeenCalledWith(ctx, { serve: ["public"] });
    for (const serve of ["public", [1], [""], Array(11).fill("a"), ["x".repeat(501)]]) {
      const bad = await call("/live-preview/start", "POST", JSON.stringify({ serve }));
      expect(bad.status).toBe(400);
    }
    expect(manager.start).toHaveBeenCalledTimes(1);
  });
});

describe("live preview start: apps that aren't web pages", () => {
  it("passes device, rebuild and run on, and refuses the wrong types", async () => {
    const ok = await call(
      "/live-preview/start",
      "POST",
      JSON.stringify({ device: true, rebuild: "xcodebuild build" }),
    );
    expect(ok.status).toBe(200);
    expect(manager.start).toHaveBeenCalledWith(ctx, { device: true, rebuild: "xcodebuild build" });
    for (const body of [{ device: "yes" }, { run: 5 }, { rebuild: "x".repeat(2001) }]) {
      expect((await call("/live-preview/start", "POST", JSON.stringify(body))).status).toBe(400);
    }
  });
});

describe("live preview pages: phone apps", () => {
  it("says which simulators can show here", async () => {
    const mobile = http.createServer((req, res) => {
      handleLivePreviewRoutes(
        manager,
        ctx,
        req,
        res,
        req.url ?? "/",
        req.method ?? "GET",
        async () => ({
          pages: [],
          stack: { kind: "mobile", framework: "Flutter" },
          hasWebApp: true,
          devCommand: null,
          appDir: "",
        }),
        async () => ({ simctl: true, idb: null, adb: null }),
      );
    });
    await new Promise<void>((r) => mobile.listen(0, "127.0.0.1", r));
    try {
      const res = await fetch(
        `http://127.0.0.1:${(mobile.address() as AddressInfo).port}/live-preview/pages`,
      );
      const body = (await res.json()) as { stack: unknown };
      expect(body.stack).toEqual({
        kind: "mobile",
        framework: "Flutter",
        tools: { ios: true, android: false, idb: false },
      });
    } finally {
      await new Promise<void>((r) => mobile.close(() => r()));
    }
  });
});
