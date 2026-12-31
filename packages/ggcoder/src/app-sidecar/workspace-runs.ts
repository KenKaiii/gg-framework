import { runBackgroundGit } from "@kenkaiiii/gg-engine/internal/utils/git.js";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import type http from "node:http";
import path from "node:path";
import type {
  WorkspaceRun,
  WorkspaceRunRequest,
  WorkspaceRunResponse,
  WorkspaceRunSide,
} from "@kenkaiiii/gg-protocol";
import { checkoutRoot } from "@kenkaiiii/gg-engine/internal/core/shared-checkout-guard.js";
import {
  extractProofFile,
  extractToolImagePaths,
  extractToolVideoPaths,
} from "@kenkaiiii/gg-engine/internal/core/session-history.js";
import { mediaKind, proofDir, readProof } from "@kenkaiiii/gg-engine/internal/core/proof-store.js";
import { checkLabel, resolveFixChecks, runFixChecks, type FixCheck } from "./fix-all-checks.js";
import { currentBranch, headCommit } from "./fix-all-git.js";
import { runUserGit, worktreePathFor } from "./git-branches.js";
import { json, readBody } from "./http.js";

const text = (s: unknown): s is string => typeof s === "string" && !!s.trim();
export function parseWorkspaceRun(value: unknown): WorkspaceRunRequest | null {
  if (!value || typeof value !== "object") return null;
  const b = value as Record<string, unknown>;
  const { action, conversationId, prompt, models, runId, side } = b;
  if (!text(conversationId)) return null;
  if (
    action === "start" &&
    b.confirmExtraUsage === true &&
    text(prompt) &&
    prompt.length <= 100_000 &&
    Array.isArray(models) &&
    models.length === 2 &&
    models.every(text) &&
    models[0] !== models[1]
  ) {
    return {
      action,
      conversationId,
      prompt,
      models: [models[0], models[1]],
      confirmExtraUsage: true,
    };
  }
  if (action === "status" && runId === undefined) return { action, conversationId };
  if (!text(runId)) return null;
  if (action === "status" || action === "cancel") return { action, conversationId, runId };
  if (action === "keep" && (side === 0 || side === 1))
    return { action, conversationId, runId, side };
  return null;
}

export async function workspacePatch(cwd: string, head: string) {
  const read = (...args: string[]) =>
    runBackgroundGit(args, { cwd, timeoutMs: 10000, maxBuffer: 8 * 1024 * 1024 }).then(
      ({ stdout }) => stdout,
    );
  const [diff, others] = await Promise.all([
    read("diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--numstat", "-z", head, "--"),
    read("ls-files", "--others", "--exclude-standard", "-z"),
  ]);
  const totals = { files: 0, additions: 0, deletions: 0, binary: 0 };
  for (const row of diff.split("\0").filter(Boolean)) {
    const [plus, minus] = row.split("\t");
    totals.files++;
    if (plus === "-") totals.binary++;
    else {
      totals.additions += Number(plus);
      totals.deletions += Number(minus);
    }
  }
  // Git diff omits untracked files. Never stage them or follow links to count them.
  for (const name of others.split("\0").filter(Boolean)) {
    const file = path.join(cwd, name);
    const stat = await fs.lstat(file);
    totals.files++;
    if (stat.isSymbolicLink()) {
      totals.additions++;
      continue;
    }
    if (!stat.isFile() || stat.size > 32 * 1024 * 1024) throw new Error("Unsupported patch");
    const bytes = await fs.readFile(file);
    if (bytes.subarray(0, 8000).includes(0)) totals.binary++;
    else {
      for (const byte of bytes) if (byte === 10) totals.additions++;
      if (bytes.length && bytes.at(-1) !== 10) totals.additions++;
    }
  }
  return totals;
}

export async function workspaceEvidence(
  side: WorkspaceRunSide,
  results: ReadonlyMap<string, string>,
) {
  const cwd = side.cwd;
  if (!cwd) return;
  const seen = new Set<string>();
  const media = async (file: string) => {
    const kind = mediaKind(file)?.kind;
    if (
      !kind ||
      !path.isAbsolute(file) ||
      seen.has(file) ||
      !(await fs.stat(file).catch(() => null))?.isFile()
    )
      return;
    seen.add(file);
    side.evidence.push({ kind, path: file });
  };
  for (const [line, tool] of results) {
    if (tool === "proof") {
      const file = extractProofFile(line);
      if (!file) continue;
      const id = path.basename(path.dirname(file));
      if (path.resolve(file) !== path.join(proofDir(cwd, id), "proof.json")) continue;
      const proof = await readProof(cwd, id);
      if (!proof || proof.id !== id || proof.sessionPath !== side.sessionPath || !side.sessionPath)
        continue;
      side.evidence.push({ kind: "proof", path: file, id, stage: proof.stage });
      for (const m of proof.evidence) await media(m.path);
    } else if (tool === "browser" || tool === "device" || tool === "generate_image") {
      for (const file of [...extractToolImagePaths(line), ...extractToolVideoPaths(line)])
        await media(file);
    }
  }
}

