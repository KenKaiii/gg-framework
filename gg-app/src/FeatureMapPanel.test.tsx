// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { FeatureMapFeature, FeatureMapSnapshot, FixAllState } from "./agent";
import type { FixAll } from "./useFixAll";
import { FeatureMapPanel } from "./FeatureMapPanel";
import type { FeatureMap } from "./useFeatureMap";

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: "main", setTitle: vi.fn() }),
}));

afterEach(cleanup);

const feature = (over: Partial<FeatureMapFeature> = {}): FeatureMapFeature => ({
  id: "checkout",
  name: "Checkout",
  area: "Shop",
  say: "Takes payment",
  role: "feature",
  files: 2,
  lines: 900,
  maxBranches: 40,
  tested: 0,
  testable: 2,
  oldestChange: null,
  paths: ["src/pay.ts"],
  links: [],
  actions: [
    {
      id: "split:src/pay.ts",
      kind: "split",
      weight: 60,
      subject: "pay.ts",
      label: "Split pay.ts",
      why: "700 lines",
      ask: "Split pay.ts please",
      files: ["src/pay.ts"],
      rule: null,
    },
    {
      id: "errors:x",
      kind: "errors",
      weight: 88,
      subject: "boom",
      label: "Find out why",
      why: "3 times in your log",
      ask: "Look at the log",
      files: [],
      rule: "App logs are in x",
    },
  ],
  explain: "Explain checkout",
  ...over,
});
const snapshot = (over: Partial<FeatureMapSnapshot> = {}): FeatureMapSnapshot => ({
  state: "ready",
  reason: null,
  checkedAt: "2026-10-10T10:00:00.000Z",
  commit: "abc1234",
  scanned: 10,
  truncated: false,
  features: [
    feature(),
    feature({ id: "cart", name: "Cart", actions: [] }),
    feature({ id: "hub:src/App.tsx", name: "App.tsx", role: "hub", actions: [] }),
  ],
  rules: [],
  buildPrompt: "Build",
  ...over,
});
const map = (over: Partial<FeatureMap> = {}): FeatureMap => ({
  open: true,
  setOpen: vi.fn(),
  toggle: vi.fn(),
  width: null,
  setWidth: vi.fn(),
  snapshot: snapshot(),
  error: null,
  building: false,
  buildLog: [],
  working: new Set(),
  fresh: false,
  changed: new Set(),
  live: false,
  build: vi.fn(),
  run: vi.fn(() => true),
  reload: vi.fn(),
  ...over,
});
const panel = (m: FeatureMap, running = false) =>
  render(
    <FeatureMapPanel map={m} project="shop" overlay={false} running={running} onClose={vi.fn()} />,
  );

