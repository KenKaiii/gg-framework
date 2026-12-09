import { useEffect, useRef } from "react";
import type { SlashCommand } from "./agent";
import { FadeText } from "./FadeText";
import { emptyMenuText, keepInputFocus, MenuEmptyRow, menuOptionId } from "./menu-rows";
import { useScrollEdges } from "./popover";
import { SolarIcon } from "./SolarIcon";
import type { SolarIconName } from "./solar-icons";

/** A row of the `/` menu: an agent command, or one the app runs itself. */
export type MenuCommand = SlashCommand & { icon?: SolarIconName };

interface Props {
  commands: readonly MenuCommand[];
  /** What was typed after `/`, for the empty row. */
  query?: string;
  /** Highlighted index (driven by ↑/↓ in the input). */
  activeIndex: number;
  /** The listbox id the message box points at. */
  listId?: string;
  onSelect: (command: MenuCommand) => void;
  onHover: (index: number) => void;
}

/**
 * Upward command palette anchored to the chat input. Lists the slash
 * commands matching the current `/prefix`: glyph, `/name`, description. Keyboard
 * nav (↑/↓/Enter/Esc) lives in the input's onKeyDown; this is presentational.
 */
export function SlashMenu({
  commands,
  query = "",
  activeIndex,
  listId = "composer-commands",
  onSelect,
  onHover,
}: Props): React.ReactElement {
  const scrollRef = useRef<HTMLDivElement>(null);
  const onScroll = useScrollEdges(scrollRef, true);
  // Keep the active row scrolled into view as the selection moves.
  useEffect(() => {
    scrollRef.current
      ?.querySelector(`.slash-item[data-idx="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  return (
    <div className="slash-menu slash-commands">
      <div className="slash-menu-title" aria-hidden="true">
        Commands
      </div>
      <div
        ref={scrollRef}
        id={listId}
        className="pop-scroll slash-scroll"
        role="listbox"
        aria-label="Commands"
        onScroll={onScroll}
      >
        {commands.length === 0 && <MenuEmptyRow text={emptyMenuText("commands", query)} />}
        {commands.map((cmd, i) => {
          const active = i === activeIndex;
          return (
            <button
              key={cmd.name}
              type="button"
              id={menuOptionId(listId, i)}
              role="option"
              aria-selected={active}
              tabIndex={-1}
              data-idx={i}
              className={`slash-item${active ? " active" : ""}`}
              onMouseEnter={() => onHover(i)}
              onMouseDown={keepInputFocus}
              onClick={() => onSelect(cmd)}
            >
              <span className="menu-lead">
                <SolarIcon name={cmd.icon ?? "prompt"} size={16} />
              </span>
              <FadeText className="slash-name">{`/${cmd.name}`}</FadeText>
              <FadeText className="slash-desc">{cmd.description}</FadeText>
            </button>
          );
        })}
      </div>
    </div>
  );
}
