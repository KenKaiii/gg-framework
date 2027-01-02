import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type http from "node:http";
import { createTwoFilesPatch } from "diff";
import type { TurnUndo } from "@kenkaiiii/gg-protocol";
import type { BranchRouteContext } from "./branch-routes.js";
import { completedReview, snapshotChanges } from "./workspace-activity.js";
import { claimCheckout, ReviewError } from "./review-routes.js";
import { managedWorktrees } from "./worktrees.js";
import { runUserGit } from "./git-branches.js";
import { json, readBody } from "./http.js";

const pending = new WeakMap<BranchRouteContext, { runId: string; confirmation: string }>();
const refuse = () =>
  new ReviewError("Undo needs a complete, unchanged snapshot in an idle, unshared GG worktree.");
export async function undoTurn(
  ctx: BranchRouteContext,
  runId: string,
  confirmation?: string,
): Promise<TurnUndo> {
  const id = ctx.conversationId?.();
  const saved = id && completedReview(id, runId);
  if (!saved || saved.turn.omitted || saved.turn.uncertain || !saved.turn.count || ctx.isBusy())
    throw refuse();
  const { before, after, review } = saved;
  const root = after.root;
  const release = claimCheckout(root);
  try {
    const validate = async () => {
      const [now, trees, shared] = await Promise.all([
        snapshotChanges(ctx.gitDir()),
        managedWorktrees(root, ctx.worktreesRoot),
        ctx.sharedWith(root),
      ]);
      const managed = await fs.realpath(ctx.worktreesRoot);
      if (
        !root.startsWith(managed + path.sep) ||
        !trees.some((t) => t.path === root && `refs/heads/${t.branch}` === after.branch) ||
        shared ||
        ctx.isBusy() ||
        ctx.conversationId?.() !== id ||
        !now ||
        now.omitted ||
        now.root !== root ||
        now.head !== after.head ||
        now.branch !== after.branch ||
        now.index !== after.index
      )
        throw refuse();
      for (const file of review.files) {
        const absolute = path.join(root, file.path);
        if (
          !/^[\w./ -]+$/.test(file.path) ||
          file.path.split("/").some((s) => ["..", ".", ".git", ""].includes(s)) ||
          (await fs.realpath(path.dirname(absolute))) !== path.dirname(absolute)
        )
          throw refuse();
        const stat = await fs.lstat(absolute).catch((e) => {
          if (e.code !== "ENOENT") throw refuse();
          return null;
        });
        if (
          stat &&
          (!stat.isFile() || stat.nlink !== 1 || stat.mode & 0o111 || stat.size > 512 * 1024)
        )
          throw refuse();
        if ((stat ? await fs.readFile(absolute, "utf8") : null) !== after.files.get(file.path))
          throw refuse();
      }
    };
    await validate();
    const patch = review.files.map(({ path: name }) => {
      const original = before.files.get(name),
        current = after.files.get(name);
      if (
        original === undefined ||
        current === undefined ||
        (original === null && !current) ||
        (current === null && !original)
      )
        throw refuse();
      return createTwoFilesPatch(
        current === null ? "/dev/null" : `a/${name}`,
        original === null ? "/dev/null" : `b/${name}`,
        current ?? "",
        original ?? "",
        undefined,
        undefined,
        { maxEditLength: 4000, timeout: 75 },
      );
    });
    if (patch.some((p) => !p)) throw refuse();
    const input = patch.join("");
    const apply = (check: boolean) =>
      runUserGit(["apply", "--whitespace=nowarn", ...(check ? ["--check"] : []), "-"], root, {
        input,
      });
    await apply(true);
    if (confirmation === undefined) {
      const key = randomUUID();
      pending.set(ctx, { runId, confirmation: key });
      return { patch: input, confirmation: key };
    }
    const request = pending.get(ctx);
    if (request?.runId !== runId || request.confirmation !== confirmation) throw refuse();
    pending.delete(ctx);
    const recovery = path.join(
      path.dirname(ctx.worktreesRoot),
      "undo",
      `${runId}-${randomUUID()}.json`,
    );
    await fs.mkdir(path.dirname(recovery), { recursive: true, mode: 0o700 });
    await fs.writeFile(
      recovery,
      JSON.stringify({
        root,
        head: after.head,
        branch: after.branch,
        files: review.files.map((file) => ({
          path: file.path,
          content: after.files.get(file.path),
        })),
      }),
      { flag: "wx", mode: 0o600 },
    );
    await validate();
    await apply(false);
    return { recovery };
  } finally {
    release();
  }
}

export function handleUndo(
  ctx: BranchRouteContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
) {
  void readBody(req, res, 2048).then(async (raw) => {
    if (raw === null) return;
    try {
      const body = JSON.parse(raw);
      if (
        typeof body?.runId !== "string" ||
        (body.confirmation != null && typeof body.confirmation !== "string")
      )
        throw refuse();
      json(res, 200, await undoTurn(ctx, body.runId, body.confirmation ?? undefined));
    } catch (e) {
      json(res, 409, {
        error:
          e instanceof ReviewError
            ? e.message
            : "Could not verify or apply the reverse patch. Check the worktree before trying again.",
      });
    }
  });
  return true;
}
