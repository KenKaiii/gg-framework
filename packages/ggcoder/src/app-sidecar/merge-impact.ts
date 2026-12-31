import fs from "node:fs/promises";
import type http from "node:http";
import os from "node:os";
import path from "node:path";
import type { GitMergeImpact, GitMergeTask, GitSelection } from "@kenkaiiii/gg-protocol";
import { realpathNative, runBackgroundGit } from "@kenkaiiii/gg-engine/internal/utils/git.js";
import { runUserGit } from "./git-branches.js";
import { json, readBody } from "./http.js";
import { mergeProposal, ReviewError, reviewedTree, selectionOf } from "./review-routes.js";
import { parseWorktreePorcelain } from "./worktrees.js";

const read = async (cwd: string, ...args: string[]) =>
  (await runBackgroundGit(args, { cwd, timeoutMs: 5000, maxBuffer: 8 * 1024 * 1024 })).stdout;
const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
type Scratch = (args: string[], input?: string, cwd?: string) => Promise<string>;

async function snapshot(git: Scratch, dir: string, head: string) {
  const status = () =>
    read(
      dir,
      "status",
      "--porcelain=v1",
      "-z",
      "--no-renames",
      "--untracked-files=all",
      "--ignore-submodules=none",
    );
  const before = await status();
  const rows = before.split("\0").filter(Boolean);
  if (!rows.length) return head;
  if (rows.length > 100 || before.includes("\ufffd")) throw new Error();
  const names = new Set<string>();
  let budget = 8 * 1024 * 1024;
  for (const row of rows) {
    // A single worktree snapshot cannot represent two different versions of a partially staged file.
    if (!/^(?:\?\?| [MADT]|[MADT] ) /.test(row)) throw new Error();
    const name = row.slice(3);
    if (!name || name.endsWith("/") || path.isAbsolute(name) || name.split("/").includes(".."))
      throw new Error();
    const file = path.join(dir, name);
    const stat = await fs.lstat(file).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOENT") throw e;
      return null;
    });
    if (stat && (!stat.isFile() || (budget -= stat.size) < 0)) throw new Error();
    if (names.has(name)) throw new Error();
    names.add(name);
  }
  // Only these non-ignored paths enter the private index. Never run the checkout's hooks.
  await git(["read-tree", head]);
  await git(
    ["add", "-f", "-A", "--pathspec-from-file=-", "--pathspec-file-nul"],
    [...names].join("\0") + "\0",
    dir,
  );
  const tree = (await git(["write-tree"])).trim();
  if (before !== (await status())) throw new Error();
  return (await git(["commit-tree", tree, "-p", head, "-m", "Sibling snapshot"])).trim();
}

// With --stdin Git reports success (1) or conflict (0) per pair, then tree, paths and a NUL.
function conflicts(record: string) {
  const [clean, tree, ...files] = record.split("\0");
  if (!oid.test(tree) || record.includes("\ufffd") || clean !== (files.length ? "0" : "1"))
    throw new Error();
  return new Set(files);
}

async function compare(
  git: Scratch,
  head: string,
  proposed: string,
  sibling: string,
  paths: string[],
) {
  const result = await git(
    ["merge-tree", "--write-tree", "--stdin", "--name-only", "--no-messages", "-z"],
    `${head} ${sibling}\n${proposed} ${sibling}\n`,
  );
  const records = result.split("\0\0");
  if (records.length !== 3 || records[2]) throw new Error();
  const before = conflicts(records[0]);
  const after = conflicts(records[1]);
  const base = (await git(["merge-base", head, sibling])).trim();
  const changed = new Set(
    (await git(["diff", "--no-renames", "--name-only", "-z", base, sibling, "--"])).split("\0"),
  );
  return {
    newConflicts: [...after].filter((f) => !before.has(f)),
    existingConflicts: [...after].filter((f) => before.has(f)),
    resolvedConflicts: [...before].filter((f) => !after.has(f)),
    overlapOnly: paths.filter((f) => changed.has(f) && !before.has(f) && !after.has(f)),
  };
}

