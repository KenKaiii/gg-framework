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

import { killTask } from "./agent";

describe("killTask bridge", () => {
  beforeEach(() => vi.mocked(invoke).mockReset());

  it("waits for the sidecar before invoking agent_kill_task", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(1234).mockResolvedValueOnce({ message: "Stopped" });
    await expect(killTask("t1")).resolves.toEqual({ ok: true, message: "Stopped" });
    expect(invoke).toHaveBeenNthCalledWith(1, "sidecar_port");
    expect(invoke).toHaveBeenNthCalledWith(2, "agent_kill_task", { id: "t1" });
  });

  it("reports a failed startup without killing anything", async () => {
    vi.mocked(invoke).mockRejectedValueOnce("sidecar crashed");
    await expect(killTask("t1")).resolves.toEqual({ ok: false, error: "sidecar crashed" });
    expect(invoke).not.toHaveBeenCalledWith("agent_kill_task", expect.anything());
  });
});
