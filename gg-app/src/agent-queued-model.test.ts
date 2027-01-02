// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { sendPrompt, updateQueuedNext } from "./agent";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: "main" }),
}));
vi.mock("@tauri-apps/plugin-log", () => ({
  info: vi.fn().mockResolvedValue(undefined),
  error: vi.fn().mockResolvedValue(undefined),
}));

it("passes one-shot choices through the session proxies and rejects unreadable edits", async () => {
  invoke.mockImplementation(async (command: string) =>
    command === "sidecar_port" ? 1234 : { changed: true },
  );
  const sendNext = { model: "claude-fable-5-2-fast", confirmPaid: true };
  await sendPrompt("review", [], { sendNext });
  expect(invoke).toHaveBeenCalledWith("agent_prompt", {
    text: "review",
    attachments: [],
    meta: { sendNext },
  });
  expect(await updateQueuedNext("q1", { model: null })).toBe(true);
  expect(invoke).toHaveBeenCalledWith("agent_queued_mode", {
    id: "q1",
    mode: "next",
    edit: { model: null },
  });
  invoke.mockResolvedValueOnce(1234).mockResolvedValueOnce({ changed: "yes" });
  await expect(updateQueuedNext("q1")).rejects.toThrow("Invalid queued message reply");
});
