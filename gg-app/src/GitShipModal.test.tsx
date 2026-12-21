// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  getGitShipState,
  shipGitChanges,
  writeGitCommitMessage,
  type GitShipStatus,
} from "./agent";
import { GitShipModal, ShipButton, ShipMenu, shipFixPrompt, shippedToast } from "./GitShipModal";

vi.mock("./agent", () => ({
  getGitShipState: vi.fn(),
  shipGitChanges: vi.fn(),
  writeGitCommitMessage: vi.fn(),
  setShipProofPublish: vi.fn(async (publish: boolean) => ({ publish, latest: null })),
}));
vi.mock("./sounds", () => ({ playSound: vi.fn() }));

const stateMock = vi.mocked(getGitShipState);
const shipMock = vi.mocked(shipGitChanges);
const messageMock = vi.mocked(writeGitCommitMessage);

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
    fireEvent.click(box);
    expect(setShipProofPublish).toHaveBeenCalledWith(true);
    expect((box as HTMLInputElement).checked).toBe(true);
  });

  it("shows no Proof row without a recent Proof", () => {
    renderMenu();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("opens ready, writing nothing, and commits with what the user typed", () => {
    const props = renderMenu();
    expect(screen.getByRole("dialog", { name: "3 changed files" })).toBeDefined();
    expect(messageMock).not.toHaveBeenCalled();
    const box = screen.getByRole("textbox", { name: "Commit message" });
    expect((box as HTMLTextAreaElement).value).toBe("");
    fireEvent.change(box, { target: { value: "Fix login redirect" } });
    fireEvent.click(screen.getByRole("button", { name: /^Commit & push to main/ }));
    expect(props.onRun).toHaveBeenCalledWith("Fix login redirect", false);
  });

  it("lets a blank message through for GG to write", () => {
    const props = renderMenu();
    expect(screen.getByPlaceholderText("Message, or leave blank and GG writes it")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /^Commit & push to main/ }));
    expect(props.onRun).toHaveBeenCalledWith("", false);
  });

  it("runs on Cmd+Enter from the message, and leaves a plain Enter as a new line", () => {
    const props = renderMenu();
    const box = screen.getByRole("textbox", { name: "Commit message" });
    fireEvent.change(box, { target: { value: "Fix login" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(props.onRun).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect(props.onRun).toHaveBeenCalledWith("Fix login", false);
  });

  it("opens a PR from a new branch instead", () => {
    const props = renderMenu();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Fix login" } });
    fireEvent.click(screen.getByRole("button", { name: /^Open a PR instead/ }));
    expect(props.onRun).toHaveBeenCalledWith("Fix login", true);
  });

  it("puts the agent's review first, where Enter lands", () => {
    const onReview = vi.fn();
    const props = renderMenu({ onReview });
    const rows = screen.getAllByRole("button").filter((b) => b.classList.contains("ship-row"));
    expect(rows.map((r) => r.firstChild?.textContent)).toEqual([
      "Review & commit",
      "Commit & push to main",
      "Open a PR instead",
    ]);
    expect(rows[0]?.textContent).toContain("GG checks and reviews it, then pushes");
    // Opened by a click: no row is lit, the list holds focus and Enter runs the first row.
    const list = rows[0]?.parentElement as HTMLElement;
    expect(list.hasAttribute("data-pop-focus")).toBe(true);
    expect(rows.some((r) => r.hasAttribute("data-pop-focus"))).toBe(false);
    expect(screen.getByRole("textbox").hasAttribute("data-pop-focus")).toBe(false);
    fireEvent.keyDown(list, { key: "Enter" });
    expect(onReview).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(list, { key: "ArrowDown" });
    expect(document.activeElement).toBe(rows[0]);
    expect(props.onRun).not.toHaveBeenCalled();
  });

  it("lands on the review row itself when opened from the keyboard", () => {
    renderMenu({ onReview: vi.fn(), keyboard: true });
    const review = screen.getByRole("button", { name: /^Review & commit/ });
    expect(review.hasAttribute("data-pop-focus")).toBe(true);
    expect(review.parentElement?.hasAttribute("data-pop-focus")).toBe(false);
  });

  it("gives every row the keys' dust fill and a beat in the entrance", () => {
    renderMenu({ onReview: vi.fn() });
    const rows = screen.getAllByRole("button").filter((b) => b.classList.contains("ship-row"));
    expect(rows.every((r) => r.hasAttribute("data-dust") && r.classList.contains("pop-row"))).toBe(
      true,
    );
    expect(rows.map((r) => r.style.getPropertyValue("--i"))).toEqual(["0", "2", "3"]);
    expect(screen.getByRole("dialog").classList.contains("studio")).toBe(true);
  });

  it("starts in the message when there is no review to offer", () => {
    renderMenu();
    expect(screen.queryByRole("button", { name: /^Review & commit/ })).toBeNull();
    expect(screen.getByRole("textbox").hasAttribute("data-pop-focus")).toBe(true);
  });

  it("walks the rows with the arrow keys, wrapping round", () => {
    renderMenu({ onReview: vi.fn() });
    const review = screen.getByRole("button", { name: /^Review & commit/ });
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

  it("asks for a message when AI couldn't write one", () => {
    const props = renderMenu({ unwritten: true, onReview: vi.fn() });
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
    expect(props.onRun).toHaveBeenCalledWith("Fix login", false);
  });

  it("pushes without asking for a message or offering a review", () => {
    const pushing = status({ kind: "push", label: "Push to main", canBranch: false });
    pushing.state.ahead = 2;
    const props = renderMenu({ status: pushing, onReview: vi.fn() });
    expect(screen.getByRole("dialog", { name: "2 unpushed commits" })).toBeDefined();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Review & commit/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Push to main/ }));
    expect(props.onRun).toHaveBeenCalledWith("", false);
  });

  it("opens the changes from its heading", () => {
    const props = renderMenu();
    fireEvent.click(screen.getByRole("button", { name: "View changes" }));
    expect(props.onShowChanges).toHaveBeenCalled();
  });

  it("has no View changes where the changes already show (the Git tab)", () => {
    renderMenu({ onShowChanges: undefined });
    expect(screen.queryByRole("button", { name: "View changes" })).toBeNull();
  });
});

