import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FeatureMapSnapshot } from "@kenkaiiii/gg-protocol";
import { handleFeatureMapRoutes } from "./feature-map-routes.js";
import type { FeatureMapHandle } from "./feature-map-watch.js";

let server: http.Server | null = null;
afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

const SNAP = { state: "none", features: [] } as unknown as FeatureMapSnapshot;

async function serve(
  handle: FeatureMapHandle | null,
): Promise<(url: string, init?: RequestInit) => Promise<{ status: number; json: unknown }>> {
  server = http.createServer((req, res) => {
    if (!handleFeatureMapRoutes(handle, req, res, req.url ?? "", req.method ?? "GET")) {
      res.writeHead(418);
      res.end("{}");
    }
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return async (url, init) => {
    const res = await fetch(`http://127.0.0.1:${port}${url}`, init);
    return { status: res.status, json: await res.json() };
  };
}

function handle(): FeatureMapHandle {
  return {
    snapshot: vi.fn(async () => SNAP),
    act: vi.fn(async (_f: string, a: string) => a === "split:a.ts"),
    noteToolStart: vi.fn(),
    noteToolEnd: vi.fn(),
    runEnded: vi.fn(),
    refresh: vi.fn(async () => SNAP),
    release: vi.fn(),
  };
}

describe("feature map routes", () => {
  it("serves the snapshot and notes actions", async () => {
    const h = handle();
    const call = await serve(h);
    expect(await call("/feature-map")).toEqual({ status: 200, json: SNAP });
    const act = (body: unknown) =>
      call("/feature-map/act", { method: "POST", body: JSON.stringify(body) });
    expect(await act({ featureId: "core", actionId: "split:a.ts" })).toEqual({
      status: 200,
      json: { ok: true },
    });
    expect(await act({ featureId: "core", actionId: "gone" })).toEqual({
      status: 200,
      json: { ok: false },
    });
    expect((await act({ featureId: "core" })).status).toBe(400);
    expect(h.act).toHaveBeenCalledTimes(2);
    expect((await call("/feature-map", { method: "DELETE" })).status).toBe(405);
    expect((await call("/other")).status).toBe(418);
  });

  it("is missing outside code windows", async () => {
    const call = await serve(null);
    expect((await call("/feature-map")).status).toBe(404);
  });
});
