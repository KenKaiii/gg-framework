/** The id of row `index` in a composer menu's listbox, for aria-activedescendant. */
export function menuOptionId(listId: string, index: number): string {
  return `${listId}-opt-${index}`;
}

/** "No files matching “q”", or "No files found" before anything is typed. */
export function emptyMenuText(noun: string, query: string): string {
  return query ? `No ${noun} matching “${query}”` : `No ${noun} found`;
}

/** The single row a composer menu shows when nothing matches. */
export function MenuEmptyRow({ text }: { text: string }): React.ReactElement {
  return (
    <div className="menu-empty" role="status">
      {text}
    </div>
  );
}

/** Placeholder rows while a search is still on its way. */
export function MenuLoadingRows(): React.ReactElement {
  return (
    <div className="menu-loading" role="status" aria-label="Loading">
      {[0, 1, 2].map((i) => (
        <div key={i} className="menu-placeholder" aria-hidden="true">
          <span className="menu-placeholder-lead" />
          <span className="menu-placeholder-name" />
          <span className="menu-placeholder-detail" />
        </div>
      ))}
    </div>
  );
}

/** Keeps the caret in the message box when a row is clicked. */
export function keepInputFocus(e: React.MouseEvent): void {
  e.preventDefault();
}
