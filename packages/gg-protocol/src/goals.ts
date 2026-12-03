/** One attached context item; kind comes from the filesystem. */
export interface GoalContextItem {
  path: string;
  kind: "folder" | "file";
}

/** One row of the app's goal list. */
export interface GoalSummary {
  id: string;
  name: string;
  goal: string;
  context: GoalContextItem[];
  /** The goal's folder: the coordinator session's cwd. */
  path: string;
  createdAt: string;
  lastActiveMs: number;
  lastActiveDisplay: string;
  /** Newest non-empty session to resume; null opens a fresh coordinator session. */
  latestSessionPath: string | null;
  /**
   * Where the goal stands, for the goal list: briefing (not started yet),
   * running (working right now), paused (by the user), interrupted (cut off
   * mid-work), or idle (started, not working: done, or waiting to be opened again).
   */
  status: "briefing" | "running" | "paused" | "interrupted" | "idle";
  /** The user stopped its last run (Esc), and it hasn't run since. */
  stopped?: boolean;
}
