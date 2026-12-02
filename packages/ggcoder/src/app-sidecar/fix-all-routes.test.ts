import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FixAllState } from "@kenkaiiii/gg-protocol";
import { FixAllGuardError } from "./fix-all-git.js";
import { handleFixAllRoutes } from "./fix-all-routes.js";
import type { FixAllRunner } from "./fix-all-runner.js";

let server: http.Server | null = null;
afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

const STATE: FixAllState = {
  status: "idle",
  step: null,
  reason: null,
  branch: null,
  phase: null,
  index: 0,
  total: 0,
  current: null,
  done: [],
  setAside: [],
  needsYou: [],
  next: [],
  discard: [],
  startedAt: null,
  updatedAt: null,
  preview: {
    fixable: 1,
    phases: { clear: 1, safety: 0, correct: 0, consolidate: 0, restructure: 0 },
    needsYou: [],
    branch: "gg/fix-all-20261202-0905",
  },
};

function runner(): FixAllRunner {
  return {
    state: vi.fn(async () => STATE),
    start: vi.fn(async () => ({ ...STATE, status: "running" as const })),
    beginInWorktree: vi.fn(async () => ({ ...STATE, status: "running" as const })),
    pause: vi.fn(async () => ({ ...STATE, status: "running" as const })),
    resume: vi.fn(async () => ({ ...STATE, status: "running" as const })),
    stop: vi.fn(async () => ({ ...STATE, status: "stopped" as const })),
    active: vi.fn(() => false),
    working: vi.fn(() => false),
    owns: vi.fn(() => false),
    folder: vi.fn(() => null),
    key: vi.fn(() => null),
    settled: vi.fn(async () => {}),
  };
}

async function serve(r: FixAllRunner | null, asked: string[] = []) {
  const runnerFor = r && (async (action: string) => (asked.push(action), r));
  server = http.createServer((req, res) => {
    if (!handleFixAllRoutes(runnerFor, req, res, req.url ?? "", req.method ?? "GET")) {
      res.writeHead(418);
      res.end("{}");
    }
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return async (url: string, init?: RequestInit) => {
    const res = await fetch(`http://127.0.0.1:${port}${url}`, init);
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  };
}
const post = (body?: unknown): RequestInit => ({
  method: "POST",
  ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
});

describe("fix all routes", () => {
  it("serves the state shape", async () => {
    const call = await serve(runner());
    expect(await call("/feature-map/fix-all")).toEqual({ status: 200, json: { state: STATE } });
  });

  it("starts, pauses, resumes and stops", async () => {
    const r = runner();
    const call = await serve(r);
    expect(await call("/feature-map/fix-all/start", post())).toMatchObject({
      status: 200,
      json: { state: { status: "running" } },
    });
    expect((await call("/feature-map/fix-all/pause", post({}))).status).toBe(200);
    expect(
      (await call("/feature-map/fix-all/resume", post({ confirmRestructure: true }))).status,
    ).toBe(200);
    expect(r.resume).toHaveBeenCalledWith({ confirmRestructure: true });
    expect((await call("/feature-map/fix-all/stop", post())).json).toMatchObject({
      state: { status: "stopped" },
    });
    expect(r.start).toHaveBeenCalledTimes(1);
    expect(r.pause).toHaveBeenCalledTimes(1);
    expect(r.stop).toHaveBeenCalledTimes(1);
  });

  it("asks for the runner by action, so Start can go to the session's own", async () => {
    const asked: string[] = [];
    const call = await serve(runner(), asked);
    await call("/feature-map/fix-all");
    for (const action of ["start", "pause", "resume", "stop"]) {
      await call(`/feature-map/fix-all/${action}`, post());
    }
    expect(asked).toEqual(["", "start", "pause", "resume", "stop"]);
  });

  it("rejects a bad body", async () => {
    const r = runner();
    const call = await serve(r);
    for (const [url, body] of [
      ["/feature-map/fix-all/resume", { confirmRestructure: "yes" }],
      ["/feature-map/fix-all/resume", "{nope"],
      ["/feature-map/fix-all/start", [1]],
      ["/feature-map/fix-all/pause", { confirmRestructure: true }],
      ["/feature-map/fix-all/stop", "42"],
    ] as const) {
      expect((await call(url, post(body))).status, url).toBe(400);
    }
    expect(r.resume).not.toHaveBeenCalled();
  });

  it("answers 409 with each start guard's reason", async () => {
    const reasons = [
      "The map isn't ready yet.",
      "Nothing on the map can be fixed unattended.",
      "There are 2 uncommitted files. Commit or stash them first.",
      "Another GG Coder window has this checkout open.",
      "No checks found for this project.",
      "A Fix all run is already in progress.",
    ];
    for (const reason of reasons) {
      const r = runner();
      r.start = vi.fn(async () => {
        throw new FixAllGuardError(reason);
      });
      const call = await serve(r);
      expect(await call("/feature-map/fix-all/start", post())).toEqual({
        status: 409,
        json: { error: reason },
      });
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = null;
    }
  });

  it("hides other errors behind a plain 500", async () => {
    const r = runner();
    r.state = vi.fn(async () => {
      throw new Error("EACCES /secret/path");
    });
    const call = await serve(r);
    const res = await call("/feature-map/fix-all");
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.json)).not.toContain("secret");
  });

  it("is 404 outside code windows, 405 on the wrong method, and ignores other urls", async () => {
    const call = await serve(null);
    expect((await call("/feature-map/fix-all")).status).toBe(404);
    expect((await call("/feature-map/fix-all/start", post())).status).toBe(404);
    const live = await (async () => {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      return serve(runner());
    })();
    expect((await live("/feature-map/fix-all", post())).status).toBe(405);
    expect((await live("/feature-map/fix-all/start")).status).toBe(405);
    expect((await live("/feature-map/fix-all/other", post())).status).toBe(418);
    expect((await live("/feature-map")).status).toBe(418);
  });
});
