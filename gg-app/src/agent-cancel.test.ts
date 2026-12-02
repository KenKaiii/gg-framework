// @vitest-environment jsdom
import { invoke } from "@tauri-apps/api/core";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-log", () => ({
  error: vi.fn().mockResolvedValue(undefined),
  info: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({
    label: "main",
    setTitle: vi.fn().mockResolvedValue(undefined),
  }),
}));

import { AgentCancelError, cancel, parseCancelFailure } from "./agent";

describe("parseCancelFailure", () => {
  it("preserves typed cancellation timeout evidence", () => {
    expect(
      parseCancelFailure(
        JSON.stringify({ error: "cancel_failed", reason: "timeout", runState: "running" }),
      ),
    ).toEqual({ error: "cancel_failed", reason: "timeout", runState: "running" });
  });

  it("normalizes native transport failures", () => {
    expect(parseCancelFailure("sidecar disconnected")).toEqual({
      error: "cancel_failed",
      message: "sidecar disconnected",
    });
  });
});

describe("cancel bridge", () => {
  it("waits for the sidecar before invoking agent_cancel", async () => {
    vi.mocked(invoke).mockReset();
    vi.mocked(invoke).mockResolvedValueOnce(1234).mockResolvedValueOnce({ ok: true });
    await expect(cancel()).resolves.toEqual({ ok: true });
    expect(invoke).toHaveBeenNthCalledWith(1, "sidecar_port");
    expect(invoke).toHaveBeenNthCalledWith(2, "agent_cancel");
  });

  it("reports a failed startup as a cancel failure", async () => {
    vi.mocked(invoke).mockReset();
    vi.mocked(invoke).mockRejectedValueOnce("sidecar crashed");
    await expect(cancel()).rejects.toBeInstanceOf(AgentCancelError);
    expect(invoke).not.toHaveBeenCalledWith("agent_cancel");
  });
});
