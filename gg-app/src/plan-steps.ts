// Plan-step [DONE:n] handling for the chat transcript. The agent emits
// `[DONE:n]` markers in its text as it completes approved-plan steps. We split
// assistant text on those markers so each renders as a "✓ Step n" completion
// row instead of leaking the raw marker into the prose. Ported from the TUI's
// utils/plan-steps.ts (segmentDisplayText).

export type DisplaySegment = { kind: "text"; text: string } | { kind: "done"; stepNum: number };

// Move markers outside emphasis before splitting: **[DONE:2] Fixed.** → [DONE:2] **Fixed.**
function alignDoneMarkers(text: string): string {
  return (
    text
      // Match whole code spans so `one`[DONE:2]`two` keeps both pairs of backticks.
      .replace(/`([^`\n]*)`/g, (span, body: string) =>
        /^\s*(?:\[DONE:\d+\]\s*)+$/i.test(body) ? body : span,
      )
      .replace(/(?<!\S)(\*{1,3}|_{1,3}|~~)(\[DONE:\d+\](?:\s*\[DONE:\d+\])*)\1/gi, "$2")
      .replace(/(?<!\S)(\*{1,3}|_{1,3}|~~)((?:\[DONE:\d+\]\s*)+)/gi, "$2$1")
      .replace(/(?<=\S)([ \t]+\[DONE:\d+\])(\*{1,3}|_{1,3}|~~)(?!\S)/gi, "$2$1")
      .replace(/^( {0,3}(?:#{1,6}|[-*+>]|\d+[.)])[ \t]+)(\[DONE:\d+\])[ \t]+(?=\S)/gim, "$2$1")
  );
}

function hasRenderableText(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

/**
 * Split text on `[DONE:n]` markers into ordered segments. Text fragments with
 * no letters/numbers (e.g. a stray backtick left by `[DONE:n]`) are dropped.
 * Returns a single text segment when there are no markers.
 */
export function segmentDoneMarkers(raw: string): DisplaySegment[] {
  const text = alignDoneMarkers(raw);
  const segments: DisplaySegment[] = [];
  let lastIdx = 0;
  for (const match of text.matchAll(/\[DONE:(\d+)\]/gi)) {
    const idx = match.index ?? 0;
    const before = text.slice(lastIdx, idx);
    if (hasRenderableText(before)) segments.push({ kind: "text", text: before });
    segments.push({ kind: "done", stepNum: parseInt(match[1], 10) });
    lastIdx = idx + match[0].length;
  }
  const after = text.slice(lastIdx);
  if (hasRenderableText(after)) segments.push({ kind: "text", text: after });
  return segments;
}

/** True when the text contains at least one `[DONE:n]` marker. */
export function hasDoneMarker(text: string): boolean {
  return /\[DONE:\d+\]/i.test(text);
}

// Steps run in order, so `[DONE:n]` also covers earlier steps the model forgot
// to mark (mirrors ggcoder's stepsDoneThrough).
export function stepsDoneThrough(markers: Iterable<number>, total: number): number[] {
  let highest = 0;
  for (const step of markers) {
    if (Number.isInteger(step) && step <= total && step > highest) highest = step;
  }
  return Array.from({ length: highest }, (_, index) => index + 1);
}

/** All step numbers marked complete via `[DONE:n]` in the given text. */
export function findCompletedSteps(text: string): number[] {
  const nums: number[] = [];
  for (const m of text.matchAll(/\[DONE:(\d+)\]/gi)) nums.push(parseInt(m[1], 10));
  return nums;
}

// Recognised step-section headings (mirrors the TUI's STEP_SECTION_HEADING):
// only count numbered items under a dedicated steps/tasks heading, never
// arbitrary numbered lists elsewhere in the plan.
const STEP_SECTION_HEADING =
  /^#{2,3}\s+(?:implementation\s+steps|steps(?:\s+to\s+implement)?|tasks|to-?dos?|todo)\s*:?\s*$/im;

/**
 * Count the implementation steps in a plan's markdown — numbered items (0–2
 * leading spaces) under a recognised steps/tasks heading. Returns 0 when the
 * plan has no such section (progress tracking is opt-in, matching the TUI).
 */
export function countPlanSteps(planContent: string): number {
  const match = planContent.match(STEP_SECTION_HEADING);
  if (!match || match.index === undefined) return 0;
  const start = match.index + match[0].length;
  const rest = planContent.slice(start);
  const nextHeading = rest.match(/^#{1,3}\s/m);
  const section = nextHeading?.index !== undefined ? rest.slice(0, nextHeading.index) : rest;

  let count = 0;
  for (const m of section.matchAll(/^(\d+)[.)]\s+\*{0,2}([^*\n]+)/gm)) {
    const text = m[2]
      .trim()
      .replace(/\*{1,2}$/, "")
      .trim();
    if (text.length <= 5 || text.startsWith("`") || text.startsWith("/") || text.startsWith("-")) {
      continue;
    }
    count++;
  }
  return count;
}
