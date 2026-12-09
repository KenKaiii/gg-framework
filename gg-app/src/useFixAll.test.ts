// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SidecarEvent, FixAllState } from "./agent";

const listeners = new Set<(e: SidecarEvent) => void>();
const api = vi.hoisted(() => ({
  getFixAll: vi.fn(),
  startFixAll: vi.fn(),
  controlFixAll: vi.fn(),
}));
vi.mock("./agent", () => ({
  ...api,
  subscribe: (fn: (e: SidecarEvent) => void) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
}));

import { useFixAll } from "./useFixAll";

const IDLE: FixAllState = {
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
    fixable: 1,
    phases: { clear: 1, safety: 0, correct: 0, consolidate: 0, restructure: 0 },
    needsYou: [],
    branch: "gg/fix-all-20261202-0905",
  },
};
const RUNNING: FixAllState = {
  ...IDLE,
  status: "running",
  step: "fixing",
  branch: "gg/fix-all-20261202-0905",
  phase: "clear",
  index: 1,
  total: 1,
  preview: null,
};
const emit = (type: string, data: unknown) =>
  act(() => {
    for (const fn of [...listeners]) fn({ type, data } as SidecarEvent);
  });

beforeEach(() => {
  listeners.clear();
  api.getFixAll.mockReset().mockResolvedValue(IDLE);
  api.startFixAll.mockReset();
  api.controlFixAll.mockReset();
});

describe("useFixAll", () => {
  it("reads the state on mount and follows fix_all events across session resets", async () => {
    const { result } = renderHook(() => useFixAll({ enabled: true, cwd: "/work/shop" }));
    await waitFor(() => expect(result.current.state).toEqual(IDLE));
    emit("fix_all", RUNNING);
    expect(result.current.state).toEqual(RUNNING);
    emit("session_reset", {});
    emit("fix_all", { status: "nonsense" });
    expect(result.current.state).toEqual(RUNNING);
  });

  it("shows an interrupted run read on mount", async () => {
    api.getFixAll.mockResolvedValue({ ...RUNNING, status: "interrupted", discard: ["src/a.ts"] });
    const { result } = renderHook(() => useFixAll({ enabled: true, cwd: "/work/shop" }));
    await waitFor(() => expect(result.current.state?.status).toBe("interrupted"));
    expect(result.current.state?.discard).toEqual(["src/a.ts"]);
  });

  it("starts over for a new project", async () => {
    const { result, rerender } = renderHook(({ cwd }) => useFixAll({ enabled: true, cwd }), {
      initialProps: { cwd: "/work/shop" },
    });
    await waitFor(() => expect(result.current.state).toEqual(IDLE));
    emit("fix_all", RUNNING);
    api.getFixAll.mockReturnValue(new Promise(() => {}));
    rerender({ cwd: "/work/blog" });
    expect(result.current.state).toBeNull();
    expect(api.getFixAll).toHaveBeenCalledTimes(2);
  });

  it("does nothing outside code windows", () => {
    renderHook(() => useFixAll({ enabled: false, cwd: "/work/shop" }));
    expect(api.getFixAll).not.toHaveBeenCalled();
    expect(listeners.size).toBe(0);
  });

  it("returns a refusal's reason from start and control", async () => {
    const { result } = renderHook(() => useFixAll({ enabled: true, cwd: "/work/shop" }));
    await waitFor(() => expect(result.current.state).toEqual(IDLE));
    api.startFixAll.mockRejectedValue(new Error("There is 1 uncommitted file."));
    let reason: string | null = null;
    await act(async () => {
      reason = await result.current.start();
    });
    expect(reason).toBe("There is 1 uncommitted file.");
    api.startFixAll.mockResolvedValue(RUNNING);
    await act(async () => {
      reason = await result.current.start();
    });
    expect(reason).toBeNull();
    expect(result.current.state).toEqual(RUNNING);
    api.controlFixAll.mockResolvedValue({ ...RUNNING, status: "paused" });
    await act(async () => {
      reason = await result.current.control("pause");
    });
    expect(api.controlFixAll).toHaveBeenCalledWith("pause", undefined);
    expect(result.current.state?.status).toBe("paused");
  });
});

describe("useFixAll across a session switch", () => {
  it("keeps the badge while the project reads as none mid-switch", async () => {
    api.getFixAll.mockResolvedValue(RUNNING);
    const { result, rerender } = renderHook(
      ({ cwd }: { cwd: string | null }) => useFixAll({ enabled: true, cwd }),
      { initialProps: { cwd: "/work/shop" as string | null } },
    );
    await waitFor(() => expect(result.current.state).toEqual(RUNNING));
    rerender({ cwd: null });
    expect(result.current.state).toEqual(RUNNING);
    api.getFixAll.mockReturnValue(new Promise(() => {}));
    rerender({ cwd: "/work/shop" });
    expect(result.current.state).toEqual(RUNNING);
  });
});
