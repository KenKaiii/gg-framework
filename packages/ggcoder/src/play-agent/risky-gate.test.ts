import { describe, expect, it, vi } from "vitest";
import type { AgentTool, ToolContext } from "@kenkaiiii/gg-agent";
import type { AskUserRequest, AskUserResult } from "@kenkaiiii/gg-engine/internal/core/ask-user.js";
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
  })(tool);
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
