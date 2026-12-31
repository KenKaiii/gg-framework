import { memo, useState } from "react";
import { FoldGroup } from "./FoldGroup";
import { StatusGlyph } from "./StatusGlyph";
import type { RequestRow } from "./needs-you";

export interface Inbox {
  rows: readonly RequestRow[];
  current: string | null;
  open: (key: string) => void;
  next: () => void;
  back?: () => void;
}

export const NeedsYou = memo(function NeedsYou({ rows, current, open, next, back }: Inbox) {
  const [expanded, setExpanded] = useState(false);
  if (!rows.length && !back && !expanded) return null;
  return (
    <section className="requests" aria-label="Needs you">
      <div className="side-label">
        <button
          className="side-row"
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          Needs you <span>{rows.length}</span>
        </button>
        <button
          className="key key-sm"
          type="button"
          disabled={!rows.length}
          onClick={next}
          aria-keyshortcuts="Shift+U"
          title="Next request (Shift+U)"
        >
          Next
        </button>
      </div>
      <FoldGroup open={expanded}>
        {!rows.length && <p className="side-note">All caught up</p>}
        {rows.map((r) => (
          <button
            type="button"
            className="side-row"
            key={r.key}
            data-glide={`request:${r.key}`}
            aria-current={current === r.key || undefined}
            onClick={() => open(r.key)}
            title={r.title}
          >
            <StatusGlyph status={r.status} label />
            <span className="trunc">{r.title}</span>
          </button>
        ))}
      </FoldGroup>
      {back && (
        <button type="button" className="side-row" onClick={back}>
          Return to draft
        </button>
      )}
    </section>
  );
});
