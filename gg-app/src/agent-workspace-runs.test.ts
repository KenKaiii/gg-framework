// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { startWorkspaceRun, getWorkspaceRun, keepWorkspaceRun, cancelWorkspaceRun } from "./agent";
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: "main", setTitle: vi.fn() }),
}));
afterEach(() => clearMocks());
const run = {
  runId: "run",
  conversationId: "chat",
  head: "a".repeat(40),
  status: "completed",
  sides: ["a", "b"].map((model) => ({
    model,
    branch: `gg/${model}`,
    cwd: `/trees/${model}`,
    sessionPath: `/sessions/${model}`,
    status: "completed",
    checks: [],
    error: null,
    checkError: null,
    usage: null,
    patch: null,
    evidence: [],
  })),
};
it("binds comparison controls and opens only the chosen work in another window", async () => {
  const calls: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "sidecar_port") return 1234;
    calls.push([cmd, args]);
    return { state: "run", run };
  });
  await startWorkspaceRun({
    models: ["a", "b"],
    conversationId: "chat",
    prompt: "task",
    confirmExtraUsage: true,
  });
  await getWorkspaceRun("chat", "run");
  await cancelWorkspaceRun("chat", "run");
  await keepWorkspaceRun("chat", "run", 1);
  expect(calls).toMatchObject([
    ...["start", "status", "cancel", "keep"].map((action) => [
      "agent_workspace_run",
      { request: { action, conversationId: "chat" } },
    ]),
    ["open_session_window", { cwd: "/trees/b", sessionPath: "/sessions/b", mode: "code" }],
  ]);
});
it("refuses stale identities, duplicate worktrees and malformed evidence or totals before opening", async () => {
  const open = vi.fn();
  for (const bad of [
    { runId: "wrong" },
    { conversationId: "wrong" },
    ...[{ cwd: "/trees/b" }, { patch: { files: -1 } }, { evidence: [{ kind: "proof" }] }].map(
      (fields) => ({ sides: [{ ...run.sides[0], ...fields }, run.sides[1]] }),
    ),
  ]) {
    mockIPC((cmd) => {
      if (cmd === "sidecar_port") return 1234;
      if (cmd === "open_session_window") open();
      if (cmd === "agent_workspace_run") return { state: "run", run: { ...run, ...bad } };
      return null;
    });
    await expect(keepWorkspaceRun("chat", "run", 0)).rejects.toThrow(/unreadable/);
  }
  expect(open).not.toHaveBeenCalled();
});
