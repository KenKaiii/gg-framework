import { useEffect, type RefObject } from "react";

// ⌘ held alone (Ctrl elsewhere) numbers the first nine rows; ⌘1–9 opens one.

/** How long the key is held alone before the numbers show: a ⌘-shortcut or ⌘-click never flashes them. */
export const HOLD_MS = 350;
const ROWS = '.srow[data-glide^="s:"], .play-row';
const isMac = (): boolean => document.documentElement.classList.contains("platform-macos");

/** The modifier's name in `KeyboardEvent.key`, and how a hint names it. */
const modifier = (): { key: "Meta" | "Control"; label: string } =>
  isMac() ? { key: "Meta", label: "⌘" } : { key: "Control", label: "Ctrl+" };

/** Pure: the rows ⌘1–9 reach, top to bottom, leaving out any in a group folding shut. */
export function jumpRows(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(ROWS)]
    .filter((el) => !el.closest('[data-folding="closing"]'))
    .slice(0, 9);
}

/** Pure: the digit a ⌘+digit press asks for (1–9), or null. */
export function jumpDigit(e: Pick<KeyboardEvent, "key" | "code">): number | null {
  const m = /^Digit([1-9])$/.exec(e.code) ?? /^([1-9])$/.exec(e.key);
  return m ? Number(m[1]) : null;
}

function clearHints(root: HTMLElement): void {
  root.removeAttribute("data-jump-hints");
  for (const el of root.querySelectorAll<HTMLElement>("[data-jump-key]")) {
    el.removeAttribute("data-jump-key");
    el.style.removeProperty("--jump-key");
  }
}

function showHints(root: HTMLElement): void {
  const { label } = modifier();
  clearHints(root);
  const rows = jumpRows(root);
  if (rows.length === 0) return;
  rows.forEach((el, i) => {
    el.setAttribute("data-jump-key", `${label}${i + 1}`);
    // A string for `content:` on a part inside the row (attr() reads only its own element).
    el.style.setProperty("--jump-key", JSON.stringify(`${label}${i + 1}`));
  });
  root.setAttribute("data-jump-hints", "");
}

/**
 * Jump keys for a sidebar: holding ⌘ (Ctrl elsewhere) alone shows ⌘1–⌘9 on
 * its first nine rows; ⌘ plus a digit opens that row, even while the sidebar
 * is hidden. Any other key, a pointer press, letting go or leaving the window
 * takes the numbers away.
 */
export function useJumpKeys(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    let timer: number | undefined;
    const hide = (): void => {
      window.clearTimeout(timer);
      timer = undefined;
      if (root.current) clearHints(root.current);
    };
    const onDown = (e: KeyboardEvent): void => {
      const mod = modifier().key;
      const held = mod === "Meta" ? e.metaKey : e.ctrlKey;
      const other = mod === "Meta" ? e.ctrlKey : e.metaKey;
      if (e.key === mod && !e.altKey && !e.shiftKey && !other) {
        if (e.repeat || timer !== undefined) return;
        timer = window.setTimeout(() => {
          if (root.current) showHints(root.current);
        }, HOLD_MS);
        return;
      }
      hide();
      const digit = held && !e.altKey && !e.shiftKey && !other ? jumpDigit(e) : null;
      const box = root.current;
      if (digit === null || !box || e.defaultPrevented) return;
      const row = jumpRows(box)[digit - 1];
      if (!row) return;
      e.preventDefault();
      row.click();
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", hide);
    window.addEventListener("pointerdown", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      hide();
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", hide);
      window.removeEventListener("pointerdown", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, [root]);
}
