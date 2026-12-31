import { redactValue, environmentSecrets } from "@kenkaiiii/gg-ai";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import type http from "node:http";
import type { GitReview, GitSelection } from "@kenkaiiii/gg-protocol";
import { completedReview } from "./workspace-activity.js";
import { checkoutRoot } from "@kenkaiiii/gg-engine/internal/core/shared-checkout-guard.js";
import { runBackgroundGit } from "@kenkaiiii/gg-engine/internal/utils/git.js";
import { createTwoFilesPatch } from "diff";
import { runUserGit } from "./git-branches.js";
import { json, readBody } from "./http.js";

const MAX_FILES = 100;
const MAX_PATCH = 512 * 1024;
const writers = new Set<string>();
export const changingCheckout = (root: string) => writers.has(root);
export function claimCheckout(root: string) {
  if (writers.has(root)) throw new ReviewError("Another Git operation is in progress. Try again.");
  writers.add(root);
  return () => writers.delete(root);
}
export class ReviewError extends Error {}
const stale = () =>
  new ReviewError("The checkout or selection changed. Review the staged files again.");
const git = (dir: string, ...args: string[]) =>
  runBackgroundGit(args, {
    cwd: dir,
    globalArgs: ["--no-literal-pathspecs"],
    timeoutMs: 10000,
    maxBuffer: 8 * 1024 * 1024,
  }).then(({ stdout }) => stdout);
const diffArgs = [
  "diff",
  "--no-ext-diff",
  "--no-textconv",
  "--no-color",
  "--full-index",
  "--find-renames",
];
const digest = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
function validPaths(paths: unknown): paths is string[] {
  return (
    Array.isArray(paths) &&
    paths.length > 0 &&
    paths.length <= MAX_FILES &&
    new Set(paths).size === paths.length &&
    paths.every(
      (p) =>
        typeof p === "string" &&
        p.length &&
        p.length <= 4096 &&
        !p.includes("\0") &&
        !p.includes("\ufffd") &&
        !path.isAbsolute(p) &&
        !p.split("/").includes(".."),
    )
  );
}
export function selectionOf(value: unknown): GitSelection {
  if (
    !value ||
    typeof value !== "object" ||
    !("paths" in value) ||
    !validPaths(value.paths) ||
    !("fingerprint" in value) ||
    typeof value.fingerprint !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.fingerprint)
  )
    throw stale();
  return { paths: value.paths, fingerprint: value.fingerprint };
}

async function headOf(dir: string) {
  const branch = (await git(dir, "symbolic-ref", "HEAD")).trim();
  if (!branch.startsWith("refs/heads/")) throw stale();
  const head = (
    await git(dir, "rev-parse", "--verify", "HEAD").catch(async () => {
      if ((await git(dir, "for-each-ref", "--format=%(refname)", branch)).trim()) throw stale();
      return "";
    })
  ).trim();
  return { branch, head };
}

async function fingerprint(root: string, owner: string, paths: string[], branchOverride?: string) {
  const { branch, head } = await headOf(root);
  const [index, dirty, status] = await Promise.all([
    git(root, "ls-files", "--stage", "-z"),
    git(root, ...diffArgs, "--binary"),
    git(root, "status", "--porcelain=v1", "-z", "--untracked-files=all"),
  ]);
  const fingerprint = digest(
    JSON.stringify([root, owner, branchOverride ?? branch, head, index, dirty, status, paths]),
  );
  return { fingerprint, head, branch, index };
}

