import type http from "node:http";
import type { EnsureClaudeCodeOptions } from "@kenkaiiii/gg-core";
import { expect, it, vi } from "vitest";
import { createProviderTools, handleProviderToolRoutes } from "./provider-tools-routes.js";

function setup() {
  const status = { supported: true, installed: "2.0.1", target: "2.0.2" };
  const deps = {
    claudeCodeInstallStatus: () => status,
    ensureClaudeCodeBinary: vi.fn(async (_opts?: EnsureClaudeCodeOptions) => {
      status.installed = status.target;
      return "ignored";
    }),
    probeOllama: vi.fn(async () => ({ installed: "0.9.0", probeFailed: false })),
    latestOllama: vi.fn(async (): Promise<string | null> => "0.10.0"),
  };
  return { deps, tools: createProviderTools(deps), status };
}

it("shares the install, reattaches to progress, sanitizes a failure and retries", async () => {
  const { deps, tools } = setup();
  let fail!: (error: Error) => void;
  deps.ensureClaudeCodeBinary.mockImplementationOnce(
    (opts) =>
      new Promise<string>((_, reject) => {
        fail = reject;
        opts?.onProgress?.({ phase: "download", receivedBytes: 5, totalBytes: 10 });
      }),
  );
  await Promise.all([tools("install"), tools("install")]);
  expect((await tools("status")).claude).toMatchObject({ phase: "download", percent: 50 });
  expect(deps.ensureClaudeCodeBinary).toHaveBeenCalledTimes(1);
  expect(deps.probeOllama).toHaveBeenCalledTimes(1);
  expect(deps.latestOllama).not.toHaveBeenCalled();
  fail(new Error("private path"));
  await Promise.resolve();
  const failed = await tools("status");
  expect(failed.claude.phase).toBe("failed");
  expect(JSON.stringify(failed)).not.toContain("private");
  await tools("install");
  expect((await tools("install")).claude).toMatchObject({ phase: "idle", installed: "2.0.2" });
  expect(deps.ensureClaudeCodeBinary).toHaveBeenCalledTimes(2);
});

it("checks stable releases only on refresh and clears stale updates on failure", async () => {
  const { deps, tools, status } = setup();
  status.supported = false;
  await tools("install");
  expect(deps.ensureClaudeCodeBinary).not.toHaveBeenCalled();
  expect(deps.latestOllama).not.toHaveBeenCalled();
  await Promise.all([tools("check"), tools("check")]);
  expect(deps.latestOllama).toHaveBeenCalledTimes(1);
  expect((await tools("status")).ollama.update).toBe("0.10.0");
  deps.latestOllama.mockResolvedValueOnce(null);
  expect((await tools("check")).ollama).toMatchObject({
    installed: "0.9.0",
    update: null,
    checkFailed: true,
  });
});

it("matches only fixed methods and paths and never forwards raw errors", async () => {
  const tools = vi.fn().mockRejectedValue(new Error("private"));
  const res = { writeHead: vi.fn(), end: vi.fn() } as unknown as http.ServerResponse;
  const handle = (path: string, method: string) =>
    handleProviderToolRoutes(tools, res, `/provider-tools${path}`, method);
  expect(handle("/claude/install?version=1", "POST")).toBe(false);
  expect(handle("/claude/install", "GET")).toBe(false);
  expect(handle("/ollama/install", "POST")).toBe(false);
  expect(handle("", "GET")).toBe(true);
  expect(handle("/check", "POST")).toBe(true);
  expect(handle("/claude/install", "POST")).toBe(true);
  expect(tools.mock.calls).toEqual([["status"], ["check"], ["install"]]);
  await Promise.resolve();
  expect(res.end).toHaveBeenCalledWith(JSON.stringify({ error: "Could not read provider tools." }));
});
