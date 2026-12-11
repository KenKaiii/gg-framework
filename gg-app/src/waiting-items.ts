import type { BackgroundTask } from "./agent";
import type { SubAgentLine } from "./SubAgentFeed";
import { displayName } from "./SubAgentFeed";
import type { Item } from "./transcript-item";
import { pluralize } from "./workspace-title";

export type PlanStepState = "done" | "current" | "upcoming";

export interface WaitingPlan {
  /** Identifies this plan, so a dismissed "All done" stays hidden only for it. */
  key: string;
  steps: { n: number; title: string; state: PlanStepState }[];
  done: number;
  total: number;
  complete: boolean;
}

export interface WaitingHelper {
  id: string;
  name: string;
  /** What it is doing now, when it has said. */
  step: string | null;
}

export interface Waiting {
  plan: WaitingPlan | null;
  running: BackgroundTask[];
  /** Exited cleanly and not cleared; listed only beside running ones. */
  finished: BackgroundTask[];
  helpers: WaitingHelper[];
  /** Exited with an error and not dismissed. */
  alerts: BackgroundTask[];
  /** One line for the folded strip, e.g. "Plan 3 of 7 · 2 running · 1 stopped". */
  summary: string;
  empty: boolean;
}

export interface WaitingInput {
  plan: { total: number; done: ReadonlySet<number>; steps: readonly string[] } | null;
  tasks: readonly BackgroundTask[];
  helpers: readonly WaitingHelper[];
  /** Plan keys and task ids the user put away. */
  dismissed: ReadonlySet<string>;
}

// Plan step titles are Markdown; the strip shows them as plain words.
function plainTitle(text: string): string {
  return text
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function planKey(total: number, steps: readonly string[]): string {
  return `plan:${total}:${steps.join("\u0000")}`;
}

/** Running sub-agents across the chat's helper groups, by name and latest step. */
export function runningHelpers(items: readonly Item[]): WaitingHelper[] {
  const out: WaitingHelper[] = [];
  for (const item of items) {
    if (item.kind !== "subagent_group" || item.aborted) continue;
    item.agents.forEach((agent: SubAgentLine, index) => {
      if (agent.status !== "running" && agent.status !== "starting") return;
      out.push({
        id: agent.toolCallId,
        name: displayName(agent, index),
        step: agent.activities[agent.activities.length - 1] ?? null,
      });
    });
  }
  return out;
}

/** What is still going or needs a look: the strip above the message box. */
export function waitingItems({ plan, tasks, helpers, dismissed }: WaitingInput): Waiting {
  let waitingPlan: WaitingPlan | null = null;
  if (plan && plan.total > 0) {
    const key = planKey(plan.total, plan.steps);
    let current = 0;
    for (let n = 1; n <= plan.total; n++) {
      if (!plan.done.has(n)) {
        current = n;
        break;
      }
    }
    const complete = current === 0;
    if (!(complete && dismissed.has(key))) {
      const steps = Array.from({ length: plan.total }, (_, i) => {
        const n = i + 1;
        const state: PlanStepState = plan.done.has(n)
          ? "done"
          : n === current
            ? "current"
            : "upcoming";
        return { n, title: plainTitle(plan.steps[i] ?? "") || `Step ${n}`, state };
      });
      const done = steps.filter((s) => s.state === "done").length;
      waitingPlan = { key, steps, done, total: plan.total, complete };
    }
  }

  const running = tasks.filter((t) => t.exitCode === null);
  const finished =
    running.length > 0 ? tasks.filter((t) => t.exitCode === 0 && !dismissed.has(t.id)) : [];
  const alerts = tasks.filter(
    (t) => t.exitCode !== null && t.exitCode !== 0 && !dismissed.has(t.id),
  );

  const parts: string[] = [];
  if (waitingPlan) {
    const current = waitingPlan.steps.find((s) => s.state === "current");
    parts.push(
      waitingPlan.complete
        ? "Plan all done"
        : `Plan ${current?.n ?? waitingPlan.done} of ${waitingPlan.total}`,
    );
  }
  if (running.length > 0) parts.push(`${running.length} running`);
  if (helpers.length > 0) parts.push(pluralize(helpers.length, "helper", "helpers"));
  if (alerts.length > 0) parts.push(`${alerts.length} stopped`);

  return {
    plan: waitingPlan,
    running,
    finished,
    helpers: [...helpers],
    alerts,
    summary: parts.join(" · "),
    empty: parts.length === 0,
  };
}
