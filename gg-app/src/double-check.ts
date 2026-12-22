import { useSyncExternalStore } from "react";
import type { Item } from "./transcript-item";

// Double-check: on this computer and shared by every window (localStorage).
const KEY = "gg.double-check";
let cache: boolean | null = null;
const listeners = new Set<() => void>();

/** What an empty message box sends while Double-check is on. */
export const DOUBLE_CHECK_PROMPT =
  "Is everything clear? Have you done everything I've asked for in this conversation?";

function read(): boolean {
  if (cache !== null) return cache;
  try {
    cache = localStorage.getItem(KEY) === "1";
  } catch {
    cache = false;
  }
  return cache;
}

export function isDoubleCheckOn(): boolean {
  return read();
}

export function setDoubleCheck(on: boolean): void {
  cache = on;
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    // Storage full or blocked: the switch still holds for this window.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent): void => {
    // A null key is a whole-storage clear.
    if (event.key !== null && event.key !== KEY) return;
    cache = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useDoubleCheck(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}

const CONVERSATION = new Set<Item["kind"]>(["user", "assistant", "task", "compaction"]);

/** Something was asked or answered here; notices and `!` commands alone don't count. */
export function hasConversation(items: readonly Item[]): boolean {
  return items.some((item) => CONVERSATION.has(item.kind));
}

/** The prompt Enter or the send key sends from this message box, or null when it behaves as usual. */
export function doubleCheckPrompt(box: {
  on: boolean;
  /** A Code session: not Chat, Motion, a Goal or Play. */
  code: boolean;
  /** The session has a conversation to check; a new one has nothing to ask about. */
  started: boolean;
  /** Nothing is running or waiting on an answer; mid-run the send key is Stop. */
  idle: boolean;
  /** Nothing typed, attached, mentioned or picked. */
  empty: boolean;
}): string | null {
  return box.on && box.code && box.started && box.idle && box.empty ? DOUBLE_CHECK_PROMPT : null;
}
