// Sub-agents as the lane (and a Goal's board) see them, flattened from the
// transcript's sub-agent groups.

import { displayName, formatSubAgentTokens, type SubAgentLine } from "./SubAgentFeed";

export type FloorAgentStatus = "running" | "idle" | "done" | "error" | "interrupted";

/** One sub-agent. Built from SubAgentLine by collectFloorAgents. */
export interface FloorAgent {
  /** Stable identity across renders (one critter per key). */
  readonly key: string;
  /** Named agent type (e.g. "researcher"); picks the matching critter. */
  readonly agentName: string | undefined;
  /** Pin a specific critter; wins over agentName. */
  readonly critterId?: string;
  /** The name on its tag. */
  readonly label: string;
  readonly status: FloorAgentStatus;
  /** Latest humanized tool activity, shown on its tag. */
  readonly activity: string | undefined;
  /** Preformatted token readout, or null before any usage. */
  readonly tokens: string | null;
  readonly durationMs: number | undefined;
  readonly toolUseCount: number;
}

/** The transcript's sub-agent groups, as far as the lane cares. */
export interface CritterGroup {
  readonly id: number;
  readonly agents: readonly SubAgentLine[];
  readonly aborted?: boolean;
}

function floorStatus(agent: SubAgentLine, aborted: boolean): FloorAgentStatus {
  switch (agent.status) {
    case "starting":
    case "running":
      return aborted ? "interrupted" : "running";
    default:
      return agent.status;
  }
}

/**
 * Flatten the transcript's sub-agent groups into one agent list. Keys carry
 * the group id because resumed history rows reuse positional ids.
 */
export function collectFloorAgents(groups: readonly CritterGroup[]): FloorAgent[] {
  return groups.flatMap((group) =>
    group.agents.map((agent, index): FloorAgent => ({
      key: `${group.id}:${agent.toolCallId}`,
      agentName: agent.agentName,
      label: displayName(agent, index),
      status: floorStatus(agent, group.aborted === true),
      activity: agent.activities[agent.activities.length - 1],
      tokens: formatSubAgentTokens(agent.tokenUsage),
      durationMs: agent.durationMs,
      toolUseCount: agent.toolUseCount,
    })),
  );
}

/** Out on the lane: still working. An idle one has finished and only stays available for a follow-up. */
export function isOut(agent: FloorAgent): boolean {
  return agent.status === "running";
}
