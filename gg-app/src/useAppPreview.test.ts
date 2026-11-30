// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LivePreviewPages, LivePreviewStatus, SidecarEvent } from "./agent";

const listeners = new Set<(e: SidecarEvent) => void>();
const agent = vi.hoisted(() => ({
  getLivePreviewStatus: vi.fn(),
  getLivePreviewPages: vi.fn(),
  startLivePreview: vi.fn(),
}));
vi.mock("./agent", () => ({
  ...agent,
  subscribe: (fn: (e: SidecarEvent) => void) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
}));

import { UPDATED_MS, useAppPreview } from "./useAppPreview";

const emit = (type: string, data: unknown) => {
  for (const fn of [...listeners]) fn({ type, data } as SidecarEvent);
};

const OFF: LivePreviewStatus = { running: false, url: null, target: null, needsUrl: true };
const LIVE: LivePreviewStatus = {
  running: true,
  url: "http://localhost:4100/",
  target: "http://localhost:5173/",
  inApp: true,
};
const PAGES: LivePreviewPages = {
  pages: [
    { route: "/", name: "Home", group: "", file: "src/app/page.tsx" },
    { route: "/cart", name: "Cart", group: "", file: "src/app/cart/page.tsx" },
  ],
  hasWebApp: true,
  devCommand: "pnpm dev",
  appDir: "",
};

beforeEach(() => {
  localStorage.clear();
  listeners.clear();
  agent.getLivePreviewStatus.mockResolvedValue(OFF);
  agent.getLivePreviewPages.mockResolvedValue(PAGES);
  agent.startLivePreview.mockResolvedValue(OFF);
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

function setup(props: Partial<Parameters<typeof useAppPreview>[0]> = {}) {
  const onStartDevServer = vi.fn();
  const hook = renderHook((p: Parameters<typeof useAppPreview>[0]) => useAppPreview(p), {
    initialProps: { enabled: true, cwd: "/work/shop", running: false, onStartDevServer, ...props },
  });
  return { ...hook, onStartDevServer };
}

describe("useAppPreview", () => {
  it("opens on the project's pages and says nothing runs yet", async () => {
    const { result } = setup();
    expect(agent.startLivePreview).not.toHaveBeenCalled();
    act(() => result.current.setOpen(true));
    await waitFor(() => expect(result.current.phase).toBe("off"));
    expect(agent.startLivePreview).toHaveBeenCalledWith(undefined, { inApp: true });
    expect(result.current.pages.map((p) => p.route)).toEqual(["/", "/cart"]);
    expect(result.current.devCommand).toBe("pnpm dev");
    expect(localStorage.getItem("gg-preview-open:/work/shop")).toBe("1");
  });

  it("says there's nothing to preview when the project has no web app", async () => {
    agent.getLivePreviewPages.mockResolvedValue({ ...PAGES, pages: [], hasWebApp: false });
    const { result } = setup();
    act(() => result.current.setOpen(true));
    await waitFor(() => expect(result.current.phase).toBe("none"));
  });

  it("starts through the window's session and goes live when the agent opens the preview", async () => {
    const { result, rerender, onStartDevServer } = setup();
    act(() => result.current.setOpen(true));
    await waitFor(() => expect(result.current.phase).toBe("off"));
    act(() => result.current.start());
    expect(onStartDevServer).toHaveBeenCalledTimes(1);
    expect(result.current.phase).toBe("starting");
    rerender({ enabled: true, cwd: "/work/shop", running: true, onStartDevServer });
    act(() => emit("tool_call_start", { name: "bash", args: { command: "pnpm dev\n" } }));
    expect(result.current.startLog).toEqual(["$ pnpm dev"]);
    act(() => emit("live_preview", LIVE));
    expect(result.current.phase).toBe("live");
    expect(result.current.status?.url).toBe(LIVE.url);
  });

  it("says so when the run ends without a dev server", async () => {
    const { result, rerender, onStartDevServer } = setup();
    act(() => result.current.setOpen(true));
    await waitFor(() => expect(result.current.phase).toBe("off"));
    act(() => result.current.start());
    rerender({ enabled: true, cwd: "/work/shop", running: true, onStartDevServer });
    rerender({ enabled: true, cwd: "/work/shop", running: false, onStartDevServer });
    await waitFor(() => expect(result.current.phase).toBe("off"));
    expect(result.current.error).toBe("It didn't start. The chat says why.");
  });

  it("shows the dev server stopped when it no longer answers", async () => {
    agent.startLivePreview.mockResolvedValue(LIVE);
    agent.getLivePreviewStatus.mockResolvedValue(LIVE);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { result } = setup();
    act(() => result.current.setOpen(true));
    await waitFor(() => expect(result.current.phase).toBe("live"));
    agent.getLivePreviewStatus.mockResolvedValue({ ...LIVE, up: false });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4100);
    });
    expect(result.current.phase).toBe("stopped");
  });

  it("marks the page the agent is editing, then updated for a moment", async () => {
    const { result } = setup();
    act(() => result.current.setOpen(true));
    await waitFor(() => expect(result.current.pages).toHaveLength(2));
    vi.useFakeTimers();
    act(() =>
      emit("tool_call_start", {
        toolCallId: "t1",
        name: "edit",
        args: { file_path: "/work/shop/src/app/cart/page.tsx" },
      }),
    );
    expect(result.current.marks).toEqual({ "/cart": "editing" });
    act(() => emit("tool_call_end", { toolCallId: "t1" }));
    expect(result.current.marks).toEqual({ "/cart": "updated" });
    expect(result.current.updates).toEqual({ "/cart": 1 });
    act(() => vi.advanceTimersByTime(UPDATED_MS));
    expect(result.current.marks).toEqual({});
  });

  it("remembers the width per project", () => {
    const { result } = setup();
    act(() => result.current.setWidth(612.4));
    expect(result.current.width).toBe(612);
    expect(localStorage.getItem("gg-preview-width:/work/shop")).toBe("612");
  });
});
