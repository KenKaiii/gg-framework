import { useCallback, useState } from "react";
import { hashKey } from "./critter-sprites";

// Open/closed choices the user made, by key. Rows remount when the window
// switches session or mode (and as the transcript windows rows in and out), so
// the choice lives here, for as long as the window does.
const choices = new Map<string, boolean>();
const CHOICES_MAX = 1000;

/** The user's last open/closed choice for `key`, if they made one. */
export function rememberedChoice(key: string): boolean | undefined {
  return choices.get(key);
}

/** Remember the user's open/closed choice for `key`; the oldest go first past the cap. */
export function rememberChoice(key: string, open: boolean): void {
  choices.delete(key);
  choices.set(key, open);
  if (choices.size > CHOICES_MAX) choices.delete(choices.keys().next().value!);
}

/** Forget every choice (tests that render the same content twice). */
export function forgetChoices(): void {
  choices.clear();
}

/** A key for content with no id of its own: what it is, its length and a hash of it. */
export function contentKey(kind: string, text: string): string {
  return `${kind}:${text.length}:${hashKey(text)}`;
}

/**
 * `useState` for an open/closed toggle that keeps the user's choice when the
 * component remounts. A null key remembers nothing.
 */
export function useRememberedToggle(
  key: string | null,
  initial: boolean,
): [boolean, (next: boolean | ((was: boolean) => boolean)) => void] {
  const [open, setOpen] = useState(() => (key === null ? undefined : choices.get(key)) ?? initial);
  const set = useCallback(
    (next: boolean | ((was: boolean) => boolean)) => {
      setOpen((was) => {
        const value = typeof next === "function" ? next(was) : next;
        if (key !== null) rememberChoice(key, value);
        return value;
      });
    },
    [key],
  );
  return [open, set];
}