describe("GitShipModal", () => {
  it("shows git's error and hands it to the agent", () => {
    const props = {
      status: status(),
      failure: { error: "The commit failed.", detail: "lint failed: a.ts" },
      onClose: vi.fn(),
      onAskAgent: vi.fn(() => true),
    };
    render(<GitShipModal {...props} />);
    expect(screen.getByText("The commit failed.")).toBeDefined();
    expect(screen.getByText("lint failed: a.ts")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Ask GG to fix" }));
    expect(props.onAskAgent).toHaveBeenCalledWith(
      shipFixPrompt("Commit & push to main", "The commit failed.", "lint failed: a.ts"),
      "Fix: Commit & push to main",
    );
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
    expect(screen.getByRole("button", { name: "Ask GG to fix" })).toBeDefined();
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
    fireEvent.click(screen.getByRole("button", { name: /^Commit & push to main/ }));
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
    expect(key.disabled).toBe(true);
    expect(shipMock).not.toHaveBeenCalled();
    written({ subject: "Fix login", body: "Why.", generated: true });
    await waitFor(() => expect(key.textContent).toBe("Committing…"));
    expect(shipMock).toHaveBeenCalledWith("commit_push", "Fix login\n\nWhy.", false);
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
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "My own words" } });
    fireEvent.click(screen.getByRole("button", { name: /^Commit & push to main/ }));
    await waitFor(() => expect(p.onShipped).toHaveBeenCalled());
    expect(messageMock).not.toHaveBeenCalled();
    expect(shipMock).toHaveBeenCalledWith("commit_push", "My own words", false);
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
    fireEvent.click(screen.getByRole("button", { name: "Ask GG to fix" }));
    expect(p.onAskAgent).toHaveBeenCalled();
    // Closing re-reads the repo: let that land before the test ends.
    await act(async () => {});
  });

  it("asks for a message instead of committing a placeholder when AI couldn't write one", async () => {
    stateMock.mockResolvedValue(status());
    messageMock.mockResolvedValue({ subject: "Update 3 files", body: "", generated: false });
    render(<ShipButton {...props()} />);
    await pressCommit();
    expect(
      await screen.findByText("Couldn't write one with AI. Type one to commit."),
    ).toBeDefined();
    expect(screen.getByRole("dialog", { name: "3 changed files" })).toBeDefined();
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

  it("hands the commit to the agent from the key", async () => {
    stateMock.mockResolvedValue(status());
    const onReview = vi.fn(() => true);
    render(<ShipButton {...props()} onReview={onReview} />);
    fireEvent.click(await screen.findByRole("button", { name: "Commit 3 files" }));
    fireEvent.click(screen.getByRole("button", { name: /^Review & commit/ }));
    expect(onReview).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(messageMock).not.toHaveBeenCalled();
    expect(shipMock).not.toHaveBeenCalled();
    await act(async () => {});
  });

  it("opens the menu under the key, and a second press or Escape closes it", async () => {
    stateMock.mockResolvedValue(status());
    render(<ShipButton {...props()} />);
    const key = await screen.findByRole("button", { name: "Commit 3 files" });
    expect(key.getAttribute("aria-haspopup")).toBe("dialog");
    fireEvent.click(key);
    expect(key.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("dialog", { name: "3 changed files" })).toBeDefined();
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
    expect(screen.getByRole("dialog", { name: "3 changed files" })).toBeDefined();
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
