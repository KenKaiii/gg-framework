import type { FixAllState } from "@kenkaiiii/gg-protocol";
import { describe, expect, it } from "vitest";
import { FixAllGuardError, type RunWorktree } from "./fix-all-git.js";
import { createFixAllLauncher, type FixAllLaunchDeps } from "./fix-all-launch.js";
import type { FixAllRunner } from "./fix-all-runner.js";

const KEY = "/repo";
const MADE: RunWorktree = {
  branch: "gg/fix-all-x",
  base: "base0",
  path: "/worktrees/repo-1/gg-fix-all-x",
  copied: [".env"],
  mapCommitted: false,
};

const guardOf = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => "resolved",
    (e: unknown) => (e instanceof FixAllGuardError ? e.message : `other ${String(e)}`),
  );

function fakeRunner(log: string[], status: FixAllState["status"] = "idle"): FixAllRunner {
  return {
    state: async () => ({ status }) as FixAllState,
    start: async () => ({}) as FixAllState,
    beginInWorktree: async (o) => {
      log.push(`begin ${o.branch} ${o.startCount}`);
      return {} as FixAllState;
    },
    pause: async () => ({}) as FixAllState,
    resume: async (o) => {
      log.push(`resume ${o.confirmRestructure === true}`);
      return {} as FixAllState;
    },
    stop: async () => {
      log.push("stop");
      return {} as FixAllState;
    },
    active: () => false,
    working: () => false,
    owns: () => true,
    folder: () => null,
    key: () => KEY,
    settled: async () => {},
  };
}

function harness(over: Partial<FixAllLaunchDeps> = {}) {
  const log: string[] = [];
  const runner = fakeRunner(log);
  const deps: FixAllLaunchDeps = {
    worktreesRoot: "/worktrees",
    createWorktree: async (from) => {
      log.push(`worktree from ${from}`);
      return MADE;
    },
    discardWorktree: async (_from, made) => void log.push(`discard ${made.path}`),
    openSession: async (cwd) => {
      log.push(`open ${cwd}`);
      return { id: "s1", runner };
    },
    detach: (id) => (log.push(`detach ${id}`), true),
    close: async (id) => void log.push(`close ${id}`),
    live: () => null,
    exists: () => true,
    log: () => {},
    ...over,
  };
  return { log, runner, launch: createFixAllLauncher(deps) };
}

describe("Fix all launcher", () => {
  it("makes the worktree, opens its session, hands it the run, then detaches it", async () => {
    const h = harness();
    const got = await h.launch({ kind: "start", from: "/repo/sub", key: KEY, startCount: 4 });
    expect(got).toBe(h.runner);
    expect(h.log).toEqual([
      "worktree from /repo/sub",
      `open ${MADE.path}`,
      "begin gg/fix-all-x 4",
      "detach s1",
    ]);
  });

  it("refuses a second start for the same repository while the first launches", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const h = harness({
      createWorktree: async () => {
        await gate;
        return MADE;
      },
    });
    const first = h.launch({ kind: "start", from: KEY, key: KEY, startCount: 1 });
    expect(await guardOf(h.launch({ kind: "start", from: KEY, key: KEY, startCount: 1 }))).toBe(
      "A Fix all run is already in progress.",
    );
    release();
    expect(await guardOf(first)).toBe("resolved");
    // The lock is per launch: once it's handed off, the runner's own guards take over.
    expect(await guardOf(h.launch({ kind: "start", from: KEY, key: KEY, startCount: 1 }))).toBe(
      "resolved",
    );
  });

  it("refuses while another run is the repository's, and dismisses a finished one", async () => {
    const log: string[] = [];
    const paused = harness({ live: () => fakeRunner(log, "paused") });
    expect(
      await guardOf(paused.launch({ kind: "start", from: KEY, key: KEY, startCount: 1 })),
    ).toBe("A Fix all run is already in progress.");
    expect(paused.log).toEqual([]);
    const done = harness({ live: () => fakeRunner(log, "done") });
    await done.launch({ kind: "start", from: KEY, key: KEY, startCount: 1 });
    expect(log).toEqual(["stop"]);
    expect(done.log[0]).toBe("worktree from /repo");
  });

  it("leaves nothing behind when the worktree can't be made, and says why", async () => {
    const h = harness({
      createWorktree: async () => {
        throw new Error("fatal: hook declined");
      },
    });
    expect(await guardOf(h.launch({ kind: "start", from: KEY, key: KEY, startCount: 1 }))).toBe(
      "Couldn't make the run's folder: fatal: hook declined",
    );
    expect(h.log).toEqual([]);
  });

  it("closes the session and removes the worktree when the hand-off fails", async () => {
    const log: string[] = [];
    const runner = {
      ...fakeRunner(log),
      beginInWorktree: async () => {
        throw new FixAllGuardError("The agent is busy. Try again when it's done.");
      },
    };
    const h = harness({
      openSession: async () => ({ id: "s2", runner }),
      close: async (id) => void log.push(`close ${id}`),
      discardWorktree: async (from, made) => void log.push(`discard ${from} ${made.path}`),
    });
    expect(await guardOf(h.launch({ kind: "start", from: KEY, key: KEY, startCount: 1 }))).toMatch(
      /agent is busy/,
    );
    expect(log).toEqual(["close s2", `discard ${KEY} ${MADE.path}`]);
  });

  it("resumes in the run's folder, or with the session that still has it", async () => {
    const h = harness();
    await h.launch({ kind: "resume", root: MADE.path, key: KEY, confirmRestructure: true });
    expect(h.log).toEqual([`open ${MADE.path}`, "resume true", "detach s1"]);

    const log: string[] = [];
    const owner = fakeRunner(log, "paused");
    const kept = harness({ live: () => owner });
    expect(await kept.launch({ kind: "resume", root: MADE.path, key: KEY })).toBe(owner);
    expect(log).toEqual(["resume false"]);
    expect(kept.log).toEqual([]);

    const gone = harness({ exists: () => false });
    expect(await guardOf(gone.launch({ kind: "resume", root: MADE.path, key: KEY }))).toMatch(
      /folder is gone/,
    );
    expect(gone.log).toEqual([]);
  });
});
