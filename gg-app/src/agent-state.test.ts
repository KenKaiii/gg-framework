// @vitest-environment jsdom
import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: "main" }),
}));

import { getState, listSessionPage, previewHistory } from "./agent";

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
    expect(preview?.history).toEqual(history);
    expect(preview?.readout).toBeUndefined();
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