describe("FeatureMapPanel", () => {
  it("offers Build map when the project has no map, and waits while GG is busy", () => {
    const m = map({ snapshot: snapshot({ state: "none", features: [] }) });
    panel(m);
    expect(screen.getByRole("heading", { name: "shop has no map yet" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Build map" }));
    expect(m.build).toHaveBeenCalled();
    cleanup();
    panel(m, true);
    expect((screen.getByRole("button", { name: "Build map" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("has no close key of its own, and ignores Esc while it closes", () => {
    const onClose = vi.fn();
    const m = map();
    const view = render(
      <FeatureMapPanel map={m} project="shop" overlay running={false} onClose={onClose} />,
    );
    expect(screen.queryByRole("button", { name: "Close the map" })).toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    view.rerender(
      <FeatureMapPanel
        map={m}
        project="shop"
        open={false}
        overlay
        running={false}
        onClose={onClose}
      />,
    );
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows what GG does while it builds", () => {
    panel(
      map({
        snapshot: snapshot({ state: "none", features: [] }),
        building: true,
        buildLog: ["Reading src/pay.ts", "Writing the map"],
      }),
    );
    expect(screen.getByRole("heading", { name: "Mapping shop" })).toBeDefined();
    expect(screen.getByRole("log").textContent).toBe("Reading src/pay.tsWriting the map");
  });

  it("says why a project can't be mapped, and offers a retry after a failed read", () => {
    panel(
      map({
        snapshot: snapshot({
          state: "unavailable",
          features: [],
          reason: "This folder isn't a Git repository.",
        }),
      }),
    );
    expect(screen.getByText("This folder isn't a Git repository.")).toBeDefined();
    cleanup();
    const m = map({ snapshot: null, error: "The map came back unreadable." });
    panel(m);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(m.reload).toHaveBeenCalled();
  });

  it("draws each box with what's wrong, and runs its actions from the popover", () => {
    const m = map();
    panel(m);
    const box = screen.getByRole("button", { name: /^Checkout: 2 to fix: too big/ });
    expect(box.textContent).toContain("Checkout");
    expect(screen.getByRole("button", { name: /^Cart: looks fine/ })).toBeDefined();
    expect(
      screen.getByRole("button", { name: /^App\.tsx, shared by many features/ }),
    ).toBeDefined();

    fireEvent.click(box);
    const pop = screen.getByRole("dialog", { name: "Checkout: actions" });
    expect(within(pop).getByText("2 to fix")).toBeDefined();
    expect(within(pop).getByText("Too big")).toBeDefined();
    fireEvent.click(within(pop).getByRole("button", { name: "Split pay.ts" }));
    expect(m.run).toHaveBeenCalledWith(
      expect.objectContaining({ id: "checkout" }),
      expect.objectContaining({ id: "split:src/pay.ts" }),
    );

    fireEvent.click(box);
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Explain how it works" }),
    );
    expect(m.run).toHaveBeenLastCalledWith(expect.objectContaining({ id: "checkout" }), "explain");
  });

  it("keeps a finding's whole name and reason in its tooltips, since long ones are cut", () => {
    panel(map());
    fireEvent.click(screen.getByRole("button", { name: /^Checkout:/ }));
    const pop = screen.getByRole("dialog", { name: "Checkout: actions" });
    expect(within(pop).getByText("pay.ts").getAttribute("title")).toBe("pay.ts");
    expect(within(pop).getByText("700 lines").getAttribute("title")).toBe("700 lines");
    // A rule's reason keeps the rule too.
    expect(within(pop).getByText("3 times in your log").getAttribute("title")).toBe(
      "3 times in your log\n\nApp logs are in x",
    );
  });

  it("says when an action couldn't be sent", () => {
    panel(map({ run: vi.fn(() => false) }));
    fireEvent.click(screen.getByRole("button", { name: /^Checkout:/ }));
    fireEvent.click(screen.getByRole("button", { name: "Split pay.ts" }));
    expect(screen.getByRole("alert").textContent).toBe("Agent not ready. Try again.");
  });

  it("has no lens tabs, and says when GG is working", () => {
    panel(map({ working: new Set(["cart"]) }));
    expect(screen.queryByRole("group", { name: "Lens" })).toBeNull();
    expect(
      screen.getByRole("button", { name: /^Checkout: 2 to fix: too big.*, 900 lines in 2 files$/ }),
    ).toBeDefined();
    expect(screen.getByRole("button", { name: /^Cart: GG is working on it/ })).toBeDefined();
    expect(screen.getByRole("status").textContent).toBe("Updating as GG works");
    // The stamp is the tools row's meta, on its left.
    expect(screen.getByRole("status").closest(".sp-tools .sp-meta")).toBeTruthy();
  });
});

const FIX_IDLE: FixAllState = {
  status: "idle",
  step: null,
  reason: null,
  branch: null,
  phase: null,
  index: 0,
  total: 0,
  current: null,
  done: [],
  setAside: [],
  needsYou: [],
  next: [],
  discard: [],
  startedAt: null,
  updatedAt: null,
  preview: {
    fixable: 4,
    phases: { clear: 2, safety: 1, correct: 0, consolidate: 0, restructure: 1 },
    needsYou: [
      {
        featureId: "checkout",
        actionId: "todo:t",
        kind: "todo",
        label: "Finish the TODO in pay.ts",
        subject: "pay.ts",
        files: ["src/pay.ts"],
      },
    ],
    branch: "gg/fix-all-20261202-0905",
  },
};
const fixAll = (over: Partial<FixAll> = {}): FixAll => ({
  state: FIX_IDLE,
  error: null,
  start: vi.fn(async () => null),
  control: vi.fn(async () => null),
  reload: vi.fn(),
  ...over,
});
const withFixAll = (f: FixAll, m: FeatureMap = map(), running = false) =>
  render(
    <FeatureMapPanel
      map={m}
      project="shop"
      overlay={false}
      running={running}
      fixAll={f}
      onClose={vi.fn()}
    />,
  );
const fixKey = () => screen.getByRole("button", { name: /^(Fix all|Fixing)/ }) as HTMLButtonElement;

describe("FeatureMapPanel Fix all", () => {
  it("is disabled while the map isn't ready, nothing is fixable, GG works, or a run is on", () => {
    expect(withFixAll(fixAll()) && fixKey().disabled).toBe(false);
    cleanup();
    withFixAll(fixAll(), map({ building: true }));
    expect(fixKey().disabled).toBe(true);
    cleanup();
    withFixAll(fixAll({ state: { ...FIX_IDLE, preview: { ...FIX_IDLE.preview!, fixable: 0 } } }));
    expect(fixKey().disabled).toBe(true);
    expect(fixKey().title).toMatch(/Nothing on the map/);
    cleanup();
    withFixAll(fixAll(), map(), true);
    expect(fixKey().disabled).toBe(true);
    cleanup();
    const running: FixAllState = {
      ...FIX_IDLE,
      status: "running",
      step: "fixing",
      branch: "gg/fix-all-20261202-0905",
      total: 9,
      done: [],
      preview: null,
    };
    withFixAll(fixAll({ state: running }));
    expect(fixKey().disabled).toBe(true);
    expect(fixKey().textContent).toBe("Fixing 0/9");
  });

  it("re-reads what can be fixed each time the map is re-checked, not just when the project opened", () => {
    const f = fixAll({ state: { ...FIX_IDLE, preview: { ...FIX_IDLE.preview!, fixable: 0 } } });
    const view = withFixAll(f, map({ snapshot: snapshot({ checkedAt: "2026-12-02T10:00:00Z" }) }));
    const before = vi.mocked(f.reload).mock.calls.length;
    view.rerender(
      <FeatureMapPanel
        map={map({ snapshot: snapshot({ checkedAt: "2026-12-02T10:05:00Z" }) })}
        project="shop"
        overlay={false}
        running={false}
        fixAll={f}
        onClose={vi.fn()}
      />,
    );
    expect(vi.mocked(f.reload).mock.calls.length).toBe(before + 1);
    // During a run the run's own state is the truth: nothing to re-read.
    const run = fixAll({ state: { ...FIX_IDLE, status: "running", preview: null } });
    cleanup();
    withFixAll(run, map({ snapshot: snapshot({ checkedAt: "2026-12-02T10:09:00Z" }) }));
    expect(run.reload).not.toHaveBeenCalled();
  });

  it("confirms with the counts per phase, what's left for you, the branch and the rules", () => {
    const f = fixAll();
    withFixAll(f);
    fireEvent.click(fixKey());
    const dialog = screen.getByRole("dialog", { name: "Fix all" });
    expect(f.reload).toHaveBeenCalled();
    const tally = within(dialog).getByRole("table", { name: "Fixes, in the order they run" });
    const count = (name: string) =>
      within(within(tally).getByRole("rowheader", { name }).closest("tr")!).getAllByRole("cell")[0]
        .textContent;
    expect(count("Clear out")).toBe("2");
    expect(count("Safety net")).toBe("1");
    expect(count("Correctness")).toBe("0");
    expect(count("Restructure")).toBe("1");
    expect(count("To fix")).toBe("4");
    expect(count("Needs you")).toBe("1");
    // Counts only: no finding is listed.
    expect(within(dialog).queryByText("Finish the TODO in pay.ts")).toBeNull();
    // Drawn as a map box; every line the same width so the rules meet.
    expect(dialog.querySelector('.fixes-box .fm-g [data-icon="chat-dots"]')).toBeTruthy();
    const lines = [...dialog.querySelectorAll(".fixes-box-line")].map(
      (l) => (l.textContent ?? "") + "  ".repeat(l.querySelectorAll(".fm-g").length),
    );
    expect(new Set(lines.map((l) => l.length)).size).toBe(1);
    expect(lines[0]).toMatch(/^┌─ Fix all ─+┐$/);
    expect(lines[lines.length - 1]).toMatch(/^└─ 4 to fix ─+ gg\/fix-all-20261202-0905 ─┘$/);
    expect(lines.some((l) => l.includes("asks you first"))).toBe(true);
    expect(count("Branch")).toBe("gg/fix-all-20261202-0905");
    expect(dialog.textContent).toMatch(/Asks before restructuring/);
    expect(dialog.textContent).toMatch(/Nothing is pushed/);
  });

  it("says the run gets its own folder and leaves this one alone", () => {
    withFixAll(fixAll());
    fireEvent.click(fixKey());
    const dialog = screen.getByRole("dialog", { name: "Fix all" });
    expect(dialog.textContent).toMatch(
      /Runs on a new branch in its own folder; this folder and branch stay as they are, so you can keep working\. The first checks there install from scratch, and build when the checks need it\./,
    );
  });

  it("says which fixes no check reaches are left for you", () => {
    const unchecked = "38 fixes are in Swift code no check runs on, so they're left for you.";
    withFixAll(fixAll({ state: { ...FIX_IDLE, preview: { ...FIX_IDLE.preview!, unchecked } } }));
    fireEvent.click(fixKey());
    expect(screen.getByRole("dialog", { name: "Fix all" }).textContent).toContain(unchecked);
  });

  it("says what the run's folder is doing after Start, setup included", async () => {
    const f = fixAll();
    const view = withFixAll(f);
    fireEvent.click(fixKey());
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(await screen.findByText("Running your checks…")).toBeDefined();
    const committing: FixAllState = {
      ...FIX_IDLE,
      status: "running",
      step: "checking",
      activity: { label: "setting up · pnpm install", since: "2026-12-02T09:05:00.000Z" },
    };
    view.rerender(
      <FeatureMapPanel
        map={map()}
        project="shop"
        overlay={false}
        running={false}
        fixAll={{ ...f, state: committing }}
        onClose={vi.fn()}
      />,
    );
    expect(await screen.findByText("setting up · pnpm install…")).toBeDefined();
  });

  it("shows the run's live part in the box after Start: the turning mark, the check and a clock", async () => {
    const f = fixAll();
    const view = withFixAll(f);
    fireEvent.click(fixKey());
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    await waitFor(() => expect(f.start).toHaveBeenCalled());
    const checking: FixAllState = {
      ...FIX_IDLE,
      status: "running",
      step: "checking",
      activity: {
        label: "check 2 of 3 · pnpm test",
        since: new Date(Date.now() - 42_000).toISOString(),
      },
    };
    view.rerender(
      <FeatureMapPanel
        map={map()}
        project="shop"
        overlay={false}
        running={false}
        fixAll={{ ...f, state: checking }}
        onClose={vi.fn()}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: "Fix all" });
    const live = [...dialog.querySelectorAll(".fixes-box-line")].find((l) =>
      l.querySelector(".fm-g canvas.ring"),
    );
    expect(live?.textContent).toMatch(/check 2 of 3 · pnpm test +4[23]s/);
  });

  it("stops the start when cancelled after Start, and keeps the box up meanwhile", async () => {
    const f = fixAll();
    const view = withFixAll(f);
    fireEvent.click(fixKey());
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(await screen.findByText("Running your checks…")).toBeDefined();
    // The started run's state has no preview; the box the user confirmed stays.
    const checking: FixAllState = {
      ...FIX_IDLE,
      status: "running",
      step: "checking",
      preview: null,
    };
    view.rerender(
      <FeatureMapPanel
        map={map()}
        project="shop"
        overlay={false}
        running={false}
        fixAll={{ ...f, state: checking }}
        onClose={vi.fn()}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: "Fix all" });
    expect(dialog.querySelector(".fixes-box-line")?.textContent).toMatch(/^┌─ Fix all/);
    expect(dialog.textContent).toMatch(/4 to fix/);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(f.control).toHaveBeenCalledWith("stop");
    expect(screen.queryByRole("dialog", { name: "Fix all" })).toBeNull();
  });

  it("hides without stopping when clicked away after Start, and keeps the run going", async () => {
    const f = fixAll({ start: vi.fn(() => new Promise<string | null>(() => {})) });
    withFixAll(f);
    fireEvent.click(fixKey());
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(await screen.findByText("Running your checks…")).toBeDefined();
    const backdrop = document.querySelector(".modal-backdrop")!;
    fireEvent.mouseDown(backdrop, { target: backdrop });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Fix all" })).toBeNull());
    expect(f.control).not.toHaveBeenCalled();
  });

  it("folds a failing check's output under one readable sentence", async () => {
    const reason =
      "The project's checks fail before any fix (`npm run test`), so every fix would be rolled back. Fix that first.\n\n\n Test Files  2 failed | 397 passed (399)";
    const f = fixAll({ start: vi.fn(async () => reason) });
    withFixAll(f);
    fireEvent.click(fixKey());
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(
      "The project's checks fail before any fix (npm run test), so every fix would be rolled back. Fix that first.",
    );
    expect(alert.querySelector("code")?.textContent).toBe("npm run test");
    const details = document.querySelector(".fixes-output")!;
    expect(details.hasAttribute("open")).toBe(false);
    expect(details.querySelector("pre")?.textContent).toBe(
      " Test Files  2 failed | 397 passed (399)",
    );
  });

  it("only closes when cancelled before Start", () => {
    const f = fixAll();
    withFixAll(f);
    fireEvent.click(fixKey());
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(f.control).not.toHaveBeenCalled();
  });

  it("draws loading in the same box, the same width", () => {
    withFixAll(fixAll({ state: null }));
    fireEvent.click(fixKey());
    const dialog = screen.getByRole("dialog", { name: "Fix all" });
    // The working mark is a canvas two cells wide.
    const lines = [...dialog.querySelectorAll(".fixes-box-line")].map(
      (l) => (l.textContent ?? "") + "  ".repeat(l.querySelectorAll(".fm-g").length),
    );
    expect(new Set(lines.map((l) => l.length)).size).toBe(1);
    expect(lines[0]?.length).toBe(50);
    expect(lines.some((l) => l.includes("reading the map"))).toBe(true);
    expect(dialog.querySelectorAll(".fixes-box .fm-g canvas")).toHaveLength(1);
    expect(within(dialog).getByRole("status").textContent).toBe("Reading the map…");
  });

  it("shows a refused start in the dialog", async () => {
    const f = fixAll({ start: vi.fn(async () => "There are 2 uncommitted files.") });
    withFixAll(f);
    fireEvent.click(fixKey());
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect((await screen.findByRole("alert")).textContent).toBe("There are 2 uncommitted files.");
    expect(screen.getByRole("dialog", { name: "Fix all" })).toBeDefined();
  });

  it("isn't closed or refused by an earlier run's finished state", async () => {
    const earlier: FixAllState = {
      ...FIX_IDLE,
      status: "stopped",
      reason: "An old refusal.",
      preview: FIX_IDLE.preview,
    };
    const f = fixAll({ state: earlier, start: vi.fn(() => new Promise<string | null>(() => {})) });
    withFixAll(f);
    fireEvent.click(fixKey());
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(await screen.findByText("Running your checks…")).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("dialog", { name: "Fix all" })).toBeDefined();
  });

  it("waits for the baseline checks, showing their failure in the dialog", async () => {
    const f = fixAll();
    const view = withFixAll(f);
    fireEvent.click(fixKey());
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(await screen.findByText("Running your checks…")).toBeDefined();
    const failed: FixAllState = {
      ...FIX_IDLE,
      status: "stopped",
      reason: "The project's checks fail before any fix (`pnpm test`).",
      preview: FIX_IDLE.preview,
    };
    view.rerender(
      <FeatureMapPanel
        map={map()}
        project="shop"
        overlay={false}
        running={false}
        fixAll={{ ...f, state: failed }}
        onClose={vi.fn()}
      />,
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(/checks fail before any fix/);
    // Closing the dialog clears the refused start.
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(f.control).toHaveBeenCalledWith("stop");
  });
});
