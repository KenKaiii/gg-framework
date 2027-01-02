import { describe, expect, it } from "vitest";
import type { AgentDefinition } from "../core/agents.js";
import { getSupportedThinkingLevels } from "@kenkaiiii/gg-core";
import {
  boundSubAgentOutput,
  childSubAgentEnv,
  currentSubAgentDepth,
  renderAgentRoster,
  SUB_AGENT_BLOCKING_OUTPUT_CHARS,
  resolveAgentDefinition,
  selectSubAgent,
  spawnedTasks,
  subAgentCacheKey,
} from "./subagent-shared.js";

function agent(overrides: Partial<AgentDefinition> & { name: string }): AgentDefinition {
  return {
    description: `${overrides.name} agent`,
    tools: ["read"],
    systemPrompt: "Do the task.",
    source: "bundled",
    ...overrides,
  };
}

describe("childSubAgentEnv", () => {
  it("hands a session's extra environment to children and to their children", () => {
    const child = childSubAgentEnv({ PATH: "/bin" }, { GG_PLAY_HELPER: "1" });
    expect(child).toMatchObject({ PATH: "/bin", GG_PLAY_HELPER: "1" });
    const grandchild = childSubAgentEnv(child);
    expect(grandchild.GG_PLAY_HELPER).toBe("1");
    expect(currentSubAgentDepth(grandchild)).toBe(2);
  });
});

describe("spawnedTasks", () => {
  it.each([
    [
      "a batch call",
      {
        tasks: [
          { task_name: "a", task: "one" },
          { task_name: "b", task: "two", agent: "owl" },
        ],
      },
      [
        { task_name: "a", task: "one" },
        { task_name: "b", task: "two", agent: "owl" },
      ],
    ],
    [
      "a call saved before batch launch",
      { task_name: "scan", task: "inspect", agent: "owl" },
      [{ task_name: "scan", task: "inspect", agent: "owl" }],
    ],
    ["malformed args", null, [{}]],
    ["an empty task list", { tasks: [] }, [{}]],
    ["non-string fields", { tasks: [{ task_name: 7, task: "x" }, "junk"] }, [{ task: "x" }]],
  ])("reads %s", (_label, args, expected) => {
    expect(spawnedTasks(args)).toEqual(expected);
  });
});

describe("selectSubAgent", () => {
  it.each([
    ["an inheriting child", agent({ name: "worker" }), "claude-fable-5-2-fast"],
    [
      "an agent file naming the paid tier",
      agent({ name: "pinned", model: "claude-fable-5-2-fast" }),
      "claude-fable-5-2",
    ],
  ])("never starts %s on a model that spends real money", (_label, definition, parentModel) => {
    expect(selectSubAgent([definition], definition.name, "anthropic", parentModel).model).toBe(
      "claude-fable-5-2",
    );
  });

  it("keeps a plan-usage fast tier (Codex) on the parent model", () => {
    const definition = agent({ name: "worker" });
    expect(selectSubAgent([definition], "worker", "openai", "gpt-6-luna-fast").model).toBe(
      "gpt-6-luna-fast",
    );
  });

  it.each([
    ["inherit", agent({ name: "worker", tools: ["read", "bash"], model: "inherit" })],
    ["no model policy", agent({ name: "researcher", tools: ["read", "grep", "web_fetch"] })],
    ["legacy fast", agent({ name: "owl", model: "fast" })],
  ])("keeps a %s agent on the parent model", (_label, definition) => {
    // Regression: `fast` (and, before that, inferred read-only agents) were
    // silently routed to a weaker sibling model (Haiku, Luna, flash-lite).
    expect(selectSubAgent([definition], definition.name, "openai", "gpt-6.2-sol").model).toBe(
      "gpt-6.2-sol",
    );
  });

  it.each([
    ["anthropic", "claude-opus-5-6"],
    ["gemini", "gemini-3.8-flash"],
    ["glm", "glm-5.3"],
    ["deepseek", "deepseek-v4-pro"],
  ] as const)(
    "runs every %s %s sub-agent at the parent's thinking level, including off",
    (provider, parentModel) => {
      const levels = getSupportedThinkingLevels(provider, parentModel);
      const agents = [
        agent({ name: "worker", tools: ["read", "bash"], model: "inherit" }),
        agent({ name: "researcher" }),
      ];

      expect(levels.length).toBeGreaterThan(0);
      for (const name of ["worker", "researcher", undefined]) {
        for (const level of levels) {
          expect(
            selectSubAgent(agents, name, provider, parentModel, level).thinkingLevel,
            `${name} ${level}`,
          ).toBe(level);
        }
        expect(selectSubAgent(agents, name, provider, parentModel).thinkingLevel).toBeUndefined();
      }
    },
  );

  it.each(["low", "medium", "high", "xhigh", "max", "ultra", undefined] as const)(
    "inherits OpenAI reasoning %s for named and unnamed agents",
    (thinkingLevel) => {
      const agents = [
        agent({ name: "worker", model: "inherit" }),
        agent({ name: "owl", model: "fast" }),
      ];
      for (const model of ["gpt-6.3-astra", "gpt-6.2-sol"]) {
        for (const name of ["worker", "owl", undefined]) {
          expect(selectSubAgent(agents, name, "openai", model, thinkingLevel).thinkingLevel).toBe(
            thinkingLevel,
          );
        }
      }
    },
  );

  it("caps inherited Ultra for a pinned OpenAI model without Ultra", () => {
    const pinned = agent({ name: "pinned", model: "gpt-6-luna" });
    expect(selectSubAgent([pinned], "pinned", "openai", "gpt-6.2-sol", "ultra")).toMatchObject({
      model: "gpt-6-luna",
      thinkingLevel: "max",
    });
  });

  it("uses the floor rather than the ceiling when a pinned model does not support low", () => {
    const pinned = agent({ name: "pinned", model: "gpt-5.5" });
    expect(selectSubAgent([pinned], "pinned", "openai", "gpt-6.2-sol", "low").thinkingLevel).toBe(
      "medium",
    );
  });

  it("runs a Claude reviewer at the parent's level, not the lowest", () => {
    // Children used to run Claude at "low", so a /commit reviewer skimmed the
    // file list and replied CLEAR without reading the diff.
    expect(selectSubAgent([], undefined, "anthropic", "claude-opus-5-6", "max").thinkingLevel).toBe(
      "max",
    );
  });

  it("steps a pinned model down to its nearest level, never above the parent", () => {
    const pinned = agent({ name: "pinned", model: "claude-opus-4-6" });
    expect(
      selectSubAgent([pinned], "pinned", "anthropic", "claude-opus-5-6", "xhigh"),
    ).toMatchObject({ model: "claude-opus-4-6", thinkingLevel: "high" });
  });

  it("gives a sub-agent on a model that cannot reason no thinking level", () => {
    expect(
      selectSubAgent([], undefined, "huggingface", "moonshotai/Kimi-K2.7-Code").thinkingLevel,
    ).toBeUndefined();
  });

  it("honours an explicit model id, at its lowest level when the parent's is below it", () => {
    const pinned = agent({ name: "pinned", model: "claude-retired-model" });
    const pinnedLowest = getSupportedThinkingLevels("anthropic", "claude-retired-model")[0];
    // A retired model's ladder differs from Opus's, so this proves the rung follows the
    // model the child runs on, not the parent.
    expect(pinnedLowest).not.toBe(getSupportedThinkingLevels("anthropic", "claude-opus-5-6")[0]);

    expect(selectSubAgent([pinned], "pinned", "anthropic", "claude-opus-5-6", "low")).toMatchObject(
      {
        model: "claude-retired-model",
        thinkingLevel: pinnedLowest,
      },
    );
  });

  it("falls back to the parent model for an unnamed agent", () => {
    expect(selectSubAgent([], undefined, "openai", "gpt-6.2-sol").model).toBe("gpt-6.2-sol");
  });
});

