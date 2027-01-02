import { useEffect, useRef } from "react";
import { FadeText } from "./FadeText";
import { FileIcon } from "./FileIcon";
import type { FileHit } from "./agent";
import { Icon } from "./Icon";
import {
  emptyMenuText,
  keepInputFocus,
  MenuEmptyRow,
  MenuLoadingRows,
  menuOptionId,
} from "./menu-rows";
import { useScrollEdges } from "./popover";

interface Props {
  files: readonly FileHit[];
  /** What was typed after `@`, for the empty row. */
  query?: string;
  /** The search for this query hasn't answered yet. */
  loading?: boolean;
  /** Highlighted index (driven by ↑/↓ in the input). */
  activeIndex: number;
  /** Whether the current query is empty (drives the header label). */
  isRecent: boolean;
  /** The listbox id the message box points at. */
  listId?: string;
  onSelect: (file: FileHit) => void;
  onHover: (index: number) => void;
  onConversation?: () => void;
}

/**
 * Upward file picker anchored to the chat input, opened by typing `@`. Mirrors
 * SlashMenu: bright basename + dimmed directory path, file-type icon. Keyboard nav
 * (↑/↓/Tab/Enter/Esc) lives in the input's onKeyDown; this is presentational.
 */
export function FileMentionMenu({
  files,
  query = "",
  loading = false,
  activeIndex,
  isRecent,
  listId = "composer-files",
  onSelect,
  onHover,
  onConversation,
}: Props): React.ReactElement {
  // Keep the active row scrolled into view as the selection moves. Skip the
  // first run (mount) so opening the menu never scrolls the page/transcript.
  const scrollRef = useRef<HTMLDivElement>(null);
  const onScroll = useScrollEdges(scrollRef, true);
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    scrollRef.current
      ?.querySelector(`.mention-item[data-idx="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  return (
    <div className="slash-menu">
      <div className="slash-menu-title" aria-hidden="true">
        {isRecent ? "Recent files" : "Files"}
      </div>
      <div
        ref={scrollRef}
        id={listId}
        className="pop-scroll slash-scroll"
        role="listbox"
        aria-label="Files"
        aria-busy={(loading && files.length === 0) || undefined}
        onScroll={onScroll}
      >
        {files.length === 0 &&
          !onConversation &&
          (loading ? <MenuLoadingRows /> : <MenuEmptyRow text={emptyMenuText("files", query)} />)}
        {files.map((file, i) => {
          const active = i === activeIndex;
          const dir = file.path.slice(0, file.path.length - file.name.length);
          return (
            <button
              key={file.path}
              type="button"
              id={menuOptionId(listId, i)}
              role="option"
              aria-selected={active}
              tabIndex={-1}
              data-idx={i}
              className={`slash-item mention-item${active ? " active" : ""}`}
              onMouseEnter={() => onHover(i)}
              onMouseDown={keepInputFocus}
              onClick={() => onSelect(file)}
            >
              <span className="menu-lead mention-icon">
                <FileIcon name={file.name} size={16} />
              </span>
              <FadeText className="mention-name">{file.name}</FadeText>
              {dir && <FadeText className="mention-dir">{dir}</FadeText>}
            </button>
          );
        })}
        {onConversation && (
          <button
            type="button"
            role="option"
            id={menuOptionId(listId, files.length)}
            aria-selected={activeIndex === files.length}
            tabIndex={-1}
            data-idx={files.length}
            className={`slash-item mention-item${activeIndex === files.length ? " active" : ""}`}
            onMouseEnter={() => onHover(files.length)}
            onMouseDown={keepInputFocus}
            onClick={onConversation}
          >
            <span className="menu-lead mention-icon">
              <Icon name="chat-dots" size={16} />
            </span>
            <span className="mention-name">Conversation…</span>
            <span className="mention-dir">This project</span>
          </button>
        )}
      </div>
    </div>
  );
}