export async function gitReview(
  dir: string,
  scope: "all" | "staged",
  paths?: string[],
  owner = "",
): Promise<GitReview> {
  const root = await checkoutRoot(dir);
  if (!root || (paths !== undefined && !validPaths(paths))) throw stale();
  const staged = scope === "staged";
  const before = staged && paths ? await fingerprint(root, owner, paths) : null;
  const baseline = staged
    ? "--cached"
    : await git(root, "rev-parse", "--verify", "HEAD")
        .then((id) => id.trim())
        .catch(async () => {
          if ((await headOf(root)).head) throw stale();
          // An unborn branch has no HEAD. Ask Git for this repository's empty tree ID.
          const { stdout } = await runBackgroundGit(["hash-object", "-t", "tree", "--stdin"], {
            cwd: root,
            input: "",
          });
          return stdout.trim();
        });
  const args = [...diffArgs, baseline];
  const tokens = (await git(root, ...args, "--name-status", "-z")).split("\0");
  const files: GitReview["files"] = [];
  const untracked = new Set<string>();
  for (let i = 0; i < tokens.length - 1;) {
    const code = tokens[i++];
    if (!/^[ADMRT]/.test(code))
      throw new ReviewError("Resolve conflicts before reviewing staged changes.");
    const previous = code.startsWith("R") ? tokens[i++] : undefined;
    const name = tokens[i++];
    if (!validPaths([name, ...(previous ? [previous] : [])])) throw stale();
    files.push({ path: name, ...(previous ? { previous } : {}), patch: "" });
  }
  if (!staged) {
    for (const name of (await git(root, "ls-files", "--others", "--exclude-standard", "-z"))
      .split("\0")
      .filter(Boolean)) {
      if (!validPaths([name])) throw stale();
      untracked.add(name);
      files.push({ path: name, patch: "" });
    }
  }
  const selected = paths ? files.filter((f) => paths.includes(f.path)) : files;
  if (paths && selected.length !== paths.length) throw stale();
  const result: GitReview = {
    files: selected.slice(0, MAX_FILES),
    selection: { paths: paths ?? [], fingerprint: "" },
  };
  if (selected.length > MAX_FILES) result.omitted = "Only the first 100 files are shown.";
  if (staged && !paths) return result;
  let budget = MAX_PATCH;
  for (const f of result.files) {
    if (untracked.has(f.path)) {
      const file = path.join(root, f.path);
      const stat = await fs.lstat(file);
      if (!stat.isFile() || stat.size > budget || (await fs.realpath(file)) !== file) {
        result.omitted = "Large or linked files omitted.";
        continue;
      }
      const content = await fs.readFile(file);
      f.patch = content.includes(0)
        ? "Binary file"
        : createTwoFilesPatch("/dev/null", `b/${f.path}`, "", content.toString());
    } else {
      // Even literal Git pathspecs recurse when a file becomes a directory.
      const exact = (...names: string[]) =>
        git(
          root,
          ...args,
          "--binary",
          "--",
          ...names.flatMap((name) => [`:(top,literal)${name}`, `:(top,exclude,literal)${name}/`]),
        );
      if (
        f.previous &&
        (f.path.startsWith(f.previous + "/") || f.previous.startsWith(f.path + "/"))
      )
        f.patch = (await exact(f.previous)) + (await exact(f.path));
      else f.patch = f.previous ? await exact(f.previous, f.path) : await exact(f.path);
    }
    budget -= Buffer.byteLength(f.patch);
    if (budget < 0 || f.patch.includes("\ufffd")) {
      f.patch = "";
      result.omitted = "Patch too large or not UTF-8. Select fewer files.";
      break;
    }
  }
  if (before && paths && !result.omitted) {
    if (
      JSON.stringify(redactValue(result.files, { secrets: environmentSecrets(process.env) })) !==
      JSON.stringify(result.files)
    )
      throw new ReviewError(
        "The selected patch contains redacted content and cannot be previewed exactly. Exclude those files.",
      );
    if ((await fingerprint(root, owner, paths)).fingerprint !== before.fingerprint) throw stale();
    result.selection.fingerprint = before.fingerprint;
  }
  return result;
}

export async function checkedReview(dir: string, owner: string, selection: GitSelection) {
  const review = await gitReview(dir, "staged", selection.paths, owner);
  if (!review.selection.fingerprint || review.selection.fingerprint !== selection.fingerprint)
    throw stale();
  return review;
}

// Take object IDs from the very index snapshot whose digest passed, not a later read.
export async function mergeProposal(dir: string, owner: string, selection: GitSelection) {
  const root = await checkoutRoot(dir);
  if (!root) throw stale();
  const review = await checkedReview(root, owner, selection);
  const state = await fingerprint(root, owner, selection.paths);
  if (state.fingerprint !== selection.fingerprint) throw stale();
  return { root, head: state.head, ...reviewedEntries(review, state.index) };
}

function reviewedEntries(review: GitReview, index: string) {
  const paths = review.files.flatMap((f) => (f.previous ? [f.previous, f.path] : [f.path]));
  const names = new Set(paths);
  const entries = index.split("\0").filter((row) => names.has(row.slice(row.indexOf("\t") + 1)));
  if (entries.some((row) => !/ 0\t/.test(row) || row.includes("\ufffd"))) throw stale();
  return { paths, entries: entries.length ? entries.join("\0") + "\0" : "" };
}

