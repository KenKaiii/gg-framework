import { randomUUID } from "node:crypto";
import path from "node:path";
import { checkoutRoot } from "@kenkaiiii/gg-engine/internal/core/shared-checkout-guard.js";
import type {
  NextStep,
  NextStepsRequest,
  NextStepsSnapshot,
  NextStepsSource,
} from "@kenkaiiii/gg-protocol";
import { currentBranch, headCommit } from "./fix-all-git.js";
import { runUserGit, worktreePathFor } from "./git-branches.js";

const action =
  /^(?:add|build|check|configure|create|document|enable|extend|finish|fix|implement|inspect|investigate|measure|migrate|open|refactor|remove|replace|rerun|review|run|set up|test|try|update|validate|verify|write)\s+\S/i;

export function extractNextSteps(reply: string): NextStep[] {
  const steps: NextStep[] = [];
  const numbered = new Map<string, number>();
  let previous: number | undefined;
  let fence = "";
  for (const raw of reply.slice(0, 24000).split("\n")) {
    if (steps.length === 5) break;
    const line = raw.trim();
    if (!line) continue;
    const adjacent = previous;
    previous = undefined;
    if (fence) {
      if (line.startsWith(fence)) fence = "";
      continue;
    }
    if (/^(?:```|~~~)/.test(line)) {
      fence = line.slice(0, 3);
      continue;
    }
    if (line.length > 320 || /[\u202a-\u202e\u2066-\u2069]|[?:]$/.test(line)) continue;
    const match =
      /^(?:(?:(\d{1,2})[.)]|[-*•])\s+)?(?:\[ \]\s+)?(?:next steps?:\s*)?(?:(then|after that|after step (\d{1,2})),?\s+)?(.+)$/i.exec(
        line,
      );
    if (!match) continue;
    const [, number, link, ref, body] = match;
    const text = body.replace(/^\*\*([a-z ]+)\*\*/i, "$1").trim();
    if (
      !action.test(text) ||
      /\b(?:after|depends on|blocked by|once|unless|if)\b/i.test(text) ||
      steps.some((s) => s.text.toLowerCase() === text.toLowerCase())
    )
      continue;
    const after = ref ? numbered.get(ref) : link ? adjacent : undefined;
    if (link && !after) continue;
    const id = steps.length + 1;
    steps.push({ id, text, ...(after ? { after } : {}), status: "available" });
    if (number) numbered.set(number, id);
    previous = id;
  }
  return steps;
}

export function parseNextSteps(value: unknown): NextStepsRequest | null {
  if (!value || typeof value !== "object") return null;
  const { action, runId, conversationId, selected, confirmExtraUsage } = value as Record<
    string,
    unknown
  >;
  if (typeof runId !== "string" || !runId || typeof conversationId !== "string" || !conversationId)
    return null;
  if (action === "list") return { action, runId, conversationId };
  if (
    !Array.isArray(selected) ||
    !selected.length ||
    selected.length > 5 ||
    new Set(selected).size !== selected.length ||
    !selected.every((n) => Number.isInteger(n) && n >= 1 && n <= 5)
  )
    return null;
  if (action === "here") return { action, runId, conversationId, selected };
  if (action === "background" && confirmExtraUsage === true)
    return { action, runId, conversationId, selected, confirmExtraUsage };
  return null;
}

interface Caller {
  current: () => boolean;
  busy: () => boolean;
  here: (text: string) => void;
  prepare: () => Promise<(step: NextStep, prompt: string) => Promise<boolean>>;
}

export async function prepareNextWorkers(
  cwd: string,
  trees: string,
  launch: (dir: string, branch: string, prompt: string) => Promise<boolean>,
) {
  const root = await checkoutRoot(cwd);
  const head = root && (await headCommit(root));
  if (!root || !head) throw new Error("No commit");
  const relative = path.relative(root, trees);
  if (!(relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)))
    throw new Error("Unsafe worktree location");
  const dirs = new Map<string, string>();
  return async (step: NextStep, prompt: string) => {
    const branch = step.branch!;
    let dir = dirs.get(branch);
    if (!dir) {
      dir = await worktreePathFor(trees, root, branch);
      await runUserGit(["worktree", "add", "-b", branch, dir, head], root);
      dirs.set(branch, dir);
    }
    if ((await currentBranch(dir)) !== branch || (await headCommit(dir)) !== head) return false;
    return launch(dir, branch, prompt);
  };
}

async function runChain(chain: NextStep[], launch: Awaited<ReturnType<Caller["prepare"]>>) {
  const done = new Map<number, string>();
  for (const step of chain) {
    if (step.after && !done.has(step.after)) {
      step.status = "blocked";
      continue;
    }
    step.status = "running";
    const prerequisite = step.after ? `Completed in this worktree: ${done.get(step.after)}\n` : "";
    try {
      const ok = await launch(
        step,
        `${prerequisite}Perform only this selected next step: ${step.text}\nStay in this worktree. Do not commit, switch branches or delegate. Verify the result. End with a line STEP_COMPLETE only on success, otherwise report the blocker.`,
      );
      step.status = ok ? "completed" : "failed";
      if (ok) done.set(step.id, step.text);
    } catch {
      step.status = "failed";
    }
  }
}

export function createNextSteps() {
  const replies = new Map<
    string,
    { conversationId: string; text: string; steps?: NextStep[]; starting?: boolean }
  >();
  function remember(
    conversationId: string,
    text: string,
    runId: string = randomUUID(),
  ): NextStepsSource | undefined {
    if (!conversationId || text.trim().length < 160 || text.length > 24000) return;
    if (replies.size >= 16) replies.delete(replies.keys().next().value!);
    replies.set(runId, { conversationId, text });
    return { conversationId, runId };
  }
  async function request(body: NextStepsRequest, caller: Caller): Promise<NextStepsSnapshot> {
    const { runId, conversationId } = body;
    const reply = replies.get(runId);
    if (!reply || reply.conversationId !== conversationId || !caller.current())
      throw new Error("Expired reply");
    const steps = (reply.steps ??= extractNextSteps(reply.text));
    if (body.action !== "list") {
      const chosen = steps.filter((s) => body.selected.includes(s.id));
      if (
        reply.starting ||
        caller.busy() ||
        !chosen.length ||
        chosen.length !== body.selected.length ||
        chosen.some(
          (s) => s.status !== "available" || (s.after && !body.selected.includes(s.after)),
        )
      )
        throw new Error("Invalid selection");
      reply.starting = true;
      try {
        if (body.action === "here") {
          caller.here(
            "Run these selected next steps in order. Skip dependent steps if their prerequisite fails.\n" +
              chosen
                .map((s) => `${s.id}. ${s.after ? `After step ${s.after}: ` : ""}${s.text}`)
                .join("\n"),
          );
          for (const step of chosen) step.status = "sent";
        } else {
          const launch = await caller.prepare();
          if (!caller.current() || caller.busy() || replies.get(runId) !== reply)
            throw new Error("Session changed");
          // Only independent roots run concurrently. Descendants need their parent's edits.
          const chains = new Map<string, NextStep[]>();
          for (const step of chosen) {
            const branch = step.after
              ? steps[step.after - 1]!.branch!
              : `gg/next-${runId}-${step.id}`;
            step.branch = branch;
            step.status = "waiting";
            if (!chains.has(branch)) chains.set(branch, []);
            chains.get(branch)!.push(step);
          }
          for (const chain of chains.values()) void runChain(chain, launch);
        }
      } finally {
        reply.starting = false;
      }
    }
    return { runId, conversationId, steps: steps.map((step) => ({ ...step })) };
  }
  return { remember, request };
}
