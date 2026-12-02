// @vitest-environment jsdom
import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: "main" }),
}));

import { getState } from "./agent";

describe("getState bridge", () => {
  beforeEach(() => vi.mocked(invoke).mockReset());

  it("waits for the sidecar before invoking agent_state", async () => {
    const state = { running: false, cwd: "/p" };
    vi.mocked(invoke).mockResolvedValueOnce(1234).mockResolvedValueOnce(state);
    await expect(getState()).resolves.toBe(state);
    expect(invoke).toHaveBeenNthCalledWith(1, "sidecar_port");
    expect(invoke).toHaveBeenNthCalledWith(2, "agent_state");
  });

  it("rejects without asking for state when the sidecar failed to start", async () => {
    vi.mocked(invoke).mockRejectedValueOnce("sidecar crashed");
    await expect(getState()).rejects.toThrow("sidecar crashed");
    expect(invoke).not.toHaveBeenCalledWith("agent_state");
  });
});
