/** What the user stopped a run with (sent with the cancel, kept in the transcript). */
export type StopSource = "esc" | "button" | "goal_pause" | "live_preview" | "phone" | "send_now";

/** The transcript's line for a run the user stopped, live and on reopen. */
export function stoppedText(source: string | null | undefined): string {
  switch (source) {
    case "esc":
      return "You stopped this run with Esc.";
    case "button":
      return "You stopped this run with the Stop button.";
    case "goal_pause":
      return "This run stopped when you paused the goal.";
    case "live_preview":
      return "You stopped this run from the live preview.";
    case "phone":
      return "You stopped this run from your phone.";
    case "captain":
      return "The captain stopped this run.";
    case "send_now":
      return "You stopped this run to send a queued message now.";
    default:
      return "You stopped this run.";
  }
}
