import { expect, it, vi } from "vitest";
import {
  createNextSteps,
  extractNextSteps,
  parseNextSteps,
  prepareNextWorkers,
} from "./next-steps.js";
import { runUserGit } from "./git-branches.js";

vi.mock("@kenkaiiii/gg-engine/internal/core/shared-checkout-guard.js", () => ({
  checkoutRoot: async (dir: string) => dir,
}));
vi.mock("./git-branches.js", () => ({
  worktreePathFor: async (trees: string, _root: string, branch: string) => `${trees}/${branch}`,
  runUserGit: vi.fn(),
}));
vi.mock("./fix-all-git.js", () => ({
  headCommit: async () => "pinned",
  currentBranch: async (dir: string) => dir.slice(7),
}));

const reply = `The following tasks were identified in the review of the application. These are suggested changes, not work already performed.
1. Add the login test.
2. Then run the test.
3. After step 2, update the test notes.
4. Review the README.`;
function setup() {
  const store = createNextSteps();
  const source = store.remember("chat", reply)!;
  const here = vi.fn();
  const launch = vi.fn(async (_dir: string, _branch: string, _prompt: string) => true);
  const caller = {
    here,
    current: () => true,
    busy: () => false,
    prepare: () => prepareNextWorkers("/repo", "/trees", launch),
  };
  return { store, source, here, launch, caller };
}

it("only extracts bounded explicit steps, not prose, code, conditions or dangling links", () => {
  expect(
    extractNextSteps(
      "```\nRun unsafe command\n```\nThen check this\nAfter step 8, test this\nRun this if allowed\nI fixed the bug.",
    ),
  ).toEqual([]);
  expect(extractNextSteps(reply).map((s) => s.after)).toEqual([undefined, 1, 2, undefined]);
  expect(extractNextSteps(reply + "\nReview the README.\nTest this\nTest that")).toHaveLength(5);
  expect(createNextSteps().remember("chat", "Run tests")).toBeUndefined();
});
it("refuses duplicate, out-of-range or unconfirmed background selections", () => {
  const base = { conversationId: "chat", runId: "run", action: "background", selected: [1] };
  expect(parseNextSteps(base)).toBeNull();
  for (const selected of [[1, 1], [0], [6], [], ["1"]])
    expect(parseNextSteps({ ...base, selected, confirmExtraUsage: true })).toBeNull();
});
it("binds a single here send to the conversation and run, using only selected reply text", async () => {
  const { store, source, here, caller } = setup();
  const body = { ...source, action: "here" as const, selected: [2, 1] };
  for (const invalid of [
    { conversationId: "other" },
    { runId: "other" },
    { selected: [2] },
    { selected: [5] },
  ])
    await expect(store.request({ ...body, ...invalid }, caller)).rejects.toThrow();
  await store.request(body, caller);
  await expect(store.request(body, caller)).rejects.toThrow();
  expect(here).toHaveBeenCalledTimes(1);
  expect(here.mock.calls[0][0]).toContain("1. Add the login test.\n2. After step 1: run the test.");
  expect(here.mock.calls[0][0]).not.toContain("README");
});
it("isolates independent tasks and hands edits to successors, blocking on failure", async () => {
  const { store, source, launch, caller } = setup();
  const body = {
    ...source,
    action: "background" as const,
    selected: [4, 3, 2, 1],
    confirmExtraUsage: true as const,
  };
  let finish!: (ok: boolean) => void;
  launch
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValueOnce(true)
    .mockRejectedValueOnce(new Error("failed"));
  const pending = store.request(body, caller);
  await expect(store.request(body, caller)).rejects.toThrow();
  await pending;
  await vi.waitFor(() => expect(launch).toHaveBeenCalledTimes(2));
  expect(launch.mock.calls[0][0]).not.toBe(launch.mock.calls[1][0]);
  finish(true);
  await vi.waitFor(async () =>
    expect(
      (await store.request({ ...source, action: "list" }, caller)).steps.map((s) => s.status),
    ).toEqual(["completed", "failed", "blocked", "completed"]),
  );
  expect(launch).toHaveBeenCalledTimes(3);
  expect(launch.mock.calls[2][0]).toBe(launch.mock.calls[0][0]);
  expect(runUserGit).toHaveBeenCalledTimes(2);
  expect(runUserGit).toHaveBeenCalledWith(
    ["worktree", "add", "-b", launch.mock.calls[0][1], launch.mock.calls[0][0], "pinned"],
    "/repo",
  );
});
it("rechecks the originating window after preparation", async () => {
  const { store, source, caller, launch } = setup();
  const pending = store.request(
    { ...source, action: "background", selected: [1], confirmExtraUsage: true },
    caller,
  );
  caller.current = () => false;
  await expect(pending).rejects.toThrow();
  expect(launch).not.toHaveBeenCalled();
});
