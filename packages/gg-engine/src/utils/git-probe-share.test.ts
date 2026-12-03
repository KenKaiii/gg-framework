import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type * as ChildProcess from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";

const spawned = vi.hoisted(() => [] as string[][]);
vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof ChildProcess>();
  return {
    ...actual,
    execFile: ((file: string, args: string[], ...rest: unknown[]) => {
      spawned.push(args);
      return (actual.execFile as (...a: unknown[]) => unknown)(file, args, ...rest);
    }) as typeof actual.execFile,
  };
});

const { hardenedGitArgs, mayBeInGitRepo } = await import("./git.js");

const dirs: string[] = [];
afterEach(async () => {
  spawned.length = 0;
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe("filter-driver probe sharing", () => {
  it.skipIf(process.platform === "win32")(
    "runs one probe for calls on the same folder made together, with the same overrides",
    async () => {
      // Session opens ran the same two-process probe for every git read of one folder.
      const repo = await mkdtemp(path.join(tmpdir(), "gg-probe-share-"));
      dirs.push(repo);
      execFileSync("git", ["init", "-q"], { cwd: repo });
      execFileSync("git", ["config", "filter.lfs.clean", "x"], { cwd: repo });
      spawned.length = 0;
      const [a, b, c] = await Promise.all([
        hardenedGitArgs(["status", "--porcelain"], { cwd: repo }),
        hardenedGitArgs(["ls-files"], { cwd: repo }),
        hardenedGitArgs(["worktree", "list"], { cwd: repo }),
      ]);
      const probes = spawned.filter((args) => args.includes("config") && args.includes("-z"));
      expect(probes).toHaveLength(2); // --local and --worktree, once
      for (const args of [a, b, c]) expect(args).toContain("filter.lfs.clean=");
      // Later calls probe again: the config may have changed since.
      await hardenedGitArgs(["status"], { cwd: repo });
      expect(spawned.filter((args) => args.includes("config") && args.includes("-z"))).toHaveLength(
        4,
      );
    },
  );
});

describe("mayBeInGitRepo", () => {
  it("is false for a folder with no .git above it, true inside a repo", async () => {
    const plain = await mkdtemp(path.join(tmpdir(), "gg-nogit-"));
    const repo = await mkdtemp(path.join(tmpdir(), "gg-withgit-"));
    dirs.push(plain, repo);
    execFileSync("git", ["init", "-q"], { cwd: repo });
    expect(await mayBeInGitRepo(plain)).toBe(false);
    expect(await mayBeInGitRepo(repo)).toBe(true);
    // A missing folder is left for git to report.
    expect(await mayBeInGitRepo(path.join(plain, "gone"))).toBe(true);
  });
});
