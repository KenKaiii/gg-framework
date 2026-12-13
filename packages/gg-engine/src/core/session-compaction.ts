import crypto from "node:crypto";
import type { Message, Provider } from "@kenkaiiii/gg-ai";
import { getHistoryMessageVisibility } from "./session-history.js";
import { findUserSessionPrompt } from "./session-preview.js";
import {
  stampMessage,
  type SessionManager,
  type MessageEntry,
  type LabelEntry,
} from "./session-manager.js";

/** Stable identity for one compaction source, including internal provenance. */
export function sourceFingerprint(messages: readonly Message[]): string {
  const source = messages.filter((message) => message.role !== "system");
  return crypto.createHash("sha256").update(JSON.stringify(source)).digest("hex");
}

export async function appendMessagesToSession(
  sessionManager: SessionManager,
  sessionPath: string,
  messages: readonly Message[],
  startIndex = 0,
): Promise<void> {
  for (let i = startIndex; i < messages.length; i++) {
    const msg = messages[i];
    if (msg.role === "system") continue;
    await sessionManager.appendEntry(sessionPath, messageEntry(msg), { strict: true });
  }
}

function messageEntry(msg: Message): MessageEntry {
  return {
    type: "message",
    id: crypto.randomUUID(),
    parentId: null,
    // A checkpoint keeps each message's original time.
    timestamp: new Date(stampMessage(msg, Date.now())).toISOString(),
    message: msg,
  };
}

export function checkpointMetadata(
  parent: Awaited<ReturnType<SessionManager["load"]>>,
  source: readonly Message[],
) {
  return {
    conversationId: parent.header.conversationId ?? parent.header.id,
    generation: (parent.header.generation ?? 0) + 1,
    parentSessionId: parent.header.id,
    preview: parent.header.preview ?? findUserSessionPrompt(source),
    title: [...parent.entries]
      .reverse()
      .find((entry) => entry.type === "label")
      ?.label.trim(),
  };
}

export function visibleRetainedCount(messages: readonly Message[], retained: number): number {
  return retained === 0 ? 0 : getRestoredMessagesForDisplay(messages.slice(-retained)).length;
}

export async function createCompactedSessionCheckpoint(
  sessionManager: SessionManager,
  options: {
    cwd: string;
    provider: Provider;
    model: string;
    messages: readonly Message[];
    conversationId?: string;
    generation?: number;
    parentSessionId?: string;
    sourceFingerprint?: string;
    retainedMessageCount?: number;
    preview?: string;
    title?: string;
  },
): Promise<{ path: string; id: string }> {
  const initialEntries: (MessageEntry | LabelEntry)[] = options.messages
    .filter((msg) => msg.role !== "system")
    .map(messageEntry);
  if (options.title) {
    const titleEntry: LabelEntry = {
      type: "label",
      id: crypto.randomUUID(),
      parentId: null,
      timestamp: new Date().toISOString(),
      label: options.title,
    };
    initialEntries.push(titleEntry);
  }
  const session = await sessionManager.create(options.cwd, options.provider, options.model, {
    initialEntries,
    conversationId: options.conversationId,
    generation: options.generation,
    parentSessionId: options.parentSessionId,
    sourceFingerprint: options.sourceFingerprint,
    retainedMessageCount: options.retainedMessageCount,
    preview: options.preview ?? options.title,
  });
  return { path: session.path, id: session.id };
}

export function getRestoredMessagesForDisplay(messages: readonly Message[]): Message[] {
  return messages.filter(
    (message) => message.role !== "system" && getHistoryMessageVisibility(message) !== "hidden",
  );
}

export function formatRestoreInfoText(originalCount: number, restoredCount: number): string {
  if (originalCount === restoredCount) {
    return `↻ Restored session (${originalCount} messages)`;
  }
  return `↻ Restored compacted session (${originalCount} → ${restoredCount} messages)`;
}
