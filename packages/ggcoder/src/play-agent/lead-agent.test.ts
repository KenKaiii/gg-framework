import { describe, expect, it, vi } from "vitest";
import type { AgentSessionOptions } from "@kenkaiiii/gg-engine/internal/core/agent-session.js";
import type { PlayChannel } from "@kenkaiiii/gg-protocol";
import {
  FOLDERS_DECLINED,
  LEAD_CORE_TOOLS,
  LEAD_WITHOUT_TOOLS,
  channelProjectsNote,
  channelPromptTail,
  createLeadAgentSession,
  createLeadTools,
  leadSystemPrompt,
  type LeadToolDeps,
} from "./lead-agent.js";

const ctx = { signal: new AbortController().signal, toolCallId: "t1" };

function deps(overrides: Partial<LeadToolDeps> = {}): LeadToolDeps {
  return {
    channelId: "web",
    startJob: vi.fn(async () => "Job started in site."),
    channelStatus: async () => "- site (/work/site): coder idle",
    confirmFolders: vi.fn(async () => true),
    addFolders: vi.fn(async () => "Added /work/site."),
    ...overrides,
  };
}

function tool(tools: ReturnType<typeof createLeadTools>, name: string) {
  const found = tools.find((t) => t.name === name);
  if (!found) throw new Error(`no ${name}`);
  return found;
}

const channel: PlayChannel = {
  id: "web",
  name: "web",
  lead: { name: "Kapitan", critter: { body: "round", ears: "cat", eyes: "big", tint: "sky" } },
  folders: ["/work/site", "/work/api"],
  about: { "/work/site": "A marketing site.\nAstro." },
  jobs: [],
  watch: { ci: true, pr: true },
  projectWatch: {},
  createdAt: "x",
};

describe("Play captain", () => {
  it("never has tools that write, run commands or start agents", () => {
    const session = createLeadAgentSession({
      provider: "anthropic",
      model: "claude-opus-5-5",
      cwd: "/tmp",
      transient: true,
      name: "Kapitan",
      tools: deps(),
    });
    const opts = (session as unknown as { opts: AgentSessionOptions }).opts;
    for (const name of ["edit", "write", "bash", "spawn_agent", "subagent"]) {
      expect(opts.withoutTools).toContain(name);
    }
    expect(opts.withoutTools).toEqual(LEAD_WITHOUT_TOOLS);
    expect(opts.coreTools).toEqual(LEAD_CORE_TOOLS);
    expect(opts.agentRole).toBe("primary");
    expect(opts.promptCacheKeyPrefix).toBe("ggplay");
    expect(opts.agentPrompt).toBe(leadSystemPrompt("Kapitan"));
    expect((opts.additionalTools ?? []).map((t) => t.name)).toEqual([
      "start_job",
      "channel_status",
      "add_folders",
    ]);
  });

  it("goes by its own name and decides after every reply", () => {
    const prompt = leadSystemPrompt("Taichō");
    expect(prompt).toContain("You are Taichō");
    expect(prompt).toContain("never write code");
    expect(prompt).toContain('"Reply from <project>"');
    expect(prompt).toContain("without reading every project");
    // Every job is a fresh coder, so jobs carry their own context.
    expect(prompt).toContain("remembers nothing from earlier jobs");
    // The user gets a TL;DR of each reply, not the coder's whole answer.
    expect(prompt).toContain("TL;DR");
    expect(prompt).toContain("don't relay its answer");
    expect(prompt).toContain("heavy lifting");
    expect(prompt).toContain("write each job to stand on its own");
    expect(prompt).toContain("Give each job a short title");
    // Risky steps are enforced by GG Coder, and claims get checked first.
    expect(prompt).toContain("always stop for the user's approval in GG Coder");
    expect(prompt).toContain("Check before you tell the user something is done");
    expect(prompt).toContain("## Formatting");
    expect(prompt).toContain("exactly ✓ or — in each option cell");
    expect(prompt).toContain("```chart\ntype: bar");
    expect(prompt).toContain("Types that draw: bar, line, area, pie");
    expect(prompt).toContain("don't repeat its values in a table");
    expect(prompt).toContain("no scripts and nothing loaded from the network");
    expect(prompt).toContain("Math in $…$ inline");
    expect(prompt).toContain("Name agents as @name (you are @Taichō)");
    expect(prompt).not.toMatch(/teammate|hire/i);
  });

  it("starts a job with its project and recipe", async () => {
    const d = deps();
    const result = await tool(createLeadTools(d), "start_job").execute(
      {
        project: "site",
        title: "Fix the build",
        text: "Fix the build: CI fails on lint.",
        recipe: "ci",
      },
      ctx,
    );
    expect(result).toBe("Job started in site.");
    expect(d.startJob).toHaveBeenCalledWith({
      project: "site",
      title: "Fix the build",
      text: "Fix the build: CI fails on lint.",
      recipe: "ci",
    });
    await tool(createLeadTools(d), "start_job").execute({ project: "api", text: "Go" }, ctx);
    expect(d.startJob).toHaveBeenLastCalledWith({ project: "api", text: "Go" });
  });

  it("reports the channel's status", async () => {
    expect(await tool(createLeadTools(deps()), "channel_status").execute({}, ctx)).toContain(
      "coder idle",
    );
  });

  it("adds projects to its channel only once the user confirms", async () => {
    const d = deps({ confirmFolders: vi.fn(async () => false) });
    expect(
      await tool(createLeadTools(d), "add_folders").execute({ folders: ["/work/site"] }, ctx),
    ).toBe(FOLDERS_DECLINED);
    expect(d.addFolders).not.toHaveBeenCalled();
    const yes = deps();
    expect(
      await tool(createLeadTools(yes), "add_folders").execute({ folders: ["/work/site"] }, ctx),
    ).toBe("Added /work/site.");
    expect(yes.addFolders).toHaveBeenCalledWith({ channelId: "web", folders: ["/work/site"] });
  });

  it("tells the captain its name, its projects and how jobs flow", () => {
    const tail = channelPromptTail(channel);
    expect(tail).toContain("You are Kapitan, the captain of the channel #web (id web)");
    expect(tail).toContain("- site (/work/site): A marketing site. Astro.");
    expect(tail).toContain("- api (/work/api): not described yet");
    expect(tail).toContain('"Reply from <project>"');
    expect(tail).toContain("a fresh coder in the project: a new session every time");
    expect(channelProjectsNote({ ...channel, folders: [] })).toContain("none yet");
  });
});
