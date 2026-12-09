import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COMMIT_ARGS,
  FixAllGuardError,
  commitStep,
  createRunWorktree,
  fixAllBranchName,
  preflightTree,
  removeEmptyRunWorktree,
  repoKey,
  rollbackTo,
} from "./fix-all-git.js";
import { UserGitError } from "./git-branches.js";

let root: string;
let repo: string;

function git(dir: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
}
const put = (rel: string, text: string): void => {
  fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
  fs.writeFileSync(path.join(repo, rel), text);
};
const has = (rel: string): boolean => fs.existsSync(path.join(repo, rel));
const text = (rel: string): string => fs.readFileSync(path.join(repo, rel), "utf8");
/** A run's branch, made in place for the commit and rollback drills. */
function createRunBranch(dir: string): { branch: string; base: string } {
  const base = git(dir, "rev-parse", "HEAD");
  git(dir, "switch", "-q", "-c", "gg/fix-all-t");
  return { branch: "gg/fix-all-t", base };
}
const guard = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => "resolved",
    (e: unknown) => (e instanceof FixAllGuardError ? e.message : `other: ${String(e)}`),
  );

beforeEach(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "gg-fixall-git-")));
  // Isolate from the developer's git config (signing, hooks paths, identity).
  const config = path.join(root, "gitconfig");
  fs.writeFileSync(
    config,
    "[user]\n\tname = T\n\temail = t@example.com\n[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n",
  );
  vi.stubEnv("GIT_CONFIG_GLOBAL", config);
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  repo = path.join(root, "app");
  fs.mkdirSync(repo);
  git(repo, "init", "-q", "-b", "main");
  put(".gitignore", ".env\nnode_modules/\n");
  put("src/a.ts", "export const a = 1;\n");
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "init");
});

