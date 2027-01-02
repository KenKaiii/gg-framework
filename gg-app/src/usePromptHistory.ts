import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from "react";

/**
 * Shell-style ↑/↓ prompt recall for the composer. App owns the history state;
 * these handlers are rebuilt each render so they read the current values.
 * Extracted from App.tsx.
 */
export function usePromptHistory({
  loadOlder,
  resyncPrompts,
  promptHistoryRef,
  historyDraftRef,
  historyIndex,
  setHistoryIndex,
  setInput,
  inputRef,
}: {
  loadOlder?: () => Promise<void>;
  resyncPrompts: MutableRefObject<string[] | null>;
  promptHistoryRef: MutableRefObject<string[]>;
  historyDraftRef: MutableRefObject<string>;
  historyIndex: number | null;
  setHistoryIndex: Dispatch<SetStateAction<number | null>>;
  setInput: Dispatch<SetStateAction<string>>;
  inputRef: RefObject<HTMLTextAreaElement | null>;
}) {
  // Record a sent prompt for ↑/↓ recall (skips consecutive duplicates, capped).
  function recordHistory(text: string): void {
    const h = promptHistoryRef.current;
    if (text && h[h.length - 1] !== text) {
      h.push(text);
      resyncPrompts.current?.push(text);
    }
    if (h.length > 200) h.shift();
    setHistoryIndex(null);
    historyDraftRef.current = "";
  }

  // Replace the input with a recalled history entry and park the caret at the end.
  function applyHistory(text: string): void {
    setInput(text);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) el.selectionStart = el.selectionEnd = el.value.length;
    });
  }

  // Walk prompt history with ↑ (dir -1, older) / ↓ (dir +1, newer). Returns true
  // when it consumed the key. Only triggers when the caret is on the first line
  // (↑) or last line (↓) so multi-line editing still moves the cursor normally.
  function navigateHistory(dir: -1 | 1, el: HTMLTextAreaElement): boolean {
    const hist = promptHistoryRef.current;
    const collapsed = el.selectionStart === el.selectionEnd;
    const caret = el.selectionStart ?? 0;
    if (dir === -1) {
      const onFirstLine = collapsed && !el.value.slice(0, caret).includes("\n");
      if (!onFirstLine) return false;
      if (!hist.length) {
        void loadOlder?.();
        return !!loadOlder;
      }
      if (historyIndex === null) {
        historyDraftRef.current = el.value;
        const idx = hist.length - 1;
        setHistoryIndex(idx);
        applyHistory(hist[idx]);
      } else if (historyIndex > 0) {
        const idx = historyIndex - 1;
        setHistoryIndex(idx);
        applyHistory(hist[idx]);
      }
      if ((historyIndex ?? hist.length) <= 1) void loadOlder?.();
      return true; // consume even at the oldest entry
    }
    if (historyIndex === null) return false; // not navigating — let ↓ move the caret
    const onLastLine = collapsed && !el.value.slice(caret).includes("\n");
    if (!onLastLine) return false;
    if (historyIndex < hist.length - 1) {
      const idx = historyIndex + 1;
      setHistoryIndex(idx);
      applyHistory(hist[idx]);
    } else {
      setHistoryIndex(null);
      applyHistory(historyDraftRef.current);
    }
    return true;
  }

  return { recordHistory, navigateHistory };
}
