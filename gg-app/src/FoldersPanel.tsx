import { SolarIcon } from "./SolarIcon";
import "./SidePanel.css";

/**
 * The folders added with "Add folder", one 28px row each (name, then the
 * folder it sits in), with a key to drop it again on hover or focus.
 * Opened by "Remove folder" in the More panel.
 */
export function FoldersPanel({
  roots,
  busy,
  onRemove,
}: {
  roots: readonly string[];
  /** The folder being removed right now, if any. */
  busy: string | null;
  onRemove: (root: string) => void;
}): React.ReactElement {
  if (roots.length === 0) return <p className="deck-note">No folders added.</p>;
  return (
    <ul className="sp-list folders-list" aria-label="Added folders">
      {roots.map((root) => {
        const trimmed = root.replace(/[\\/]+$/, "");
        const name = trimmed.split(/[\\/]/).filter(Boolean).pop() ?? root;
        const parent = trimmed.slice(0, trimmed.length - name.length).replace(/[\\/]+$/, "");
        return (
          <li key={root}>
            <div className="sp-row" data-dust="" title={root}>
              <span className="sp-row-icon" aria-hidden="true">
                <SolarIcon name="folder" size={14} />
              </span>
              <span className="sp-row-text">
                <span className="sp-row-name">{name}</span>
                {parent && <span className="sp-row-detail">{parent}</span>}
              </span>
              <span className="sp-row-acts">
                <button
                  type="button"
                  className="key sp-icon"
                  aria-label={`Remove ${name}`}
                  title="Remove"
                  disabled={busy !== null}
                  onClick={() => onRemove(root)}
                >
                  <SolarIcon name="trash" size={14} />
                </button>
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
