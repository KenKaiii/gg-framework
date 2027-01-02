/** One background sub-agent as it stands now: the `subagent_state` event, and restored history. */
export interface SubAgentStatePayload {
  agent_id: string;
  task_name: string;
  /** `closed` and `reaped` have ended for good: failed when `error` is set, else finished. */
  state: "starting" | "running" | "completed" | "failed" | "interrupted" | "closed" | "reaped";
  started_at: number;
  updated_at: number;
  elapsed_ms: number;
  current_activity?: string;
  turn_count: number;
  tool_use_count: number;
  token_usage: {
    input: number;
    output: number;
    cacheRead?: number;
    cacheWrite?: number;
  };
  output?: string;
  error?: string;
}

/** One sub-agent of a restored delegation row. */
export interface HistorySubAgent {
  /** What its live updates name it by: the agent id, or the blocking call's id. */
  id: string;
  agentName?: string;
  /** From the saved transcript alone; `worker` wins when present. */
  status: "running" | "done" | "error" | "interrupted";
  toolUseCount: number;
  /** A background agent the session still tracks. Absent: only the saved call is known. */
  worker?: SubAgentStatePayload;
}
