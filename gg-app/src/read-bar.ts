// Play's reading progress in ASCII: the dust's ░▒▓ grains settling into a
// solid █ bar as each project is read, with a glint still combing the rest.

export type BarKind = "fill" | "head" | "rest" | "glint" | "flash";
export interface BarRun {
  readonly kind: BarKind;
  readonly text: string;
}

const EIGHTHS = ["", "▏", "▎", "▍", "▌", "▋", "▊", "▉"];
/** The wake trailing the fill's edge, brightest first. */
const HEAD = ["▓", "▒", "░"];
/** A glint passing over what's left: a soft swell, then gone. */
const GLINT = ["░", "▒", "▓", "▒", "░"];

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/** Joins neighbouring cells of one kind into runs. */
function runs(cells: Array<[BarKind, string]>): BarRun[] {
  const out: Array<{ kind: BarKind; text: string }> = [];
  for (const [kind, ch] of cells) {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += ch;
    else out.push({ kind, text: ch });
  }
  return out;
}

/**
 * The overall bar, `width` cells: `p` of it solid (in eighth blocks), a ▓▒░
 * wake off its edge, and, while `moving`, a glint sweeping what's left every
 * couple of seconds (`t` in seconds).
 */
export function readBar(p: number, width: number, t: number, moving: boolean): BarRun[] {
  const eighths = Math.round(clamp01(p) * width * 8);
  const full = Math.floor(eighths / 8);
  const part = EIGHTHS[eighths % 8] ?? "";
  const cells: Array<[BarKind, string]> = [];
  for (let i = 0; i < full; i++) cells.push(["fill", "█"]);
  if (part) cells.push(["fill", part]);
  const start = cells.length;
  const left = width - start;
  if (left <= 0) return runs(cells);
  // The wake flickers a little while it works, so the edge reads as busy.
  const wake = Math.min(HEAD.length, left);
  for (let i = 0; i < wake; i++) {
    const flick = moving && Math.sin(t * 7 + i * 1.7) > 0.55 ? 1 : 0;
    cells.push(["head", HEAD[Math.min(HEAD.length - 1, i + flick)] ?? "░"]);
  }
  const rest = left - wake;
  const glintAt = moving
    ? Math.floor(((t / 2.4) % 1) * (rest + GLINT.length * 2)) - GLINT.length
    : -99;
  for (let i = 0; i < rest; i++) {
    const g = GLINT[i - glintAt];
    cells.push(g ? ["glint", g] : ["rest", "░"]);
  }
  return runs(cells);
}

/** A project's own little bar: solid once read, otherwise a ▓ comb sweeping to and fro. */
export function projectBar(
  done: boolean,
  width: number,
  t: number,
  phase: number,
  moving: boolean,
): BarRun[] {
  if (done) return [{ kind: "fill", text: "█".repeat(width) }];
  if (!moving) return [{ kind: "rest", text: "░".repeat(width) }];
  // Ping-pong across the track; each project keeps its own place in the swing.
  const span = width + 2;
  const k = (((t * 0.9 + phase) % 2) + 2) % 2;
  const center = (k < 1 ? k : 2 - k) * span - 1;
  const cells: Array<[BarKind, string]> = [];
  for (let i = 0; i < width; i++) {
    const d = Math.abs(i - center);
    cells.push(d < 0.8 ? ["glint", "▓"] : d < 1.8 ? ["glint", "▒"] : ["rest", "░"]);
  }
  return runs(cells);
}

/**
 * The bar once every project is read, `s` seconds after: solid, with one bright
 * flash sweeping across it end to end, then settled.
 */
export function doneBar(width: number, s: number): BarRun[] {
  const at = (s / 0.7) * (width + 6) - 3;
  const cells: Array<[BarKind, string]> = [];
  for (let i = 0; i < width; i++) cells.push([Math.abs(i - at) < 2.5 ? "flash" : "fill", "█"]);
  return runs(cells);
}
