import path from "node:path";
import {
  AgentSession,
  type AgentSessionOptions,
} from "@kenkaiiii/gg-engine/internal/core/agent-session.js";
import { CODE_FORMATTING } from "../play-agent/formatting.js";
import { CHAT_AGENT_IDS, type ChatAgentId } from "./types.js";

export type ChatAgentOptions = Omit<
  AgentSessionOptions,
  | "systemPrompt"
  | "promptCacheKeyPrefix"
  | "coreTools"
  | "sessionRootDir"
  | "coderSlashCommands"
  | "selfCorrectionHooks"
  | "projectCustomization"
  | "globalSubagents"
  | "loadExtensions"
  | "orchestrationPrompt"
  | "onEnterPlan"
  | "onExitPlan"
> & {
  sessionsDir: string;
  onAgentChange?: (agentId: ChatAgentId) => void | Promise<void>;
};

/** Folder name of GG Chat's workspace inside the projects root. */
export const CHAT_FOLDER_NAME = "GG Chat";

/** The chat folder for a chat cwd: older windows still point at the projects root. */
export function chatWorkspaceDir(cwd: string): string {
  return path.basename(cwd) === CHAT_FOLDER_NAME ? cwd : path.join(cwd, CHAT_FOLDER_NAME);
}

export function chatAgentSessionsDir(coderSessionsDir: string, agentId: ChatAgentId): string {
  return path.resolve(coderSessionsDir, "..", "chat-sessions", agentId);
}

export function chatSessionOwner(
  sessionsDir: string,
  sessionPath: string,
): ChatAgentId | undefined {
  const file = path.resolve(sessionPath);
  return CHAT_AGENT_IDS.find((id) =>
    file.startsWith(`${chatAgentSessionsDir(sessionsDir, id)}${path.sep}`),
  );
}

/** Kept live in every chat agent, so a handoff never changes the cached tool block. */
const CHAT_CORE_TOOLS = ["web_search", "web_fetch"];

const TOOL_INSTRUCTIONS = `Tools:
- web_search and web_fetch are ready to use.
- More load on demand: call tool_search with what you need (make an image, use a browser, list files, run parallel research agents) before saying you can't do something.`;

const MEMORY_CURATION_INSTRUCTIONS = `Durable memory curation:
General, Therapist and Research share one durable memory, which you curate with remember, update_memory and forget.
- Save without being asked. When the user reveals a lasting fact that will help future chats (who they are, a stable preference, an ongoing project or goal, an important person or date, a recurring constraint, significant health or work context), call remember in that same turn and carry on without announcing it.
- Be selective. Never save one-off task details, conversation summaries, things easily looked up, guesses, passwords or secrets, or passing moods.
- One short, self-contained fact per memory. Update a fact that changed instead of adding a contradiction. Forget what's stale, wrong or duplicated, and whatever they ask you to forget.
- Only claim to remember what's in the current memory block. Its IDs replace any seen earlier in the conversation.
- At the consolidation threshold, merge related facts with update_memory and its forget_ids option, in small batches.`;

const JIWA_CURATION_INSTRUCTIONS = `Jiwa curation:
Jiwa holds lasting instructions for how the chat agents behave: a name or persona the user gave you, voice and formatting, interaction style, boundaries, preferred workflow. All three agents share it; curate it with set_jiwa, update_jiwa and forget_jiwa.
- Save one when the user sets an ongoing preference, including asking you to stop something that annoys them.
- Put facts about the user or their world in durable memory instead.
- One short, self-contained instruction per entry. Update it when it changes, forget it when it's withdrawn, and don't announce it. IDs in the current block replace earlier ones.
- A newer request or a higher-priority instruction always beats Jiwa.`;

const HANDOFF_INSTRUCTIONS = `Agent handoff:
Call delegate_to_agent to hand the entire conversation to another agent; it is not a one-off subtask. Use it when the main need of the conversation clearly shifts, not for a side question or something you can handle well yourself.
- Therapist: emotional support, reflection, coping, relationships, wellbeing.
- Research: gathering evidence, checking sources, comparisons, deep analysis.
- General: broad or everyday topics that no longer need a specialist.`;

export function buildChatAgentSystemPrompt(
  agentId: ChatAgentId,
  rolePrompt: string,
  cwd: string,
  handoffEnabled: boolean,
): string {
  return [
    rolePrompt,
    TOOL_INSTRUCTIONS,
    // Therapist talks in plain prose, so it isn't offered charts and tables.
    ...(agentId === "therapist" ? [] : [CODE_FORMATTING]),
    MEMORY_CURATION_INSTRUCTIONS,
    JIWA_CURATION_INSTRUCTIONS,
    ...(handoffEnabled ? [HANDOFF_INSTRUCTIONS] : []),
    `Skills:\nNew skills go in ${path.join(cwd, ".gg", "skills")} as <name>/SKILL.md with name and description frontmatter. Every GG Chat session and all three chat agents can use them; GG Coder and GG Motion cannot. A new skill loads in the next chat.`,
    [
      "Runtime context:",
      `- Active agent: ${agentId}`,
      // sv-SE prints YYYY-MM-DD in local time; toISOString is a day behind in the morning east of UTC.
      `- Current date: ${new Date().toLocaleDateString("sv-SE")}`,
      `- Workspace root: ${cwd}`,
    ].join("\n"),
  ].join("\n\n");
}

/** Create a chat agent on the shared caching/compaction spine without GG Coder behavior. */
export function createChatAgentSession(
  agentId: ChatAgentId,
  systemPrompt: string,
  options: ChatAgentOptions,
): AgentSession {
  const { sessionsDir, onAgentChange: _onAgentChange, ...sessionOptions } = options;
  const sessionRootDir = chatAgentSessionsDir(sessionsDir, agentId);
  const requestedSession = sessionOptions.sessionId ? path.resolve(sessionOptions.sessionId) : null;
  const resumableSession =
    requestedSession?.startsWith(`${sessionRootDir}${path.sep}`) === true
      ? requestedSession
      : undefined;
  const handoffEnabled = sessionOptions.additionalTools?.some(
    (tool) => tool.name === "delegate_to_agent",
  );

  return new AgentSession({
    ...sessionOptions,
    sessionId: resumableSession,
    // Keep the stable role prompt first so provider prefix caching can reuse it;
    // append only the small per-session context that genuinely changes.
    systemPrompt: buildChatAgentSystemPrompt(
      agentId,
      systemPrompt,
      sessionOptions.cwd,
      handoffEnabled === true,
    ),
    promptCacheKeyPrefix: `ggchat:${agentId}`,
    sessionRootDir,
    coreTools: CHAT_CORE_TOOLS,
    coderSlashCommands: false,
    selfCorrectionHooks: false,
    projectCustomization: false,
    globalSubagents: true,
    loadExtensions: false,
    orchestrationPrompt: false,
  });
}
