import type { GitSelection } from "@kenkaiiii/gg-protocol";
import { checkedReview, commitReviewed, selectionOf } from "./review-routes.js";
import { execFile } from "node:child_process";
import type {
  GitShipAction,
  GitShipActionKind,
  GitShipResult,
  GitShipState,
} from "@kenkaiiii/gg-protocol";
import { runBackgroundGit } from "@kenkaiiii/gg-engine/internal/utils/git.js";
import { getGitHubRepoSlug } from "@kenkaiiii/gg-engine/internal/utils/github.js";
import { BranchSwitchError, UserGitError, runUserGit, switchBranch } from "./git-branches.js";

/**
 * The Git panel's ship button: read where the repo stands, pick the one next
 * step (commit, push, open a PR, pull), and run it as the user's own git, so
 * their hooks run. Never `--force`, never `--no-verify`.
 */

const READ_TIMEOUT_MS = 5_000;
const GH_TIMEOUT_MS = 30_000;
/** How much diff text the commit-message writer sees. */
export const MESSAGE_DIFF_LIMIT = 40_000;
/** Pushes and pulls fail instead of waiting on a password prompt nobody sees. */
const NO_PROMPT = { GIT_TERMINAL_PROMPT: "0" };

export type ShipStage = "branch" | "commit" | "push" | "pr" | "pull";

/** A ship step git (or gh) refused. `done` lists what already happened. */
export class GitShipError extends Error {
  override name = "GitShipError";
  constructor(
    readonly stage: ShipStage,
    readonly detail: string,
    readonly done: readonly string[],
  ) {
    super(
      `${done.length > 0 ? `${capitalize(done.join(", "))}, but the ` : "The "}${STAGE_WORD[stage]} failed.`,
    );
  }
}

const STAGE_WORD: Readonly<Record<ShipStage, string>> = {
  branch: "new branch",
  commit: "commit",
  push: "push",
  pr: "pull request",
  pull: "pull",
};

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Runs `gh` in `cwd`; rejects with its last lines. Injectable for tests. */
export type GhRunner = (args: readonly string[], cwd: string) => Promise<string>;

export const runGh: GhRunner = (args, cwd) =>
  new Promise((resolve, reject) => {
    execFile(
      "gh",
      [...args],
      {
        cwd,
        timeout: GH_TIMEOUT_MS,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
        env: { ...process.env, GH_PROMPT_DISABLED: "1", NO_COLOR: "1" },
      },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout);
        const detail = (stderr || stdout || error.message).trim().split("\n").slice(-6).join("\n");
        reject(new Error(detail || "gh failed"));
      },
    );
  });

async function read(dir: string, args: readonly string[]): Promise<string | null> {
  try {
    const { stdout } = await runBackgroundGit(args, { cwd: dir, timeoutMs: READ_TIMEOUT_MS });
    return stdout.trim();
  } catch {
    return null;
  }
}

