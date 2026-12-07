// Scales, ticks and number/date labels for ChatChart. Pure, so they're testable alone.

export type Format = (value: number) => string;

const COMPACT_FROM = 10_000;
const DAY_MS = 86_400_000;

export interface NiceScale {
  readonly lo: number;
  readonly hi: number;
  readonly ticks: readonly number[];
}

/** A value range widened to round steps, with about `count` ticks; it holds zero when asked. */
export function niceScale(values: readonly number[], count: number, includeZero = true): NiceScale {
  let lo = values.length ? Math.min(...values) : 0;
  let hi = values.length ? Math.max(...values) : 1;
  if (includeZero) {
    lo = Math.min(0, lo);
    hi = Math.max(0, hi);
  }
  if (lo === hi) {
    lo -= 1;
    hi += 1;
  }
  const raw = (hi - lo) / Math.max(1, count);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  // The round step nearest the raw one (√50, √10, √2 split 10, 5, 2, 1), so the axis ends close to the data.
  const ratio = raw / magnitude;
  const step =
    magnitude *
    (ratio >= Math.sqrt(50) ? 10 : ratio >= Math.sqrt(10) ? 5 : ratio >= Math.SQRT2 ? 2 : 1);
  const first = Math.floor(lo / step + 1e-9);
  const last = Math.ceil(hi / step - 1e-9);
  // Multiplying out each tick (rather than adding steps) keeps 0.1 + 0.2 noise out of labels.
  const ticks = Array.from({ length: last - first + 1 }, (_, i) =>
    Number(((first + i) * step).toPrecision(12)),
  );
  return { lo: ticks[0]!, hi: ticks[ticks.length - 1]!, ticks };
}

/** How many value ticks fit along `length` pixels: one per 56px, 2 to 6. */
export function tickCount(length: number): number {
  return Math.min(6, Math.max(2, Math.floor(length / 56)));
}

let currencies: ReadonlySet<string> | null = null;
function isCurrency(unit: string): boolean {
  if (!/^[A-Z]{3}$/.test(unit)) return false;
  const supported = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
  if (!supported) return true;
  currencies ??= new Set(supported("currency"));
  return currencies.has(unit);
}

/** Values in the chart's unit: `USD` as money, `%` as a percent, `$` as a prefix, else a suffix. */
export function unitFormat(unit: string, compact = false): Format {
  const number = new Intl.NumberFormat(undefined, {
    maximumFractionDigits: compact ? 1 : 2,
    ...(compact ? { notation: "compact" as const } : {}),
  });
  const plain: Format = (value) => number.format(value);
  const trimmed = unit.trim();
  if (trimmed === "") return plain;
  if (isCurrency(trimmed)) {
    const options = { style: "currency" as const, currency: trimmed };
    const money = compact
      ? new Intl.NumberFormat(undefined, {
          ...options,
          notation: "compact",
          maximumFractionDigits: 1,
        })
      : null;
    const whole = new Intl.NumberFormat(undefined, { ...options, maximumFractionDigits: 0 });
    const cents = new Intl.NumberFormat(undefined, { ...options, maximumFractionDigits: 2 });
    return (value) => (money ?? (Number.isInteger(value) ? whole : cents)).format(value);
  }
  if (/^(%|percent|pct)$/i.test(trimmed)) return (value) => `${plain(value)}%`;
  if (/^[$€£¥]$/.test(trimmed))
    return (value) => `${value < 0 ? "-" : ""}${trimmed}${plain(Math.abs(value))}`;
  return (value) => `${plain(value)} ${trimmed}`;
}

/** Axis labels: compact (12K) once the ticks reach ten thousand. */
export function axisFormat(unit: string, ticks: readonly number[]): Format {
  const largest = Math.max(0, ...ticks.map(Math.abs));
  return unitFormat(unit, largest >= COMPACT_FROM);
}

