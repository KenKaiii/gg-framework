import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { NextStepsSource } from "./agent";
import { continuesSession } from "./session-continuations";
import { sessionKey } from "./session-marks";

// Unsent composer text, kept per session so switching sessions never carries
// one session's draft into another. Saved on this computer (localStorage), so
// a draft also survives a restart.

export const DRAFTS_KEY = "gg-composer-drafts";
/** The most drafts kept; the oldest go first. */
export const MAX_DRAFTS = 50;
const SAVE_DELAY_MS = 250;
/** Keys for a session with no file yet. */
export const NEW_DRAFT_PREFIX = "new:";
const NEW_PREFIX = NEW_DRAFT_PREFIX;

/**
 * Pure: whose draft the composer holds. A saved session is its file; a new one
 * (no file until its first message) is this window's new session in that folder.
 */
export function draftKey(
  state: { sessionPath?: string; cwd: string; mode: string } | null,
  windowLabel: string,
): string | null {
  if (!state) return null;
  const path = state.sessionPath?.trim();
  return path ? sessionKey(path) : `${NEW_PREFIX}${windowLabel}:${state.mode}:${state.cwd}`;
}

// Ordinary drafts keep their original string format. A reply address travels with its text.
type SavedDraft = string | { text: string; source: NextStepsSource };
const draftText = (draft: SavedDraft) => (typeof draft === "string" ? draft : draft.text);
const draftSource = (draft: SavedDraft) => (typeof draft === "string" ? undefined : draft.source);

export function readDrafts(storage: Storage): Record<string, SavedDraft> {
  try {
    const raw = JSON.parse(storage.getItem(DRAFTS_KEY) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(
      Object.entries(raw).filter(([, value]) => {
        if (typeof value === "string") return true;
        const draft = value as { text?: unknown; source?: NextStepsSource } | null;
        return (
          typeof draft?.text === "string" &&
          typeof draft.source?.conversationId === "string" &&
          typeof draft.source.runId === "string"
        );
      }),
    );
  } catch {
    return {};
  }
}

/** Pure: the drafts with `key` set to `text` (removed when empty), newest last, capped. */
export function withDraft(
  drafts: Readonly<Record<string, SavedDraft>>,
  key: string,
  draft: SavedDraft,
): Record<string, SavedDraft> {
  const next = { ...drafts };
  delete next[key];
  if (draftText(draft).trim() !== "") next[key] = draft;
  const keys = Object.keys(next);
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_DRAFTS))) delete next[old];
  return next;
}

function saveDraft(
  storage: Storage,
  key: string,
  text: string,
  source?: NextStepsSource,
  previous?: string,
): void {
  try {
    const drafts = readDrafts(storage);
    if (previous) delete drafts[previous];
    storage.setItem(
      DRAFTS_KEY,
      JSON.stringify(withDraft(drafts, key, source ? { text, source } : text)),
    );
  } catch {
    // Storage full or unavailable: the draft just isn't kept.
  }
}

/**
 * Keep the composer's text with its session: switching away saves it,
 * switching back brings it back. A new session that gets its file on its
 * first message keeps the draft being typed (it's the same session).
 */
export function useSessionDrafts(
  key: string | null,
  input: string,
  setInput: React.Dispatch<React.SetStateAction<string>>,
  storage: Storage = localStorage,
  opening = false,
) {
  const [source, setSource] = useState<NextStepsSource>();
  if (source && !/^@ken\b/i.test(input.trimStart())) setSource(undefined);
  const sourceRef = useRef(source);
  const ownerRef = useRef<string | null>(null);
  // Set while the window is between sessions (state cleared for a switch).
  const switchingRef = useRef(false);
  const inputRef = useRef(input);
  // Layout effects run before the effects below, so they see the latest text.
  useLayoutEffect(() => {
    inputRef.current = input;
    sourceRef.current = source;
  }, [input, source]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = (): void => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = null;
    if (ownerRef.current !== null)
      saveDraft(storage, ownerRef.current, inputRef.current, sourceRef.current);
  };

  // Restore before paint so a saved draft never flashes an empty prompt.
  useLayoutEffect(() => {
    if (key === null) {
      if (ownerRef.current !== null) switchingRef.current = true;
      return;
    }
    const owner = ownerRef.current;
    // A sidebar switch can supply the destination key before its session loads.
    const switching = opening || switchingRef.current;
    switchingRef.current = false;
    if (owner === key) return;
    if (owner === null) {
      ownerRef.current = key;
      if (inputRef.current === "") {
        const saved = readDrafts(storage)[key];
        if (saved) {
          setInput(draftText(saved));
          setSource(draftSource(saved));
        }
      }
      return;
    }
    const firstSave = !switching && owner.startsWith(NEW_PREFIX) && !key.startsWith(NEW_PREFIX);
    if (firstSave || continuesSession(owner, key)) {
      ownerRef.current = key;
      saveDraft(storage, key, inputRef.current, sourceRef.current, owner);
      return;
    }
    flush();
    ownerRef.current = key;
    const draft = readDrafts(storage)[key] ?? "";
    setInput(draftText(draft));
    setSource(draftSource(draft));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    if (ownerRef.current === null) return;
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(flush, SAVE_DELAY_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, source]);

  useEffect(() => {
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A Stop response may arrive after this window has switched sessions.
  const restore = useCallback(
    (text: string, reply?: NextStepsSource) => {
      if (!key || !text) return;
      const append = (prev: string) => (prev.trim() ? `${prev}\n\n${text}` : text);
      if (ownerRef.current && continuesSession(key, ownerRef.current)) {
        if (reply && !inputRef.current.trim()) setSource(reply);
        setInput(append);
      } else {
        const draft = readDrafts(storage)[key] ?? "";
        const previous = draftText(draft);
        saveDraft(storage, key, append(previous), previous.trim() ? draftSource(draft) : reply);
      }
    },
    [key, setInput, storage],
  );
  return { restore, source, setSource };
}
