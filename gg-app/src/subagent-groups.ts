import type { HistorySubAgent, SubAgentStatePayload } from "./agent";
import { isWorking, type SubAgentLine } from "./SubAgentFeed";
import type { Item } from "./transcript-item";

type Group = Extract<Item, { kind: "subagent_group" }>;

const ACTIVITY_LIMIT = 12;

function statusOf(
  { state, error }: SubAgentStatePayload,
  previous?: SubAgentLine,
): SubAgentLine["status"] {
  switch (state) {
    case "starting":
    case "running":
    case "interrupted":
      return state;
    case "completed":
      return "idle";
    case "closed":
    case "reaped":
      // Its idle process went away; how its turn ended still stands.
      if (previous && !isWorking(previous)) return previous.status;
      return error ? "error" : previous ? "interrupted" : "done";
    default:
      return "error";
  }
}

function lineFromState(
  snapshot: SubAgentStatePayload,
  activities: readonly string[],
  previous?: SubAgentLine,
): SubAgentLine {
  const feed = [...(previous?.activities ?? [])];
  for (const activity of activities) if (activity !== feed[feed.length - 1]) feed.push(activity);
  return {
    toolCallId: snapshot.agent_id,
    agentName: snapshot.task_name,
    async: true,
    ...previous,
    status: statusOf(snapshot, previous),
    activities: feed.slice(-ACTIVITY_LIMIT),
    toolUseCount: snapshot.tool_use_count,
    tokenUsage: snapshot.token_usage,
    durationMs: snapshot.elapsed_ms,
    updatedAt: snapshot.updated_at,
  };
}

/**
 * Change the row of one agent, wherever its group is: a group rebuilt from history has a new
 * item id, so only the agent's own id finds it. Returns `prev` itself when nothing changed.
 */
export function withAgentUpdate(
  prev: Item[],
  agentId: string,
  update: (agent: SubAgentLine) => SubAgentLine,
): Item[] {
  const index = prev.findIndex(
    (it) => it.kind === "subagent_group" && it.agents.some((a) => a.toolCallId === agentId),
  );
  if (index === -1) return prev;
  const group = prev[index] as Group;
  const before = group.agents.find((a) => a.toolCallId === agentId)!;
  const after = update(before);
  if (after === before) return prev;
  const next = [...prev];
  next[index] = {
    ...group,
    // A follow-up put a called-back agent to work again.
    ...(group.aborted && !isWorking(before) && isWorking(after) ? { aborted: false } : {}),
    agents: group.agents.map((a) => (a === before ? after : a)),
  };
  return next;
}

/** Add an agent to the run's group, starting that group when it isn't there yet. */
export function withNewAgent(prev: Item[], groupId: number, agent: SubAgentLine): Item[] {
  const known = (it: Item): boolean =>
    it.kind === "subagent_group" && it.agents.some((a) => a.toolCallId === agent.toolCallId);
  if (prev.some(known)) return prev;
  const index = prev.findIndex((it) => it.kind === "subagent_group" && it.id === groupId);
  if (index === -1) return [...prev, { kind: "subagent_group", id: groupId, agents: [agent] }];
  const group = prev[index] as Group;
  const next = [...prev];
  next[index] = { ...group, agents: [...group.agents, agent] };
  return next;
}

/** Apply a background agent's live state, adding its row on first sight. */
export function withAgentState(
  prev: Item[],
  groupId: number,
  snapshot: SubAgentStatePayload,
  activities: readonly string[],
): Item[] {
  const updated = withAgentUpdate(prev, snapshot.agent_id, (agent) =>
    lineFromState(snapshot, activities, agent),
  );
  return updated === prev
    ? withNewAgent(prev, groupId, lineFromState(snapshot, activities))
    : updated;
}

/**
 * A run ended. A blocking agent can't outlive it, and stopping it calls every working agent
 * back; agents running in the background otherwise carry on.
 */
export function withAgentsSettled(
  prev: Item[],
  runGroupId: number | null,
  cancelled: boolean,
): Item[] {
  return prev.map((it) => {
    if (it.kind !== "subagent_group") return it;
    const calledBack =
      cancelled &&
      (it.id === runGroupId || it.agents.some((a) => isWorking(a) || a.status === "interrupted"));
    const blocking = (a: SubAgentLine): boolean => a.status === "running" && !a.async;
    if (!calledBack && !it.agents.some(blocking)) return it;
    return {
      ...it,
      aborted: calledBack ? true : it.aborted,
      agents: it.agents.map((a) =>
        blocking(a) ? { ...a, status: cancelled ? ("error" as const) : ("done" as const) } : a,
      ),
    };
  });
}

/** A delegation row rebuilt from history. `runOver`: the run ended after the history was read. */
export function groupFromHistory(
  id: number,
  rows: readonly HistorySubAgent[],
  runOver: boolean,
): Group {
  const agents = rows.map((row): SubAgentLine => {
    if (row.worker) {
      const { current_activity: activity } = row.worker;
      return lineFromState(row.worker, activity ? [activity] : []);
    }
    return {
      toolCallId: row.id,
      agentName: row.agentName,
      status: row.status === "running" && runOver ? "done" : row.status,
      activities: [],
      toolUseCount: row.toolUseCount,
      tokenUsage: { input: 0, output: 0 },
    };
  });
  const calledBack =
    agents.some((a) => a.status === "interrupted") &&
    !agents.some((a) => isWorking(a) || a.status === "error");
  return { kind: "subagent_group", id, agents, ...(calledBack ? { aborted: true } : {}) };
}

function isNewer(shown: SubAgentLine, loaded: SubAgentLine): boolean {
  if (shown.updatedAt !== undefined && loaded.updatedAt !== undefined)
    return shown.updatedAt > loaded.updatedAt;
  // A blocking call runs once, so finished is always the later news.
  return isWorking(loaded) && !isWorking(shown);
}

/** Loaded rows, keeping what the stream said about an agent after the history was read. */
export function withNewerAgents(loaded: Item[], shown: readonly Item[]): Item[] {
  const live = new Map<string, SubAgentLine>();
  for (const item of shown)
    if (item.kind === "subagent_group") for (const a of item.agents) live.set(a.toolCallId, a);
  if (live.size === 0) return loaded;
  let changed = false;
  const rows = loaded.map((item) => {
    if (item.kind !== "subagent_group") return item;
    const agents = item.agents.map((agent) => {
      const seen = live.get(agent.toolCallId);
      return seen && isNewer(seen, agent) ? seen : agent;
    });
    if (agents.every((agent, i) => agent === item.agents[i])) return item;
    changed = true;
    return { ...item, agents };
  });
  return changed ? rows : loaded;
}
