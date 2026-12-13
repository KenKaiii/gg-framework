import type { Item } from "./transcript-item";

/** What Accept tells GG once the plan is approved (gg-engine's plan-handoff.ts sends the same). */
export const IMPLEMENT_PLAN_PROMPT =
  "The plan has been approved. Implement it now, following each step in order.";

/** How much of the first prompt a chat's title shows. */
export const CHAT_TITLE_LIMIT = 10;

/** A chat's title: its first prompt cut to {@link CHAT_TITLE_LIMIT} characters. */
export function chatTitle(prompt: string | null | undefined): string {
  const text = prompt?.replace(/\s+/g, " ").trim() ?? "";
  if (!text) return "New chat";
  // Code points, so an emoji is never cut in half.
  const chars = Array.from(text);
  if (chars.length <= CHAT_TITLE_LIMIT) return text;
  return `${chars.slice(0, CHAT_TITLE_LIMIT).join("").trimEnd()}\u2026`;
}

/** The first prompt the user typed themselves (not an @Ken question). */
export function firstUserPrompt(items: readonly Item[]): string | null {
  for (const item of items) {
    if (item.kind === "user" && !item.ken && !item.kenSent && item.text.trim()) return item.text;
  }
  return null;
}

/**
 * What the first prompt shows as, for a session's title: its friendly label
 * when it has one (a checklist run, a slash command), so a hidden full prompt
 * is never put in the title row or the sidebar.
 */
export function firstPromptTitle(items: readonly Item[], saved?: string): string | null {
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
      return item.label?.trim() || item.text;
    }
  }
  return null;
}
