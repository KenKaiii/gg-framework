import path from "node:path";
import { loadSavedSettings, projectScopeAllowed } from "@kenkaiiii/gg-engine/internal/config.js";
import type {
  AgentSession,
  McpServerChange,
} from "@kenkaiiii/gg-engine/internal/core/agent-session.js";
import { log } from "@kenkaiiii/gg-core";
import {
  loadServers,
  type MCPScope,
  type MCPServerConfig,
} from "@kenkaiiii/gg-engine/internal/core/mcp/index.js";

export interface McpReadyProbe {
  scope: MCPScope;
  cwd: string;
}

/**
 * One server's config as a session in `cwd` would load it at startup:
 * project scope wins over global, and project servers count only when the
 * project is trusted (same rule as getAllMcpServers).
 */
export async function effectiveMcpServer(
  name: string,
  cwd: string,
  settingsFile: string,
  probe?: McpReadyProbe,
): Promise<MCPServerConfig | undefined> {
  if (probe?.scope === "project" && path.resolve(probe.cwd) !== path.resolve(cwd)) return;
  const settings = loadSavedSettings(settingsFile);
  const allowProject = projectScopeAllowed(
    settings.trustProjectMcpServers,
    settings.trustedProjects,
    cwd,
  );
  const scoped = await loadServers(cwd);
  return scoped.find(
    (s) =>
      s.config.name === name &&
      (!probe || s.scope === probe.scope) &&
      (allowProject || s.scope !== "project"),
  )?.config;
}

/**
 * Bring every open window's session in line with the saved config for one
 * server, so an add/remove takes effect without a restart. Per session id:
 * what changed there, or null when nothing did. Never throws.
 */
export async function syncMcpServerAcross(
  targets: Iterable<{ id: string; cwd: string; session: AgentSession }>,
  name: string,
  settingsFile: string,
  probe?: McpReadyProbe,
): Promise<Map<string, McpServerChange | null>> {
  // Entries keep the targets' order, not the order the sessions finish in.
  const entries = await Promise.all(
    [...targets].map(async (target): Promise<[string, McpServerChange | null]> => {
      try {
        if (probe && !target.session.needsMcpRetry(name)) return [target.id, null];
        const config = await effectiveMcpServer(name, target.cwd, settingsFile, probe);
        // A Settings probe may revive an existing connection, never add or remove one.
        if (probe) return [target.id, config ? await target.session.retryMcpServer(config) : null];
        return [target.id, await target.session.applyMcpServerChange(name, config)];
      } catch (err) {
        log("WARN", "app-sidecar", "mcp live sync failed", {
          name,
          message: err instanceof Error ? err.message : String(err),
        });
        return [target.id, null];
      }
    }),
  );
  return new Map(entries);
}
