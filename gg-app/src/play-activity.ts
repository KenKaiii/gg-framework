import type { CritterActivity } from "./critter-activity";
import { toolKind, toolTarget } from "./tool-summary";
import type { Item, ToolRow } from "./transcript-item";
import type { WorkingState } from "./WorkingLine";

/** What Play's working line shows: the critter's motion and the words beside it. */
export interface PlayActivity {
  readonly activity: CritterActivity;
  readonly text: string;
}

export interface PlayActivityInput {
  readonly items: readonly Item[];
  /** The agent's turn is going (or its message is on its way). */
  readonly running: boolean;
  readonly state?: WorkingState;
  /** The message is sent and the run hasn't started yet. */
  readonly sending?: boolean;
  /** Epoch ms: a tool that began within `TOOL_HOLD_MS` of it still shows, though done. */
  readonly now?: number;
}

/** Most tools end in milliseconds: each one shows at least this long, so its motion reads. */
export const TOOL_HOLD_MS = 1_500;

const baseName = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
const quoted = (text: string): string => `\u201c${text}\u201d`;

/** A running tool call, in the present tense: "Reading App.tsx", "Running pnpm test". */
export function toolActivity(row: ToolRow): PlayActivity {
  const target = toolTarget(row.name, row.args);
  const on = (verb: string, what: string | null = target): string =>
    what ? `${verb} ${what}` : verb;
  switch (row.name) {
    case "start_job":
    case "stop_job": {
      const project = typeof row.args.project === "string" ? row.args.project.trim() : "";
      const action = row.name === "stop_job" ? "Stopping the coder" : "Starting a job";
      return {
        activity: "delegating",
        text: on(action, project ? `in ${baseName(project)}` : null),
      };
    }
    case "channel_status":
      return { activity: "searching", text: "Checking on the coders" };
    case "add_folders":
      return { activity: "running", text: "Adding projects" };
    case "web_fetch":
      return { activity: "reading", text: on("Reading") };
  }
  switch (toolKind(row.name)) {
    case "read":
      return { activity: "reading", text: on("Reading", target && baseName(target)) };
    case "list":
      return row.name === "find"
        ? { activity: "reading", text: on("Finding", target) }
        : {
            activity: "reading",
            text: target ? `Looking in ${baseName(target)}` : "Looking around",
          };
    case "search":
      return { activity: "searching", text: on("Searching for", target && quoted(target)) };
    case "web":
      return { activity: "searching", text: on("Searching the web for", target && quoted(target)) };
    case "edit":
      return { activity: "editing", text: on("Editing", target && baseName(target)) };
    case "write":
      return { activity: "editing", text: on("Writing", target && baseName(target)) };
    case "command":
      return { activity: "running", text: on("Running") };
    case "plan":
      return { activity: "running", text: "Updating the plan" };
    case "other":
      return { activity: "running", text: on(`Using ${row.name}`, null) };
  }
}

/** The current turn's newest tool call still running, or that began just now. */
function currentTool(items: readonly Item[], now: number | undefined): ToolRow | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!;
    if (item.kind === "user") return null;
    if (item.kind !== "tools") continue;
    for (let j = item.tools.length - 1; j >= 0; j--) {
      if (item.tools[j]!.status === "running") return item.tools[j]!;
    }
    const last = item.tools[item.tools.length - 1];
    if (last?.at !== undefined && now !== undefined && now - last.at < TOOL_HOLD_MS) return last;
    // The newest block is done: the agent is between tools.
    return null;
  }
  return null;
}

/** The last turn ended on an error, with no reply after it. */
function endedOnError(items: readonly Item[]): boolean {
  for (let i = items.length - 1; i >= 0; i--) {
    const kind = items[i]!.kind;
    if (kind === "error") return true;
    if (kind === "assistant" || kind === "user") return false;
  }
  return false;
}

const STATE_TEXT: Record<Exclude<WorkingState, "working" | "waiting">, string> = {
  stopping: "Stopping\u2026",
  retrying: "Retrying\u2026",
  interrupted: "Interrupted",
};

/** What the Play agent is doing now, or how its turn just ended. */
export function playActivity({
  items,
  running,
  state = "working",
  sending = false,
  now,
}: PlayActivityInput): PlayActivity {
  if (!running) {
    return endedOnError(items)
      ? { activity: "failed", text: "Stopped on an error" }
      : { activity: "done", text: "Done" };
  }
  if (state === "waiting") return { activity: "needs", text: "Needs you" };
  const doing: PlayActivity =
    sending && state === "working"
      ? { activity: "thinking", text: "Sending\u2026" }
      : (() => {
          const row = currentTool(items, now);
          return row ? toolActivity(row) : { activity: "thinking" as const, text: "Thinking" };
        })();
  if (state === "working") return doing;
  return {
    activity: state === "interrupted" ? "idle" : doing.activity,
    text: STATE_TEXT[state],
  };
}
