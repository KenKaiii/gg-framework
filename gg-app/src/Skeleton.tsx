import { useEffect, useRef, type CSSProperties } from "react";
import { subscribeTick } from "./studio-ticker";

/** Faint glyphs, light to dense: what a line looks like before it decodes. */
const GLYPHS = "··::--==++**░▒";
/** Enough characters to fill any line; the box clips the rest. */
const LENGTH = 160;
/** Share of a line's glyphs that re-roll on each tick (~11 a second). */
const REROLL = 0.07;

const glyph = (): string => GLYPHS[(Math.random() * GLYPHS.length) | 0] ?? "·";
const line = (): string => Array.from({ length: LENGTH }, glyph).join("");

/**
 * One line of text still loading, drawn in ASCII: dim glyphs that slowly
 * re-roll, as if the line were being decoded. Width is the line's length; the
 * light that sweeps across belongs to the group around it (CSS). Still with
 * reduced motion, and paused in background windows (studio-ticker).
 */
export function Skeleton({
  width,
  className,
  style,
  still = false,
}: {
  width?: number | string;
  className?: string;
  style?: CSSProperties;
  /** Drawn once, without re-rolling: only the group's light moves. */
  still?: boolean;
}): React.ReactElement {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.textContent = line();
    if (still) return;
    return subscribeTick(() => {
      const chars = Array.from(el.textContent ?? "");
      const swaps = Math.max(1, Math.round(chars.length * REROLL));
      for (let i = 0; i < swaps; i++) chars[(Math.random() * chars.length) | 0] = glyph();
      el.textContent = chars.join("");
    });
  }, [still]);
  return (
    <span
      ref={ref}
      className={className ? `skeleton ${className}` : "skeleton"}
      style={{ width, ...style }}
      aria-hidden="true"
    />
  );
}

/**
 * Turns in the conversation's shape: a short line on the right, replies on the
 * left. Enough to fill the pane, so the chat lands where these stood.
 */
const TURNS: ReadonlyArray<{ user: string; reply: readonly string[] }> = [
  { user: "22ch", reply: ["84%", "90%", "47%"] },
  { user: "18ch", reply: ["76%", "52%"] },
  { user: "30ch", reply: ["88%", "94%", "81%", "36%"] },
  { user: "26ch", reply: ["92%", "86%", "58%"] },
  { user: "14ch", reply: ["88%", "41%"] },
];
/** A quick load never shows the skeleton (a switch is usually 250–400ms): only past this. */
const SHOW_AFTER_MS = 700;

/**
 * Placeholder turns shown while an existing session's transcript is fetched,
 * laid out where the real messages land. Calm: one fade, glyphs held still,
 * only the sweep moves. Crossfades out to the history.
 */
export function TranscriptSkeleton(): React.ReactElement {
  return (
    <div className="transcript-skeleton" aria-hidden="true">
      {TURNS.map((turn, i) => (
        <div key={i} className="skeleton-turn" style={{ animationDelay: `${SHOW_AFTER_MS}ms` }}>
          <span className="skeleton-user">
            <span className="skeleton-bubble">
              <Skeleton width={turn.user} still />
            </span>
          </span>
          <span className="skeleton-lines">
            {turn.reply.map((w, j) => (
              <Skeleton key={j} width={w} still />
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

const NAME_WIDTHS = ["46%", "38%", "52%", "34%", "44%", "40%", "50%", "36%"];

/**
 * Placeholder rows for a list while it loads, in a picker row's shape and
 * size: a name with its time on the right, and small pills under it.
 */
export function ListSkeleton({ rows = 5 }: { rows?: number }): React.ReactElement {
  return (
    <div className="list-skeleton" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton-item" style={{ animationDelay: `${i * 60}ms` }}>
          <span className="skeleton-item-row">
            <Skeleton className="skeleton-name" width={NAME_WIDTHS[i % NAME_WIDTHS.length]} />
            <Skeleton className="skeleton-when" width="3.5em" />
          </span>
          <span className="skeleton-pills">
            <Skeleton className="skeleton-pill" width="7ch" />
            <Skeleton className="skeleton-pill" width="10ch" />
          </span>
        </div>
      ))}
    </div>
  );
}

const ROW_WIDTHS = ["62%", "48%", "70%", "54%", "40%", "66%", "58%", "45%"];

/**
 * Placeholder one-line rows for a deck list or the sidebar while it loads, in
 * the row's own size: a short mark, a name, and a value on the right. `label`
 * is what assistive tech hears meanwhile.
 */
export function RowsSkeleton({
  rows = 6,
  lead = true,
  trail = true,
  label = "Loading…",
}: {
  rows?: number;
  lead?: boolean;
  trail?: boolean;
  label?: string;
}): React.ReactElement {
  return (
    <div className="rows-skeleton-wrap">
      <span className="sr-only" role="status">
        {label}
      </span>
      <div className="rows-skeleton" aria-hidden="true">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="skeleton-row" style={{ animationDelay: `${i * 40}ms` }}>
            {lead && <Skeleton className="skeleton-lead" width="1ch" />}
            <Skeleton width={ROW_WIDTHS[i % ROW_WIDTHS.length]} />
            {trail && <Skeleton className="skeleton-trail" width="4ch" />}
          </div>
        ))}
      </div>
    </div>
  );
}
