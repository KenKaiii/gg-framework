import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { missingSystemTools } from "@kenkaiiii/gg-engine/internal/test-support/system-tools.js";
import type { WorkspaceRunRequest, WorkspaceRunSide } from "@kenkaiiii/gg-protocol";
import {
  createWorkspaceRuns,
  parseWorkspaceRun,
  workspacePatch,
  workspaceEvidence,
} from "./workspace-runs.js";
import * as background from "@kenkaiiii/gg-engine/internal/utils/git.js";
import type * as Branches from "./git-branches.js";
import { runUserGit } from "./git-branches.js";
import { resolveFixChecks, runFixChecks } from "./fix-all-checks.js";
import { headCommit } from "./fix-all-git.js";

vi.mock("./git-branches.js", async (importOriginal) => ({
  ...(await importOriginal<typeof Branches>()),
  runUserGit: vi.fn(),
}));
vi.mock("./fix-all-git.js", () => ({
  currentBranch: async (cwd: string) => branches.get(cwd),
  headCommit: vi.fn(),
}));
vi.mock("@kenkaiiii/gg-engine/internal/core/shared-checkout-guard.js", () => ({
  checkoutRoot: async (dir: string) => dir,
}));
vi.mock("./fix-all-checks.js", () => ({
  checkLabel: (c: { command: string }) => c.command,
  resolveFixChecks: vi.fn(),
  runFixChecks: vi.fn(),
}));
const head = "b".repeat(40);
const branches = new Map<string, string>();
const caller = {
  id: "window",
  cwd: path.join(os.tmpdir(), "repo"),
  current: (id: string) => id === "chat",
  supported: true,
  validate: async (model: string) => ["a", "b"].includes(model),
};
const start = {
  action: "start",
  models: ["a", "b"],
  prompt: "same task",
  conversationId: "chat",
  confirmExtraUsage: true,
} satisfies WorkspaceRunRequest;
const worktreesRoot = path.join(os.tmpdir(), "trees");
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(headCommit).mockResolvedValue(head);
  vi.mocked(runUserGit).mockImplementation(async (args) => {
    if (args[0] === "worktree") branches.set(args[4]!, args[3]!);
    return "";
  });
  vi.spyOn(background, "runBackgroundGit").mockImplementation(async (args) => {
    return { stdout: args[0] === "diff" ? "3\t1\tfile\0" : "", stderr: "" };
  });
  vi.mocked(resolveFixChecks).mockResolvedValue([
    { command: "npm test", label: "test", language: "javascript" },
  ]);
  vi.mocked(runFixChecks).mockResolvedValue({ ok: true });
});