interface Caller {
  id: string;
  cwd: string;
  current: (conversationId: string) => boolean;
  supported: boolean;
  validate: (model: string) => Promise<boolean>;
}
interface Dependencies {
  worktreesRoot: string;
  launch: (
    side: WorkspaceRunSide,
    cwd: string,
    prompt: string,
    signal: AbortSignal,
  ) => Promise<void>;
}
interface Entry {
  run: WorkspaceRun;
  root: string;
  controller: AbortController;
  active: boolean;
  current: () => boolean;
}
const stale = {
  state: "stale",
  reason: "This comparison no longer belongs to the current conversation or checkout.",
} as const;
const fresh = async (side: WorkspaceRunSide, head: string) =>
  !!side.cwd &&
  (await currentBranch(side.cwd)) === side.branch &&
  (await headCommit(side.cwd)) === head;

export function newSide(model: string, branch: string): WorkspaceRunSide {
  return {
    model,
    branch,
    cwd: null,
    sessionPath: null,
    status: "starting",
    error: null,
    checks: [],
    checkError: null,
    patch: null,
    usage: null,
    evidence: [],
  };
}

async function prepare(root: string, head: string, trees: string, side: WorkspaceRunSide) {
  try {
    const cwd = await worktreePathFor(trees, root, side.branch);
    await runUserGit(["worktree", "add", "-b", side.branch, cwd, head], root);
    side.cwd = cwd;
    if (!(await fresh(side, head))) throw new Error();
  } catch {
    side.status = "failed";
    side.error = "Could not create an isolated worktree at the selected commit.";
  }
}

async function execute(deps: Dependencies, entry: Entry, prompt: string) {
  const {
    run,
    root,
    controller: { signal },
  } = entry;
  const sides = run.sides;
  try {
    await Promise.all(sides.map((side) => prepare(root, run.head, deps.worktreesRoot, side)));
    const pristine = sides.find((side) => side.status === "starting")?.cwd;
    // Resolve once, before either model can change the manifests.
    const commands: FixCheck[] =
      pristine && !signal.aborted ? await resolveFixChecks(pristine).catch(() => []) : [];
    if (!entry.current()) entry.controller.abort();
    if (!signal.aborted) run.status = "running";
    await Promise.all(
      sides.map(async (side) => {
        const { cwd } = side;
        if (!cwd || side.status === "failed") return;
        try {
          if (signal.aborted) return;
          side.checks = commands.map((c) => ({ command: checkLabel(c), status: "pending" }));
          if (!commands.length)
            side.checkError = "No supported checks detected at the pinned commit.";
          if (!(await fresh(side, run.head))) {
            side.status = "stale";
            return;
          }
          if (signal.aborted) return;
          await deps.launch(side, cwd, prompt, signal);
          if (signal.aborted || side.error || side.status === "cancelled") return;
          if (!(await fresh(side, run.head))) {
            side.status = "stale";
            return;
          }
          side.status = "checking";
          for (const [i, command] of commands.entries()) {
            if (signal.aborted) break;
            const row = side.checks[i]!;
            row.status = "running";
            const result = await runFixChecks(cwd, [command], { signal });
            if (result.ok) row.status = "passed";
            else {
              row.status = result.aborted ? "cancelled" : "failed";
              row.failure =
                result.tail || (result.timedOut ? "Timed out" : "Check did not complete");
            }
          }
          if (side.checks.some((c) => c.status === "failed")) side.error = "Project checks failed.";
          side.status = side.error ? "failed" : "completed";
        } catch {
          side.error =
            side.status === "checking"
              ? "Could not run project checks."
              : "Could not launch this model.";
        } finally {
          side.patch = await workspacePatch(cwd, run.head).catch(() => null);
          if (!side.patch) side.error ??= "Patch totals unavailable.";
          if (signal.aborted) {
            side.status = "cancelled";
            for (const check of side.checks)
              if (check.status === "running" || check.status === "pending")
                check.status = "cancelled";
          } else if (side.error) side.status = "failed";
        }
      }),
    );
    const done = sides.filter((s) => s.status === "completed").length;
    run.status =
      signal.aborted || sides.every((s) => s.status === "cancelled")
        ? "cancelled"
        : done === 2
          ? "completed"
          : done
            ? "partial"
            : sides.some((s) => s.status === "stale")
              ? "stale"
              : "failed";
  } finally {
    entry.active = false;
  }
}

