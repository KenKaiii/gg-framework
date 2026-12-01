import { describe, expect, it, vi } from "vitest";
import { PrCardQueue, isPrUrl, parsePrAnswer, prRefFromUrl, readPrStatus } from "./pr-card.js";

const url = "https://github.com/acme/web-app/pull/42";
const other = "https://github.com/acme/web-app/pull/43";

describe("prRefFromUrl", () => {
  it("splits a PR link into owner, repo and number", () => {
    expect(prRefFromUrl(url)).toEqual({ owner: "acme", repo: "web-app", number: 42, url });
  });

  it("refuses anything but a plain PR page", () => {
    expect(prRefFromUrl(`${url}/files`)).toBeNull();
    expect(prRefFromUrl("https://gitlab.com/acme/web-app/pull/42")).toBeNull();
  });
});

describe("parsePrAnswer", () => {
  it("keeps only a PR link with a known answer", () => {
    expect(parsePrAnswer({ url, answer: "ship" })).toEqual({ url, answer: "ship" });
    expect(parsePrAnswer({ url, answer: "merge" })).toBeNull();
    expect(parsePrAnswer({ url: "https://example.com/a/b/pull/1", answer: "ship" })).toBeNull();
    expect(parsePrAnswer("ship")).toBeNull();
  });
});

describe("PrCardQueue", () => {
  it("queues PRs from tool calls, keeping each PR once at its latest place", () => {
    const queue = new PrCardQueue();
    queue.toolStart("a", "bash", { command: "gh pr create --fill" });
    queue.toolEnd("a", `Exit code: 0\n${url}`, false);
    queue.note(other);
    queue.note(url, "ship");
    expect(queue.size).toBe(2);
    expect(queue.flush()).toEqual([
      { owner: "acme", repo: "web-app", number: 43, url: other },
      { owner: "acme", repo: "web-app", number: 42, url, after: "ship" },
    ]);
    expect(queue.flush()).toEqual([]);
  });

  it("queues only the PRs a worker hadn't reported before", () => {
    const queue = new PrCardQueue();
    queue.noteAgent("w1", [url]);
    expect(queue.flush().map((c) => c.number)).toEqual([42]);
    queue.noteAgent("w1", [url]);
    queue.noteAgent("w1", undefined);
    expect(queue.flush()).toEqual([]);
    queue.noteAgent("w1", [url, other]);
    queue.noteAgent("w2", [url]);
    expect(queue.flush().map((c) => c.number)).toEqual([43, 42]);
  });

  it("skips a recovered worker's earlier PRs, but not its new ones", () => {
    const queue = new PrCardQueue();
    queue.noteAgent("w1", [url], true);
    expect(queue.size).toBe(0);
    queue.noteAgent("w1", [url, other], true);
    expect(queue.flush().map((c) => c.number)).toEqual([43]);
    queue.note(url);
    queue.clear();
    expect(queue.size).toBe(0);
  });

  it("ignores links that aren't GitHub PRs", () => {
    const queue = new PrCardQueue();
    queue.note("https://example.com/a/b/pull/1");
    expect(queue.size).toBe(0);
  });
});

describe("readPrStatus", () => {
  const url = "https://github.com/acme/app/pull/9";

  it("asks gh for the PR's title and state", async () => {
    const gh = vi.fn(async () =>
      JSON.stringify({ title: "Fix login", state: "MERGED", headRefName: "fix", baseRefName: "" }),
    );
    await expect(readPrStatus(url, "/repo", gh)).resolves.toEqual({
      title: "Fix login",
      state: "MERGED",
      head: "fix",
    });
    expect(gh).toHaveBeenCalledWith(
      ["pr", "view", url, "--json", "title,state,headRefName,baseRefName"],
      "/repo",
    );
  });

  it("never hands gh anything but a GitHub PR link", async () => {
    const gh = vi.fn(async () => "{}");
    for (const bad of [
      "https://github.com/acme/app/pull/9 --web",
      "https://evil.example/acme/app/pull/9",
      "--repo=x",
      `${url}/files`,
    ]) {
      expect(isPrUrl(bad)).toBe(false);
      await expect(readPrStatus(bad, "/repo", gh)).rejects.toThrow();
    }
    expect(gh).not.toHaveBeenCalled();
  });
});
