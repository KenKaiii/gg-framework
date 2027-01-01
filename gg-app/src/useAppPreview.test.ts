// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LivePreviewPages, LivePreviewStatus, SidecarEvent } from "./agent";

const listeners = new Set<(e: SidecarEvent) => void>();
const agent = vi.hoisted(() => ({
  getLivePreviewStatus: vi.fn(),
  getLivePreviewPages: vi.fn(),
  startLivePreview: vi.fn(),
  stopLivePreview: vi.fn(),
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
  it("drops the previous session's status and late pages even on a quick return", async () => {
    let finish!: (pages: LivePreviewPages) => void;
    agent.getLivePreviewPages.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { result, rerender, onStartDevServer } = setup({ session: "a" });
    act(() => emit("live_preview", LIVE));
    expect(result.current.status).toEqual(LIVE);
    const props = { enabled: true, cwd: "/work/shop", running: false, onStartDevServer };
    rerender({ ...props, session: "b" });
    expect(result.current.status).toBeNull();
    rerender({ ...props, session: "a" });
    await waitFor(() => expect(result.current.pages).toEqual(PAGES.pages));
    await act(async () => finish({ ...PAGES, pages: [], appDir: "old" }));
    expect(result.current.pages).toEqual(PAGES.pages);
    expect(result.current.appDir).toBe("");
  });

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

  // Regression: pages were listed before the dev server was known, so a plain
  // site served from a sub-folder kept addresses its server 404s.
  it("lists the pages again once a dev server is running", async () => {
    agent.startLivePreview.mockResolvedValue(LIVE);
    const { result } = setup();
    await waitFor(() => expect(agent.getLivePreviewPages).toHaveBeenCalledTimes(1));
    act(() => result.current.setOpen(true));
    await waitFor(() => expect(result.current.phase).toBe("live"));
    // Opening reads them, and the running server reads them again.
    await waitFor(() => expect(agent.getLivePreviewPages).toHaveBeenCalledTimes(3));
  });

  it("knows the stack before the panel opens, and starts GG with it", async () => {
    agent.getLivePreviewPages.mockResolvedValue({
      ...PAGES,
      stack: { kind: "desktop", shell: "Tauri" },
    });
    const { result, onStartDevServer } = setup();
    await waitFor(() => expect(result.current.stack).toEqual({ kind: "desktop", shell: "Tauri" }));
    act(() => result.current.start());
    expect(onStartDevServer).toHaveBeenCalledWith({ kind: "desktop", shell: "Tauri" });
  });

  it("disconnects: stops the preview and hides the panel", async () => {
    agent.startLivePreview.mockResolvedValue(LIVE);
    agent.stopLivePreview.mockResolvedValue({ running: false, url: null, target: null });
    const { result } = setup();
    act(() => result.current.setOpen(true));
    await waitFor(() => expect(result.current.phase).toBe("live"));
    act(() => result.current.disconnect());
    expect(result.current.open).toBe(false);
    await waitFor(() => expect(result.current.status?.running).toBe(false));
    expect(agent.stopLivePreview).toHaveBeenCalledOnce();
    expect(localStorage.getItem("gg-preview-open:/work/shop")).toBe("0");
  });

  // Regression: switching conversation closed the old session's preview, and
  // the panel said "isn't running" until its next check reconnected.
  it("stays closed in the next conversation and reconnects when returning to an open one", async () => {
    agent.startLivePreview.mockResolvedValue(LIVE);
    const { result, rerender, onStartDevServer } = setup({ session: "/s/a.jsonl" });
    act(() => {
      result.current.setOpen(true);
      result.current.setWidth(550);
    });
    await waitFor(() => expect(result.current.phase).toBe("live"));
    const before = agent.startLivePreview.mock.calls.length;
    rerender({
      enabled: true,
      cwd: "/work/shop",
      running: false,
      onStartDevServer,
      session: "/s/b.jsonl",
    });
    expect(result.current.open).toBe(false);
    expect(result.current.width).toBeNull();
    expect(agent.startLivePreview).toHaveBeenCalledTimes(before);
    rerender({
      enabled: true,
      cwd: "/work/shop",
      running: false,
      onStartDevServer,
      session: "/s/a.jsonl",
    });
    expect(result.current.open).toBe(true);
    expect(result.current.width).toBe(550);
    await waitFor(() => expect(agent.startLivePreview.mock.calls.length).toBe(before + 1));
  });

  // Regression: a pick over the chat saved the preview as closed for the project.
  it("hides for now without forgetting the project opens with it", async () => {
    const { result } = setup();
    act(() => result.current.setOpen(true));
    await waitFor(() => expect(result.current.phase).toBe("off"));
    act(() => result.current.hide());
    expect(result.current.open).toBe(false);
    expect(localStorage.getItem("gg-preview-open:/work/shop")).toBe("1");
  });

  // Regression: two windows on one project showed different panels until one switched project.
  it("follows another window opening or closing the same project's preview", () => {
    const { result } = setup();
    const store = (key: string, newValue: string) =>
      act(() => {
        window.dispatchEvent(new StorageEvent("storage", { key, newValue }));
      });
    store("gg-preview-open:/work/other", "1");
    expect(result.current.open).toBe(false);
    store("gg-preview-open:/work/shop", "1");
    expect(result.current.open).toBe(true);
    store("gg-preview-open:/work/shop", "0");
    expect(result.current.open).toBe(false);
  });
});
