// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayMemorySnapshot, SidecarEvent } from "./agent";

const api = vi.hoisted(() => {
  const listeners = new Set<(e: { type: string; data: unknown }) => void>();
  return {
    listeners,
    playMemory: vi.fn(),
    deletePlayMemory: vi.fn(async () => {}),
    isPlayMemoryChangeEvent: (e: { type: string }) => e.type === "play_memory_change",
    subscribe: (fn: (e: { type: string; data: unknown }) => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
});
vi.mock("./agent", () => api);

import { PlayMemorySection } from "./PlayMemorySection";

const DAY = 86_400_000;
const today = new Date().toISOString();
const old = new Date(Date.now() - 40 * DAY).toISOString();

function snap(over: Partial<PlayMemorySnapshot> = {}): PlayMemorySnapshot {
  return {
    channel: [
      { id: "m1", text: "Never push to main", kind: "rule", createdAt: old, confirmedAt: old },
      { id: "m2", text: "Release on Fridays", kind: "decision", createdAt: old, confirmedAt: old },
      {
        id: "m3",
        text: "Code freeze",
        kind: "rule",
        createdAt: today,
        confirmedAt: today,
        expiresAt: "2099-01-01",
      },
    ],
    shared: [{ id: "s1", text: "Name is Ken", kind: "fact", createdAt: today, confirmedAt: today }],
    channelMax: 80,
    sharedMax: 20,
    ...over,
  };
}

const emit = (event: SidecarEvent): void => {
  for (const fn of api.listeners) fn(event);
};

describe("PlayMemorySection", () => {
  beforeEach(() => {
    api.playMemory.mockResolvedValue(snap());
  });
  afterEach(() => {
    cleanup();
    api.listeners.clear();
    vi.clearAllMocks();
  });

  it("lists the channel's memory and the shared facts, with kind, count and age", async () => {
    render(<PlayMemorySection channelId="crew" channelName="crew" leadName="Kapitan" />);
    const list = await screen.findByRole("list", { name: "#crew's memory" });
    expect(api.playMemory).toHaveBeenCalledWith("crew");
    const rows = within(list).getAllByRole("listitem");
    expect(rows.map((r) => r.querySelector(".pm-text b")?.textContent)).toEqual([
      "Never push to main",
      "Release on Fridays",
      "Code freeze",
    ]);
    // A rule never ages; a decision unconfirmed for 30 days is re-checked before use.
    expect(within(rows[0]!).getByText("Rule, 5w")).toBeTruthy();
    expect(
      within(rows[1]!).getByText("Decision, 5w old: re-checked before use").dataset.check,
    ).toBe("true");
    expect(within(rows[2]!).getByText("Rule, until 2099-01-01")).toBeTruthy();
    expect(screen.getByLabelText("3 of 80").textContent).toBe("3/80");
    const shared = screen.getByRole("list", { name: "About you, read by every captain" });
    expect(within(shared).getByText("Name is Ken")).toBeTruthy();
    expect(screen.getByLabelText("1 of 20")).toBeTruthy();
  });

  it("says what goes there when it's empty", async () => {
    api.playMemory.mockResolvedValue(snap({ channel: [], shared: [] }));
    render(<PlayMemorySection channelId="crew" channelName="crew" leadName="Kapitan" />);
    const own = await screen.findByRole("list", { name: "#crew's memory" });
    expect(within(own).getByText("Nothing yet")).toBeTruthy();
    expect(
      within(own).getByText(/Kapitan keeps your rules, decisions and lessons here/),
    ).toBeTruthy();
    const shared = screen.getByRole("list", { name: "About you, read by every captain" });
    expect(within(shared).getByText(/every captain will know it/)).toBeTruthy();
    // Nothing to delete in an empty list.
    expect(screen.queryByRole("button", { name: /^Delete memory/ })).toBeNull();
  });

  it("shows a long memory a page at a time, flicking forward and back", async () => {
    const many = Array.from({ length: 23 }, (_, i) => ({
      id: `m${i + 1}`,
      text: `Lesson number ${i + 1}`,
      kind: "lesson" as const,
      createdAt: today,
      confirmedAt: today,
    }));
    api.playMemory.mockResolvedValue(snap({ channel: many }));
    render(<PlayMemorySection channelId="crew" channelName="crew" leadName="Kapitan" />);
    const list = await screen.findByRole("list", { name: "#crew's memory" });
    const texts = () =>
      within(list)
        .getAllByRole("listitem")
        .map((r) => r.querySelector("b")?.textContent);
    expect(texts()).toHaveLength(10);
    expect(texts()[0]).toBe("Lesson number 1");
    const pager = screen.getByRole("group", { name: "Pages of #crew's memory" });
    expect(pager.textContent).toContain("1–10 of 23");
    const prev = within(pager).getByRole("button", { name: "Previous page" }) as HTMLButtonElement;
    const next = within(pager).getByRole("button", { name: "Next page" }) as HTMLButtonElement;
    expect(prev.disabled).toBe(true);
    fireEvent.click(next);
    expect(texts()[0]).toBe("Lesson number 11");
    fireEvent.click(next);
    expect(texts()).toEqual(["Lesson number 21", "Lesson number 22", "Lesson number 23"]);
    expect(pager.textContent).toContain("21–23 of 23");
    expect(next.disabled).toBe(true);
    fireEvent.click(prev);
    expect(texts()[0]).toBe("Lesson number 11");
    // A short list has no pager.
    expect(screen.queryByRole("group", { name: /^Pages of About you/ })).toBeNull();
  });

  it("deletes an entry and reads the memory again", async () => {
    render(<PlayMemorySection channelId="crew" channelName="crew" leadName="Kapitan" />);
    await screen.findByText("Name is Ken");
    api.playMemory.mockResolvedValue(snap({ shared: [] }));
    fireEvent.click(screen.getByRole("button", { name: "Delete memory: Name is Ken" }));
    expect(api.deletePlayMemory).toHaveBeenCalledWith("crew", "s1");
    await waitFor(() => expect(screen.queryByText("Name is Ken")).toBeNull());
    await waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "Delete memory: Never push to main",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
  });

  it("shows why a delete failed", async () => {
    api.deletePlayMemory.mockRejectedValueOnce(new Error("No memory m1."));
    render(<PlayMemorySection channelId="crew" channelName="crew" leadName="Kapitan" />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Delete memory: Never push to main" }),
    );
    expect((await screen.findByRole("alert")).textContent).toBe("No memory m1.");
    await waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "Delete memory: Never push to main",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
  });

  it("refreshes on its own channel's changes and shared ones, not other channels'", async () => {
    render(<PlayMemorySection channelId="crew" channelName="crew" leadName="Kapitan" />);
    await screen.findByText("Name is Ken");
    expect(api.playMemory).toHaveBeenCalledTimes(1);
    act(() => emit({ type: "play_memory_change", data: { channelId: "ops", shared: false } }));
    expect(api.playMemory).toHaveBeenCalledTimes(1);
    api.playMemory.mockResolvedValue(snap({ channel: [] }));
    act(() => emit({ type: "play_memory_change", data: { channelId: "crew", shared: false } }));
    await waitFor(() => expect(screen.queryByText("Never push to main")).toBeNull());
    api.playMemory.mockResolvedValue(snap({ channel: [], shared: [] }));
    act(() => emit({ type: "play_memory_change", data: { channelId: "ops", shared: true } }));
    expect(api.playMemory).toHaveBeenCalledTimes(3);
    await waitFor(() => expect(screen.queryByText("Name is Ken")).toBeNull());
  });
});
