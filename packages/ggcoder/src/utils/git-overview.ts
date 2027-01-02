import { execFile } from "node:child_process";
import { z } from "zod";
import { runBackgroundGit } from "@kenkaiiii/gg-engine/internal/utils/git.js";
import type {
  GitHubItem,
  GitHubListKind,
  GitHubPage,
  ChangedFile,
  GitOverview,
} from "@kenkaiiii/gg-protocol";
export type { GitHubItem, ChangedFile, GitOverview };

/**
 * Everything the app's Git panel shows for a project: the open issues and pull
 * requests on its GitHub repo, and the files changed in the working tree with
 * their line counts. Each half fails on its own: no `gh` (or a non-GitHub
 * origin) still lists the changes, and a non-git folder still lists nothing
 * rather than erroring.
 */

const GITHUB_PAGE_SIZE = 50;
const CHANGE_LIMIT = 200;

const ghItem = z.object({
  number: z.number().int().positive(),
  title: z.string(),
  url: z.string().url(),
  author: z.object({ login: z.string() }).nullable().optional(),
  updatedAt: z.string(),
  isDraft: z.boolean().optional(),
});

export function parseGitHubItems(raw: unknown): GitHubItem[] {
  if (!Array.isArray(raw)) return [];
  const items: GitHubItem[] = [];
  for (const entry of raw) {
    const parsed = ghItem.safeParse(entry);
    if (!parsed.success) continue;
    const { number, title, url, author, updatedAt, isDraft } = parsed.data;
    // Only GitHub links are opened from the panel.
    if (!/^https:\/\/github\.com\//.test(url)) continue;
    items.push({
      number,
      title,
      url,
      author: author?.login ?? "",
      updatedAt,
      ...(isDraft !== undefined ? { draft: isDraft } : {}),
    });
  }
  return items;
}

function gh(args: readonly string[], signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      "gh",
      [...args],
      { timeout: 10_000, maxBuffer: 2 * 1024 * 1024, signal },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
  });
}

const connection = z.object({
  totalCount: z.number().int().nonnegative(),
  pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().min(1).nullable() }),
  nodes: z.array(z.unknown()),
});

export async function getGitHubPage(
  kind: GitHubListKind,
  slug: string,
  after: string | null,
  signal?: AbortSignal,
): Promise<GitHubPage | null> {
  const [owner, name] = slug.split("/");
  const field = kind === "pulls" ? "pullRequests" : "issues";
  // Repository connections keep issues separate from PRs without GitHub Search's 1,000-result cap.
  const query = `query($owner: String!, $name: String!, $after: String) {
    repository(owner: $owner, name: $name) {
      list: ${field}(states: [OPEN], first: ${GITHUB_PAGE_SIZE}, after: $after,
        orderBy: {field: CREATED_AT, direction: DESC}) {
        totalCount
        pageInfo { hasNextPage endCursor }
        nodes { number title url author { login } updatedAt ${kind === "pulls" ? "isDraft" : ""} }
      }
    }
  }`;
  try {
    const stdout = await gh(
      [
        "api",
        "graphql",
        "--hostname",
        "github.com",
        "-f",
        `query=${query}`,
        "-f",
        `owner=${owner}`,
        "-f",
        `name=${name}`,
        ...(after ? ["-f", `after=${after}`] : []),
      ],
      signal,
    );
    const { nodes, totalCount, pageInfo } = connection.parse(
      JSON.parse(stdout).data.repository.list,
    );
    const nextCursor = pageInfo.hasNextPage ? pageInfo.endCursor : null;
    if (pageInfo.hasNextPage && (!nextCursor || nextCursor === after)) return null;
    return { items: parseGitHubItems(nodes), pageInfo: { totalCount, nextCursor } };
  } catch {
    return null;
  }
}

/**
 * Parse `git diff --numstat HEAD` plus `git status --porcelain` into changed
 * files. numstat gives the counts ("-" for binary); porcelain gives the status
 * and the untracked files numstat never lists.
 */
