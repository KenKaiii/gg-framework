import { useEffect, useRef } from "react";
import type { ShellSuggestion } from "./agent";
import { FadeText } from "./FadeText";
import { keepInputFocus, menuOptionId } from "./menu-rows";
import { useScrollEdges } from "./popover";
import { shellSuggestionNote } from "./shell-menu";
import { SolarIcon } from "./SolarIcon";
import type { SolarIconName } from "./solar-icons";

interface Props {
  suggestions: readonly ShellSuggestion[];
  /** Highlighted index (driven by ↑/↓ in the input). */
  activeIndex: number;
  /** The listbox id the message box points at. */
  listId?: string;
  /** This project runs commands without asking; offer to turn that off. */
  trusted: boolean;
  onRevokeTrust: () => void;
  onSelect: (s: ShellSuggestion) => void;
  onHover: (index: number) => void;
}

/**
 * Upward command picker anchored to the chat input, opened by typing `!`.
 * Same chrome and keyboard model as the `@` file picker: commands the user ran
 * here (most used first), then ones that fit the project.
 */
export function ShellCommandMenu({
  suggestions,
  activeIndex,
  listId = "composer-shell-commands",
  trusted,
  onRevokeTrust,
  onSelect,
  onHover,
}: Props): React.ReactElement {
  const scrollRef = useRef<HTMLDivElement>(null);
  const onScroll = useScrollEdges(scrollRef, true);
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    scrollRef.current
      ?.querySelector(`.shell-menu-item[data-idx="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  return (
    <div className="slash-menu shell-commands">
      <div className="slash-menu-title" aria-hidden="true">
        Shell commands
      </div>
      <div
        ref={scrollRef}
        id={listId}
        className="pop-scroll slash-scroll"
        role="listbox"
        aria-label="Shell commands"
        onScroll={onScroll}
      >
        {suggestions.map((s, i) => {
          const active = i === activeIndex;
          const note = shellSuggestionNote(s);
          const icon: SolarIconName = s.count > 0 ? "history" : "prompt";
          return (
            <button
              key={s.command}
              type="button"
              id={menuOptionId(listId, i)}
              role="option"
              aria-selected={active}
              tabIndex={-1}
              data-idx={i}
              className={`slash-item mention-item shell-menu-item${active ? " active" : ""}`}
              onMouseEnter={() => onHover(i)}
              // Keep the caret in the input, as the other pickers do.
              onMouseDown={keepInputFocus}
              onClick={() => onSelect(s)}
            >
              <span className="menu-lead">
                <SolarIcon name={icon} size={16} />
              </span>
              <FadeText className="shell-menu-command">{s.command}</FadeText>
              {note && <FadeText className="shell-menu-note">{note}</FadeText>}
            </button>
          );
        })}
      </div>
      {trusted && (
        <div className="shell-menu-foot">
          Commands run here without asking.
          <button
            type="button"
            className="shell-menu-revoke"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onRevokeTrust}
          >
            Ask first instead
          </button>
        </div>
      )}
    </div>
  );
}