export async function defaultBranchOf(dir: string): Promise<string | null> {
  const head = await read(dir, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]);
  if (head?.startsWith("origin/")) return head.slice("origin/".length);
  for (const name of ["main", "master"]) {
    if ((await read(dir, ["rev-parse", "--verify", "--quiet", `refs/heads/${name}`])) !== null) {
      return name;
    }
    if (
      (await read(dir, ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${name}`])) !==
      null
    ) {
      return name;
    }
  }
  return null;
}

const prView = (value: unknown) => {
  if (typeof value !== "object" || value === null) return null;
  const { number, url, state, headRefName, baseRefName, headRefOid, isCrossRepository } =
    value as Record<string, unknown>;
  if (typeof number !== "number" || typeof url !== "string" || typeof state !== "string") {
    return null;
  }
  return /^https:\/\/github\.com\//.test(url)
    ? { number, url, state, headRefName, baseRefName, headRefOid, isCrossRepository }
    : null;
};

/** Read open and merged PRs together: `gh pr view <branch>` can miss closed PRs. */
async function readGitHub(
  dir: string,
  branch: string | null,
  defaultBranch: string | null,
  gh: GhRunner,
): Promise<Pick<GitShipState, "gh" | "pr" | "mergedPr">> {
  const slug = await getGitHubRepoSlug(dir);
  if (!slug) return { gh: false, pr: null };
  if (!branch || branch === defaultBranch) {
    try {
      await gh(["auth", "status", "--hostname", "github.com"], dir);
      return { gh: true, pr: null };
    } catch {
      return { gh: false, pr: null };
    }
  }
  try {
    const out = await gh(
      [
        "pr",
        "list",
        "--head",
        branch,
        "--state",
        "all",
        "--repo",
        slug,
        "--json",
        "number,url,state,headRefName,baseRefName,headRefOid,isCrossRepository",
      ],
      dir,
    );
    const rows: unknown = JSON.parse(out);
    if (!Array.isArray(rows)) return { gh: false, pr: null };
    const matches = rows
      .map(prView)
      .filter((pr) => pr && pr.headRefName === branch && pr.isCrossRepository === false);
    const open = matches.find((pr) => pr?.state === "OPEN");
    if (open) return { gh: true, pr: { number: open.number, url: open.url } };
    // A reused branch name alone doesn't mean the current work has shipped.
    const latest = matches[0];
    if (
      latest?.state === "MERGED" &&
      defaultBranch &&
      latest.baseRefName === defaultBranch &&
      typeof latest.headRefOid === "string" &&
      latest.headRefOid &&
      latest.headRefOid === (await read(dir, ["rev-parse", "--verify", "HEAD"])) &&
      (await read(dir, ["rev-parse", "--verify", "--quiet", `refs/heads/${defaultBranch}`]))
    ) {
      return { gh: true, pr: null, mergedPr: latest.number };
    }
    return { gh: true, pr: null };
  } catch {
    return { gh: false, pr: null };
  }
}

/** Everything the ship button decides from. Throws when `dir` isn't a repo. */
/** Files `add -A` would stage. Throws when `dir` isn't a repo. */
export async function changeCount(dir: string): Promise<number> {
  const status = await runBackgroundGit(["status", "--porcelain=v1", "--untracked-files=all"], {
    cwd: dir,
    timeoutMs: READ_TIMEOUT_MS,
  });
  return status.stdout.split("\n").filter((line) => line.length > 3).length;
}

export async function readShipState(dir: string, gh: GhRunner = runGh): Promise<GitShipState> {
  const changes = await changeCount(dir);
  const [stats, branchOut, remotes, defaultBranch] = await Promise.all([
    changes ? read(dir, ["diff", "--no-ext-diff", "--numstat", "HEAD"]) : null,
    read(dir, ["symbolic-ref", "--quiet", "--short", "HEAD"]),
    read(dir, ["remote"]),
    defaultBranchOf(dir),
  ]);
  const branch = branchOut || null;
  const hasRemote = (remotes ?? "").split("\n").some((r) => r.trim() === "origin");
  let upstream: string | null = null;
  let ahead = 0;
  let behind = 0;
  if (branch && hasRemote) {
    upstream = await read(dir, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
    if (upstream) {
      const counts = await read(dir, ["rev-list", "--left-right", "--count", "@{u}...HEAD"]);
      const [b = "0", a = "0"] = (counts ?? "").split(/\s+/);
      behind = Number.parseInt(b, 10) || 0;
      ahead = Number.parseInt(a, 10) || 0;
    } else {
      // No upstream yet: whatever origin doesn't have is unpushed.
      const count = await read(dir, ["rev-list", "--count", "HEAD", "--not", "--remotes=origin"]);
      ahead = Number.parseInt(count ?? "0", 10) || 0;
    }
  }
  const github = hasRemote
    ? await readGitHub(dir, branch, defaultBranch, gh)
    : { gh: false, pr: null };
  const lines = { added: 0, removed: 0 };
  for (const match of (stats ?? "").matchAll(/^(\d+)\t(\d+)\t/gm)) {
    lines.added += Number(match[1]);
    lines.removed += Number(match[2]);
  }
  return {
    branch,
    defaultBranch,
    hasRemote,
    upstream,
    ahead,
    behind,
    changes,
    ...github,
    ...(lines.added || lines.removed ? { lines } : {}),
  };
}

/** The ship button's one action for `state` (see the table in the plan). */
export function resolveShipAction(state: GitShipState): GitShipAction {
  const { branch, changes, ahead, behind } = state;
  const act = (
    kind: GitShipActionKind,
    label: string,
    target: string | null,
    reason: string | null = null,
    canBranch = false,
  ): GitShipAction => ({ kind, label, target, reason, canBranch });

  if (!branch) {
    return act(
      "blocked",
      "Can't ship",
      null,
      "This checkout isn't on a branch (detached HEAD). Pick a branch first.",
    );
  }
  if (!state.hasRemote) {
    if (changes > 0) return act("commit", `Commit to ${branch}`, branch);
    // A local-only repo with nothing to commit is simply clean.
    return act("none", "Up to date", null, "Nothing to commit. This project has no remote.");
  }
  const remoteBranch = state.upstream ?? `origin/${branch}`;
  if (ahead > 0 && behind > 0) {
    return act(
      "blocked",
      "Can't push",
      remoteBranch,
      `${branch} and ${remoteBranch} have both moved on (${plural(ahead, "commit", "commits")} here, ${plural(behind, "commit", "commits")} there). They need merging or rebasing first.`,
    );
  }
  if (behind > 0) return act("pull", `Pull from ${remoteBranch}`, remoteBranch);
  const onDefault = branch === state.defaultBranch;
  const openPr = state.gh && !onDefault && state.pr === null;
  if (changes > 0) {
    if (onDefault) {
      return act("commit_push", `Commit & push to ${branch}`, branch, null, state.gh);
    }
    return openPr
      ? act("commit_push_pr", `Commit & push to ${branch}, open PR`, branch)
      : act("commit_push", `Commit & push to ${branch}`, branch);
  }
  if (ahead > 0) {
    return openPr
      ? act("push_pr", `Push to ${branch}, open PR`, branch)
      : act("push", `Push to ${branch}`, remoteBranch);
  }
  return act("none", "Up to date", null, "Nothing to commit or push.");
}

export async function shipDiffForMessage(
  dir: string,
  selection: GitSelection,
  owner = "",
): Promise<string> {
  const review = await checkedReview(dir, owner, selection);
  const diff =
    review.commitPatch === null
      ? `Changed files (diff too large):\n${selection.paths.join("\n")}`
      : (review.commitPatch ?? review.files.map((f) => f.patch).join("\n"));
  return diff.length > MESSAGE_DIFF_LIMIT
    ? diff.slice(0, MESSAGE_DIFF_LIMIT) + "\n[diff truncated]"
    : diff;
}

/** "gg/fix-login-redirect" from a commit subject, unique among `taken`. */
export function branchNameFor(subject: string, taken: ReadonlySet<string>): string {
  const slug =
    subject
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40)
      .replace(/-+$/, "") || "changes";
  const base = `gg/${slug}`;
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base}-${n}`;
  return name;
}

export interface ShipRequest {
  selection?: GitSelection;
  owner?: string;
  available?: () => Promise<boolean>;
  dir: string;
  state: GitShipState;
  kind: GitShipActionKind;
  /** The full commit message (subject, blank line, body); commit kinds only. */
  message: string;
  /** Create this branch first and open a PR from it ("Open a PR instead"). */
  newBranch?: string | null;
  worktreesRoot: string;
  gh?: GhRunner;
  /** The Proof section for a new PR's body, or null for none. Never fails the ship. */
  proofSection?: () => Promise<string | null>;
}

const COMMITS: ReadonlySet<GitShipActionKind> = new Set([
  "commit",
  "commit_push",
  "commit_push_pr",
]);
const PUSHES: ReadonlySet<GitShipActionKind> = new Set([
  "commit_push",
  "commit_push_pr",
  "push",
  "push_pr",
]);
const PRS: ReadonlySet<GitShipActionKind> = new Set(["commit_push_pr", "push_pr"]);

function splitMessage(message: string): { subject: string; body: string } {
  const [subject = "", ...rest] = message.trim().split("\n");
  return { subject: subject.trim(), body: rest.join("\n").trim() };
}

/** Run the ship action. Throws `GitShipError` with git's own words when a step fails. */
export async function ship(req: ShipRequest): Promise<GitShipResult> {
  const gh = req.gh ?? runGh;
  const done: string[] = [];
  let kind = req.kind;
  let branch = req.state.branch;
  let upstream = req.state.upstream;
  let createdBranch: string | null = null;
  const message = req.message.trim();

  const step = async <T>(stage: ShipStage, run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      const detail =
        error instanceof UserGitError || error instanceof BranchSwitchError
          ? error.message
          : error instanceof Error
            ? error.message
            : String(error);
      throw new GitShipError(stage, detail, done);
    }
  };

  if (kind === "blocked" || kind === "none") {
    throw new GitShipError(kind === "none" ? "commit" : "push", "Nothing to ship.", done);
  }
  if (COMMITS.has(kind) && !message) {
    throw new GitShipError("commit", "Write a commit message first.", done);
  }

  if (kind === "pull") {
    await step("pull", () => runUserGit(["pull", "--ff-only"], req.dir, { env: NO_PROMPT }));
    return { kind, branch, commit: null, pushed: false, pulled: true, pr: null, createdBranch };
  }

  const owner = req.owner ?? "";
  const available = req.available ?? (async () => true);
  const review = COMMITS.has(kind)
    ? await checkedReview(req.dir, owner, selectionOf(req.selection))
    : null;
  if (!(await available()) || (req.newBranch && !review))
    throw new GitShipError("commit", "Git is busy or the selection changed.", done);

  if (req.newBranch) {
    const name = req.newBranch;
    await step("branch", () =>
      switchBranch({
        dir: req.dir,
        branch: name,
        create: true,
        isolate: false,
        worktreesRoot: req.worktreesRoot,
      }),
    );
    done.push(`created branch ${name}`);
    branch = name;
    createdBranch = name;
    upstream = null;
    kind = "commit_push_pr";
  }

  let commit: string | null = null;
  if (COMMITS.has(kind)) {
    await step("commit", async () => {
      if (!review) throw new Error("Check the changes first.");
      await commitReviewed(
        req.dir,
        owner,
        review,
        message,
        available,
        req.newBranch,
        req.state.branch,
      );
    });
    commit = await read(req.dir, ["rev-parse", "--short", "HEAD"]);
    done.push(commit ? `committed ${commit}` : "committed");
  }

  let pushed = false;
  if (PUSHES.has(kind) && branch) {
    if (
      !(await available()) ||
      (await read(req.dir, ["symbolic-ref", "--short", "HEAD"])) !== branch ||
      (commit && (await read(req.dir, ["rev-parse", "--short", "HEAD"])) !== commit)
    )
      throw new GitShipError(
        "push",
        "The branch changed or is busy. Review it before pushing.",
        done,
      );
    const target = branch;
    await step("push", () =>
      runUserGit(upstream ? ["push"] : ["push", "-u", "origin", target], req.dir, {
        env: NO_PROMPT,
      }),
    );
    pushed = true;
    done.push(`pushed ${target}`);
  }

  let pr: GitShipResult["pr"] = null;
  if (PRS.has(kind) && branch) {
    const head = branch;
    let { subject, body } = splitMessage(message);
    const section = req.proofSection ? await req.proofSection().catch(() => null) : null;
    if (section) {
      // gh's --fill can't take a body of ours: word the PR from the last commit instead.
      if (!subject) {
        subject = (await read(req.dir, ["log", "-1", "--format=%s"])) ?? "";
        body = (await read(req.dir, ["log", "-1", "--format=%b"])) ?? "";
      }
      body = body ? `${body}\n\n${section}` : section;
    }
    const base = req.state.defaultBranch;
    const out = await step("pr", () =>
      gh(
        [
          "pr",
          "create",
          "--head",
          head,
          ...(base ? ["--base", base] : []),
          ...(subject ? ["--title", subject, "--body", body] : ["--fill"]),
        ],
        req.dir,
      ),
    );
    const url = out.match(/https:\/\/github\.com\/\S+\/pull\/(\d+)/);
    if (url) pr = { number: Number(url[1]), url: url[0] };
  }

  return { kind, branch, commit, pushed, pulled: false, pr, createdBranch };
}

/** What the agent is told after the user shipped from the Git panel. */
export function shipNote(result: GitShipResult, message: string, allChanges = false): string {
  const subject = splitMessage(message).subject;
  const parts: string[] = [];
  if (result.createdBranch)
    parts.push(`created and switched to branch \`${result.createdBranch}\``);
  if (result.commit)
    parts.push(
      `committed ${allChanges ? "all changes" : "the selected staged changes"} as \`${result.commit}\` ("${subject}")`,
    );
  if (result.pushed) parts.push(`pushed \`${result.branch ?? "HEAD"}\` to origin`);
  if (result.pr) parts.push(`opened pull request #${result.pr.number} (${result.pr.url})`);
  if (result.pulled) parts.push(`pulled new commits into \`${result.branch ?? "HEAD"}\``);
  return `From the Git panel, the user ${parts.join(", ") || "shipped"}. The working tree and git history changed; check git status before relying on earlier state.`;
}

/** The agent note for a ship that stopped part way. */
export function partialShipNote(error: GitShipError): string {
  return `From the Git panel, the user ${error.done.join(", ")}, then the ${STAGE_WORD[error.stage]} failed: ${error.detail}`;
}
