// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  getGitShipState,
  shipGitChanges,
  writeGitCommitMessage,
  type GitShipStatus,
} from "./agent";
import { GitShipModal, ShipButton, shipFixPrompt, shippedToast } from "./GitShipModal";

vi.mock("./agent", () => ({
  getGitShipState: vi.fn(),
  shipGitChanges: vi.fn(),
  writeGitCommitMessage: vi.fn(),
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
});

function renderModal(over: Partial<Parameters<typeof GitShipModal>[0]> = {}) {
  const props = {
    status: status(),
    onClose: vi.fn(),
    onShipped: vi.fn(),
    onAskAgent: vi.fn(() => true),
    onShowChanges: vi.fn(),
    ...over,
  };
  render(<GitShipModal {...props} />);
  return props;
}

describe("GitShipModal", () => {
  it("fills in the AI message, names the target and commits with the edited text", async () => {
    messageMock.mockResolvedValue({ subject: "Fix login", body: "Why.", generated: true });
    shipMock.mockResolvedValue({ ok: true, result });
    const props = renderModal();
    expect(screen.getByText(/Commits 3 changed files and pushes them to main/)).toBeDefined();
    const box = await screen.findByDisplayValue(/Fix login/);
    expect((box as HTMLTextAreaElement).value).toBe("Fix login\n\nWhy.");
    fireEvent.change(box, { target: { value: "Fix login redirect" } });
    fireEvent.click(screen.getByRole("button", { name: "Commit & push to main" }));
    await waitFor(() => expect(props.onShipped).toHaveBeenCalledWith(result));
    expect(shipMock).toHaveBeenCalledWith("commit_push", "Fix login redirect", false);
  });

  it("keeps what the user typed while the message was still being written", async () => {
    let resolve: (m: { subject: string; body: string; generated: boolean }) => void = () => {};
    messageMock.mockReturnValue(new Promise((r) => (resolve = r)));
    renderModal();
    expect(screen.getByText(/writing a commit message…/)).toBeDefined();
    const box = screen.getByRole("textbox", { name: /Commit message/ });
    fireEvent.change(box, { target: { value: "My own words" } });
    resolve({ subject: "AI words", body: "", generated: true });
    await waitFor(() => expect(screen.queryByText(/writing a commit message…/)).toBeNull());
    expect((box as HTMLTextAreaElement).value).toBe("My own words");
  });

  it("opens a PR from a new branch instead", async () => {
    messageMock.mockResolvedValue({ subject: "Fix login", body: "", generated: true });
    shipMock.mockResolvedValue({ ok: true, result });
    renderModal();
    await screen.findByDisplayValue("Fix login");
    fireEvent.click(screen.getByRole("button", { name: "Open a PR instead" }));
    await waitFor(() => expect(shipMock).toHaveBeenCalledWith("commit_push", "Fix login", true));
  });

  it("shows git's error and hands it to the agent", async () => {
    messageMock.mockResolvedValue({ subject: "Fix login", body: "", generated: true });
    shipMock.mockResolvedValue({
      ok: false,
      error: "The commit failed.",
      detail: "lint failed: a.ts",
    });
    const props = renderModal();
    await screen.findByDisplayValue("Fix login");
    fireEvent.click(screen.getByRole("button", { name: "Commit & push to main" }));
    expect(await screen.findByText("The commit failed.")).toBeDefined();
    expect(screen.getByText("lint failed: a.ts")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Ask GG to fix" }));
    expect(props.onAskAgent).toHaveBeenCalledWith(
      shipFixPrompt("Commit & push to main", "The commit failed.", "lint failed: a.ts"),
      "Fix: Commit & push to main",
    );
    expect(props.onClose).toHaveBeenCalled();
  });

  it("explains a blocked state without asking for a message", () => {
    renderModal({
      status: status({
        kind: "blocked",
        label: "Can't push",
        reason: "main and origin/main have both moved on.",
        canBranch: false,
      }),
    });
    expect(screen.getByText("main and origin/main have both moved on.")).toBeDefined();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(messageMock).not.toHaveBeenCalled();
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
