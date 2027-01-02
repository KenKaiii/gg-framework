// @vitest-environment jsdom
import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: "main" }),
}));

import { getState, listHistory, listSessionPage, previewHistory } from "./agent";
import { cachedPrefix, historyToBookmark, rememberPage } from "./history-pages";

describe("getState bridge", () => {
  beforeEach(() => vi.mocked(invoke).mockReset());

  it("waits for the sidecar before invoking agent_state", async () => {
    const state = { running: false, cwd: "/p" };
    vi.mocked(invoke).mockResolvedValueOnce(1234).mockResolvedValueOnce(state);
    await expect(getState()).resolves.toBe(state);
    expect(invoke).toHaveBeenNthCalledWith(1, "sidecar_port");
    expect(invoke).toHaveBeenNthCalledWith(2, "agent_state");
  });

  it("keeps the transcript but drops malformed footer data", async () => {
    const history = [{ role: "user", text: "Hello" }];
    vi.mocked(invoke).mockResolvedValueOnce({ history, readout: { model: 12 } });
    const preview = await previewHistory("/file", "/project");
    expect(invoke).toHaveBeenCalledWith("agent_history_preview", {
      path: "/file",
      cwd: "/project",
      limit: 20,
    });
    expect(preview?.history).toEqual(history);
    expect(preview?.readout).toBeUndefined();
  });

  it("sends a bounded cursor request and rejects a preview that cannot advance", async () => {
    const history = [{ role: "user", text: "hello" }];
    vi.mocked(invoke)
      .mockResolvedValueOnce(1234)
      .mockResolvedValueOnce({ history, before: 5 })
      .mockResolvedValueOnce({ history, before: -1 });
    expect(await listHistory(42)).toEqual({ history, before: 5 });
    expect(invoke).toHaveBeenCalledWith("agent_history", { limit: 20, before: 42 });
    expect(await previewHistory("/f", "/p")).toBeNull();
  });

  it("reuses only contiguous cached pages up to the same boundary, otherwise reads to the bookmark", async () => {
    const latest = { history: [{ role: "user" as const, text: "last" }], before: 80 };
    const rows = [-4, -3, -2, -1, 1].map((id) => ({ kind: "user" as const, id, text: String(id) }));
    rememberPage(rows[0], 40, undefined, ["oldest"]);
    rememberPage(rows[2], 80, 40, ["middle"]);
    expect(cachedPrefix(rows, latest, 0)).toEqual({
      items: rows.slice(0, 4),
      prompts: ["oldest", "middle"],
      before: undefined,
    });
    expect(cachedPrefix(rows, { ...latest, before: 82 }, 0)).toBeUndefined();
    expect(cachedPrefix(rows.slice(2), latest, 0)).toBeUndefined();
    expect(cachedPrefix(rows, latest, undefined)).toBeUndefined();
    const older = { history: [{ role: "user", text: "middle" }], before: 40 };
    vi.mocked(invoke).mockResolvedValueOnce(1234).mockResolvedValueOnce(older);
    expect(await historyToBookmark(latest, 40, () => true)).toEqual({
      history: [...older.history, ...latest.history],
      before: 40,
    });
    expect(await historyToBookmark(latest, 0, () => false)).toEqual(latest);
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("accepts only boolean activity flags on a preview", async () => {
    const readout = {
      provider: "anthropic",
      model: "model",
      planMode: false,
      thinkingLevel: null,
      supportedThinkingLevels: [],
      contextTokens: 1,
      contextWindow: 100,
      running: false,
      kenRunning: true,
      reviewPending: false,
    };
    vi.mocked(invoke)
      .mockResolvedValueOnce({ history: [], readout })
      .mockResolvedValueOnce({ history: [], readout: { ...readout, kenRunning: "true" } });
    expect((await previewHistory("/file", "/project"))?.readout).toEqual(readout);
    expect((await previewHistory("/file", "/project"))?.readout).toBeUndefined();
  });

  it("ignores a malformed session-list readout without losing the row", async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce(1234)
      .mockResolvedValueOnce({ sessions: [{ id: "a", readout: { model: 42 } }] });
    const { sessions } = await listSessionPage("/project", { limit: 5 });
    expect(sessions[0]?.id).toBe("a");
    expect(sessions[0]?.readout).toBeUndefined();
  });

  it("rejects without asking for state when the sidecar failed to start", async () => {
    vi.mocked(invoke).mockRejectedValueOnce("sidecar crashed");
    await expect(getState()).rejects.toThrow("sidecar crashed");
    expect(invoke).not.toHaveBeenCalledWith("agent_state");
  });
});
