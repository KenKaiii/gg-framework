import type { AgentTool } from "@kenkaiiii/gg-agent";
import { z } from "zod";
import { TLDR_REMINDER } from "../system-prompt.js";

const line = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[^\r\n]+$/);
const params = z.object({
  done: line.optional().describe("Latest confirmed result. Omit if nothing new is done."),
  now: line.describe("What you're doing or waiting on, in plain words."),
  next: line.optional().describe("Next concrete action, if known."),
});

export function createUpdateProgressTool(
  report: (update: z.infer<typeof params>) => void,
  tldr: () => boolean = () => false,
): AgentTool<typeof params> {
  return {
    name: "update_progress",
    description:
      "Refresh the live status under the chat. One short line per field, no markdown, secrets, commands or unverified claims. Does not complete plan steps.",
    parameters: params,
    async execute(update) {
      report(update);
      return tldr() ? `Status updated. ${TLDR_REMINDER}` : "Status updated.";
    },
  };
}
