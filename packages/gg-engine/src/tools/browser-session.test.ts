import { EventEmitter } from "node:events";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Browser } from "playwright";
import { BROWSER_SCRIPT_TIMEOUT_MS, createBrowserTool } from "./browser.js";
import { createBrowserApi } from "./browser-api.js";
import {
  BrowserManager,
  BrowserUnavailableError,
  DIAGNOSTIC_LIMIT,
  IDLE_CLOSE_MS,
  IDLE_PAUSE_MS,
  type Chromium,
} from "./browser-session.js";

const missing = (): Promise<never> =>
  Promise.reject(new Error("browserType.launch: Executable doesn't exist at /x/chrome"));
const noChrome = (): Promise<never> =>
  Promise.reject(new Error("Chromium distribution 'chrome' is not found at /Applications"));

function fakeBrowser(): Browser {
  const page = { isClosed: () => false };
  const context = {
    addInitScript: async () => {},
    on: () => {},
    newPage: async () => page,
    pages: () => [page],
  };
  return {
    on: () => {},
    newContext: async () => context,
    close: async () => {},
  } as unknown as Browser;
}

// Launch fails until `installed` is set, like a Playwright upgrade without its Chromium build.
function fakeChromium(state: { installed: boolean; chrome?: boolean }): Chromium {
  return {
    launch: (opts) => {
      if (opts.channel === "chrome")
        return state.chrome ? Promise.resolve(fakeBrowser()) : noChrome();
      return state.installed ? Promise.resolve(fakeBrowser()) : missing();
    },
  };
}

describe("BrowserManager launch without a downloaded browser", () => {
  it("downloads Chromium once, then launches it", async () => {
    const state = { installed: false };
    const installChromium = vi.fn(async () => {
      state.installed = true;
    });
    const manager = new BrowserManager({
      loadChromium: async () => fakeChromium(state),
      installChromium,
    });
    await manager.page();
    expect(installChromium).toHaveBeenCalledTimes(1);
    expect(manager.isOpen).toBe(true);
    expect(manager.events).toContain("Downloaded Chromium for the browser tool (one-time setup).");
  });

  it("uses an installed Chrome without downloading", async () => {
    const installChromium = vi.fn(async () => {});
    const manager = new BrowserManager({
      loadChromium: async () => fakeChromium({ installed: false, chrome: true }),
      installChromium,
    });
    await manager.page();
    expect(installChromium).not.toHaveBeenCalled();
  });

  it("reports a failed download with the manual fix and retries next call", async () => {
    const installChromium = vi.fn(() => Promise.reject(new Error("getaddrinfo ENOTFOUND")));
    const manager = new BrowserManager({
      loadChromium: async () => fakeChromium({ installed: false }),
      installChromium,
    });
    const err = await manager.page().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BrowserUnavailableError);
    expect((err as Error).message).toMatch(/Could not download Chromium.*ENOTFOUND/);
    expect((err as Error).message).toContain("playwright install chromium");
    await manager.page().catch(() => {});
    expect(installChromium).toHaveBeenCalledTimes(2);
  });

  it("says the download is still running instead of hanging the tool call", async () => {
    const manager = new BrowserManager({
      loadChromium: async () => fakeChromium({ installed: false }),
      installChromium: () => new Promise(() => {}),
      installWaitMs: 10,
    });
    await expect(manager.page()).rejects.toThrow(/still downloading.*Call browser again/);
  });
});

function localBrowser() {
  const page = Object.assign(new EventEmitter(), {
    isClosed: () => false,
    url: () => "http://localhost/",
  });
  const send = vi.fn(async (_method: string) => ({ result: { objectId: "loops" } }));
  const cdp = Object.assign(new EventEmitter(), { send, detach: async () => {} });
  const context = Object.assign(new EventEmitter(), {
    addInitScript: async () => {},
    pages: () => [page],
    newPage: async () => {
      context.emit("page", page);
      return page;
    },
    newCDPSession: async () => cdp,
  });
  const browser = Object.assign(new EventEmitter(), {
    newContext: async () => context,
    close: vi.fn(async () => {}),
  });
  const manager = new BrowserManager({
    loadChromium: async () => ({ launch: async () => browser as unknown as Browser }),
  });
  return { manager, browser, context, page, cdp, send };
}

