// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: "main", setTitle: vi.fn() }),
}));

import { getFeatureMap, markFeatureMapAction } from "./agent";

afterEach(() => clearMocks());

const NONE = {
  state: "none",
  reason: null,
  checkedAt: "2026-10-10T00:00:00.000Z",
  commit: null,
  scanned: 0,
  truncated: false,
  features: [],
  rules: [],
  buildPrompt: "Build a feature map",
};

describe("feature map wrappers", () => {
  it("reads and checks the snapshot", async () => {
    mockIPC((command) => {
      if (command === "sidecar_port") return 12345;
      if (command === "agent_feature_map") return NONE;
      return null;
    });
    expect(await getFeatureMap()).toEqual(NONE);
  });

  it("refuses an unreadable snapshot", async () => {
    mockIPC((command) => {
      if (command === "sidecar_port") return 12345;
      if (command === "agent_feature_map") return { state: "ready" };
      return null;
    });
    await expect(getFeatureMap()).rejects.toThrow(/unreadable/);
  });

  it("notes an action with its ids", async () => {
    const calls: unknown[] = [];
    mockIPC((command, args) => {
      if (command === "sidecar_port") return 12345;
      if (command === "agent_feature_map_act") {
        calls.push(args);
        return { ok: true };
      }
      return null;
    });
    expect(await markFeatureMapAction("core", "split:a.ts")).toBe(true);
    expect(calls).toEqual([{ featureId: "core", actionId: "split:a.ts" }]);
  });
});
