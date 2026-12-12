import type { ReactNode } from "react";
import { SolarIcon } from "./SolarIcon";
import "./SidePanel.css";

/** A panel's header: its name and status, then a quiet close key (Escape closes it too). */
export function PanelHead({
  title,
  meta,
  actions,
  onClose,
}: {
  title: string;
  meta?: ReactNode;
  /** Keys for the whole panel (Stop all), beside the close key. */
  actions?: ReactNode;
  onClose: () => void;
}): React.ReactElement {
  return (
    <div className="deck-prow tool-head">
      <h2 className="tool-title">{title}</h2>
      {meta && <span className="deck-pm">{meta}</span>}
      <span className="deck-spacer" />
      {actions}
      <button
        type="button"
        className="key sp-icon"
        aria-label={`Close ${title}`}
        title="Close (Esc)"
        onClick={onClose}
      >
        <SolarIcon name="close" size={14} />
      </button>
    </div>
  );
}
