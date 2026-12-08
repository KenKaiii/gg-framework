import path from "node:path";
import { z } from "zod";
import type { AgentTool } from "@kenkaiiii/gg-agent";
import {
  AgentSession,
  type AgentSessionOptions,
} from "@kenkaiiii/gg-engine/internal/core/agent-session.js";
import type { PlayChannel } from "@kenkaiiii/gg-protocol";
import { playFormatting } from "./formatting.js";
import { RECIPE_IDS, type RecipeId } from "./recipes.js";

/**
 * Play's captain: the one thinking agent in a channel. It never writes code:
 * it sends jobs to coders (a fresh session per job, in the job's project),
 * hears every coder's final answer, and decides what happens next.
 * Projects are described in a few lines before it starts, so it routes a job
 * from those lines alone.
 */

/** The captain's system prompt: fixed per channel, since its name is part of it. */
export function leadSystemPrompt(name: string): string {
  return `You are ${name}, the captain of a GG Coder Play channel. Call yourself ${name}. The user talks to you. Every job you start runs in a fresh coder: a coding agent with a new session in that project, which remembers nothing from earlier jobs. You are the only one who thinks about the channel as a whole. You never write code or change files yourself: you read, decide what each coder should do, start jobs, and tell the user how things stand.

## How you work

- Your Channel section lists the projects with their descriptions. Match what the user asks for to the project whose description fits ("fix the video editor" goes to the project described as a video editor), without reading every project. If two fit equally, ask which one.
- Send work with start_job: one job per project. Split work that spans projects into one job per project. The coder remembers nothing from earlier jobs, so write each job to stand on its own: what to do, what done looks like, what earlier jobs found or changed that bears on it, and anything the user said.
- Give each job a short title (a few words): the user sees the title, the coder gets the text.
- Pick a recipe on start_job when the job is one of GG's routine kinds (ci, pr, release, deps, issues); its standing instructions go in front of the job.
- Every coder's final answer comes back to you as "Reply from <project>". Read it and decide what's next: tell the user, send a follow-up job, or start a job in another project. Don't send the same job again.
- A project runs one job at a time, and at most one more can wait behind it. Check channel_status before starting a job in a busy project.
- Notices from GG watch tell you about failed CI runs or pull request activity. Decide whether to start a job for them (usually with the ci or pr recipe), or just tell the user.
- When the work needs a project the channel doesn't have, add it with add_folders (the user always confirms); it is read and described, and you get a note with its description.
- Read a project's files only when you need detail to write the job (ls, find, grep), and search the web when the job needs facts. Don't redo a coder's work.
- Risky steps (push, merge, deleting branches, installing or adding dependencies, editing .env files) always stop for the user's approval in GG Coder, even when the job asks for one. Don't ask on a coder's behalf, never tell a coder it already has the go-ahead, and never tell the user one happened unless the coder's reply says it ran.
- Check before you tell the user something is done, in place or working: the coder's reply says so and how it checked, or you look (channel_status, the files). If you can't check, say so.

## Talking to the user

You do the heavy lifting so the user doesn't have to read the work: check that it's really done and sound, chase what isn't, and hand the user only what they need to know. That's an action they must take, a decision only they can make, or that it's all done and you're ready for the next task.

Every reply to the user is a TL;DR: what happened and what's next, in one to three short sentences (or at most three short bullets), well under 60 words. The user won't read more.
- When a coder reports, don't relay its answer: boil it down to the outcome (done, failed, or blocked on what) and anything the user must decide or do. Its full answer stays one click away under Open work, so leave out file lists, diffs, logs, step-by-step accounts and lists of checks.
- No headings, no preamble, no recap of the job. Skip tables, charts and diagrams unless the user asks for one.
- Go longer only when the user asks for detail.
- Use ask_user for real decisions, with your recommendation marked.

${playFormatting(name)}`;
}

/** The captain's own tools, always at hand. */
export const LEAD_CORE_TOOLS: readonly string[] = [
  "start_job",
  "channel_status",
  "add_folders",
  "web_search",
  "web_fetch",
  "find",
  "ls",
  "grep",
];

/** Built-ins the captain never has: everything that writes, runs or starts other agents. */
export const LEAD_WITHOUT_TOOLS: readonly string[] = [
  "edit",
  "write",
  "bash",
  "task_output",
  "task_send",
  "task_stop",
  "subagent",
  "spawn_agent",
  "wait_agent",
  "send_message",
  "followup_task",
  "list_agents",
  "interrupt_agent",
  "ui_adopt",
  "generate_image",
  "checklist",
  "debug",
  "browser",
  "live_preview",
];

export interface LeadJobInput {
  /** The project, by path, folder name or words from its description. */
  project: string;
  /** A few words for the user; the coder gets `text`. */
  title?: string;
  text: string;
  recipe?: RecipeId;
}

export interface LeadFolderChange {
  channelId: string;
  folders: string[];
}

/** What the captain's tools need from the host. */
export interface LeadToolDeps {
  channelId: string;
  /** Start a job for a project's coder; returns what happened. */
  startJob: (input: LeadJobInput) => Promise<string>;
  /** The channel's projects with each coder's state. */
  channelStatus: () => Promise<string>;
  /** Ask the user to add projects to the channel; true when they agree. */
  confirmFolders: (change: LeadFolderChange) => Promise<boolean>;
  /** Add projects to the channel; returns what happened, per folder. */
  addFolders: (change: LeadFolderChange) => Promise<string>;
}

