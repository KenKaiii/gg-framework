// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { getGitHubPage, getGitOverview, getGitReview, shipGitChanges } from "./agent";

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

it("accepts only a complete checkout snapshot from the commit scope", async () => {
  const selection = {
    whole: true,
    paths: ["cart.ts"],
    fingerprint: "c".repeat(64),
    worktree: "a".repeat(40),
  };
  const snapshot = { selection, files: [{ path: "cart.ts", patch: "" }], commitPatch: "+cart" };
  mockIPC((command, args) => {
    if (command === "sidecar_port") return 12345;
    expect(command).toBe("agent_git_review");
    expect(args).toEqual({ scope: "commit", paths: null, runId: null });
    return snapshot;
  });
  expect(await getGitReview("commit")).toEqual(snapshot);
  selection.worktree = "invalid";
  await expect(getGitReview("commit")).rejects.toThrow(/Unreadable/);
});

it("binds the Git action to the displayed branch, target and upstream", async () => {
  const expected = { branch: "feature", target: "origin/review", upstream: "origin/review" };
  const ship = vi.fn();
  mockIPC((command, args) => {
    if (command === "sidecar_port") return 12345;
    return ship(command, args);
  });
  await shipGitChanges(
    {
      state: {
        branch: expected.branch,
        upstream: expected.upstream,
        defaultBranch: "main",
        hasRemote: true,
        changes: 0,
        ahead: 1,
        behind: 0,
        gh: false,
        pr: null,
      },
      action: {
        kind: "push",
        label: "Push",
        target: expected.target,
        reason: null,
        canBranch: false,
      },
      locked: null,
    },
    "",
  );
  expect(ship).toHaveBeenCalledWith("agent_git_ship", {
    expected,
    kind: "push",
    message: "",
    newBranch: false,
    selection: null,
  });
});
