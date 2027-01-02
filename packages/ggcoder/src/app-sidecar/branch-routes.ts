import { handleMergeImpact } from "./merge-impact.js";
import { handleUndo } from "./turn-undo.js";
import { claimCheckout, handleReviewRoute, ReviewError, selectionOf } from "./review-routes.js";
import type http from "node:http";
import type { CheckoutRecord } from "@kenkaiiii/gg-engine/internal/core/checkout-record.js";
import { log } from "@kenkaiiii/gg-core";
import type {
  GitCommitMessage,
  GitShipActionKind,
  GitShipResponse,
  GitShipStatus,
  ProofSummary,
} from "@kenkaiiii/gg-protocol";
import { checkoutRoot } from "@kenkaiiii/gg-engine/internal/core/shared-checkout-guard.js";
import {
  BranchSwitchError,
  listBranches,
  switchBranch,
  worktreeMoveNote,
  type BranchRow,
} from "./git-branches.js";
import {
  GitShipError,
  branchNameFor,
  changeCount,
  defaultBranchOf,
  partialShipNote,
  readShipState,
  resolveShipAction,
  ship,
  shipDiffForMessage,
  shipNote,
} from "./git-ship.js";
import { json, readBody } from "./http.js";
import { isPrUrl, readPrStatus } from "./pr-card.js";
import {
  WorktreeRemoveError,
  listWorktrees,
  removeWorktree,
  resolveSetupCommand,
} from "./worktrees.js";

/** What the branch routes need from their window session. */
export interface BranchRouteContext {
  conversationId?: () => string;
  /** The folder this window reads git state from. */
  gitDir: () => string;
  /** The project's latest Proof for new pull requests (opt-in per project). */
  proofPr?: {
    status: () => Promise<{ publish: boolean; latest: ProofSummary | null }>;
    setPublish: (enabled: boolean) => Promise<void>;
    section: (dir: string) => Promise<string | null>;
  };
  /** A run, worker or autopilot turn is in progress. */
  isBusy: () => boolean;
  /** Goal windows cannot move into a worktree: their folder is the goal's. */
  canMove: () => boolean;
  /** This window's conversation file, so a moved window resumes it. */
  sessionPath: () => string | null;
  /** Who else uses the checkout rooted at `root`, or null. */
  sharedWith: (root: string) => Promise<string | null>;
  worktreesRoot: string;
  /** The branch changed in place: update the footer and tell the agent. */
  onSwitched: (branch: string, previous: string | null) => void;
  /** Tell the agent, once it resumes in `sessionPath`, where it moved. */
  queueMoveNote: (sessionPath: string, note: string) => void;
  /** Remember the conversation's branch so resuming it reopens that branch. */
  recordCheckout: (record: CheckoutRecord) => Promise<void>;
  /** A worktree was just made: run its setup once a window opens in it. */
  queueSetup: (worktreePath: string) => Promise<void>;
  /** How many windows (this one included) work in the checkout rooted at `root`. */
  windowsIn: (root: string) => Promise<number>;
  /** Whether another window on the checkout rooted at `root` is working. */
  othersBusyIn: (root: string) => Promise<boolean>;
  /** Wait briefly for a worktree's setup to exit; true while it still runs. */
  setupRunningIn: (worktreePath: string) => Promise<boolean>;
  /** A commit message for `diff`, on the window's active model. */
  writeCommitMessage: (diff: string) => Promise<{ subject: string; body: string }>;
  /** The user committed, pushed or pulled from the Git panel: tell the agent. */
  onShipped: (note: string) => void;
  /** The Git panel opened a pull request: give it a card. */
  onPrOpened: (url: string) => void;
}

export interface BranchesResponse {
  current: string | null;
  branches: BranchRow[];
  /** Other windows using this checkout; picking a branch then opens a worktree. */
  sharedWith: string | null;
  /** Why switching is unavailable right now, or null. */
  locked: string | null;
  /** The command a new worktree runs first, or null. */
  setup: string | null;
}

const BUSY = "Switching branches waits until the agent finishes.";

const SHIP_BUSY = "Committing and pushing waits until the agent finishes.";
const SHIP_KINDS: ReadonlySet<string> = new Set<GitShipActionKind>([
  "commit",
  "commit_push",
  "commit_push_pr",
  "push",
  "push_pr",
  "pull",
]);

function fallbackMessage(changes: number): GitCommitMessage {
  return {
    subject: `Update ${changes} ${changes === 1 ? "file" : "files"}`,
    body: "",
    generated: false,
  };
}

function lockReason(ctx: BranchRouteContext, shared: string | null): string | null {
  if (ctx.isBusy()) return BUSY;
  if (shared && !ctx.canMove()) {
    return `This folder is shared with ${shared}. Switch branches from a project window instead.`;
  }
  return null;
}