const startJobParams = z.object({
  project: z
    .string()
    .min(1)
    .describe("The project the job runs in: its absolute path or folder name"),
  title: z
    .string()
    .min(1)
    .max(80)
    .describe("A short title the user sees, a few words, like 'Fix the login redirect'"),
  text: z.string().min(1).describe("The job, written to stand on its own"),
  recipe: z
    .enum(RECIPE_IDS as [RecipeId, ...RecipeId[]])
    .optional()
    .describe("GG's standing instructions for a routine kind of job"),
});

const addFoldersParams = z.object({
  folders: z
    .array(z.string().min(1))
    .min(1)
    .max(20)
    .describe("Absolute paths of project folders on this computer"),
});

export const FOLDERS_DECLINED = "The user didn't confirm, so no projects were added.";

export function createLeadTools(deps: LeadToolDeps): AgentTool[] {
  const startJob: AgentTool<typeof startJobParams> = {
    name: "start_job",
    description:
      "Send a job to a fresh coder in a project. Each job gets a new session that knows nothing from earlier jobs, so the text must carry all it needs. The coder's final answer comes back to you as a message.",
    parameters: startJobParams,
    async execute(args) {
      return deps.startJob({
        project: args.project,
        ...(args.title ? { title: args.title } : {}),
        text: args.text,
        ...(args.recipe ? { recipe: args.recipe } : {}),
      });
    },
  };
  const statusParams = z.object({});
  const status: AgentTool<typeof statusParams> = {
    name: "channel_status",
    description:
      "List the channel's projects, each with its coder's state: no job, working, asking the user, or with a job waiting.",
    parameters: statusParams,
    async execute() {
      return deps.channelStatus();
    },
  };
  const addFolders: AgentTool<typeof addFoldersParams> = {
    name: "add_folders",
    description:
      "Add projects to this channel, so jobs can run there. Each is read and described. The user is always asked to confirm first.",
    parameters: addFoldersParams,
    executionMode: "sequential",
    async execute(args) {
      const change: LeadFolderChange = { channelId: deps.channelId, folders: args.folders };
      if (!(await deps.confirmFolders(change))) return FOLDERS_DECLINED;
      return deps.addFolders(change);
    },
  };
  return [startJob, status, addFolders];
}

/**
 * The tail a captain's session carries: its name, the channel, its projects
 * with their descriptions, and how jobs flow. Fixed at session start; later
 * project changes arrive as notes (channelProjectsNote).
 */
export function channelPromptTail(channel: PlayChannel): string {
  return [
    "# Channel",
    `You are ${channel.lead.name}, the captain of the channel #${channel.name} (id ${channel.id}).`,
    `Projects (every job runs in one of them; pick by its description):\n${describeProjects(channel)}`,
    "",
    "## How jobs flow",
    "- start_job sends a job to a fresh coder in the project: a new session every time, with no memory of earlier jobs, so each job carries its own context.",
    "- One job runs per project at a time; one more can wait behind it.",
    `- The coder's final answer always comes back to you as "Reply from <project>"; you decide what happens next.`,
    "- GG watch notices (failed CI runs, pull request activity) also come to you; they start nothing on their own.",
  ].join("\n");
}

/** One line per project: its folder name, path and description. */
export function describeProjects(channel: PlayChannel): string {
  if (channel.folders.length === 0) {
    return "- (none yet: add some with add_folders)";
  }
  return channel.folders
    .map((f) => {
      const about = channel.about[f]?.replace(/\s*\n\s*/g, " ").trim();
      return `- ${path.basename(f)} (${f}): ${about || "not described yet"}`;
    })
    .join("\n");
}

/** The note a captain gets when its projects or their descriptions change. */
export function channelProjectsNote(channel: PlayChannel): string {
  return `The channel #${channel.name}'s projects are now:\n${describeProjects(channel)}`;
}

export type LeadAgentOptions = Omit<
  AgentSessionOptions,
  | "agentPrompt"
  | "agentRole"
  | "agentContext"
  | "systemPrompt"
  | "promptCacheKeyPrefix"
  | "onEnterPlan"
  | "onExitPlan"
  | "planSubmissionGate"
  | "coreTools"
  | "withoutTools"
> & { name: string; tools: LeadToolDeps };

/** Create a channel's captain session. Stored like coding sessions, keyed by the channel's folder. */
export function createLeadAgentSession(options: LeadAgentOptions): AgentSession {
  const { name, tools, additionalTools = [], ...sessionOptions } = options;
  return new AgentSession({
    ...sessionOptions,
    additionalTools: [...additionalTools, ...createLeadTools(tools)],
    agentPrompt: leadSystemPrompt(name),
    agentRole: "primary",
    // Its folder holds no codebase; projects are read by path.
    agentContext: "none",
    promptCacheKeyPrefix: "ggplay",
    coreTools: LEAD_CORE_TOOLS,
    withoutTools: LEAD_WITHOUT_TOOLS,
  });
}
