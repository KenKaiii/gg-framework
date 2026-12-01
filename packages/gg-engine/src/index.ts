// Tools
export {
  createTools,
  createReadTool,
  createWriteTool,
  createEditTool,
  createBashTool,
  createFindTool,
  createGrepTool,
  createLsTool,
  createSourcePathTool,
} from "./tools/index.js";

// System prompt
export { buildSystemPrompt } from "./system-prompt.js";

// Session (legacy — still usable)
export {
  createSession,
  loadSession,
  listSessions,
  getMostRecentSession,
  persistMessage,
} from "./session.js";

// Core
export {
  EventBus,
  AgentSession,
  SessionManager,
  SettingsManager,
  AuthStorage,
  SlashCommandRegistry,
  ExtensionLoader,
  MODELS,
  getModel,
  getModelsForProvider,
  getDefaultModel,
  getContextWindow,
  usesOpenAICodexTransport,
  getMaxThinkingLevel,
  getDefaultThinkingLevel,
  getNextThinkingLevel,
  getSupportedThinkingLevels,
  isThinkingLevelSupported,
  shouldCompact,
  compact,
  discoverSkills,
  estimateTokens,
  estimateConversationTokens,
} from "./core/index.js";

// Config
export { APP_NAME, VERSION, getAppPaths, ensureAppDirs } from "./config.js";

// Project discovery (shared with the gg-app sidecar)
export {
  discoverProjects,
  listRecentSessions,
  type DiscoveredProject,
  type ProjectSource,
  type RecentSession,
} from "./core/project-discovery.js";

// Types
export type {
  CliConfig,
  SessionHeader as LegacySessionHeader,
  SessionMessageEntry,
  SessionEntry as LegacySessionEntry,
  SessionInfo as LegacySessionInfo,
} from "./types.js";

export type {
  AgentSessionOptions,
  AgentSessionState,
  BusEventMap,
  ContextWindowOptions,
  ModelInfo,
  Settings,
  SlashCommand,
  SlashCommandContext,
  Skill,
  Extension,
  ExtensionContext,
  CompactionResult,
  SessionEntry,
  SessionInfo,
  SessionHeader,
} from "./core/index.js";

// Web tools
export {
  createWebFetchTool,
  MAX_FETCH_LENGTH,
  type GuardUrl,
  type WebFetchToolOptions,
} from "./tools/web-fetch.js";
export { createWebSearchTool } from "./tools/web-search.js";
export {
  runSideWebSearch,
  runSideWebSearchViaClaudeCode,
  SIDE_SEARCH_MODEL,
  type SideWebSearch,
  type SideSearchRequest,
  type SideSearchResult,
  type SideSearchCredentials,
} from "./tools/side-web-search.js";
export type { ClaudeCodeProcess } from "./core/claude-code/complete.js";
export type { GetNetworkPolicy, NetworkPolicy } from "./core/network-guard.js";

// MCP client, server config and OAuth
export * from "./core/mcp/index.js";

// Helpers
export { openBrowser } from "./utils/open-browser.js";
