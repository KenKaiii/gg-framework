// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { getGitHubPage, getGitOverview } from "./agent";

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: "main", setTitle: vi.fn() }),
}));
afterEach(() => clearMocks());

it("accepts older overviews and forwards opaque cursors to the session's GitHub page command", async () => {
  const overview = { changes: [], pulls: null, issues: [] };
  const page = { items: [], pageInfo: { totalCount: 50, nextCursor: null } };
  mockIPC((command, args) => {
    if (command === "sidecar_port") return 12345;
    if (command === "agent_git_overview") return overview;
    if (command === "agent_git_github_page") {
      expect(args).toEqual({ kind: "pulls", after: "cursor+/=" });
      return page;
    }
    return null;
  });
  expect(await getGitOverview()).toEqual(overview);
  expect(await getGitHubPage("pulls", "cursor+/=")).toEqual(page);
});

it("refuses a malformed page", async () => {
  mockIPC((command) =>
    command === "sidecar_port" ? 12345 : { items: [], pageInfo: { totalCount: -1 } },
  );
  await expect(getGitHubPage("issues", "cursor")).rejects.toThrow(/Unreadable/);
});