afterEach(() => {
  vi.unstubAllEnvs();
  // Every git child has exited by now: each helper awaits its process.
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("preflightTree", () => {
  it("passes a clean tree, ignored files and all", async () => {
    put(".env", "SECRET=1\n");
    put("node_modules/x/index.js", "1\n");
    await expect(preflightTree(repo)).resolves.toMatchObject({ branch: "main" });
  });

  it("refuses a changed tracked file or an untracked one", async () => {
    put("src/a.ts", "export const a = 2;\n");
    expect(await guard(preflightTree(repo))).toMatch(/1 uncommitted file/);
    git(repo, "checkout", "--", "src/a.ts");
    put("src/new/b.ts", "x\n");
    expect(await guard(preflightTree(repo))).toMatch(/1 uncommitted file/);
  });

  it("refuses a detached HEAD, a merge in progress and a non-repo", async () => {
    git(repo, "checkout", "-q", "--detach");
    expect(await guard(preflightTree(repo))).toMatch(/detached HEAD/);
    git(repo, "checkout", "-q", "main");

    git(repo, "checkout", "-q", "-b", "other");
    put("src/a.ts", "export const a = 'other';\n");
    git(repo, "commit", "-q", "-am", "other");
    git(repo, "checkout", "-q", "main");
    put("src/a.ts", "export const a = 'main';\n");
    git(repo, "commit", "-q", "-am", "main");
    expect(() => git(repo, "merge", "-q", "other")).toThrow();
    expect(await guard(preflightTree(repo))).toMatch(/middle of a merge/);

    const plain = path.join(root, "plain");
    fs.mkdirSync(plain);
    expect(await guard(preflightTree(plain))).toMatch(/isn't a Git repository/);
  });

  it("refuses a folder off the run's branch", async () => {
    expect(await guard(preflightTree(repo, { branch: "gg/fix-all-x" }))).toMatch(
      /on main, not the run's branch gg\/fix-all-x/,
    );
  });
});

describe("run worktree", () => {
  const at = new Date(2026, 11, 2, 9, 5);
  const worktrees = (): string => path.join(root, "worktrees");

  it("makes the branch in its own folder, leaving the project's folder as it was", async () => {
    put("src/wip.ts", "work in progress\n");
    put("src/a.ts", "export const a = 'edited';\n");
    put(".env", "SECRET=1\n");
    const head = git(repo, "rev-parse", "HEAD");
    const status = git(repo, "status", "--porcelain");
    expect(fixAllBranchName(at, new Set())).toBe("gg/fix-all-20261202-0905");
    git(repo, "branch", "gg/fix-all-20261202-0905");

    const made = await createRunWorktree(repo, worktrees(), at);
    expect(made.branch).toBe("gg/fix-all-20261202-0905-2");
    expect(made.base).toBe(head);
    expect(path.dirname(path.dirname(made.path))).toBe(worktrees());
    expect(path.basename(made.path)).toBe("gg-fix-all-20261202-0905-2");
    expect(git(made.path, "branch", "--show-current")).toBe(made.branch);
    expect(git(made.path, "status", "--porcelain")).toBe("");
    expect(made.copied).toEqual([".env"]);
    expect(fs.readFileSync(path.join(made.path, ".env"), "utf8")).toBe("SECRET=1\n");
    // The folder: same branch, same commit, same uncommitted work.
    expect(git(repo, "branch", "--show-current")).toBe("main");
    expect(git(repo, "rev-parse", "HEAD")).toBe(head);
    expect(git(repo, "status", "--porcelain")).toBe(status);
    expect(text("src/a.ts")).toBe("export const a = 'edited';\n");
  });

  it("carries a new or changed map as a commit on the run's branch only", async () => {
    put(".gg-feature-map.json", '{"features":[]}\n');
    const made = await createRunWorktree(repo, worktrees(), at);
    expect(made.mapCommitted).toBe(true);
    expect(git(made.path, "log", "-1", "--format=%s")).toBe("Add the feature map");
    expect(git(made.path, "rev-parse", "HEAD~1")).toBe(made.base);
    expect(git(made.path, "status", "--porcelain")).toBe("");
    // Still uncommitted in the folder, and main didn't move.
    expect(git(repo, "status", "--porcelain")).toBe("?? .gg-feature-map.json");
    expect(git(repo, "rev-parse", "main")).toBe(made.base);

    // A committed, unchanged map needs nothing.
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", "map");
    const again = await createRunWorktree(repo, worktrees(), at);
    expect(again.mapCommitted).toBe(false);
    expect(git(again.path, "rev-parse", "HEAD")).toBe(again.base);
  });

  it("copies a map the project ignores without committing it", async () => {
    put(".gitignore", ".env\nnode_modules/\n.gg-feature-map.json\n");
    git(repo, "commit", "-q", "-am", "ignore the map");
    put(".gg-feature-map.json", '{"features":[]}\n');
    const made = await createRunWorktree(repo, worktrees(), at);
    expect(made.mapCommitted).toBe(false);
    expect(fs.readFileSync(path.join(made.path, ".gg-feature-map.json"), "utf8")).toBe(
      '{"features":[]}\n',
    );
    expect(git(made.path, "rev-parse", "HEAD")).toBe(made.base);
    expect(git(made.path, "status", "--porcelain")).toBe("");
  });

  it("leaves nothing behind when the map's commit is refused by a hook", async () => {
    if (process.platform === "win32") return;
    const hook = path.join(repo, ".git", "hooks", "pre-commit");
    fs.writeFileSync(hook, "#!/bin/sh\necho 'map rejected' >&2\nexit 1\n");
    fs.chmodSync(hook, 0o755);
    put(".gg-feature-map.json", '{"features":[]}\n');
    const error = await createRunWorktree(repo, worktrees(), at).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UserGitError);
    expect((error as Error).message).toContain("map rejected");
    expect(git(repo, "worktree", "list", "--porcelain").match(/^worktree /gm)).toHaveLength(1);
    expect(git(repo, "branch", "--list", "gg/*")).toBe("");
    expect(
      fs.readdirSync(worktrees()).flatMap((d) => fs.readdirSync(path.join(worktrees(), d))),
    ).toEqual([]);
    // The folder still has its uncommitted map.
    expect(git(repo, "status", "--porcelain")).toBe("?? .gg-feature-map.json");
  });

  it("runs the repo's hooks, and leaves nothing behind when they fail", async () => {
    if (process.platform === "win32") return;
    const marker = path.join(root, "checkout-hook-ran");
    const hook = path.join(repo, ".git", "hooks", "post-checkout");
    fs.writeFileSync(hook, `#!/bin/sh\necho ran > "${marker}"\n`);
    fs.chmodSync(hook, 0o755);
    const made = await createRunWorktree(repo, worktrees(), at);
    expect(fs.existsSync(marker)).toBe(true);
    git(repo, "worktree", "remove", "--force", made.path);
    git(repo, "branch", "-D", made.branch);

    fs.writeFileSync(hook, "#!/bin/sh\necho 'setup failed' >&2\nexit 1\n");
    const error = await createRunWorktree(repo, worktrees(), at).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UserGitError);
    expect((error as Error).message).toContain("setup failed");
    expect(git(repo, "worktree", "list", "--porcelain").match(/^worktree /gm)).toHaveLength(1);
    expect(git(repo, "branch", "--list", "gg/*")).toBe("");
  });

  it("removes an ended run's worktree and branch only when they hold nothing to review", async () => {
    const run = async () => {
      const made = await createRunWorktree(repo, worktrees(), at);
      return { made, folder: { root: made.path, branch: made.branch, head: made.base } };
    };
    const gone = (made: { path: string; branch: string }): boolean =>
      !fs.existsSync(made.path) && git(repo, "branch", "--list", made.branch) === "";

    // Nothing but installs and builds (ignored files): removed, branch and all.
    const empty = await run();
    fs.mkdirSync(path.join(empty.made.path, "node_modules", "x"), { recursive: true });
    expect(await removeEmptyRunWorktree(empty.folder, worktrees())).toBe(true);
    expect(gone(empty.made)).toBe(true);

    // A fix committed, or work left uncommitted: kept.
    const fixed = await run();
    fs.writeFileSync(path.join(fixed.made.path, "src/a.ts"), "export const a = 2;\n");
    expect(await removeEmptyRunWorktree(fixed.folder, worktrees())).toBe(false);
    git(fixed.made.path, "commit", "-q", "-am", "Fix a");
    expect(await removeEmptyRunWorktree(fixed.folder, worktrees())).toBe(false);
    expect(fs.existsSync(fixed.made.path)).toBe(true);

    // Never the project's own folder, nor a worktree GG didn't make.
    const head = git(repo, "rev-parse", "HEAD");
    expect(await removeEmptyRunWorktree({ root: repo, branch: "main", head }, worktrees())).toBe(
      false,
    );
    const own = path.join(root, "own");
    git(repo, "worktree", "add", "-q", "-b", "own", own);
    expect(await removeEmptyRunWorktree({ root: own, branch: "own", head }, worktrees())).toBe(
      false,
    );
    expect(fs.existsSync(own)).toBe(true);
    expect(git(repo, "branch", "--show-current")).toBe("main");
  });

  it("keys the run by the repository, the same from its folder and its worktree", async () => {
    const made = await createRunWorktree(repo, worktrees(), at);
    expect(await repoKey(repo)).toBe(repo);
    expect(await repoKey(made.path)).toBe(repo);
    expect(await repoKey(path.join(made.path, "src"))).toBe(repo);
  });
});

describe("commitStep", () => {
  it("never skips hooks", () => {
    expect(COMMIT_ARGS).not.toContain("--no-verify");
    expect(COMMIT_ARGS).not.toContain("-n");
  });

  it("commits every change with the repo's hooks, and surfaces a failing hook", async () => {
    const { branch } = createRunBranch(repo);
    const marker = path.join(root, "hook-ran");
    const hook = path.join(repo, ".git", "hooks", "pre-commit");
    fs.writeFileSync(hook, `#!/bin/sh\necho ran > "${marker}"\n`);
    fs.chmodSync(hook, 0o755);
    put("src/a.ts", "export const a = 2;\n");
    put("src/b.ts", "export const b = 1;\n");
    const sha = await commitStep(repo, branch, "Fix a\n\nbody\n");
    expect(sha).toBe(git(repo, "rev-parse", "HEAD"));
    expect(git(repo, "log", "-1", "--format=%s")).toBe("Fix a");
    expect(git(repo, "status", "--porcelain")).toBe("");
    if (process.platform !== "win32") expect(fs.existsSync(marker)).toBe(true);
    expect(await commitStep(repo, branch, "Nothing")).toBeNull();

    fs.writeFileSync(hook, "#!/bin/sh\necho 'lint failed: a.ts' >&2\nexit 1\n");
    put("src/a.ts", "export const a = 3;\n");
    const error = await commitStep(repo, branch, "Fix again").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UserGitError);
    expect((error as Error).message).toContain("lint failed: a.ts");
  });

  it("refuses off the run's branch", async () => {
    put("src/a.ts", "export const a = 2;\n");
    expect(await guard(commitStep(repo, "gg/fix-all-x", "Fix"))).toMatch(/moved to main/);
  });
});