export async function reviewedTree(
  run: (args: string[], input?: string) => Promise<string>,
  head: string,
  paths: string[],
  entries: string,
) {
  await run(["read-tree", head || "--empty"]);
  await run(["update-index", "--force-remove", "-z", "--stdin"], paths.join("\0") + "\0");
  if (entries) await run(["update-index", "-z", "--index-info"], entries);
  // Inserting a file can silently evict unselected children (or its parent) from the index.
  const changed = await run([
    "diff",
    "--cached",
    "--no-renames",
    "--name-only",
    "-z",
    ...(head ? [head] : []),
    "--",
  ]);
  if (changed.split("\0").some((name) => name && !paths.includes(name)))
    throw new ReviewError("Select all affected paths when replacing a file or folder.");
  return (await run(["write-tree"])).trim();
}

// Hooks run on a private HEAD as well as a private index. Publish only the tree the user reviewed.
export async function commitReviewed(
  dir: string,
  owner: string,
  review: GitReview,
  message: string,
  available: () => Promise<boolean>,
  newBranch?: string | null,
  previous?: string | null,
) {
  const root = await checkoutRoot(dir);
  if (!root || !review.selection.fingerprint) throw stale();
  const verify = async () => {
    const state = await fingerprint(
      root,
      owner,
      review.selection.paths,
      newBranch && previous ? `refs/heads/${previous}` : undefined,
    );
    if (
      state.fingerprint !== review.selection.fingerprint ||
      (newBranch && state.branch !== `refs/heads/${newBranch}`) ||
      !(await available())
    )
      throw stale();
    return state;
  };
  const { head, branch, index } = await verify();
  const common = (
    await git(root, "rev-parse", "--path-format=absolute", "--git-common-dir")
  ).trim();
  const gitDir = (await git(root, "rev-parse", "--absolute-git-dir")).trim();
  const pending = await fs.readdir(gitDir);
  if (
    pending.some((n) =>
      [
        "MERGE_HEAD",
        "CHERRY_PICK_HEAD",
        "REVERT_HEAD",
        "rebase-apply",
        "rebase-merge",
        "sequencer",
        "index.lock",
      ].includes(n),
    )
  )
    throw new ReviewError("Finish the current Git operation first.");
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "gg-index-"));
  const env = {
    GIT_DIR: tmp,
    GIT_WORK_TREE: root,
    GIT_INDEX_FILE: path.join(tmp, "index"),
    GIT_LITERAL_PATHSPECS: "1",
  };
  const isolated = (args: string[], input?: string) => runUserGit(args, root, { env, input });
  try {
    await fs.writeFile(path.join(tmp, "commondir"), common + "\n");
    await fs.writeFile(
      path.join(tmp, "HEAD"),
      head ? `${head}\n` : "ref: refs/worktree/gg-initial\n",
    );
    const { paths, entries } = reviewedEntries(review, index);
    const tree = await reviewedTree(isolated, head, paths, entries);
    await verify();
    await isolated(["commit", "-F", "-"], `${message}\n`);
    const [oid, actual, parent] = (await isolated(["log", "-1", "--format=%H %T %P"]))
      .trim()
      .split(" ");
    if (tree !== actual || (parent ?? "") !== head)
      throw new ReviewError("A hook changed the reviewed patch. No branch was updated.");
    await verify();
    await runUserGit(
      ["update-ref", "-m", "commit: " + message.split("\n")[0], branch, oid, head],
      root,
    );
  } finally {
    await fs.rm(tmp, { recursive: true, force: true, maxRetries: 5 });
  }
}

export function handleReviewRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  dir: string,
  owner: string,
  conversationId?: string,
) {
  void readBody(req, res).then(async (raw) => {
    if (raw === null) return;
    try {
      const body = JSON.parse(raw) as { scope: unknown; paths?: unknown; runId?: unknown };
      if (body?.scope === "turn" && typeof body.runId === "string" && conversationId) {
        const saved = completedReview(conversationId, body.runId);
        if (!saved || saved.after.root !== (await checkoutRoot(dir)))
          throw new ReviewError("This turn snapshot expired. Review all changes instead.");
        json(res, 200, saved.review);
        return;
      }
      if (
        !body ||
        (body.scope !== "staged" && body.scope !== "all") ||
        (body.paths != null && !validPaths(body.paths))
      )
        throw stale();
      json(res, 200, await gitReview(dir, body.scope, body.paths ?? undefined, owner));
    } catch (err) {
      json(res, 409, {
        error:
          err instanceof ReviewError
            ? err.message
            : "Couldn't read this patch. Refresh and try again.",
      });
    }
  });
  return true;
}
