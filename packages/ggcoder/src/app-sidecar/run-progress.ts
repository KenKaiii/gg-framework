import type { RunProgress } from "@kenkaiiii/gg-protocol";

// The run in progress, kept from the events the session already broadcasts, so a window that
// switches back mid-run shows its real elapsed time, tokens and step instead of starting at zero.

const MAX_COMMAND = 500;

const record = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
const count = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;

export function createRunProgress(now: () => number = Date.now) {
  let run: RunProgress | null = null;
  return {
    /** Every broadcast event goes through here; only the run's own change it. */
    note(type: string, data: unknown): void {
      const d = record(data);
      if (type === "run_start") {
        // A Ken review's follow-up continues the same run.
        if (d.continued === true && run) return;
        run = { startedAt: now(), outputTokens: 0, step: null };
        return;
      }
      if (!run) return;
      switch (type) {
        case "run_end":
          run = null;
          return;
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
    /** The run in progress, or null between runs. */
    snapshot(): RunProgress | null {
      return run ? { ...run, step: run.step ? { ...run.step } : null } : null;
    },
  };
}
