// Which fences are charts: kept apart from the parser so the chat knows a chart
// fence at startup while the parser and drawing load only when one appears.

export const CHART_TYPES = [
  "line",
  "area",
  "bar",
  "pie",
  "radar",
  "funnel",
  "scatter",
  "heatmap",
  "sankey",
  "gauge",
  "candlestick",
  "gantt",
] as const;

export type ChartType = (typeof CHART_TYPES)[number];

export function isChartType(word: string): word is ChartType {
  return (CHART_TYPES as readonly string[]).includes(word);
}

function firstWord(language: string | null | undefined): string {
  return (language ?? "").trim().split(/\s+/)[0]?.toLowerCase() ?? "";
}

/** A fence named after a chart type (```bar), or undefined. */
export function chartFenceType(language: string | null | undefined): ChartType | undefined {
  const word = firstWord(language);
  return isChartType(word) ? word : undefined;
}

/** ```chart, or a fence named after a chart type. */
export function isChartFence(language: string | null | undefined): boolean {
  return firstWord(language) === "chart" || chartFenceType(language) !== undefined;
}
