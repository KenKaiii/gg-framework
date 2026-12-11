// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CodePanelTabs, SidePanelTabs } from "./SidePanelTabs";

afterEach(cleanup);

const TABS = [
  { id: "a", label: "Alpha", title: "The first", count: 3 },
  { id: "b", label: "Beta", title: "The second" },
  { id: "c", label: "Gamma", title: "The third" },
] as const;

describe("SidePanelTabs", () => {
  it("draws dust keys with tooltips, the selected one in the tab order", () => {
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
  it("shows App, GG's view, Map and Git with their status", () => {
    render(
      <CodePanelTabs
        tab="git"
        live="live"
        mapCount={4}
        gitCount={2}
        showMap
        showGit
        onSelect={() => {}}
        onClose={() => {}}
      />,
    );
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["App", "GG's view", "Map4", "Git2"]);
    expect(tabs[0]?.querySelector(".lk-dot")?.getAttribute("data-pv")).toBe("live");
    expect(
      screen.getByRole("tab", { name: "Git, 2 uncommitted files" }).getAttribute("aria-selected"),
    ).toBe("true");
  });

  it("leaves Git off outside a repo and drops zero counts", () => {
    render(
      <CodePanelTabs
        tab="app"
        live="none"
        mapCount={0}
        gitCount={null}
        showMap
        showGit={false}
        onSelect={() => {}}
        onClose={() => {}}
      />,
    );
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "App",
      "GG's view",
      "Map",
    ]);
    expect(document.querySelector(".lk-dot")).toBeNull();
  });
});