export function createWorkspaceRuns(deps: Dependencies) {
  const entries = new Map<string, Entry>();
  const starting = new Set<string>();
  async function request(caller: Caller, body: WorkspaceRunRequest): Promise<WorkspaceRunResponse> {
    const { conversationId } = body;
    const key = JSON.stringify([caller.id, conversationId]);
    if (!caller.current(conversationId)) return stale;
    if (!caller.supported)
      return { state: "unsupported", reason: "Compare requires a Code project window." };
    const entry = entries.get(key);
    if (body.action === "start") {
      if (starting.has(key) || entry?.active) throw new Error("A comparison is already running.");
      starting.add(key);
      try {
        const root = await checkoutRoot(caller.cwd);
        const head = root && (await headCommit(root));
        if (!root || !head)
          return { state: "unsupported", reason: "Compare needs a Git checkout with a commit." };
        const relative = path.relative(root, deps.worktreesRoot);
        if (
          !relative ||
          !(relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
        ) {
          return {
            state: "unsupported",
            reason: "The GG worktrees folder must be outside this checkout.",
          };
        }
        const valid = await Promise.all(body.models.map(caller.validate));
        if (!valid.every(Boolean))
          return {
            state: "unsupported",
            reason: "Choose two available models without a separate paid-mode confirmation.",
          };
        if ((await headCommit(root)) !== head || !caller.current(conversationId)) return stale;
        const runId = randomUUID();
        const run: WorkspaceRun = {
          runId,
          conversationId,
          head,
          status: "starting",
          sides: [
            newSide(body.models[0], `gg/compare-${runId}-a`),
            newSide(body.models[1], `gg/compare-${runId}-b`),
          ],
        };
        const next = {
          run,
          root,
          active: true,
          controller: new AbortController(),
          current: () => caller.current(conversationId),
        };
        entries.set(key, next);
        void execute(deps, next, body.prompt).catch(() => {
          run.status = "failed";
        });
        return { state: "run", run };
      } finally {
        starting.delete(key);
      }
    }
    if (!entry)
      return body.action === "status" && !body.runId
        ? { state: "idle", reason: "No comparison yet." }
        : stale;
    const { run, root } = entry;
    if (body.runId && body.runId !== run.runId) return stale;
    if (body.action === "cancel" && entry.active) {
      run.status = "cancelling";
      entry.controller.abort();
    }
    if (body.action === "keep" && entry.active) return stale;
    if (!entry.active) {
      if ((await headCommit(root)) !== run.head) return stale;
      for (const side of run.sides)
        if (side.cwd && !(await fresh(side, run.head))) side.status = "stale";
      if (run.sides.some((side) => side.status === "stale")) run.status = "stale";
      if (body.action === "keep") {
        const side = run.sides[body.side];
        if (
          !side.sessionPath ||
          !side.cwd ||
          side.status === "stale" ||
          !(await fs.stat(side.sessionPath).catch(() => null))?.isFile()
        )
          return stale;
      }
      if (!caller.current(conversationId) || entries.get(key) !== entry) return stale;
    }
    return { state: "run", run };
  }
  return {
    request,
    forget(id: string) {
      for (const [key, entry] of entries)
        if (key === JSON.stringify([id, entry.run.conversationId])) {
          entry.controller.abort();
          entries.delete(key);
        }
    },
    handle(caller: Caller, req: http.IncomingMessage, res: http.ServerResponse) {
      void readBody(req, res).then(async (raw) => {
        if (raw === null) return;
        let body;
        try {
          body = parseWorkspaceRun(JSON.parse(raw));
        } catch {
          body = null;
        }
        if (!body)
          return json(res, 400, {
            error: "Invalid comparison. Confirm extra usage and choose two distinct models.",
          });
        try {
          json(res, 200, await request(caller, body));
        } catch {
          json(res, 409, {
            error:
              "Cannot start this comparison. Check model availability and any active comparison.",
          });
        }
      });
    },
  };
}
