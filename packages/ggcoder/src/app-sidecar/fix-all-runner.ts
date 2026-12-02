import type {
  FeatureMapSnapshot,
  FixAllActivity,
  FixAllGroup,
  FixAllPreview,
  FixAllSetAside,
  FixAllState,
  FixAllStep,
} from "@kenkaiiii/gg-protocol";
import {
  collectFixFindings,
  fixCommitMessage,
  fixGroupPrompt,
  fixPhaseCounts,
  fixRetryPrompt,
  fixStepCap,
  nextFixGroup,
  parseSetAside,
  planFixQueue,
  toFixAllGroup,
  toFixFinding,
  type FixGroup,
} from "@kenkaiiii/gg-engine/internal/core/feature-map-fix-plan.js";
import type { VerifyCommand } from "@kenkaiiii/gg-engine/internal/core/verify-commands.js";
import type { CheckResult } from "./fix-all-checks.js";
import { FixAllGuardError, type Preflight, type RollbackRequest } from "./fix-all-git.js";
import {
  fixAllJournalPath,
  markJournalLive,
  type FixAllJournal,
  type LoadedJournal,
} from "./fix-all-journal.js";

// Fix all: the app, not the agent, owns the order, the checks, the commits and the rollbacks.
// Each step is one group of findings in a fresh session; the queue is re-planned from a fresh map
// after every step. Everything outside is injected so the loop can be tested without a model.

const NEXT_SHOWN = 8;
/** Group failures in a row before the run pauses (a broken provider or toolchain). */
export const FAIL_STREAK_PAUSE = 3;
/** Passing fixes that left a finding flagged before it's set aside. */
const STILL_FLAGGED_TRIES = 2;

export interface FixAllPromptResult {
  /** The agent's last reply. */
  readonly reply: string;
  /** The run failed (a provider error), in plain words. */
  readonly error: string | null;
  /** The agent submitted a plan instead of fixing (the plan is already cleared). */
  readonly planSubmitted: boolean;
}

export interface FixAllRunnerDeps {
  readonly cwd: string;
  /** `~/.gg/feature-maps`. */
  readonly stateDir: string;
  readonly map: {
    snapshot(): Promise<FeatureMapSnapshot>;
    refresh(): Promise<FeatureMapSnapshot>;
    act(featureId: string, actionId: string): Promise<boolean>;
  };
  readonly session: {
    /** A fresh session with the step's header row. */
    begin(header: string): Promise<void>;
    prompt(text: string, label: string): Promise<FixAllPromptResult>;
    /** Stop the agent's run (not called when the stop came from the global Stop). */
    abort(): void;
  };
  readonly git: {
    /** The checkout root, or null outside Git. */
    root(dir: string): Promise<string | null>;
    preflight(dir: string, opts?: { allowDirty?: boolean }): Promise<Preflight>;
    proposeBranch(dir: string, now: Date): Promise<string>;
    createBranch(dir: string, now: Date): Promise<{ branch: string; base: string }>;
    currentBranch(dir: string): Promise<string | null>;
    head(dir: string): Promise<string | null>;
    isAncestor(dir: string, commit: string): Promise<boolean>;
    changedPaths(dir: string): Promise<string[]>;
    filesToDiscard(dir: string, checkpoint: string): Promise<string[]>;
    commit(dir: string, branch: string, message: string): Promise<string | null>;
    rollback(req: RollbackRequest): Promise<string[]>;
  };
  /** A commit message for the uncommitted changes a start commits first (never throws). */
  readonly pendingMessage: (root: string) => Promise<string>;
  readonly checks: {
    resolve(root: string): VerifyCommand[];
    run(
      root: string,
      commands: readonly VerifyCommand[],
      signal: AbortSignal,
      onCommand?: (index: number, command: VerifyCommand) => void,
    ): Promise<CheckResult>;
  };
  /** Why the window can't start a run now (agent running, task sweep, autopilot, Goal), or null. */
  readonly busyReason: () => string | null;
  /** Other windows on this checkout, and whether any is working. */
  readonly othersOnCheckout: (root: string) => Promise<{ count: number; busy: boolean }>;
  /** Hold the window's run claim for the whole run; false when something else holds it. */
  readonly claim: () => boolean;
  readonly release: () => void;
  readonly broadcast: (state: FixAllState) => void;
  readonly onBranch: (branch: string, root: string) => void;
  readonly journal: {
    load(file: string): Promise<LoadedJournal | null>;
    save(file: string, journal: FixAllJournal): Promise<void>;
    remove(file: string): Promise<void>;
  };
  readonly log: (level: "INFO" | "WARN", message: string, data?: Record<string, string>) => void;
  readonly now?: () => Date;
}

