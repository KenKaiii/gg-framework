// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { getPrStatus, openUrl } from "./agent";
import { PR_REFRESH_MS, PrCard, prFoldedState } from "./PrCard";
import { rememberPrStatus, resetPrStatusCache } from "./pr-card";

vi.mock("./agent", () => ({
  getPrStatus: vi.fn(),
  openUrl: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  resetPrStatusCache();
  localStorage.clear();
});

const pr = { owner: "acme", repo: "app", number: 9, url: "https://github.com/acme/app/pull/9" };

describe("PrCard", () => {
  it("shows the PR's title and replies through its buttons", async () => {
    vi.mocked(getPrStatus).mockResolvedValue({ title: "Fix login redirect", state: "OPEN" });
    const onShip = vi.fn();
    const onRequestChanges = vi.fn();
    render(<PrCard pr={pr} running={false} onShip={onShip} onRequestChanges={onRequestChanges} />);
    expect(await screen.findByText("Fix login redirect")).toBeTruthy();
    const ref = screen.getByTitle("acme/app#9");
    expect(ref.textContent).toBe("acme/app#9");
    expect(ref.querySelector(".trunc")?.textContent).toBe("acme/app");
    fireEvent.click(screen.getByRole("button", { name: "Ship it" }));
    expect(onShip).toHaveBeenCalledWith(pr);
    fireEvent.click(screen.getByRole("button", { name: "Request changes" }));
    expect(onRequestChanges).toHaveBeenCalledWith(pr);
    fireEvent.click(screen.getByRole("button", { name: "Open on GitHub" }));
    expect(openUrl).toHaveBeenCalledWith(pr.url);
  });

  it("folds once answered, and reads GitHub again when a run ends", async () => {
    vi.mocked(getPrStatus).mockResolvedValue({ title: "Fix login", state: "OPEN" });
    const { rerender } = render(
      <PrCard pr={pr} answer="ship" running onShip={vi.fn()} onRequestChanges={vi.fn()} />,
    );
    // Answered "ship" while its run goes: one line, "Merging".
    expect(screen.getByText("Merging")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ship it" })).toBeNull();
    expect(getPrStatus).not.toHaveBeenCalled();
    vi.mocked(getPrStatus).mockResolvedValue({ title: "Fix login", state: "MERGED" });
    rerender(
      <PrCard pr={pr} answer="ship" running={false} onShip={vi.fn()} onRequestChanges={vi.fn()} />,
    );
    await waitFor(() => expect(screen.getByText(/Shipped/)).toBeTruthy());
    expect(getPrStatus).toHaveBeenCalledWith(pr.url);
  });

  it("stays usable when GitHub can't be reached", async () => {
    vi.mocked(getPrStatus).mockResolvedValue(null);
    render(<PrCard pr={pr} running={false} onShip={vi.fn()} onRequestChanges={vi.fn()} />);
    await waitFor(() => expect(getPrStatus).toHaveBeenCalled());
    expect(screen.getByText("Pull request")).toBeTruthy();
    expect(screen.getByText("Waiting on you")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ship it" })).toBeTruthy();
  });
});

describe("PrCard after a ship that didn't merge", () => {
  it("reopens with a note while the PR is still open", async () => {
    vi.mocked(getPrStatus).mockResolvedValue({
      title: "Fix login",
      state: "OPEN",
      head: "fix-login",
      base: "main",
    });
    render(
      <PrCard pr={pr} after="ship" running={false} onShip={vi.fn()} onRequestChanges={vi.fn()} />,
    );
    expect(await screen.findByText(/Not merged yet/)).toBeTruthy();
    expect(screen.getByText("fix-login → main").title).toBe("fix-login → main");
    const actions = screen.getByRole("group", { name: "Pull request actions" });
    expect(actions.classList.contains("key-group")).toBe(true);
    expect(screen.getByRole("button", { name: "Request changes" }).parentElement).toBe(actions);
    expect(screen.getByRole("button", { name: "Ship it" }).parentElement).toBe(actions);
    expect(actions.contains(screen.getByText("Not merged yet"))).toBe(false);
  });

  it("shows no note on a card nobody shipped yet", async () => {
    vi.mocked(getPrStatus).mockResolvedValue({ title: "Fix login", state: "OPEN" });
    render(<PrCard pr={pr} running={false} onShip={vi.fn()} onRequestChanges={vi.fn()} />);
    await screen.findByText("Fix login");
    expect(screen.queryByText(/Not merged yet/)).toBeNull();
  });
});

describe("PrCard refresh", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("re-reads GitHub on focus and every few minutes while idle, until merged", async () => {
    vi.useFakeTimers();
    vi.mocked(getPrStatus).mockResolvedValue({ title: "Fix login", state: "OPEN" });
    render(<PrCard pr={pr} running={false} onShip={vi.fn()} onRequestChanges={vi.fn()} />);
    expect(getPrStatus).toHaveBeenCalledTimes(1);
    await act(async () => {
      fireEvent.focus(window);
    });
    expect(getPrStatus).toHaveBeenCalledTimes(2);
    vi.mocked(getPrStatus).mockResolvedValue({ title: "Fix login", state: "MERGED" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PR_REFRESH_MS);
    });
    expect(getPrStatus).toHaveBeenCalledTimes(3);
    expect(screen.getByText(/Shipped/)).toBeTruthy();
    await act(async () => {
      fireEvent.focus(window);
      await vi.advanceTimersByTimeAsync(PR_REFRESH_MS * 2);
    });
    expect(getPrStatus).toHaveBeenCalledTimes(3);
  });

  it("doesn't poll while a run is going", async () => {
    vi.useFakeTimers();
    vi.mocked(getPrStatus).mockResolvedValue({ title: "Fix login", state: "OPEN" });
    render(<PrCard pr={pr} running onShip={vi.fn()} onRequestChanges={vi.fn()} />);
    await act(async () => {
      fireEvent.focus(window);
      await vi.advanceTimersByTimeAsync(PR_REFRESH_MS);
    });
    expect(getPrStatus).not.toHaveBeenCalled();
  });
});

describe("prFoldedState", () => {
  it("prefers GitHub's state over the user's answer", () => {
    expect(prFoldedState(null, undefined)).toBeNull();
    expect(prFoldedState({ title: "", state: "OPEN" }, "changes")).toBe("Changes requested");
    expect(prFoldedState({ title: "", state: "CLOSED" }, "ship")).toBe("Closed");
    expect(prFoldedState({ title: "", state: "MERGED" }, "changes")).toBe("Shipped");
  });
});

describe("PrCard remount", () => {
  it("keeps a verified merge when the branch changes and an older lookup returns Open", async () => {
    let resolve!: (s: { title: string; state: "OPEN" }) => void;
    vi.mocked(getPrStatus).mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const props = { pr, running: false, onShip: vi.fn(), onRequestChanges: vi.fn() };
    const { rerender, unmount } = render(<PrCard {...props} />);
    rerender(<PrCard {...props} branchActions={<button>Switch to main</button>} />);
    rerender(<PrCard {...props} />);
    await act(async () => resolve({ title: "Fix login", state: "OPEN" }));
    expect(screen.getByText("Shipped")).toBeTruthy();
    expect(screen.getByText("Fix login")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ship it" })).toBeNull();
    unmount();
    resetPrStatusCache();
    render(<PrCard {...props} />);
    expect(screen.getByText("Shipped")).toBeTruthy();
    expect(getPrStatus).toHaveBeenCalledOnce();
  });

  it("keeps one row and never offers a second merge based on the pre-ship status", async () => {
    rememberPrStatus(pr.url, { title: "Fix login", state: "OPEN" });
    let resolve!: (status: { title: string; state: "MERGED" }) => void;
    vi.mocked(getPrStatus).mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    render(
      <PrCard pr={pr} after="ship" running={false} onShip={vi.fn()} onRequestChanges={vi.fn()} />,
    );
    const row = screen.getByRole("group", { name: "Pull request acme/app#9" });
    expect(row.classList.contains("chat-card")).toBe(false);
    const ref = screen.getByRole("button", { name: "Open on GitHub" });
    expect(screen.getByText("Fix login")).toBeTruthy();
    expect(screen.queryByText("Not merged yet")).toBeNull();
    expect(screen.queryByRole("button", { name: "Ship it" })).toBeNull();
    await act(async () => resolve({ title: "Fix login", state: "MERGED" }));
    expect(screen.getByRole("group", { name: "Pull request acme/app#9" })).toBe(row);
    expect(screen.getByRole("button", { name: "Open on GitHub" })).toBe(ref);
    expect(screen.getByRole("status").textContent).toBe("Shipped");
    expect(screen.queryByRole("button", { name: "Ship it" })).toBeNull();
  });

  it("hides Ship it until GitHub answers the first time", async () => {
    let answer: (s: { title: string; state: "MERGED" }) => void = () => {};
    vi.mocked(getPrStatus).mockReturnValue(new Promise((r) => (answer = r)));
    render(<PrCard pr={pr} running={false} onShip={vi.fn()} onRequestChanges={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Ship it" })).toBeNull();
    await act(async () => answer({ title: "Fix login", state: "MERGED" }));
    expect(screen.getByText("Shipped")).toBeTruthy();
  });

  it("opens an already-merged PR as Shipped straight away, even after a restart", async () => {
    vi.mocked(getPrStatus).mockResolvedValue({ title: "Fix login", state: "MERGED" });
    render(<PrCard pr={pr} running={false} onShip={vi.fn()} onRequestChanges={vi.fn()} />);
    await screen.findByText("Shipped");
    cleanup();
    resetPrStatusCache();
    vi.mocked(getPrStatus).mockClear();
    render(<PrCard pr={pr} running={false} onShip={vi.fn()} onRequestChanges={vi.fn()} />);
    expect(screen.getByText("Shipped")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ship it" })).toBeNull();
    expect(getPrStatus).not.toHaveBeenCalled();
  });
});
