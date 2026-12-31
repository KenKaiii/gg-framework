// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  getGitMergeImpact,
  getGitReview,
  getGitShipState,
  shipGitChanges,
  writeGitCommitMessage,
  type GitReview,
  type GitShipStatus,
} from "./agent";
import { GitShipModal, ShipButton, ShipMenu, shipFixPrompt, shippedToast } from "./GitShipModal";

vi.mock("./agent", () => ({
  getGitMergeImpact: vi.fn(),
  getGitReview: vi.fn(),
  getGitShipState: vi.fn(),
  shipGitChanges: vi.fn(),
  writeGitCommitMessage: vi.fn(),
  setShipProofPublish: vi.fn(async (publish: boolean) => ({ publish, latest: null })),
}));
vi.mock("./sounds", () => ({ playSound: vi.fn() }));

const reviewMock = vi.mocked(getGitReview);
const stateMock = vi.mocked(getGitShipState);
const shipMock = vi.mocked(shipGitChanges);
const messageMock = vi.mocked(writeGitCommitMessage);

const login = {
  path: "src/login.ts",
  patch: "diff --git a/src/login.ts b/src/login.ts\n@@ -1 +1 @@\n-old\n+  login();  \n",
};
const other = { path: "other file", previous: "old name", patch: "unrelated staged work" };
const selected = { paths: [login.path], fingerprint: "one-file-fingerprint" };
const one: GitReview = { files: [login], selection: selected };
const both: GitReview = {
  files: [login, other],
  selection: { paths: [login.path, other.path], fingerprint: "both-fingerprint" },
};
const listing: GitReview = {
  files: both.files.map((file) => ({ ...file, patch: "listing only" })),
  selection: { ...both.selection, fingerprint: "listing-fingerprint" },
};

beforeEach(() => {
  reviewMock.mockReset().mockImplementation(async (_scope, paths) => {
    if (!paths) return listing;
    if (paths.length === 2) return both;
    if (paths[0] === other.path)
      return { files: [other], selection: { paths, fingerprint: "other-fingerprint" } };
    return one;
  });
});

async function pickLogin() {
  fireEvent.click(await screen.findByRole("checkbox", { name: login.path }));
  const patch = await screen.findByRole("region", { name: "Selected patch" });
  expect(patch.textContent).toBe(login.patch);
}

function commitRow() {
  return screen.getByRole("button", { name: /^Commit & push to main/ }) as HTMLButtonElement;
}

function status(over: Partial<GitShipStatus["action"]> = {}): GitShipStatus {
  return {
    state: {
      branch: "main",
      defaultBranch: "main",
      hasRemote: true,
      upstream: "origin/main",
      ahead: 0,
      behind: 0,
      changes: 3,
      gh: true,
      pr: null,
    },
    action: {
      kind: "commit_push",
      label: "Commit & push to main",
      target: "main",
      reason: null,
      canBranch: true,
      ...over,
    },
    locked: null,
  };
}

const result = {
  kind: "commit_push" as const,
  branch: "main",
  commit: "abc1234",
  pushed: true,
  pulled: false,
  pr: null,
  createdBranch: null,
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  localStorage.clear();
});

function renderMenu(over: Partial<Parameters<typeof ShipMenu>[0]> = {}) {
  const props = {
    status: status(),
    id: "ship-menu",
    ref: null,
    style: {},
    onRun: vi.fn(),
    onShowChanges: vi.fn(),
    ...over,
  };
  render(<ShipMenu {...props} />);
  return props;
}

