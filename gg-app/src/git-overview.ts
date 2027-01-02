import type { GitHubItem, GitHubPage, GitHubPageInfo, GitOverview } from "@kenkaiiii/gg-protocol";

function isPageInfo(value: unknown): value is GitHubPageInfo {
  if (!value || typeof value !== "object") return false;
  const { totalCount, nextCursor } = value as Partial<GitHubPageInfo>;
  return (
    typeof totalCount === "number" &&
    Number.isSafeInteger(totalCount) &&
    totalCount >= 0 &&
    (nextCursor === null || (typeof nextCursor === "string" && nextCursor.length > 0))
  );
}

function isList(items: unknown): items is GitHubItem[] {
  return (
    Array.isArray(items) &&
    items.every(
      (item: GitHubItem) =>
        item &&
        Number.isSafeInteger(item.number) &&
        item.number > 0 &&
        typeof item.title === "string" &&
        typeof item.url === "string" &&
        item.url.startsWith("https://github.com/") &&
        typeof item.author === "string" &&
        typeof item.updatedAt === "string" &&
        (item.draft === undefined || typeof item.draft === "boolean"),
    )
  );
}

export function isGitHubPage(value: unknown): value is GitHubPage {
  if (!value || typeof value !== "object") return false;
  const { items, pageInfo } = value as Partial<GitHubPage>;
  return isList(items) && isPageInfo(pageInfo);
}

export function isGitOverview(value: unknown): value is GitOverview {
  if (!value || typeof value !== "object") return false;
  const { changes, pulls, issues, pagination } = value as Partial<GitOverview>;
  return (
    Array.isArray(changes) &&
    changes.every(
      (file) =>
        file &&
        typeof file.path === "string" &&
        ["M", "A", "D", "R"].includes(file.status) &&
        (file.added === null || Number.isInteger(file.added)) &&
        (file.removed === null || Number.isInteger(file.removed)),
    ) &&
    (pulls === null || isList(pulls)) &&
    (issues === null || isList(issues)) &&
    (pagination === undefined ||
      (pagination !== null &&
        (pagination.pulls === null || isPageInfo(pagination.pulls)) &&
        (pagination.issues === null || isPageInfo(pagination.issues))))
  );
}
