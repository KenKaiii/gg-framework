import {
  addServer,
  McpOAuthStore,
  type MCPScope,
  type MCPServerConfig,
} from "@kenkaiiii/gg-engine/internal/core/mcp/index.js";
import type { McpAddedServer } from "@kenkaiiii/gg-protocol";
import { probeMcp } from "./mcp-rows.js";
import type { SessionRouteContext } from "./route-context.js";

export interface McpServerToSave {
  config: MCPServerConfig;
  /** OAuth client secret from the pasted line; never written to mcp.json. */
  clientSecret?: string;
}

/**
 * Save servers to one scope, then probe each and load it into open windows.
 * A failed probe never blocks the save; a failed save (name taken without
 * `overwrite`) is reported per server. Results keep the input order.
 */
export async function saveMcpServers(
  ctx: SessionRouteContext,
  servers: McpServerToSave[],
  scope: MCPScope,
  targetCwd: string,
  overwrite: boolean,
): Promise<McpAddedServer[]> {
  const results: McpAddedServer[] = [];
  const saved: number[] = [];
  for (const [i, { config }] of servers.entries()) {
    const r = await addServer(config, scope, targetCwd, overwrite);
    if (r.ok) saved.push(i);
    results[i] = { name: config.name, ok: r.ok, connected: false, toolCount: 0 };
    if (!r.ok) results[i]!.error = r.error;
  }
  // Adding a project-scope server is an explicit trust signal: the user chose
  // to put it in this repo's .gg/mcp.json, so its project servers may connect.
  if (scope === "project" && saved.length > 0) await ctx.session.trustProject(targetCwd);
  await Promise.all(
    saved.map(async (i) => {
      const { config, clientSecret } = servers[i]!;
      if (config.oauth?.clientId) {
        await new McpOAuthStore().setClient(config.name, config.oauth.clientId, clientSecret);
      }
      const probe = await probeMcp(config);
      // Open windows load it now; the reply doesn't wait on a second connect.
      void ctx.syncMcpServer(config.name);
      void ctx.trophies.count("mcpServersAdded", ctx.sessionId);
      results[i] = {
        name: config.name,
        ok: true,
        connected: probe.ok,
        toolCount: probe.toolCount,
        error: probe.error,
        requiresAuth: probe.requiresAuth,
      };
    }),
  );
  return results;
}