describe("ShipMenu", () => {
  it("offers to add the latest Proof to a PR and saves the choice", async () => {
    const { setShipProofPublish } = await import("./agent");
    const latest = {
      id: "p1",
      title: "Login works",
      stage: "pass" as const,
      target: "web" as const,
      createdAt: "",
      updatedAt: "",
      stepsPassed: 2,
      stepsTotal: 2,
    };
    renderMenu({ status: { ...status(), proof: { publish: false, latest } } });
    const box = screen.getByRole("checkbox", { name: /Add the Proof to the pull request/ });
    expect(screen.getByText(/"Login works", passed/)).toBeTruthy();
    await screen.findByRole("checkbox", { name: login.path });
    fireEvent.click(box);
    expect(setShipProofPublish).toHaveBeenCalledWith(true);
    expect((box as HTMLInputElement).checked).toBe(true);
  });

  it("shows no Proof row without a recent Proof", async () => {
    renderMenu();
    await screen.findByRole("checkbox", { name: login.path });
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(screen.queryByRole("checkbox", { name: /Add the Proof/ })).toBeNull();
  });

  it("opens with no selection, and commits only the previewed file with the typed message", async () => {
    const props = renderMenu();
    expect(screen.getByRole("dialog", { name: "Staged files" })).toBeDefined();
    expect(screen.getByText("Loading staged files…")).toBeDefined();
    expect(commitRow().disabled).toBe(true);
    expect(await screen.findByText("0 of 2 selected")).toBeTruthy();
    expect(reviewMock.mock.calls).toEqual([["staged"]]);
    expect(screen.queryAllByRole("checkbox", { checked: true })).toHaveLength(0);
    expect(screen.getByRole("checkbox", { name: "old name → other file" })).toBeDefined();
    expect(screen.queryByText("listing only")).toBeNull();
    expect(messageMock).not.toHaveBeenCalled();
    const box = screen.getByRole("textbox", { name: "Commit message" });
    expect((box as HTMLTextAreaElement).value).toBe("");
    fireEvent.change(box, { target: { value: "Fix login redirect" } });
    fireEvent.click(commitRow());
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    expect(props.onRun).not.toHaveBeenCalled();
    await pickLogin();
    expect(reviewMock.mock.calls).toEqual([["staged"], ["staged", [login.path]]]);
    expect(screen.getByText("1 of 2 selected")).toBeTruthy();
    expect(screen.queryByText(other.patch)).toBeNull();
    fireEvent.click(commitRow());
    expect(props.onRun).toHaveBeenCalledExactlyOnceWith("Fix login redirect", false, selected);
  });

  it("lets a blank message through for GG to write only with a reviewed selection", async () => {
    const props = renderMenu();
    expect(screen.getByPlaceholderText("Message, or leave blank and GG writes it")).toBeDefined();
    await pickLogin();
    fireEvent.click(commitRow());
    expect(props.onRun).toHaveBeenCalledWith("", false, selected);
  });

  it("runs on Cmd+Enter only after preview, and leaves a plain Enter as a new line", async () => {
    const props = renderMenu();
    const box = screen.getByRole("textbox", { name: "Commit message" });
    fireEvent.change(box, { target: { value: "Fix login" } });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect(props.onRun).not.toHaveBeenCalled();
    await pickLogin();
    fireEvent.keyDown(box, { key: "Enter" });
    expect(props.onRun).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect(props.onRun).toHaveBeenCalledWith("Fix login", false, selected);
  });

  it("opens a PR from a new branch only for the reviewed files", async () => {
    const props = renderMenu();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Fix login" } });
    const pr = screen.getByRole("button", { name: /^Open a PR instead/ }) as HTMLButtonElement;
    expect(pr.disabled).toBe(true);
    await pickLogin();
    fireEvent.click(pr);
    expect(props.onRun).toHaveBeenCalledWith("Fix login", true, selected);
  });

  it("puts review first but Enter on the list focuses selection without sending anything", async () => {
    const onReviewPatch = vi.fn();
    const props = renderMenu({ onReviewPatch });
    const rows = screen.getAllByRole("button").filter((b) => b.classList.contains("ship-row"));
    expect(rows.map((r) => r.firstChild?.textContent)).toEqual([
      "Review selection",
      "Commit & push to main",
      "Open a PR instead",
    ]);
    expect(rows[0]?.textContent).toContain("Send only this patch to GG for feedback");
    const list = rows[0]?.parentElement as HTMLElement;
    expect(list.hasAttribute("data-pop-focus")).toBe(true);
    expect(rows.some((r) => r.hasAttribute("data-pop-focus"))).toBe(false);
    expect(screen.getByRole("textbox").hasAttribute("data-pop-focus")).toBe(false);
    const first = await screen.findByRole("checkbox", { name: login.path });
    fireEvent.keyDown(list, { key: "Enter" });
    expect(document.activeElement).toBe(first);
    fireEvent.click(rows[0]);
    expect(onReviewPatch).not.toHaveBeenCalled();
    await pickLogin();
    fireEvent.keyDown(list, { key: "ArrowDown" });
    expect(document.activeElement).toBe(first);
    fireEvent.click(rows[0]);
    expect(onReviewPatch).toHaveBeenCalledExactlyOnceWith(login.patch);
    expect(props.onRun).not.toHaveBeenCalled();
  });

  it("starts on the file list instead of a disabled action when opened from the keyboard", async () => {
    renderMenu({ onReviewPatch: vi.fn(), keyboard: true });
    const review = screen.getByRole("button", { name: /^Review selection/ });
    expect(review.hasAttribute("data-pop-focus")).toBe(false);
    expect(review.parentElement?.hasAttribute("data-pop-focus")).toBe(true);
    await screen.findByRole("checkbox", { name: login.path });
  });

  it("gives every row the keys' dust fill and a beat in the entrance", async () => {
    renderMenu({ onReviewPatch: vi.fn() });
    await screen.findByRole("checkbox", { name: login.path });
    const rows = screen.getAllByRole("button").filter((b) => b.classList.contains("ship-row"));
    expect(rows.every((r) => r.hasAttribute("data-dust") && r.classList.contains("pop-row"))).toBe(
      true,
    );
    expect(rows.map((r) => r.style.getPropertyValue("--i"))).toEqual(["0", "2", "3"]);
    expect(screen.getByRole("dialog").classList.contains("studio")).toBe(true);
  });

  it("still starts on file selection when there is no review to offer", async () => {
    renderMenu();
    await screen.findByRole("checkbox", { name: login.path });
    expect(screen.queryByRole("button", { name: /^Review/ })).toBeNull();
    expect(screen.getByRole("textbox").hasAttribute("data-pop-focus")).toBe(false);
    expect(commitRow().parentElement?.hasAttribute("data-pop-focus")).toBe(true);
  });

  it("walks the rows with the arrow keys, wrapping round", async () => {
    renderMenu({ onReviewPatch: vi.fn() });
    await pickLogin();
    const review = screen.getByRole("button", { name: /^Review selection/ });
    const now = screen.getByRole("button", { name: /^Commit & push to main/ });
    const pr = screen.getByRole("button", { name: /^Open a PR instead/ });
    review.focus();
    fireEvent.keyDown(review, { key: "ArrowDown" });
    expect(document.activeElement).toBe(now);
    fireEvent.keyDown(now, { key: "ArrowDown" });
    expect(document.activeElement).toBe(pr);
    fireEvent.keyDown(pr, { key: "ArrowDown" });
    expect(document.activeElement).toBe(review);
    fireEvent.keyDown(review, { key: "ArrowUp" });
    expect(document.activeElement).toBe(pr);
  });

  it("asks for a message when AI couldn't write one", async () => {
    const props = renderMenu({ unwritten: true, onReviewPatch: vi.fn() });
    await pickLogin();
    expect(screen.getByRole("alert").textContent).toBe(
      "Couldn't write one with AI. Type one to commit.",
    );
    const box = screen.getByRole("textbox");
    expect(box.hasAttribute("data-pop-focus")).toBe(true);
    const go = screen.getByRole("button", { name: /^Commit & push to main/ });
    expect((go as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: "Fix login" } });
    expect((go as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(go);
    expect(props.onRun).toHaveBeenCalledWith("Fix login", false, selected);
  });

  it("refreshes an empty list and retries listing and preview errors without selecting anything else", async () => {
    reviewMock
      .mockResolvedValueOnce({ files: [], selection: { paths: [], fingerprint: "" } })
      .mockRejectedValueOnce(new Error("Could not read the index"));
    const props = renderMenu();
    expect(await screen.findByText(/Nothing staged. Stage files in Git/)).toBeTruthy();
    expect(commitRow().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Could not read the index");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    const file = await screen.findByRole("checkbox", { name: login.path });
    expect(screen.queryAllByRole("checkbox", { checked: true })).toHaveLength(0);
    reviewMock.mockRejectedValueOnce(new Error("Patch unavailable"));
    fireEvent.click(file);
    expect((await screen.findByRole("alert")).textContent).toContain("Patch unavailable");
    expect(commitRow().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect((await screen.findByRole("region")).textContent).toBe(login.patch);
    expect(reviewMock.mock.calls).toEqual([
      ["staged"],
      ["staged"],
      ["staged"],
      ["staged", selected.paths],
      ["staged", selected.paths],
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(screen.queryByRole("region")).toBeNull();
    expect(commitRow().disabled).toBe(true);
    await screen.findByText("0 of 2 selected");
    expect(props.onRun).not.toHaveBeenCalled();
  });

  it("ignores late previews, invalidates on each toggle and never submits the listing fingerprint", async () => {
    const onReviewPatch = vi.fn();
    const props = renderMenu({ onReviewPatch });
    const first = await screen.findByRole("checkbox", { name: login.path });
    const second = screen.getByRole("checkbox", { name: /other file/ });
    let finish!: (review: GitReview) => void;
    reviewMock.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    fireEvent.click(first);
    expect(screen.getByText("Loading selected patch…")).toBeTruthy();
    expect(commitRow().disabled).toBe(true);
    fireEvent.click(second);
    expect((await screen.findByRole("region")).textContent).toBe(login.patch + other.patch);
    await act(async () => finish(one));
    expect(screen.getByRole("region").textContent).toBe(login.patch + other.patch);
    fireEvent.click(commitRow());
    expect(props.onRun).toHaveBeenCalledExactlyOnceWith("", false, both.selection);
    fireEvent.click(first);
    expect(screen.queryByRole("region")).toBeNull();
    expect(commitRow().disabled).toBe(true);
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", ctrlKey: true });
    fireEvent.click(screen.getByRole("button", { name: /^Review selection/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Open a PR instead/ }));
    expect(onReviewPatch).not.toHaveBeenCalled();
    expect(props.onRun).toHaveBeenCalledTimes(1);
    expect((await screen.findByRole("region")).textContent).toBe(other.patch);
    expect(reviewMock).toHaveBeenLastCalledWith("staged", [other.path]);
    fireEvent.click(second);
    expect(commitRow().disabled).toBe(true);
    expect(screen.queryByRole("region")).toBeNull();
    expect(reviewMock).toHaveBeenCalledTimes(4);
  });

  it.each([
    ["extra file", { ...one, files: both.files }],
    ["unrelated fingerprint paths", { ...one, selection: both.selection }],
    ["missing patch", { ...one, files: [{ ...login, patch: "" }] }],
    ["missing fingerprint", { ...one, selection: { ...selected, fingerprint: " " } }],
    ["omitted changes", { ...one, omitted: "Patch too large" }],
  ] as const)("rejects a partial or stale preview: %s", async (_why, invalid) => {
    const onReviewPatch = vi.fn();
    const props = renderMenu({ onReviewPatch });
    const file = await screen.findByRole("checkbox", { name: login.path });
    reviewMock.mockResolvedValueOnce({ ...invalid, files: [...invalid.files] });
    fireEvent.click(file);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Incomplete patch|no longer matches/);
    expect(screen.queryByRole("region")).toBeNull();
    expect(commitRow().disabled).toBe(true);
    expect((screen.getByRole("button", { name: /^Open a PR/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Review selection/ }));
    expect(onReviewPatch).not.toHaveBeenCalled();
    expect(props.onRun).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect((await screen.findByRole("region")).textContent).toBe(login.patch);
  });

  it("pushes without asking for a message or offering a review", () => {
    const pushing = status({ kind: "push", label: "Push to main", canBranch: false });
    pushing.state.ahead = 2;
    const props = renderMenu({ status: pushing, onReviewPatch: vi.fn() });
    expect(screen.getByRole("dialog", { name: "2 unpushed commits" })).toBeDefined();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Review/ })).toBeNull();
    expect(reviewMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Push to main/ }));
    expect(props.onRun).toHaveBeenCalledWith("", false);
  });

  it("opens the changes from its heading", async () => {
    const props = renderMenu();
    await screen.findByRole("checkbox", { name: login.path });
    fireEvent.click(screen.getByRole("button", { name: "View changes" }));
    expect(props.onShowChanges).toHaveBeenCalled();
  });

  it("has no View changes where the changes already show (the Git tab)", async () => {
    renderMenu({ onShowChanges: undefined });
    await screen.findByRole("checkbox", { name: login.path });
    expect(screen.queryByRole("button", { name: "View changes" })).toBeNull();
  });
});

