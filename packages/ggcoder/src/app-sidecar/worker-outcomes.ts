import type { AppMarkerPayload } from "@kenkaiiii/gg-engine/internal/core/session-manager.js";
import type { SubAgentSnapshot } from "@kenkaiiii/gg-engine/internal/core/subagent-manager.js";

export type WorkerOutcome = "completed" | "failed" | "interrupted";

/** How each background worker's latest turn ended, from the session's saved markers. */
export function workerOutcomes(markers: readonly AppMarkerPayload[]): Map<string, WorkerOutcome> {
  const outcomes = new Map<string, WorkerOutcome>();
  for (const { kind, data } of markers) {
    if (kind !== "agent_end" || typeof data.agentId !== "string") continue;
    const { outcome } = data;
    if (outcome === "completed" || outcome === "failed" || outcome === "interrupted")
      outcomes.set(data.agentId, outcome);
  }
  return outcomes;
}

/**
 * Saves how workers end. The session tracks only its latest 20, and closing an idle one replaces
 * its state, so without this a reopened transcript forgets which ones failed or were stopped.
 * Success is what a row assumes, so it is saved only when it replaces a worse outcome.
 */
export function createWorkerOutcomeRecorder(deps: {
  markers: () => readonly AppMarkerPayload[];
  save: (data: { agentId: string; outcome: WorkerOutcome }) => void;
}): (worker: Pick<SubAgentSnapshot, "agent_id" | "state" | "error">) => void {
  const active = new Set<string>();
  return ({ agent_id: agentId, state, error }) => {
    if (state === "starting" || state === "running") {
      active.add(agentId);
      return;
    }
    const cutOff = active.delete(agentId);
    let outcome: WorkerOutcome;
    if (state === "closed" || state === "reaped") {
      // Only the idle process went away: how its turn ended is saved already.
      if (!cutOff) return;
      outcome = error ? "failed" : "interrupted";
    } else outcome = state;
    if (outcome !== (workerOutcomes(deps.markers()).get(agentId) ?? "completed"))
      deps.save({ agentId, outcome });
  };
}
