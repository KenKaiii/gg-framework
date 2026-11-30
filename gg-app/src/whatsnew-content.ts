// Pure helpers behind the "What's new" window (WhatsNewWindow.tsx): which
// mood to show, how a changelog bullet splits into a headline and body, and
// the pixel font for the version number.

/**
 * `hype` is the one-time show after an update relaunch; `calm` is what the
 * home screen's "What's new" button opens. Anything unknown reads as calm, so a
 * bad URL never blasts the full show at someone who just wanted to read.
 */
export const WHATSNEW_MODES = ["hype", "calm"] as const;
export type WhatsNewMode = (typeof WHATSNEW_MODES)[number];

export function parseMode(value: string | null): WhatsNewMode {
  return value === "hype" ? "hype" : "calm";
}

/** One changelog bullet, split for reading: a punchy lead and the detail. */
export interface Feature {
  readonly headline: string;
  readonly body: string;
}

/** Shorter leads ("Big win.") read as fragments, so they stay in the body. */
const MIN_HEADLINE = 12;

/**
 * Split a bullet at its first sentence end. Every changelog line opens with a
 * hook sentence ("Plans never get stuck in limbo again."), which makes a
 * natural headline. Dots inside backticked names (`GPT-5.6`) never split.
 */
export function splitItem(text: string): Feature {
  const trimmed = text.trim();
  let inCode = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === "`") {
      inCode = !inCode;
      continue;
    }
    if (inCode || (ch !== "." && ch !== "!" && ch !== "?")) continue;
    const next = trimmed[i + 1];
    if (next === undefined || !/\s/.test(next)) continue;
    const headline = trimmed.slice(0, i + 1);
    if (headline.length < MIN_HEADLINE) continue;
    return { headline, body: trimmed.slice(i + 1).trim() };
  }
  return { headline: trimmed, body: "" };
}

/** "2026-10-07" → "Oct 7", read in UTC so the day never shifts by timezone. */
export function shortDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** 3×5 pixel glyphs for the version number. `#` is lit. */
const PIXEL_GLYPHS: Readonly<Record<string, readonly string[]>> = {
  "0": ["###", "#.#", "#.#", "#.#", "###"],
  "1": [".#.", "##.", ".#.", ".#.", "###"],
  "2": ["###", "..#", "###", "#..", "###"],
  "3": ["###", "..#", ".##", "..#", "###"],
  "4": ["#.#", "#.#", "###", "..#", "..#"],
  "5": ["###", "#..", "###", "..#", "###"],
  "6": ["###", "#..", "###", "#.#", "###"],
  "7": ["###", "..#", "..#", ".#.", ".#."],
  "8": ["###", "#.#", "###", "#.#", "###"],
  "9": ["###", "#.#", "###", "..#", "###"],
  ".": [".", ".", ".", ".", "#"],
  v: ["...", "...", "#.#", "#.#", ".#."],
};

/** Lay `text` out in the pixel font, one blank column between glyphs. */
export function pixelText(text: string): string[] {
  const glyphs = [...text]
    .map((ch) => PIXEL_GLYPHS[ch])
    .filter((glyph): glyph is readonly string[] => glyph !== undefined);
  return Array.from({ length: 5 }, (_, row) => glyphs.map((glyph) => glyph[row] ?? "").join("."));
}
