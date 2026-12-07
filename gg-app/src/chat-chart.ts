// The ```chart fence (openbot's chat chart grammar): a few `key: value` option
// lines, then CSV with a header row. Pure, so it runs in tests and on every render.

import { chartFenceType, isChartType, type ChartType } from "./chart-fence";

export { CHART_TYPES, chartFenceType, isChartFence, type ChartType } from "./chart-fence";

/** The types the chat draws; the rest parse but show their code. */
export const DRAWN_CHART_TYPES: ReadonlySet<ChartType> = new Set(["line", "area", "bar", "pie"]);

export type ChartCell = string | number | null;

export interface ChartSpec {
  readonly type: ChartType;
  readonly title: string;
  readonly unit: string;
  readonly stacked: boolean;
  readonly horizontal: boolean;
  /** Header names; empty strings for a headerless table. */
  readonly columns: readonly string[];
  readonly rows: readonly (readonly ChartCell[])[];
}

export type ChartParse =
  { readonly ok: true; readonly spec: ChartSpec } | { readonly ok: false; readonly error: string };

export const CHART_MAX_SOURCE = 200_000;
export const CHART_MAX_ROWS = 5_000;
export const CHART_MAX_SERIES = 8;

/** label: any text; num: a number; opt: a number or a gap; date: YYYY-MM[-DD[Thh:mm]]. */
type Kind = "label" | "num" | "opt" | "date";

interface Shape {
  readonly fixed: readonly Kind[];
  readonly extra?: readonly Kind[];
  /** Series types: any number (1..8) of these after the fixed columns. */
  readonly series?: Kind;
  readonly headerless?: boolean;
  readonly minRows?: number;
}

const SERIES: Shape = { fixed: ["label"], series: "opt" };

const SHAPES: Readonly<Record<ChartType, Shape>> = {
  line: SERIES,
  area: SERIES,
  bar: SERIES,
  radar: { ...SERIES, minRows: 3 },
  pie: { fixed: ["label", "num"] },
  funnel: { fixed: ["label", "num"] },
  scatter: { fixed: ["num", "num"], extra: ["label"], headerless: true },
  heatmap: { fixed: ["date", "num"], headerless: true },
  sankey: { fixed: ["label", "label", "num"], headerless: true },
  gauge: { fixed: ["num"], extra: ["num"] },
  candlestick: { fixed: ["label", "num", "num", "num", "num"], extra: ["num"], headerless: true },
  gantt: { fixed: ["label", "date", "date"], extra: ["label"], headerless: true },
};

const OPTION = /^(type|title|unit|stacked|horizontal)\s*:\s*(.*)$/i;
/** Another `word: text` line before the data (no comma): skipped, not data. */
const OTHER_OPTION = /^[a-z][\w -]*:[^,]*$/i;
const YES = /^(true|yes|1)$/i;
const GAP = /^(-|—|n\/?a|null|none)$/i;
const PLAIN_NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;
const GROUPED = /^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/;
const DATE = /^\d{4}-\d{2}(-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?)?$/;

/** A number as people type it in a table: `$1,200`, `12.5%`, `1 000`; a gap is null; else undefined. */
export function chartNumber(text: string): number | null | undefined {
  const raw = text.trim();
  if (raw === "" || GAP.test(raw)) return null;
  let plain = raw
    .replace(/[\s_]/g, "")
    .replace(/^([-+]?)[$€£¥]/, "$1")
    .replace(/%$/, "");
  if (plain.includes(",")) {
    if (!GROUPED.test(plain)) return undefined;
    plain = plain.replace(/,/g, "");
  }
  if (!PLAIN_NUMBER.test(plain)) return undefined;
  const value = Number(plain);
  return Number.isFinite(value) ? value : undefined;
}

/** A date cell, with a space before the time read as `T`; undefined when it isn't one. */
export function chartDate(text: string): string | undefined {
  const value = text.trim().replace(/^(\d{4}-\d{2}-\d{2}) (?=\d)/, "$1T");
  return DATE.test(value) && Number.isFinite(Date.parse(value)) ? value : undefined;
}

/** One CSV line: commas split, double quotes wrap a cell and `""` is a quote. Null when malformed. */
function csvCells(line: string): string[] | null {
  const cells: string[] = [];
  let at = 0;
  for (;;) {
    while (line[at] === " " || line[at] === "\t") at++;
    let cell = "";
    if (line[at] === '"') {
      at++;
      for (;;) {
        if (at >= line.length) return null;
        if (line[at] === '"') {
          if (line[at + 1] === '"') {
            cell += '"';
            at += 2;
            continue;
          }
          at++;
          break;
        }
        cell += line[at++];
      }
      while (line[at] === " " || line[at] === "\t") at++;
      if (at < line.length && line[at] !== ",") return null;
    } else {
      const end = line.indexOf(",", at);
      cell = (end === -1 ? line.slice(at) : line.slice(at, end)).trim();
      at = end === -1 ? line.length : end;
    }
    cells.push(cell);
    if (at >= line.length) return cells;
    at++; // the comma
  }
}

