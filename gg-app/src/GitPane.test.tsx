// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentState, GitOverview, GitHubPage } from "./agent";

const investigateIssue = vi.hoisted(() => vi.fn());
const openSessionWindow = vi.hoisted(() => vi.fn());
const { getGitOverview, getGitHubPage, openUrl } = vi.hoisted(() => ({
  getGitHubPage: vi.fn<(kind: string, after: string) => Promise<GitHubPage>>(),
  getGitOverview: vi.fn<() => Promise<GitOverview>>(),
  openUrl: vi.fn(),
}));
vi.mock("./agent", () => ({
  getGitOverview,
  getGitReview: async () => ({
    files: [{ path: "src/cart/Cart.tsx", patch: "@@ -1 +1 @@\n-old\n+new" }],
    selection: { paths: [], fingerprint: "" },
  }),
  getGitHubPage,
  openUrl,
  investigateIssue,
  openSessionWindow,
}));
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

  it("keeps an unsent file note when earlier history supplies a turn", async () => {
    const view = show();
    fireEvent.click(await screen.findByText("Cart.tsx"));
    const draft = await screen.findByLabelText("Private review note");
    fireEvent.change(draft, { target: { value: "Keep my note" } });
    await act(async () =>
      view.rerender(
        <GitPane
          state={state}
          running={false}
          open
          overlay={false}
          onClose={() => {}}
          review={{ conversationId: "here", runId: "prior", count: 1, uncertain: false }}
        />,
      ),
    );
    expect(screen.getByDisplayValue("Keep my note")).toBe(draft);
  });

  it("keeps the review toolbar in place without reading the previous session's checkout", async () => {
    const pane = (pending: boolean) => (
      <GitPane
        state={state}
        open
        overlay={false}
        pending={pending}
        running={false}
        shareId="next"
        review={{ conversationId: "next", runId: "run", count: 2, uncertain: false }}
        onClose={() => {}}
      />
    );
    const view = render(pane(true));
    const share = screen.getByText("Share review");
    const turn = screen.getByText("This turn");
    expect(share.closest("[inert]")).not.toBeNull();
    expect(getGitOverview).not.toHaveBeenCalled();
    view.rerender(pane(false));
    await screen.findByText("Cart.tsx");
    expect(share.closest("[inert]")).toBeNull();
    expect(screen.getByText("Share review")).toBe(share);
    expect(screen.getByText("This turn")).toBe(turn);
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

  it("shows full counts and pages both lists independently without leaving the pane", async () => {
    const rows = Array.from({ length: 50 }, (_, i) => ({
      ...OVERVIEW.pulls![0]!,
      title: `Item ${i + 1}`,
      number: i + 1,
    }));
    getGitOverview.mockResolvedValue({
      ...OVERVIEW,
      issues: rows,
      pulls: rows,
      pagination: {
        issues: { totalCount: 51, nextCursor: "i" },
        pulls: { totalCount: 100, nextCursor: "p" },
      },
    });
    getGitHubPage.mockResolvedValueOnce({
      items: OVERVIEW.pulls!,
      pageInfo: { totalCount: 51, nextCursor: null },
    });
    show();
    const next = () => screen.getByRole<HTMLButtonElement>("button", { name: "Next page" });
    const prev = () => screen.getByRole<HTMLButtonElement>("button", { name: "Previous page" });
    const tab = await screen.findByRole("tab", { name: "Issues, 51 open issues" });
    fireEvent.click(tab);
    expect(screen.getByText("Item 50")).toBeTruthy();
    expect(screen.getByText("1–50 of 51")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(50);
    expect(screen.queryByText(/See all issues/)).toBeNull();
    expect(prev().disabled).toBe(true);
    fireEvent.click(next());
    expect(next().disabled).toBe(true);
    expect(await screen.findByText("51–51 of 51")).toBeTruthy();
    expect(getGitHubPage).toHaveBeenCalledWith("issues", "i");
    expect(next().disabled).toBe(true);
    expect(screen.queryByText("Item 50")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Pull requests, 100 open pull requests" }));
    getGitHubPage
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ items: rows, pageInfo: { totalCount: 100, nextCursor: null } });
    fireEvent.click(next());
    expect(await screen.findByText(/Couldn’t load page/)).toBeTruthy();
    expect(screen.getByText("Item 50")).toBeTruthy();
    fireEvent.click(next());
    expect(await screen.findByText("51–100 of 100")).toBeTruthy();
    expect(getGitHubPage).toHaveBeenLastCalledWith("pulls", "p");
    fireEvent.click(tab);
    expect(screen.getByText("Checkout on phones")).toBeTruthy();
    fireEvent.click(prev());
    expect(screen.getByText("Item 50")).toBeTruthy();
    fireEvent.click(next());
    expect(screen.getByText("Checkout on phones")).toBeTruthy();
    expect(getGitHubPage).toHaveBeenCalledTimes(3);
    expect(openUrl).not.toHaveBeenCalled();
  });

  it("ignores a pending page after switching repositories", async () => {
    const page = { items: OVERVIEW.pulls!, pageInfo: { totalCount: 51, nextCursor: null } };
    let finish!: (page: GitHubPage) => void;
    getGitHubPage.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    getGitOverview.mockResolvedValueOnce({
      ...OVERVIEW,
      issues: OVERVIEW.pulls,
      pagination: { issues: { totalCount: 51, nextCursor: "old" }, pulls: null },
    });
    const { rerender } = show();
    fireEvent.click(await screen.findByRole("tab", { name: "Issues, 51 open issues" }));
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    getGitOverview.mockResolvedValueOnce({ ...OVERVIEW, issues: [] });
    rerender(
      <GitPane
        state={{ ...state, gitHubRepoUrl: "https://github.com/me/other" }}
        running={false}
        open
        overlay={false}
        onClose={() => {}}
      />,
    );
    expect(await screen.findByText("No open issues.")).toBeTruthy();
    await act(async () => finish(page));
    expect(screen.queryByText("Checkout on phones")).toBeNull();
    expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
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

it("keeps the external issue link, confirms usage and opens existing work", async () => {
  const url = "https://github.com/me/shop/issues/7";
  getGitOverview.mockResolvedValue({ ...OVERVIEW, issues: [{ ...OVERVIEW.pulls![0]!, url }] });
  investigateIssue
    .mockResolvedValueOnce({ state: "confirm" })
    .mockResolvedValueOnce({ state: "started" })
    .mockResolvedValueOnce({ state: "existing", cwd: "/repo", sessionPath: "/work.jsonl" });
  show();
  fireEvent.click(await screen.findByRole("tab", { name: /Issues/ }));
  fireEvent.click(await screen.findByTitle("Open #7 on GitHub"));
  expect(openUrl).toHaveBeenCalledWith(url);
  fireEvent.click(screen.getByText("Investigate"));
  fireEvent.click(await screen.findByText("Start investigation"));
  expect(investigateIssue).toHaveBeenLastCalledWith({
    repo: "me/shop",
    number: 7,
    confirmExtraUsage: true,
  });
  expect(openSessionWindow).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByText("Open investigation"));
  await waitFor(() =>
    expect(openSessionWindow).toHaveBeenCalledWith({
      mode: "code",
      cwd: "/repo",
      sessionPath: "/work.jsonl",
    }),
  );
});
