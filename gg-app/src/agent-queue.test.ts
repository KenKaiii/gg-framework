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

import { cancelQueued } from "./agent";

/** Answers the ready check with a port and every other command with `reply()`. */
function sidecarReplies(reply: () => unknown): void {
  vi.mocked(invoke).mockImplementation((cmd: string) =>
    cmd === "sidecar_port" ? Promise.resolve(1234) : (reply() as Promise<unknown>),
  );
}

describe("queued cancellation bridge", () => {
  beforeEach(() => vi.mocked(invoke).mockReset());

  it.each([true, false])("preserves the cancellation verdict: %s", async (cancelled) => {
    sidecarReplies(() => Promise.resolve({ cancelled, queued: [] }));
    await expect(cancelQueued("a")).resolves.toBe(cancelled);
    expect(invoke).toHaveBeenCalledWith("agent_cancel_queued", { id: "a" });
  });

  it("waits for the sidecar before invoking agent_cancel_queued", async () => {
    sidecarReplies(() => Promise.resolve({ cancelled: true, queued: [] }));
    await cancelQueued("a");
    expect(invoke).toHaveBeenNthCalledWith(1, "sidecar_port");
    expect(invoke).toHaveBeenNthCalledWith(2, "agent_cancel_queued", { id: "a" });
  });

  it("returns null without cancelling when the sidecar failed to start", async () => {
    vi.mocked(invoke).mockRejectedValueOnce("sidecar crashed");
    await expect(cancelQueued("a")).resolves.toBeNull();
    expect(invoke).not.toHaveBeenCalledWith("agent_cancel_queued", expect.anything());
  });

  it("does not expose a delayed snapshot as current queue state", async () => {
    let resolve!: (value: unknown) => void;
    const reply = new Promise((done) => {
      resolve = done;
    });
    sidecarReplies(() => reply);
    const pending = cancelQueued("a");
    // A newer queue event can arrive before this old HTTP snapshot.
    resolve({ cancelled: true, queued: [{ id: "stale", text: "already consumed" }] });
    await expect(pending).resolves.toBe(true);
  });

  it("does not treat a missing verdict as successful cancellation", async () => {
    sidecarReplies(() => Promise.resolve({ queued: [] }));
    await expect(cancelQueued("a")).resolves.toBe(false);
  });
});
