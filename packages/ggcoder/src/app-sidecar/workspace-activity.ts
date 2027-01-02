import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { createTwoFilesPatch } from "diff";
import { environmentSecrets, redactValue } from "@kenkaiiii/gg-ai";
import type { GitReview, TurnReview } from "@kenkaiiii/gg-protocol";
import { checkoutRoot } from "@kenkaiiii/gg-engine/internal/core/shared-checkout-guard.js";
import { runBackgroundGit } from "@kenkaiiii/gg-engine/internal/utils/git.js";

const limit = 512 * 1024;
const missing = "Incomplete snapshot. Large, binary or linked files may be missing.";
const git = (root: string, ...args: string[]) =>
  runBackgroundGit(args, {
    cwd: root,
    globalArgs: ["--literal-pathspecs"],
    timeoutMs: 3000,
    maxBuffer: 8 * 1024 * 1024,
  }).then(({ stdout }) => stdout);
interface Snapshot {
  root: string;
  head: string;
  branch: string;
  index: string;
  files: Map<string, string | null>;
  omitted?: string;
}

export async function snapshotChanges(dir: string): Promise<Snapshot | null> {
  const root = await checkoutRoot(dir);
  if (!root) return null;
  const [head, branch, index, status] = await Promise.all([
    git(root, "rev-parse", "--verify", "HEAD"),
    git(root, "symbolic-ref", "HEAD"),
    git(root, "ls-files", "--stage", "-z"),
    git(root, "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"),
  ]);
  const snap: Snapshot = {
    root,
    head: head.trim(),
    branch: branch.trim(),
    index: createHash("sha256").update(index).digest("hex"),
    files: new Map(),
  };
  let budget = limit;
  const rows = status.split("\0").filter(Boolean);
  if (rows.length > 100) snap.omitted = missing;
  for (const row of rows.slice(0, 100)) {
    const name = row.slice(3);
    const file = path.join(root, name);
    if (!name || /[\r\n\ufffd]/.test(name) || !file.startsWith(root + path.sep)) {
      snap.omitted = missing;
      continue;
    }
    try {
      const stat = await fs.lstat(file);
      if (!stat.isFile() || stat.size > budget || (await fs.realpath(file)) !== file) {
        snap.omitted = missing;
        continue;
      }
      if (stat.mode & 0o111 || stat.nlink !== 1) snap.omitted = missing;
      const text = await fs.readFile(file, "utf8");
      budget -= Buffer.byteLength(text);
      if (budget < 0 || /[\0\ufffd]/.test(text)) {
        snap.omitted = missing;
        continue;
      }
      snap.files.set(name, text);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") snap.files.set(name, null);
      else snap.omitted = missing;
    }
  }
  return snap;
}

async function baseline(s: Snapshot, name: string): Promise<string | null> {
  const entry = await git(s.root, "ls-tree", "-z", s.head, "--", name);
  if (!entry) return null;
  if (!entry.startsWith("100644 blob ")) throw new Error(missing);
  const value = await git(s.root, "show", `${s.head}:${name}`);
  if (Buffer.byteLength(value) > limit || /[\0\ufffd]/.test(value)) throw new Error(missing);
  return value;
}

interface Completed {
  turn: TurnReview;
  review: GitReview;
  before: Snapshot;
  after: Snapshot;
}
const recent = new Map<string, Completed>();
export function completedReview(conversationId: string, runId: string) {
  const entry = recent.get(runId);
  return entry && entry.turn.conversationId === conversationId ? entry : null;
}

export async function finishReview(
  conversationId: string,
  before: Snapshot,
  after: Snapshot,
  isolated: boolean,
): Promise<TurnReview | null> {
  if (!conversationId || before.root !== after.root) return null;
  const turn: TurnReview = {
    conversationId,
    runId: randomUUID(),
    count: 0,
    uncertain: !isolated || before.index !== after.index,
  };
  const review: GitReview = { files: [], selection: { paths: [], fingerprint: "" } };
  let budget = limit;
  if (before.head !== after.head || before.branch !== after.branch)
    turn.omitted = "HEAD or branch changed during this run. The turn cannot be isolated.";
  else {
    turn.omitted = before.omitted ?? after.omitted;
    for (const name of new Set([...before.files.keys(), ...after.files.keys()])) {
      try {
        const original = before.files.has(name)
          ? before.files.get(name)!
          : await baseline(before, name);
        const current = after.files.has(name)
          ? after.files.get(name)!
          : await baseline(after, name);
        if (original === current) continue;
        const patch = createTwoFilesPatch(
          original === null ? "/dev/null" : `a/${name}`,
          current === null ? "/dev/null" : `b/${name}`,
          original ?? "",
          current ?? "",
          undefined,
          undefined,
          { maxEditLength: 4000, timeout: 75 },
        );
        if (!patch || (budget -= Buffer.byteLength(patch)) < 0) {
          turn.omitted = missing;
          break;
        }
        review.files.push({ path: name, patch });
        before.files.set(name, original);
        after.files.set(name, current);
      } catch {
        turn.omitted = missing;
      }
    }
  }
  turn.count = review.files.length;
  if (!turn.count && !turn.omitted) return null;
  const safe = redactValue(review, { secrets: environmentSecrets(process.env) });
  if (JSON.stringify(safe) !== JSON.stringify(review))
    turn.omitted = "Sensitive values were redacted.";
  if (turn.omitted) safe.omitted = turn.omitted;
  recent.set(turn.runId, { turn, review: safe, before, after });
  while (recent.size > 24) recent.delete(recent.keys().next().value!);
  return turn;
}
