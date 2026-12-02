import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  FeatureMapAction,
  FeatureMapKind,
  FeatureMapSnapshot,
  FixAllState,
} from "@kenkaiiii/gg-protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CheckResult } from "./fix-all-checks.js";
import { FixAllGuardError, type RollbackRequest } from "./fix-all-git.js";
import {
  fixAllJournalPath,
  loadFixAllJournal,
  markJournalLive,
  removeFixAllJournal,
  saveFixAllJournal,
} from "./fix-all-journal.js";
import {
  createFixAllRunner,
  type FixAllPromptResult,
  type FixAllRunner,
  type FixAllRunnerDeps,
} from "./fix-all-runner.js";

const ROOT = "/repo";
let stateDir: string;
beforeEach(() => {
  stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "gg-fixall-runner-"));
});
afterEach(() => {
  markJournalLive(fixAllJournalPath(stateDir, ROOT), false);
  fs.rmSync(stateDir, { recursive: true, force: true });
});

function action(kind: FeatureMapKind, id: string, weight = 50): FeatureMapAction {
  return {
    id: `${kind}:${id}`,
    kind,
    weight,
    subject: id,
    label: `Fix ${kind} ${id}`,
    why: "",
    ask: `ASK ${kind}:${id}`,
    files: [`src/${id}.ts`],
    rule: null,
  };
}

