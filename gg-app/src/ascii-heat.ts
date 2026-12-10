// Coral heat for the Studio's ASCII pieces: a cell lights in --heat when its
// shade grows denser (a letter forming, a grain falling) and cools back to the
// piece's own ink. Frames are painted as text nodes and spans, never HTML.

const RAMP = " .·░▒▓█";
// Bead art (the boot face) grows · → • → ●, so those count as denser too.
const BEADS: Record<string, number> = { "•": 4, "●": 6 };
/** Seconds a hot cell takes to cool back to plain ink. */
export const HEAT_COOL_S = 0.7;

export interface HeatState {
  prev: Int8Array;
  heat: Float32Array;
}

export function createHeat(): HeatState {
  return { prev: new Int8Array(0), heat: new Float32Array(0) };
}

/**
 * Pure: each character's heat after this frame, `dt` seconds after the last:
 * 0 plain, 1 warm, 2 hot. The first frame of a new size starts cool.
 */
export function stepHeat(text: string, state: HeatState, dt: number): Uint8Array {
  const n = text.length;
  const fresh = state.prev.length !== n;
  if (fresh) {
    state.prev = new Int8Array(n);
    state.heat = new Float32Array(n);
  }
  const out = new Uint8Array(n);
  const cool = Math.max(0, dt) / HEAT_COOL_S;
  for (let i = 0; i < n; i++) {
    const ch = text[i] ?? " ";
    const level = ch === "\n" ? -1 : (BEADS[ch] ?? RAMP.indexOf(ch));
    const was = state.prev[i] ?? -1;
    state.heat[i] = !fresh && level > was ? 1 : Math.max(0, (state.heat[i] ?? 0) - cool);
    state.prev[i] = level;
    const h = state.heat[i] ?? 0;
    out[i] = h > 0.5 ? 2 : h > 0.12 ? 1 : 0;
  }
  return out;
}

/** Whether any cell is still cooling. */
export function isWarm(state: HeatState): boolean {
  return state.heat.some((h) => h > 0.01);
}

/** Class for each paint level: 0 plain ink, 1 warm, 2 hot. */
export const HEAT_CLASS: readonly string[] = ["", "ah-warm", "ah-hot"];

/** Paint `text` into `el`, each run of one level as a span of its class (level 0 as text). */
export function paintLevels(
  el: HTMLElement,
  text: string,
  levels: ArrayLike<number>,
  classes: readonly string[] = HEAT_CLASS,
): void {
  const nodes: Node[] = [];
  let start = 0;
  for (let i = 1; i <= text.length; i++) {
    if (i < text.length && levels[i] === levels[start]) continue;
    const run = text.slice(start, i);
    const cls = classes[levels[start] ?? 0] ?? "";
    if (!cls) nodes.push(document.createTextNode(run));
    else {
      const span = document.createElement("span");
      span.className = cls;
      span.textContent = run;
      nodes.push(span);
    }
    start = i;
  }
  el.replaceChildren(...nodes);
}

/** Paint a frame into `el`, hot and warm runs as `.ah-hot` / `.ah-warm` spans. */
export function paintHeat(el: HTMLElement, text: string, state: HeatState, dt: number): void {
  paintLevels(el, text, stepHeat(text, state, dt));
}
