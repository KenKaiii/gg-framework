import { describe, expect, it, vi } from "vitest";
import { getGitHubPage, parseChanges, parseGitHubItems } from "./git-overview.js";

const execFile = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", async (original) => ({ ...(await original<object>()), execFile }));

describe("parseGitHubItems", () => {
  it("keeps well-formed GitHub items", () => {
    const out = parseGitHubItems([
      {
        number: 12,
        title: "Drive import times out",
        url: "https://github.com/acme/studio/issues/12",
        author: { login: "sam" },
        updatedAt: "2026-10-12T09:00:00Z",
      },
      {
        number: 7,
        title: "Resumable uploads",
        url: "https://github.com/acme/studio/pull/7",
        author: null,
        updatedAt: "2026-10-13T09:00:00Z",
        isDraft: true,
      },
    ]);
    expect(out).toEqual([
      {
        number: 12,
        title: "Drive import times out",
        url: "https://github.com/acme/studio/issues/12",
        author: "sam",
        updatedAt: "2026-10-12T09:00:00Z",
      },
      {
        number: 7,
        title: "Resumable uploads",
        url: "https://github.com/acme/studio/pull/7",
        author: "",
        updatedAt: "2026-10-13T09:00:00Z",
        draft: true,
      },
    ]);
  });

  it("drops anything off-shape or not a GitHub link", () => {
    const out = parseGitHubItems([
      { number: "12", title: "x", url: "https://github.com/a/b/issues/12", updatedAt: "" },
      { number: 3, title: "x", url: "javascript:alert(1)", updatedAt: "" },
      { number: 4, title: "x", url: "https://evil.example/a/b/issues/4", updatedAt: "" },
    ]);
    expect(out).toEqual([]);
  });

  it("returns nothing for output that isn't a JSON list", () => {
    expect(parseGitHubItems("gh: not logged in")).toEqual([]);
    expect(parseGitHubItems({ message: "x" })).toEqual([]);
  });
});

describe("GitHub pages", () => {
  function respond(hasNextPage: boolean) {
    const list = {
      totalCount: 1001,
      pageInfo: { hasNextPage, endCursor: "next+/=" },
      nodes: [
        { number: 1, title: "One", url: "https://github.com/a/b/issues/1", updatedAt: "now" },
      ],
    };
    execFile.mockImplementationOnce((_bin, _args, _options, done) =>
      done(null, JSON.stringify({ data: { repository: { list } } })),
    );
  }

  it("asks for 50 open items, keeps the full total and only supplies a cursor if there's more", async () => {
    respond(true);
    const first = await getGitHubPage("issues", "a/b", null);
    expect(first?.items[0]?.title).toBe("One");
    expect(first?.pageInfo).toEqual({ totalCount: 1001, nextCursor: "next+/=" });
    const args = execFile.mock.calls[0]![1] as string[];
    expect(args).toContainEqual(expect.stringContaining("issues(states: [OPEN], first: 50"));
    expect(args.join(" ")).not.toContain("isDraft");
    expect(args).toContain("owner=a");
    expect(args).toContain("name=b");
    respond(false);
    const last = await getGitHubPage("pulls", "a/b", "previous+/=");
    expect(last?.pageInfo.nextCursor).toBeNull();
    const next = execFile.mock.calls[1]![1] as string[];
    expect(next).toContain("after=previous+/=");
    expect(next).toContainEqual(expect.stringContaining("pullRequests(states: [OPEN]"));
    expect(next.join(" ")).toContain("isDraft");
  });
});

describe("parseChanges", () => {
  it("joins line counts with status, including untracked and binary files", () => {
    const numstat = [
      "86\t4\tsrc/drive/import.ts",
      "-\t-\tassets/logo.png",
      "2\t0\tsrc/{old => new}.ts",
    ].join("\n");
    const porcelain = [
      " M src/drive/import.ts",
      " M assets/logo.png",
      "R  src/old.ts -> src/new.ts",
      "?? src/drive/stream-file.ts",
      " D src/legacy.ts",
    ].join("\n");
    expect(parseChanges(numstat, porcelain)).toEqual([
      { path: "src/drive/import.ts", status: "M", added: 86, removed: 4 },
      { path: "assets/logo.png", status: "M", added: null, removed: null },
      { path: "src/new.ts", status: "R", added: 2, removed: 0 },
      { path: "src/drive/stream-file.ts", status: "A", added: null, removed: null },
      { path: "src/legacy.ts", status: "D", added: null, removed: null },
    ]);
  });
});
