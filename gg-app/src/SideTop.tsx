import type { KeyboardEvent, MouseEvent, Ref } from "react";
import { SolarIcon } from "./SolarIcon";

/** The shortcut modifier as drawn on a key hint, and as aria-keyshortcuts names it. */
export function modKey(): { glyph: string; aria: string } {
  return document.documentElement.classList.contains("platform-macos")
    ? { glyph: "⌘", aria: "Meta" }
    : { glyph: "Ctrl+", aria: "Control" };
}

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
  readonly onSearchKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  readonly searchRef?: Ref<HTMLInputElement>;
}

/** A sidebar's top: New, then Search, each a labelled row with its shortcut. */
export function SideTop({
  onNew,
  newLabel = "New session",
  newCurrent = false,
  searchLabel,
  query,
  onQuery,
  onSearchKeyDown,
  searchRef,
}: SideTopProps): React.ReactElement {
  const mod = modKey();
  return (
    <div className="side-top">
      {onNew && (
        <button
          type="button"
          className="side-new"
          aria-current={newCurrent ? "true" : undefined}
          aria-keyshortcuts={`${mod.aria}+N`}
          onClick={onNew}
        >
          <SolarIcon name="add" />
          <span className="trunc">{newLabel}</span>
          <kbd className="side-key" aria-hidden="true">{`${mod.glyph}N`}</kbd>
        </button>
      )}
      <label className="side-search">
        <SolarIcon name="find" />
        <span className="sr-only">{searchLabel}</span>
        <input
          ref={searchRef}
          type="search"
          placeholder="Search"
          value={query}
          aria-keyshortcuts={`${mod.aria}+K`}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={onSearchKeyDown}
        />
        {query === "" && <kbd className="side-key" aria-hidden="true">{`${mod.glyph}K`}</kbd>}
      </label>
    </div>
  );
}
