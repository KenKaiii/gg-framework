// Fix all: the Feature map's findings fixed one checked commit at a time, on a branch of their own
// in a worktree of its own.

import type { FeatureMapKind } from "./feature-map.js";

/** The order a run works in: clear out, safety net, correctness, consolidate, restructure. */
export type FixAllPhase = "clear" | "safety" | "correct" | "consolidate" | "restructure";

/**
 * `idle`: no run (a finished one shows `done` or `stopped` until dismissed).
 * `gate`: waiting for the go-ahead before restructuring. `interrupted`: the app quit mid-run.
 */
export type FixAllStatus =
  "idle" | "running" | "paused" | "gate" | "interrupted" | "done" | "stopped";

/** What a running step is doing right now. */
export type FixAllStep =
  "fixing" | "checking" | "retrying" | "committing" | "rolling-back" | "picking";

/** One finding as the run tracks it. */
export interface FixAllFinding {
  readonly featureId: string;
  readonly actionId: string;
  readonly kind: FeatureMapKind;
  readonly label: string;
  readonly subject: string;
  readonly files: readonly string[];
}

/** The findings one fresh session fixes together, and one commit when they pass. */
export interface FixAllGroup {
  readonly id: string;
  readonly phase: FixAllPhase;
  readonly title: string;
  readonly findings: readonly FixAllFinding[];
}

export interface FixAllDone {
  readonly group: FixAllGroup;
  /** Short hash of its commit. */
  readonly commit: string;
  /** Kept, but the map still flags it (e.g. "The map still flags it."). */
  readonly note?: string;
}

export interface FixAllSetAside {
  readonly group: FixAllGroup;
  /** Why, in plain words. */
  readonly reason: string;
}

/** What a run would do, for the confirm dialog. */
export interface FixAllPreview {
  readonly fixable: number;
  readonly phases: Readonly<Record<FixAllPhase, number>>;
  readonly needsYou: readonly FixAllFinding[];
  /** The branch a run started now would create. */
  readonly branch: string;
  /** Findings in code no check runs on, left for the user (counted in `needsYou`), in a sentence. */
  readonly unchecked?: string | null;
}

/** What a running run is doing this moment, for the live line under its progress. */
export interface FixAllActivity {
  /** In the box's lower-case words, e.g. "check 2 of 3 · pnpm test". */
  readonly label: string;
  /** When it started (ISO), for the ticking clock. */
  readonly since: string;
}

export interface FixAllState {
  readonly status: FixAllStatus;
  /** While running: the part in hand (a check command, the agent, the commit). */
  readonly activity?: FixAllActivity | null;
  /** While running: what the current step is doing. */
  readonly step: FixAllStep | null;
  /** Why it paused, stopped or was interrupted. */
  readonly reason: string | null;
  readonly branch: string | null;
  /** The run's own folder (a GG worktree on its branch); the project's folder is never touched. */
  readonly worktree?: string | null;
  /** The background session running the fixes (its current conversation), to open and watch. */
  readonly sessionPath?: string | null;
  readonly phase: FixAllPhase | null;
  /** 1-based number of the current (or last) fix. */
  readonly index: number;
  /** Fixes so far plus those still queued. */
  readonly total: number;
  readonly current: FixAllGroup | null;
  readonly done: readonly FixAllDone[];
  readonly setAside: readonly FixAllSetAside[];
  readonly needsYou: readonly FixAllFinding[];
  /** What's coming next, capped. */
  readonly next: readonly FixAllGroup[];
  /** Files a resume would discard (the unfinished step's edits). */
  readonly discard: readonly string[];
  /** ISO times. */
  readonly startedAt: string | null;
  readonly updatedAt: string | null;
  /** Only when idle: what Fix all would do on the current map. */
  readonly preview: FixAllPreview | null;
  /** Checks the run doesn't run (they failed before any fix) and code it leaves for the user. */
  readonly unchecked?: string | null;
}

export interface FixAllResumeRequest {
  /** Continue past the pause before restructuring. */
  readonly confirmRestructure?: boolean;
}

/** `stop` on a finished run dismisses it. */
export type FixAllControlAction = "pause" | "resume" | "stop";

/** Every Fix all route answers with the state, or `{ error }` (409 when a start guard refuses). */
export interface FixAllResponse {
  readonly state: FixAllState;
}
