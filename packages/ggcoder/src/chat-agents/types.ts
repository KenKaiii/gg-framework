import type { ChatAgentId } from "@kenkaiiii/gg-protocol";
export type { ChatAgentId };

export const CHAT_AGENT_IDS = [
  "general",
  "therapist",
  "research",
] as const satisfies readonly ChatAgentId[];
// Fails to compile, naming the value, if the protocol gains one this list lacks.
type MissingChatAgentId = Exclude<ChatAgentId, (typeof CHAT_AGENT_IDS)[number]>;
const _allChatAgentIds: [MissingChatAgentId] extends [never] ? true : MissingChatAgentId = true;

export function parseChatAgentId(value: unknown): ChatAgentId {
  return typeof value === "string" && CHAT_AGENT_IDS.includes(value as ChatAgentId)
    ? (value as ChatAgentId)
    : "general";
}
