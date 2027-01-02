// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-log", () => ({ error: vi.fn(), info: vi.fn() }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({
    label: "main",
    listen: vi.fn(() => Promise.resolve(() => {})),
  }),
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ label: "main", listen: vi.fn(() => Promise.resolve(() => {})) }),
}));

import { ChatChart } from "./ChatChart";
import { parseChart } from "./chat-chart";
import { niceScale, smoothPath, unitFormat } from "./chart-geometry";
import { Markdown } from "./Markdown";

afterEach(cleanup);

function chart(source: string) {
  const parsed = parseChart(source);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.spec;
}

const BARS =
  "type: bar\ntitle: Revenue\nunit: USD\nmonth,Web,App\nJan,120,80\nFeb,140,—\nMar,90,60";

describe("ChatChart", () => {
  it("draws grouped bars, skipping gaps, with a legend and a data table", () => {
    const { container } = render(<ChatChart spec={chart(BARS)} />);
    expect(container.querySelectorAll(".chart-bar")).toHaveLength(5);
    expect(container.querySelector("figcaption")?.textContent).toBe("Revenue");
    expect(screen.getByRole("button", { name: "Web" }).getAttribute("aria-pressed")).toBe("true");
    const table = container.querySelector("table.sr-only")!;
    expect(table.textContent).toContain("$120");
    expect(table.textContent).toContain("—");
  });

  it("hides a series from its legend, but never the last one", () => {
    const { container } = render(<ChatChart spec={chart(BARS)} />);
    fireEvent.click(screen.getByRole("button", { name: "App" }));
    expect(container.querySelectorAll(".chart-bar")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Web" }));
    expect(screen.getByRole("button", { name: "Web" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("stacks, and lays bars on their side", () => {
    const stacked = render(
      <ChatChart spec={chart(BARS.replace("type: bar", "type: bar\nstacked: true"))} />,
    );
    expect(stacked.container.querySelectorAll(".chart-bar")).toHaveLength(5);
    cleanup();
    const sideways = render(
      <ChatChart spec={chart(BARS.replace("type: bar", "type: bar\nhorizontal: true"))} />,
    );
    const first = sideways.container.querySelector(".chart-bar")!.getAttribute("d")!;
    // Horizontal bars round their right end.
    expect(first).toMatch(/H[\d.]+Q/);
  });

  it("reads each row out by keyboard", () => {
    render(<ChatChart spec={chart(BARS)} />);
    const plot = screen.getByRole("group", { name: /Revenue/ });
    fireEvent.keyDown(plot, { key: "ArrowRight" });
    expect(plot.querySelector(".chart-readout-title")?.textContent).toBe("Jan");
    fireEvent.keyDown(plot, { key: "End" });
    expect(plot.querySelector(".chart-readout-title")?.textContent).toBe("Mar");
    expect(plot.querySelector(".chart-readout")?.textContent).toContain("$60");
    fireEvent.keyDown(plot, { key: "Escape" });
    expect(plot.querySelector(".chart-readout")).toBeNull();
  });

  it("draws lines and areas, breaking a line at a gap", () => {
    const line = render(
      <ChatChart
        spec={chart(
          "type: line\nday,a\n2026-01-01,1\n2026-01-02,3\n2026-01-03,—\n2026-01-04,2\n2026-01-05,4",
        )}
      />,
    );
    expect(line.container.querySelectorAll(".chart-line")).toHaveLength(2);
    cleanup();
    const area = render(<ChatChart spec={chart("type: area\nx,a\nA,1\nB,3\nC,2")} />);
    expect(area.container.querySelectorAll(".chart-area")).toHaveLength(1);
    expect(area.container.querySelector("linearGradient")).toBeTruthy();
  });

  it("draws a pie with a total in the middle and shares in the legend", () => {
    const { container } = render(
      <ChatChart spec={chart("type: pie\nchannel,Visits\nSearch,60\nSocial,30\nMail,10")} />,
    );
    expect(container.querySelectorAll(".chart-slice")).toHaveLength(3);
    expect(container.querySelector(".chart-pie-value")?.textContent).toBe("100");
    expect(container.querySelector(".chart-pie-legend")?.textContent).toContain("60%");
    fireEvent.focus(screen.getByRole("button", { name: /Social/ }));
    expect(container.querySelector(".chart-pie-value")?.textContent).toBe("30");
  });
});

describe("chart geometry", () => {
  it("picks round ticks that hold zero", () => {
    expect(niceScale([3, 97], 5).ticks).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceScale([-12, 8], 4).ticks).toEqual([-15, -10, -5, 0, 5, 10]);
    expect(niceScale([0.1, 0.3], 2, false).ticks).toEqual([0.1, 0.2, 0.3]);
    expect(niceScale([11, 412], 4).ticks).toEqual([0, 100, 200, 300, 400, 500]);
  });

  it("formats units", () => {
    expect(unitFormat("USD")(1200)).toBe("$1,200");
    expect(unitFormat("%")(12.5)).toBe("12.5%");
    expect(unitFormat("kWh")(3)).toBe("3 kWh");
    expect(unitFormat("", true)(25_000)).toBe("25K");
  });

  it("never overshoots between points", () => {
    expect(
      smoothPath([
        [0, 0],
        [10, 10],
        [20, 10],
      ]),
    ).toMatch(/^M0,0C/);
  });
});

describe("chart fences in Markdown", () => {
  it("preview a drawn chart with Preview and Code tabs", async () => {
    const { container } = render(<Markdown>{"```chart\n" + BARS + "\n```"}</Markdown>);
    await vi.waitFor(() => expect(container.querySelector(".code-preview .chart")).toBeTruthy());
    const footer = container.querySelector(".code-preview > .code-foot:last-child");
    const preview = screen.getByRole("tab", { name: "Preview", selected: true });
    expect(footer?.contains(preview)).toBe(true);
    expect(container.querySelector(".code-head")).toBeNull();
    fireEvent.keyDown(preview, { key: "ArrowRight" });
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Code", selected: true }));
    expect(container.querySelector(".code-preview pre")?.textContent).toContain("Jan,120,80");
    fireEvent.click(preview);
    expect(container.querySelector(".code-preview .chart")).toBeTruthy();
  });

  it("take the type from a fence named after one", async () => {
    const { container } = render(<Markdown>{"```pie\nslice,n\nA,1\nB,2\n```"}</Markdown>);
    await vi.waitFor(() => expect(container.querySelectorAll(".chart-slice")).toHaveLength(2));
  });

  it("say why a ```chart can't be drawn, and show the code", async () => {
    render(<Markdown>{"```chart\ntype: bar\nx,y\nA,lots\n```"}</Markdown>);
    expect((await screen.findByRole("note")).textContent).toContain('"lots" isn\'t a number');
    cleanup();
    const { container } = render(
      <Markdown>{"```chart\ntype: sankey\nfrom,to,n\nA,B,3\n```"}</Markdown>,
    );
    expect((await screen.findByRole("note")).textContent).toContain("Can't draw sankey charts yet");
    expect(container.querySelector(".code-block")).toBeTruthy();
  });

  it("stay code while streaming, and when merely named like a type", async () => {
    const open = render(<Markdown>{"```chart\ntype: bar\nx,y\nA,1"}</Markdown>);
    expect(open.container.querySelector(".chart")).toBeNull();
    cleanup();
    const { container } = render(<Markdown>{"```line\nnot a chart at all\n```"}</Markdown>);
    // Once the chart code has loaded, it's still the code block.
    await import("./ChartView");
    await vi.waitFor(() => expect(container.querySelector(".code-block pre")).toBeTruthy());
    expect(container.querySelector(".chart")).toBeNull();
    expect(screen.queryByRole("note")).toBeNull();
  });
});
