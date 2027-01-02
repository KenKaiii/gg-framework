import { describe, expect, it, vi } from "vitest";
import type { AgentTool, ToolContext } from "@kenkaiiii/gg-agent";
import {
  createAskUserBridge,
  type AskUserRequest,
  type AskUserResult,
} from "@kenkaiiii/gg-engine/internal/core/ask-user.js";
import type { PlayRiskyKind } from "@kenkaiiii/gg-protocol";
import { createRiskyGate, PLAY_HELPER_ENV, playHelperGate } from "./risky-gate.js";

const context = {} as ToolContext;

function bash() {
  const execute = vi.fn(async () => "ran");
  return { execute, tool: { name: "bash", execute } as unknown as AgentTool };
}

function setup(answers: string[], allowed: PlayRiskyKind[] = []) {
  const asked: AskUserRequest[] = [];
  const { execute, tool } = bash();
  const gated = createRiskyGate({
    cwd: "/work/web",
    project: "web",
    channelAllows: async (kind) => allowed.includes(kind),
    ask: async (request): Promise<AskUserResult> => {
      asked.push(request);
      return { action: "answer", answers: { approve: answers.shift() ?? "reject" } };
    },
    onAnswered: () => {},
    log: () => {},
  }).wrap(tool);
  return { asked, execute, run: (command: string) => gated.execute({ command }, context) };
}

describe("createRiskyGate", () => {
  it("runs safe steps unasked and holds risky ones for the user", async () => {
    const { asked, execute, run } = setup(["reject", "once"]);
    expect(await run("pnpm test")).toBe("ran");
    expect(asked).toHaveLength(0);
    expect(await run("echo A=1 >> .env")).toContain("didn't approve editing .env");
    expect(execute).toHaveBeenCalledTimes(1);
    expect(await run("echo A=1 >> .env")).toBe("ran");
    expect(asked).toHaveLength(2);
  });

  it("still asks about the push when only installs are allowed", async () => {
    // Regression: only the first step on the line was checked, so the push ran unasked.
    const { asked, execute, run } = setup(["reject"], ["install"]);
    expect(await run("pnpm add zod")).toBe("ran");
    expect(await run("pnpm add zod && git push")).toContain("didn't approve git push");
    expect(asked.map((r) => r.questions[0]?.question)).toEqual(["Allow the web coder: git push?"]);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("allows every kind it named when the answer is this job", async () => {
    const { asked, run } = setup(["job"]);
    await run("pnpm add zod && git push");
    expect(asked[0]?.questions[0]?.question).toBe(
      "Allow the web coder: installing zod (pnpm add) and git push?",
    );
    await run("git push");
    await run("npm update");
    expect(asked).toHaveLength(1);
  });
});

/** The gate on the real ask bridge, with every question left unanswered at first. */
function setupUnanswered() {
  const ids: string[] = [];
  const notes: Array<string | undefined> = [];
  const bridge = createAskUserBridge({
    broadcast: (prompt) => ids.push(prompt.id),
    timeoutMs: 0,
    onLateAnswer: (late) => notes.push(gate.lateAnswer(late)),
  });
  const { execute, tool } = bash();
  const gate = createRiskyGate({
    cwd: "/work/web",
    project: "web",
    channelAllows: async () => false,
    ask: (request) => bridge.park(request),
    onAnswered: () => {},
    log: () => {},
  });
  const gated = gate.wrap(tool);
  return {
    asked: ids,
    execute,
    notes,
    bridge,
    run: (command: string) => gated.execute({ command }, context),
    answerLate: (approve: string) =>
      bridge.settle(ids.at(-1) ?? "", { action: "answer", answers: { approve } }),
  };
}

describe("a late answer to a risky step", () => {
  // Regression: a yes after the deadline was only relayed as text, so the coder's retry asked again.
  it("lets every step of that kind run when it says this job", async () => {
    const { asked, execute, notes, run, answerLate } = setupUnanswered();
    const blocked = await run("gh pr merge 27 --squash");
    expect(blocked).toContain("the user hasn't answered yet");
    expect(blocked).toContain("waiting for their approval");
    expect(execute).not.toHaveBeenCalled();
    answerLate("job");
    expect(notes[0]).toContain("it won't ask again");
    expect(await run("gh pr merge 27 --squash; echo $?")).toBe("ran");
    expect(asked).toHaveLength(1);
    // Another kind still asks.
    expect(await run("git push")).toContain("hasn't answered yet");
    expect(asked).toHaveLength(2);
  });

  it("lets only the approved call run, one time, when it says once", async () => {
    const { asked, execute, notes, run, answerLate } = setupUnanswered();
    await run("gh pr merge 27 --squash");
    answerLate("once");
    expect(notes[0]).toContain("gh pr merge 27 --squash");
    expect(await run("gh pr merge 27 --squash")).toBe("ran");
    expect(asked).toHaveLength(1);
    expect(await run("gh pr merge 27 --squash")).toContain("hasn't answered yet");
    answerLate("once");
    expect(await run("gh pr merge 28 --squash")).toContain("hasn't answered yet");
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("keeps a rejected step blocked", async () => {
    const { asked, execute, notes, run, answerLate } = setupUnanswered();
    await run("git push");
    answerLate("reject");
    expect(notes[0]).toContain("said no to git push");
    await run("git push");
    expect(asked).toHaveLength(2);
    expect(execute).not.toHaveBeenCalled();
  });

  it("leaves other questions' late answers alone", async () => {
    const { asked, bridge, notes } = setupUnanswered();
    await bridge.park({ questions: [{ id: "approve", question: "Ship it?", kind: "confirm" }] });
    bridge.settle(asked[0] ?? "", { action: "answer", answers: { approve: "job" } });
    expect(notes).toEqual([undefined]);
  });
});

describe("playHelperGate", () => {
  it("refuses risky steps inside a coder's helper agent and leaves the rest alone", async () => {
    const gate = playHelperGate("/work/web", { ...PLAY_HELPER_ENV });
    const { execute, tool } = bash();
    const gated = gate!(tool);
    expect(await gated.execute({ command: "git push" }, context)).toContain("(git push)");
    expect(execute).not.toHaveBeenCalled();
    expect(await gated.execute({ command: "pnpm test" }, context)).toBe("ran");
  });

  it("does nothing outside Play", () => {
    expect(playHelperGate("/work/web", {})).toBeUndefined();
  });
});
