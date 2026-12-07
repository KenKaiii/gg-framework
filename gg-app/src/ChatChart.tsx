import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { chartDate, chartNumber, type ChartCell, type ChartSpec } from "./chat-chart";
import {
  arcPath,
  axisFormat,
  barPath,
  chartTime,
  dateFormat,
  evenIndexes,
  labelWidth,
  niceScale,
  smoothPath,
  tickCount,
  unitFormat,
  type Format,
} from "./chart-geometry";

// Sizes from openbot's charts (TrendChart, BarChart, PieChart, charts.css).
const TOP = 12;
const RIGHT = 16;
const BOTTOM = 32;
const LABEL_GAP = 12;
const X_TICK_SPACING = 96;
const BAND_INNER = 0.32;
const BAND_OUTER = 0.16;
const GROUP_GAP = 4;
const GROUPED_MAX = 28;
const SINGLE_MAX = 40;
const STACK_GAP = 2;
const BAR_RADIUS = 4;
const DOT = 4;
const CATEGORY_LABEL_MAX = 160;
const PIE_SIZE = 280;
const PIE_INNER = 0.62;
const PIE_HOVER = 8;
const PIE_PAD = 0.012;
/** Before the first measure (and in tests): a typical chat column. */
const FALLBACK_WIDTH = 560;

const color = (index: number): string =>
  index < 8 ? `var(--chart-${index + 1})` : "var(--chart-other)";

const amount = (cell: ChartCell | undefined): number | null =>
  typeof cell === "number" && Number.isFinite(cell) ? cell : null;

function useWidth(ref: React.RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(FALLBACK_WIDTH);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (element.clientWidth) setWidth(element.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    let frame = 0;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry?.contentRect.width ?? 0);
      cancelAnimationFrame(frame);
      if (next) frame = requestAnimationFrame(() => setWidth(next));
    });
    observer.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [ref]);
  return width;
}

