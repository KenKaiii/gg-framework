import type http from "node:http";
import { log } from "@kenkaiiii/gg-core";
import {
  removeServer,
  getServer,
  parseMcpInput,
  MCPClientManager,
  McpOAuthStore,
  type MCPScope,
} from "@kenkaiiii/gg-engine/internal/core/mcp/index.js";
import { readBody, json } from "./http.js";
import { buildMcpRows } from "./mcp-rows.js";
import { handleMcpImportRoutes } from "./mcp-import-routes.js";
import { saveMcpServers } from "./mcp-save.js";
import type { SessionRouteContext } from "./route-context.js";

export function handleMcpRoutes(
  ctx: SessionRouteContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: string,
  method: string,
): boolean {
  if (handleMcpImportRoutes(ctx, req, res, url, method)) return true;

  // ── MCP server management (mirrors `ggcoder mcp`) ──────────────────
  // `targetCwd` (project scope) overrides the window cwd so a server can be
  // added/removed for ANY discovered project, not just this window's. Global
  // scope ignores it (always ~/.gg/mcp.json).
  if (method === "GET" && (url === "/mcp" || url.startsWith("/mcp?"))) {
    const targetCwd = new URL(url, `http://${ctx.host}`).searchParams.get("cwd") ?? ctx.cwd;
    void buildMcpRows(targetCwd, ctx.paths.settingsFile)
      .then(async (servers) => {
        // The probe owns a temporary client. Open sessions need their own live tools.
        await Promise.all(
          servers.map(async (server) => {
            if (!server.ok) return;
            const changes = await ctx.syncMcpServer(server.name, {
              scope: server.scope,
              cwd: targetCwd,
            });
            const failed = [...changes.values()].find(
              (change) => change && !change.connected && !change.removed,
            );
            if (failed) {
              server.ok = false;
              server.toolCount = 0;
              server.requiresAuth = failed.requiresAuth;
              server.error = "An open session couldn't reconnect. Try Refresh again.";
            }
          }),
        );
        json(res, 200, { servers });
      })
      .catch((err) => {
        log("ERROR", "app-sidecar", "buildMcpRows failed", {
          message: err instanceof Error ? err.message : String(err),
        });
        json(res, 200, { servers: [] });
      });
    return true;
  }

  if (method === "POST" && url === "/mcp/add") {
    void readBody(req, res).then(async (raw) => {
      if (raw === null) return;
      let line: string;
      let scopeValue: string;
      let bodyCwd: string | undefined;
      try {
        const body = JSON.parse(raw) as {
          line?: string;
          scope?: string;
          cwd?: string;
        };
        line = body.line ?? "";
        scopeValue = body.scope ?? "global";
        bodyCwd = body.cwd;
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      const scope: MCPScope = scopeValue === "project" ? "project" : "global";
      if (scope === "project" && !bodyCwd) {
        json(res, 400, { error: "project scope requires a project (cwd)." });
        return;
      }
      const targetCwd = bodyCwd ?? ctx.cwd;
      const parsed = parseMcpInput(line);
      if (!parsed.ok) {
        json(res, 400, { error: parsed.error });
        return;
      }
      try {
        // Pasted lines overwrite a same-named server, as `claude mcp add` does.
        const added = await saveMcpServers(ctx, parsed.value.servers, scope, targetCwd, true);
        const first = added.find((a) => a.ok);
        if (!first) {
          json(res, 400, { error: added[0]?.error ?? "Nothing was added." });
          return;
        }
        // The first server's fields keep older callers working; `added` lists them all.
        json(res, 200, {
          ok: true,
          name: first.name,
          connected: first.connected,
          toolCount: first.toolCount,
          error: first.error,
          requiresAuth: first.requiresAuth,
          added,
        });
      } catch (err) {
        // Guards the persist step so a write failure returns a 500 instead of
        // an unhandled rejection that would crash the sidecar.
        json(res, 500, {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    });
    return true;
  }

  if (method === "POST" && url === "/mcp/remove") {
    void readBody(req, res).then(async (raw) => {
      if (raw === null) return;
      let name: string;
      let scopeValue: string;
      let bodyCwd: string | undefined;
      try {
        const body = JSON.parse(raw) as {
          name?: string;
          scope?: string;
          cwd?: string;
        };
        name = body.name ?? "";
        scopeValue = body.scope ?? "global";
        bodyCwd = body.cwd;
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      if (!name.trim()) {
        json(res, 400, { error: "missing server name" });
        return;
      }
      const scope: MCPScope = scopeValue === "project" ? "project" : "global";
      if (scope === "project" && !bodyCwd) {
        json(res, 400, { error: "project scope requires a project (cwd)." });
        return;
      }
      const targetCwd = bodyCwd ?? ctx.cwd;
      const removed = await removeServer(name, scope, targetCwd);
      // Drop any saved OAuth tokens for this server so a re-add starts clean.
      await new McpOAuthStore().clear(name).catch(() => {});
      if (removed) await ctx.syncMcpServer(name);
      json(res, 200, { removed });
    });
    return true;
  }

  // Interactive OAuth login for a remote (HTTP) MCP server. The browser is
  // opened by the webview in response to the broadcast `mcp_auth_url` event;
  // progress + outcome stream via `mcp_auth_done` /
  // `mcp_auth_error`. Responds 202 immediately and runs the flow in the
  // background (the browser round-trip can take a while).
  if (method === "POST" && url === "/mcp/login") {
    void readBody(req, res).then(async (raw) => {
      if (raw === null) return;
      let name: string;
      let scopeValue: string;
      let bodyCwd: string | undefined;
      try {
        const body = JSON.parse(raw) as { name?: string; scope?: string; cwd?: string };
        name = body.name ?? "";
        scopeValue = body.scope ?? "global";
        bodyCwd = body.cwd;
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      if (!name.trim()) {
        json(res, 400, { error: "missing server name" });
        return;
      }
      const scope: MCPScope = scopeValue === "project" ? "project" : "global";
      const targetCwd = bodyCwd ?? ctx.cwd;
      const scoped = await getServer(name, targetCwd);
      if (!scoped || scoped.scope !== scope) {
        json(res, 404, { error: `No "${name}" server found.` });
        return;
      }
      if (!scoped.config.url) {
        json(res, 400, { error: "Login is only supported for HTTP MCP servers." });
        return;
      }
      json(res, 202, { accepted: true });
      const manager = new MCPClientManager();
      try {
        const result = await manager.login(scoped.config, (authUrl) => {
          ctx.broadcast("mcp_auth_url", { name, url: authUrl });
        });
        if (result.ok) {
          ctx.broadcast("mcp_auth_done", { name, toolCount: result.toolCount });
          // Signed in: sessions that couldn't connect before retry now.
          void ctx.syncMcpServer(name);
        } else {
          ctx.broadcast("mcp_auth_error", { name, message: result.error ?? "Login failed." });
        }
      } catch (err) {
        ctx.broadcast("mcp_auth_error", {
          name,
          message: err instanceof Error ? err.message : String(err),
        });
      } finally {
        await manager.dispose().catch(() => {});
      }
    });
    return true;
  }

  return false;
}
