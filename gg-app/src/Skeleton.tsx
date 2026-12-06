import { useEffect, useLayoutEffect, useRef, type CSSProperties, type RefObject } from "react";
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
 * The prompt enhancer's line while it thinks (EnhanceDissolve), drawn in
 * ASCII: dim glyphs that slowly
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

/** What a loader leaves behind arrives in this long, top to bottom. */
const ARRIVE_MS = 220;
const STEP_MS = 20;
/** Rows past this many arrive with the last one: a long list doesn't trickle in. */
const STEPS = 6;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

/** Fades in what took a loader's place: its new siblings, or the rows of the one that came. */
function arrive(host: HTMLElement, before: ReadonlySet<Element>): void {
  const fresh = [...host.children].filter((el) => !before.has(el));
  const only = fresh.length === 1 ? fresh[0] : undefined;
  const items = only && only.children.length > 1 ? [...only.children] : fresh;
  const reduce =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // A chat lands whole at its bottom; blur is kept to short lists, where it's cheap.
  const chat = host.classList.contains("transcript");
  const blur = !reduce && !chat && items.length <= 12;
  items.forEach((el, i) => {
    if (typeof el.animate !== "function") return;
    el.animate(
      blur
        ? [
            { opacity: 0, filter: "blur(4px)" },
            { opacity: 1, filter: "blur(0px)" },
          ]
        : [{ opacity: 0 }, { opacity: 1 }],
      {
        duration: reduce ? 160 : ARRIVE_MS,
        delay: reduce || chat ? 0 : Math.min(i, STEPS) * STEP_MS,
        easing: EASE,
        fill: "backwards",
      },
    );
  });
}

/**
 * When the loader at `ref` leaves for good, what replaced it in the same
 * container fades in, in reading order, before its first frame paints.
 */
function useArrival(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const el = ref.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    return () => {
      // React removes the loader before it inserts what replaces it.
      const before = new Set(host.children);
      queueMicrotask(() => {
        // Still in place: a remount (Strict Mode), not a load finishing.
        if (el.isConnected || !host.isConnected) return;
        arrive(host, before);
      });
    };
  }, [ref]);
}

/** What's loading, for assistive tech only: on screen a wait shows nothing. */
function Waiting({ label }: { label: string }): React.ReactElement {
  return (
    <span className="sr-only" role="status">
      {label}
    </span>
  );
}

/**
 * Held in place of an existing session's transcript while it's fetched: an
 * empty pane, then the chat fades in where it lands.
 */
export function TranscriptSkeleton(): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useArrival(ref);
  return (
    <div ref={ref} className="transcript-skeleton">
      <Waiting label="Loading the conversation…" />
    </div>
  );
}

/**
 * Holds a picker list's space while it loads, rows sized like its own, drawn
 * as nothing; the list fades in when it comes.
 */
export function ListSkeleton({
  rows = 5,
  label = "Loading…",
}: {
  rows?: number;
  label?: string;
}): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useArrival(ref);
  return (
    <div ref={ref}>
      <Waiting label={label} />
      <div className="list-skeleton" aria-hidden="true">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="skeleton-item">
            <span className="skeleton-line skeleton-name">{"\u00a0"}</span>
            <span className="skeleton-line skeleton-pill">{"\u00a0"}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Holds a deck list's or the sidebar's space while it loads, one-line rows at
 * the row's own height. `label` is what assistive tech hears meanwhile.
 */
export function RowsSkeleton({
  rows = 6,
  label = "Loading…",
  className,
}: {
  rows?: number;
  label?: string;
  className?: string;
}): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useArrival(ref);
  return (
    <div ref={ref} className={`rows-skeleton-wrap${className ? ` ${className}` : ""}`}>
      <Waiting label={label} />
      <div className="rows-skeleton" aria-hidden="true">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="skeleton-row">
            <span className="skeleton-line">{"\u00a0"}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
