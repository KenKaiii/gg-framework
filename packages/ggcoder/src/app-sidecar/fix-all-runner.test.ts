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
import type { CheckResult, FixCheck } from "./fix-all-checks.js";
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

/** The project's folder (and the repository's key). */
const ROOT = "/repo";
/** The run's own worktree. */
const WT = "/worktrees/repo-1/gg-fix-all-x";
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
  const roots: (string | null)[] = [];
  /** Every folder a git call wrote to or read state from (never ROOT, once runs are in WT). */
  const touched: string[] = [];
  /** Ended runs' folders handed back for removal (nothing committed on them). */
  const discarded: string[] = [];
  const git = {
    branch: "main",
    head: "base0",
    dirty: [] as string[],
    commits: [] as string[],
    messages: [] as string[],
    rollbacks: [] as string[],
    others: 0,
    othersBusy: false,
    /** Background agents still working when the fix's turn ends; settle drains one per tick. */
    subAgents: 0,
    settleTimesOut: false,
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
      settle: async (_signal, onWait) => {
        if (git.subAgents > 0) {
          onWait(git.subAgents);
          log.push(`settle ${git.subAgents}`);
          if (git.settleTimesOut) return false;
          git.subAgents = 0;
        }
        return true;
      },
    },
    git: {
      root: async (dir) => (dir.startsWith(WT) ? WT : ROOT),
      repoKey: async () => ROOT,
      preflight: async (dir, opts) => {
        touched.push(`preflight ${dir}`);
        if (git.dirty.length) throw new FixAllGuardError("dirty");
        if (opts?.branch && opts.branch !== git.branch) throw new FixAllGuardError("off branch");
        return { root: dir.startsWith(WT) ? WT : ROOT, branch: git.branch, head: git.head };
      },
      proposeBranch: async () => "gg/fix-all-x",
      currentBranch: async () => git.branch,
      head: async () => git.head,
      isAncestor: async () => git.ancestor,
      changedPaths: async (dir) => (touched.push(`changed ${dir}`), [...git.dirty]),
      filesToDiscard: async () => [...git.dirty],
      commit: async (dir, branch, message) => {
        touched.push(`commit ${dir}`);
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
        touched.push(`rollback ${req.dir}`);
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
    checks: {
      resolve: async () => [{ label: "test", command: "pnpm test", language: "typescript" }],
      setup: async () => [],
      build: () => null,
      scope: (_root, c) => [...c],
      run: async (root, c, signal, onCommand) => {
        touched.push(`checks ${root}`);
        log.push(
          c.every((x) => x.label === "setup") && c.length ? `setup ${c[0]?.command}` : "checks",
        );
        c.forEach((cmd, i) => onCommand?.(i, cmd));
        if (signal.aborted) return { ...fail(""), aborted: true };
        return checkResults.shift() ?? ok;
      },
    },
    busyReason: () => busy,
    othersOnCheckout: async () => ({ count: git.others, busy: git.othersBusy }),
    claim: () => {
      if (claimed) return false;
      claimed = true;
      return true;
    },
    release: () => {
      claimed = false;
    },
    broadcast: (s, root) => {
      states.push(s);
      roots.push(root);
    },
    discardFolder: (run) => void discarded.push(`${run.root} ${run.branch} ${run.head}`),
    launch: async (req) => {
      log.push(`launch ${req.kind}`);
      if (req.kind === "start") {
        if (owners.get(req.key)?.working()) {
          throw new FixAllGuardError("A Fix all run is already in progress.");
        }
        git.created++;
        git.branch = "gg/fix-all-x";
      }
      const wt = make(req.kind === "start" ? WT : req.root);
      launched.push(wt);
      if (req.kind === "start") {
        await wt.beginInWorktree({ branch: git.branch, startCount: req.startCount });
      } else {
        await wt.resume(req.confirmRestructure ? { confirmRestructure: true } : {});
      }
      return wt;
    },
    journal: {
      load: loadFixAllJournal,
      save: saveFixAllJournal,
      remove: removeFixAllJournal,
    },
    log: () => {},
  };
  // Each session's runner; the one that owns the repository's run answers for every session, as
  // the sidecar's `fixAllFor` does (Start always goes to the session's own).
  const owners = new Map<string, FixAllRunner>();
  const launched: FixAllRunner[] = [];
  /** Each folder's session's current conversation (a fix's fresh one replaces it). */
  const conversations = new Map<string, string>();
  function make(cwd: string, sessionPath = `${cwd}/session.jsonl`): FixAllRunner {
    const self: FixAllRunner = createFixAllRunner({
      ...deps,
      cwd,
      sessionPath: () => conversations.get(cwd) ?? sessionPath,
      onLive: (key, on) => {
        log.push(`live ${key} ${on}`);
        if (on) owners.set(key, self);
        else if (owners.get(key) === self) owners.delete(key);
      },
    });
    return self;
  }
  const folder = make(ROOT);
  const pick = (): FixAllRunner => owners.get(ROOT) ?? folder;
  const runner: FixAllRunner = {
    state: () => pick().state(),
    start: () => folder.start(),
    beginInWorktree: (o) => pick().beginInWorktree(o),
    pause: () => pick().pause(),
    resume: (o) => pick().resume(o),
    stop: (c) => pick().stop(c),
    active: () => pick().active(),
    working: () => pick().working(),
    owns: () => pick().owns(),
    folder: () => pick().folder(),
    key: () => pick().key(),
    settled: async () => {
      for (let i = 0; i < 3; i++) for (const r of [folder, ...launched]) await r.settled();
    },
  };
  return {
    runner,
    folder,
    make,
    owners,
    launched,
    touched,
    discarded,
    conversations,
    deps,
    git,
    log,
    states,
    roots,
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
    expect(h.log.filter((l) => /^(begin|act|prompt|checks|commit|refresh|launch)/.test(l))).toEqual(
      [
        "refresh",
        "launch start",
        "refresh",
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
      ],
    );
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
    expect(end).toMatchObject({
      status: "done",
      branch: "gg/fix-all-x",
      worktree: WT,
      sessionPath: `${WT}/session.jsonl`,
      index: 3,
      total: 3,
    });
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

  it("keeps a fix the map still flags with the same subject, without a retry", async () => {
    const h = harness([["errors", "e"]]);
    let calls = 0;
    h.setAgent(async () => {
      calls++;
      h.git.dirty.push("src/e.ts");
      return { reply: "Fixed.", error: null, planSubmitted: false };
    });
    const end = await run(h);
    expect(calls).toBe(1);
    expect(h.git.commits).toEqual(["c1"]);
    expect(end.done).toEqual([
      expect.objectContaining({ commit: "c1", note: "The map still flags it." }),
    ]);
    expect(end.setAside).toEqual([]);
    expect(end.status).toBe("done");
  });

  it("retries a still-flagged fix that made progress, then keeps the second", async () => {
    const h = harness([["unused", "a"]]);
    let calls = 0;
    h.setAgent(async () => {
      calls++;
      h.git.dirty.push("src/a.ts");
      // 9 exports down to 1 (progress, so a retry), then still 1 (no progress, so kept).
      h.findings.set("unused:a", { ...action("unused", "a"), subject: "1 export" });
      return { reply: "Fixed.", error: null, planSubmitted: false };
    });
    const end = await run(h);
    expect(calls).toBe(2);
    expect(h.git.commits).toEqual(["c1", "c2"]);
    expect(end.done.map((d) => d.note)).toEqual([undefined, "The map still flags it."]);
    expect(end.setAside).toEqual([]);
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

  it("pauses at once: stops the agent, undoes the unfinished fix, and redoes it on resume", async () => {
    const h = harness([
      ["errors", "a"],
      ["errors", "b"],
    ]);
    const gate = deferred<void>();
    let calls = 0;
    h.setAgent(async () => {
      calls++;
      h.git.dirty.push("src/a.ts");
      if (calls === 1) {
        // Cut off by the pause: the provider reports the abort.
        await gate.promise;
        return { reply: "", error: "aborted", planSubmitted: false };
      }
      for (const id of h.acted()) h.findings.delete(id);
      return { reply: "Fixed.", error: null, planSubmitted: false };
    });
    await h.runner.start();
    await until(() => h.log.some((l) => l.startsWith("prompt")));
    expect(h.runner.active()).toBe(true);
    expect((await h.runner.pause()).reason).toBe("Pausing…");
    expect(h.log).toContain("abort");
    gate.resolve();
    await h.runner.settled();
    const end = await h.runner.state();
    expect(end.status).toBe("paused");
    expect(end.reason).toMatch(/unfinished fix was undone/);
    expect(end.current).toBeNull();
    // Both fixes still count, the undone one first in line.
    expect([end.index, end.total]).toEqual([0, 2]);
    expect(end.next.map((g) => g.id)).toEqual(["errors:a", "errors:b"]);
    // The cut-off fix was rolled back, not set aside or counted as a failure.
    expect(h.git.rollbacks).toEqual(["base0"]);
    expect(end.setAside).toEqual([]);
    expect(h.git.commits).toEqual([]);
    expect(h.runner.active()).toBe(false);
    // Resume redoes it from a clean tree, then the next.
    await h.runner.resume({});
    await h.runner.settled();
    const after = await h.runner.state();
    expect(after.status).toBe("done");
    expect(after.done.map((d) => d.group.id)).toEqual(["errors:a", "errors:b"]);
  });

  it("never leaves a finished run looking interrupted when a resume's save is slow", async () => {
    const h = harness([
      ["errors", "a"],
      ["errors", "b"],
    ]);
    const gate = deferred<void>();
    let calls = 0;
    h.setAgent(async () => {
      calls++;
      h.git.dirty.push("src/a.ts");
      if (calls === 1) {
        await gate.promise;
        return { reply: "", error: "aborted", planSubmitted: false };
      }
      for (const id of h.acted()) h.findings.delete(id);
      return { reply: "Fixed.", error: null, planSubmitted: false };
    });
    await h.runner.start();
    await until(() => h.log.some((l) => l.startsWith("prompt")));
    await h.runner.pause();
    gate.resolve();
    await h.runner.settled();
    // Resume's own save (the second after it starts) is held up, as a retried Windows rename is,
    // until after the run has finished and removed its journal.
    const save = h.deps.journal.save;
    let saves = 0;
    h.deps.journal.save = async (file, journal) => {
      const copy = structuredClone(journal);
      if (++saves === 2) await new Promise((r) => setTimeout(r, 300));
      await save(file, copy);
    };
    await h.runner.resume({});
    await h.runner.settled();
    const after = await h.runner.state();
    expect(after.status).toBe("done");
    expect(after.done.map((d) => d.group.id)).toEqual(["errors:a", "errors:b"]);
  });

  it("pauses between fixes without starting another", async () => {
    const h = harness([
      ["errors", "a"],
      ["errors", "b"],
    ]);
    const gate = deferred<void>();
    h.deps.map.refresh = async () => {
      h.log.push("refresh");
      if (h.git.commits.length === 1) await gate.promise;
      return h.deps.map.snapshot();
    };
    await h.runner.start();
    await until(
      () => h.git.commits.length === 1 && h.log.filter((l) => l === "refresh").length >= 2,
    );
    await h.runner.pause();
    gate.resolve();
    await h.runner.settled();
    expect((await h.runner.state()).status).toBe("paused");
    expect(h.log.filter((l) => l.startsWith("begin"))).toHaveLength(1);
    expect(h.git.rollbacks).toEqual([]);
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
    // A stopped run leaves only its branch: no summary, no record for other sessions.
    const end = await h.runner.state();
    expect(end.status).toBe("idle");
    expect(h.states[h.states.length - 1]?.status).toBe("idle");
    expect(h.git.rollbacks).toEqual(["base0"]);
    expect(h.git.commits).toEqual([]);
    const other = createFixAllRunner(h.deps);
    expect((await other.state()).status).toBe("idle");
  });

  it("clears a stopped record left on disk by an older build", async () => {
    // A paused run leaves a journal; an older build marked such records stopped.
    const h = harness([["errors", "a"]]);
    h.git.othersBusy = false;
    h.setAgent(async () => {
      h.git.dirty.push("src/a.ts");
      h.git.othersBusy = true;
      return { reply: "", error: null, planSubmitted: false };
    });
    expect((await run(h)).status).toBe("paused");
    const file = fixAllJournalPath(stateDir, ROOT);
    const paused = JSON.parse(fs.readFileSync(file, "utf8")) as { status: string };
    fs.writeFileSync(file, JSON.stringify({ ...paused, status: "stopped" }));
    const other = createFixAllRunner(h.deps);
    expect((await other.state()).status).toBe("idle");
    expect(fs.existsSync(file)).toBe(false);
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
    expect((await h.runner.state()).status).toBe("idle");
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

  it("pauses before committing when another session starts working the checkout", async () => {
    const h = harness([["errors", "a"]]);
    h.setAgent(async () => {
      h.git.dirty.push("src/a.ts");
      h.git.others = 1;
      h.git.othersBusy = true;
      return { reply: "", error: null, planSubmitted: false };
    });
    const end = await run(h);
    expect(end.status).toBe("paused");
    expect(end.reason).toMatch(/Another session started working/);
    expect(h.git.commits).toEqual([]);
    expect(h.git.rollbacks).toEqual([]);
  });

  it("carries on with other sessions merely open on the checkout", async () => {
    const h = harness([["errors", "a"]]);
    h.git.others = 2;
    const end = await run(h);
    expect(end.status).toBe("done");
    expect(h.git.commits).toEqual(["c1"]);
  });

  it("refuses to start when the checks fail on the untouched code", async () => {
    const h = harness([["errors", "a"]]);
    h.checkResults.push(fail("broken build"));
    const end = await run(h);
    expect(end.status).toBe("stopped");
    expect(end.reason).toMatch(/checks fail before any fix[\s\S]*broken build/);
    expect(end.branch).toBeNull();
    expect(end.worktree).toBe(WT);
    expect(h.isClaimed()).toBe(false);
    // Its session stays (and the badge) until it's dismissed.
    expect(h.owners.get(ROOT)?.owns()).toBe(true);
    await h.runner.stop();
    expect((await h.runner.state()).status).toBe("idle");
    expect(h.owners.size).toBe(0);
  });

  it("builds a fresh folder once when its checks fail there, then checks again", async () => {
    const h = harness([["errors", "a"]]);
    h.deps.checks.build = (_root, dir) =>
      dir ? null : { label: "build", command: "npm run build", language: "typescript" };
    const runs: string[] = [];
    let built = false;
    h.deps.checks.run = async (_root, c) => {
      runs.push(c.map((x) => x.command).join("+"));
      if (c.some((x) => x.label === "build")) built = true;
      return built ? ok : fail("run `npm run build` before this suite");
    };
    const end = await run(h);
    expect(end.status).toBe("done");
    expect(runs.slice(0, 3)).toEqual(["pnpm test", "npm run build", "pnpm test"]);
    // Built once: the fix's own checks don't build again.
    expect(runs.filter((r) => r === "npm run build")).toHaveLength(1);
    expect(h.git.commits).toEqual(["c1"]);
  });

  it("says the build failed too when building doesn't let the checks run", async () => {
    const h = harness([["errors", "a"]]);
    h.deps.checks.build = () => ({
      label: "build",
      command: "npm run build",
      language: "typescript",
    });
    h.checkResults.push(fail("dist missing"), {
      ...(fail("network down") as Extract<CheckResult, { ok: false }>),
      command: "npm run build",
    });
    const end = await run(h);
    expect(end.status).toBe("stopped");
    expect(end.reason).toMatch(
      /checks fail before any fix \(`pnpm test`\), and building it first \(`npm run build`\) failed too[\s\S]*network down/,
    );
    expect(h.git.commits).toEqual([]);
  });

  it("starts from a fresh map, not a cached one from before commits made elsewhere", async () => {
    const h = harness([["errors", "a"]]);
    const fresh = h.deps.map.refresh;
    h.deps.map.snapshot = async () => ({ ...(await fresh()), features: [] });
    await h.runner.start();
    await until(() => h.git.created === 1);
    await h.runner.stop();
  });

  it("refuses to start: nothing to fix, busy, another window, a second start", async () => {
    expect(await guardOf(harness([["todo", "t"]]).runner.start())).toMatch(/Nothing on the map/);
    const busy = harness([["errors", "a"]]);
    busy.setBusy("The agent is working.");
    expect(await guardOf(busy.runner.start())).toBe("The agent is working.");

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

  it("resumes an interrupted in-place run (an older build's) where it is: guards, rollback, continue", async () => {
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
      unchecked: null,
    });
  });
});

describe("FixAllRunner coverage", () => {
  const at = (kind: FeatureMapKind, id: string, file: string): FeatureMapAction => ({
    ...action(kind, id),
    files: [file],
  });
  const pausedJournal = (checks: FixCheck[]): Parameters<typeof saveFixAllJournal>[1] => ({
    version: 1,
    status: "paused",
    step: null,
    reason: "Paused.",
    root: ROOT,
    branch: "gg/fix-all-x",
    base: "base0",
    checkpoint: "base0",
    commits: [],
    startCount: 1,
    steps: 0,
    failStreak: 0,
    restructureConfirmed: false,
    settled: [],
    retried: {},
    current: null,
    done: [],
    setAside: [],
    needsYou: [],
    next: [],
    queued: 1,
    discard: [],
    checks,
    startedAt: "2026-12-02T09:00:00.000Z",
    updatedAt: "2026-12-02T09:00:00.000Z",
  });

  it("leaves fixes in code no check runs on for you, and says so", async () => {
    const h = harness([at("errors", "swift", "Sources/App.swift"), ["errors", "a"]]);
    const s = await h.runner.state();
    expect(s.preview?.fixable).toBe(1);
    expect(s.preview?.needsYou.map((f) => f.actionId)).toEqual(["errors:swift"]);
    expect(s.preview?.unchecked).toBe(
      "1 fix is in Swift code no check runs on, so it's left for you.",
    );
    const end = await run(h);
    expect(end.done.map((d) => d.group.id)).toEqual(["errors:a"]);
    expect(end.needsYou.map((f) => f.actionId)).toEqual(["errors:swift"]);
    expect(end.unchecked).toMatch(/Swift code/);
  });

  it("refuses to start when no check reaches any fix", async () => {
    const h = harness([at("errors", "swift", "Sources/App.swift")]);
    expect(await guardOf(h.runner.start())).toMatch(/no check runs on the code/);
    expect(h.git.created).toBe(0);
  });

  it("leaves out a subproject's check that fails before any fix; what only it covered waits", async () => {
    const h = harness([["errors", "a"], at("errors", "rs", "app/src/main.rs")]);
    h.deps.checks.resolve = async () => [
      { label: "test", command: "pnpm test", language: "typescript" },
      { label: "test", command: "cargo test", language: "rust", dir: "app" },
    ];
    const runs: string[] = [];
    h.deps.checks.run = async (_root, c) => {
      runs.push(c.map((x) => x.command).join("+"));
      return c.some((x) => x.dir) ? fail("rust broke") : ok;
    };
    const end = await run(h);
    expect(end.status).toBe("done");
    // The root's checks first, then each subproject's on its own; later only what's left.
    expect(runs.slice(0, 2)).toEqual(["pnpm test", "cargo test"]);
    expect(runs.slice(2).every((r) => r === "pnpm test")).toBe(true);
    expect(end.done.map((d) => d.group.id)).toEqual(["errors:a"]);
    expect(end.needsYou.map((f) => f.actionId)).toEqual(["errors:rs"]);
    expect(end.unchecked).toBe(
      "`cargo test (in app)` already fails before any fix, so it isn't run. 1 fix is in Rust code no check runs on, so it's left for you.",
    );
  });

  it("keeps a subproject's check that only needed its folder built", async () => {
    const h = harness([["errors", "a"], at("errors", "ui", "app/src/ui.ts")]);
    h.deps.checks.resolve = async () => [
      { label: "test", command: "pnpm test", language: "typescript" },
      { label: "test", command: "npm test", language: "typescript", dir: "app" },
    ];
    h.deps.checks.build = (_root, dir) =>
      dir === "app"
        ? { label: "build", command: "npm run build", language: "typescript", dir }
        : null;
    let built = false;
    h.deps.checks.run = async (_root, c) => {
      if (c.some((x) => x.label === "build")) built = true;
      return c.some((x) => x.dir) && !built ? fail("no dist") : ok;
    };
    const end = await run(h);
    expect(end.status).toBe("done");
    expect(end.unchecked).toBeNull();
    expect(end.done.map((d) => d.group.id).sort()).toEqual(["errors:a", "errors:ui"]);
  });

  it("refuses when every check a fix needs fails before any fix", async () => {
    const h = harness([at("errors", "rs", "app/src/main.rs"), at("errors", "b", "docs/b.md")]);
    h.deps.checks.resolve = async () => [
      { label: "test", command: "cargo test", language: "rust", dir: "app" },
    ];
    h.deps.checks.run = async (_root, c) => (c.length ? fail("rust broke") : ok);
    await h.runner.start();
    await h.runner.settled();
    const s = await h.runner.state();
    expect(s.status).toBe("stopped");
    expect(s.reason).toMatch(
      /checks for every fix fail before any fix \(`cargo test \(in app\)`\)/,
    );
    expect(h.git.commits).toEqual([]);
  });

  it("checks a resumed run's fixes with the checks its start passed", async () => {
    const h = harness([["errors", "a"]]);
    h.git.branch = "gg/fix-all-x";
    h.git.head = "base0";
    await saveFixAllJournal(
      fixAllJournalPath(stateDir, ROOT),
      pausedJournal([{ label: "test", command: "pnpm test", language: "typescript" }]),
    );
    h.deps.checks.resolve = async () => {
      throw new Error("resolved again");
    };
    await h.runner.resume({});
    await h.runner.settled();
    const done = h.log.filter((l) => l === "checks" || l.startsWith("commit"));
    expect(done[0]).toBe("checks");
    expect(h.git.commits).toHaveLength(1);
  });

  it("never commits a fix when the run has no checks", async () => {
    const h = harness([["errors", "a"]]);
    h.git.branch = "gg/fix-all-x";
    h.git.head = "base0";
    await saveFixAllJournal(fixAllJournalPath(stateDir, ROOT), pausedJournal([]));
    await h.runner.resume({});
    await h.runner.settled();
    // Nothing is covered, so nothing is fixed: no prompt, no commit, the finding left for you.
    const s = await h.runner.state();
    expect(h.log.some((l) => l.startsWith("prompt"))).toBe(false);
    expect(h.git.commits).toEqual([]);
    expect(s.needsYou.map((f) => f.actionId)).toEqual(["errors:a"]);
  });
});

describe("FixAllRunner activity", () => {
  it("says what it's doing at each part, with a start time, and nothing once it's over", async () => {
    const h = harness([["unused", "a"]]);
    const s = await run(h);
    // Consecutive repeats collapsed: each broadcast of the same part.
    const labels = h.states
      .map((x) => x.activity?.label)
      .filter((l): l is string => !!l)
      .filter((l, i, all) => l !== all[i - 1]);
    expect(labels).toEqual([
      "re-reading the map",
      "running your checks",
      "check 1 of 1 · pnpm test",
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
  it("goes back to idle when stopped during the first checks, with nothing committed", async () => {
    const h = harness([["unused", "a"]]);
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
    expect(h.owners.size).toBe(0);
    expect(h.isClaimed()).toBe(false);
  });
});

describe("FixAllRunner in its own worktree", () => {
  it("starts from any session without touching the project's folder", async () => {
    const h = harness([["unused", "a"]]);
    const s = await run(h);
    expect(s.status).toBe("done");
    expect(h.git.created).toBe(1);
    // Every git and check call after the launch was in the run's folder.
    expect(h.touched.filter((t) => !t.endsWith(WT))).toEqual([]);
    expect(h.launched).toHaveLength(1);
    expect(h.log).toContain(`live ${ROOT} true`);
  });

  it("sets the folder up before the baseline; a failed root setup stops with the reason", async () => {
    const h = harness([["unused", "a"]]);
    h.deps.checks.setup = async () => [
      { label: "setup", command: "pnpm install", language: "typescript" },
    ];
    const seen: string[] = [];
    const base = h.deps.checks.run;
    h.deps.checks.run = async (root, c, signal, onCommand) => {
      if (c[0]?.label === "setup") {
        seen.push(`setup ${c[0].command}`);
        return fail("ERR_PNPM_OUTDATED_LOCKFILE");
      }
      seen.push("checks");
      return base(root, c, signal, onCommand);
    };
    const s = await run(h);
    expect(seen).toEqual(["setup pnpm install"]);
    expect(s.status).toBe("stopped");
    expect(s.reason).toMatch(/Setting up the run's folder failed[\s\S]*OUTDATED_LOCKFILE/);
    expect(h.states.some((x) => x.activity?.label === "setting up · pnpm install")).toBe(true);
  });

  it("leaves out a subproject whose setup failed, without running its checks", async () => {
    const h = harness([["errors", "a"]]);
    h.deps.checks.resolve = async () => [
      { label: "test", command: "pnpm test", language: "typescript" },
      { label: "test", command: "npm test", language: "typescript", dir: "app" },
    ];
    h.deps.checks.setup = async () => [
      { label: "setup", command: "pnpm install", language: "typescript" },
      { label: "setup", command: "npm ci", language: "typescript", dir: "app" },
    ];
    const ran: string[] = [];
    h.deps.checks.run = async (_root, c) => {
      ran.push(c.map((x) => x.command).join("+"));
      return c.some((x) => x.dir) ? fail("npm ci failed") : ok;
    };
    const s = await run(h);
    expect(ran.slice(0, 3)).toEqual(["pnpm install", "npm ci", "pnpm test"]);
    expect(ran).not.toContain("npm test");
    expect(s.status).toBe("done");
    expect(s.unchecked).toMatch(/`npm test \(in app\)` already fails before any fix/);
  });

  it("is resumed in its folder after its session closed, from any session of the repo", async () => {
    const h = harness([
      ["errors", "a"],
      ["errors", "b"],
    ]);
    let n = 0;
    h.setAgent(async () => {
      h.git.dirty.push("src/x.ts");
      for (const id of h.acted()) h.findings.delete(id);
      if (++n === 1) void h.runner.pause();
      return { reply: "", error: null, planSubmitted: false };
    });
    const paused = await run(h);
    expect(paused.status).toBe("paused");
    // The session holding it closed (swept, or the app restarted): nobody owns it now.
    h.owners.clear();
    const fresh = h.make(ROOT, `${ROOT}/mine.jsonl`);
    expect((await fresh.state()).status).toBe("paused");
    await fresh.resume({});
    await h.runner.settled();
    expect(h.log.filter((l) => l.startsWith("launch"))).toEqual(["launch start", "launch resume"]);
    expect(h.launched).toHaveLength(2);
    const end = await h.runner.state();
    expect(end.status).toBe("done");
    expect(end.worktree).toBe(WT);
    expect(h.touched.filter((t) => !t.endsWith(WT))).toEqual([]);
  });

  it("is resumed in its folder after the app restarted mid-run", async () => {
    const h = harness([["errors", "a"]]);
    h.git.branch = "gg/fix-all-x";
    await saveFixAllJournal(fixAllJournalPath(stateDir, ROOT), {
      version: 1,
      status: "running",
      step: "fixing",
      reason: null,
      root: WT,
      branch: "gg/fix-all-x",
      base: "base0",
      checkpoint: "base0",
      commits: [],
      startCount: 1,
      steps: 1,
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
      checks: [{ label: "test", command: "pnpm test", language: "typescript" }],
      startedAt: "2026-12-02T09:00:00.000Z",
      updatedAt: "2026-12-02T09:00:00.000Z",
    });
    const s = await h.runner.state();
    expect(s).toMatchObject({ status: "interrupted", worktree: WT, sessionPath: null });
    await h.runner.resume({});
    await h.runner.settled();
    expect(h.log).toContain("launch resume");
    expect(h.git.rollbacks).toEqual(["base0"]);
    expect((await h.runner.state()).status).toBe("done");
  });

  it("stops with the reason when the run's folder fails its first check, and frees its session", async () => {
    const offBranch = harness([["errors", "a"]]);
    offBranch.deps.git.preflight = async () => {
      throw new FixAllGuardError("The run's folder is on main, not the run's branch gg/fix-all-x.");
    };
    const s = await run(offBranch);
    expect(s).toMatchObject({ status: "stopped", branch: null, worktree: WT });
    expect(s.reason).toMatch(/not the run's branch/);
    expect(offBranch.log.filter((l) => l === "checks" || l.startsWith("setup"))).toEqual([]);
    expect(offBranch.isClaimed()).toBe(false);
    // Nothing started there, so there's nothing to hand back for removal.
    await offBranch.runner.stop();
    expect(offBranch.discarded).toEqual([]);
    expect(offBranch.owners.size).toBe(0);

    const unmapped = harness([["errors", "a"]]);
    const fresh = unmapped.deps.map.refresh;
    let reads = 0;
    unmapped.deps.map.refresh = async () => {
      const snap = await fresh();
      // Ready in the project's folder (Start), not yet in the run's.
      return ++reads === 1 ? snap : { ...snap, state: "none" };
    };
    const t = await run(unmapped);
    expect(t).toMatchObject({ status: "stopped", branch: null });
    expect(t.reason).toBe("The map isn't ready in the run's folder, so nothing started.");
    expect(unmapped.log.filter((l) => l === "checks")).toEqual([]);
    await unmapped.runner.stop();
    expect(unmapped.discarded).toEqual([`${WT} gg/fix-all-x base0`]);
  });

  it("points Open at each fix's fresh conversation as it starts", async () => {
    const h = harness([
      ["unused", "a"],
      ["errors", "b"],
    ]);
    const begin = h.deps.session.begin;
    let n = 0;
    h.deps.session.begin = async (header) => {
      await begin(header);
      h.conversations.set(WT, `${WT}/fix-${++n}.jsonl`);
    };
    const seen: string[] = [];
    h.setAgent(async () => {
      seen.push(h.states[h.states.length - 1]?.sessionPath ?? "none");
      h.git.dirty.push("src/changed.ts");
      for (const id of h.acted()) h.findings.delete(id);
      return { reply: "", error: null, planSubmitted: false };
    });
    const end = await run(h);
    // Broadcast before the agent starts on each fix.
    expect(seen).toEqual([`${WT}/fix-1.jsonl`, `${WT}/fix-2.jsonl`]);
    expect(end.sessionPath).toBe(`${WT}/fix-2.jsonl`);
  });

  it("hands back the folder of a run that ends with nothing committed, and keeps one with fixes", async () => {
    // Its first checks fail: dismissed, the folder goes.
    const failed = harness([["errors", "a"]]);
    failed.checkResults.push(fail("broken build"));
    await run(failed);
    expect(failed.discarded).toEqual([]);
    await failed.runner.stop();
    expect(failed.discarded).toEqual([`${WT} gg/fix-all-x base0`]);

    // Cancelled while setting up.
    const cancelled = harness([["errors", "a"]]);
    const gate = deferred<void>();
    cancelled.deps.checks.run = async (_root, _c, signal) => {
      await gate.promise;
      return signal.aborted ? { ...fail(""), aborted: true } : ok;
    };
    await cancelled.runner.start();
    await cancelled.runner.stop();
    gate.resolve();
    await cancelled.runner.settled();
    expect(cancelled.discarded).toEqual([`${WT} gg/fix-all-x base0`]);

    // Every fix failed, then stopped while paused: nothing on the branch.
    const nothing = harness([["errors", "a"]]);
    nothing.setAgent(async () => ({ reply: "", error: "provider down", planSubmitted: false }));
    expect((await run(nothing)).status).toBe("paused");
    await nothing.runner.stop();
    expect(nothing.discarded).toEqual([`${WT} gg/fix-all-x base0`]);

    // A fix committed: stopped or finished and dismissed, the folder stays for review.
    const fixed = harness([["errors", "a"]]);
    expect((await run(fixed)).status).toBe("done");
    await fixed.runner.stop();
    expect(fixed.discarded).toEqual([]);
  });

  it("refuses a second start from another session of the repo while one runs", async () => {
    const h = harness([["errors", "a"]]);
    const gate = deferred<void>();
    h.setAgent(async () => {
      await gate.promise;
      h.git.dirty.push("src/a.ts");
      for (const id of h.acted()) h.findings.delete(id);
      return { reply: "", error: null, planSubmitted: false };
    });
    await h.runner.start();
    await until(() => h.log.some((l) => l.startsWith("prompt")));
    const other = h.make(ROOT, `${ROOT}/other.jsonl`);
    expect(await guardOf(other.start())).toBe("A Fix all run is already in progress.");
    gate.resolve();
    await h.runner.settled();
    expect(h.git.created).toBe(1);
  });
});

async function until(ok: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(ok()).toBe(true);
}

export type { FixAllRunner };

describe("FixAllRunner background agents", () => {
  it("waits for a fix's background agents before checking it", async () => {
    const h = harness([["errors", "a"]]);
    h.setAgent(async () => {
      h.git.dirty.push("src/a.ts");
      h.git.subAgents = 2;
      for (const id of h.acted()) h.findings.delete(id);
      return { reply: "Fixed.", error: null, planSubmitted: false };
    });
    const s = await run(h);
    expect(s.status).toBe("done");
    const settle = h.log.indexOf("settle 2");
    expect(settle).toBeGreaterThan(-1);
    expect(h.log.indexOf("checks", settle)).toBeGreaterThan(settle);
    expect(h.states.some((x) => x.activity?.label === "waiting for 2 background agents")).toBe(
      true,
    );
  });

  it("sets the fix aside when they're still working at the time limit", async () => {
    const h = harness([["errors", "a"]]);
    h.git.settleTimesOut = true;
    h.setAgent(async () => {
      h.git.dirty.push("src/a.ts");
      h.git.subAgents = 1;
      return { reply: "Fixed.", error: null, planSubmitted: false };
    });
    const s = await run(h);
    expect(s.setAside[0]?.reason).toMatch(/background agents were still working/);
    expect(h.git.commits).toEqual([]);
    expect(h.git.rollbacks).toEqual(["base0"]);
  });
});

describe("FixAllRunner scoped checks", () => {
  const FULL = "pnpm test";
  const SCOPED = "pnpm --filter 'a' run test";
  function scopedHarness(n: number, failFullAfterFixes = false) {
    const kinds = Array.from(
      { length: n },
      (_, i) => ["errors", String.fromCharCode(97 + i)] as [FeatureMapKind, string],
    );
    const h = harness(kinds);
    const ran: string[] = [];
    h.deps.checks.scope = () => [{ label: "test", command: SCOPED, language: "typescript" }];
    h.deps.checks.run = async (_root, c, _signal, onCommand) => {
      c.forEach((cmd, i) => onCommand?.(i, cmd));
      const command = c.map((x) => x.command).join(",");
      ran.push(command);
      if (failFullAfterFixes && command === FULL && h.git.commits.length > 0) {
        return fail("cross-package break");
      }
      return ok;
    };
    return { h, ran };
  }

  it("checks each fix on what it touched, and the whole project every 10 fixes and at the end", async () => {
    const { h, ran } = scopedHarness(11);
    const s = await run(h);
    expect(s.status).toBe("done");
    expect(s.done).toHaveLength(11);
    // Baseline, then fixes 1–10 scoped, full, fix 11 scoped, full before finishing.
    expect(ran).toEqual([FULL, ...Array<string>(10).fill(SCOPED), FULL, SCOPED, FULL]);
    expect(h.states.some((x) => x.activity?.label === `full check 1 of 1 · ${FULL}`)).toBe(true);
  });

  it("pauses with the output when the full checks fail after scoped fixes passed", async () => {
    const { h } = scopedHarness(1, true);
    const s = await run(h);
    expect(s.status).toBe("paused");
    expect(s.reason).toMatch(
      /full checks fail after the last 1 fix \(`pnpm test`\)[\s\S]*cross-package break/,
    );
    // The fix itself stays committed: it passed its own checks.
    expect(h.git.commits).toEqual(["c1"]);
  });

  it("runs no extra full checks when it can't narrow them", async () => {
    const h = harness([
      ["errors", "a"],
      ["errors", "b"],
    ]);
    await run(h);
    expect(h.log.filter((l) => l === "checks")).toHaveLength(3);
  });
});

describe("FixAllRunner shared checkout", () => {
  it("is one run for every session on the checkout: live, controllable, and cleared when done", async () => {
    const h = harness([["errors", "a"]]);
    h.git.othersBusy = true;
    h.setAgent(async () => {
      h.git.dirty.push("src/a.ts");
      for (const id of h.acted()) h.findings.delete(id);
      return { reply: "", error: null, planSubmitted: false };
    });
    // Starts while another session merely sits on the checkout, then pauses when one works.
    h.git.othersBusy = false;
    await h.runner.start();
    h.git.othersBusy = true;
    await h.runner.settled();
    expect((await h.runner.state()).status).toBe("paused");
    expect(h.log).toContain("live /repo true");
    expect(new Set(h.roots)).toEqual(new Set(["/repo"]));

    // Another session's runner reads the same run from the journal.
    const other = createFixAllRunner({ ...h.deps, broadcast: () => {} });
    expect((await other.state()).status).toBe("paused");

    // It finishes from the first; the other sees nothing left, the first keeps its summary.
    h.git.othersBusy = false;
    await h.runner.resume({});
    await h.runner.settled();
    expect((await h.runner.state()).status).toBe("done");
    expect((await other.state()).status).toBe("idle");
    expect(fs.existsSync(fixAllJournalPath(stateDir, ROOT))).toBe(false);
    // Dismissing the summary lets the run (and its session) go.
    expect(h.log).not.toContain("live /repo false");
    await h.runner.stop();
    expect(h.log).toContain("live /repo false");
    expect(h.owners.size).toBe(0);
  });
});