describe("rollbackTo (guard drill)", () => {
  async function start() {
    const { branch, base } = createRunBranch(repo);
    const allowed = new Set([base]);
    return { branch, base, allowed, othersOnCheckout: async () => 0 };
  }

  it("reverts the fix's edits and new files but keeps earlier commits and ignored files", async () => {
    put(".env", "SECRET=1\n");
    put("node_modules/x/index.js", "1\n");
    const run = await start();
    put("src/a.ts", "export const a = 'fixed';\n");
    const sha = (await commitStep(repo, run.branch, "Good fix"))!;
    run.allowed.add(sha);

    // The next fix edits, adds files and folders, and commits on its own.
    put("src/a.ts", "export const a = 'broken';\n");
    put("src/new/deep/c.ts", "c\n");
    put("src/d.ts", "d\n");
    git(repo, "add", "src/d.ts");
    git(repo, "commit", "-q", "-m", "agent commit");
    put("src/e.ts", "e\n");

    const seen: string[][] = [];
    const files = await rollbackTo({
      dir: repo,
      ...run,
      checkpoint: sha,
      onDiscard: (f) => void seen.push([...f]),
    });
    expect(files).toEqual(["src/a.ts", "src/d.ts", "src/e.ts", "src/new/deep/c.ts"]);
    expect(seen).toEqual([files]);
    expect(text("src/a.ts")).toBe("export const a = 'fixed';\n");
    expect(has("src/new")).toBe(false);
    expect(has("src/d.ts")).toBe(false);
    expect(has("src/e.ts")).toBe(false);
    expect(git(repo, "rev-parse", "HEAD")).toBe(sha);
    expect(git(repo, "log", "--format=%s", "-3").split("\n")).toEqual(["Good fix", "init"]);
    expect(text(".env")).toBe("SECRET=1\n");
    expect(has("node_modules/x/index.js")).toBe(true);
  });

  it("refuses on another branch, for a commit it didn't make, off the branch tip, or with another window open", async () => {
    const run = await start();
    put("src/a.ts", "dirty\n");
    git(repo, "stash", "-q");
    git(repo, "checkout", "-q", "main");
    expect(await guard(rollbackTo({ dir: repo, ...run, checkpoint: run.base }))).toMatch(
      /moved to main/,
    );
    git(repo, "checkout", "-q", run.branch);
    git(repo, "stash", "pop", "-q");

    const stranger = git(repo, "rev-parse", "HEAD~0");
    put("src/z.ts", "z\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", "z");
    const tip = git(repo, "rev-parse", "HEAD");
    expect(
      await guard(rollbackTo({ dir: repo, ...run, checkpoint: tip, allowed: new Set([stranger]) })),
    ).toMatch(/isn't one this run made/);

    // A checkpoint that isn't behind HEAD (the agent rewrote history).
    git(repo, "reset", "-q", "--hard", run.base);
    expect(
      await guard(rollbackTo({ dir: repo, ...run, checkpoint: tip, allowed: new Set([tip]) })),
    ).toMatch(/no longer behind/);

    put("src/a.ts", "dirty again\n");
    expect(
      await guard(
        rollbackTo({ dir: repo, ...run, checkpoint: run.base, othersOnCheckout: async () => 1 }),
      ),
    ).toMatch(/Another GG Coder window/);
    // Every refusal reset nothing.
    expect(text("src/a.ts")).toBe("dirty again\n");
  });
});
