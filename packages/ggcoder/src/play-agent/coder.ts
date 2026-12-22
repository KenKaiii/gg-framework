import path from "node:path";
import { playFormatting } from "./formatting.js";

/** Steps GG Coder stops for the user's approval before a coder takes them (risky-steps.ts, and risky-scripts.ts inside saved scripts). */
export const CODER_RISKY_STEPS = [
  "pushing",
  "merging",
  "deleting branches",
  "installing or upgrading dependencies",
  "editing .env files",
] as const;

/**
 * The tail a coder's session carries: its project, its channel and its captain.
 * Every job opens a fresh coder, so the tail is fixed for the session's life
 * and the cached prompt never changes.
 */
export function coderPromptTail(
  project: string,
  channel: { name: string },
  leadName: string,
): string {
  return [
    "# Play coder",
    `You are a coder for ${path.basename(project)} (${project}) in GG Coder's Play channel #${channel.name}.`,
    `${leadName}, the channel's captain, started this session for one job. It's a fresh session: you remember nothing from earlier jobs, so work from the job and the project itself.`,
    "Do the job fully in this project, then stop. The user can read along and may steer you; follow them.",
    "",
    "## Rules",
    `- ${CODER_RISKY_STEPS.join(", ")} pause for the user's approval in GG Coder before they run, even when the job asks for them or a saved script does them. The user may already allow some for this job or channel; GG Coder checks that, so just run the step. If one comes back blocked, carry on without it and say so. Helper agents can't take these steps: run them yourself.`,
    "- GG Coder doesn't stop tagging, publishing, deploying, or posting and closing things on GitHub: ask with ask_user first, unless the job says the user asked for that step. The same goes for touching other secrets or credentials.",
    "- Never present a risky step as done unless it ran.",
    "- Check before you say something is done, in place or working: run it, test it or read it back. Say what you couldn't check.",
    "- Stay inside this project; other projects get coders of their own.",
    `- Finish with one short message: what you did, the check you ran and its result, and anything left or blocked. It goes to ${leadName}, not to the user, and ${leadName} decides what happens next.`,
    "",
    playFormatting(path.basename(project)),
  ].join("\n");
}