describe("workspace comparison", () => {
  it("requires deliberate consent, an existing conversation and distinct models", async () => {
    for (const changes of [
      { confirmExtraUsage: undefined },
      { confirmExtraUsage: "true" },
      { models: ["a", "a"] },
      { prompt: " " },
      { conversationId: "" },
      { models: ["a"] },
    ])
      expect(parseWorkspaceRun({ ...start, ...changes })).toBeNull();
    expect(parseWorkspaceRun({ ...start, sessionId: "other" })).toEqual(start);
    const { request } = createWorkspaceRuns({ worktreesRoot, launch: vi.fn() });
    expect(await request(caller, { ...start, models: ["a", "unknown"] })).toMatchObject({
      state: "unsupported",
    });
    expect(await request({ ...caller, supported: false }, start)).toMatchObject({
      state: "unsupported",
    });
    expect(await request({ ...caller, current: () => false }, start)).toMatchObject({
      state: "stale",
    });
    expect(runUserGit).not.toHaveBeenCalled();
  });
  it("pins both checkouts, launches the same prompt, detects once and records real check failures", async () => {
    vi.mocked(runFixChecks).mockResolvedValueOnce({
      ok: false,
      tail: "assertion failed",
      timedOut: false,
      aborted: false,
      command: "npm test",
    });
    const launch = vi.fn(async (side: WorkspaceRunSide, cwd: string, prompt: string) => {
      expect(prompt).toBe(start.prompt);
      expect(side.cwd).toBe(cwd);
    });
    const { request } = createWorkspaceRuns({ worktreesRoot, launch });
    const result = await request(caller, start);
    if (result.state !== "run") throw new Error("missing run");
    const { run } = result;
    await vi.waitFor(() => expect(run.status).toBe("partial"));
    expect(launch).toHaveBeenCalledTimes(2);
    expect(run.sides[0].cwd).not.toEqual(run.sides[1].cwd);
    expect(run.sides[0].branch).not.toEqual(run.sides[1].branch);
    for (const side of run.sides) {
      expect(runUserGit).toHaveBeenCalledWith(
        ["worktree", "add", "-b", side.branch, side.cwd, head],
        caller.cwd,
      );
      expect(side.patch).toEqual({ files: 1, additions: 3, deletions: 1, binary: 0 });
      expect(side.checks[0]?.command).toBe("npm test");
    }
    expect(resolveFixChecks).toHaveBeenCalledTimes(1);
    expect(runFixChecks).toHaveBeenCalledTimes(2);
    expect(run.sides.flatMap((s) => s.checks)).toContainEqual({
      command: "npm test",
      status: "failed",
      failure: "assertion failed",
    });
    vi.mocked(headCommit).mockResolvedValue("c".repeat(40));
    expect(
      await request(caller, { action: "keep", side: 0, conversationId: "chat", runId: run.runId }),
    ).toMatchObject({ state: "stale" });
  });
  it("does not hide partial starts, leak exceptions or call missing checks passed", async () => {
    vi.mocked(resolveFixChecks).mockRejectedValueOnce(new Error("none"));
    const { request } = createWorkspaceRuns({
      worktreesRoot,
      launch: async (side) => {
        if (side.model === "a") throw new Error("private");
      },
    });
    const result = await request(caller, start);
    if (result.state !== "run") throw new Error("missing run");
    await vi.waitFor(() => expect(result.run.status).toBe("partial"));
    expect(result.run.sides[0].status).toBe("failed");
    expect(result.run.sides[1].checkError).toMatch(/No supported/);
    expect(JSON.stringify(result)).not.toContain("private");
    expect(runFixChecks).not.toHaveBeenCalled();
  });
  it("only cancels this window's current run and interrupts both workers", async () => {
    const launch = vi.fn(
      async (_s: WorkspaceRunSide, _c: string, _p: string, signal: AbortSignal) =>
        new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve())),
    );
    const { request } = createWorkspaceRuns({ worktreesRoot, launch });
    const result = await request(caller, start);
    if (result.state !== "run") throw new Error("missing run");
    await vi.waitFor(() => expect(launch).toHaveBeenCalledTimes(2));
    await expect(request(caller, start)).rejects.toThrow(/already/);
    const cancel = { action: "cancel", conversationId: "chat", runId: result.run.runId } as const;
    expect(await request({ ...caller, id: "other" }, cancel)).toMatchObject({ state: "stale" });
    expect(await request(caller, { ...cancel, runId: "other" })).toMatchObject({ state: "stale" });
    expect(launch.mock.calls[0]![3].aborted).toBe(false);
    await request(caller, cancel);
    await vi.waitFor(() => expect(result.run.status).toBe("cancelled"));
    expect(result.run.sides.map((s) => s.status)).toEqual(["cancelled", "cancelled"]);
  });
  it("prevents a delayed launch after the window changes conversation", async () => {
    let current = true;
    vi.mocked(resolveFixChecks).mockImplementationOnce(async () => {
      current = false;
      return [];
    });
    const launch = vi.fn();
    const { request } = createWorkspaceRuns({ worktreesRoot, launch });
    const result = await request({ ...caller, current: () => current }, start);
    if (result.state !== "run") throw new Error("missing run");
    await vi.waitFor(() => expect(result.run.status).toBe("cancelled"));
    expect(launch).not.toHaveBeenCalled();
  });
  it("only returns existing tool media and the worker's Proof", async () => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "gg-proof-compare-"));
    const dir = path.join(cwd, ".gg", "proof", "report");
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, "proof.json"),
      image = path.join(dir, "demo.png");
    await fs.writeFile(
      image,
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
        "base64",
      ),
    );
    await fs.writeFile(
      file,
      JSON.stringify({
        id: "report",
        stage: "pass",
        sessionPath: "worker",
        evidence: [{ path: image }],
      }),
    );
    const side = { cwd, sessionPath: "worker", evidence: [] } as unknown as WorkspaceRunSide;
    const results = new Map([
      [`Proof → ${file}`, "proof"],
      [`Screenshots → ${image}, ${image}.missing.png`, "browser"],
    ]);
    await workspaceEvidence(side, results);
    expect(side.evidence).toEqual([
      { kind: "proof", path: file, id: "report", stage: "pass" },
      { kind: "image", path: image },
    ]);
    side.sessionPath = "other";
    side.evidence = [];
    await workspaceEvidence(side, results);
    expect(side.evidence).toEqual([{ kind: "image", path: image }]);
  });
  it.skipIf(missingSystemTools("workspace-runs", "git"))(
    "counts staged, unstaged, untracked and binary changes without touching the index",
    async () => {
      const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "gg-patch-"));
      const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" });
      git("init", "-q");
      await fs.writeFile(path.join(cwd, "a.txt"), "old\n");
      git("add", "a.txt");
      const tree = git("write-tree").trim();
      await fs.writeFile(path.join(cwd, "a.txt"), "new\nplus\n");
      await fs.writeFile(path.join(cwd, "b.txt"), "untracked\nline");
      await fs.writeFile(path.join(cwd, "c.bin"), Buffer.from([0, 1]));
      await fs.writeFile(path.join(cwd, "staged.txt"), "staged\n");
      git("add", "staged.txt");
      const index = git("ls-files", "--stage");
      vi.mocked(background.runBackgroundGit).mockRestore();
      expect(await workspacePatch(cwd, tree)).toEqual({
        files: 4,
        additions: 5,
        deletions: 1,
        binary: 1,
      });
      expect(git("ls-files", "--stage")).toBe(index);
    },
  );
});
