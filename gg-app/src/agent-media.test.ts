// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { openProjectPath, proofMediaUrl } from "./agent";
import { toast } from "./toast";

vi.mock("./toast", () => ({ toast: vi.fn() }));

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: "main" }),
}));

afterEach(() => {
  clearMocks();
  vi.unstubAllGlobals();
});

it("shares the read, not the lifetime of the URL, across cards and cache eviction", async () => {
  const read = vi.fn(() => new ArrayBuffer(1));
  mockIPC((name) => (name === "sidecar_port" ? 1 : read()));
  let id = 0;
  const revoke = vi.fn();
  vi.stubGlobal("URL", { createObjectURL: () => `blob:${++id}`, revokeObjectURL: revoke });
  const [a, b] = await Promise.all([
    proofMediaUrl("a.png", "image/png"),
    proofMediaUrl("a.png", "image/png"),
  ]);
  expect(a).not.toBe(b);
  expect(read).toHaveBeenCalledOnce();
  for (let i = 0; i < 41; i++) await proofMediaUrl(`${i}.png`, "image/png");
  expect(revoke).not.toHaveBeenCalledWith(a);
});

it("reports failures instead of silently swallowing a file click", async () => {
  mockIPC((command) => {
    if (command === "open_project_path") throw new Error("file not found");
    return null;
  });
  await openProjectPath("notes%202.md");
  expect(toast).toHaveBeenCalledWith(expect.stringContaining("notes 2.md"), "error");
});
