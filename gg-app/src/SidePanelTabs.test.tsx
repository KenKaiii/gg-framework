// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CodePanelTabs, SidePanelTabs } from "./SidePanelTabs";
import { installDust } from "./dust";

afterEach(cleanup);

const TABS = [
  { id: "a", label: "Alpha", title: "The first", count: 3 },
  { id: "b", label: "Beta", title: "The second" },
  { id: "c", label: "Gamma", title: "The third" },
] as const;

describe("SidePanelTabs", () => {
  it("draws tabs with tooltips, the selected one in the tab order", () => {
    render(
      <SidePanelTabs
        label="Things"
        tabs={TABS}
        selected="b"
        idPrefix="t"
        closeLabel="Close things"
        onSelect={() => {}}
        onClose={() => {}}
      />,
    );
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.className)).toEqual(Array(3).fill("key sp-tab"));
    expect(tabs[0]?.getAttribute("title")).toBe("The first");
    expect(tabs[0]?.textContent).toBe("Alpha3");
    expect(screen.getByRole("tab", { name: "Beta" }).getAttribute("aria-selected")).toBe("true");
    expect(tabs.map((t) => t.tabIndex)).toEqual([-1, 0, -1]);
    expect(screen.getByRole("tablist", { name: "Things" })).toBeTruthy();
  });

  it("arrow keys select and focus the next tab, wrapping", () => {
    const onSelect = vi.fn();
    const { rerender } = render(
      <SidePanelTabs
        label="Things"
        tabs={TABS}
        selected="c"
        idPrefix="t"
        closeLabel="Close things"
        onSelect={onSelect}
        onClose={() => {}}
      />,
    );
    fireEvent.keyDown(screen.getByRole("tab", { name: "Gamma" }), { key: "ArrowRight" });
    expect(onSelect).toHaveBeenLastCalledWith("a");
    expect(document.activeElement?.id).toBe("t-a");
    rerender(
      <SidePanelTabs
        label="Things"
        tabs={TABS}
        selected="a"
        idPrefix="t"
        closeLabel="Close things"
        onSelect={onSelect}
        onClose={() => {}}
      />,
    );
    fireEvent.keyDown(screen.getByRole("tab", { name: "Alpha, 3" }), { key: "ArrowLeft" });
    expect(onSelect).toHaveBeenLastCalledWith("c");
  });

  it("the close key has a name and a tooltip", () => {
    const onClose = vi.fn();
    render(
      <SidePanelTabs
        label="Things"
        tabs={TABS}
        selected="a"
        idPrefix="t"
        closeLabel="Close things"
        onSelect={() => {}}
        onClose={onClose}
      />,
    );
    const close = screen.getByRole("button", { name: "Close things" });
    expect(close.getAttribute("title")).toBe("Close");
    expect(close.classList.contains("key")).toBe(true);
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("CodePanelTabs", () => {
  const props = {
    live: "live",
    mapCount: 4,
    gitCount: 2,
    showGit: true,
    github: true,
    expanded: false,
    onSelect: vi.fn(),
    onClose: vi.fn(),
  } as const;
  it("keeps all seven views one click away without moving tabs", () => {
    const { rerender } = render(<CodePanelTabs {...props} selected="changes" />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual([
      "Changes",
      "Branches",
      "Pull requests",
      "Issues",
      "App",
      "GG's view",
      "Map4",
    ]);
    expect(screen.queryByRole("button", { name: "Open another view" })).toBeNull();
    expect(
      screen.getByRole("tab", { name: "Changes, 2 uncommitted files", selected: true }),
    ).toBeTruthy();
    expect(document.querySelector(".lk-dot")?.getAttribute("data-pv")).toBe("live");
    for (const [label, id] of [
      ["Pull requests", "pulls"],
      ["Issues", "issues"],
      ["GG's view", "agent"],
      ["Map, 4 need a look", "map"],
    ] as const) {
      const tab = screen.getByRole("tab", { name: label });
      fireEvent.click(tab);
      expect(props.onSelect).toHaveBeenLastCalledWith(id);
      rerender(<CodePanelTabs {...props} selected={id} />);
      expect(screen.getByRole("tab", { name: label, selected: true })).toBe(tab);
      expect(screen.getAllByRole("tab").every((t, i) => t === tabs[i])).toBe(true);
      expect(tabs.filter((t) => t.dataset.primary === "true")).toEqual([tab]);
    }
    fireEvent.keyDown(screen.getByRole("tab", { selected: true }), { key: "ArrowRight" });
    expect(props.onSelect).toHaveBeenLastCalledWith("changes");
    expect(document.activeElement?.id).toBe("side-panel-changes");
  });

  it("gives each side panel tool the same hover fill as the hide button", () => {
    render(
      <div className="studio">
        <CodePanelTabs {...props} selected="changes" />
      </div>,
    );
    const context = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const frame = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
    const uninstall = installDust();
    try {
      const hide = screen.getByRole("button", { name: "Close the side panel" });
      for (const key of [...screen.getAllByRole("tab"), hide]) {
        fireEvent.pointerOver(key.querySelector(".ui-icon")!);
        expect(key.querySelector(":scope > canvas.dust")?.getAttribute("aria-hidden")).toBe("true");
        fireEvent.pointerOut(key);
      }
    } finally {
      uninstall();
      frame.mockRestore();
      context.mockRestore();
    }
  });

  it("keeps a named tool icon in every slot as the preview starts and stops", () => {
    const { rerender } = render(<CodePanelTabs {...props} selected="app" live="off" />);
    const app = screen.getByRole("tab", { name: "App" });
    const icon = app.querySelector('[data-icon="window"]');
    expect(icon).toBeTruthy();
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab.querySelector(".ui-icon")).toBeTruthy();
      expect(tab.title.startsWith(`${tab.querySelector(".sp-tab-label")?.textContent} — `)).toBe(
        true,
      );
    }
    for (const live of ["starting", "live", "stopped", "none"] as const) {
      rerender(<CodePanelTabs {...props} selected="app" live={live} />);
      expect(screen.getByRole("tab", { name: "App" }).querySelector(".ui-icon")).toBe(icon);
      expect(app.querySelector(".lk-dot")?.getAttribute("data-pv")).toBe(
        live === "none" ? undefined : live,
      );
    }
  });

  it("shows the Git tabs and known GitHub counts without preview tools in a Goal", () => {
    render(
      <CodePanelTabs
        {...props}
        selected="changes"
        live={undefined}
        pullCount={1}
        issueCount={12}
      />,
    );
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Changes",
      "Branches",
      "Pull requests1",
      "Issues12",
    ]);
    expect(screen.getByRole("tab", { name: "Pull requests, 1 open pull request" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Issues, 12 open issues" })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Branches" }));
    expect(props.onSelect).toHaveBeenLastCalledWith("branches");
  });

  it("keeps the full total available when the narrow tab strip hides a large count", () => {
    const { rerender } = render(<CodePanelTabs {...props} selected="branches" />);
    const pulls = screen.getByRole("tab", { name: "Pull requests" });
    rerender(<CodePanelTabs {...props} selected="pulls" pullCount={120} />);
    expect(screen.getByRole("tab", { name: "Pull requests, 120 open pull requests" })).toBe(pulls);
    expect(pulls.title).toContain("120");
    expect(pulls.querySelector(".sp-tab-n[data-large]")?.textContent).toBe("120");
    expect(pulls.dataset.dust).toBeUndefined();
    rerender(<CodePanelTabs {...props} selected="pulls" pullCount={12345} />);
    expect(screen.getByRole("tab", { name: "Pull requests, 12345 open pull requests" })).toBe(
      pulls,
    );
    expect(pulls.title).toContain("12345");
    expect(pulls.querySelector(".sp-tab-n")?.textContent).toBe("999+");
  });

  it("offers only available views and drops zero counts", () => {
    const { rerender } = render(<CodePanelTabs {...props} selected="app" github={false} />);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Changes",
      "Branches",
      "App",
      "GG's view",
      "Map4",
    ]);
    rerender(
      <CodePanelTabs
        {...props}
        selected="map"
        live="none"
        showGit={false}
        github={false}
        mapCount={0}
      />,
    );
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "App",
      "GG's view",
      "Map",
    ]);
    expect(document.querySelector(".lk-dot")).toBeNull();
    expect(screen.queryByText("Branches")).toBeNull();
  });
});