describe("GitShipModal", () => {
  it("shows the exact Git error but offers no agent fallback for a commit", () => {
    const props = {
      status: status(),
      failure: { error: "The commit failed.", detail: "lint failed: a.ts" },
      onClose: vi.fn(),
      onRetry: vi.fn(),
      onAskAgent: vi.fn(() => true),
    };
    render(<GitShipModal {...props} />);
    expect(screen.getByText("The commit failed.")).toBeDefined();
    expect(screen.getByText("lint failed: a.ts")).toBeDefined();
    expect(screen.queryByRole("button", { name: /Ask GG/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Review again" }));
    expect(props.onRetry).toHaveBeenCalledOnce();
    expect(props.onAskAgent).not.toHaveBeenCalled();
  });

  it("offers diagnosis only for a failed push", () => {
    const props = {
      status: status({ kind: "push", label: "Push to main" }),
      failure: { error: "The push failed.", detail: "permission denied" },
      onClose: vi.fn(),
      onAskAgent: vi.fn(() => true),
    };
    render(<GitShipModal {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Ask GG for help" }));
    const prompt = shipFixPrompt("Push to main", "The push failed.", "permission denied");
    expect(prompt).toContain("Do not run commands, change files or modify Git state.");
    expect(props.onAskAgent).toHaveBeenCalledWith(prompt, "Explain: Push to main");
    expect(props.onClose).toHaveBeenCalled();
  });

  it("explains a blocked state", () => {
    render(
      <GitShipModal
        status={status({
          kind: "blocked",
          label: "Can't push",
          reason: "main and origin/main have both moved on.",
          canBranch: false,
        })}
        onClose={vi.fn()}
        onAskAgent={vi.fn(() => true)}
      />,
    );
    expect(screen.getByText("main and origin/main have both moved on.")).toBeDefined();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button", { name: "Ask GG for help" })).toBeDefined();
  });
});

describe("ShipButton", () => {
  const props = () => ({
    running: false,
    refreshKey: "",
    onShipped: vi.fn(),
    onShowChanges: vi.fn(),
  });

  it("labels itself from the repo and waits while the agent works", async () => {
    stateMock.mockResolvedValue(status());
    const { rerender } = render(<ShipButton {...props()} />);
    const button = await screen.findByRole("button", { name: "Commit 3 files" });
    expect(button.textContent).toBe("Commit3");
    expect(button.getAttribute("title")).toBe("Commit & push to main");
    expect((button as HTMLButtonElement).disabled).toBe(false);
    rerender(<ShipButton {...props()} running />);
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(true));
  });

  it("says Clean when there is nothing to do", async () => {
    stateMock.mockResolvedValue(
      status({ kind: "none", label: "Up to date", reason: "Nothing to commit or push." }),
    );
    render(<ShipButton {...props()} />);
    expect(await screen.findByText("Clean")).toBeDefined();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows its project's last status at once when remounted", async () => {
    stateMock.mockResolvedValue(status());
    const first = render(<ShipButton {...props()} project="/repo" />);
    await screen.findByRole("button", { name: "Commit 3 files" });
    first.unmount();
    stateMock.mockReturnValue(new Promise(() => {}));
    render(<ShipButton {...props()} project="/repo" />);
    expect(screen.getByRole("button", { name: "Commit 3 files" })).toBeDefined();
  });

  it("shows only the new project's own status when the project changes", async () => {
    // Regression: the key kept the last project's status until the new one's read landed.
    stateMock.mockResolvedValue(status());
    const view = render(<ShipButton {...props()} project="/one" />);
    await screen.findByRole("button", { name: "Commit 3 files" });
    stateMock.mockReturnValue(new Promise(() => {}));
    view.rerender(<ShipButton {...props()} project="/two" live={false} />);
    expect(screen.queryByRole("button", { name: "Commit 3 files" })).toBeNull();
    // Back on a project it has read: its key shows at once, without asking again.
    stateMock.mockClear();
    view.rerender(<ShipButton {...props()} project="/one" live={false} />);
    expect(screen.getByRole("button", { name: "Commit 3 files" })).toBeDefined();
    expect(stateMock).not.toHaveBeenCalled();
  });

  it("keeps the Commit key in place but disabled while checking a new worktree", async () => {
    stateMock.mockResolvedValue(status());
    const view = render(<ShipButton {...props()} project="/shop" changeCount={3} />);
    const key = screen.getByRole("button", { name: "Commit 3 files" }) as HTMLButtonElement;
    await waitFor(() => expect(key.disabled).toBe(false));
    let finish!: (result: GitShipStatus) => void;
    stateMock.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    view.rerender(<ShipButton {...props()} project="/tree/shop" changeCount={2} />);
    expect(screen.getByRole("button", { name: "Commit 2 files" })).toBe(key);
    expect(key.disabled).toBe(true);
    expect(key.getAttribute("aria-busy")).toBe("true");
    const result = status();
    result.state.changes = 2;
    await act(async () => finish(result));
    expect(screen.getByRole("button", { name: "Commit 2 files" })).toBe(key);
    expect(key.disabled).toBe(false);
  });

  it("shows a new file count immediately while refreshing a previously clean header", async () => {
    const clean = status({ kind: "none", label: "Up to date" });
    clean.state.changes = 0;
    stateMock.mockResolvedValue(clean);
    const header = { ...props(), project: "/fresh-count", onOpen: vi.fn() };
    const view = render(<ShipButton {...header} refreshKey="main|0" changeCount={0} />);
    await act(async () => {});
    expect(screen.getByRole("button", { name: "Changes" })).toBeTruthy();
    let finish!: (result: GitShipStatus) => void;
    stateMock.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    view.rerender(<ShipButton {...header} refreshKey="main|3" changeCount={3} />);
    expect(screen.getByRole("button", { name: "Commit 3 files" })).toBeTruthy();
    await act(async () => finish(status({ kind: "pull", label: "Pull" })));
    expect(screen.getByRole("button", { name: "Pull" })).toBeTruthy();
  });

  it("pulls without a confirm", async () => {
    stateMock.mockResolvedValue(status({ kind: "pull", label: "Pull", canBranch: false }));
    shipMock.mockResolvedValue({ ok: true, result: { ...result, kind: "pull", pulled: true } });
    const p = props();
    render(<ShipButton {...p} />);
    fireEvent.click(await screen.findByRole("button", { name: "Pull" }));
    await waitFor(() => expect(p.onShipped).toHaveBeenCalled());
    expect(shipMock).toHaveBeenCalledWith("pull", "");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  type Written = { subject: string; body: string; generated: boolean };
  type Shipped = Awaited<ReturnType<typeof shipGitChanges>>;

  async function pressCommit(): Promise<HTMLButtonElement> {
    const key = await screen.findByRole("button", { name: "Commit 3 files" });
    fireEvent.click(key);
    await pickLogin();
    fireEvent.click(commitRow());
    return key as HTMLButtonElement;
  }

  it("closes on the press, writes the blank message, then commits, naming each step", async () => {
    stateMock.mockResolvedValue(status());
    let written: (m: Written) => void = () => {};
    let shippedNow: (r: Shipped) => void = () => {};
    messageMock.mockReturnValue(new Promise((r) => (written = r)));
    shipMock.mockReturnValue(new Promise((r) => (shippedNow = r)));
    const p = props();
    render(<ShipButton {...p} />);
    const key = await pressCommit();
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(key.textContent).toBe("Writing…"));
    expect(messageMock).toHaveBeenCalledExactlyOnceWith(selected);
    expect(key.disabled).toBe(true);
    expect(shipMock).not.toHaveBeenCalled();
    written({ subject: "Fix login", body: "Why.", generated: true });
    await waitFor(() => expect(key.textContent).toBe("Committing…"));
    expect(shipMock).toHaveBeenCalledExactlyOnceWith(
      "commit_push",
      "Fix login\n\nWhy.",
      false,
      selected,
    );
    shippedNow({ ok: true, result });
    await waitFor(() => expect(p.onShipped).toHaveBeenCalledWith(result));
    await waitFor(() => expect(key.disabled).toBe(false));
  });

  it("commits a typed message without writing one", async () => {
    stateMock.mockResolvedValue(status());
    shipMock.mockResolvedValue({ ok: true, result });
    const p = props();
    render(<ShipButton {...p} />);
    fireEvent.click(await screen.findByRole("button", { name: "Commit 3 files" }));
    await pickLogin();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "My own words" } });
    fireEvent.click(screen.getByRole("button", { name: /^Commit & push to main/ }));
    await waitFor(() => expect(p.onShipped).toHaveBeenCalled());
    expect(messageMock).not.toHaveBeenCalled();
    expect(shipMock).toHaveBeenCalledExactlyOnceWith(
      "commit_push",
      "My own words",
      false,
      selected,
    );
  });

  it("reopens with git's error when the commit fails", async () => {
    stateMock.mockResolvedValue(status());
    messageMock.mockResolvedValue({ subject: "Fix login", body: "", generated: true });
    shipMock.mockResolvedValue({
      ok: false,
      error: "The commit failed.",
      detail: "lint failed: a.ts",
    });
    const p = { ...props(), onAskAgent: vi.fn(() => true) };
    render(<ShipButton {...p} />);
    await pressCommit();
    expect(await screen.findByText("The commit failed.")).toBeDefined();
    expect(screen.getByText("lint failed: a.ts")).toBeDefined();
    expect(p.onShipped).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /Ask GG/ })).toBeNull();
    expect(p.onAskAgent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Review again" }));
    await screen.findByText("0 of 2 selected");
    expect(commitRow().disabled).toBe(true);
    expect(shipMock).toHaveBeenCalledExactlyOnceWith("commit_push", "Fix login", false, selected);
  });

  it("requires a new preview after a stale fingerprint rejection", async () => {
    stateMock.mockResolvedValue(status());
    messageMock.mockRejectedValueOnce(new Error("Staged changes are stale."));
    render(<ShipButton {...props()} />);
    await pressCommit();
    expect(await screen.findByText("Staged changes are stale.")).toBeTruthy();
    expect(shipMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Review again" }));
    const checkbox = await screen.findByRole("checkbox", { name: login.path });
    expect(commitRow().disabled).toBe(true);
    const fresh = { ...selected, fingerprint: "fresh" };
    reviewMock.mockResolvedValueOnce({ ...one, selection: fresh });
    fireEvent.click(checkbox);
    await screen.findByRole("region");
    shipMock.mockResolvedValueOnce({ ok: true, result });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Fix login" } });
    fireEvent.click(commitRow());
    await waitFor(() =>
      expect(shipMock).toHaveBeenCalledExactlyOnceWith("commit_push", "Fix login", false, fresh),
    );
  });

  it("asks for a message instead of committing a placeholder when AI couldn't write one", async () => {
    stateMock.mockResolvedValue(status());
    messageMock.mockResolvedValue({ subject: "Update 3 files", body: "", generated: false });
    render(<ShipButton {...props()} />);
    await pressCommit();
    expect(
      await screen.findByText("Couldn't write one with AI. Type one to commit."),
    ).toBeDefined();
    expect(screen.getByRole("dialog", { name: "Staged files" })).toBeDefined();
    await pickLogin();
    expect(commitRow().disabled).toBe(true);
    expect(shipMock).not.toHaveBeenCalled();
  });

  it("stays busy across a remount, so a second commit can't start over the first", async () => {
    stateMock.mockResolvedValue(status());
    messageMock.mockResolvedValue({ subject: "Fix login", body: "", generated: true });
    let shippedNow: (r: Shipped) => void = () => {};
    shipMock.mockReturnValue(new Promise((r) => (shippedNow = r)));
    const first = render(<ShipButton {...props()} project="/busy" />);
    const key = await pressCommit();
    await waitFor(() => expect(key.textContent).toBe("Committing…"));
    first.unmount();
    render(<ShipButton {...props()} project="/busy" />);
    const again = screen.getByRole("button", { name: "Committing…" }) as HTMLButtonElement;
    expect(again.disabled).toBe(true);
    shippedNow({ ok: true, result });
    await waitFor(() => expect(again.disabled).toBe(false));
  });

  it("sends only the selected diff for review and never hands off a commit", async () => {
    stateMock.mockResolvedValue(status());
    const onAskAgent = vi.fn((_prompt: string, _label: string) => true).mockReturnValueOnce(false);
    const legacy = { onReview: vi.fn(() => true) };
    render(<ShipButton {...props()} {...legacy} onAskAgent={onAskAgent} />);
    fireEvent.click(await screen.findByRole("button", { name: "Commit 3 files" }));
    expect(screen.queryByRole("button", { name: /Review & commit/ })).toBeNull();
    await pickLogin();
    const review = screen.getByRole("button", { name: /^Review selection/ });
    fireEvent.click(review);
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(review);
    expect(legacy.onReview).not.toHaveBeenCalled();
    expect(onAskAgent).toHaveBeenCalledTimes(2);
    const [prompt, label] = onAskAgent.mock.calls[0];
    expect(label).toBe("Review selected changes");
    expect(prompt).toContain("Report findings only.");
    expect(prompt.endsWith(login.patch)).toBe(true);
    expect(prompt).not.toMatch(
      /commit|push|other file|unrelated staged work|one-file-fingerprint|listing only/i,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(messageMock).not.toHaveBeenCalled();
    expect(shipMock).not.toHaveBeenCalled();
  });

  it.each([
    ["commit", false],
    ["commit_push_pr", false],
    ["commit_push", true],
  ] as const)("binds %s (new branch: %s) to the exact preview", async (kind, newBranch) => {
    stateMock.mockResolvedValue(status({ kind, label: "Ship selection", canBranch: newBranch }));
    shipMock.mockResolvedValue({ ok: true, result: { ...result, kind } });
    messageMock.mockResolvedValue({ subject: "Fix login", body: "", generated: true });
    const p = props();
    render(<ShipButton {...p} />);
    fireEvent.click(await screen.findByRole("button", { name: "Commit 3 files" }));
    await pickLogin();
    fireEvent.click(
      screen.getByRole("button", { name: newBranch ? /^Open a PR instead/ : /^Ship selection/ }),
    );
    await waitFor(() => expect(p.onShipped).toHaveBeenCalledOnce());
    expect(messageMock).toHaveBeenCalledExactlyOnceWith(selected);
    expect(shipMock).toHaveBeenCalledExactlyOnceWith(kind, "Fix login", newBranch, selected);
  });

  it("invalidates an open preview on checkout changes and while the agent is working", async () => {
    stateMock.mockResolvedValue(status());
    const p = props();
    const view = render(<ShipButton {...p} />);
    fireEvent.click(await screen.findByRole("button", { name: "Commit 3 files" }));
    await pickLogin();
    view.rerender(<ShipButton {...p} refreshKey="feature|3" />);
    expect(screen.queryByRole("region")).toBeNull();
    expect(commitRow().disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain("checkout may have changed");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await pickLogin();
    view.rerender(<ShipButton {...p} refreshKey="feature|3" running />);
    expect(screen.getByText(/waits until the agent finishes/)).toBeTruthy();
    expect(commitRow().disabled).toBe(true);
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", ctrlKey: true });
    expect(messageMock).not.toHaveBeenCalled();
    expect(shipMock).not.toHaveBeenCalled();
    await act(async () => {});
  });

  it("does not ship after switching projects while the message is being written", async () => {
    stateMock.mockResolvedValue(status());
    let finish!: (m: Written) => void;
    messageMock.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const p = props();
    const view = render(<ShipButton {...p} project="/old" />);
    await pressCommit();
    view.rerender(<ShipButton {...p} project="/new" />);
    await act(async () => finish({ subject: "Fix login", body: "", generated: true }));
    expect(messageMock).toHaveBeenCalledExactlyOnceWith(selected);
    expect(shipMock).not.toHaveBeenCalled();
    expect(p.onShipped).not.toHaveBeenCalled();
  });

  it.each(["push", "push_pr"] as const)(
    "keeps %s independent of staged selection",
    async (kind) => {
      stateMock.mockResolvedValue(status({ kind, label: "Push to main", canBranch: false }));
      shipMock.mockResolvedValue({ ok: true, result: { ...result, kind } });
      const p = props();
      render(<ShipButton {...p} />);
      fireEvent.click(await screen.findByRole("button", { name: "Push" }));
      fireEvent.click(screen.getByRole("button", { name: /^Push to main/ }));
      await waitFor(() => expect(p.onShipped).toHaveBeenCalledOnce());
      expect(shipMock).toHaveBeenCalledExactlyOnceWith(kind, "", false);
      expect(reviewMock).not.toHaveBeenCalled();
      expect(messageMock).not.toHaveBeenCalled();
    },
  );

  it("opens the menu under the key, and a second press or Escape closes it", async () => {
    stateMock.mockResolvedValue(status());
    render(<ShipButton {...props()} />);
    const key = await screen.findByRole("button", { name: "Commit 3 files" });
    expect(key.getAttribute("aria-haspopup")).toBe("dialog");
    fireEvent.click(key);
    expect(key.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("dialog", { name: "Staged files" })).toBeDefined();
    fireEvent.click(key);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(key);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each(["Can't push", "Can't ship"])(
    "names a blocked action %s in the header, Git pane and dialog",
    async (label) => {
      stateMock.mockResolvedValue(
        status({ kind: "blocked", label, reason: "Both moved on.", canBranch: false }),
      );
      const view = render(<ShipButton {...props()} onOpen={vi.fn()} />);
      await screen.findByRole("button", { name: label });
      view.rerender(<ShipButton {...props()} />);
      const key = screen.getByRole("button", { name: label });
      expect(key.getAttribute("aria-disabled")).toBeNull();
      expect(key.getAttribute("aria-haspopup")).toBe("dialog");
      fireEvent.click(key);
      expect(screen.getByRole("dialog", { name: label })).toBeDefined();
      expect(screen.getByText("Both moved on.")).toBeDefined();
      expect(screen.queryByRole("textbox")).toBeNull();
    },
  );

  it("in the title row, opens the Git tab instead of the menu, even while the agent works", async () => {
    stateMock.mockResolvedValue(status());
    const onOpen = vi.fn();
    const { rerender } = render(<ShipButton {...props()} running onOpen={onOpen} />);
    const key = await screen.findByRole("button", { name: "Commit 3 files" });
    expect(key.getAttribute("aria-haspopup")).toBeNull();
    expect(key.getAttribute("aria-expanded")).toBe("false");
    expect((key as HTMLButtonElement).disabled).toBe(false);
    expect(key.getAttribute("title")).toBe("Show Git: commit, branches, pull requests");
    fireEvent.click(key);
    expect(onOpen).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
    rerender(<ShipButton {...props()} running onOpen={onOpen} open />);
    expect(key.getAttribute("aria-expanded")).toBe("true");
    expect(key.getAttribute("aria-controls")).toBe("git-pane");
  });

  it("wide, fills an action strip of its own and keeps the menu; nothing when clean", async () => {
    stateMock.mockResolvedValue(status());
    const { unmount } = render(<ShipButton {...props()} wide />);
    const key = await screen.findByRole("button", { name: "Commit 3 files" });
    expect(key.parentElement?.className).toBe("sp-action");
    expect(key.classList.contains("key-sm")).toBe(false);
    fireEvent.click(key);
    expect(screen.getByRole("dialog", { name: "Staged files" })).toBeDefined();
    unmount();
    stateMock.mockResolvedValue(status({ kind: "none", label: "Up to date", reason: "" }));
    const clean = render(<ShipButton {...props()} wide />);
    await waitFor(() => expect(stateMock).toHaveBeenCalled());
    expect(clean.container.textContent).toBe("");
  });
});

describe("shippedToast", () => {
  it("links the PR, else the pushed branch", () => {
    expect(
      shippedToast({ ...result, pr: { number: 12, url: "https://github.com/o/r/pull/12" } }, null),
    ).toEqual({ message: "Opened PR #12", url: "https://github.com/o/r/pull/12" });
    expect(shippedToast(result, "https://github.com/o/r")).toEqual({
      message: "Pushed to main",
      url: "https://github.com/o/r/tree/main",
    });
    expect(shippedToast({ ...result, pushed: false }, null).message).toBe("Committed abc1234");
  });
});

it("checks impact only on request and drops the result when the staged selection changes", async () => {
  vi.mocked(getGitMergeImpact).mockResolvedValueOnce({
    fingerprint: selected.fingerprint,
    tasks: [
      {
        task: "fix",
        status: "checked",
        uncommitted: true,
        newConflicts: [login.path],
        existingConflicts: ["before.ts"],
        resolvedConflicts: [],
        overlapOnly: [],
      },
    ],
  });
  renderMenu();
  await pickLogin();
  expect(getGitMergeImpact).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Merge impact" }));
  expect(await screen.findByText("New conflict ·")).toBeTruthy();
  expect(screen.getByText("Existing conflict ·")).toBeTruthy();
  expect(getGitMergeImpact).toHaveBeenCalledWith(selected);
  expect(shipMock).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox", { name: login.path }));
  expect(screen.queryByText("New conflict ·")).toBeNull();
});
