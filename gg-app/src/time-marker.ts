// When the transcript shows a time marker, what it says, and the Decode frames
// it draws (approved in mockups/time-divider). Rows without a time never
// trigger a marker: no marker beats a wrong one.
import { workedFor } from "./tool-summary";
import type { Item, ToolsItem } from "./transcript-item";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** A gap this long or longer between messages earns a marker. */
export const MARKER_GAP_MS = 2 * HOUR;

export interface TimeLabel {
  /** The full words, also the separator's accessible name. */
  long: string;
  /** Just the time, for a column too narrow for the words. */
  short: string;
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function clock(d: Date): string {
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/** `9:41 AM`, `Yesterday 9:41 PM` or `Mon 1 Dec, 9:41 PM`. */
export function whenLabel(at: number, now: number): string {
  const d = new Date(at);
  const today = new Date(now);
  if (sameDay(d, today)) return clock(d);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  if (sameDay(d, yesterday)) return `Yesterday ${clock(d)}`;
  const day = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  return `${day.replace(/,/g, "")}, ${clock(d)}`;
}

/** Codex's thresholds: minutes under an hour, hours under a day, then days. */
export function gapWords(ms: number): string {
  const later = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? "" : "s"} later`;
  if (ms < HOUR) return later(Math.max(1, Math.round(ms / MIN)), "minute");
  if (ms < DAY) return later(Math.max(1, Math.round(ms / HOUR)), "hour");
  return later(Math.max(1, Math.round(ms / DAY)), "day");
}

export function startLabel(at: number, now: number): TimeLabel {
  const when = whenLabel(at, now);
  return { long: `Started ${when}`, short: when };
}

export function gapLabel(prev: number, next: number, now: number): TimeLabel {
  const when = whenLabel(next, now);
  return { long: `${gapWords(next - prev)} · ${when}`, short: when };
}

function timeOf(item: Item): number | undefined {
  if (item.kind !== "user" && item.kind !== "assistant") return undefined;
  return typeof item.at === "number" && Number.isFinite(item.at) ? item.at : undefined;
}

/**
 * Pure: where each turn's time goes, keyed by row id, valued by the time of
 * GG's last reply before your next message. It sits under that reply, or
 * under a tool block that follows it, so the time always closes the turn.
 * The live turn waits until the run ends, since a later row may still follow.
 */
export function finalReplies(
  items: readonly Item[],
  running: boolean,
): Map<number, number | undefined> {
  const out = new Map<number, number | undefined>();
  let row: number | undefined;
  let at: number | undefined;
  for (const item of items) {
    if (item.kind === "assistant") {
      row = item.id;
      at = item.at;
    } else if (item.kind === "tools" && row !== undefined) row = item.id;
    else if (item.kind === "user" && row !== undefined) {
      out.set(row, at);
      row = undefined;
    }
  }
  if (row !== undefined && !running) out.set(row, at);
  return out;
}

/**
 * Pure: "Worked for …" under each turn's final reply, keyed by its id: the run's
 * time (on its last tool block) and every tool the turn used. A turn that ends
 * on its tool block keeps the line on that block instead.
 */
export function workedLines(
  items: readonly Item[],
  finals: ReadonlyMap<number, number | undefined>,
): Map<number, string> {
  const out = new Map<number, string>();
  let tools: ToolsItem["tools"] = [];
  let turnMs: number | undefined;
  let questionWaitMs: number | undefined;
  for (const item of items) {
    if (item.kind === "user") {
      tools = [];
      turnMs = undefined;
    } else if (item.kind === "tools") {
      tools = [...tools, ...item.tools];
      if (item.turnMs !== undefined) {
        turnMs = item.turnMs;
        questionWaitMs = item.questionWaitMs;
      }
    } else if (item.kind === "assistant" && finals.has(item.id) && turnMs !== undefined) {
      out.set(item.id, workedFor(turnMs, tools, questionWaitMs));
    }
  }
  return out;
}

/**
 * Pure: the marker above each user row that earns one, keyed by item id.
 * `Started …` above the conversation's first message, and `… later` above a
 * message sent 2 hours or more after the previous timed row, or on a new day.
 */
export function timeMarkers(
  items: readonly Item[],
  now: number,
  partial = false,
): Map<number, TimeLabel> {
  const out = new Map<number, TimeLabel>();
  let prev: number | undefined;
  let sawUser = partial;
  for (const item of items) {
    const at = timeOf(item);
    if (item.kind === "user") {
      if (at !== undefined) {
        if (!sawUser) out.set(item.id, startLabel(at, now));
        else if (
          prev !== undefined &&
          at >= prev &&
          (at - prev >= MARKER_GAP_MS || !sameDay(new Date(prev), new Date(at)))
        )
          out.set(item.id, gapLabel(prev, at, now));
      }
      sawUser = true;
    }
    if (at !== undefined) prev = prev === undefined ? at : Math.max(prev, at);
  }
  return out;
}

// ── Decode frames ────────────────────────────────────────────

/** Paint levels: 0 rule ink, 1 warm, 2 hot, 3 the words' resting ink. */
export const LEVEL_CLASS = ["", "ah-warm", "ah-hot", "lbl"] as const;
const MIN_COLS = 12;
const GAP_CELLS = 2;
const SCRAMBLE = "░▒▓#%*+=/<>";

export interface MarkerLayout {
  cols: number;
  text: string;
  nL: number;
  nR: number;
  ls: number;
  le: number;
}

/**
 * Centre the words between two rules; just the time when the words don't fit.
 * `cellsOf` is how many rule cells some words take (their own font can be
 * narrower than the rule's); by default one per character.
 */
export function markerLayout(
  cols: number,
  label: TimeLabel,
  cellsOf: (words: string) => number = (words) => words.length,
): MarkerLayout {
  const c = Math.max(MIN_COLS, Math.floor(cols));
  const fits = (s: string): boolean => c >= cellsOf(s) + 2 * (GAP_CELLS + 3);
  const text = fits(label.long) ? label.long : label.short;
  const width = cellsOf(text);
  const nL = Math.max(0, Math.floor((c - width - 2 * GAP_CELLS) / 2));
  const nR = Math.max(0, Math.floor(c - width - 2 * GAP_CELLS - nL));
  const ls = nL + GAP_CELLS;
  return { cols: c, text, nL, nR, ls, le: ls + text.length };
}

/** How long the Decode play lasts, in ms. */
export function decodeDuration(layout: MarkerLayout): number {
  return 260 + layout.text.length * 32 + 620;
}

function hash(a: number, b: number): number {
  let h = Math.imul(a, 374761393) + Math.imul(b, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Fresh ink is hot, then warm, then rests. */
function heat(age: number, hot: number, warm: number, rest: number): number {
  return age < hot ? 2 : age < warm ? 1 : rest;
}

export interface MarkerFrame {
  text: string;
  levels: Uint8Array;
}

/** One rule growing out from the words: `left` ends in ╶ at the far left, `right` in ╴. */
function ruleFrame(n: number, side: "left" | "right", t: number): MarkerFrame {
  let text = "";
  const levels = new Uint8Array(n);
  for (let j = 0; j < n; j++) {
    const d = (side === "left" ? n - 1 - j : j) / Math.max(1, n - 1);
    const appear = 180 + d * 520;
    let ch = " ";
    if (t >= appear) {
      ch = side === "left" && j === 0 ? "╶" : side === "right" && j === n - 1 ? "╴" : "─";
      levels[j] = heat(t - appear, 90, 260, 0);
    }
    text += ch;
  }
  return { text, levels };
}

/**
 * Pure: the Decode marker's three parts `t` ms into its play (Infinity for
 * settled). The rules draw out to both ends while the words re-roll and land
 * letter by letter.
 */
export function decodeParts(
  layout: MarkerLayout,
  t: number,
): { left: MarkerFrame; words: MarkerFrame; right: MarkerFrame } {
  const { nL, nR, text } = layout;
  const step = Math.floor(t / 60);
  let out = "";
  const levels = new Uint8Array(text.length);
  for (let k = 0; k < text.length; k++) {
    const letter = text[k] ?? " ";
    const resolve = 260 + k * 32;
    let ch = " ";
    if (t >= resolve) {
      ch = letter;
      levels[k] = heat(t - resolve, 260, 620, 3);
    } else if (letter !== " " && t >= k * 12) {
      ch = SCRAMBLE[Math.floor(hash(k, step) * SCRAMBLE.length)] ?? "░";
    }
    out += ch;
  }
  return {
    left: ruleFrame(nL, "left", t),
    words: { text: out, levels },
    right: ruleFrame(nR, "right", t),
  };
}

/** The whole marker as one line of cells: rule, gap, words, gap, rule. */
export function decodeFrame(layout: MarkerLayout, t: number): MarkerFrame {
  const { left, words, right } = decodeParts(layout, t);
  const gap = " ".repeat(GAP_CELLS);
  const text = left.text + gap + words.text + gap + right.text;
  const levels = new Uint8Array(text.length);
  levels.set(left.levels, 0);
  levels.set(words.levels, left.text.length + GAP_CELLS);
  levels.set(right.levels, text.length - right.text.length);
  return { text, levels };
}

/** Space kept between each rule and the words, in rule cells. */
export const MARKER_GAP = " ".repeat(GAP_CELLS);
