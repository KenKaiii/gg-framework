// @vitest-environment jsdom
import { invoke } from "@tauri-apps/api/core";
import { error } from "@tauri-apps/plugin-log";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-log", () => ({ error: vi.fn(), info: vi.fn() }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: "main", setTitle: vi.fn() }),
}));

import { listModels } from "./agent";

describe("listModels", () => {
  it("reports a failed fetch as null even when logging it fails too", async () => {
    vi.mocked(invoke).mockRejectedValue(new TypeError("invoke is not a function"));
    vi.mocked(error).mockRejectedValue(new TypeError("invoke is not a function"));
    await expect(listModels()).resolves.toBeNull();
  });
});