export function handleBranchRoutes(
  ctx: BranchRouteContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: string,
  method: string,
): boolean {
  const owner = ctx.sessionPath() ?? "";
  if (method === "POST" && url === "/git/merge-impact")
    return handleMergeImpact(req, res, ctx.gitDir(), owner);
  if (method === "POST" && url === "/git/undo") return handleUndo(ctx, req, res);
  if (method === "POST" && url === "/git/review")
    return handleReviewRoute(req, res, ctx.gitDir(), owner, ctx.conversationId?.());
  // A PR card's live title and state. Only GitHub PR links reach `gh`.
  if (method === "GET" && url.startsWith("/pr-status?")) {
    const target = new URLSearchParams(url.slice("/pr-status?".length)).get("url") ?? "";
    if (!isPrUrl(target)) {
      json(res, 400, { error: "Not a GitHub pull request link." });
      return true;
    }
    void readPrStatus(target, ctx.gitDir()).then(
      (status) => json(res, 200, status),
      (error: unknown) => {
        log("WARN", "app-sidecar", "pr status failed", { error: String(error) });
        json(res, 502, { error: "Couldn't read that pull request from GitHub." });
      },
    );
    return true;
  }

  if (method === "GET" && url === "/git/branches") {
    void (async () => {
      try {
        const dir = ctx.gitDir();
        const root = await checkoutRoot(dir);
        const shared = root ? await ctx.sharedWith(root) : null;
        const list = await listBranches(dir, undefined, await defaultBranchOf(dir));
        const setup = root ? await resolveSetupCommand(root) : null;
        const body: BranchesResponse = {
          ...list,
          sharedWith: shared,
          locked: lockReason(ctx, shared),
          setup: setup?.command ?? null,
        };
        json(res, 200, body);
      } catch (error) {
        log("WARN", "app-sidecar", "branch list failed", { error: String(error) });
        json(res, 500, { error: "Couldn't read this project's branches." });
      }
    })();
    return true;
  }

  if (method === "POST" && url === "/git/branch") {
    void (async () => {
      const raw = await readBody(req, res);
      if (raw === null) return;
      let release: (() => void) | undefined;
      let body: { branch?: unknown; create?: unknown; placement?: unknown } = {};
      try {
        body = raw ? (JSON.parse(raw) as typeof body) : {};
      } catch {
        /* handled below */
      }
      if (typeof body.branch !== "string" || !body.branch.trim()) {
        json(res, 400, { error: "Pick a branch." });
        return;
      }
      try {
        const dir = ctx.gitDir();
        const root = await checkoutRoot(dir);
        if (!root) {
          json(res, 400, { error: "This folder isn't a git repository." });
          return;
        }
        release = claimCheckout(root);
        const shared = await ctx.sharedWith(root);
        const locked = lockReason(ctx, shared);
        if (locked) {
          json(res, 409, { error: locked });
          return;
        }
        // Don't silently change the placement the user just reviewed.
        if (body.placement === "clean" && (shared || (await changeCount(dir)) > 0)) {
          json(res, 409, {
            error: "This folder is now shared or has edits. Reopen Branches to review the switch.",
          });
          return;
        }
        if ((body.placement === "separate" || body.placement === "existing") && !ctx.canMove()) {
          json(res, 409, { error: "Open a worktree from a project window instead." });
          return;
        }
        // Switching a shared folder moves the other windows too: never under
        // an agent that is working there (its files would change mid-run).
        if (shared && body.placement === "here" && (await ctx.othersBusyIn(root))) {
          json(res, 409, {
            error:
              "Another window's agent is working in this folder. Wait for it to finish, or open the branch in its own worktree.",
          });
          return;
        }
        const outcome = await switchBranch({
          dir,
          branch: body.branch,
          create: body.create === true,
          // Shared folder: its own worktree unless the user chose to move them all.
          isolate: body.placement === "separate" || (shared !== null && body.placement !== "here"),
          expectedWorktree:
            body.placement === "existing"
              ? true
              : body.placement === "clean" || body.placement === "separate"
                ? false
                : undefined,
          worktreesRoot: ctx.worktreesRoot,
        });
        if (outcome.kind === "moved") {
          if (!ctx.canMove()) {
            json(res, 409, {
              error: `“${outcome.branch}” is open in ${outcome.path}. Open that folder in a project window.`,
            });
            return;
          }
          await ctx.recordCheckout({ branch: outcome.branch, cwd: outcome.path });
          if (outcome.created) await ctx.queueSetup(outcome.path);
          const sessionPath = ctx.sessionPath();
          if (sessionPath) ctx.queueMoveNote(sessionPath, worktreeMoveNote(root, outcome));
          log("INFO", "app-sidecar", "window moving to a worktree", {
            branch: outcome.branch,
            path: outcome.path,
            created: String(outcome.created),
          });
          json(res, 200, {
            kind: "moved",
            branch: outcome.branch,
            path: outcome.path,
            sessionPath,
          });
          return;
        }
        if (outcome.kind === "switched") {
          await ctx.recordCheckout({ branch: outcome.branch, cwd: root });
          ctx.onSwitched(outcome.branch, outcome.previous);
        }
        json(res, 200, { kind: outcome.kind, branch: outcome.branch });
      } catch (error) {
        if (error instanceof ReviewError) return json(res, 409, { error: error.message });
        if (error instanceof BranchSwitchError) {
          json(res, 409, { error: error.message });
          return;
        }
        log("WARN", "app-sidecar", "branch switch failed", { error: String(error) });
        json(res, 500, { error: "Couldn't switch branches." });
      } finally {
        release?.();
      }
    })();
    return true;
  }
  if (method === "GET" && url === "/git/ship") {
    void (async () => {
      try {
        const state = await readShipState(ctx.gitDir());
        const body: GitShipStatus = {
          state,
          action: resolveShipAction(state),
          locked: ctx.isBusy() ? SHIP_BUSY : null,
          ...(ctx.proofPr ? { proof: await ctx.proofPr.status().catch(() => undefined) } : {}),
        };
        json(res, 200, body);
      } catch (error) {
        log("WARN", "app-sidecar", "ship state failed", { error: String(error) });
        json(res, 500, { error: "Couldn't read this project's git status." });
      }
    })();
    return true;
  }

  if (method === "POST" && url === "/git/ship/proof" && ctx.proofPr) {
    const proofPr = ctx.proofPr;
    void (async () => {
      const raw = await readBody(req, res);
      if (raw === null) return;
      let enabled: unknown;
      try {
        enabled = (JSON.parse(raw) as { enabled?: unknown }).enabled;
      } catch {
        enabled = undefined;
      }
      if (typeof enabled !== "boolean") {
        json(res, 400, { error: "enabled must be a boolean" });
        return;
      }
      await proofPr.setPublish(enabled);
      json(res, 200, await proofPr.status());
    })().catch((error: unknown) => json(res, 500, { error: String(error) }));
    return true;
  }

  if (method === "POST" && url === "/git/ship/message") {
    void (async () => {
      const dir = ctx.gitDir();
      const raw = await readBody(req, res);
      if (raw === null) return;
      let changes: number;
      let diff: string;
      try {
        const selection = selectionOf(JSON.parse(raw)?.selection);
        const root = await checkoutRoot(dir);
        if (!root || ctx.isBusy() || (await ctx.othersBusyIn(root)))
          throw new ReviewError(SHIP_BUSY);
        changes = selection.paths.length;
        diff = await shipDiffForMessage(dir, selection, owner);
      } catch {
        json(res, 409, { error: "Checkout busy or changes no longer match. Reopen Commit." });
        return;
      }
      try {
        const written = diff ? await ctx.writeCommitMessage(diff) : null;
        const body: GitCommitMessage = written
          ? { ...written, generated: true }
          : fallbackMessage(changes);
        json(res, 200, body);
      } catch (error) {
        // The modal still works: the user edits the plain fallback.
        log("WARN", "app-sidecar", "commit message failed", { error: String(error) });
        json(res, 200, fallbackMessage(changes));
      }
    })();
    return true;
  }

  if (method === "POST" && url === "/git/ship") {
    void (async () => {
      const raw = await readBody(req, res);
      if (raw === null) return;
      let release: (() => void) | undefined;
      let body: {
        kind?: unknown;
        message?: unknown;
        newBranch?: unknown;
        selection?: unknown;
        expected?: { branch?: unknown; target?: unknown; upstream?: unknown };
      } = {};
      try {
        body = raw ? (JSON.parse(raw) as typeof body) : {};
      } catch {
        /* handled below */
      }
      if (typeof body.kind !== "string" || !SHIP_KINDS.has(body.kind)) {
        json(res, 400, { error: "Nothing to ship." });
        return;
      }
      const message = typeof body.message === "string" ? body.message.trim() : "";
      const newBranch = body.newBranch === true;
      const dir = ctx.gitDir();
      let created: string | null = null;
      let previous: string | null = null;
      try {
        if (ctx.isBusy()) {
          json(res, 409, { error: SHIP_BUSY });
          return;
        }
        const root = await checkoutRoot(dir);
        if (!root) {
          json(res, 400, { error: "This folder isn't a git repository." });
          return;
        }
        release = claimCheckout(root);
        if (await ctx.othersBusyIn(root)) {
          json(res, 409, {
            error: "Another window's agent is working in this folder. Wait for it to finish.",
          });
          return;
        }
        const state = await readShipState(dir);
        const action = resolveShipAction(state);
        if (
          action.kind !== body.kind ||
          state.branch !== body.expected?.branch ||
          action.target !== body.expected?.target ||
          state.upstream !== body.expected?.upstream
        ) {
          json(res, 409, { error: "The project changed since this opened. Check it again." });
          return;
        }
        if (newBranch) {
          if (!action.canBranch) {
            json(res, 409, { error: "A pull request can't be opened from here." });
            return;
          }
          const shared = await ctx.sharedWith(root);
          if (shared) {
            json(res, 409, {
              error: `This folder is shared with ${shared}, so it can't switch to a new branch. Push to ${state.branch ?? "the branch"}, or pick a branch in Branches first.`,
            });
            return;
          }
          const { branches } = await listBranches(dir, null);
          created = branchNameFor(
            message.split("\n")[0] ?? "",
            new Set(branches.map((b) => b.name)),
          );
          previous = state.branch;
        }
        const selection = action.kind.startsWith("commit")
          ? selectionOf(body.selection)
          : undefined;
        const result = await ship({
          owner,
          selection,
          available: async () =>
            !ctx.isBusy() &&
            (ctx.sessionPath() ?? "") === owner &&
            ctx.gitDir() === dir &&
            !(await ctx.othersBusyIn(root)),
          dir,
          state,
          kind: action.kind,
          message,
          newBranch: created,
          worktreesRoot: ctx.worktreesRoot,
          ...(ctx.proofPr ? { proofSection: () => ctx.proofPr!.section(dir) } : {}),
        });
        if (result.createdBranch) {
          await ctx.recordCheckout({ branch: result.createdBranch, cwd: root });
          ctx.onSwitched(result.createdBranch, previous);
        }
        ctx.onShipped(shipNote(result, message, !!selection?.worktree));
        if (result.pr) ctx.onPrOpened(result.pr.url);
        log("INFO", "app-sidecar", "shipped from the Git panel", {
          kind: result.kind,
          pushed: String(result.pushed),
        });
        const ok: GitShipResponse = { ok: true, result };
        json(res, 200, ok);
      } catch (error) {
        if (error instanceof ReviewError) return json(res, 409, { error: error.message });
        if (error instanceof GitShipError) {
          if (created && error.stage !== "branch") ctx.onSwitched(created, previous);
          if (error.done.length > 0) ctx.onShipped(partialShipNote(error));
          const failed: GitShipResponse = { ok: false, error: error.message, detail: error.detail };
          json(res, 200, failed);
          return;
        }
        log("WARN", "app-sidecar", "ship failed", { error: String(error) });
        json(res, 500, { error: "Couldn't commit or push." });
      } finally {
        release?.();
      }
    })();
    return true;
  }

  if (method === "GET" && url.startsWith("/git/worktrees")) {
    void (async () => {
      const target = new URL(url, "http://local").searchParams.get("cwd") || ctx.gitDir();
      try {
        const list = await listWorktrees(target, ctx.worktreesRoot);
        json(res, 200, list ?? { mainPath: null, mainBranch: null, worktrees: [] });
      } catch (error) {
        log("WARN", "app-sidecar", "worktree list failed", { error: String(error) });
        json(res, 500, { error: "Couldn't list this project's worktrees." });
      }
    })();
    return true;
  }

  if (method === "POST" && url === "/git/worktrees/remove") {
    void (async () => {
      const raw = await readBody(req, res);
      if (raw === null) return;
      let body: { cwd?: unknown; path?: unknown; force?: unknown } = {};
      try {
        body = raw ? (JSON.parse(raw) as typeof body) : {};
      } catch {
        /* handled below */
      }
      if (typeof body.path !== "string" || !body.path) {
        json(res, 400, { error: "Pick a worktree." });
        return;
      }
      try {
        const root = await checkoutRoot(body.path);
        const openWindows = root ? await ctx.windowsIn(root) : 0;
        await removeWorktree({
          dir: typeof body.cwd === "string" && body.cwd ? body.cwd : ctx.gitDir(),
          target: body.path,
          managedRoot: ctx.worktreesRoot,
          force: body.force === true,
          openWindows,
          // Its window is closed, but a setup it started may still be stopping.
          setupRunning: openWindows === 0 && (await ctx.setupRunningIn(body.path)),
        });
        log("INFO", "app-sidecar", "worktree removed", { path: body.path });
        json(res, 200, { ok: true });
      } catch (error) {
        if (error instanceof WorktreeRemoveError) {
          json(res, 409, {
            error: error.message,
            dirty: error.dirty,
            unreferenced: error.unreferenced,
          });
          return;
        }
        log("WARN", "app-sidecar", "worktree remove failed", { error: String(error) });
        json(res, 500, { error: "Couldn't remove that worktree." });
      }
    })();
    return true;
  }
  return false;
}
