import type { Message, MessageProvenance } from "@kenkaiiii/gg-ai";
import type { AppMarkerPayload } from "./session-manager.js";
import { isNotificationText } from "./steering.js";

const COMPACTION_SUMMARY_PREFIX = "[Previous conversation summary]";
const AUTOPILOT_PROMPT_PREFIX =
  "[Autopilot] This turn was triggered by Ken, GG Coder's automated reviewer";
const STEERING_PREFIX_START = "[The user added this while you were working";

/** Extract visible text from a persisted message content value. */
export function extractSessionText(content: Message["content"] | unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block) => {
      if (!block || typeof block !== "object" || !("text" in block)) return "";
      const text = (block as { text?: unknown }).text;
      return typeof text === "string" ? text : "";
    })
    .filter(Boolean)
    .join(" ");
}

/**
 * Return user-authored prompt text suitable for a stable session title.
 * Compaction summaries, Ken's autopilot injections and pushed background-status
 * updates are model-owned context, not new conversations, so they must never
 * replace the user's title — a session called "Background process c1c45a8d
 * (pnpm dev) exited with code 0" is unfindable.
 */
export function getUserSessionPrompt(
  content: Message["content"] | unknown,
  provenance?: MessageProvenance,
): string | null {
  if (provenance && provenance.source !== "human") return null;
  let text = extractSessionText(content).trim();
  if (!text) return null;
  if (
    !provenance &&
    (text.startsWith(COMPACTION_SUMMARY_PREFIX) ||
      text.startsWith(AUTOPILOT_PROMPT_PREFIX) ||
      isNotificationText(text))
  ) {
    return null;
  }

  // The list is drawn before the app can recover the transcript's button labels.
  const checklist = text
    .match(
      /^# Checklist: ([^\r\n]{1,200})\r?\n\r?\nCheck this project for one item of its health checklist and report in plain words\./,
    )?.[1]
    ?.trim();
  if (checklist) return `Checking ${checklist}`;
  if (text.startsWith("Initialize git for this project and publish it to GitHub."))
    return "Initializing Git…";

  // A queued steering note is still user-authored; remove only its machine frame.
  if (text.startsWith(STEERING_PREFIX_START)) {
    const closing = text.indexOf("]\n\n");
    if (closing >= 0) text = text.slice(closing + 3).trim();
  }
  return text || null;
}

export function findUserSessionPrompt(
  messages: readonly Message[],
  markers: readonly AppMarkerPayload[] = [],
): string {
  let count = 0;
  for (const message of messages) {
    if (message.role === "system") continue;
    count++;
    if (message.role !== "user") continue;
    const text = getUserSessionPrompt(message.content, message.provenance);
    if (!text) continue;
    const command = markers.find(
      (marker) => marker.kind === "user_hint" && marker.afterMessageCount === count,
    )?.data.command;
    return typeof command === "string" && command.trim() ? command.trim() : text;
  }
  return "";
}