describe("renderAgentRoster", () => {
  it("lists every agent with its routing description", () => {
    const roster = renderAgentRoster([
      agent({ name: "owl", description: "Traces call chains" }),
      agent({ name: "bee", description: "Implements a scoped change" }),
    ]);

    expect(roster).toContain("Available named agents:");
    expect(roster).toContain("- owl: Traces call chains");
    expect(roster).toContain("- bee: Implements a scoped change");
  });

  it("says so when there is nothing to route to", () => {
    expect(renderAgentRoster([])).toContain("No named agents configured.");
  });
});

describe("resolveAgentDefinition", () => {
  it("stays case-insensitive (regression)", () => {
    const agent: AgentDefinition = {
      name: "Scout",
      description: "Recon",
      tools: ["read"],
      systemPrompt: "Scout it.",
      source: "bundled",
    };

    expect(resolveAgentDefinition([agent], "scout")).toBe(agent);
    expect(resolveAgentDefinition([agent], "SCOUT")).toBe(agent);
    expect(resolveAgentDefinition([agent], "Scout")).toBe(agent);
    expect(resolveAgentDefinition([agent], "missing")).toBeUndefined();
  });
});

describe("subAgentCacheKey", () => {
  it("shares routing within one model and named-agent family", () => {
    expect(subAgentCacheKey("parent", "gpt-6-luna", "owl")).toBe("parent:subagent:gpt-6-luna:owl");
    expect(subAgentCacheKey("parent", "gpt-6-luna", "owl")).toBe(
      subAgentCacheKey("parent", "gpt-6-luna", "owl"),
    );
  });

  it("partitions unrelated model and prompt families", () => {
    const owl = subAgentCacheKey("parent", "gpt-6-luna", "owl");
    expect(subAgentCacheKey("parent", "gpt-6.2-sol", "owl")).not.toBe(owl);
    expect(subAgentCacheKey("parent", "gpt-6-luna", "bee")).not.toBe(owl);
  });

  it("stays unset when the parent has no stable cache identity", () => {
    expect(subAgentCacheKey(undefined, "gpt-6-luna", "owl")).toBeUndefined();
    expect(subAgentCacheKey("parent", "gpt-6-luna", "owl", "w1")).toBe(
      "parent:subagent:gpt-6-luna:owl:w1",
    );
  });
});

describe("boundSubAgentOutput", () => {
  const report = [
    "ANSWER: the bug is in parse()",
    ...Array.from({ length: 900 }, (_, i) => `detail ${i}`),
  ].join("\n");

  it("keeps the head of a long report so the answer survives", () => {
    const out = boundSubAgentOutput(report);
    expect(out.startsWith("ANSWER: the bug is in parse()")).toBe(true);
    expect(out).not.toContain("detail 899");
    expect(out).toContain("showing first 500");
  });

  it("caps the blocking path at the wait_agent budget and names the full output", () => {
    const huge = `ANSWER first\n${"x".repeat(200)}\n`.repeat(400);
    const out = boundSubAgentOutput(huge, {
      maxChars: SUB_AGENT_BLOCKING_OUTPUT_CHARS,
      fullOutputPath: "/tmp/full.txt",
    });
    expect(out.length).toBeLessThan(SUB_AGENT_BLOCKING_OUTPUT_CHARS + 200);
    expect(out.startsWith("ANSWER first")).toBe(true);
    expect(out).toContain("full output: /tmp/full.txt");
  });

  it("leaves short output untouched", () => {
    expect(boundSubAgentOutput("done")).toBe("done");
    expect(boundSubAgentOutput("")).toBe("(no output)");
  });
});
