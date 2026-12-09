// A mono font's cell, measured: the font size that makes one character exactly
// `cw` px wide, and a line height no taller than the full block, so rows of
// █ never gap. Falls back to a plain ratio where canvas can't measure.

export const ASCII_FAMILY = '"Cascadia Code", ui-monospace, "SF Mono", Menlo, Consolas, monospace';

export interface AsciiMetrics {
  /** Font size in px. */
  readonly size: number;
  /** Character width in px. */
  readonly cw: number;
  /** Row height in px. */
  readonly ch: number;
}

const cache = new Map<string, AsciiMetrics>();

export function asciiMetrics(cw: number, family: string = ASCII_FAMILY): AsciiMetrics {
  const key = `${family}:${cw}`;
  const known = cache.get(key);
  if (known) return known;
  const g =
    typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
  let out: AsciiMetrics;
  if (!g) {
    out = { size: cw / 0.6, cw, ch: Math.max(4, Math.floor((cw / 0.6) * 1.05)) };
  } else {
    g.font = `100px ${family}`;
    const adv = g.measureText("M".repeat(10)).width / 1000;
    const m = g.measureText("█");
    const ink = (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) / 100;
    const size = cw / (adv || 0.6);
    out = { size, cw, ch: Math.max(4, Math.floor((ink || 1.05) * size)) };
    // Only keep a measurement taken once the font has loaded.
    if (document.fonts?.check?.(`12px ${family}`)) cache.set(key, out);
    return out;
  }
  cache.set(key, out);
  return out;
}

/** Inline style for a <pre> drawn at `cw` px per character. */
export function asciiStyle(cw: number): React.CSSProperties {
  const m = asciiMetrics(cw);
  return { fontFamily: ASCII_FAMILY, fontSize: `${m.size}px`, lineHeight: `${m.ch}px` };
}

/**
 * Like asciiStyle, but shrinks with its container (CSS `container-type: inline-size`)
 * once `cols` characters would take more than `fill` of the container's width.
 */
export function asciiFluidStyle(cw: number, cols: number, fill = 0.92): React.CSSProperties {
  const m = asciiMetrics(cw);
  const perCqi = (px: number): string => `${((px * fill * 100) / (cols * cw)).toFixed(4)}cqi`;
  return {
    fontFamily: ASCII_FAMILY,
    fontSize: `min(${m.size}px, ${perCqi(m.size)})`,
    lineHeight: `min(${m.ch}px, ${perCqi(m.ch)})`,
  };
}
