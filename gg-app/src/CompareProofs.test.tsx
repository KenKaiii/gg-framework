// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CompareProofs } from "./CompareProofs";
import {
  cancelWorkspaceRun,
  getWorkspaceRun,
  keepWorkspaceRun,
  proofMediaUrl,
  startWorkspaceRun,
  type WorkspaceRun,
  type WorkspaceRunSide,
} from "./agent";

vi.mock("./agent", () => ({
  getWorkspaceRun: vi.fn(),
  startWorkspaceRun: vi.fn(),
  keepWorkspaceRun: vi.fn(),
  cancelWorkspaceRun: vi.fn(),
  proofMediaUrl: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});
const models = ["a", "b"].map((id) => ({ id, name: id, provider: "provider" }));
function show() {
  return render(
    <CompareProofs
      conversationId="chat"
      models={[
        ...models,
        {
          ...models[0],
          id: "paid",
          name: "Paid",
          billing: { paid: true, label: "Fast", detail: "Paid" },
        },
        { ...models[0], id: "off", name: "Offline", unavailable: "Disconnected" },
        { ...models[0], id: "tools", name: "No tools", supportsTools: false },
      ]}
      modelsFailed={false}
      onClose={vi.fn()}
    />,
  );
}
function side(model: string): WorkspaceRunSide {
  return {
    model,
    branch: `gg/${model}`,
    sessionPath: `/sessions/${model}`,
    cwd: `/trees/${model}`,
    status: "completed",
    checks: [{ command: "pnpm test", status: "passed" }],
    error: null,
    checkError: null,
    patch: null,
    usage: null,
    evidence: [],
  };
}
const run: WorkspaceRun = {
  conversationId: "chat",
  runId: "run",
  head: "f".repeat(40),
  status: "running",
  sides: [side("a"), side("b")],
};
it("requires two explicit eligible choices, nonblank prompt and consent before starting", async () => {
  vi.mocked(getWorkspaceRun).mockResolvedValue({ state: "idle", reason: "None" });
  vi.mocked(startWorkspaceRun).mockResolvedValue({ state: "run", run });
  show();
  const [a, b] = await screen.findAllByRole("combobox");
  expect([a, b].map((el) => (el as HTMLSelectElement).value)).toEqual(["", ""]);
  expect(screen.queryByText(/Paid|Offline|No tools/)).toBeNull();
  const start = screen.getByRole("button", { name: "Start comparison" }) as HTMLButtonElement;
  fireEvent.change(a, { target: { value: "a" } });
  expect((within(b).getByText("a · provider") as HTMLOptionElement).disabled).toBe(true);
  fireEvent.change(b, { target: { value: "b" } });
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "   " } });
  fireEvent.click(screen.getByRole("checkbox"));
  expect(start.disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Build a cart" } });
  expect(start.disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(start);
  expect(await screen.findByText("Comparison: running")).toBeTruthy();
  expect(startWorkspaceRun).toHaveBeenCalledWith({
    conversationId: "chat",
    models: ["a", "b"],
    prompt: "Build a cart",
    confirmExtraUsage: true,
  });
  expect(screen.queryByText("Keep A")).toBeNull();
});
it("resumes, cancels by identity, stops polling and ignores the pre-cancel response", async () => {
  vi.useFakeTimers();
  let finish!: (result: { state: "run"; run: WorkspaceRun }) => void;
  vi.mocked(getWorkspaceRun)
    .mockResolvedValueOnce({ state: "run", run })
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValue({ state: "run", run: { ...run, status: "cancelled" } });
  vi.mocked(cancelWorkspaceRun).mockResolvedValue({
    state: "run",
    run: { ...run, status: "cancelling" },
  });
  const view = show();
  const advance = async (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  await advance(0);
  await advance(2000);
  expect(getWorkspaceRun).toHaveBeenLastCalledWith("chat", "run");
  await act(async () => {
    fireEvent.click(screen.getByText("Cancel comparison"));
  });
  expect(cancelWorkspaceRun).toHaveBeenCalledWith("chat", "run");
  await act(async () => {
    finish({ state: "run", run });
  });
  expect(screen.getByText("Comparison: cancelling")).toBeTruthy();
  await advance(6000);
  expect(screen.getByText("Comparison: cancelled")).toBeTruthy();
  view.unmount();
  await advance(4000);
  expect(getWorkspaceRun).toHaveBeenCalledTimes(3);
});
it("shows actual results and Proof stages, refuses unsafe media and keeps only the selected side", async () => {
  const a = side("a"),
    b = side("b");
  a.usage = { inputTokens: 123, outputTokens: 45, cacheRead: 7, cacheWrite: 4 };
  a.patch = { files: 3, additions: 7, deletions: 1, binary: 2 };
  a.evidence = [
    { kind: "proof", stage: "partial", id: "cart", path: "/trees/a/.gg/proof/cart/proof.json" },
    { kind: "image", path: "/trees/a/.gg/browser/cart.png" },
    { kind: "video", path: "/trees/a/.gg/device/cart.mp4" },
    { kind: "image", path: "/trees/a/.gg/browser/../../bad.png" },
    { kind: "image", path: "/tmp/file.svg" },
  ];
  b.status = "failed";
  b.error = "Project checks failed.";
  b.checks = [{ command: "pnpm test", status: "failed", failure: "Expected 3" }];
  const partial = { ...run, status: "partial", sides: [a, b] } satisfies WorkspaceRun;
  vi.mocked(getWorkspaceRun).mockResolvedValue({ state: "run", run: partial });
  vi.mocked(keepWorkspaceRun).mockResolvedValue({ state: "run", run: partial });
  vi.mocked(proofMediaUrl)
    .mockResolvedValueOnce("blob:safe")
    .mockRejectedValueOnce(new Error("Not in project"));
  show();
  expect((await screen.findByRole("img")).getAttribute("src")).toBe("blob:safe");
  expect(proofMediaUrl).toHaveBeenCalledTimes(2);
  expect(screen.getAllByText("Media unavailable in this window.")).toHaveLength(3);
  expect(screen.getAllByText("pnpm test")).toHaveLength(2);
  for (const text of [
    "Comparison: partial",
    "Expected 3",
    "partial · cart",
    "Proof unavailable",
    "3 files · +7 −1 · 2 binary",
    "123 input · 45 output",
    "Cache: 7 read · 4 written",
    "Usage unavailable",
  ])
    expect(screen.getByText(text)).toBeTruthy();
  fireEvent.click(screen.getByText("Keep B"));
  expect(await screen.findByText(/Opened B/)).toBeTruthy();
  expect(keepWorkspaceRun).toHaveBeenCalledWith("chat", "run", 1);
});
it.each(["unsupported", "stale"] as const)(
  "does not offer actions on a %s response",
  async (state) => {
    vi.mocked(getWorkspaceRun).mockResolvedValue({ state, reason: "Not available" });
    show();
    expect((await screen.findByRole("alert")).textContent).toBe("Not available");
    expect(screen.queryByText(/Start comparison|Keep A/)).toBeNull();
  },
);
