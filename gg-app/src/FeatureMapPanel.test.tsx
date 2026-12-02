// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { FeatureMapFeature, FeatureMapSnapshot } from "./agent";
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
  });
});
