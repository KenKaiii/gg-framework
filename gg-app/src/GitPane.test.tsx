// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentState, GitOverview } from "./agent";

const { getGitOverview, openUrl } = vi.hoisted(() => ({
  getGitOverview: vi.fn<() => Promise<GitOverview>>(),
  openUrl: vi.fn(),
}));
vi.mock("./agent", () => ({ getGitOverview, openUrl }));
vi.mock("./BranchPicker", () => ({
  BranchPicker: () => <p>Branch list</p>,
}));

const { GitPane, forgetGitSection } = await import("./GitPane");

const state = {
  cwd: "/Users/me/shop",
  gitBranch: "feat/checkout",
  gitDirtyFileCount: 2,
  gitHubRepoUrl: "https://github.com/me/shop",
} as unknown as AgentState;

const OVERVIEW: GitOverview = {
  changes: [
    { path: "src/cart/Cart.tsx", status: "M", added: 12, removed: 3 },
    { path: "README.md", status: "A", added: null, removed: null },
  ],
  pulls: [
    {
      number: 7,
      title: "Checkout on phones",
      url: "https://github.com/me/shop/pull/7",
      author: "ken",
      draft: true,
    },
  ],
  issues: null,
} as unknown as GitOverview;

beforeEach(() => {
  forgetGitSection();
  getGitOverview.mockResolvedValue(OVERVIEW);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const show = (over: Partial<React.ComponentProps<typeof GitPane>> = {}) =>
  render(
    <GitPane state={state} running={false} open overlay={false} onClose={() => {}} {...over} />,
  );

describe("GitPane", () => {
  it("heads with the branch, then the ship action, then the sub-tabs", async () => {
    show({
      tabs: <div role="tablist" aria-label="Side panel" />,
      ship: (
        <div className="sp-action">
          <button type="button">Commit & push</button>
        </div>
      ),
    });
    const pane = screen.getByRole("region", { name: "Git" });
    expect(pane.querySelector(".sp-meta")?.textContent).toBe("feat/checkout · 2 uncommitted files");
    const order = [
      pane.querySelector("[role=tablist]"),
      pane.querySelector(".sp-tools"),
      pane.querySelector(".sp-action"),
      pane.querySelector(".sp-subtabs"),
      pane.querySelector(".sp-body"),
    ];
    expect(order.every(Boolean)).toBe(true);
    for (let i = 1; i < order.length; i++)
      expect(
        order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    await screen.findByText("Cart.tsx");
    const sub = screen.getByRole("tablist", { name: "Git" });
    expect(Array.from(sub.querySelectorAll("[role=tab]")).map((t) => t.textContent)).toEqual([
      "Changes2",
      "Branches",
      "Pull requests1",
      "Issues",
    ]);
    // Tabs inside a tab: no close key of their own.
    expect(sub.parentElement?.querySelector(".sp-icon")).toBeNull();
    await screen.findByText("Cart.tsx");
  });

  it("lists changed files as 28px rows: name, folder, line counts and status", async () => {
    show();
    const name = await screen.findByText("Cart.tsx");
    const row = name.closest(".sp-row")!;
    expect(row.getAttribute("data-dust")).toBe("");
    expect(row.getAttribute("title")).toBe("src/cart/Cart.tsx");
    expect(row.querySelector(".sp-row-detail")?.textContent).toBe("src/cart");
    expect(row.querySelector(".git-add")?.textContent).toBe("+12");
    expect(row.querySelector(".git-st")?.getAttribute("title")).toBe("Modified");
    expect(screen.getByText("new")).toBeTruthy();
    expect(
      screen.getByRole("tab", { name: "Changes, 2 changed files" }).getAttribute("aria-selected"),
    ).toBe("true");
  });

  it("switches sub-tabs and reopens on the last one", async () => {
    show();
    await screen.findByText("Cart.tsx");
    fireEvent.click(screen.getByRole("tab", { name: /^Pull requests/ }));
    expect(screen.queryByText("Cart.tsx")).toBeNull();
    expect(screen.getByText("Checkout on phones")).toBeTruthy();
    cleanup();
    show();
    await waitFor(() => expect(getGitOverview).toHaveBeenCalled());
    expect(await screen.findByText("Checkout on phones")).toBeTruthy();
    expect(screen.queryByText("Cart.tsx")).toBeNull();
  });

  it("opens a pull request on GitHub and says when GitHub can't be asked", async () => {
    show();
    await screen.findByText("Cart.tsx");
    fireEvent.click(screen.getByRole("tab", { name: /^Pull requests/ }));
    fireEvent.click(screen.getByTitle("Open #7 on GitHub"));
    expect(openUrl).toHaveBeenCalledWith("https://github.com/me/shop/pull/7");
    expect(screen.getByText(/Draft · ken/)).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Issues" }));
    expect(screen.getByText(/Couldn't ask GitHub/)).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Branches" }));
    expect(screen.getByText("Branch list")).toBeTruthy();
  });

  it("has an Open on GitHub key, and no GitHub sections without a repo", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Open on GitHub" }));
    expect(openUrl).toHaveBeenCalledWith("https://github.com/me/shop");
    cleanup();
    show({ state: { ...state, gitHubRepoUrl: null, gitDirtyFileCount: 0 } as AgentState });
    await screen.findByText("Cart.tsx");
    expect(screen.queryByRole("button", { name: "Open on GitHub" })).toBeNull();
    expect(screen.queryByRole("tab", { name: /^Pull requests/ })).toBeNull();
    expect(document.querySelector(".sp-meta")?.textContent).toBe("feat/checkout · Clean");
  });

  it("says when git can't be read, and Esc closes it over the chat", async () => {
    getGitOverview.mockRejectedValue(new Error("no"));
    const onClose = vi.fn();
    show({ overlay: true, onClose });
    expect(await screen.findByText(/Couldn't read this project's git status/)).toBeTruthy();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onClose).toHaveBeenCalledOnce();
  });
});
