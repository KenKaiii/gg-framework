import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COMMIT_ARGS,
  FixAllGuardError,
  commitStep,
  createRunBranch,
  fixAllBranchName,
  preflightTree,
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
    // A start lets it through and commits it first.
    await expect(preflightTree(repo, { allowDirty: true })).resolves.toMatchObject({
      dirty: ["src/a.ts"],
    });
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
});

describe("run branch", () => {
  it("names it by time and adds a suffix when taken", async () => {
    const at = new Date(2026, 11, 2, 9, 5);
    expect(fixAllBranchName(at, new Set())).toBe("gg/fix-all-20261202-0905");
    git(repo, "branch", "gg/fix-all-20261202-0905");
    const made = await createRunBranch(repo, at);
    expect(made.branch).toBe("gg/fix-all-20261202-0905-2");
    expect(made.base).toBe(git(repo, "rev-parse", "HEAD"));
    expect(git(repo, "branch", "--show-current")).toBe(made.branch);
  });
});

describe("commitStep", () => {
  it("never skips hooks", () => {
    expect(COMMIT_ARGS).not.toContain("--no-verify");
    expect(COMMIT_ARGS).not.toContain("-n");
  });

  it("commits every change with the repo's hooks, and surfaces a failing hook", async () => {
    const { branch } = await createRunBranch(repo, new Date());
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
    const { branch, base } = await createRunBranch(repo, new Date());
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
