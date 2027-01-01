import { expect, it } from "vitest";
import config, { frameSummary, runWebKitAction } from "../../bench.config.mjs";

it("fails a WebKit case only above its background-read budget, even with a complete transcript", async () => {
  const test = config.cases.find((entry) => entry.name === "restore-small");
  const run = (reads) =>
    runWebKitAction(test, {
      async goto() {},
      async waitFor() {},
      eval: () => ({
        calls: { agent_background_sessions: reads },
        inputTimes: [],
        ok: true,
        value: "",
        unknown: [],
      }),
    });
  await expect(run(2)).resolves.toBeUndefined();
  await expect(run(3)).rejects.toThrow("background_reads <= 2, got 3");
});

it("separates feedback from correct content and counts missed idle intervals", () => {
  const sample = {
    focused: true,
    idle: 16,
    gaps: [16, 32, 64],
    feedback: 16,
    correct: 48,
    settled: 112,
    ok: true,
  };
  expect(frameSummary([sample])).toMatchObject({
    p95Gap: 64,
    p95Ratio: 4,
    missed: 4,
    stalls: 1,
    late: 0,
    feedback: 16,
    correct: 48,
  });
  for (const change of [{ ok: false }, { gaps: [] }, { correct: undefined }, { settled: 0 }])
    expect(() => frameSummary([{ ...sample, ...change }])).toThrow();
  expect(() => frameSummary([])).toThrow();
});

it("requires a whole exit and reports both late motion and every spike, independent of removal", () => {
  const sample = {
    focused: true,
    idle: 16,
    gaps: [16, 56, 60],
    feedback: 16,
    correct: 16,
    settled: 240,
    ok: true,
    exit: "pop-out",
    animations: 1,
    firstMotion: 40,
    removal: 14,
    exitEnd: 220,
  };
  expect(frameSummary([sample])).toMatchObject({
    response: 40,
    feedback: 16,
    lateTrials: [1],
    spikes: [
      { frame: 2, ms: 56 },
      { frame: 3, ms: 60 },
    ],
  });
  expect(
    frameSummary([{ ...sample, feedback: 230, correct: 230, firstMotion: 15, removal: 226 }]).late,
  ).toBe(0);
  for (const change of [
    { firstMotion: undefined },
    { removal: undefined },
    { exitEnd: undefined },
    { exitEnd: 40 },
    { animations: 0 },
    { replyRequired: true },
    { replyRequired: true, reply: 260 },
  ])
    expect(() => frameSummary([{ ...sample, ...change }])).toThrow();
  expect(() => frameSummary([sample], 2)).toThrow();
  expect(frameSummary([{ ...sample, replyRequired: true, reply: 210 }]).reply).toBe(210);
});

it("isolates every first-use sequence and rejects dropped or incomplete results", async () => {
  const { collectInteractions, interactionJobs } = await import("../../bench.config.mjs");
  const jobs = interactionJobs({ cold: true, rounds: 2 });
  expect(jobs.flatMap((j) => j.steps)).toHaveLength(102);
  expect(jobs.every((j) => j.rounds === 0)).toBe(true);
  const options = { cold: true, rounds: 2, groups: ["stream"] };
  const run = ({ steps, trial }) => ({
    launchToReady: 500 + trial,
    ready: 300,
    samples: steps.map(([name]) => ({
      name,
      focused: true,
      idle: 16,
      gaps: [16, 16],
      feedback: 10,
      correct: 25,
      settled: 32,
      ok: true,
    })),
  });
  const result = await collectInteractions(options, run);
  expect(result.startup["moving/stream"].map((r) => r.launchToReady)).toEqual([500, 501]);
  expect(Object.keys(result.data)).toEqual(["moving/typing/first", "moving/scroll/first"]);
  await expect(collectInteractions(options, (j) => ({ ...run(j), samples: [] }))).rejects.toThrow();
  await expect(
    collectInteractions(options, (j) => {
      const r = run(j);
      r.samples[0].ok = false;
      return r;
    }),
  ).rejects.toThrow();
});

it.each(["type", "scroll"])(
  "checks the additional live reply during %s, not just the saved replies",
  async (kind) => {
    const test = config.cases.find((entry) => entry.name === `${kind}-small`);
    const run = (reply) =>
      runWebKitAction(test, {
        async waitFor() {},
        async type() {},
        async scroll() {},
        async wait() {},
        eval: (_, arg) =>
          typeof arg === "object"
            ? {
                calls: {},
                inputTimes: [],
                value: kind === "type" ? "Check this draft" : "",
                unknown: [],
                ok: arg.id === "Alpha" && arg.live === reply,
              }
            : 0,
      });
    await expect(run("Live response. Next Check. Next this. Next draft.")).resolves.toBeUndefined();
    await expect(run("Next draft.")).rejects.toThrow('"ok":false');
  },
);

it("opts in to heavy fixtures and keeps first, idle and warm samples separate", async () => {
  const { collectInteractions, interactionJobs } = await import("../../bench.config.mjs");
  const options = { groups: ["git", "lists", "burst"], rounds: 2, idle: ["git"] };
  expect(interactionJobs().flatMap((job) => job.steps)).toHaveLength(51);
  expect(interactionJobs(options).map((j) => j.query.split("&").pop())).toEqual([
    "git",
    "lists",
    "size=long",
  ]);
  expect(() => interactionJobs({ ...options, idle: ["typo"] })).toThrow(/Unknown idle/);
  const run = ({ steps }, override) => ({
    ready: 300,
    samples: [0, 1, 2].flatMap((i) =>
      steps.map(([name]) => ({
        name,
        focused: true,
        idle: 8.3,
        gaps: [8, 9],
        feedback: 5,
        correct: 12,
        settled: 17,
        ok: true,
        ...(i === 0 && name === "git" ? { idleMs: 32001, ...override } : {}),
      })),
    ),
  });
  const { summary } = await collectInteractions(options, run);
  expect(summary["moving/git/idle"]).toMatchObject({ n: 1, idleMs: 32001 });
  expect(summary["moving/git/first"]).toBeUndefined();
  expect(summary["moving/git/warm"].n).toBe(2);
  expect(summary["moving/branches/first"].n).toBe(1);
  for (const invalid of [
    { focused: false },
    { idleMs: 31999 },
    { idleMs: undefined },
    { ok: false },
  ])
    await expect(collectInteractions(options, (job) => run(job, invalid))).rejects.toThrow();
});
