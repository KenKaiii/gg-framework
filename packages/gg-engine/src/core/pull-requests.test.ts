import { describe, expect, it } from "vitest";
import { PullRequestRecorder, pullRequestFromToolCall } from "./pull-requests.js";

const url = "https://github.com/acme/web-app/pull/42";
const bash = (command: string, result: string, isError = false) =>
  pullRequestFromToolCall("bash", { command }, result, isError);

describe("pullRequestFromToolCall", () => {
  it("reads the PR gh pr create opened", () => {
    expect(
      bash(
        'git push -u origin feat && gh pr create --title "Fix" --body "see https://github.com/acme/web-app/pull/7"',
        `Exit code: 0\nCreating pull request for feat into main\n\n${url}\n`,
      ),
    ).toBe(url);
  });

  it("reads the PR gh pr create found already open", () => {
    expect(
      bash(
        "gh pr create --fill",
        `Exit code: 1\na pull request for branch "feat" into branch "main" already exists:\n${url}\n`,
      ),
    ).toBe(url);
  });

  it("ignores failed creates, --web, other gh commands and errors", () => {
    expect(bash("gh pr create --fill", `Exit code: 1\nGraphQL error ${url}`)).toBeNull();
    expect(
      bash(
        "gh pr create --web",
        "Exit code: 0\nOpening github.com/acme/web-app/compare/main...feat",
      ),
    ).toBeNull();
    expect(bash("gh pr view 42", `Exit code: 0\n${url}`)).toBeNull();
    expect(bash("echo gh pr creates", `Exit code: 0\n${url}`)).toBeNull();
    expect(bash("gh pr create --fill", `Exit code: 0\n${url}`, true)).toBeNull();
    expect(bash("gh pr create --fill", `Exit code: 0\n${url}/files`)).toBeNull();
  });

  it("reads a gh api POST to /pulls from its html_url", () => {
    const body = JSON.stringify({
      html_url: url,
      user: { html_url: "https://github.com/ken" },
      head: { repo: { html_url: "https://github.com/acme/web-app" } },
    });
    for (const command of [
      "gh api repos/acme/web-app/pulls -f title=Fix -f head=feat -f base=main",
      "gh api -X POST /repos/{owner}/{repo}/pulls --input body.json",
      "gh api --method=POST 'repos/acme/web-app/pulls' -F draft=true",
    ]) {
      expect(bash(command, `Exit code: 0\n${body}`)).toBe(url);
    }
    expect(
      bash("gh api repos/acme/web-app/pulls -f title=x --jq .html_url", `Exit code: 0\n${url}\n`),
    ).toBe(url);
  });

  it("ignores gh api reads and other pull endpoints", () => {
    const body = `Exit code: 0\n[{"html_url": "${url}"}]`;
    expect(bash("gh api repos/acme/web-app/pulls", body)).toBeNull();
    expect(bash("gh api -X GET repos/acme/web-app/pulls -f state=open", body)).toBeNull();
    expect(bash("gh api repos/acme/web-app/pulls/42/comments -f body=hi", body)).toBeNull();
    expect(
      bash("gh api -X POST repos/acme/web-app/pulls -f title=x", `Exit code: 1\n${body}`),
    ).toBeNull();
  });

  it("reads an MCP create_pull_request tool's result", () => {
    const result = JSON.stringify({ number: 42, html_url: url });
    expect(pullRequestFromToolCall("mcp__github__create_pull_request", {}, result, false)).toBe(
      url,
    );
    expect(
      pullRequestFromToolCall("mcp__github__create_pull_request", {}, result, true),
    ).toBeNull();
    expect(pullRequestFromToolCall("mcp__github__get_pull_request", {}, result, false)).toBeNull();
  });
});

describe("PullRequestRecorder", () => {
  it("pairs calls by id and keeps each PR once, at its latest place", () => {
    const rec = new PullRequestRecorder();
    rec.start("a", "bash", { command: "gh pr create --fill" });
    rec.start("b", "read", { path: "x" });
    rec.start("c", "bash", { command: "gh pr create --fill" });
    expect(rec.end("b", url, false)).toBeNull();
    expect(rec.end("a", `Exit code: 0\n${url}`, false)).toBe(url);
    expect(rec.end("c", "Exit code: 0\nhttps://github.com/acme/web-app/pull/43", false)).toBe(
      "https://github.com/acme/web-app/pull/43",
    );
    rec.start("d", "bash", { command: "gh pr create --fill" });
    rec.end("d", `Exit code: 1\nalready exists:\n${url}`, false);
    expect(rec.end("unknown", url, false)).toBeNull();
    expect(rec.list()).toEqual(["https://github.com/acme/web-app/pull/43", url]);
    rec.reset();
    expect(rec.list()).toEqual([]);
  });
});
