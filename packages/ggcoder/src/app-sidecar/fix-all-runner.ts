import type {
  FeatureMapSnapshot,
  FixAllActivity,
  FixAllFinding,
  FixAllGroup,
  FixAllSetAside,
  FixAllState,
  FixAllStep,
} from "@kenkaiiii/gg-protocol";
import {
  collectFixFindings,
  FIX_PHASE,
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
import {
  checkLabel,
  fixChecksCover,
  uncheckedKinds,
  type CheckResult,
  type FixCheck,
} from "./fix-all-checks.js";
import { FixAllGuardError, type Preflight, type RollbackRequest } from "./fix-all-git.js";
import {
  fixAllJournalPath,
  markJournalLive,
  type FixAllJournal,
  type LoadedJournal,
} from "./fix-all-journal.js";

// Fix all: the app, not the agent, owns the order, the checks, the commits and the rollbacks.
// A run works in a worktree of its own, driven by a background session there: Start in any session
// of the repository launches it (`deps.launch`), and that session's runner sets the folder up, runs
// the baseline checks and the loop. Each step is one group of findings in a fresh conversation; the
// queue is re-planned from a fresh map after every step. Everything outside is injected so the loop
// can be tested without a model.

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

/** A run's folder and branch, and the commit it started at: what an ended run with no fixes leaves. */
export interface FixAllRunFolder {
  readonly root: string;
  readonly branch: string;
  readonly head: string;
}

/** What the daemon does to run a run in its own folder: a background session there takes it. */
export type FixAllLaunchRequest =
  | {
      readonly kind: "start";
      /** The checkout Start was pressed in: the branch starts from its HEAD. */
      readonly from: string;
      readonly key: string;
      readonly startCount: number;
    }
  | {
      readonly kind: "resume";
      /** The run's folder. */
      readonly root: string;
      readonly key: string;
      readonly confirmRestructure?: boolean;
    };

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
    /** Stop the agent's run and its background agents (not called on the global Stop). */
    abort(): void;
    /**
     * Wait for background agents the fix started; `onWait` hears how many still work. False when
     * they were still working at the deadline (they're interrupted then).
     */
    settle(signal: AbortSignal, onWait: (working: number) => void): Promise<boolean>;
  };
  /** This session's current conversation file: the one to open to watch the run. */
  readonly sessionPath?: () => string | null;
  readonly git: {
    /** The checkout root, or null outside Git. */
    root(dir: string): Promise<string | null>;
    /** The repository's main folder, the same from every worktree: what a run is keyed by. */
    repoKey(dir: string): Promise<string | null>;
    preflight(dir: string, opts?: { branch?: string }): Promise<Preflight>;
    proposeBranch(dir: string, now: Date): Promise<string>;
    currentBranch(dir: string): Promise<string | null>;
    head(dir: string): Promise<string | null>;
    isAncestor(dir: string, commit: string): Promise<boolean>;
    changedPaths(dir: string): Promise<string[]>;
    filesToDiscard(dir: string, checkpoint: string): Promise<string[]>;
    commit(dir: string, branch: string, message: string): Promise<string | null>;
    rollback(req: RollbackRequest): Promise<string[]>;
  };
  readonly checks: {
    resolve(root: string): Promise<FixCheck[]>;
    /** What a fresh folder runs before its first checks (installs), each like a check. */
    setup(root: string, checks: readonly FixCheck[]): Promise<FixCheck[]>;
    /** A folder's build (its `build` script), for checks that need its output; null without one. */
    build(root: string, dir?: string): FixCheck | null;
    /** The checks for one fix, given the files it changed (the full set when it can't narrow). */
    scope(root: string, commands: readonly FixCheck[], changed: readonly string[]): FixCheck[];
    run(
      root: string,
      commands: readonly FixCheck[],
      signal: AbortSignal,
      onCommand?: (index: number, command: FixCheck) => void,
    ): Promise<CheckResult>;
  };
  /** Why the window can't start a run now (agent running, task sweep, autopilot, Goal), or null. */
  readonly busyReason: () => string | null;
  /** Other sessions on this checkout, and whether any is working (only that clashes with a run). */
  readonly othersOnCheckout: (root: string) => Promise<{ count: number; busy: boolean }>;
  /** Hold the window's run claim for the whole run; false when something else holds it. */
  readonly claim: () => boolean;
  readonly release: () => void;
  /** To every session of the repository (`key`), or this one's while it has none. */
  readonly broadcast: (state: FixAllState, key: string | null) => void;
  /** This runner took the repository's run (true), or let it go once it ended (false). */
  readonly onLive?: (key: string, live: boolean) => void;
  /** The run ended (stopped, dismissed or never started) without committing a fix: remove its folder. */
  readonly discardFolder?: (run: FixAllRunFolder) => void;
  /** Run it in its own folder: a background session there takes it; resolves to its runner. */
  readonly launch: (request: FixAllLaunchRequest) => Promise<FixAllRunner>;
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
  /** Fast guards, then launches the run in a folder of its own. Throws FixAllGuardError. */
  start(): Promise<FixAllState>;
  /** In the run's new folder, on its branch: set up, baseline checks, then the loop. */
  beginInWorktree(opts: { branch: string; startCount: number }): Promise<FixAllState>;
  pause(): Promise<FixAllState>;
  resume(opts: { confirmRestructure?: boolean }): Promise<FixAllState>;
  /** `fromCancel`: the global Stop, which already aborted the agent. On a finished run: dismiss. */
  stop(fromCancel?: boolean): Promise<FixAllState>;
  /** A run is working (not paused or waiting): questions get the unattended deadline. */
  active(): boolean;
  /** Its loop is running: typed messages in sessions on its folder are held. */
  working(): boolean;
  /** This runner owns the repository's run until it ends or is dismissed (keeps its session). */
  owns(): boolean;
  /** The run's folder while this runner owns it. */
  folder(): string | null;
  /** The repository key, once known. */
  key(): string | null;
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

