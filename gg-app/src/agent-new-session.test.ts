// @vitest-environment jsdom
import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: "main" }),
}));
vi.mock("@tauri-apps/plugin-log", () => ({
  error: vi.fn().mockResolvedValue(undefined),
  info: vi.fn().mockResolvedValue(undefined),
}));

import { newSession } from "./agent";

describe("newSession bridge", () => {
  beforeEach(() => vi.mocked(invoke).mockReset());

  it("waits for the sidecar before invoking agent_new_session", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(1234).mockResolvedValueOnce(undefined);
    await expect(newSession()).resolves.toBeUndefined();
    expect(invoke).toHaveBeenNthCalledWith(1, "sidecar_port");
    expect(invoke).toHaveBeenNthCalledWith(2, "agent_new_session");
  });

  it("rejects without starting a session when the sidecar failed to start", async () => {
    vi.mocked(invoke).mockRejectedValueOnce("sidecar crashed");
    await expect(newSession()).rejects.toThrow("sidecar crashed");
    expect(invoke).not.toHaveBeenCalledWith("agent_new_session");
  });
});
