import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayChannel } from "@kenkaiiii/gg-protocol";
import {
  createPlayWatchers,
  WATCH_DECIDE,
  WATCH_FROM,
  WATCH_SKIP_MS,
  type PlayWatchersDeps,
  type WatchGh,
} from "./watchers.js";

const run = (id: number, conclusion: string, extra: Record<string, unknown> = {}) => ({
  databaseId: id,
  conclusion,
  status: "completed",
  workflowName: "CI",
  headBranch: "main",
  displayTitle: "Fix",
  url: `https://gh/runs/${id}`,
  ...extra,
});

describe("play watchers", () => {
  let tmp: string;
  let project: string;
  let runs: unknown[];
  let prs: unknown[];
  let clock: number;
  let gh: ReturnType<typeof vi.fn<WatchGh>>;
  let notify: ReturnType<typeof vi.fn<PlayWatchersDeps["notify"]>>;
  let channel: PlayChannel;
  let deps: PlayWatchersDeps;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), "gg-play-watch-"));
    project = path.join(tmp, "app");
    runs = [];
    prs = [];
    clock = 1_000_000;
    gh = vi.fn<WatchGh>(async (args) => {
      if (args[0] === "api") return "kenkai\n";
      if (args[0] === "run" && args[1] === "list") return JSON.stringify(runs);
      if (args[0] === "run" && args[1] === "view") return "step failed: expected 1 got 2";
      if (args[0] === "pr") return JSON.stringify(prs);
      throw new Error(`unexpected ${args.join(" ")}`);
    });
    notify = vi.fn<PlayWatchersDeps["notify"]>();
    channel = {
      id: "clients",
      name: "clients",
      lead: {
        name: "Kapitan",
        critter: { body: "round", ears: "none", eyes: "normal", tint: "sky" },
      },
      folders: [project],
      about: {},
      jobs: [],
      watch: { ci: true, pr: true },
      projectWatch: {},
      allowSteps: [],
      createdAt: "",
    };
    deps = {
      agentDir: tmp,
      gh,
      channels: async () => [channel],
      notify,
      now: () => clock,
    };
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it("records old failures on a first look, then tells the captain once per fresh failure", async () => {
    runs = [run(1, "failure")];
    const w = createPlayWatchers(deps);
    await w.pollOnce();
    expect(notify).not.toHaveBeenCalled();
    runs = [run(3, "failure"), run(2, "failure"), run(1, "failure")];
    await w.pollOnce();
    expect(notify).toHaveBeenCalledTimes(1);
    const [channelId, from, text] = notify.mock.calls[0] as [string, string, string];
    expect(channelId).toBe("clients");
    expect(from).toBe(WATCH_FROM);
    expect(text).toContain("CI failed in app");
    expect(text).toContain("https://gh/runs/3");
    expect(text).toContain("expected 1 got 2");
    expect(text.endsWith(WATCH_DECIDE)).toBe(true);
    await w.pollOnce();
    expect(notify).toHaveBeenCalledTimes(1);
    // A restart reads what was seen from watch.json.
    await createPlayWatchers(deps).pollOnce();
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("watches each project by its own toggles", async () => {
    const site = path.join(tmp, "site");
    channel.folders = [project, site];
    channel.projectWatch = { [project]: { ci: false, pr: false }, [site]: { ci: true, pr: false } };
    await createPlayWatchers(deps).pollOnce();
    const cwds = gh.mock.calls.filter((c) => c[0][0] !== "api").map((c) => c[1]);
    expect(cwds.length).toBeGreaterThan(0);
    expect(cwds.every((cwd) => cwd === site)).toBe(true);
    expect(gh.mock.calls.some((c) => c[0][0] === "pr")).toBe(false);
  });

  it("skips a failure a newer run on the same workflow and branch fixed", async () => {
    const w = createPlayWatchers(deps);
    await w.pollOnce();
    runs = [run(5, "success"), run(4, "failure")];
    await w.pollOnce();
    expect(notify).not.toHaveBeenCalled();
  });

  it("puts a CI failure and PR activity in one notice per project", async () => {
    const base = { number: 3, title: "T", mergeable: "MERGEABLE", comments: [], latestReviews: [] };
    prs = [base];
    const w = createPlayWatchers(deps);
    await w.pollOnce();
    runs = [run(9, "failure")];
    prs = [{ ...base, mergeable: "CONFLICTING" }];
    await w.pollOnce();
    expect(notify).toHaveBeenCalledTimes(1);
    const text = notify.mock.calls[0]?.[2] ?? "";
    expect(text).toContain("CI failed in app");
    expect(text).toContain("merge conflicts");
  });

  it("tells the captain about new reviews, comments and conflicts, not the user's own comments", async () => {
    const base = {
      number: 12,
      title: "Add login",
      url: "https://gh/pull/12",
      reviewDecision: "REVIEW_REQUIRED",
      mergeable: "MERGEABLE",
      comments: [],
      latestReviews: [],
    };
    prs = [base];
    channel.watch = { ci: false, pr: true };
    const w = createPlayWatchers(deps);
    await w.pollOnce();
    expect(gh.mock.calls.some((c) => c[0][0] === "run")).toBe(false);
    prs = [{ ...base, comments: [{ author: { login: "kenkai" }, body: "note to self" }] }];
    await w.pollOnce();
    expect(notify).not.toHaveBeenCalled();
    prs = [
      {
        ...base,
        reviewDecision: "CHANGES_REQUESTED",
        mergeable: "CONFLICTING",
        comments: [
          { author: { login: "kenkai" }, body: "note to self" },
          { author: { login: "ana" }, body: "Rename this" },
        ],
        latestReviews: [
          {
            author: { login: "ana" },
            state: "CHANGES_REQUESTED",
            body: "Needs tests",
            submittedAt: "2026-12-01T00:00:00Z",
          },
        ],
      },
    ];
    await w.pollOnce();
    expect(notify).toHaveBeenCalledTimes(1);
    const text = notify.mock.calls[0]?.[2] ?? "";
    expect(text).toContain("PR #12");
    expect(text).toContain("requested changes");
    expect(text).toContain("merge conflicts");
    expect(text).toContain("ana: Rename this");
    expect(text).toContain("Needs tests");
    expect(text).not.toContain("note to self");
    await w.pollOnce();
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("leaves channels with watching off alone", async () => {
    channel.watch = { ci: false, pr: false };
    await createPlayWatchers(deps).pollOnce();
    expect(gh).not.toHaveBeenCalled();
  });

  it("turns off for an hour when gh is missing, logging once", async () => {
    const log = vi.fn();
    gh.mockRejectedValue(new Error("spawn gh ENOENT"));
    const w = createPlayWatchers({ ...deps, log });
    await w.pollOnce();
    await w.pollOnce();
    expect(gh).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(1);
    clock += WATCH_SKIP_MS + 1;
    await w.pollOnce();
    expect(gh).toHaveBeenCalledTimes(2);
  });

  it("skips a folder gh can't read for an hour", async () => {
    gh.mockImplementation(async (args) => {
      if (args[0] === "api") return "kenkai";
      throw new Error("no git remotes found");
    });
    const w = createPlayWatchers(deps);
    await w.pollOnce();
    const calls = gh.mock.calls.length;
    await w.pollOnce();
    expect(gh.mock.calls.length).toBe(calls);
    clock += WATCH_SKIP_MS + 1;
    await w.pollOnce();
    expect(gh.mock.calls.length).toBeGreaterThan(calls);
  });
});
