import type { BranchRouteContext } from "./branch-routes.js";
import { gitReview } from "./review-routes.js";
import * as branches from "./git-branches.js";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GitShipState } from "@kenkaiiii/gg-protocol";
import {
  GitShipError,
  branchNameFor,
  readShipState,
  resolveShipAction,
  ship,
  shipDiffForMessage,
  type GhRunner,
} from "./git-ship.js";

async function select(repo: string, ...files: string[]) {
  git(repo, "add", "--", ...files);
  return (await gitReview(repo, "staged", files)).selection;
}

const base: GitShipState = {
  branch: "main",
  defaultBranch: "main",
  hasRemote: true,
  upstream: "origin/main",
  ahead: 0,
  behind: 0,
  changes: 0,
  gh: true,
  pr: null,
};
const on = (patch: Partial<GitShipState>) => resolveShipAction({ ...base, ...patch });
const feature: Partial<GitShipState> = { branch: "feat", upstream: "origin/feat" };

describe("resolveShipAction", () => {
  it("commits and pushes to the default branch by name, offering a PR instead", () => {
    expect(on({ changes: 3 })).toMatchObject({
      kind: "commit_push",
      label: "Commit & push to main",
      target: "main",
      canBranch: true,
    });
    expect(on({ changes: 3, gh: false }).canBranch).toBe(false);
  });

  it("commits, pushes and opens a PR on a branch without one", () => {
    expect(on({ ...feature, changes: 1 })).toMatchObject({
      kind: "commit_push_pr",
      label: "Commit & push to feat, open PR",
      canBranch: false,
    });
  });

  it("only commits and pushes on a branch with a PR open, or without gh", () => {
    const pr = { number: 4, url: "https://github.com/o/r/pull/4" };
    expect(on({ ...feature, changes: 1, pr })).toMatchObject({
      kind: "commit_push",
      label: "Commit & push to feat",
    });
    expect(on({ ...feature, changes: 1, gh: false }).kind).toBe("commit_push");
  });

  it("pushes unpushed commits, opening a PR on a branch without one", () => {
    expect(on({ ahead: 2 })).toMatchObject({
      kind: "push",
      label: "Push to main",
      target: "origin/main",
    });
    expect(on({ ...feature, ahead: 2 })).toMatchObject({
      kind: "push_pr",
      label: "Push to feat, open PR",
    });
    expect(
      on({ ...feature, ahead: 2, pr: { number: 1, url: "https://github.com/o/r/pull/1" } }).kind,
    ).toBe("push");
  });

  it("pulls when only the remote moved", () => {
    expect(on({ behind: 3 })).toMatchObject({ kind: "pull", label: "Pull from origin/main" });
  });

  it("blocks a diverged branch and a detached HEAD, with a reason", () => {
    for (const state of [
      { ahead: 1, behind: 1 },
      { branch: null, changes: 2 },
    ]) {
      const action = on(state);
      expect(action.kind).toBe("blocked");
      expect(action.reason).toBeTruthy();
    }
  });

  it("only commits locally without a remote, and is clean with nothing to commit", () => {
    expect(on({ hasRemote: false, upstream: null, changes: 2 })).toMatchObject({
      kind: "commit",
      label: "Commit to main",
    });
    expect(on({ hasRemote: false, upstream: null }).kind).toBe("none");
  });

  it("is up to date when there is nothing to do", () => {
    expect(on({})).toMatchObject({ kind: "none", label: "Up to date" });
  });
});

describe("branchNameFor", () => {
  it("slugs the subject under gg/ and avoids taken names", () => {
    expect(branchNameFor("Fix the Login redirect!", new Set())).toBe("gg/fix-the-login-redirect");
    expect(branchNameFor("Fix", new Set(["gg/fix"]))).toBe("gg/fix-2");
    expect(branchNameFor("!!!", new Set())).toBe("gg/changes");
  });
});

function git(dir: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd: dir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

let root: string;
let remote: string;
let repo: string;
const noGh: GhRunner = () => Promise.reject(new Error("gh: command not found"));

beforeEach(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "gg-ship-")));
  // Isolate from the developer's git config (signing, hooks paths, identity).
  const config = path.join(root, "gitconfig");
  fs.writeFileSync(
    config,
    "[user]\n\tname = T\n\temail = t@example.com\n[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n",
  );
  vi.stubEnv("GIT_CONFIG_GLOBAL", config);
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  remote = path.join(root, "remote.git");
  git(root, "init", "-q", "--bare", "-b", "main", remote);
  const seed = path.join(root, "seed");
  fs.mkdirSync(seed);
  git(seed, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(seed, ".gitignore"), ".env\n");
  fs.writeFileSync(path.join(seed, "a.txt"), "a\n");
  git(seed, "add", "-A");
  git(seed, "commit", "-q", "-m", "init");
  git(seed, "push", "-q", remote, "main");
  repo = path.join(root, "app");
  git(root, "clone", "-q", remote, repo);
});

afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

const trees = () => path.join(root, "worktrees");

describe("ship (real repos)", () => {
  it("offers the local default only for an exact merged head, even after a squash", async () => {
    git(repo, "remote", "set-url", "origin", "https://github.com/o/r.git");
    git(repo, "branch", "-m", "trunk");
    git(repo, "update-ref", "refs/remotes/origin/trunk", "HEAD");
    git(repo, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk");
    git(repo, "switch", "-c", "feat");
    git(repo, "commit", "--allow-empty", "-m", "feature");
    const merged = {
      number: 7,
      url: "https://github.com/o/r/pull/7",
      state: "MERGED",
      headRefName: "feat",
      baseRefName: "trunk",
      headRefOid: git(repo, "rev-parse", "HEAD"),
      isCrossRepository: false,
    };
    const gh = vi.fn<GhRunner>().mockResolvedValue(JSON.stringify([merged]));
    expect(await readShipState(repo, gh)).toMatchObject({
      branch: "feat",
      defaultBranch: "trunk",
      mergedPr: 7,
      pr: null,
    });
    expect(gh.mock.calls[0]?.[0]).toEqual(
      expect.arrayContaining(["--head", "feat", "--state", "all"]),
    );
    for (const patch of [
      { state: "CLOSED" },
      { baseRefName: "release" },
      { isCrossRepository: true },
      { headRefName: "other" },
    ]) {
      gh.mockResolvedValueOnce(JSON.stringify([{ ...merged, ...patch }]));
      expect((await readShipState(repo, gh)).mergedPr).toBeUndefined();
    }
    gh.mockResolvedValueOnce(JSON.stringify([{ ...merged, state: "OPEN" }, merged]));
    const open = await readShipState(repo, gh);
    expect(open.pr).toEqual({ number: 7, url: merged.url });
    expect(open.mergedPr).toBeUndefined();
    git(repo, "commit", "--allow-empty", "-m", "follow-up");
    expect((await readShipState(repo, gh)).mergedPr).toBeUndefined();
  });

  it("commits every change and pushes it to the default branch, leaving ignored files out", async () => {
    fs.writeFileSync(path.join(repo, "a.txt"), "changed\n");
    fs.writeFileSync(path.join(repo, "b.txt"), "new\n");
    fs.writeFileSync(path.join(repo, ".env"), "SECRET=1\n");
    const state = await readShipState(repo, noGh);
    expect(state).toMatchObject({
      branch: "main",
      defaultBranch: "main",
      upstream: "origin/main",
      changes: 2,
    });
    const action = resolveShipAction(state);
    expect(action.label).toBe("Commit & push to main");

    const selection = await select(repo, "a.txt", "b.txt");
    const diff = await shipDiffForMessage(repo, selection);
    expect(diff).toContain("a.txt");
    expect(diff).toContain("b.txt");
    expect(diff).not.toContain("SECRET");

    const result = await ship({
      dir: repo,
      state,
      kind: action.kind,
      selection,
      message: "Update a and add b\n\nMore detail.",
      worktreesRoot: trees(),
    });
    expect(result).toMatchObject({ pushed: true, pr: null, createdBranch: null });
    expect(result.commit).toBeTruthy();
    expect(git(remote, "log", "-1", "--format=%s%n%b", "main")).toBe(
      "Update a and add b\nMore detail.",
    );
    expect(git(remote, "ls-tree", "--name-only", "main")).not.toContain(".env");
    expect(resolveShipAction(await readShipState(repo, noGh)).kind).toBe("none");
  });

  it("commits just the reviewed staged version and leaves unrelated changes in place", async () => {
    fs.writeFileSync(path.join(repo, "a.txt"), "staged\n");
    fs.writeFileSync(path.join(repo, "other"), "separate\n");
    git(repo, "add", "a.txt", "other");
    fs.writeFileSync(path.join(repo, "a.txt"), "later\n");
    fs.writeFileSync(path.join(repo, "untracked"), "untracked\n");
    const { selection } = await gitReview(repo, "staged", ["a.txt"]);
    const diff = await shipDiffForMessage(repo, selection);
    expect(diff).toContain("+staged");
    expect(diff).not.toMatch(/separate|later|untracked/);
    const state = await readShipState(repo, noGh);
    await ship({
      dir: repo,
      state,
      kind: "commit",
      selection,
      message: "one",
      worktreesRoot: trees(),
    });
    expect(git(repo, "show", "HEAD:a.txt")).toBe("staged");
    expect(git(repo, "diff", "--cached", "--name-only")).toBe("other");
    expect(git(repo, "diff", "--name-only")).toBe("a.txt");
    expect(git(repo, "ls-files", "--others", "--exclude-standard")).toBe("untracked");
  });

  it("keeps a new folder's contents out of a reviewed rename and commit", async () => {
    git(repo, "mv", "a.txt", "moved.txt");
    fs.mkdirSync(path.join(repo, "a.txt"));
    fs.writeFileSync(path.join(repo, "a.txt", "other"), "unselected\n");
    git(repo, "add", "a.txt/other");
    const { selection, files } = await gitReview(repo, "staged", ["moved.txt"]);
    expect(files[0].previous).toBe("a.txt");
    expect(files[0].patch).not.toContain("unselected");
    await ship({
      dir: repo,
      state: await readShipState(repo, noGh),
      kind: "commit",
      selection,
      message: "Rename a",
      worktreesRoot: trees(),
    });
    expect(git(repo, "show", "HEAD:moved.txt")).toBe("a");
    expect(git(repo, "diff", "--cached", "--name-only")).toBe("a.txt/other");
  });

  it("refuses a file replacement that would remove an unselected child", async () => {
    fs.mkdirSync(path.join(repo, "folder"));
    git(repo, "mv", "a.txt", "folder/child");
    git(repo, "commit", "-qm", "Add child");
    git(repo, "rm", "folder/child");
    fs.writeFileSync(path.join(repo, "folder"), "replacement\n");
    const selection = await select(repo, "folder");
    await expect(
      ship({
        dir: repo,
        state: await readShipState(repo, noGh),
        kind: "commit",
        selection,
        message: "Replace folder",
        worktreesRoot: trees(),
      }),
    ).rejects.toMatchObject({ detail: expect.stringContaining("Select all affected paths") });
    expect(git(repo, "show", "HEAD:folder/child")).toBe("a");
    expect(git(repo, "show", ":folder")).toBe("replacement");
  });

  it("rejects worktree changes after selection, including a switch of selected paths", async () => {
    fs.writeFileSync(path.join(repo, "a.txt"), "new");
    const selection = await select(repo, "a.txt");
    const req = {
      dir: repo,
      state: await readShipState(repo, noGh),
      kind: "commit" as const,
      selection,
      message: "one",
      worktreesRoot: trees(),
    };
    await expect(ship({ ...req, selection: { ...selection, paths: ["other"] } })).rejects.toThrow(
      /changed/,
    );
    fs.writeFileSync(path.join(repo, "a.txt"), "later");
    await expect(ship(req)).rejects.toThrow(/changed/);
    expect(git(repo, "log", "-1", "--format=%s")).toBe("init");
  });

  it("preserves deletions, binary blobs and both paths of a staged rename", async () => {
    git(repo, "mv", "a.txt", "renamed file");
    git(repo, "rm", ".gitignore");
    fs.writeFileSync(path.join(repo, "binary"), Buffer.from([0, 1, 2]));
    git(repo, "add", "binary");
    const { selection, files } = await gitReview(repo, "staged", [
      "renamed file",
      "binary",
      ".gitignore",
    ]);
    expect(files.find((f) => f.path === "renamed file")?.previous).toBe("a.txt");
    expect(files.find((f) => f.path === "binary")?.patch).toContain("GIT binary patch");
    await ship({
      dir: repo,
      state: await readShipState(repo, noGh),
      kind: "commit",
      selection,
      message: "files",
      worktreesRoot: trees(),
    });
    expect(git(repo, "ls-tree", "--name-only", "HEAD")).toBe("binary\nrenamed file");
    expect(git(repo, "diff", "--cached", "--name-only")).toBe("");
  });

  it("pushes a branch with no upstream and sets one", async () => {
    git(repo, "switch", "-q", "-c", "feat");
    fs.writeFileSync(path.join(repo, "c.txt"), "c\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", "c");
    const state = await readShipState(repo, noGh);
    expect(state).toMatchObject({ branch: "feat", upstream: null, ahead: 1 });
    const action = resolveShipAction(state);
    expect(action).toMatchObject({ kind: "push", target: "origin/feat" });
    await ship({ dir: repo, state, kind: action.kind, message: "", worktreesRoot: trees() });
    expect(git(remote, "log", "-1", "--format=%s", "feat")).toBe("c");
    expect(git(repo, "rev-parse", "--abbrev-ref", "@{u}")).toBe("origin/feat");
  });

  it("pulls fast-forward only", async () => {
    const other = path.join(root, "other");
    git(root, "clone", "-q", remote, other);
    fs.writeFileSync(path.join(other, "d.txt"), "d\n");
    git(other, "add", "-A");
    git(other, "commit", "-q", "-m", "d");
    git(other, "push", "-q");
    git(repo, "fetch", "-q");
    const state = await readShipState(repo, noGh);
    expect(state.behind).toBe(1);
    const action = resolveShipAction(state);
    expect(action.kind).toBe("pull");
    const result = await ship({
      dir: repo,
      state,
      kind: "pull",
      message: "",
      worktreesRoot: trees(),
    });
    expect(result.pulled).toBe(true);
    expect(fs.existsSync(path.join(repo, "d.txt"))).toBe(true);
  });

  it("runs the repo's hooks and reports a failing one in git's words", async () => {
    const hook = path.join(repo, ".git", "hooks", "pre-commit");
    fs.writeFileSync(hook, "#!/bin/sh\necho 'lint failed: a.txt' >&2\nexit 1\n");
    fs.chmodSync(hook, 0o755);
    fs.writeFileSync(path.join(repo, "a.txt"), "changed\n");
    const state = await readShipState(repo, noGh);
    const error = await ship({
      dir: repo,
      state,
      selection: await select(repo, "a.txt"),
      kind: "commit_push",
      message: "Change a",
      worktreesRoot: trees(),
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GitShipError);
    expect((error as GitShipError).stage).toBe("commit");
    expect((error as GitShipError).message).toBe("The commit failed.");
    expect((error as GitShipError).detail).toContain("lint failed: a.txt");
    expect(git(remote, "log", "-1", "--format=%s", "main")).toBe("init");
  });

  it("opens a PR from a new branch instead of pushing to the default branch", async () => {
    fs.writeFileSync(path.join(repo, "a.txt"), "changed\n");
    const state = await readShipState(repo, noGh);
    const calls: string[][] = [];
    const gh: GhRunner = (args) => {
      calls.push([...args]);
      return Promise.resolve("https://github.com/o/r/pull/12\n");
    };
    const result = await ship({
      dir: repo,
      state,
      selection: await select(repo, "a.txt"),
      kind: "commit_push",
      message: "Change a\n\nWhy it changed.",
      newBranch: "gg/change-a",
      worktreesRoot: trees(),
      gh,
    });
    expect(result).toMatchObject({
      kind: "commit_push_pr",
      branch: "gg/change-a",
      createdBranch: "gg/change-a",
      pushed: true,
      pr: { number: 12, url: "https://github.com/o/r/pull/12" },
    });
    expect(git(repo, "branch", "--show-current")).toBe("gg/change-a");
    expect(git(remote, "log", "-1", "--format=%s", "gg/change-a")).toBe("Change a");
    expect(git(remote, "log", "-1", "--format=%s", "main")).toBe("init");
    expect(calls).toEqual([
      [
        "pr",
        "create",
        "--head",
        "gg/change-a",
        "--base",
        "main",
        "--title",
        "Change a",
        "--body",
        "Why it changed.",
      ],
    ]);
  });

  it("adds the Proof section to a new PR's body, and words a blank message from the commit", async () => {
    fs.writeFileSync(path.join(repo, "a.txt"), "changed\n");
    const state = await readShipState(repo, noGh);
    const calls: string[][] = [];
    const gh: GhRunner = (args) => {
      calls.push([...args]);
      return Promise.resolve("https://github.com/o/r/pull/13\n");
    };
    await ship({
      dir: repo,
      state,
      selection: await select(repo, "a.txt"),
      kind: "commit_push",
      message: "Change a",
      newBranch: "gg/change-a",
      worktreesRoot: trees(),
      gh,
      proofSection: async () => "## Proof\n\n**✅ Passed**",
    });
    expect(calls[0]!.slice(-4)).toEqual([
      "--title",
      "Change a",
      "--body",
      "## Proof\n\n**✅ Passed**",
    ]);
    // A failing section never blocks the PR.
    fs.writeFileSync(path.join(repo, "b.txt"), "new\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", "Add b", "-m", "Because.");
    const ahead = await readShipState(repo, noGh);
    await ship({
      dir: repo,
      state: ahead,
      kind: "push_pr",
      message: "",
      worktreesRoot: trees(),
      gh,
      proofSection: async () => "## Proof",
    });
    expect(calls[1]!.slice(-4)).toEqual(["--title", "Add b", "--body", "Because.\n\n## Proof"]);
  });
});

it("reviews staged and untracked files before the first commit, with exact added lines", async () => {
  const fresh = path.join(root, "fresh");
  git(root, "init", "-q", fresh);
  fs.writeFileSync(path.join(fresh, "first"), "staged\n");
  git(fresh, "add", "first");
  fs.writeFileSync(path.join(fresh, "second"), "one\ntwo\n");
  fs.writeFileSync(path.join(fresh, "third"), "last");
  const { files } = await gitReview(fresh, "all");
  expect(files[0].patch).toContain("+staged");
  expect(files[1].patch).toMatch(/@@ -0,0 \+1,2 @@\n\+one\n\+two\n$/);
  expect(files[2].patch).toContain("+last\n\\ No newline at end of file");
});

it("uses only hardened Git for automatic snapshots, review and workspace comparisons", async () => {
  const { snapshotChanges, finishReview } = await import("./workspace-activity.js");
  const { workspacePatch } = await import("./workspace-runs.js");
  const userGit = vi.spyOn(branches, "runUserGit");
  try {
    const before = await snapshotChanges(repo);
    fs.writeFileSync(path.join(repo, "a.txt"), "changed\n");
    expect(await finishReview("own", before!, (await snapshotChanges(repo))!, true)).toMatchObject({
      count: 1,
    });
    expect((await gitReview(repo, "all")).files).toHaveLength(1);
    expect(await workspacePatch(repo, "HEAD")).toMatchObject({ files: 1 });
    expect(userGit).not.toHaveBeenCalled();
  } finally {
    userGit.mockRestore();
  }
});

it("shows only the change since the turn began, bound to its own conversation", async () => {
  const { snapshotChanges, finishReview, completedReview } =
    await import("./workspace-activity.js");
  fs.writeFileSync(path.join(repo, "a.txt"), "dirty before\n");
  const before = await snapshotChanges(repo);
  fs.writeFileSync(path.join(repo, "a.txt"), "after\n");
  fs.writeFileSync(path.join(repo, "created"), "new\n");
  const after = await snapshotChanges(repo);
  const turn = await finishReview("own", before!, after!, false);
  expect(turn).toMatchObject({ count: 2, uncertain: true });
  expect(completedReview("other", turn!.runId)).toBeNull();
  expect(
    completedReview("own", turn!.runId)?.review.files.find((f) => f.path === "a.txt")?.patch,
  ).toContain("-dirty before\n+after");
});

it("rechecks a confirmed undo in its own worktree and preserves unrelated files and a recovery copy", async () => {
  const { snapshotChanges, finishReview } = await import("./workspace-activity.js");
  const { undoTurn } = await import("./turn-undo.js");
  const isolated = path.join(trees(), "turn");
  git(repo, "worktree", "add", "-b", "gg/turn", isolated, "HEAD");
  const before = await snapshotChanges(isolated);
  const a = path.join(isolated, "a.txt");
  fs.writeFileSync(a, "shell change\n");
  fs.writeFileSync(path.join(isolated, "created"), "new\n");
  const turn = await finishReview("self", before!, (await snapshotChanges(isolated))!, true);
  let shared = true;
  const ctx = {
    conversationId: () => "self",
    gitDir: () => isolated,
    sharedWith: async () => (shared ? "other" : null),
    worktreesRoot: trees(),
    isBusy: () => false,
  } as unknown as BranchRouteContext;
  await expect(undoTurn(ctx, turn!.runId)).rejects.toThrow(/unshared/);
  shared = false;
  const preview = await undoTurn(ctx, turn!.runId);
  if (!("confirmation" in preview)) throw new Error("expected preview");
  expect(preview.patch).toContain("-shell change");
  fs.writeFileSync(a, "later\n");
  await expect(undoTurn(ctx, turn!.runId, preview.confirmation)).rejects.toThrow();
  expect(fs.readFileSync(a, "utf8")).toBe("later\n");
  fs.writeFileSync(a, "shell change\n");
  fs.writeFileSync(path.join(isolated, "outside"), "unrelated");
  const result = await undoTurn(ctx, turn!.runId, preview.confirmation);
  if (!("recovery" in result)) throw new Error("expected recovery file");
  expect(fs.readFileSync(result.recovery, "utf8")).toContain("shell change");
  expect(fs.readFileSync(a, "utf8")).toBe("a\n");
  expect(fs.existsSync(path.join(isolated, "created"))).toBe(false);
  expect(fs.readFileSync(path.join(isolated, "outside"), "utf8")).toBe("unrelated");
});