export async function mergeImpact(
  dir: string,
  owner: string,
  selection: GitSelection,
  signal?: AbortSignal,
): Promise<GitMergeImpact> {
  if (
    ["GIT_DIR", "GIT_COMMON_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY"].some(
      (key) => process.env[key],
    )
  ) {
    throw new ReviewError("Not checked. Git storage overrides prevent an isolated simulation.");
  }
  const { root, head, paths, entries } = await mergeProposal(dir, owner, selection);
  if (!head) throw new ReviewError("Not checked. A baseline commit is required.");
  const listing = await read(root, "worktree", "list", "--porcelain", "-z");
  if (/[\n\r\ufffd]/.test(listing))
    throw new ReviewError("Not checked. Unsupported worktree name.");
  const worktrees = parseWorktreePorcelain(listing.replaceAll("\0", "\n"));
  const objects = (
    await read(root, "rev-parse", "--path-format=absolute", "--git-path", "objects")
  ).trimEnd();
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "gg-impact-"));
  const tasks: GitMergeTask[] = [];
  try {
    // Git for Windows rejects Node's null-device path as a config file.
    const config = path.join(tmp, "empty.gitconfig");
    await fs.writeFile(config, "", { flag: "wx" });
    // The original object store is read-only backing storage, not a destination for synthetic objects.
    const env = {
      GIT_DIR: path.join(tmp, ".git"),
      GIT_INDEX_FILE: path.join(tmp, "index"),
      GIT_ALTERNATE_OBJECT_DIRECTORIES: JSON.stringify(objects),
      GIT_LITERAL_PATHSPECS: "1",
      GIT_CONFIG_GLOBAL: config,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_COUNT: "0",
      GIT_AUTHOR_NAME: "GG",
      GIT_COMMITTER_NAME: "GG",
      GIT_AUTHOR_EMAIL: "gg@example.invalid",
      GIT_COMMITTER_EMAIL: "gg@example.invalid",
    };
    const git: Scratch = (args, input, cwd = tmp) =>
      runUserGit(args, cwd, {
        input,
        timeoutMs: 5000,
        env: { ...env, GIT_WORK_TREE: cwd },
      });
    await git([
      "init",
      "--quiet",
      "--template=",
      `--object-format=${head.length === 64 ? "sha256" : "sha1"}`,
    ]);
    const tree = await reviewedTree(git, head, paths, entries);
    const proposed = (
      await git(["commit-tree", tree, "-p", head, "-m", "Selected changes"])
    ).trim();
    for (const worktree of worktrees) {
      signal?.throwIfAborted();
      const { head: tip, branch } = worktree;
      const folder = await realpathNative(worktree.path).catch(() => path.resolve(worktree.path));
      if (worktree.bare || folder === root) continue;
      const task = branch ?? `${path.basename(folder)} (detached)`;
      let reason = "Worktree unavailable or uncommitted changes could not be captured.";
      try {
        if (
          worktree.prunable ||
          !tip ||
          !oid.test(tip) ||
          (await read(folder, "rev-parse", "HEAD")).trim() !== tip
        )
          throw new Error();
        if (
          (
            await read(folder, "rev-parse", "--path-format=absolute", "--git-path", "objects")
          ).trimEnd() !== objects
        )
          throw new Error();
        const sibling = await snapshot(git, folder, tip);
        if ((await read(folder, "rev-parse", "HEAD")).trim() !== tip) throw new Error();
        reason = "Git merge-tree unavailable or these histories could not be compared.";
        const files = await compare(git, head, proposed, sibling, paths);
        tasks.push({ task, status: "checked", uncommitted: sibling !== tip, ...files });
      } catch {
        tasks.push({ task, status: "not-checked", reason });
      }
    }
    return { fingerprint: selection.fingerprint, tasks };
  } finally {
    await fs.rm(tmp, { recursive: true, force: true, maxRetries: 5 });
  }
}

export function handleMergeImpact(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  dir: string,
  owner: string,
) {
  const controller = new AbortController();
  res.once("close", () => controller.abort());
  void readBody(req, res).then(async (raw) => {
    if (raw === null) return;
    try {
      const selection = selectionOf(JSON.parse(raw)?.selection);
      const result = await mergeImpact(dir, owner, selection, controller.signal);
      if (!res.destroyed) json(res, 200, result);
    } catch (err) {
      if (!res.destroyed)
        json(res, err instanceof SyntaxError ? 400 : 409, {
          error:
            err instanceof ReviewError
              ? err.message
              : "Merge impact not checked. Refresh the staged patch and try again.",
        });
    }
  });
  return true;
}
