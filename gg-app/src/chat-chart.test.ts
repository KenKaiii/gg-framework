import { describe, expect, it } from "vitest";
import {
  CHART_MAX_ROWS,
  chartDate,
  chartFenceType,
  chartNumber,
  isChartFence,
  parseChart,
  type ChartParse,
} from "./chat-chart";

function spec(result: ChartParse) {
  if (!result.ok) throw new Error(result.error);
  return result.spec;
}

function error(result: ChartParse): string {
  if (result.ok) throw new Error("expected an error");
  return result.error;
}

describe("chart fences", () => {
  it("are ```chart or a fence named after a type", () => {
    expect(isChartFence("chart")).toBe(true);
    expect(isChartFence("bar")).toBe(true);
    expect(isChartFence("Pie extra")).toBe(true);
    expect(isChartFence("ts")).toBe(false);
    expect(chartFenceType("chart")).toBeUndefined();
    expect(chartFenceType("line")).toBe("line");
  });
});

describe("parseChart", () => {
  it("reads options then a CSV table with a header", () => {
    const chart = spec(
      parseChart(
        "type: bar\ntitle: Revenue\nunit: USD\nstacked: true\nhorizontal: yes\nmonth,Web,App\nJan,120,80\nFeb,140,90",
      ),
    );
    expect(chart).toEqual({
      type: "bar",
      title: "Revenue",
      unit: "USD",
      stacked: true,
      horizontal: true,
      columns: ["month", "Web", "App"],
      rows: [
        ["Jan", 120, 80],
        ["Feb", 140, 90],
      ],
    });
  });

  it("takes the type from the fence name, and skips unknown option lines", () => {
    const chart = spec(parseChart("note: from the Q3 deck\nday,Visits\nMon,3\nTue,5", "line"));
    expect(chart.type).toBe("line");
    expect(chart.rows).toEqual([
      ["Mon", 3],
      ["Tue", 5],
    ]);
  });

  it("reads currency, percents, grouped thousands and gaps", () => {
    expect(chartNumber("$1,200")).toBe(1200);
    expect(chartNumber("-€3.5")).toBe(-3.5);
    expect(chartNumber("12.5%")).toBe(12.5);
    expect(chartNumber("1 000")).toBe(1000);
    for (const gap of ["", "-", "—", "n/a", "NA", "null", "none"])
      expect(chartNumber(gap)).toBeNull();
    expect(chartNumber("1,20")).toBeUndefined();
    expect(chartNumber("0x10")).toBeUndefined();
    expect(chartNumber("abc")).toBeUndefined();
  });

  it("keeps gaps in series columns, but not where a value is required", () => {
    expect(spec(parseChart("type: line\nx,a\n1,—\n2,4")).rows).toEqual([
      ["1", null],
      ["2", 4],
    ]);
    expect(error(parseChart("type: pie\nslice,share\nA,—"))).toContain("isn't a number");
  });

  it("parses quoted CSV cells", () => {
    expect(spec(parseChart('type: pie\nname,value\n"Smith, J.",3\n"say ""hi""",2')).rows).toEqual([
      ["Smith, J.", 3],
      ['say "hi"', 2],
    ]);
    expect(error(parseChart('type: pie\nname,value\n"open,3'))).toContain("isn't valid CSV");
  });

  it("checks each type's columns", () => {
    expect(spec(parseChart("type: scatter\n1,2\n3,4")).columns).toEqual(["", ""]);
    expect(spec(parseChart("type: scatter\nx,y,group\n1,2,a")).columns).toEqual([
      "x",
      "y",
      "group",
    ]);
    expect(spec(parseChart("type: heatmap\n2026-01-02,3")).rows).toEqual([["2026-01-02", 3]]);
    expect(spec(parseChart("type: sankey\nfrom,to,value\nA,B,3")).rows).toEqual([["A", "B", 3]]);
    expect(
      spec(parseChart("type: gantt\nTask,Start,End\nBuild,2026-01-01,2026-01-09")).rows,
    ).toHaveLength(1);
    expect(spec(parseChart("type: candlestick\nd,o,h,l,c\nMon,1,3,0.5,2")).rows).toHaveLength(1);
    const gauge = spec(parseChart("type: gauge\nname,value,max\nScore,72,100"));
    expect(gauge.title).toBe("Score");
    expect(gauge.rows).toEqual([[72, 100]]);
    expect(error(parseChart("type: radar\nskill,a\nx,1\ny,2"))).toContain("at least 3 rows");
    expect(error(parseChart("type: pie\nlabel,a,b\nx,1,2"))).toContain("needs 2 columns");
    expect(error(parseChart("type: gantt\nTask,Start,End\nBuild,soon,2026-01-09"))).toContain(
      "isn't a date",
    );
  });

  it("reads dates with a space before the time", () => {
    expect(chartDate("2026-03-04 10:30")).toBe("2026-03-04T10:30");
    expect(chartDate("2026-03")).toBe("2026-03");
    expect(chartDate("March")).toBeUndefined();
  });

  it("reports what's wrong", () => {
    expect(error(parseChart("a,b\n1,2"))).toContain("no type");
    expect(error(parseChart("type: donut\na,b\nx,1"))).toContain("isn't a chart type");
    expect(error(parseChart("type: bar\na,b"))).toContain("no rows");
    expect(error(parseChart("type: bar\na,b\nx,1,2"))).toContain("Row 1 has 3 cells");
    expect(error(parseChart("type: bar\na,\nx,1"))).toContain("needs a name");
  });

  it("limits rows and series", () => {
    const series = Array.from({ length: 9 }, (_, i) => `s${i}`).join(",");
    expect(error(parseChart(`type: line\nx,${series}\n1,${"1,".repeat(8)}1`))).toContain(
      "the most is 8",
    );
    const rows = Array.from({ length: CHART_MAX_ROWS }, (_, i) => `r${i},${i}`).join("\n");
    expect(spec(parseChart(`type: bar\nx,y\n${rows}`)).rows).toHaveLength(CHART_MAX_ROWS);
    expect(error(parseChart(`type: bar\nx,y\n${rows}\nlast,1`))).toContain("more than 5000 rows");
  });
});
