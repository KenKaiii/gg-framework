import type { RunProgress, WorkUpdate } from "@kenkaiiii/gg-protocol";

// The run in progress, kept from the events the session already broadcasts, so a window that
// switches back mid-run shows its real elapsed time, tokens and step instead of starting at zero.

const MAX_COMMAND = 500;

const record = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
const count = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;

/**
 * The latest streaming reply, cut where the app starts a new bubble. A reply isn't saved until its
 * turn (or Ken's run) ends, so a window that joins mid-reply takes the start it missed from here.
 * Kept after it ends too: the window may ask a moment later, and it checks the text is its reply.
 */
function createReplyTracker() {
  let reply = "";
  let ended = false;
  return {
    text(chunk: unknown): void {
      if (ended) reply = "";
      ended = false;
      reply += typeof chunk === "string" ? chunk : "";
    },
    /** The next text starts a new reply. */
    end(): void {
      ended = true;
    },
    /** A reply cut off at the output limit carries on. */
    resume(): void {
      ended = false;
    },
    clear(): void {
      reply = "";
      ended = false;
    },
    current: (): string => reply,
    /** Where the next chunk lands: 0 when it starts a new reply. */
    offset: (): number => (ended ? 0 : reply.length),
  };
}

const PRE_FINAL_HOOKS = new Set(["ideal", "verification"]);

export function createRunProgress(now: () => number = Date.now) {
  let run: RunProgress | null = null;
  const questions = new Set<string>();
  const otherTools = new Set<string>();
  let waitStarted: number | undefined;
  let waited = 0;
  const questionWaitMs = () =>
    waited + (waitStarted === undefined ? 0 : Math.max(0, now() - waitStarted));
  const reply = createReplyTracker();
  const kenReply = createReplyTracker();
  // Pre-final hooks armed now: the app holds the reply back as a draft while one is.
  const armed = new Set<string>();
  let compacting = false;
  const noteLive = (type: string, d: Record<string, unknown>): void => {
    switch (type) {
      case "text_delta":
        reply.text(d.text);
        return;
      case "turn_end":
        reply.end();
        return;
      case "truncated":
        if (d.continued === true) reply.resume();
        return;
      case "session_reset":
        reply.clear();
        kenReply.clear();
        armed.clear();
        compacting = false;
        return;
      case "run_start":
      case "run_end":
        reply.end();
        armed.clear();
        return;
      case "tool_call_start":
      case "server_tool_call":
      case "hook":
        reply.end();
        return;
      case "hook_armed": {
        const kind = typeof d.kind === "string" ? d.kind : "ideal";
        if (!PRE_FINAL_HOOKS.has(kind)) return;
        if (d.armed === false) armed.delete(kind);
        else armed.add(kind);
        return;
      }
      case "compaction_start":
        compacting = true;
        return;
      case "compaction_end":
        compacting = false;
        return;
      case "ken_text_delta":
        kenReply.text(d.text);
        return;
      case "ken_run_start":
      case "ken_run_end":
      case "ken_tool_call_start":
      case "ken_server_tool_call":
      case "ken_error":
        kenReply.end();
        return;
    }
  };
  return {
    questionWaitMs,
    /** Every broadcast event goes through here; only the run's own change it. */
    note(type: string, data: unknown): void {
      const d = record(data);
      noteLive(type, d);
      if (type === "run_start") {
        questions.clear();
        otherTools.clear();
        waitStarted = undefined;
        waited = 0;
        // A Ken review's follow-up continues the same run.
        if (d.continued === true && run) {
          run.step = null;
          return;
        }
        run = { startedAt: count(d.startedAt) || now(), outputTokens: 0, step: null };
        return;
      }
      if (!run) return;
      // Overlapping questions count once, and not while another tool is working.
      if (
        (type === "tool_call_start" || type === "tool_call_end") &&
        typeof d.toolCallId === "string"
      ) {
        if (type === "tool_call_start") {
          (d.name === "ask_user" ? questions : otherTools).add(d.toolCallId);
        } else {
          questions.delete(d.toolCallId);
          otherTools.delete(d.toolCallId);
        }
        if (questions.size && !otherTools.size) waitStarted ??= now();
        else if (waitStarted !== undefined) {
          waited = questionWaitMs();
          waitStarted = undefined;
        }
      }
      switch (type) {
        case "run_end":
          // A review can inject another run_start; keep the task until the verdict.
          if (d.reviewPending === true && !d.cancelled && !d.failed) return;
          run = null;
          return;
        case "session_reset":
        case "autopilot_done":
        case "autopilot_ignored":
        case "autopilot_human":
        case "autopilot_capped":
        case "autopilot_error":
          run = null;
          return;
        case "work_update": {
          const update = data as WorkUpdate;
          if (!update?.now || !update.at) return;
          run.updates = [...(run.updates ?? []), update].slice(-100);
          return;
        }
        case "turn_end":
          run.outputTokens += count(record(d.usage).outputTokens);
          return;
        case "agent_done":
          run.outputTokens = Math.max(run.outputTokens, count(record(d.totalUsage).outputTokens));
          return;
        case "tool_call_start": {
          const name = typeof d.name === "string" ? d.name : "";
          if (!name) return;
          const command = record(d.args).command;
          run.step =
            name === "bash" && typeof command === "string"
              ? { kind: "tool", name, command: command.slice(0, MAX_COMMAND) }
              : { kind: "tool", name };
          return;
        }
        case "thinking_delta":
          run.step = { kind: "thinking" };
          return;
        case "text_delta":
          run.step = { kind: "writing" };
          return;
      }
    },
    /** The latest reply's text (still streaming, or just ended). */
    streamingReply: (): string => reply.current(),
    /** Where the next text chunk lands in its reply: 0 when it starts a new one. */
    replyOffset: (): number => reply.offset(),
    /** Ken's latest reply. */
    kenStreamingReply: (): string => kenReply.current(),
    kenReplyOffset: (): number => kenReply.offset(),
    /** The pre-final hooks armed now (ideal, verification). */
    armedHooks: (): string[] => [...armed],
    /** Context compaction under way. */
    compacting: (): boolean => compacting,
    /** The run in progress, or null between runs. */
    snapshot(): RunProgress | null {
      return run ? { ...run, step: run.step ? { ...run.step } : null } : null;
    },
  };
}