/** The numbers as a table, for screen readers (the drawing is hidden from them). */
function DataTable({ spec, format }: { spec: ChartSpec; format: Format }): React.ReactElement {
  return (
    <table className="sr-only">
      {spec.title && <caption>{spec.title}</caption>}
      <thead>
        <tr>
          {spec.columns.map((name, index) => (
            <th key={index} scope="col">
              {name || `Column ${index + 1}`}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {spec.rows.map((row, index) => (
          <tr key={index}>
            {row.map((cell, column) => (
              <td key={column}>{typeof cell === "number" ? format(cell) : (cell ?? "—")}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A tick label kept inside the plot: centred on its point unless that would clip an edge. */
function edgeClamp(x: number, width: number): string {
  return `translateX(clamp(${-x}px, -50%, calc(${width - x}px - 100%)))`;
}

interface Series {
  readonly column: number;
  readonly label: string;
  readonly color: string;
}

/** A chat chart: bar (grouped, stacked, horizontal), line, area or pie, as plain SVG. */
export function ChatChart({
  spec,
  fill = false,
}: {
  readonly spec: ChartSpec;
  readonly fill?: boolean;
}): React.ReactElement {
  const format = useMemo(() => unitFormat(spec.unit), [spec.unit]);
  return (
    <figure className="chart" data-type={spec.type}>
      {spec.title && <figcaption className="sr-only">{spec.title}</figcaption>}
      {spec.type === "pie" ? (
        <PieChart spec={spec} fill={fill} format={format} />
      ) : (
        <SeriesChart spec={spec} fill={fill} format={format} />
      )}
      <DataTable spec={spec} format={format} />
    </figure>
  );
}

type XKind = "date" | "number" | "label";

function xKind(spec: ChartSpec): XKind {
  if (spec.type === "bar") return "label";
  const cells = spec.rows.map((row) => String(row[0] ?? ""));
  if (cells.every((cell) => chartDate(cell) !== undefined)) return "date";
  if (cells.every((cell) => typeof chartNumber(cell) === "number")) return "number";
  return "label";
}

function SeriesChart({
  spec,
  fill,
  format,
}: {
  spec: ChartSpec;
  fill: boolean;
  format: Format;
}): React.ReactElement {
  const plotRef = useRef<HTMLDivElement>(null);
  const gradient = useId();
  const width = useWidth(plotRef);
  const [hidden, setHidden] = useState<ReadonlySet<number>>(new Set());
  const [focused, setFocused] = useState<number | null>(null);
  const [active, setActive] = useState<number | null>(null);

  const series: Series[] = spec.columns.slice(1).map((name, index) => ({
    column: index + 1,
    label: name || `Series ${index + 1}`,
    color: color(index),
  }));
  const shown = series.filter((s) => !hidden.has(s.column));
  const rows = spec.rows;
  const labels = rows.map((row) => String(row[0] ?? ""));
  const isBar = spec.type === "bar";
  const horizontal = isBar && spec.horizontal;
  const stacked = isBar && spec.stacked;

  const height = horizontal
    ? Math.round(Math.min(Math.max(rows.length * 36 + TOP + BOTTOM, 160), fill ? 640 : 480))
    : Math.round(Math.min(Math.max(width / 2, 180), fill ? 520 : 320));

  // Value range: each series' values, or each row's stacked totals above and below zero.
  const values = stacked
    ? rows.flatMap((row) => {
        let up = 0;
        let down = 0;
        for (const s of shown) {
          const v = amount(row[s.column]) ?? 0;
          if (v >= 0) up += v;
          else down += v;
        }
        return [up, down];
      })
    : rows.flatMap((row) => shown.map((s) => amount(row[s.column])).filter((v) => v !== null));
  const includeZero = isBar || spec.type === "area";

  // Layout: where the plot sits, and value → pixel along the value axis.
  const categoryRoom = horizontal ? Math.min(CATEGORY_LABEL_MAX, labelWidth(labels)) : 0;
  const plotH = height - TOP - BOTTOM;
  const valueLength = horizontal ? width - categoryRoom - LABEL_GAP - RIGHT : plotH;
  const scale = niceScale(
    values,
    horizontal
      ? Math.min(6, Math.max(2, Math.floor(valueLength / X_TICK_SPACING)))
      : tickCount(plotH),
    includeZero,
  );
  const axis = axisFormat(spec.unit, scale.ticks);
  const tickLabels = scale.ticks.map(axis);
  const left = horizontal ? categoryRoom + LABEL_GAP : labelWidth(tickLabels) + LABEL_GAP;
  const plotW = Math.max(1, width - left - RIGHT);
  const span = scale.hi - scale.lo || 1;
  const valueAt = (v: number): number =>
    horizontal ? left + ((v - scale.lo) / span) * plotW : TOP + ((scale.hi - v) / span) * plotH;
  const zero = valueAt(Math.min(Math.max(0, scale.lo), scale.hi));

  // Categories: bands for bars, points for lines.
  const bandLength = horizontal ? plotH : plotW;
  const step = bandLength / Math.max(1, rows.length - BAND_INNER + 2 * BAND_OUTER);
  const band = step * (1 - BAND_INNER);
  const bandStart = (i: number): number => (horizontal ? TOP : left) + step * BAND_OUTER + i * step;
  const kind = xKind(spec);
  const xValues = rows.map((row) => {
    const cell = String(row[0] ?? "");
    if (kind === "date") return chartTime(chartDate(cell)!).getTime();
    if (kind === "number") return chartNumber(cell) as number;
    return 0;
  });
  const xLo = Math.min(...xValues);
  const xSpan = Math.max(...xValues) - xLo;
  const centres = rows.map((_, i) => {
    if (isBar) return bandStart(i) + band / 2;
    if (rows.length === 1) return left + plotW / 2;
    if (kind !== "label" && xSpan > 0) return left + ((xValues[i]! - xLo) / xSpan) * plotW;
    return left + (i / (rows.length - 1)) * plotW;
  });

  // Category tick labels.
  const dateLabel = kind === "date" ? dateFormat(xSpan) : null;
  const categoryText = (i: number): string =>
    dateLabel ? dateLabel(new Date(xValues[i]!)) : labels[i]!;
  const fitsAll = isBar && (horizontal || step >= Math.min(labelWidth(labels), 120) + 12);
  const categoryTicks = fitsAll
    ? rows.map((_, i) => i)
    : evenIndexes(rows.length, Math.max(2, Math.floor(plotW / X_TICK_SPACING)));

  const dim = (column: number): boolean =>
    focused !== null && focused !== column && !hidden.has(focused);

  // Bars: one shape per value, rounded at the end away from zero.
  const bars: { key: string; d: string; column: number; row: number; color: string }[] = [];
  if (isBar) {
    rows.forEach((row, i) => {
      const start = bandStart(i);
      if (stacked) {
        const thick = Math.min(SINGLE_MAX, band);
        const offset = start + (band - thick) / 2;
        let up = 0;
        let down = 0;
        let lastUp = -1;
        let lastDown = -1;
        shown.forEach((s, j) => {
          const v = amount(row[s.column]) ?? 0;
          if (v > 0) lastUp = j;
          if (v < 0) lastDown = j;
        });
        shown.forEach((s, j) => {
          const v = amount(row[s.column]);
          if (!v) return;
          const base = v > 0 ? up : down;
          const first = v > 0 ? up === 0 : down === 0;
          if (v > 0) up += v;
          else down += v;
          let a = valueAt(base);
          const b = valueAt(base + v);
          // A hairline between stacked pieces.
          if (!first && Math.abs(b - a) > STACK_GAP) a += Math.sign(b - a) * STACK_GAP;
          const outer = j === (v > 0 ? lastUp : lastDown);
          bars.push({
            key: `${i}-${s.column}`,
            column: s.column,
            row: i,
            color: s.color,
            d: shapeBar(a, b, offset, thick, v > 0, horizontal, outer ? BAR_RADIUS : 0),
          });
        });
      } else {
        const k = shown.length;
        const thick =
          k <= 1
            ? Math.min(SINGLE_MAX, band)
            : Math.min(GROUPED_MAX, (band - GROUP_GAP * (k - 1)) / k);
        const group = k * thick + (k - 1) * GROUP_GAP;
        shown.forEach((s, j) => {
          const v = amount(row[s.column]);
          if (v === null) return;
          const offset = start + (band - group) / 2 + j * (thick + GROUP_GAP);
          bars.push({
            key: `${i}-${s.column}`,
            column: s.column,
            row: i,
            color: s.color,
            d: shapeBar(zero, valueAt(v), offset, thick, v >= 0, horizontal, BAR_RADIUS),
          });
        });
      }
    });
  }

  // Lines and areas: one path per unbroken run (a gap splits the line).
  const lines = isBar
    ? []
    : shown.map((s) => {
        const runs: [number, number][][] = [[]];
        rows.forEach((row, i) => {
          const v = amount(row[s.column]);
          if (v === null) {
            if (runs[runs.length - 1]!.length) runs.push([]);
          } else {
            runs[runs.length - 1]!.push([centres[i]!, valueAt(v)]);
          }
        });
        return { series: s, runs: runs.filter((run) => run.length > 0) };
      });

  const pickIndex = (event: React.PointerEvent<HTMLDivElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    const at = horizontal ? event.clientY - rect.top : event.clientX - rect.left;
    let best = 0;
    centres.forEach((c, i) => {
      if (Math.abs(c - at) < Math.abs(centres[best]! - at)) best = i;
    });
    setActive(best);
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const last = rows.length - 1;
    const now = active ?? -1;
    const next =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? Math.min(last, now + 1)
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? Math.max(0, now === -1 ? 0 : now - 1)
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (event.key === "Escape") setActive(null);
    if (next === null) return;
    event.preventDefault();
    setActive(next);
  };

  const toggle = (column: number): void => {
    const next = new Set(hidden);
    if (next.has(column)) next.delete(column);
    else if (shown.length > 1) next.add(column);
    setHidden(next);
  };

  // The hover readout sits beside the active row, flipping before the right edge.
  const anchor = active === null ? null : centres[active]!;
  const flip = anchor !== null && !horizontal && anchor > width * 0.6;
  const rowEnd = (row: number): number => {
    const vals = shown.map((s) => amount(rows[row]![s.column]) ?? 0);
    const reach = stacked
      ? vals.filter((v) => v > 0).reduce((sum, v) => sum + v, 0)
      : Math.max(0, ...vals);
    return valueAt(reach);
  };
  // Sideways bars: beside the longest bar's end, kept inside the plot.
  const readoutStyle: React.CSSProperties | undefined =
    anchor === null
      ? undefined
      : horizontal
        ? {
            left: Math.min(rowEnd(active!) + 12, width - 160),
            top: anchor,
            transform: "translateY(-50%)",
          }
        : {
            left: flip ? anchor - 12 : anchor + 12,
            top: TOP,
            transform: flip ? "translateX(-100%)" : undefined,
          };

  return (
    <>
      {series.length > 1 && (
        <ul className="chart-legend" aria-label="Series">
          {series.map((s) => (
            <li key={s.column}>
              <button
                type="button"
                className={`chart-legend-item${dim(s.column) ? " faded" : ""}`}
                aria-pressed={!hidden.has(s.column)}
                title={hidden.has(s.column) ? `Show ${s.label}` : `Hide ${s.label}`}
                onClick={() => toggle(s.column)}
                onPointerEnter={() => setFocused(s.column)}
                onPointerLeave={() => setFocused(null)}
                onFocus={() => setFocused(s.column)}
                onBlur={() => setFocused(null)}
              >
                <span className="chart-swatch" style={{ background: s.color }} />
                {s.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div
        ref={plotRef}
        className="chart-plot"
        style={{ height }}
        tabIndex={0}
        role="group"
        aria-label={`${spec.title || `${spec.type} chart`}. Arrow keys read each row.`}
        onPointerMove={pickIndex}
        onPointerLeave={() => setActive(null)}
        onKeyDown={onKeyDown}
        onBlur={() => setActive(null)}
      >
        <svg className="chart-svg" width={width} height={height} aria-hidden="true">
          <defs>
            {spec.type === "area" &&
              shown.map((s) => (
                <linearGradient
                  key={s.column}
                  id={`${gradient}-${s.column}`}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="0" stopColor={s.color} stopOpacity={0.28} />
                  <stop offset="1" stopColor={s.color} stopOpacity={0} />
                </linearGradient>
              ))}
          </defs>
          {isBar && anchor !== null && (
            <rect
              className="chart-band"
              rx={6}
              {...(horizontal
                ? { x: left - 4, y: anchor - step / 2, width: plotW + 8, height: step }
                : { x: anchor - step / 2, y: TOP, width: step, height: plotH })}
            />
          )}
          {scale.ticks.map((tick) => {
            const at = valueAt(tick);
            return tick === 0 ? null : horizontal ? (
              <line key={tick} className="chart-grid" x1={at} x2={at} y1={TOP} y2={TOP + plotH} />
            ) : (
              <line key={tick} className="chart-grid" x1={left} x2={left + plotW} y1={at} y2={at} />
            );
          })}
          {bars.map((bar) => (
            <path
              key={bar.key}
              className={`chart-bar${dim(bar.column) ? " dim" : ""}`}
              d={bar.d}
              fill={bar.color}
            />
          ))}
          {lines.map(({ series: s, runs }) => (
            <g key={s.column} className={dim(s.column) ? "dim" : undefined}>
              {runs.map((run, r) => {
                const line = smoothPath(run);
                return (
                  <g key={r}>
                    {spec.type === "area" && run.length > 1 && (
                      <path
                        className="chart-area"
                        d={`${line}L${run[run.length - 1]![0]},${zero}L${run[0]![0]},${zero}Z`}
                        fill={`url(#${gradient}-${s.column})`}
                      />
                    )}
                    {run.length > 1 ? (
                      <path className="chart-line" d={line} stroke={s.color} />
                    ) : (
                      <circle cx={run[0]![0]} cy={run[0]![1]} r={DOT - 1} fill={s.color} />
                    )}
                  </g>
                );
              })}
            </g>
          ))}
          {horizontal ? (
            <line className="chart-baseline" x1={zero} x2={zero} y1={TOP} y2={TOP + plotH} />
          ) : (
            <line className="chart-baseline" x1={left} x2={left + plotW} y1={zero} y2={zero} />
          )}
          {!isBar && anchor !== null && (
            <>
              <line className="chart-crosshair" x1={anchor} x2={anchor} y1={TOP} y2={TOP + plotH} />
              {shown.map((s) => {
                const v = amount(rows[active!]![s.column]);
                return v === null ? null : (
                  <circle
                    key={s.column}
                    className="chart-dot"
                    cx={anchor}
                    cy={valueAt(v)}
                    r={DOT}
                    fill={s.color}
                  />
                );
              })}
            </>
          )}
        </svg>
        <div className="chart-labels" aria-hidden="true">
          {scale.ticks.map((tick, i) => {
            const at = valueAt(tick);
            return horizontal ? (
              <span
                key={tick}
                className="chart-tick"
                style={{ left: at, top: TOP + plotH + 8, transform: edgeClamp(at, width) }}
              >
                {tickLabels[i]}
              </span>
            ) : (
              <span key={tick} className="chart-tick y" style={{ left: left - LABEL_GAP, top: at }}>
                {tickLabels[i]}
              </span>
            );
          })}
          {categoryTicks.map((i) =>
            horizontal ? (
              <span
                key={i}
                className={`chart-tick y chart-category${active === i ? " on" : ""}`}
                style={{ left: left - LABEL_GAP, top: centres[i], maxWidth: categoryRoom }}
              >
                {labels[i]}
              </span>
            ) : (
              <span
                key={i}
                className={`chart-tick chart-category${active === i ? " on" : ""}`}
                style={{
                  left: centres[i],
                  top: TOP + plotH + 8,
                  transform: edgeClamp(centres[i]!, width),
                  maxWidth: fitsAll ? step : undefined,
                }}
              >
                {categoryText(i)}
              </span>
            ),
          )}
        </div>
        {active !== null && (
          <div className="chart-readout" style={readoutStyle} aria-hidden="true">
            <div className="chart-readout-title">
              {kind === "date" ? labels[active] : categoryText(active)}
            </div>
            <div className="chart-readout-rows">
              {shown.map((s) => {
                const v = amount(rows[active]![s.column]);
                return (
                  <div key={s.column} className="chart-readout-row">
                    <span className="chart-swatch" style={{ background: s.color }} />
                    <span className="chart-readout-label">{s.label}</span>
                    <span className="chart-readout-value">{v === null ? "—" : format(v)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </>
  );
}

/** A bar from `from` to `to` along the value axis, `offset`/`thick` across it. */
function shapeBar(
  from: number,
  to: number,
  offset: number,
  thick: number,
  positive: boolean,
  horizontal: boolean,
  radius: number,
): string {
  const lo = Math.min(from, to);
  const length = Math.abs(to - from);
  return horizontal
    ? barPath(lo, offset, length, thick, positive ? "right" : "left", radius)
    : barPath(offset, lo, thick, length, positive ? "top" : "bottom", radius);
}

interface PieEntry {
  readonly label: string;
  readonly value: number;
  readonly color: string;
}

/** Each entry's arc, clockwise from 12 o'clock, with a hairline gap between slices. */
function pieSlices(entries: readonly PieEntry[], total: number) {
  const drawn = entries.filter((entry) => entry.value > 0).length;
  const pad = drawn > 1 ? PIE_PAD / 2 : 0;
  const sweeps = entries.map((entry) => (total > 0 ? (entry.value / total) * Math.PI * 2 : 0));
  return entries.map((entry, index) => {
    const start = sweeps.slice(0, index).reduce((sum, sweep) => sum + sweep, 0);
    const sweep = sweeps[index]!;
    return {
      ...entry,
      index,
      start: start + pad,
      end: start + sweep - pad,
      mid: start + sweep / 2,
    };
  });
}

function PieChart({
  spec,
  fill,
  format,
}: {
  spec: ChartSpec;
  fill: boolean;
  format: Format;
}): React.ReactElement {
  const boxRef = useRef<HTMLDivElement>(null);
  const width = useWidth(boxRef);
  const [active, setActive] = useState<number | null>(null);
  const wide = width >= 420;
  const size = Math.max(160, Math.min(fill ? 360 : PIE_SIZE, wide ? width - 220 : width));
  const entries = spec.rows.map((row, index) => ({
    label: String(row[0] ?? ""),
    value: Math.max(0, amount(row[1]) ?? 0),
    color: color(index),
  }));
  const total = entries.reduce((sum, entry) => sum + entry.value, 0);
  const outer = size / 2 - PIE_HOVER;
  const inner = outer * PIE_INNER;
  const centre = size / 2;
  const slices = pieSlices(entries, total);
  const share = (value: number): string =>
    total > 0
      ? `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format((value / total) * 100)}%`
      : "0%";
  const focus = active === null ? null : slices[active]!;
  return (
    <div ref={boxRef} className={`chart-pie${wide ? " wide" : ""}`}>
      <div className="chart-pie-plot" style={{ width: size, height: size }}>
        <svg width={size} height={size} aria-hidden="true">
          {slices.map((slice) =>
            slice.end > slice.start ? (
              <path
                key={slice.index}
                className={`chart-slice${active !== null && active !== slice.index ? " dim" : ""}`}
                d={arcPath(centre, centre, inner, outer, slice.start, slice.end)}
                fill={slice.color}
                transform={
                  active === slice.index
                    ? `translate(${(PIE_HOVER * Math.sin(slice.mid)) / 1.5} ${(-PIE_HOVER * Math.cos(slice.mid)) / 1.5})`
                    : undefined
                }
                onPointerEnter={() => setActive(slice.index)}
                onPointerLeave={() => setActive(null)}
              />
            ) : null,
          )}
        </svg>
        <div className="chart-pie-centre" aria-hidden="true">
          <span className="chart-pie-value">{format(focus ? focus.value : total)}</span>
          <span className="chart-pie-label">
            {focus ? focus.label : spec.columns[1] || "Total"}
          </span>
          {focus && <span className="chart-pie-label">{share(focus.value)}</span>}
        </div>
      </div>
      <ul className="chart-pie-legend" aria-label="Slices">
        {slices.map((slice) => (
          <li key={slice.index}>
            <button
              type="button"
              className={`chart-legend-item${active !== null && active !== slice.index ? " faded" : ""}`}
              onPointerEnter={() => setActive(slice.index)}
              onPointerLeave={() => setActive(null)}
              onFocus={() => setActive(slice.index)}
              onBlur={() => setActive(null)}
            >
              <span className="chart-swatch" style={{ background: slice.color }} />
              <span className="chart-pie-name">{slice.label}</span>
              <span className="chart-pie-amount">{format(slice.value)}</span>
              <span className="chart-pie-share">{share(slice.value)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
