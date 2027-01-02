// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { getGitMergeImpact } from "./agent";

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: "main", setTitle: vi.fn() }),
}));
afterEach(() => clearMocks());

it("waits for readiness and rejects mismatched and incomplete merge results", async () => {
  const selection = { paths: ["file"], fingerprint: "a".repeat(64) };
  const calls: string[] = [];
  const replies = [
    { fingerprint: selection.fingerprint, tasks: [] },
    { fingerprint: "different", tasks: [] },
    { fingerprint: selection.fingerprint, tasks: [{ status: "checked", task: "branch" }] },
  ];
  mockIPC((cmd, args) => {
    calls.push(cmd);
    if (cmd === "sidecar_port") return 1;
    expect(args).toEqual({ selection });
    return replies.shift();
  });
  expect(await getGitMergeImpact(selection)).toMatchObject({ tasks: [] });
  expect(calls).toEqual(["sidecar_port", "agent_git_merge_impact"]);
  await expect(getGitMergeImpact(selection)).rejects.toThrow(/Unreadable/);
  await expect(getGitMergeImpact(selection)).rejects.toThrow(/Unreadable/);
});
