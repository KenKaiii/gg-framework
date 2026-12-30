import type { Item } from "./transcript-item";

/** What Accept tells GG once the plan is approved (gg-engine's plan-handoff.ts sends the same). */
export const IMPLEMENT_PLAN_PROMPT =
  "The plan has been approved. Implement it now, following each step in order.";

const SESSION_TITLE_LIMIT = 60;

export function sessionTitleOf(
  prompt: string | null | undefined,
  fallback = "New session",
): string {
  const text = prompt?.replace(/\s+/g, " ").trim() ?? "";
  if (!text) return fallback;
  // Code points, so an emoji is never cut in half.
  const chars = Array.from(text);
  if (chars.length <= SESSION_TITLE_LIMIT) return text;
  return `${chars.slice(0, SESSION_TITLE_LIMIT).join("").trimEnd()}\u2026`;
}

/** The first prompt the user typed themselves (not an @Ken question). */
export function firstUserPrompt(items: readonly Item[]): string | null {
  for (const item of items) {
    if (
      item.kind === "user" &&
      !item.ken &&
      !item.kenSent &&
      item.prAnswer?.answer !== "ship" &&
      item.text.trim()
    )
      return item.text;
  }
  return null;
}

/**
 * What the first prompt shows as, for a session's title: its friendly label
 * when it has one (a checklist run, a slash command), so a hidden full prompt
 * is never put in the title row or the sidebar.
 */
export function firstPromptTitle(
  items: readonly Item[],
  saved?: string,
  sessionLabel?: string,
): string | null {
  // Only a persisted rename can override a command chip: a preview may be its hidden body.
  if (sessionLabel?.trim()) return sessionLabel;
  for (const item of items) {
    // A later prompt must not rename an accepted build or a partially recoverable transcript.
    if (
      item.kind === "compaction" ||
      (item.kind === "user" && item.text.trim() === IMPLEMENT_PLAN_PROMPT)
    ) {
      if (saved) return saved;
      continue;
    }
    if (item.kind === "user" && !item.ken && !item.kenSent && item.text.trim()) {
      if (item.prAnswer?.answer === "ship") return saved && saved !== item.text ? saved : "Ship it";
      // A saved name wins over ordinary history. Never expose an expanded command as its title.
      if (item.command || item.label) return item.label?.trim() || item.text;
      return saved || item.text;
    }
  }
  return null;
}
