import type { AgentTool } from "@kenkaiiii/gg-agent";
import type { PlayRiskyKind } from "@kenkaiiii/gg-protocol";
import {
  ASK_USER_TIMEOUT_MS,
  type AskUserRequest,
  type AskUserResult,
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

const list = (items: readonly string[]): string => [...new Set(items)].join(" and ");

/**
 * Holds a Play coder's risky steps for the user's yes, whatever the job said,
 * unless the channel allows that kind or the user said yes for this job. A call
 * that takes several steps needs every one of them allowed.
 */
export function createRiskyGate(deps: RiskyGateDeps): (tool: AgentTool) => AgentTool {
  const { cwd, project, channelAllows, ask, onAnswered, log } = deps;
  // "This job" answers: every job opens a fresh coder session, so they last one job.
  const allowedThisJob = new Set<PlayRiskyKind>();
  const calls = riskyCalls(cwd);
  return (tool) => {
    if (!RISKY_TOOLS.has(tool.name)) return tool;
    return {
      ...tool,
      // Room for the user's answer on top of the tool's own time.
      timeoutMs: (tool.timeoutMs ?? 300_000) + ASK_USER_TIMEOUT_MS + 30_000,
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
        const { command } = args as { command?: unknown };
        const result = await ask({
          questions: [
            {
              id: "approve",
              kind: "choice",
              question: `Allow the ${project} coder: ${step}?`,
              detail: tool.name === "bash" && typeof command === "string" ? command : `In ${cwd}`,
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
        });
        onAnswered();
        const answer = result.action === "answer" ? riskyAnswer(result.answers.approve) : "reject";
        if (answer === "job") for (const kind of kinds) allowedThisJob.add(kind);
        if (answer !== "reject") {
          log("risky step approved", { step, project, for: answer });
          return run();
        }
        log("risky step blocked", { step, project, action: result.action });
        return `Error: Blocked by Play: the user didn't approve ${step}. Carry on without it and say so in your reply.`;
      },
    };
  };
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