function readCell(text: string, kind: Kind): ChartCell | undefined {
  switch (kind) {
    case "label":
      return text === "" ? undefined : text;
    case "date":
      return chartDate(text);
    case "num": {
      const value = chartNumber(text);
      return value === null ? undefined : value;
    }
    case "opt":
      return chartNumber(text);
  }
}

function kindsFor(shape: Shape, count: number): Kind[] | string {
  if (shape.series) {
    if (count < 2) return "needs a label column and at least one number column";
    if (count - 1 > CHART_MAX_SERIES)
      return `has ${count - 1} series; the most is ${CHART_MAX_SERIES}`;
    return [...shape.fixed, ...Array<Kind>(count - shape.fixed.length).fill(shape.series)];
  }
  const most = shape.fixed.length + (shape.extra?.length ?? 0);
  if (count < shape.fixed.length || count > most) {
    const want = most === shape.fixed.length ? `${most}` : `${shape.fixed.length} to ${most}`;
    return `needs ${want} columns, not ${count}`;
  }
  return [...shape.fixed, ...(shape.extra ?? [])].slice(0, count);
}

const fail = (error: string): ChartParse => ({ ok: false, error });

/** Read a chart fence. `language` is the fence's info string (```bar sets the type). */
export function parseChart(source: string, language?: string | null): ChartParse {
  if (source.length > CHART_MAX_SOURCE) return fail("The chart is too large to draw.");
  const lines = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  let type = chartFenceType(language);
  let title = "";
  let unit = "";
  let stacked = false;
  let horizontal = false;
  let at = 0;
  for (; at < lines.length; at++) {
    const option = OPTION.exec(lines[at]!);
    if (!option) {
      if (OTHER_OPTION.test(lines[at]!)) continue;
      break;
    }
    const key = option[1]!.toLowerCase();
    const value = option[2]!.trim();
    if (key === "type") {
      const named = value.toLowerCase();
      if (!isChartType(named)) return fail(`"${value}" isn't a chart type.`);
      type = named;
    } else if (key === "title") title = value;
    else if (key === "unit") unit = value;
    else if (key === "stacked") stacked = YES.test(value);
    else horizontal = YES.test(value);
  }
  if (!type) return fail("The chart has no type: add a line like `type: bar`.");
  const shape = SHAPES[type];
  const table: string[][] = [];
  for (const line of lines.slice(at)) {
    if (table.length > CHART_MAX_ROWS)
      return fail(`The chart has more than ${CHART_MAX_ROWS} rows.`);
    const cells = csvCells(line);
    if (!cells) return fail(`This line isn't valid CSV: ${line}`);
    table.push(cells);
  }
  if (table.length === 0) return fail("The chart has no data.");

  // A gauge's one row may lead with a label: it becomes the title.
  if (type === "gauge" && table.length === 2 && table[1]!.length >= 2) {
    const lead = table[1]![0]!;
    if (chartNumber(lead) === undefined) {
      if (!title) title = lead;
      for (const row of table) row.shift();
    }
  }

  const first = table[0]!;
  const firstKinds = kindsFor(shape, first.length);
  if (typeof firstKinds === "string") return fail(`A ${type} chart ${firstKinds}.`);
  const headerless =
    shape.headerless === true &&
    firstKinds.every((kind, index) => readCell(first[index] ?? "", kind) !== undefined);
  if (!headerless && first.some((name) => name === "")) {
    return fail("Every column needs a name in the header row.");
  }
  const columns = headerless ? first.map(() => "") : first;
  const body = headerless ? table : table.slice(1);
  if (body.length === 0) return fail("The chart has a header but no rows.");
  if (body.length > CHART_MAX_ROWS) return fail(`The chart has more than ${CHART_MAX_ROWS} rows.`);
  if (shape.minRows && body.length < shape.minRows) {
    return fail(`A ${type} chart needs at least ${shape.minRows} rows.`);
  }
  if (type === "gauge" && body.length !== 1) return fail("A gauge chart has exactly one row.");

  const rows: ChartCell[][] = [];
  for (const [index, cells] of body.entries()) {
    const line = index + 1;
    if (cells.length !== columns.length) {
      return fail(`Row ${line} has ${cells.length} cells; the header has ${columns.length}.`);
    }
    const row: ChartCell[] = [];
    for (const [column, kind] of firstKinds.entries()) {
      const text = cells[column]!;
      const cell = readCell(text, kind);
      if (cell === undefined) {
        const name = columns[column] || `column ${column + 1}`;
        const want = kind === "date" ? "a date" : kind === "label" ? "a label" : "a number";
        return fail(`Row ${line}, ${name}: "${text}" isn't ${want}.`);
      }
      row.push(cell);
    }
    rows.push(row);
  }
  return { ok: true, spec: { type, title, unit, stacked, horizontal, columns, rows } };
}