export function parseChanges(numstat: string, porcelain: string): ChangedFile[] {
  const counts = new Map<string, { added: number | null; removed: number | null }>();
  for (const line of numstat.split("\n")) {
    const [a, r, ...rest] = line.split("\t");
    const file = rest.join("\t");
    if (!file || a === undefined || r === undefined) continue;
    // A rename shows as "old => new" or "dir/{old => new}"; key it by the new path.
    const path = file.includes(" => ")
      ? file.replace(/\{[^}]* => ([^}]*)\}/, "$1").replace(/^.* => /, "")
      : file;
    counts.set(path, {
      added: a === "-" ? null : Number.parseInt(a, 10),
      removed: r === "-" ? null : Number.parseInt(r, 10),
    });
  }
  const files: ChangedFile[] = [];
  const seen = new Set<string>();
  for (const line of porcelain.split("\n")) {
    if (line.length < 4) continue;
    const code = line.slice(0, 2);
    let path = line.slice(3);
    if (path.includes(" -> ")) path = path.split(" -> ").pop() ?? path;
    path = path.replace(/^"(.*)"$/, "$1");
    if (seen.has(path)) continue;
    seen.add(path);
    const status: ChangedFile["status"] =
      code === "??" || code.includes("A")
        ? "A"
        : code.includes("D")
          ? "D"
          : code.includes("R")
            ? "R"
            : "M";
    const count = counts.get(path);
    files.push({ path, status, added: count?.added ?? null, removed: count?.removed ?? null });
    if (files.length >= CHANGE_LIMIT) break;
  }
  return files;
}

async function listChanges(cwd: string, signal?: AbortSignal): Promise<ChangedFile[]> {
  try {
    const [numstat, status] = await Promise.all([
      runBackgroundGit(["diff", "--numstat", "HEAD"], { cwd, timeoutMs: 5000, signal }).catch(
        () => ({ stdout: "" }),
      ),
      runBackgroundGit(["status", "--porcelain=v1", "--untracked-files=all"], {
        cwd,
        timeoutMs: 5000,
        signal,
      }),
    ]);
    return parseChanges(numstat.stdout, status.stdout);
  } catch {
    return [];
  }
}

export async function getGitOverview(
  cwd: string,
  slug: string | null,
  signal?: AbortSignal,
): Promise<GitOverview> {
  const [issues, pulls, changes] = await Promise.all([
    slug ? getGitHubPage("issues", slug, null, signal) : null,
    slug ? getGitHubPage("pulls", slug, null, signal) : null,
    listChanges(cwd, signal),
  ]);
  return {
    issues: issues?.items ?? null,
    pulls: pulls?.items ?? null,
    pagination: { issues: issues?.pageInfo ?? null, pulls: pulls?.pageInfo ?? null },
    changes,
  };
}

export async function getIssueReport(repo: string, number: number) {
  const [owner, name] = repo.split("/");
  // The issue field (unlike REST /issues) cannot return a pull request.
  const query = `query($owner:String!, $name:String!, $number:Int!) {
    repository(owner:$owner, name:$name) { issue(number:$number) { number url title body } }
  }`;
  const raw = await gh([
    "api",
    "graphql",
    "--hostname",
    "github.com",
    "-f",
    `query=${query}`,
    "-f",
    `owner=${owner}`,
    "-f",
    `name=${name}`,
    "-F",
    `number=${number}`,
  ]);
  const issue = z
    .object({ number: z.literal(number), url: z.string(), title: z.string(), body: z.string() })
    .parse(JSON.parse(raw).data.repository.issue);
  if (issue.url.toLowerCase() !== `https://github.com/${repo}/issues/${number}`)
    throw new Error("Issue identity changed");
  return { title: issue.title.slice(0, 512), body: issue.body.slice(0, 24000) };
}