const ok: CheckResult = { ok: true };
const fail = (tail = "1 test failed"): CheckResult => ({
  ok: false,
  command: "pnpm test",
  tail,
  timedOut: false,
  aborted: false,
});

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (v: T) => void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** A fake project: a map of findings, a git checkout, an agent, checks. */
function harness(kinds: Array<[FeatureMapKind, string] | FeatureMapAction>) {
  const findings = new Map<string, FeatureMapAction>();
  for (const k of kinds) {
    const a = Array.isArray(k) ? action(k[0], k[1]) : k;
    findings.set(a.id, a);
  }
  const log: string[] = [];
  const states: FixAllState[] = [];
  const git = {
    branch: "main",
    head: "base0",
    dirty: [] as string[],
    commits: [] as string[],
    messages: [] as string[],
    rollbacks: [] as string[],
    others: 0,
    hookFails: 0,
    created: 0,
    ancestor: true,
  };
  let acted: string[] = [];
  const checkResults: CheckResult[] = [];
  let busy: string | null = null;
  let claimed = false;

  const snapshot = (): FeatureMapSnapshot => ({
    state: "ready",
    reason: null,
    checkedAt: "",
    commit: null,
    scanned: 1,
    truncated: false,
    features: [
      {
        id: "core",
        name: "Core",
        area: "Work",
        say: "",
        role: "feature",
        files: 1,
        lines: 1,
        maxBranches: 1,
        tested: 0,
        testable: 1,
        oldestChange: null,
        paths: [],
        links: [],
        actions: [...findings.values()],
        explain: "",
      },
    ],
    rules: [],
    buildPrompt: "",
  });

  /** What the agent does with a prompt; default: fixes what was acted on. */
  let agent = async (text: string): Promise<FixAllPromptResult> => {
    void text;
    if (!git.dirty.includes("src/changed.ts")) git.dirty.push("src/changed.ts");
    for (const id of acted) findings.delete(id);
    return { reply: "Fixed.", error: null, planSubmitted: false };
  };

  const deps: FixAllRunnerDeps = {
    cwd: ROOT,
    stateDir,
    map: {
      snapshot: async () => snapshot(),
      refresh: async () => {
        log.push("refresh");
        return snapshot();
      },
      act: async (_f, id) => {
        log.push(`act ${id}`);
        acted.push(id);
        return true;
      },
    },
    session: {
      begin: async (header) => {
        log.push(`begin ${header}`);
        acted = [];
      },
      prompt: async (text) => {
        log.push(`prompt ${text.split("\n")[0]}`);
        return agent(text);
      },
      abort: () => log.push("abort"),
    },
    git: {
      root: async () => ROOT,
      preflight: async (_d, opts) => {
        if (git.dirty.length && !opts?.allowDirty) throw new FixAllGuardError("dirty");
        return { root: ROOT, branch: git.branch, head: git.head, dirty: [...git.dirty] };
      },
      proposeBranch: async () => "gg/fix-all-x",
      createBranch: async () => {
        git.created++;
        git.branch = "gg/fix-all-x";
        return { branch: git.branch, base: git.head };
      },
      currentBranch: async () => git.branch,
      head: async () => git.head,
      isAncestor: async () => git.ancestor,
      changedPaths: async () => [...git.dirty],
      filesToDiscard: async () => [...git.dirty],
      commit: async (_d, branch, message) => {
        if (branch !== git.branch) throw new FixAllGuardError("moved");
        if (git.hookFails > 0) {
          git.hookFails--;
          throw new Error("pre-commit: lint failed");
        }
        if (git.dirty.length === 0) return null;
        git.head = `c${git.commits.length + 1}`;
        git.commits.push(git.head);
        git.messages.push(message);
        git.dirty = [];
        log.push(`commit ${git.head}`);
        return git.head;
      },
      rollback: async (req: RollbackRequest) => {
        if (req.branch !== git.branch) throw new FixAllGuardError("moved");
        if (!req.allowed.has(req.checkpoint)) throw new FixAllGuardError("not ours");
        if ((await req.othersOnCheckout()) > 0) throw new FixAllGuardError("others");
        const files = [...git.dirty];
        await req.onDiscard?.(files);
        git.dirty = [];
        git.head = req.checkpoint;
        git.rollbacks.push(req.checkpoint);
        log.push(`rollback ${req.checkpoint}`);
        return files;
      },
    },
    pendingMessage: async () => {
      log.push("message");
      return "Save the login work\n";
    },
    checks: {
      resolve: () => [{ label: "test", command: "pnpm test", language: "typescript" }],
      run: async (_root, c, signal, onCommand) => {
        log.push("checks");
        c.forEach((cmd, i) => onCommand?.(i, cmd));
        if (signal.aborted) return { ...fail(""), aborted: true };
        return checkResults.shift() ?? ok;
      },
    },
    busyReason: () => busy,
    othersOnCheckout: async () => ({ count: git.others, busy: false }),
    claim: () => {
      if (claimed) return false;
      claimed = true;
      return true;
    },
    release: () => {
      claimed = false;
    },
    broadcast: (s) => states.push(s),
    onBranch: (b) => log.push(`branch ${b}`),
    journal: {
      load: loadFixAllJournal,
      save: saveFixAllJournal,
      remove: removeFixAllJournal,
    },
    log: () => {},
  };
  const runner = createFixAllRunner(deps);
  return {
    runner,
    deps,
    git,
    log,
    states,
    findings,
    checkResults,
    setAgent: (fn: typeof agent) => (agent = fn),
    setBusy: (b: string | null) => (busy = b),
    isClaimed: () => claimed,
    acted: () => acted,
  };
}

async function run(h: ReturnType<typeof harness>): Promise<FixAllState> {
  await h.runner.start();
  await h.runner.settled();
  return h.runner.state();
}

const guardOf = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => "resolved",
    (e: unknown) => (e instanceof FixAllGuardError ? e.message : `other ${String(e)}`),
  );

/** The (status, step) pairs a run went through, repeats collapsed. */
const sequence = (states: FixAllState[]): string[] =>
  states
    .map((s) => `${s.status}${s.step ? `/${s.step}` : ""}`)
    .filter((s, i, all) => s !== all[i - 1]);

