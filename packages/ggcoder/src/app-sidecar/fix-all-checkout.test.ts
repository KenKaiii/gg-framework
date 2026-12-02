import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createFixAllCheckout,
  createFixAllCleanup,
  fixAllRunnerFor,
  keepOnRelease,
} from "./fix-all-checkout.js";
import type { FixAllRunner } from "./fix-all-runner.js";

const runner = (owns = false): FixAllRunner => ({ owns: () => owns }) as unknown as FixAllRunner;

describe("the repository's run, across its worktrees", () => {
  let root: string;
  const git = (dir: string, ...args: string[]): string =>
    execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  beforeEach(() => {
    root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "gg-fixall-checkout-")));
    const config = path.join(root, "gitconfig");
    fs.writeFileSync(
      config,
      "[user]\n\tname = T\n\temail = t@example.com\n[commit]\n\tgpgsign = false\n",
    );
    vi.stubEnv("GIT_CONFIG_GLOBAL", config);
    vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const repo = (name: string): string => {
    const dir = path.join(root, name);
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    git(dir, "init", "-q", "-b", "main");
    fs.writeFileSync(path.join(dir, "src/a.ts"), "export const a = 1;\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "init");
    return dir;
  };

  it("reaches every session of the repository on any worktree, in order, and no other", async () => {
    const main = repo("app");
    const run = path.join(root, "wt", "gg-fix-all-x");
    git(main, "worktree", "add", "-q", "-b", "gg/fix-all-x", run);
    const other = repo("other");
    const got: Record<string, string[]> = { main: [], sub: [], run: [], other: [], none: [] };
    const view = (name: string, dir?: string) => ({
      ...(dir ? { gitDir: () => dir } : {}),
      broadcast: (type: string, data: unknown) => got[name]!.push(`${type}:${String(data)}`),
    });
    const sessions = [
      view("main", main),
      view("sub", path.join(main, "src")),
      view("run", run),
      view("other", other),
      view("none"),
    ];
    const checkout = createFixAllCheckout({ sessions: () => sessions });
    expect(await checkout.keyOf(run)).toBe(main);
    expect(await checkout.rootOf(run)).toBe(run);
    checkout.broadcast(main, "fix_all", 1);
    checkout.broadcast(main, "fix_all", 2);
    checkout.broadcast(other, "fix_all", 3);
    await vi.waitFor(() => expect(got.other).toHaveLength(1));
    expect(got).toEqual({
      main: ["fix_all:1", "fix_all:2"],
      sub: ["fix_all:1", "fix_all:2"],
      run: ["fix_all:1", "fix_all:2"],
      other: ["fix_all:3"],
      none: [],
    });
  });

  it("lets only the runner that took a run let it go", () => {
    const checkout = createFixAllCheckout({ sessions: () => [] });
    const a = runner();
    const b = runner();
    checkout.setLive("/repo", a, true);
    checkout.setLive("/repo", b, false);
    expect(checkout.live("/repo")).toBe(a);
    checkout.setLive("/repo", a, false);
    expect(checkout.live("/repo")).toBeNull();
  });
});

describe("which runner a session's route controls", () => {
  const checkout = createFixAllCheckout({
    sessions: () => [],
    keyOf: async () => "/repo",
    rootOf: async (dir) => dir,
  });
  it("starts from its own, and controls the repository's run otherwise", async () => {
    const own = runner();
    const driving = runner(true);
    expect(await fixAllRunnerFor(checkout, "/repo", own, "")).toBe(own);
    checkout.setLive("/repo", driving, true);
    for (const action of ["", "pause", "resume", "stop"]) {
      expect(await fixAllRunnerFor(checkout, "/repo", own, action)).toBe(driving);
    }
    expect(await fixAllRunnerFor(checkout, "/repo", own, "start")).toBe(own);
    expect(await fixAllRunnerFor(checkout, "/repo", null, "pause")).toBeNull();
  });
});

describe("a window letting go of a session", () => {
  it("keeps it working when asked, or when it drives a Fix all run", () => {
    expect(keepOnRelease("detach=1", null)).toBe(true);
    expect(keepOnRelease("", runner(true))).toBe(true);
    expect(keepOnRelease("", runner(false))).toBe(false);
    expect(keepOnRelease("", undefined)).toBe(false);
  });
});

describe("an ended run's empty worktree", () => {
  const RUN = { root: "/wt/gg-fix-all-x", branch: "gg/fix-all-x", head: "abc" };
  function cleanup(cwd: string, others = 0) {
    const removed: string[] = [];
    const logs: string[] = [];
    const c = createFixAllCleanup({
      cwd: () => cwd,
      othersOn: async () => others,
      remove: async (run) => (removed.push(run.root), true),
      log: (level, message) => logs.push(`${level} ${message}`),
    });
    return { c, removed, logs };
  }

  it("goes at once when it's another session's folder", async () => {
    const { c, removed } = cleanup("/repo");
    c.discard(RUN);
    await vi.waitFor(() => expect(removed).toEqual([RUN.root]));
  });

  it("waits for its own session to close", async () => {
    const { c, removed } = cleanup(`${RUN.root}/src`);
    c.discard(RUN);
    await new Promise((r) => setTimeout(r, 10));
    expect(removed).toEqual([]);
    await c.closed();
    expect(removed).toEqual([RUN.root]);
    await c.closed();
    expect(removed).toHaveLength(1);
  });

  it("stays while another session is open on it, and a failure is only logged", async () => {
    const busy = cleanup(RUN.root, 1);
    busy.c.discard(RUN);
    await busy.c.closed();
    expect(busy.removed).toEqual([]);

    const logs: string[] = [];
    const failing = createFixAllCleanup({
      cwd: () => "/repo",
      othersOn: async () => 0,
      remove: async () => {
        throw new Error("EBUSY");
      },
      log: (level, message, data) => logs.push(`${level} ${message} ${data.error}`),
    });
    failing.discard(RUN);
    await vi.waitFor(() =>
      expect(logs).toEqual(["WARN couldn't remove an empty run's worktree Error: EBUSY"]),
    );
  });
});
