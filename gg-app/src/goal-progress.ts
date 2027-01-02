// How a started goal's work stands, for the header: how many workers are
// working right now, and how many tasks have finished (and failed) so far.
//
// Finished tasks are counted as they happen, not read off the current list: a
// worker GG Goals hands a follow-up goes from done back to working, and its
// first task still counts as done.

import { floorStatus, type CritterGroup, type FloorAgent } from "./floor-agents";

/** Where one worker is: on a task, finished with it, or stopped short. */
export type WorkerPhase = "working" | "done" | "failed";

export interface GoalTally {
  /** Each worker's phase when last seen, by key. */
  readonly phases: ReadonlyMap<string, WorkerPhase>;
  /** Workers on a task now. */
  readonly working: number;
  /** Tasks finished so far. */
  readonly done: number;
  /** Tasks that failed or were stopped short so far. */
  readonly failed: number;
}

export const EMPTY_TALLY: GoalTally = { phases: new Map(), working: 0, done: 0, failed: 0 };

/** A worker on the floor (see collectFloorAgents): idle means it finished and waits for more. */
export function floorPhase(status: FloorAgent["status"]): WorkerPhase {
  if (status === "running") return "working";
  if (status === "error" || status === "interrupted") return "failed";
  return "done";
}

// A worker keeps its identity when its original delegation scrolls into view.
export function goalWorkerPhases(
  groups: readonly CritterGroup[],
  earlier: readonly { key: string; phase: WorkerPhase }[] = [],
) {
  const phases = new Map(earlier.map(({ key, phase }) => [key, phase]));
  for (const group of groups)
    for (const agent of group.agents)
      phases.set(agent.toolCallId, floorPhase(floorStatus(agent, !!group.aborted)));
  return Array.from(phases, ([key, phase]) => ({ key, phase }));
}

/**
 * The tally after seeing `workers` (key and phase, GG Goals left out): each
 * worker that reaches done or failed (from working, or seen first already
 * there, as when a window resumes) adds one task to that count; one going
 * back to work (a follow-up, a retry) takes nothing away. Returns `prev`
 * itself when nothing changed.
 */
export function tallyGoal(
  prev: GoalTally,
  workers: ReadonlyArray<{ readonly key: string; readonly phase: WorkerPhase }>,
): GoalTally {
  const phases = new Map<string, WorkerPhase>();
  let { done, failed } = prev;
  let working = 0;
  let changed = workers.length !== prev.phases.size;
  for (const { key, phase } of workers) {
    phases.set(key, phase);
    if (phase === "working") working++;
    const was = prev.phases.get(key);
    if (was === phase) continue;
    changed = true;
    if (phase === "done") done++;
    else if (phase === "failed") failed++;
  }
  if (!changed) return prev;
  return { phases, working, done, failed };
}

/** GG Goals' own tools that are hands-on work (not reading, planning, managing or waiting). */
const HANDS_ON = new Set(["edit", "write", "bash"]);

/** GG Goals itself in the tally, while it does hands-on work. */
export const COORDINATOR_KEY = "gg-goals";

/**
 * GG Goals itself, for the header's working count: working while it runs
 * one of its own hands-on tools (it does small and connected work itself),
 * not while it reads, plans, starts workers or waits on them. Only counted
 * while working: its turns aren't tasks, so never done or failed.
 */
export function coordinatorAtWork(
  liveTools: ReadonlyArray<{ readonly name: string; readonly status: string }>,
): boolean {
  return liveTools.some((tool) => tool.status === "running" && HANDS_ON.has(tool.name));
}

export type GoalRunState = "running" | "paused" | "stopped";

/**
 * The header's readout: a word for the goal's state when the counts don't
 * already say it ("Working" before any worker starts, "Paused", "Ready"), then
 * only the counts that aren't zero, so it never reads "0 working".
 */
export function tallyParts(
  tally: GoalTally,
  state: GoalRunState,
): {
  readonly lead: string | null;
  readonly counts: ReadonlyArray<readonly [number, string]>;
} {
  const counts: Array<readonly [number, string]> = [];
  if (tally.working > 0) counts.push([tally.working, "working"]);
  if (tally.done > 0) counts.push([tally.done, "done"]);
  if (tally.failed > 0) counts.push([tally.failed, "failed"]);
  const lead =
    state === "paused"
      ? "Paused"
      : state === "running"
        ? tally.working > 0
          ? null
          : "Working"
        : counts.length === 0
          ? "Ready"
          : null;
  return { lead, counts };
}

/** The readout in words: "Paused · 3 done · 1 failed". */
export function describeTally(tally: GoalTally, state: GoalRunState): string {
  const { lead, counts } = tallyParts(tally, state);
  return [...(lead ? [lead] : []), ...counts.map(([n, word]) => `${n} ${word}`)].join(" · ");
}
