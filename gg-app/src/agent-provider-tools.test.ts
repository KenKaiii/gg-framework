// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { providerTools } from "./agent";
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: "main", setTitle: vi.fn() }),
}));
afterEach(() => clearMocks());

it("sends only the selected action and refuses invalid versions and progress", async () => {
  const data = {
    claude: { supported: true, installed: null, target: "1.2.3", phase: "download", percent: 22 },
    ollama: { installed: "1.2.3", update: null, checkFailed: false, probeFailed: false },
  };
  const args: unknown[] = [];
  mockIPC((command, body) => {
    if (command === "sidecar_port") return 12345;
    if (command === "agent_provider_tools") {
      args.push(body);
      return data;
    }
    return null;
  });
  for (const action of ["status", "check", "install"] as const)
    expect(await providerTools(action)).toEqual(data);
  expect(args).toEqual([{ action: "status" }, { action: "check" }, { action: "install" }]);
  data.ollama.installed = "bad";
  await expect(providerTools("status")).rejects.toThrow(/unreadable/);
  data.ollama.installed = "0.1.2";
  data.claude.percent = 101;
  await expect(providerTools("status")).rejects.toThrow(/unreadable/);
});
