// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { investigateIssue } from "./agent";
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: "main", setTitle: vi.fn() }),
}));
afterEach(() => clearMocks());
it("checks the issue and confirmation before accepting an investigation", async () => {
  const request = { repo: "me/shop", number: 7, confirmExtraUsage: false };
  let state = "confirm";
  mockIPC((cmd, args) => {
    if (cmd === "sidecar_port") return 1234;
    expect(cmd).toBe("agent_git_investigate");
    expect(args).toMatchObject(request);
    return { ...request, state, cwd: "/project", sessionPath: "/sessions/foo.jsonl" };
  });
  await expect(investigateIssue(request)).resolves.toMatchObject({ state });
  state = "started";
  await expect(investigateIssue(request)).rejects.toThrow(/Unreadable/);
  state = "existing";
  await expect(investigateIssue(request)).resolves.toMatchObject({ state });
});
