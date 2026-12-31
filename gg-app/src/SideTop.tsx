import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";

/** The shortcut modifier as drawn on a key hint, and as aria-keyshortcuts names it. */
export function modKey(): { glyph: string; aria: string } {
  return document.documentElement.classList.contains("platform-macos")
    ? { glyph: "⌘", aria: "Meta" }
    : { glyph: "Ctrl+", aria: "Control" };
}

// The same list owns the field and its key, even when the key moves to the narrow title row.
export const SearchSlot = createContext<{
  slot: HTMLElement | null;
  reveal: (() => void) | null;
} | null>(null);

export interface SideTopProps {
  /** The New row (the rail's + while a list is beside it), named for the mode. */
  readonly onNew?: (event?: MouseEvent) => void;
  readonly newLabel?: string;
  /** On the new-session page: the New row is the current place. */
  readonly newCurrent?: boolean;
  /** What a screen reader hears for the search field. */
  readonly searchLabel: string;
  readonly query: string;
  readonly onQuery: (query: string) => void;
}

/** A sidebar's top: New, then Search, each a labelled row with its shortcut. */
export function SideTop({
  onNew,
  newLabel = "New session",
  newCurrent = false,
  searchLabel,
  query,
  onQuery,
}: SideTopProps): React.ReactElement {
  const mod = modKey();
  const shell = useContext(SearchSlot);
  const fieldId = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const expanded = !shell || open || query !== "";
  const reveal = shell?.reveal;
  const show = useCallback(() => {
    reveal?.();
    setOpen(true);
    if (!reveal) searchRef.current?.focus({ preventScroll: true });
  }, [reveal]);
  const dismiss = (): void => {
    if (query) onQuery("");
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  // Wait for both the list and the field to lose inert, not for the slide to finish.
  useLayoutEffect(() => {
    if (open && !reveal) searchRef.current?.focus({ preventScroll: true });
  }, [open, reveal]);
  useEffect(() => {
    if (!shell) return;
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "k")
        return;
      e.preventDefault();
      show();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shell, show]);
  useEffect(() => {
    if (!shell || !open || query) return;
    // Blur runs on pointer-down: folding then would move the row before its click lands.
    const outside = (e: Event): void => {
      if (!(e.target instanceof Node)) return;
      if (button.current?.contains(e.target) || searchRef.current?.labels?.[0]?.contains(e.target))
        return;
      setOpen(false);
    };
    window.addEventListener("click", outside, true);
    return () => window.removeEventListener("click", outside, true);
  }, [shell, open, query]);
  return (
    <>
      {shell?.slot &&
        createPortal(
          <button
            ref={button}
            type="button"
            className="ghost"
            aria-label={searchLabel}
            title={`${searchLabel} (${mod.glyph}K)`}
            aria-keyshortcuts={`${mod.aria}+K`}
            aria-controls={fieldId}
            aria-expanded={expanded && !reveal}
            onMouseDown={(e) => e.preventDefault()}
            onClick={open && !reveal ? dismiss : show}
          >
            <Icon name="find" />
          </button>,
          shell.slot,
        )}
      <div className="side-top" id={fieldId} inert={!expanded} aria-hidden={!expanded}>
        {onNew && (
          <button
            type="button"
            className="side-new"
            aria-current={newCurrent ? "true" : undefined}
            aria-keyshortcuts={`${mod.aria}+N`}
            onClick={onNew}
          >
            <Icon name="add" />
            <span className="trunc">{newLabel}</span>
            <kbd className="side-key" aria-hidden="true">{`${mod.glyph}N`}</kbd>
          </button>
        )}
        <label className="side-search">
          <Icon name="find" />
          <span className="sr-only">{searchLabel}</span>
          <input
            ref={searchRef}
            type="search"
            placeholder="Title, branch, status, #"
            title="Search by title, branch, working, waiting, failed or #number"
            value={query}
            aria-keyshortcuts={`${mod.aria}+K`}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.preventDefault();
              e.stopPropagation();
              if (query) onQuery("");
              else if (shell) dismiss();
              else e.currentTarget.blur();
            }}
          />
          {query === "" && <kbd className="side-key" aria-hidden="true">{`${mod.glyph}K`}</kbd>}
        </label>
      </div>
    </>
  );
}