/** The reason while a pause takes effect; the app keys its "Pausing…" off it. */
export const PAUSING = "Pausing…";
const PAUSED_MID_FIX = "Paused. The unfinished fix was undone; it runs again when you resume.";

/** How long a fix's background agents may keep working before its checks run without them. */
export const FIX_ALL_SETTLE_MS = 10 * 60_000;

/** A typed prompt or `!` command while a run works the checkout: it would land in the fixes. */
export const FIX_ALL_HOLDS_CHAT =
  "Fix all is working in this folder, so a message or command now would get mixed into its fixes. Pause it first.";

/** The Fix all run of each repository, shared by every session of it on any checkout (daemon-wide). */
export interface FixAllCheckout {
  /** The runner that owns the repository's run (keyed by its main folder), or null. */
  live(key: string): FixAllRunner | null;
  setLive(key: string, runner: FixAllRunner, live: boolean): void;
  /** A folder's checkout root (cached). */
  rootOf(dir: string): Promise<string | null>;
  /** A folder's repository key: its main folder (cached). */
  keyOf(dir: string): Promise<string | null>;
  /** To every session of the repository `key`, in order. */
  broadcast(key: string, type: string, data: unknown): void;
}

/**
 * Why a typed message or `!` command in a session on `dir` is held, or null: only while the
 * repository's run is working, and only on the run's own folder (the project's folder and other
 * worktrees stay free).
 */
export async function fixAllHoldsAt(checkout: FixAllCheckout, dir: string): Promise<string | null> {
  const key = await checkout.keyOf(dir);
  const run = key ? checkout.live(key) : null;
  if (!run?.working()) return null;
  const root = await checkout.rootOf(dir);
  return root && root === run.folder() ? FIX_ALL_HOLDS_CHAT : null;
}