/** A chart date cell as local time: `2026-03` is the 1st, `2026-03-04` is midnight. */
export function chartTime(text: string): Date {
  if (/^\d{4}-\d{2}$/.test(text)) return new Date(`${text}-01T00:00`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return new Date(`${text}T00:00`);
  return new Date(text);
}

/** Date labels sized to the span shown: hours, days, months or years. */
export function dateFormat(spanMs: number): (date: Date) => string {
  const day = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
  if (spanMs <= 2 * DAY_MS) {
    const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
    return (date) => (date.getHours() === 0 && date.getMinutes() === 0 ? day : time).format(date);
  }
  if (spanMs <= 120 * DAY_MS) return (date) => day.format(date);
  if (spanMs <= 730 * DAY_MS) {
    const month = new Intl.DateTimeFormat(undefined, { month: "short" });
    const monthYear = new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric" });
    return (date) => (date.getMonth() === 0 ? monthYear : month).format(date);
  }
  const year = new Intl.DateTimeFormat(undefined, { year: "numeric" });
  return (date) => year.format(date);
}

/** Up to `most` indexes spread evenly over `length` items, always the first and last. */
export function evenIndexes(length: number, most: number): number[] {
  if (length <= 0) return [];
  if (length <= most) return Array.from({ length }, (_, i) => i);
  // A fixed stride keeps the labels evenly spaced, as openbot's axes do.
  const stride = Math.ceil(length / Math.max(2, most));
  return Array.from({ length }, (_, i) => i).filter((i) => i % stride === 0);
}

/** Rough label width at 12px: 7px a character. */
export function labelWidth(labels: readonly string[]): number {
  return Math.max(0, ...labels.map((label) => label.length * 7));
}

type Point = readonly [number, number];

/** A smooth line through points whose x only grows (monotone cubic, so it never overshoots). */
export function smoothPath(points: readonly Point[]): string {
  if (points.length === 0) return "";
  const [x0, y0] = points[0]!;
  if (points.length === 1) return `M${x0},${y0}`;
  const increasing = points.every((p, i) => i === 0 || p[0] > points[i - 1]![0]);
  if (!increasing) return `M${points.map((p) => `${p[0]},${p[1]}`).join("L")}`;
  const n = points.length;
  const slopes = points.slice(1).map((p, i) => (p[1] - points[i]![1]) / (p[0] - points[i]![0]));
  const tangents = points.map((_, i) => {
    if (i === 0) return slopes[0]!;
    if (i === n - 1) return slopes[n - 2]!;
    const before = slopes[i - 1]!;
    const after = slopes[i]!;
    return before * after <= 0 ? 0 : (before + after) / 2;
  });
  // Fritsch–Carlson: shrink tangents that would overshoot a segment.
  for (let i = 0; i < n - 1; i++) {
    const slope = slopes[i]!;
    if (slope === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
      continue;
    }
    const a = tangents[i]! / slope;
    const b = tangents[i + 1]! / slope;
    const size = a * a + b * b;
    if (size > 9) {
      const t = 3 / Math.sqrt(size);
      tangents[i] = t * a * slope;
      tangents[i + 1] = t * b * slope;
    }
  }
  let path = `M${x0},${y0}`;
  for (let i = 0; i < n - 1; i++) {
    const [xa, ya] = points[i]!;
    const [xb, yb] = points[i + 1]!;
    const third = (xb - xa) / 3;
    path += `C${xa + third},${ya + tangents[i]! * third} ${xb - third},${yb - tangents[i + 1]! * third} ${xb},${yb}`;
  }
  return path;
}

/** A bar with its far end rounded (`end` says which side is far from the baseline). */
export function barPath(
  x: number,
  y: number,
  width: number,
  height: number,
  end: "top" | "bottom" | "right" | "left",
  radius: number,
): string {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  const right = x + width;
  const bottom = y + height;
  switch (end) {
    case "top":
      return `M${x},${bottom}V${y + r}Q${x},${y} ${x + r},${y}H${right - r}Q${right},${y} ${right},${y + r}V${bottom}Z`;
    case "bottom":
      return `M${x},${y}V${bottom - r}Q${x},${bottom} ${x + r},${bottom}H${right - r}Q${right},${bottom} ${right},${bottom - r}V${y}Z`;
    case "right":
      return `M${x},${y}H${right - r}Q${right},${y} ${right},${y + r}V${bottom - r}Q${right},${bottom} ${right - r},${bottom}H${x}Z`;
    case "left":
      return `M${right},${y}H${x + r}Q${x},${y} ${x},${y + r}V${bottom - r}Q${x},${bottom} ${x + r},${bottom}H${right}Z`;
  }
}

/** A donut slice from `start` to `end` radians, clockwise from 12 o'clock. */
export function arcPath(
  cx: number,
  cy: number,
  inner: number,
  outer: number,
  start: number,
  end: number,
): string {
  const sweep = Math.min(end - start, Math.PI * 2 - 1e-6);
  const stop = start + sweep;
  const point = (radius: number, angle: number): string =>
    `${cx + radius * Math.sin(angle)},${cy - radius * Math.cos(angle)}`;
  const large = sweep > Math.PI ? 1 : 0;
  return [
    `M${point(outer, start)}`,
    `A${outer},${outer} 0 ${large} 1 ${point(outer, stop)}`,
    `L${point(inner, stop)}`,
    `A${inner},${inner} 0 ${large} 0 ${point(inner, start)}`,
    "Z",
  ].join("");
}
