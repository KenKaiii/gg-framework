// A quiet time marker between turns: the words, in the app's own type,
// centred on a thin ASCII rule.
// A fresh row plays the Decode once; history, hidden windows and reduced
// motion draw it settled. The words ride the separator's accessible name.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { paintLevels } from "./ascii-heat";
import { studioMotionAllowed } from "./studio-ticker";
import type { Item } from "./transcript-item";
import {
  LEVEL_CLASS,
  MARKER_GAP,
  decodeDuration,
  decodeParts,
  finalReplies,
  markerLayout,
  timeMarkers,
  whenLabel,
  type MarkerLayout,
  type TimeLabel,
} from "./time-marker";
import { readMotionLevel } from "./window-motion";

/** Frames step like the Studio's other ASCII canvases. */
const FRAME_MS = 50;
const FALLBACK_CELL_PX = 7.2;

// Width of `text` set in `host`'s font, in the same units for rule and words.
function textWidth(host: HTMLElement, text: string): number {
  const probe = document.createElement("span");
  probe.style.cssText = "position:absolute;visibility:hidden;white-space:pre";
  probe.textContent = text;
  host.append(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  return width;
}

function cellWidth(pre: HTMLElement): number {
  const width = textWidth(pre, "M".repeat(40)) / 40;
  return width > 0 ? width : FALLBACK_CELL_PX;
}

function withGap(
  frame: { text: string; levels: Uint8Array },
  side: "left" | "right",
): { text: string; levels: Uint8Array } {
  const levels = new Uint8Array(frame.levels.length + MARKER_GAP.length);
  levels.set(frame.levels, side === "left" ? 0 : MARKER_GAP.length);
  return {
    text: side === "left" ? frame.text + MARKER_GAP : MARKER_GAP + frame.text,
    levels,
  };
}

export function TimeMarker({
  long,
  short,
  animateIn = false,
}: {
  /** The full words, also the separator's accessible name. */
  long: string;
  /** Just the time, for a narrow column. */
  short: string;
  /** A row that just arrived: the marker decodes in once. */
  animateIn?: boolean;
}): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const leftRule = useRef<HTMLPreElement>(null);
  const rightRule = useRef<HTMLPreElement>(null);
  const wordsBox = useRef<HTMLSpanElement>(null);
  const wordsGhost = useRef<HTMLSpanElement>(null);
  const wordsLive = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(0);
  const settled = useRef<MarkerLayout | null>(null);
  // When the one play started; null once settled or when it never plays.
  const playFrom = useRef<number | null | undefined>(undefined);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0;
      setWidth((prev) => (Math.abs(prev - w) < 0.5 ? prev : w));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Before paint: a marker that mounts (a reloaded transcript rebuilds its rows)
  // never shows a frame of empty art.
  useLayoutEffect(() => {
    const el = ref.current;
    const left = leftRule.current;
    const right = rightRule.current;
    const box = wordsBox.current;
    const ghost = wordsGhost.current;
    const live = wordsLive.current;
    if (!el || !left || !right || !box || !ghost || !live) return;
    const cell = cellWidth(left);
    const cellsOf = (words: string): number => {
      const width = textWidth(box, words);
      return width > 0 ? width / cell : words.length;
    };
    const layout = markerLayout(el.clientWidth / cell, { long, short }, cellsOf);
    // ResizeObserver's first reading and a restored Activity often repeat the same layout.
    const prior = settled.current;
    if (prior?.text === layout.text && prior.nL === layout.nL && prior.nR === layout.nR) return;
    // The settled words hold the width, so re-rolling letters never shift the rules.
    ghost.textContent = layout.text;
    const paint = (t: number): void => {
      const parts = decodeParts(layout, t);
      const l = withGap(parts.left, "left");
      const r = withGap(parts.right, "right");
      paintLevels(left, l.text, l.levels, LEVEL_CLASS);
      paintLevels(live, parts.words.text, parts.words.levels, LEVEL_CLASS);
      paintLevels(right, r.text, r.levels, LEVEL_CLASS);
      if (t === Infinity) settled.current = layout;
    };
    if (playFrom.current === undefined) {
      playFrom.current =
        animateIn && studioMotionAllowed() && readMotionLevel() === "full"
          ? performance.now()
          : null;
    }
    const origin = playFrom.current;
    const duration = decodeDuration(layout);
    if (origin === null || performance.now() - origin >= duration) {
      playFrom.current = null;
      paint(Infinity);
      return;
    }
    let raf = 0;
    let lastStep = -1;
    const step = (now: number): void => {
      const t = Math.max(0, now - origin);
      if (t >= duration) {
        playFrom.current = null;
        paint(Infinity);
        return;
      }
      const s = Math.floor(t / FRAME_MS);
      if (s !== lastStep) {
        lastStep = s;
        paint(t);
      }
      raf = requestAnimationFrame(step);
    };
    paint(Math.max(0, performance.now() - origin));
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [animateIn, long, short, width]);

  return (
    <div ref={ref} className="time-mark" role="separator" aria-label={long}>
      <div className="time-marker" aria-hidden="true">
        <pre ref={leftRule} className="ascii time-rule" />
        <span ref={wordsBox} className="time-words">
          <span ref={wordsGhost} className="time-words-ghost" />
          <span ref={wordsLive} />
        </span>
        <pre ref={rightRule} className="ascii time-rule" />
      </div>
    </div>
  );
}

// ── Today ───────────────────────────────────────────────────

const dayListeners = new Set<() => void>();
let midnight: ReturnType<typeof setTimeout> | null = null;

function startOfToday(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function scheduleMidnight(): void {
  const next = new Date(startOfToday());
  next.setDate(next.getDate() + 1);
  midnight = setTimeout(
    () => {
      midnight = null;
      for (const listener of [...dayListeners]) listener();
      if (dayListeners.size > 0) scheduleMidnight();
    },
    next.getTime() - Date.now() + 1_000,
  );
}

function subscribeDay(listener: () => void): () => void {
  dayListeners.add(listener);
  if (midnight === null) scheduleMidnight();
  return () => {
    dayListeners.delete(listener);
    if (dayListeners.size === 0 && midnight !== null) {
      clearTimeout(midnight);
      midnight = null;
    }
  };
}

/** The start of today; changes at midnight, so "Yesterday" labels stay true. */
export function useToday(): number {
  return useSyncExternalStore(subscribeDay, startOfToday);
}

/** A message's time, shown on hover; screen readers always have it. */
export function MessageTime({ at }: { at: number }): React.ReactElement {
  const today = useToday();
  return (
    <time className="msg-time" dateTime={new Date(at).toISOString()}>
      {whenLabel(at, today)}
    </time>
  );
}

/** Where each turn's time shows: its last reply, or a tool block after it. */
export function useFinalReplies(
  items: readonly Item[],
  running: boolean,
): ReadonlyMap<number, number | undefined> {
  return useMemo(() => finalReplies(items, running), [items, running]);
}

/** The marker due above each user row, keyed by item id. */
export function useTimeMarkers(
  items: readonly Item[],
  partial = false,
): ReadonlyMap<number, TimeLabel> {
  const today = useToday();
  return useMemo(() => timeMarkers(items, today, partial), [items, today, partial]);
}