export interface FixAllRunner {
  state(): Promise<FixAllState>;
  /** Fast guards, then the run continues in the background. Throws FixAllGuardError. */
  start(): Promise<FixAllState>;
  pause(): Promise<FixAllState>;
  resume(opts: { confirmRestructure?: boolean }): Promise<FixAllState>;
  /** `fromCancel`: the global Stop, which already aborted the agent. On a finished run: dismiss. */
  stop(fromCancel?: boolean): Promise<FixAllState>;
  /** A run is working (not paused or waiting): questions get the unattended deadline. */
  active(): boolean;
  /** Resolves once the background loop settles (tests). */
  settled(): Promise<void>;
}

const IDLE: FixAllState = {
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
  preview: null,
};

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

const short = (sha: string): string => sha.slice(0, 7);
const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** What each step is doing, until a finer part (a check command) says more. */
const STEP_ACTIVITY: Readonly<Record<FixAllStep, string>> = {
  fixing: "the agent is fixing it",
  checking: "running your checks",
  retrying: "the agent is fixing a failed check",
  committing: "committing the fix",
  "rolling-back": "undoing the unfinished fix",
  picking: "re-reading the map",
};

export function createFixAllRunner(deps: FixAllRunnerDeps): FixAllRunner {
  const now = deps.now ?? (() => new Date());
  let j: Mutable<FixAllJournal> | null = null;
  let file: string | null = null;
  let interrupted = false;
  let loaded = false;
  /** The run on this checkout belongs to another window's runner. */
  let foreign = false;
  let loop: Promise<void> | null = null;
  let starting = false;
  /** Baseline checks before the branch exists: shown as running, journal not yet written. */
  let baseline: {
    startedAt: string;
    reason: string | null;
    failed: boolean;
    step?: "checking" | "committing";
  } | null = null;
  let pauseRequested = false;
  let stopRequested = false;
  let checksAbort = new AbortController();
  let commands: VerifyCommand[] = [];
  /** The last group committed: the next fresh map says whether it's really gone. */
  let lastCommitted: FixGroup | null = null;

  async function ensureLoaded(): Promise<void> {
    if (loaded) return;
    loaded = true;
    const root = await deps.git.root(deps.cwd).catch(() => null);
    if (!root) return;
    file = fixAllJournalPath(deps.stateDir, root);
    const got = await deps.journal.load(file);
    if (!got) return;
    j = { ...got.journal };
    interrupted = got.interrupted;
    foreign = j.status === "running" && !got.interrupted;
  }

  /** The part in hand while running; shown only while the run is running. */
  let activity: FixAllActivity | null = null;
  const doing = (label: string, broadcast = true): void => {
    activity = { label, since: now().toISOString() };
    if (broadcast) deps.broadcast(toState());
  };
  /** Each check command as it starts: "check 2 of 3 · pnpm test". */
  const onCheck =
    (count: number) =>
    (index: number, command: VerifyCommand): void =>
      doing(`check ${index + 1} of ${count} · ${command.command}`);

  function toState(preview: FixAllState["preview"] = null): FixAllState {
    if (baseline && !j) {
      return {
        ...IDLE,
        status: baseline.failed ? "stopped" : "running",
        step: baseline.failed ? null : (baseline.step ?? "checking"),
        activity: baseline.failed ? null : activity,
        reason: baseline.reason,
        startedAt: baseline.startedAt,
        updatedAt: now().toISOString(),
      };
    }
    if (!j) return { ...IDLE, preview };
    const status: FixAllState["status"] = interrupted ? "interrupted" : j.status;
    const finished = j.done.length + j.setAside.length;
    const total = finished + (j.current ? 1 : 0) + j.queued;
    return {
      status,
      step: status === "running" ? j.step : null,
      activity: status === "running" ? activity : null,
      reason: pauseRequested && status === "running" ? "Pausing after this fix…" : j.reason,
      branch: j.branch,
      phase: j.current?.phase ?? j.next[0]?.phase ?? null,
      index: j.current ? finished + 1 : finished,
      total,
      current: j.current,
      done: j.done,
      setAside: j.setAside,
      needsYou: j.needsYou,
      next: j.next,
      discard: j.discard,
      startedAt: j.startedAt,
      updatedAt: j.updatedAt,
      preview: null,
    };
  }

  async function persist(): Promise<void> {
    if (j && file) {
      j.updatedAt = now().toISOString();
      try {
        await deps.journal.save(file, j);
      } catch (error) {
        deps.log("WARN", "fix-all: could not save the journal", { error: errText(error) });
      }
    }
    deps.broadcast(toState());
  }

  async function setStep(step: FixAllStep): Promise<void> {
    if (!j) return;
    j.step = step;
    doing(STEP_ACTIVITY[step], false);
    await persist();
  }

  async function preview(): Promise<FixAllState["preview"]> {
    const snap = await deps.map.snapshot();
    const plan = planFixQueue(snap);
    return {
      fixable: plan.groups.reduce((n, g) => n + g.findings.length, 0),
      phases: fixPhaseCounts(plan),
      needsYou: plan.needsYou,
      branch: await deps.git.proposeBranch(deps.cwd, now()),
      pending: await pendingChanges(),
    };
  }

  async function pendingChanges(): Promise<FixAllPreview["pending"]> {
    const [files, branch] = await Promise.all([
      deps.git.changedPaths(deps.cwd).catch(() => []),
      deps.git.currentBranch(deps.cwd).catch(() => null),
    ]);
    return files.length > 0 && branch ? { files: files.length, branch } : null;
  }

  // ── start ──────────────────────────────────────────────────

  async function start(): Promise<FixAllState> {
    if (starting || loop) throw new FixAllGuardError("A Fix all run is already in progress.");
    starting = true;
    try {
      await ensureLoaded();
      if (j && (j.status === "running" || j.status === "paused" || j.status === "gate")) {
        throw new FixAllGuardError(
          interrupted
            ? "A Fix all run was interrupted. Resume or stop it first."
            : "A Fix all run is already in progress.",
        );
      }
      const busy = deps.busyReason();
      if (busy) throw new FixAllGuardError(busy);
      const snap = await deps.map.snapshot();
      if (snap.state !== "ready") throw new FixAllGuardError("The map isn't ready yet.");
      const plan = planFixQueue(snap);
      if (plan.groups.length === 0) {
        throw new FixAllGuardError("Nothing on the map can be fixed unattended.");
      }
      const pre = await deps.git.preflight(deps.cwd, { allowDirty: true });
      const others = await deps.othersOnCheckout(pre.root);
      if (others.count > 0) {
        throw new FixAllGuardError(
          `${others.count === 1 ? "Another GG Coder window has" : `${others.count} other GG Coder windows have`} this checkout open${others.busy ? " and working" : ""}. Close ${others.count === 1 ? "it" : "them"} first, or open this project in its own worktree.`,
        );
      }
      commands = deps.checks.resolve(pre.root);
      if (!deps.claim()) throw new FixAllGuardError("The agent is busy. Try again when it's done.");
      // A finished run's record makes way for the new one.
      j = null;
      interrupted = false;
      foreign = false;
      file = fixAllJournalPath(deps.stateDir, pre.root);
      pauseRequested = false;
      stopRequested = false;
      checksAbort = new AbortController();
      baseline = { startedAt: now().toISOString(), reason: null, failed: false };
      const startCount = plan.groups.reduce((n, g) => n + g.findings.length, 0);
      loop = runBaselineThenLoop(pre, startCount).finally(() => {
        loop = null;
      });
      deps.broadcast(toState());
      return toState();
    } finally {
      starting = false;
    }
  }

  async function runBaselineThenLoop(pre: Preflight, startCount: number): Promise<void> {
    let claimed = true;
    // Stopped before the branch exists (the dialog's Cancel): nothing happened, so back to idle.
    const cancelled = (): void => {
      baseline = null;
      deps.broadcast(toState());
    };
    const giveUp = (reason: string): void => {
      baseline = { ...(baseline ?? { startedAt: now().toISOString() }), reason, failed: true };
      deps.broadcast(toState());
    };
    try {
      doing("running your checks");
      const r = await deps.checks.run(
        pre.root,
        commands,
        checksAbort.signal,
        onCheck(commands.length),
      );
      if (stopRequested || (!r.ok && r.aborted)) return cancelled();
      if (!r.ok) {
        return giveUp(
          `The project's checks fail before any fix (\`${r.command}\`), so every fix would be rolled back. Fix that first.\n\n${r.tail.split("\n").slice(-12).join("\n")}`,
        );
      }
      // Uncommitted work is committed on the current branch first, so no rollback can reach it.
      if (pre.dirty.length > 0) {
        const nowDirty = await deps.git.changedPaths(pre.root);
        const same =
          nowDirty.length === pre.dirty.length && nowDirty.every((f) => pre.dirty.includes(f));
        if (!same) {
          return giveUp(
            "Files changed while the checks ran, so nothing was committed. Try again once they settle.",
          );
        }
        if (stopRequested) return cancelled();
        baseline = {
          ...(baseline ?? { startedAt: now().toISOString() }),
          reason: null,
          failed: false,
          step: "committing",
        };
        doing("writing the commit message");
        const message = await deps.pendingMessage(pre.root);
        doing(
          `committing ${pre.dirty.length} ${pre.dirty.length === 1 ? "file" : "files"} on ${pre.branch}`,
        );
        try {
          const sha = await deps.git.commit(pre.root, pre.branch, message);
          deps.log("INFO", "fix-all: committed pending changes", {
            branch: pre.branch,
            commit: sha ?? "",
            files: String(pre.dirty.length),
          });
        } catch (error) {
          return giveUp(
            `Committing your changes on ${pre.branch} failed, so nothing started.\n\n${errText(error)}`,
          );
        }
      }
      // The tree must now be clean: the checks or the user may have changed it meanwhile.
      try {
        await deps.git.preflight(deps.cwd);
      } catch (error) {
        return giveUp(errText(error));
      }
      const made = await deps.git.createBranch(pre.root, now());
      deps.onBranch(made.branch, pre.root);
      const at = now().toISOString();
      j = {
        version: 1,
        status: "running",
        step: "picking",
        reason: null,
        root: pre.root,
        branch: made.branch,
        base: made.base,
        checkpoint: made.base,
        commits: [],
        startCount,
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
        queued: 0,
        discard: [],
        startedAt: baseline?.startedAt ?? at,
        updatedAt: at,
      };
      baseline = null;
      if (file) markJournalLive(file, true);
      await persist();
      claimed = false;
      await drive(true);
    } catch (error) {
      deps.log("WARN", "fix-all: start failed", { error: errText(error) });
      if (!j) giveUp(`Couldn't start: ${errText(error)}`);
    } finally {
      if (claimed) deps.release();
    }
  }

  // ── the loop ───────────────────────────────────────────────

  /** Runs steps until done, paused, gated or stopped. Holds the run claim throughout. */
  async function drive(alreadyClaimed: boolean): Promise<void> {
    if (!j || !file) return;
    if (!alreadyClaimed && !deps.claim()) {
      await pauseWith("The agent is busy. Resume when it's done.");
      return;
    }
    markJournalLive(file, true);
    try {
      await steps();
    } catch (error) {
      deps.log("WARN", "fix-all: run failed", { error: errText(error) });
      if (j && j.status === "running") await pauseWith(`Paused: ${errText(error)}`);
    } finally {
      deps.release();
      if (file && j?.status !== "running") markJournalLive(file, false);
    }
  }

  async function steps(): Promise<void> {
    for (;;) {
      if (!j) return;
      if (stopRequested) return finish("stopped", "Stopped.");
      if (pauseRequested) {
        pauseRequested = false;
        return pauseWith("Paused.");
      }
      await setStep("picking");
      const snap = await deps.map.refresh();
      const settled = new Set(j.settled);
      noteStillFlagged(snap, settled);
      const plan = planFixQueue(snap, settled);
      j.needsYou = plan.needsYou.map(toFixFinding);
      j.next = plan.groups.slice(0, NEXT_SHOWN).map(toFixAllGroup);
      j.queued = plan.groups.length;
      if (j.steps >= fixStepCap(j.startCount)) {
        return finish("done", "Reached the step limit for this run.");
      }
      const next = nextFixGroup(snap, settled, j.restructureConfirmed);
      if (next.kind === "done") return finish("done", null);
      if (next.kind === "gate") {
        j.status = "gate";
        j.step = null;
        j.reason =
          "Restructuring is next: bigger changes (splitting files, simplifying functions). Continue when you're ready.";
        return persist();
      }
      // Guards before touching anything: still our branch, still our checkout.
      const guard = await stepGuard();
      if (guard) return pauseWith(guard);
      j.next = plan.groups.slice(1, NEXT_SHOWN + 1).map(toFixAllGroup);
      j.queued = plan.groups.length - 1;
      j.steps++;
      const outcome = await runStep(next.group);
      if (outcome === "halt") return;
      if (j.failStreak >= FAIL_STREAK_PAUSE) {
        return pauseWith(
          "Several fixes failed in a row, so the run paused. Check the provider and the project's checks, then resume.",
        );
      }
    }
  }

  function noteStillFlagged(snap: FeatureMapSnapshot, settled: Set<string>): void {
    const group = lastCommitted;
    lastCommitted = null;
    if (!group || !j) return;
    const flagged = new Set(collectFixFindings(snap).map((c) => c.actionId));
    for (const f of group.findings) {
      if (!flagged.has(f.actionId)) continue;
      const tries = (j.retried[f.actionId] ?? 0) + 1;
      j.retried = { ...j.retried, [f.actionId]: tries };
      if (tries >= STILL_FLAGGED_TRIES) {
        settled.add(f.actionId);
        j.settled = [...j.settled, f.actionId];
        j.setAside = [
          ...j.setAside,
          {
            group: {
              id: f.actionId,
              phase: group.phase,
              title: f.label,
              findings: [toFixFinding(f)],
            },
            reason: "The map still flags it after two passing fixes.",
          },
        ];
      }
    }
  }

  async function stepGuard(): Promise<string | null> {
    if (!j) return null;
    const branch = await deps.git.currentBranch(j.root);
    if (branch !== j.branch) {
      return `The checkout is on ${branch ?? "a detached HEAD"}, not the run's branch ${j.branch}. Switch back to resume; nothing was reset.`;
    }
    const others = await deps.othersOnCheckout(j.root);
    if (others.count > 0) {
      return "Another GG Coder window opened this checkout. Close it to resume; nothing was reset.";
    }
    return null;
  }

  type StepOutcome = "next" | "halt";

  async function runStep(group: FixGroup): Promise<StepOutcome> {
    if (!j) return "halt";
    j.current = toFixAllGroup(group);
    j.discard = [];
    j.step = "fixing";
    doing(STEP_ACTIVITY.fixing, false);
    await persist();
    const index = j.done.length + j.setAside.length + 1;
    const total = index + j.queued;
    await deps.session.begin(`Fix ${index} of ${total} · ${group.title}`);
    for (const f of group.findings) await deps.map.act(f.featureId, f.actionId);
    if (stopRequested) return rollbackAnd(() => finish("stopped", "Stopped."));

    let result = await deps.session.prompt(fixGroupPrompt(group), group.title);
    for (let attempt = 1; ; attempt++) {
      if (stopRequested) return rollbackAnd(() => finish("stopped", "Stopped."));
      if (result.planSubmitted) {
        return rollbackAnd(() =>
          setAside(group, "It wanted to write a plan first, so it needs you."),
        );
      }
      if (result.error) {
        j.failStreak++;
        return rollbackAnd(async () => {
          j!.reason = `The last fix stopped with an error: ${result.error}`;
        });
      }
      const aside = parseSetAside(result.reply);
      if (aside) return rollbackAnd(() => setAside(group, aside));

      await setStep("checking");
      let failure: { command: string; tail: string };
      const checked = await deps.checks.run(
        j.root,
        commands,
        checksAbort.signal,
        onCheck(commands.length),
      );
      if (stopRequested) return rollbackAnd(() => finish("stopped", "Stopped."));
      if (!checked.ok) failure = { command: checked.command, tail: checked.tail };
      else {
        const guard = await stepGuard();
        if (guard) {
          await pauseWith(guard);
          return "halt";
        }
        await setStep("committing");
        try {
          const sha = await deps.git.commit(j.root, j.branch, fixCommitMessage(group));
          if (!sha) return rollbackAnd(() => setAside(group, "The agent changed nothing."));
          j.commits = [...j.commits, sha];
          j.checkpoint = sha;
          j.done = [...j.done, { group: toFixAllGroup(group), commit: short(sha) }];
          j.current = null;
          j.failStreak = 0;
          j.reason = null;
          lastCommitted = group;
          await persist();
          return "next";
        } catch (error) {
          if (error instanceof FixAllGuardError) {
            await pauseWith(error.message);
            return "halt";
          }
          // A failing commit hook counts as a failing check.
          failure = { command: "git commit (hooks)", tail: errText(error) };
        }
      }
      if (attempt >= 2) {
        j.failStreak++;
        const f = failure;
        return rollbackAnd(() =>
          setAside(group, `The checks still failed after a retry (\`${f.command}\`).`),
        );
      }
      await setStep("retrying");
      result = await deps.session.prompt(
        fixRetryPrompt(failure.command, failure.tail),
        group.title,
      );
    }
  }

  async function setAside(group: FixAllGroup, reason: string): Promise<void> {
    if (!j) return;
    const ids = group.findings.map((f) => f.actionId);
    j.settled = [...j.settled, ...ids];
    j.setAside = [...j.setAside, { group: toFixAllGroup(group), reason } satisfies FixAllSetAside];
  }

  /** Roll the unfinished step back to the checkpoint, then `after`; a refused rollback pauses. */
  async function rollbackAnd(after: () => Promise<void> | void): Promise<StepOutcome> {
    if (!j) return "halt";
    const ok = await rollbackUnfinished();
    if (!ok) return "halt";
    await after();
    if (j.status !== "running") return "halt";
    j.current = null;
    await persist();
    return stopRequested ? "halt" : "next";
  }

  async function rollbackUnfinished(): Promise<boolean> {
    if (!j) return false;
    await setStep("rolling-back");
    const run = j;
    try {
      const files = await deps.git.rollback({
        dir: run.root,
        branch: run.branch,
        checkpoint: run.checkpoint,
        allowed: new Set([run.base, ...run.commits]),
        othersOnCheckout: async () => (await deps.othersOnCheckout(run.root)).count,
        onDiscard: async (list) => {
          run.discard = [...list];
          deps.log("INFO", "fix-all: rolling back", {
            checkpoint: short(run.checkpoint),
            files: list.join(", ").slice(0, 2_000),
          });
          await persist();
        },
      });
      run.discard = files;
      return true;
    } catch (error) {
      await pauseWith(
        error instanceof FixAllGuardError
          ? error.message
          : `Couldn't undo the last fix: ${errText(error)}`,
      );
      return false;
    }
  }

  async function pauseWith(reason: string): Promise<void> {
    if (!j) return;
    j.status = "paused";
    j.step = null;
    j.reason = reason;
    pauseRequested = false;
    await persist();
  }

  async function finish(status: "done" | "stopped", reason: string | null): Promise<void> {
    if (!j) return;
    j.status = status;
    j.step = null;
    j.reason = reason;
    j.current = null;
    if (status === "done") {
      j.next = [];
      j.queued = 0;
    }
    await persist();
  }

  // ── controls ───────────────────────────────────────────────

  function refuseForeign(): void {
    if (foreign) throw new FixAllGuardError("This run belongs to another GG Coder window.");
  }

  async function pause(): Promise<FixAllState> {
    await ensureLoaded();
    refuseForeign();
    if (!j || j.status !== "running" || !loop) throw new FixAllGuardError("No run is working.");
    pauseRequested = true;
    deps.broadcast(toState());
    return toState();
  }

  async function resume(opts: { confirmRestructure?: boolean }): Promise<FixAllState> {
    await ensureLoaded();
    refuseForeign();
    if (loop || starting) throw new FixAllGuardError("The run is already working.");
    if (!j || !file) throw new FixAllGuardError("There's no run to resume.");
    const status = interrupted ? "interrupted" : j.status;
    if (status !== "paused" && status !== "gate" && status !== "interrupted") {
      throw new FixAllGuardError("There's no run to resume.");
    }
    if (status === "gate" && !opts.confirmRestructure) {
      throw new FixAllGuardError("Confirm restructuring to continue.");
    }
    const busy = deps.busyReason();
    if (busy) throw new FixAllGuardError(busy);
    const guard = await stepGuard();
    if (guard) throw new FixAllGuardError(guard);
    const head = await deps.git.head(j.root);
    if (!head || !(await deps.git.isAncestor(j.root, j.checkpoint))) {
      throw new FixAllGuardError(
        "The run's last commit is no longer behind this branch's tip. Stop the run instead.",
      );
    }
    const unfinished = j.current !== null || status === "interrupted";
    if (!unfinished) {
      const changed = await deps.git.changedPaths(j.root);
      if (changed.length > 0) {
        throw new FixAllGuardError(
          `There are uncommitted changes (${changed.length} files). Commit or discard them, then resume.`,
        );
      }
      // Commits made on the branch while paused are kept: later rollbacks never go behind them.
      if (head !== j.checkpoint) {
        j.commits = [...j.commits, head];
        j.checkpoint = head;
      }
    }
    if (!deps.claim()) throw new FixAllGuardError("The agent is busy. Try again when it's done.");
    if (opts.confirmRestructure) j.restructureConfirmed = true;
    j.status = "running";
    j.reason = null;
    j.failStreak = 0;
    interrupted = false;
    pauseRequested = false;
    stopRequested = false;
    checksAbort = new AbortController();
    markJournalLive(file, true);
    loop = (async () => {
      if (unfinished) {
        if (!(await rollbackUnfinished())) {
          deps.release();
          markJournalLive(file, false);
          return;
        }
        j!.current = null;
        await persist();
      }
      await drive(true);
    })()
      .catch((error: unknown) =>
        deps.log("WARN", "fix-all: resume failed", { error: errText(error) }),
      )
      .finally(() => {
        loop = null;
      });
    await persist();
    return toState();
  }

  async function stop(fromCancel = false): Promise<FixAllState> {
    await ensureLoaded();
    if (baseline && !j) {
      if (baseline.failed) {
        if (fromCancel) return toState();
        baseline = null;
      } else {
        stopRequested = true;
        checksAbort.abort();
      }
      deps.broadcast(toState());
      return toState();
    }
    if (!j) {
      if (fromCancel) return toState();
      throw new FixAllGuardError("There's no run to stop.");
    }
    if (foreign) {
      if (fromCancel) return toState();
      refuseForeign();
    }
    if (loop) {
      stopRequested = true;
      checksAbort.abort();
      if (!fromCancel) deps.session.abort();
      deps.broadcast({ ...toState(), reason: "Stopping…" });
      return toState();
    }
    if (fromCancel) return toState();
    if (j.status === "done" || j.status === "stopped") {
      // Dismiss a finished run.
      if (file) await deps.journal.remove(file).catch(() => {});
      j = null;
      interrupted = false;
      baseline = null;
      deps.broadcast(toState());
      return toState();
    }
    // Paused, waiting or interrupted: end it, leaving the branch as it is.
    interrupted = false;
    await finish("stopped", "Stopped. The branch is left as it was.");
    if (file) markJournalLive(file, false);
    return toState();
  }

  return {
    async state() {
      await ensureLoaded();
      if (!j && !baseline) return toState(await preview().catch(() => null));
      if (interrupted && j && j.discard.length === 0) {
        j.discard = await deps.git.filesToDiscard(j.root, j.checkpoint).catch(() => []);
      }
      return toState();
    },
    start,
    pause,
    resume,
    stop,
    active: () => loop !== null && !pauseRequested,
    settled: async () => {
      while (loop) await loop;
    },
  };
}
