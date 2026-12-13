import { z } from "zod";
import type { AgentTool } from "@kenkaiiii/gg-agent";

const EnterPlanParams = z.object({
  reason: z.string().optional(),
});

export function createEnterPlanTool(
  onEnterPlan: (reason?: string) => void | Promise<void>,
): AgentTool<typeof EnterPlanParams> {
  return {
    name: "enter_plan",
    description:
      "Enter read-only plan mode: research, then write a plan for the user to approve. Requested changes only, never discussions.",
    parameters: EnterPlanParams,
    executionMode: "sequential",
    async execute({ reason }) {
      await onEnterPlan(reason);
      return (
        "Plan mode is on. Use only read-only bash and helpers. Write only .gg/plans/<name>.md, " +
        "end with numbered '## Steps', then call exit_plan with its path for approval."
      );
    },
  };
}