describe("browser resource lifetime", () => {
  it("closes an idle browser even when a timed-out evaluation never settles", async () => {
    const { manager, browser, page } = localBrowser();
    let onStart!: () => void;
    const started = new Promise<void>((resolve) => {
      onStart = resolve;
    });
    Object.assign(page, {
      evaluate: () => {
        onStart();
        return new Promise(() => {});
      },
    });
    vi.useFakeTimers();
    try {
      const call = createBrowserTool(".", manager).execute(
        { code: "await evaluate(() => new Promise(() => {}));" },
        { signal: new AbortController().signal, toolCallId: "stuck" },
      );
      await started;
      await vi.advanceTimersByTimeAsync(BROWSER_SCRIPT_TIMEOUT_MS);
      expect(await call).toContain("Script stopped");
      await vi.advanceTimersByTimeAsync(IDLE_CLOSE_MS);
      expect(browser.close).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
      await manager.shutdown();
    }
  });

  it("keeps recording past a finished call's deadline but stops on run cancellation", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "gg-record-"));
    const { manager } = localBrowser();
    const call = new AbortController();
    const run = new AbortController();
    try {
      await createBrowserTool(dir, manager).execute(
        { code: "await record();" },
        { signal: call.signal, runSignal: run.signal, toolCallId: "record" },
      );
      const recording = manager.recording;
      expect(recording).toBeDefined();
      call.abort(new DOMException("Deadline", "TimeoutError"));
      expect(manager.recording).toBe(recording);
      run.abort();
      expect(manager.recording).toBeUndefined();
    } finally {
      await manager.shutdown();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("closes a partial launch and allows a clean retry", async () => {
    const { manager, browser, context } = localBrowser();
    vi.spyOn(context, "newPage").mockRejectedValueOnce(new Error("setup failed"));
    await expect(manager.page()).rejects.toThrow("setup failed");
    expect(browser.close).toHaveBeenCalledOnce();
    expect(manager.isOpen).toBe(false);
    await manager.page();
    await manager.shutdown();
    expect(browser.close).toHaveBeenCalledTimes(2);
  });

  it("keeps absolute marks and reports evictions without repeating old errors", async () => {
    const { manager, page } = localBrowser();
    await manager.page();
    const initial = manager.mark();
    const emit = (i: number) => {
      page.emit("pageerror", new Error(`error-${i}`));
      page.emit("download", { suggestedFilename: () => String(i) });
      const request = {
        method: () => "GET",
        url: () => `http://local/${i}`,
        resourceType: () => "fetch",
        failure: () => null,
      };
      page.emit("request", request);
      page.emit("requestfailed", request);
    };
    for (let i = 1; i <= DIAGNOSTIC_LIMIT + 3; i++) emit(i);
    expect(manager.evicted).toEqual({ console: 3, network: 3, events: 3 });
    expect(manager.pending.size).toBe(0);
    expect(manager.newSince(initial).events.join(" ")).toContain(
      "3 earlier network entries evicted",
    );
    const mark = manager.mark();
    emit(900);
    expect(manager.network.at(-1)?.id).toBe(DIAGNOSTIC_LIMIT + 4);
    expect(manager.newSince(mark).problems).toEqual([
      "console pageerror: error-900",
      "network GET /900 → failed",
    ]);
    expect(manager.newSince(manager.mark())).toEqual({ problems: [], events: [] });
    const api = createBrowserApi(manager, ".", []);
    expect(await api("request", [1])).toContain("evicted");
    expect(await api("requests", [])).toContain("4 earlier requests evicted");
    expect(await api("problems", [])).toMatchObject({ evicted: { console: 4, network: 4 } });
    await manager.shutdown();
  });

  it("bounds pending diagnostics but never pauses with unlisted requests in flight", async () => {
    const { manager, page, send } = localBrowser();
    vi.useFakeTimers();
    try {
      await manager.page();
      const requests = Array.from({ length: DIAGNOSTIC_LIMIT + 1 }, () => ({
        method: () => "GET",
        url: () => "http://localhost/",
        resourceType: () => "fetch",
        failure: () => null,
      }));
      for (const r of requests) page.emit("request", r);
      expect(manager.pending.size).toBe(DIAGNOSTIC_LIMIT);
      for (const r of requests.slice(1)) page.emit("requestfailed", r);
      expect(manager.omittedPending).toBe(1);
      await vi.advanceTimersByTimeAsync(IDLE_PAUSE_MS);
      expect(send).not.toHaveBeenCalled();
      page.emit("requestfailed", requests[0]);
      await vi.advanceTimersByTimeAsync(IDLE_PAUSE_MS);
      expect(send.mock.calls[0]?.[0]).toBe("Runtime.evaluate");
    } finally {
      vi.useRealTimers();
      await manager.shutdown();
    }
  });

  it("waits for an in-flight pause before concurrent viewer and tool wakeups, then closes when idle", async () => {
    vi.useFakeTimers();
    const { manager, send, browser } = localBrowser();
    try {
      const page = await manager.page();
      const release = manager.acquire();
      await vi.advanceTimersByTimeAsync(IDLE_CLOSE_MS);
      expect(browser.close).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
      release();
      let finish!: () => void;
      send.mockImplementationOnce(
        () =>
          new Promise((r) => {
            finish = () => r({ result: { objectId: "pending" } });
          }),
      );
      await vi.advanceTimersByTimeAsync(IDLE_PAUSE_MS);
      expect(send.mock.calls[0]?.[0]).toBe("Runtime.evaluate");
      const access = Promise.all([manager.page(), manager.capture(page)]);
      finish();
      const [, cap] = await access;
      expect(send.mock.calls.map(([name]) => name)).toEqual([
        "Runtime.evaluate",
        "Runtime.callFunctionOn",
        "Runtime.releaseObject",
      ]);
      cap.owner = "human";
      await vi.advanceTimersByTimeAsync(IDLE_PAUSE_MS);
      expect(send).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(IDLE_CLOSE_MS);
      expect(browser.close).not.toHaveBeenCalled();
      cap.owner = "agent";
      await vi.advanceTimersByTimeAsync(IDLE_CLOSE_MS);
      expect(browser.close).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
      await manager.shutdown();
    }
  });

  it("cleans failed setup and queued frames on disconnect without touching neighbors", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "gg-capture-"));
    const { manager, browser, cdp } = localBrowser();
    try {
      const signal = new AbortController().signal;
      cdp.send.mockRejectedValueOnce(new Error("attach failed"));
      await expect(manager.startRecording(dir, signal)).rejects.toThrow("attach failed");
      expect(await readdir(dir)).toEqual([]);
      const rec = await manager.startRecording(dir, signal);
      for (let i = 0; i < 40; i++)
        cdp.emit("Page.screencastFrame", {
          data: "YQ==",
          sessionId: i,
          metadata: { deviceWidth: 10, deviceHeight: 10 },
        });
      expect(rec.frames).toHaveLength(40);
      browser.emit("disconnected");
      expect(manager.recording).toBeUndefined();
      await vi.waitFor(async () => expect(await readdir(dir)).toEqual([]));
    } finally {
      await manager.shutdown();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
