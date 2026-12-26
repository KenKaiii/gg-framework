import type { AgentTool } from "@kenkaiiii/gg-agent";
import type { PlayRiskyKind } from "@kenkaiiii/gg-protocol";
import {
  ASK_USER_PLAY_DEADLINE_MS,
  type AskUserRequest,
  type AskUserResult,
  type LateAskAnswer,
} from "@kenkaiiii/gg-engine/internal/core/ask-user.js";
import { RISKY_KIND_NAMES, riskyAnswer } from "./risky-steps.js";
import { RISKY_TOOLS, riskyCalls } from "./risky-tool-call.js";

export interface RiskyGateDeps {
  cwd: string;
  /** The project's name, as the approval card says it. */
  project: string;
  /** Read at each risky step, so a switch flipped mid-job applies to the next one. */
  channelAllows: (kind: PlayRiskyKind) => Promise<boolean>;
  ask: (request: AskUserRequest) => Promise<AskUserResult>;
  onAnswered: () => void;
  log: (message: string, data: Record<string, unknown>) => void;
}

export interface RiskyGate {
  wrap: (tool: AgentTool) => AgentTool;
  /**
   * Take an answer that came after the step was already handed back, so a late
   * yes counts. Returns what to tell the coder; undefined when the question
   * wasn't this gate's.
   */
  lateAnswer: (late: LateAskAnswer) => string | undefined;
}

/** A question nobody answered in time, and the call it was for. */
interface UnansweredStep {
  call: string;
  command: string | null;
  kinds: PlayRiskyKind[];
  step: string;
}

const list = (items: readonly string[]): string => [...new Set(items)].join(" and ");

/**
 * Holds a Play coder's risky steps for the user's yes, whatever the job said,
 * unless the channel allows that kind or the user said yes for this job. A call
 * that takes several steps needs every one of them allowed.
 */
export function createRiskyGate(deps: RiskyGateDeps): RiskyGate {
  const { cwd, project, channelAllows, ask, onAnswered, log } = deps;
  // "This job" answers: every job opens a fresh coder session, so they last one job.
  const allowedThisJob = new Set<PlayRiskyKind>();
  // Late "Allow once" answers: the exact call each was for, and the kinds it covers.
  const allowedOnce = new Map<string, PlayRiskyKind[]>();
  // By the question's own array, which the ask bridge hands back with a late answer.
  const unanswered = new WeakMap<object, UnansweredStep>();
  const calls = riskyCalls(cwd);
  const lateAnswer = (late: LateAskAnswer): string | undefined => {
    const asked = unanswered.get(late.prompt.questions);
    if (!asked) return undefined;
    unanswered.delete(late.prompt.questions);
    const { call, command, kinds, step } = asked;
    const answer = riskyAnswer(late.answers.approve);
    log("risky step answered late", { step, project, answer });
    if (answer === "reject") return `The user said no to ${step}. Leave it undone and say so.`;
    const after =
      "Then finish what depended on it. Your final message replaces your earlier reply.";
    if (answer === "job") {
      for (const kind of kinds) allowedThisJob.add(kind);
      return `The user has now approved ${step}, and every step of the same kind until this job ends: it won't ask again. Check that nothing it relies on has changed, then run it. ${after}`;
    }
    allowedOnce.set(call, kinds);
    const exact = command === null ? "" : `\n\nThe approved command:\n${command}`;
    return `The user has now approved ${step}, once. Check that nothing it relies on has changed, then make exactly the same call again with nothing added: a different one asks again. ${after}${exact}`;
  };
  const wrap = (tool: AgentTool): AgentTool => {
    if (!RISKY_TOOLS.has(tool.name)) return tool;
    return {
      ...tool,
      // Room for the user's answer on top of the tool's own time.
      timeoutMs: (tool.timeoutMs ?? 300_000) + ASK_USER_PLAY_DEADLINE_MS + 30_000,
      execute: async (args, context) => {
        const run = () => calls.run(tool.name, args, () => tool.execute(args, context));
        const found = await calls.check(tool.name, args);
        if (found.length === 0) return run();
        const held = [];
        for (const step of found) {
          if (!allowedThisJob.has(step.kind) && !(await channelAllows(step.kind))) held.push(step);
        }
        if (held.length === 0) {
          log("risky step already allowed", { step: list(found.map((s) => s.label)), project });
          return run();
        }
        const kinds = held.map((s) => s.kind);
        const step = list(held.map((s) => s.label));
        const said = (args as { command?: unknown }).command;
        const command = tool.name === "bash" && typeof said === "string" ? said : null;
        const call = `${tool.name}\n${command ?? JSON.stringify(args)}`;
        const once = allowedOnce.get(call);
        if (once && kinds.every((kind) => once.includes(kind))) {
          allowedOnce.delete(call);
          log("risky step approved", { step, project, for: "once" });
          return run();
        }
        const request: AskUserRequest = {
          questions: [
            {
              id: "approve",
              kind: "choice",
              question: `Allow the ${project} coder: ${step}?`,
              detail: command ?? `In ${cwd}`,
              options: [
                { label: "Reject", value: "reject" },
                {
                  label: "This job",
                  value: "job",
                  hint: `Allow ${list(kinds.map((k) => RISKY_KIND_NAMES[k]))} until this job ends`,
                },
                { label: "Allow once", value: "once", recommended: true },
              ],
            },
          ],
        };
        const result = await ask(request);
        onAnswered();
        const answer = result.action === "answer" ? riskyAnswer(result.answers.approve) : "reject";
        if (answer === "job") for (const kind of kinds) allowedThisJob.add(kind);
        if (answer !== "reject") {
          log("risky step approved", { step, project, for: answer });
          return run();
        }
        log("risky step blocked", { step, project, action: result.action });
        if (result.action === "deferred") {
          unanswered.set(request.questions, { call, command, kinds, step });
          return `Error: Blocked by Play: the user hasn't answered yet, so ${step} didn't run. Carry on without it, and say in your reply that it's waiting for their approval. The question stays open until you ask another: if they answer it later, you'll be told and can run it then.`;
        }
        return `Error: Blocked by Play: the user didn't approve ${step}. Carry on without it and say so in your reply.`;
      },
    };
  };
  return { wrap, lateAnswer };
}

/** Set on a Play coder's helper agents, which run as processes of their own. */
export const PLAY_HELPER_ENV: Readonly<Record<string, string>> = { GG_PLAY_HELPER: "1" };

/**
 * The gate inside a helper agent. It has no user to ask, so a risky step is
 * refused and handed back to the coder, whose own gate asks.
 */
export function playHelperGate(
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
): ((tool: AgentTool) => AgentTool) | undefined {
  if (env.GG_PLAY_HELPER !== PLAY_HELPER_ENV.GG_PLAY_HELPER) return undefined;
  const calls = riskyCalls(cwd);
  return (tool) => {
    if (!RISKY_TOOLS.has(tool.name)) return tool;
    return {
      ...tool,
      execute: async (args, context) => {
        const run = () => calls.run(tool.name, args, () => tool.execute(args, context));
        const found = await calls.check(tool.name, args);
        if (found.length === 0) return run();
        return `Error: Blocked by Play: a helper agent can't take this step (${list(found.map((s) => s.label))}). Nothing ran. Finish the rest, and say in your reply that the coder has to run it.`;
      },
    };
  };
}