/** Fixes are checked scoped to what they touched; the full checks run after this many. */
export const FULL_CHECKS_EVERY = 10;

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
  /** The repository's key, once known: where the run's state goes out to. */
  let runKey: string | null = null;
  const emit = (state: FixAllState): void => deps.broadcast(state, runKey);
  /** The run belongs to another session's runner. */
  let foreign = false;
  let loop: Promise<void> | null = null;
  let starting = false;
  /** This runner took the repository's run; it keeps it until the run ends or is dismissed. */
  let owner = false;
  /** The run's folder while setting up, before the journal exists. */
  let setupRoot: string | null = null;
  /** Where this runner's run started, once its folder passed the first preflight. */
  let runStart: FixAllRunFolder | null = null;
  /** Setup and baseline checks before the journal exists: shown as running. */
  let baseline: {
    startedAt: string;
    reason: string | null;
    failed: boolean;
  } | null = null;
  let pauseRequested = false;
  let stopRequested = false;
  let checksAbort = new AbortController();
  let commands: FixCheck[] = [];
  /** Only findings the run's checks reach are fixed unattended. */
  const checkedBy =
    (checks: readonly FixCheck[]) =>
    (f: FixAllFinding): boolean =>
      fixChecksCover(checks, f.files);
  /** The last group committed: the next fresh map says whether it's really gone. */
  let lastCommitted: FixGroup | null = null;

  /**
   * The journal is the truth whenever this runner isn't the one working: another session on the
   * checkout may have paused, resumed or stopped the run since. A finished run's summary lives only
   * in the runner that ran it (its journal is gone); a stopped one leaves nothing.
   */
  async function ensureLoaded(): Promise<void> {
    if (loop || starting) return;
    if (!file) {
      const key = await deps.git.repoKey(deps.cwd).catch(() => null);
      if (!key) return;
      runKey = key;
      file = fixAllJournalPath(deps.stateDir, key);
    }
    await journalWrites;
    const got = await deps.journal.load(file);
    const status = got?.journal.status;
    if (!got || status === "stopped" || status === "done") {
      if (got) await removeJournal(file);
      if (j && j.status !== "done") {
        j = null;
        interrupted = false;
        foreign = false;
      }
      return;
    }
    j = { ...got.journal };
    interrupted = got.interrupted;
    foreign = j.status === "running" && !got.interrupted;
  }

  /** The part in hand while running; shown only while the run is running. */
  let activity: FixAllActivity | null = null;
  const doing = (label: string, broadcast = true): void => {
    activity = { label, since: now().toISOString() };
    if (broadcast) emit(toState());
  };
  /** Each check command as it starts: "check 2 of 3 · pnpm test". */
  const onCheck =
    (count: number) =>
    (index: number, command: FixCheck): void =>
      doing(`check ${index + 1} of ${count} · ${checkLabel(command)}`);

  /** Only the runner driving the run knows its conversation. */
  const watch = (): string | null => (owner ? (deps.sessionPath?.() ?? null) : null);

  /** The run's folder when it holds no fix (its branch never moved past where it started). */
  const emptyRun = (): FixAllRunFolder | null =>
    j
      ? j.commits.length === 0
        ? { root: j.root, branch: j.branch, head: j.base }
        : null
      : runStart;

  /** Let the repository's run go: it ended, was dismissed, or never started. */
  function disown(empty: FixAllRunFolder | null): void {
    if (owner && runKey) deps.onLive?.(runKey, false);
    owner = false;
    runStart = null;
    // Nothing to review on its branch: its worktree and branch go too, so they don't pile up.
    if (empty) deps.discardFolder?.(empty);
  }

  function toState(preview: FixAllState["preview"] = null): FixAllState {
    if (baseline && !j) {
      return {
        ...IDLE,
        status: baseline.failed ? "stopped" : "running",
        step: baseline.failed ? null : "checking",
        activity: baseline.failed ? null : activity,
        reason: baseline.reason,
        worktree: setupRoot,
        sessionPath: watch(),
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
      reason: pauseRequested && status === "running" ? PAUSING : j.reason,
      branch: j.branch,
      worktree: j.root,
      sessionPath: watch(),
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
      unchecked: j.unchecked ?? null,
    };
  }

  // One journal write at a time, in call order: a slow save (Windows renames retry) must never
  // land after a later save or the removal, leaving a finished run's file saying "running".
  let journalWrites: Promise<void> = Promise.resolve();
  const queueJournal = (write: () => Promise<void>): Promise<void> =>
    (journalWrites = journalWrites.then(write));
  const removeJournal = (at: string): Promise<void> =>
    queueJournal(() => deps.journal.remove(at).catch(() => {}));

  async function persist(): Promise<void> {
    if (j && file) {
      j.updatedAt = now().toISOString();
      const at = file;
      const snapshot = structuredClone(j);
      await queueJournal(async () => {
        try {
          await deps.journal.save(at, snapshot);
        } catch (error) {
          deps.log("WARN", "fix-all: could not save the journal", { error: errText(error) });
        }
      });
    }
    emit(toState());
  }

  async function setStep(step: FixAllStep): Promise<void> {
    if (!j) return;
    j.step = step;
    doing(STEP_ACTIVITY[step], false);
    await persist();
  }

  async function preview(): Promise<FixAllState["preview"]> {
    const snap = await deps.map.snapshot();
    const root = await deps.git.root(deps.cwd).catch(() => null);
    const checks = root ? await deps.checks.resolve(root).catch(() => null) : null;
    const plan = planFixQueue(snap, new Set(), checks ? checkedBy(checks) : undefined);
    return {
      fixable: plan.groups.reduce((n, g) => n + g.findings.length, 0),
      phases: fixPhaseCounts(plan),
      needsYou: plan.needsYou,
      branch: await deps.git.proposeBranch(deps.cwd, now()),
      unchecked: checks ? uncheckedNote(checks, snap, []) : null,
    };
  }

  /** Checks the run won't run, and the fixes no check reaches, in a sentence (null: neither). */
  function uncheckedNote(
    checks: readonly FixCheck[],
    snap: FeatureMapSnapshot,
    dropped: readonly string[],
  ): string | null {
    const parts: string[] = [];
    if (dropped.length > 0) {
      parts.push(
        `${dropped.map((d) => `\`${d}\``).join(", ")} already ${dropped.length === 1 ? "fails" : "fail"} before any fix, so ${dropped.length === 1 ? "it isn't" : "they aren't"} run.`,
      );
    }
    const left = collectFixFindings(snap).filter(
      (c) => FIX_PHASE[c.kind] !== "needs-you" && !fixChecksCover(checks, c.files),
    );
    if (left.length > 0) {
      const kinds = uncheckedKinds(
        checks,
        left.flatMap((c) => c.files),
      );
      const where = kinds && kinds !== "other" ? `${kinds} code` : "files";
      parts.push(
        `${left.length} ${left.length === 1 ? "fix is" : "fixes are"} in ${where} no check runs on, so ${left.length === 1 ? "it's" : "they're"} left for you.`,
      );
    }
    return parts.length > 0 ? parts.join(" ") : null;
  }

  // ── start ──────────────────────────────────────────────────

  /** Guards here, then the run goes to a background session in a new worktree of its own. */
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
      // The cached map only re-checks after agent work; commits made elsewhere since must count.
      const snap = await deps.map.refresh();
      if (snap.state !== "ready") throw new FixAllGuardError("The map isn't ready yet.");
      if (planFixQueue(snap).groups.length === 0) {
        throw new FixAllGuardError("Nothing on the map can be fixed unattended.");
      }
      const root = await deps.git.root(deps.cwd);
      if (!root) throw new FixAllGuardError("This folder isn't a Git repository.");
      const key = (await deps.git.repoKey(root)) ?? root;
      const checks = await deps.checks.resolve(root);
      const plan = planFixQueue(snap, new Set(), checkedBy(checks));
      if (plan.groups.length === 0) {
        throw new FixAllGuardError(
          "Nothing on the map can be fixed unattended: no check runs on the code its findings are in.",
        );
      }
      // A finished run's record makes way for the new one.
      j = null;
      interrupted = false;
      foreign = false;
      baseline = null;
      runKey = key;
      file = fixAllJournalPath(deps.stateDir, key);
      const startCount = plan.groups.reduce((n, g) => n + g.findings.length, 0);
      const runner = await deps.launch({ kind: "start", from: root, key, startCount });
      return await runner.state();
    } finally {
      starting = false;
    }
  }

  async function beginInWorktree(opts: {
    branch: string;
    startCount: number;
  }): Promise<FixAllState> {
    if (starting || loop) throw new FixAllGuardError("A Fix all run is already in progress.");
    starting = true;
    try {
      const key = await deps.git.repoKey(deps.cwd);
      if (!key) throw new FixAllGuardError("This folder isn't a Git repository.");
      runKey = key;
      file = fixAllJournalPath(deps.stateDir, key);
      if (!deps.claim()) throw new FixAllGuardError("The agent is busy. Try again when it's done.");
      j = null;
      interrupted = false;
      foreign = false;
      setupRoot = (await deps.git.root(deps.cwd).catch(() => null)) ?? deps.cwd;
      runStart = null;
      pauseRequested = false;
      stopRequested = false;
      checksAbort = new AbortController();
      baseline = { startedAt: now().toISOString(), reason: null, failed: false };
      owner = true;
      deps.onLive?.(key, true);
      loop = setUpThenLoop(opts).finally(async () => {
        loop = null;
        await clearIfStopped();
      });
      emit(toState());
      return toState();
    } finally {
      starting = false;
    }
  }

  async function setUpThenLoop(opts: { branch: string; startCount: number }): Promise<void> {
    let claimed = true;
    // Stopped before any fix (the dialog's Cancel): nothing happened, so back to idle.
    const cancelled = (): void => {
      baseline = null;
      emit(toState());
      disown(emptyRun());
    };
    const giveUp = (reason: string): void => {
      baseline = { ...(baseline ?? { startedAt: now().toISOString() }), reason, failed: true };
      emit(toState());
    };
    const tail = (text: string): string => text.split("\n").slice(-12).join("\n");
    try {
      let pre: Preflight;
      try {
        pre = await deps.git.preflight(deps.cwd, { branch: opts.branch });
      } catch (error) {
        return giveUp(errText(error));
      }
      setupRoot = pre.root;
      runStart = { root: pre.root, branch: opts.branch, head: pre.head };
      doing(STEP_ACTIVITY.picking);
      const snap = await deps.map.refresh();
      if (stopRequested) return cancelled();
      if (snap.state !== "ready") {
        return giveUp("The map isn't ready in the run's folder, so nothing started.");
      }
      commands = await deps.checks.resolve(pre.root);
      // A fresh folder has nothing installed: its setup runs first, like a check.
      const unready = new Set<string>();
      for (const step of await deps.checks.setup(pre.root, commands)) {
        doing(`setting up · ${checkLabel(step)}`);
        const r = await deps.checks.run(pre.root, [step], checksAbort.signal);
        if (stopRequested || (!r.ok && r.aborted)) return cancelled();
        if (r.ok) continue;
        if (!step.dir) {
          return giveUp(
            `Setting up the run's folder failed (\`${r.command}\`), so no check could run there. Fix that first.\n\n${tail(r.tail)}`,
          );
        }
        unready.add(step.dir);
      }
      // A fresh folder has no build output (dist/, bundles, downloaded files) that tests may need:
      // when a folder's checks fail, build it once and check again before calling them broken.
      const buildThenRecheck = async (
        dir: string | undefined,
        recheck: () => Promise<CheckResult>,
      ): Promise<{ r: CheckResult | null; build: CheckResult | null; cancelled: boolean }> => {
        const step = deps.checks.build(pre.root, dir);
        if (!step) return { r: null, build: null, cancelled: false };
        doing(`building · ${checkLabel(step)}`);
        const b = await deps.checks.run(pre.root, [step], checksAbort.signal);
        if (stopRequested || (!b.ok && b.aborted)) return { r: null, build: b, cancelled: true };
        if (!b.ok) return { r: null, build: b, cancelled: false };
        const r = await recheck();
        return { r, build: b, cancelled: stopRequested || (!r.ok && !!r.aborted) };
      };
      doing("running your checks");
      const all = commands.length;
      const rootChecks = (): Promise<CheckResult> =>
        deps.checks.run(
          pre.root,
          commands.filter((c) => !c.dir),
          checksAbort.signal,
          onCheck(all),
        );
      let r = await rootChecks();
      if (stopRequested || (!r.ok && r.aborted)) return cancelled();
      if (!r.ok) {
        const again = await buildThenRecheck(undefined, rootChecks);
        if (again.cancelled) return cancelled();
        if (again.build && !again.build.ok) {
          return giveUp(
            `The project's checks fail before any fix (\`${r.command}\`), and building it first (\`${again.build.command}\`) failed too, so every fix would be rolled back. Fix that first.\n\n${tail(again.build.tail)}`,
          );
        }
        if (again.r) r = again.r;
      }
      if (!r.ok) {
        return giveUp(
          `The project's checks fail before any fix (\`${r.command}\`), so every fix would be rolled back. Fix that first.\n\n${tail(r.tail)}`,
        );
      }
      // A subproject's check that already fails (or whose setup failed) is left out: what it
      // alone covered is left for you.
      const dropped: FixCheck[] = [];
      const builtDirs = new Set<string>();
      const nested = commands.filter((c) => c.dir);
      for (const [i, check] of nested.entries()) {
        if (check.dir && unready.has(check.dir)) {
          dropped.push(check);
          continue;
        }
        const offset = all - nested.length + i;
        const runNested = (): Promise<CheckResult> =>
          deps.checks.run(pre.root, [check], checksAbort.signal, (_, c) =>
            doing(`check ${offset + 1} of ${all} · ${checkLabel(c)}`),
          );
        let n = await runNested();
        if (stopRequested || (!n.ok && n.aborted)) return cancelled();
        if (!n.ok && check.dir && !builtDirs.has(check.dir)) {
          builtDirs.add(check.dir);
          const again = await buildThenRecheck(check.dir, runNested);
          if (again.cancelled) return cancelled();
          if (again.r) n = again.r;
        }
        if (!n.ok) dropped.push(check);
      }
      if (dropped.length > 0) {
        commands = commands.filter((c) => !dropped.includes(c));
        deps.log("INFO", "fix-all: left out checks that fail before any fix", {
          checks: dropped.map(checkLabel).join(", "),
        });
        if (planFixQueue(snap, new Set(), checkedBy(commands)).groups.length === 0) {
          return giveUp(
            `The checks for every fix fail before any fix (${dropped.map((c) => `\`${checkLabel(c)}\``).join(", ")}), so nothing could be checked. Fix those first.`,
          );
        }
      }
      const unchecked = uncheckedNote(commands, snap, dropped.map(checkLabel));
      // Setup and checks must have left the folder clean and on the run's branch.
      let ready: Preflight;
      try {
        ready = await deps.git.preflight(deps.cwd, { branch: opts.branch });
      } catch (error) {
        return giveUp(errText(error));
      }
      const at = now().toISOString();
      j = {
        version: 1,
        status: "running",
        step: "picking",
        reason: null,
        root: ready.root,
        branch: opts.branch,
        // The run's own start: a map commit carried over from the folder stays.
        base: ready.head,
        checkpoint: ready.head,
        commits: [],
        startCount: opts.startCount,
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
        checks: commands,
        unchecked,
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
      const plan = planFixQueue(snap, settled, checkedBy(commands));
      j.needsYou = plan.needsYou.map(toFixFinding);
      j.next = plan.groups.slice(0, NEXT_SHOWN).map(toFixAllGroup);
      j.queued = plan.groups.length;
      if (j.steps >= fixStepCap(j.startCount)) {
        if (!(await fullChecks(true))) return;
        return finish("done", "Reached the step limit for this run.");
      }
      const next = nextFixGroup(snap, settled, j.restructureConfirmed, checkedBy(commands));
      if (next.kind === "done") {
        if (!(await fullChecks(true))) return;
        return finish("done", null);
      }
      if (next.kind === "gate") {
        if (!(await fullChecks(true))) return;
        j.status = "gate";
        j.step = null;
        j.reason =
          "Restructuring is next: bigger changes (splitting files, simplifying functions). Continue when you're ready.";
        return persist();
      }
      // Guards before touching anything: still our branch, still our checkout.
      const guard = await stepGuard();
      if (guard) return pauseWith(guard);
      if (stopRequested) return finish("stopped", "Stopped.");
      if (pauseRequested) return pauseWith("Paused.");
      j.next = plan.groups.slice(1, NEXT_SHOWN + 1).map(toFixAllGroup);
      j.queued = plan.groups.length - 1;
      j.steps++;
      const outcome = await runStep(next.group);
      if (outcome === "halt") return;
      if (!(await fullChecks(false))) return;
      if (j.failStreak >= FAIL_STREAK_PAUSE) {
        return pauseWith(
          "Several fixes failed in a row, so the run paused. Check the provider and the project's checks, then resume.",
        );
      }
    }
  }

  // A committed fix the map still flags is kept. It's retried only when it made progress (its
  // subject changed, e.g. 9 unused exports down to 1); otherwise a fresh try repeats the first.
  function noteStillFlagged(snap: FeatureMapSnapshot, settled: Set<string>): void {
    const group = lastCommitted;
    lastCommitted = null;
    if (!group || !j) return;
    const now = new Map(collectFixFindings(snap).map((c) => [c.actionId, c]));
    let kept = 0;
    for (const f of group.findings) {
      const still = now.get(f.actionId);
      if (!still) continue;
      const tries = (j.retried[f.actionId] ?? 0) + 1;
      j.retried = { ...j.retried, [f.actionId]: tries };
      if (still.subject !== f.subject && tries < STILL_FLAGGED_TRIES) continue;
      settled.add(f.actionId);
      j.settled = [...j.settled, f.actionId];
      kept++;
    }
    if (!kept) return;
    const at = j.done.map((d) => d.group.id).lastIndexOf(group.id);
    const entry = j.done[at];
    if (!entry) return;
    const note =
      kept === group.findings.length
        ? "The map still flags it."
        : `The map still flags ${kept} of its ${group.findings.length} findings.`;
    j.done = j.done.map((d, i) => (i === at ? { ...entry, note } : d));
  }

  async function stepGuard(): Promise<string | null> {
    if (!j) return null;
    const branch = await deps.git.currentBranch(j.root);
    if (branch !== j.branch) {
      return `The checkout is on ${branch ?? "a detached HEAD"}, not the run's branch ${j.branch}. Switch back to resume; nothing was reset.`;
    }
    const others = await deps.othersOnCheckout(j.root);
    if (others.busy) {
      return "Another session started working in this checkout. Resume when it's done; nothing was reset.";
    }
    return null;
  }

  /**
   * The full checks, when fixes were committed on scoped ones since they last passed: every
   * FULL_CHECKS_EVERY fixes, or always with `force` (before the run ends or waits). False when the
   * run paused or stopped instead; a failure pauses it with the output.
   */
  async function fullChecks(force: boolean): Promise<boolean> {
    if (!j) return false;
    const since = j.done.length - (j.fullAt ?? 0);
    if (since <= 0 || (!force && since < FULL_CHECKS_EVERY)) return true;
    await setStep("checking");
    doing(`full checks after ${since} ${since === 1 ? "fix" : "fixes"}`);
    const r = await deps.checks.run(j.root, commands, checksAbort.signal, (i, c) =>
      doing(`full check ${i + 1} of ${commands.length} · ${checkLabel(c)}`),
    );
    if (stopRequested) {
      await finish("stopped", "Stopped.");
      return false;
    }
    if (pauseRequested) {
      await pauseWith("Paused.");
      return false;
    }
    if (!r.ok) {
      await pauseWith(
        `The full checks fail after the last ${since} ${since === 1 ? "fix" : "fixes"} (\`${r.command}\`). Each passed the checks for what it touched, so look over the branch's latest commits, fix it, then resume.\n\n${r.tail.split("\n").slice(-12).join("\n")}`,
      );
      return false;
    }
    j.fullAt = j.done.length;
    await persist();
    return true;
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
    // A fresh conversation: Open follows it.
    emit(toState());
    for (const f of group.findings) await deps.map.act(f.featureId, f.actionId);
    if (stopRequested || pauseRequested) return halt();

    let result = await deps.session.prompt(fixGroupPrompt(group), group.title);
    for (let attempt = 1; ; attempt++) {
      if (stopRequested || pauseRequested) return halt();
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

      // Background agents the fix started may still be editing: the checks wait for them.
      const settled = await deps.session.settle(checksAbort.signal, (n) =>
        doing(`waiting for ${n} background ${n === 1 ? "agent" : "agents"}`),
      );
      if (stopRequested || pauseRequested) return halt();
      if (!settled) {
        j.failStreak++;
        return rollbackAnd(() =>
          setAside(group, "Its background agents were still working after the time limit."),
        );
      }

      await setStep("checking");
      let failure: { command: string; tail: string };
      // Only what the fix touched (and what uses it); the full checks run every few fixes.
      const scoped = deps.checks.scope(j.root, commands, await deps.git.changedPaths(j.root));
      const fullSet =
        scoped.length === commands.length &&
        scoped.every((c, i) => c.command === commands[i]?.command && c.dir === commands[i]?.dir);
      const checked = await deps.checks.run(
        j.root,
        scoped,
        checksAbort.signal,
        onCheck(scoped.length),
      );
      if (stopRequested || pauseRequested) return halt();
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
          // The full checks just passed on the whole tree, earlier fixes included.
          if (fullSet) j.fullAt = j.done.length;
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
        othersOnCheckout: async () => ((await deps.othersOnCheckout(run.root)).busy ? 1 : 0),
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
    // Nothing to resume: the summary stays here until dismissed, not in the project's other sessions.
    if (status === "done" && file) {
      markJournalLive(file, false);
      await removeJournal(file);
    }
  }

  /** A stopped run leaves only its branch: no summary here or in the project's other sessions. */
  async function clearIfStopped(): Promise<void> {
    if (j?.status !== "stopped") return;
    if (file) {
      markJournalLive(file, false);
      await removeJournal(file);
    }
    const empty = emptyRun();
    j = null;
    interrupted = false;
    activity = null;
    emit(toState());
    disown(empty);
  }

  /** Stop or Pause mid-fix: undo its unfinished edits. A paused fix goes back in the queue. */
  function halt(): Promise<StepOutcome> {
    if (stopRequested) return rollbackAnd(() => finish("stopped", "Stopped."));
    return rollbackAnd(async () => {
      if (!j) return;
      // Back in line, so the paused run still counts it and shows it next.
      if (j.current) {
        j.next = [j.current, ...j.next].slice(0, NEXT_SHOWN);
        j.queued += 1;
      }
      j.current = null;
      j.steps = Math.max(0, j.steps - 1);
      await pauseWith(PAUSED_MID_FIX);
    });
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
    // Now, not after the fix: the agent and checks stop, and the unfinished fix is undone. A commit
    // already under way finishes first.
    checksAbort.abort();
    if (j.step === "fixing" || j.step === "retrying") deps.session.abort();
    emit(toState());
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
    // Nobody drives it now (its session closed, or the app restarted): a background session in
    // the run's folder takes it back.
    const here = await deps.git.root(deps.cwd).catch(() => null);
    if (here !== j.root) {
      const runner = await deps.launch({
        kind: "resume",
        root: j.root,
        key: runKey ?? j.root,
        ...(opts.confirmRestructure ? { confirmRestructure: true } : {}),
      });
      return runner.state();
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
    // The checks it passed at its start: a run resumed after a restart, or by another session's
    // runner, has no others.
    commands = j.checks ? [...j.checks] : await deps.checks.resolve(j.root);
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
    if (runKey) {
      owner = true;
      deps.onLive?.(runKey, true);
    }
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
      .finally(async () => {
        loop = null;
        await clearIfStopped();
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
        disown(emptyRun());
      } else {
        stopRequested = true;
        checksAbort.abort();
      }
      emit(toState());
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
      emit({ ...toState(), reason: "Stopping…" });
      return toState();
    }
    if (fromCancel) return toState();
    if (j.status === "done" || j.status === "stopped") {
      // Dismiss a finished run.
      if (file) await removeJournal(file);
      const empty = emptyRun();
      j = null;
      interrupted = false;
      baseline = null;
      emit(toState());
      disown(empty);
      return toState();
    }
    // Paused, waiting or interrupted: end it, leaving the branch as it is.
    interrupted = false;
    await finish("stopped", "Stopped. The branch is left as it was.");
    await clearIfStopped();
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
    beginInWorktree,
    pause,
    resume,
    stop,
    active: () => loop !== null && !pauseRequested,
    working: () => loop !== null,
    owns: () => owner,
    folder: () => (owner ? (j?.root ?? setupRoot) : null),
    key: () => runKey,
    settled: async () => {
      while (loop) await loop;
    },
  };
}