describe("Fix all runner", () => {
  it("fixes group by group: fresh session, act, prompt, checks, commit, re-check", async () => {
    const h = harness([
      ["errors", "c"],
      ["untested", "b"],
      ["unused", "a"],
      ["todo", "t"],
    ]);
    const end = await run(h);
    expect(h.git.created).toBe(1);
    expect(h.git.commits).toEqual(["c1", "c2", "c3"]);
    expect(h.log.filter((l) => /^(begin|act|prompt|checks|commit|refresh)/.test(l))).toEqual([
      "checks",
      "refresh",
      "begin Fix 1 of 3 · Fix unused a",
      "act unused:a",
      "prompt Fix this finding from the Feature map:",
      "checks",
      "commit c1",
      "refresh",
      "begin Fix 2 of 3 · Fix untested b",
      "act untested:b",
      "prompt Fix this finding from the Feature map:",
      "checks",
      "commit c2",
      "refresh",
      "begin Fix 3 of 3 · Fix errors c",
      "act errors:c",
      "prompt Fix this finding from the Feature map:",
      "checks",
      "commit c3",
      "refresh",
    ]);
    expect(sequence(h.states)).toEqual([
      "running/checking",
      "running/picking",
      "running/fixing",
      "running/checking",
      "running/committing",
      "running/picking",
      "running/fixing",
      "running/checking",
      "running/committing",
      "running/picking",
      "running/fixing",
      "running/checking",
      "running/committing",
      "running/picking",
      "done",
    ]);
    expect(end).toMatchObject({ status: "done", branch: "gg/fix-all-x", index: 3, total: 3 });
    expect(end.done.map((d) => d.commit)).toEqual(["c1", "c2", "c3"]);
    expect(end.setAside).toEqual([]);
    expect(end.needsYou.map((f) => f.actionId)).toEqual(["todo:t"]);
    expect(h.git.messages[0]?.split("\n")[0]).toBe("Fix unused a");
    expect(h.isClaimed()).toBe(false);
    expect(h.runner.active()).toBe(false);
  });

  it("retries once with the failing output, then commits", async () => {
    const h = harness([["errors", "e"]]);
    h.checkResults.push(ok, fail("FAIL a.test.ts"), ok);
    const prompts: string[] = [];
    const base = h.deps.session.prompt;
    h.deps.session.prompt = async (t, l) => (prompts.push(t), base(t, l));
    const end = await run(h);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toMatch(/`pnpm test` reported:[\s\S]*FAIL a\.test\.ts/);
    expect(end.done).toHaveLength(1);
    expect(h.states.some((s) => s.step === "retrying")).toBe(true);
  });

  it("rolls back to the checkpoint and sets aside a fix that fails twice", async () => {
    const h = harness([
      ["unused", "a"],
      ["errors", "e"],
    ]);
    h.checkResults.push(ok, ok, fail(), fail());
    const end = await run(h);
    expect(h.git.rollbacks).toEqual(["c1"]);
    expect(end.done.map((d) => d.group.id)).toEqual(["unused:a"]);
    expect(end.setAside).toEqual([
      expect.objectContaining({
        reason: "The checks still failed after a retry (`pnpm test`).",
      }),
    ]);
    expect(end.discard).toEqual(["src/changed.ts"]);
    expect(end.status).toBe("done");
  });

  it("counts a failing commit hook as a failing check", async () => {
    const h = harness([["errors", "e"]]);
    h.git.hookFails = 2;
    const end = await run(h);
    expect(end.setAside[0]?.reason).toMatch(/git commit \(hooks\)/);
    expect(h.git.rollbacks).toEqual(["base0"]);
  });

  it("sets aside on SET_ASIDE without running checks", async () => {
    const h = harness([["errors", "e"]]);
    h.setAgent(async () => {
      h.git.dirty.push("src/half.ts");
      return {
        reply: "Looked.\nSET_ASIDE: needs a product decision",
        error: null,
        planSubmitted: false,
      };
    });
    const end = await run(h);
    expect(end.setAside[0]?.reason).toBe("needs a product decision");
    expect(h.log.filter((l) => l === "checks")).toHaveLength(1);
    expect(h.git.rollbacks).toEqual(["base0"]);
    expect(h.git.dirty).toEqual([]);
  });

  it("sets aside a fix that submitted a plan", async () => {
    const h = harness([["errors", "e"]]);
    h.setAgent(async () => ({ reply: "", error: null, planSubmitted: true }));
    const end = await run(h);
    expect(end.setAside[0]?.reason).toMatch(/plan first/);
  });

  it("rolls back a provider error and tries again; three in a row pause the run", async () => {
    const h = harness([["errors", "e"]]);
    let calls = 0;
    h.setAgent(async () => {
      calls++;
      h.git.dirty.push("src/x.ts");
      return { reply: "", error: "rate limited", planSubmitted: false };
    });
    const end = await run(h);
    expect(calls).toBe(3);
    expect(h.git.rollbacks).toHaveLength(3);
    expect(end.status).toBe("paused");
    expect(end.reason).toMatch(/Several fixes failed in a row/);
    expect(end.setAside).toEqual([]);
    expect(h.isClaimed()).toBe(false);
  });

  it("retries a finding still flagged after a passing fix once, then sets it aside", async () => {
    const h = harness([["errors", "e"]]);
    h.setAgent(async () => {
      h.git.dirty.push("src/e.ts");
      return { reply: "Fixed.", error: null, planSubmitted: false };
    });
    const end = await run(h);
    expect(h.git.commits).toEqual(["c1", "c2"]);
    expect(end.setAside).toEqual([
      expect.objectContaining({ reason: "The map still flags it after two passing fixes." }),
    ]);
    expect(end.status).toBe("done");
  });

  it("puts a new finding into its phase", async () => {
    const h = harness([
      ["unused", "a"],
      ["copied", "c"],
    ]);
    let first = true;
    h.setAgent(async () => {
      h.git.dirty.push("src/a.ts");
      for (const id of h.acted()) h.findings.delete(id);
      if (first) h.findings.set("race:new", action("race", "new"));
      first = false;
      return { reply: "", error: null, planSubmitted: false };
    });
    const end = await run(h);
    expect(end.done.map((d) => d.group.id)).toEqual(["unused:a", "race:new", "copied:c"]);
  });

  it("waits before restructuring and continues only when confirmed", async () => {
    const h = harness([
      ["unused", "a"],
      ["split", "s"],
    ]);
    let end = await run(h);
    expect(end.status).toBe("gate");
    expect(end.next.map((g) => g.id)).toEqual(["split:s"]);
    expect(h.git.commits).toHaveLength(1);
    expect(h.isClaimed()).toBe(false);
    expect(await guardOf(h.runner.resume({}))).toMatch(/Confirm restructuring/);
    await h.runner.resume({ confirmRestructure: true });
    await h.runner.settled();
    end = await h.runner.state();
    expect(end.status).toBe("done");
    expect(h.git.commits).toHaveLength(2);
  });

  it("pauses after the current fix finishes", async () => {
    const h = harness([
      ["errors", "a"],
      ["errors", "b"],
    ]);
    const gate = deferred<void>();
    h.setAgent(async () => {
      await gate.promise;
      h.git.dirty.push("src/a.ts");
      for (const id of h.acted()) h.findings.delete(id);
      return { reply: "", error: null, planSubmitted: false };
    });
    await h.runner.start();
    await until(() => h.log.some((l) => l.startsWith("prompt")));
    expect(h.runner.active()).toBe(true);
    expect((await h.runner.pause()).reason).toMatch(/Pausing after this fix/);
    gate.resolve();
    await h.runner.settled();
    const end = await h.runner.state();
    expect(end.status).toBe("paused");
    expect(h.git.commits).toEqual(["c1"]);
    expect(h.runner.active()).toBe(false);
    // Resume carries on from a clean tree.
    await h.runner.resume({});
    await h.runner.settled();
    expect((await h.runner.state()).status).toBe("done");
  });

  it("stops mid-agent: aborts, rolls back the unfinished step and ends", async () => {
    const h = harness([["errors", "a"]]);
    const gate = deferred<void>();
    h.setAgent(async () => {
      h.git.dirty.push("src/a.ts");
      await gate.promise;
      return { reply: "", error: null, planSubmitted: false };
    });
    await h.runner.start();
    await until(() => h.log.some((l) => l.startsWith("prompt")));
    await h.runner.stop();
    expect(h.log).toContain("abort");
    gate.resolve();
    await h.runner.settled();
    const end = await h.runner.state();
    expect(end.status).toBe("stopped");
    expect(h.git.rollbacks).toEqual(["base0"]);
    expect(h.git.commits).toEqual([]);
    // Stop on a finished run dismisses it.
    await h.runner.stop();
    expect((await h.runner.state()).status).toBe("idle");
  });

  it("the global Stop ends the run without aborting twice", async () => {
    const h = harness([["errors", "a"]]);
    const gate = deferred<void>();
    h.setAgent(async () => {
      await gate.promise;
      return { reply: "", error: null, planSubmitted: false };
    });
    await h.runner.start();
    await until(() => h.log.some((l) => l.startsWith("prompt")));
    await h.runner.stop(true);
    gate.resolve();
    await h.runner.settled();
    expect(h.log).not.toContain("abort");
    expect((await h.runner.state()).status).toBe("stopped");
  });

  it("pauses without resetting when the agent switched branches", async () => {
    const h = harness([["errors", "a"]]);
    h.setAgent(async () => {
      h.git.dirty.push("src/a.ts");
      h.git.branch = "agent-branch";
      return { reply: "", error: null, planSubmitted: false };
    });
    const end = await run(h);
    expect(end.status).toBe("paused");
    expect(end.reason).toMatch(/agent-branch.*nothing was reset/);
    expect(h.git.rollbacks).toEqual([]);
    expect(h.git.commits).toEqual([]);
    expect(await guardOf(h.runner.resume({}))).toMatch(/agent-branch/);
  });

  it("pauses before committing when another window opens the checkout", async () => {
    const h = harness([["errors", "a"]]);
    h.setAgent(async () => {
      h.git.dirty.push("src/a.ts");
      h.git.others = 1;
      return { reply: "", error: null, planSubmitted: false };
    });
    const end = await run(h);
    expect(end.status).toBe("paused");
    expect(end.reason).toMatch(/Another GG Coder window/);
    expect(h.git.commits).toEqual([]);
    expect(h.git.rollbacks).toEqual([]);
  });

  it("refuses to start when the checks fail on the untouched code", async () => {
    const h = harness([["errors", "a"]]);
    h.checkResults.push(fail("broken build"));
    const end = await run(h);
    expect(end.status).toBe("stopped");
    expect(end.reason).toMatch(/checks fail before any fix[\s\S]*broken build/);
    expect(end.branch).toBeNull();
    expect(h.git.created).toBe(0);
    expect(h.isClaimed()).toBe(false);
    await h.runner.stop();
    expect((await h.runner.state()).status).toBe("idle");
  });

  it("refuses to start: nothing to fix, busy, another window, a second start", async () => {
    expect(await guardOf(harness([["todo", "t"]]).runner.start())).toMatch(/Nothing on the map/);
    const busy = harness([["errors", "a"]]);
    busy.setBusy("The agent is working.");
    expect(await guardOf(busy.runner.start())).toBe("The agent is working.");
    const shared = harness([["errors", "a"]]);
    shared.git.others = 1;
    expect(await guardOf(shared.runner.start())).toMatch(/Another GG Coder window/);

    const twice = harness([["errors", "a"]]);
    const results = await Promise.all([
      guardOf(twice.runner.start()),
      guardOf(twice.runner.start()),
    ]);
    expect(results.sort()).toEqual(["A Fix all run is already in progress.", "resolved"]);
    await twice.runner.settled();
    expect(twice.git.created).toBe(1);
  });

  it("ends at the step cap", async () => {
    const h = harness([["errors", "a"]]);
    let n = 0;
    h.setAgent(async () => {
      h.git.dirty.push("src/a.ts");
      for (const id of h.acted()) h.findings.delete(id);
      n++;
      h.findings.set(`errors:n${n}`, action("errors", `n${n}`));
      return { reply: "", error: null, planSubmitted: false };
    });
    const end = await run(h);
    expect(h.git.commits).toHaveLength(3);
    expect(end).toMatchObject({ status: "done", reason: "Reached the step limit for this run." });
  });

  it("resumes an interrupted run: re-checks guards, rolls back the unfinished step, continues", async () => {
    const h = harness([["errors", "a"]]);
    const file = fixAllJournalPath(stateDir, ROOT);
    h.git.branch = "gg/fix-all-x";
    h.git.head = "c1";
    h.git.commits = ["c1"];
    h.git.dirty = ["src/a.ts", "src/new.ts"];
    await saveFixAllJournal(file, {
      version: 1,
      status: "running",
      step: "fixing",
      reason: null,
      root: ROOT,
      branch: "gg/fix-all-x",
      base: "base0",
      checkpoint: "c1",
      commits: ["c1"],
      startCount: 2,
      steps: 2,
      failStreak: 0,
      restructureConfirmed: false,
      settled: [],
      retried: {},
      current: { id: "errors:a", phase: "correct", title: "Fix errors a", findings: [] },
      done: [],
      setAside: [],
      needsYou: [],
      next: [],
      queued: 0,
      discard: [],
      startedAt: "2026-12-02T09:00:00.000Z",
      updatedAt: "2026-12-02T09:00:00.000Z",
    });
    const state = await h.runner.state();
    expect(state.status).toBe("interrupted");
    expect(state.discard).toEqual(["src/a.ts", "src/new.ts"]);
    expect(await guardOf(h.runner.start())).toMatch(/interrupted/);

    h.git.branch = "main";
    expect(await guardOf(h.runner.resume({}))).toMatch(/not the run's branch/);
    expect(h.git.rollbacks).toEqual([]);
    h.git.branch = "gg/fix-all-x";
    await h.runner.resume({});
    await h.runner.settled();
    expect(h.git.rollbacks).toEqual(["c1"]);
    const end = await h.runner.state();
    expect(end.status).toBe("done");
    expect(h.git.commits).toEqual(["c1", "c2"]);
  });

  it("marks the run active (short question deadline) only while it works", async () => {
    const h = harness([["errors", "a"]]);
    const gate = deferred<void>();
    let seen = false;
    h.setAgent(async () => {
      seen = h.runner.active();
      await gate.promise;
      for (const id of h.acted()) h.findings.delete(id);
      h.git.dirty.push("src/a.ts");
      return { reply: "", error: null, planSubmitted: false };
    });
    expect(h.runner.active()).toBe(false);
    await h.runner.start();
    await until(() => h.log.some((l) => l.startsWith("prompt")));
    gate.resolve();
    await h.runner.settled();
    expect(seen).toBe(true);
    expect(h.runner.active()).toBe(false);
  });

  it("shows a preview when idle", async () => {
    const h = harness([
      ["unused", "a"],
      ["split", "s"],
      ["todo", "t"],
    ]);
    const s = await h.runner.state();
    expect(s.status).toBe("idle");
    expect(s.preview).toEqual({
      fixable: 2,
      phases: { clear: 1, safety: 0, correct: 0, consolidate: 0, restructure: 1 },
      needsYou: [expect.objectContaining({ actionId: "todo:t" })],
      branch: "gg/fix-all-x",
      pending: null,
    });
    h.git.dirty = ["src/wip.ts", "src/wip2.ts"];
    expect((await h.runner.state()).preview?.pending).toEqual({ files: 2, branch: "main" });
  });
});

describe("FixAllRunner activity", () => {
  it("says what it's doing at each part, with a start time, and nothing once it's over", async () => {
    const h = harness([["unused", "a"]]);
    h.git.dirty = ["src/wip.ts"];
    const s = await run(h);
    // Consecutive repeats collapsed: each broadcast of the same part.
    const labels = h.states
      .map((x) => x.activity?.label)
      .filter((l): l is string => !!l)
      .filter((l, i, all) => l !== all[i - 1]);
    expect(labels).toEqual([
      "running your checks",
      "check 1 of 1 · pnpm test",
      "writing the commit message",
      "committing 1 file on main",
      "re-reading the map",
      "the agent is fixing it",
      "running your checks",
      "check 1 of 1 · pnpm test",
      "committing the fix",
      "re-reading the map",
    ]);
    for (const x of h.states) {
      if (x.activity) expect(Number.isNaN(Date.parse(x.activity.since))).toBe(false);
    }
    expect(s.status).toBe("done");
    expect(s.activity ?? null).toBeNull();
  });
});

describe("FixAllRunner cancelled start", () => {
  it("goes back to idle when stopped during the first checks, with nothing changed", async () => {
    const h = harness([["unused", "a"]]);
    h.git.dirty = ["src/wip.ts"];
    const gate = deferred<void>();
    h.deps.checks.run = async (_root, _c, signal) => {
      await gate.promise;
      return signal.aborted ? { ...fail(""), aborted: true } : ok;
    };
    await h.runner.start();
    expect((await h.runner.state()).status).toBe("running");
    await h.runner.stop();
    gate.resolve();
    await h.runner.settled();
    const s = await h.runner.state();
    expect(s.status).toBe("idle");
    expect(s.reason).toBeNull();
    expect(h.states[h.states.length - 1]?.status).toBe("idle");
    expect(h.git.commits).toEqual([]);
    expect(h.git.created).toBe(0);
    expect(h.git.dirty).toEqual(["src/wip.ts"]);
    expect(h.isClaimed()).toBe(false);
  });
});

describe("FixAllRunner uncommitted work", () => {
  it("commits it on the current branch after the checks pass, then branches off", async () => {
    const h = harness([["unused", "a"]]);
    h.git.dirty = ["src/wip.ts"];
    const s = await run(h);
    expect(s.status).toBe("done");
    expect(h.log.slice(0, 4)).toEqual(["checks", "message", "commit c1", "branch gg/fix-all-x"]);
    expect(h.git.messages[0]).toBe("Save the login work\n");
    expect(sequence(h.states)).toContain("running/committing");
    expect(s.done).toHaveLength(1);
    expect(s.done[0]?.commit).toBe("c2");
  });

  it("commits nothing when the checks fail on it", async () => {
    const h = harness([["unused", "a"]]);
    h.git.dirty = ["src/wip.ts"];
    h.checkResults.push(fail("broken"));
    const s = await run(h);
    expect(s.status).toBe("stopped");
    expect(h.git.commits).toEqual([]);
    expect(h.git.dirty).toEqual(["src/wip.ts"]);
    expect(h.git.created).toBe(0);
  });

  it("stops when its commit hook fails, with git's words and no branch", async () => {
    const h = harness([["unused", "a"]]);
    h.git.dirty = ["src/wip.ts"];
    h.git.hookFails = 1;
    const s = await run(h);
    expect(s.status).toBe("stopped");
    expect(s.reason).toMatch(/Committing your changes on main failed[\s\S]*lint failed/);
    expect(h.git.created).toBe(0);
    expect(h.git.dirty).toEqual(["src/wip.ts"]);
  });

  it("commits nothing when files changed while the checks ran", async () => {
    const h = harness([["unused", "a"]]);
    h.git.dirty = ["src/wip.ts"];
    h.deps.checks.run = async () => {
      h.git.dirty.push("coverage/out.json");
      return ok;
    };
    const s = await run(h);
    expect(s.status).toBe("stopped");
    expect(s.reason).toMatch(/Files changed while the checks ran/);
    expect(h.git.commits).toEqual([]);
  });
});

async function until(ok: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(ok()).toBe(true);
}

export type { FixAllRunner };
