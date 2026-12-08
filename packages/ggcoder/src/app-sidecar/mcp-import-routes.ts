import type http from "node:http";
import os from "node:os";
import { log } from "@kenkaiiii/gg-core";
import {
  findForeignMcpServers,
  loadServers,
  FOREIGN_APP_LABELS,
  type ForeignMcpServer,
  type MCPScope,
} from "@kenkaiiii/gg-engine/internal/core/mcp/index.js";
import type { McpAddedServer, McpImportSource } from "@kenkaiiii/gg-protocol";
import { readBody, json } from "./http.js";
import { mcpRowSummary } from "./mcp-rows.js";
import { saveMcpServers } from "./mcp-save.js";
import type { SessionRouteContext } from "./route-context.js";

const MAX_IMPORT_ITEMS = 200;

/** One row per distinct server: the same server set up in two apps shows once. */
export function importSources(
  found: ForeignMcpServer[],
  configuredNames: Set<string>,
): McpImportSource[] {
  const rows = new Map<string, McpImportSource>();
  for (const server of found) {
    const summary = mcpRowSummary(server.config);
    const key = `${server.name}\n${summary}`;
    const label = FOREIGN_APP_LABELS[server.app];
    const existing = rows.get(key);
    if (existing) {
      if (!existing.apps.includes(label)) existing.apps.push(label);
      continue;
    }
    rows.set(key, {
      app: server.app,
      apps: [label],
      name: server.name,
      kind: server.config.url ? "http" : "stdio",
      summary,
      added: configuredNames.has(server.name),
    });
  }
  return [...rows.values()];
}

/**
 * "Import from your apps": list the MCP servers other apps already have, and
 * import the ones the user picks. The import re-reads the other app's config
 * here, so the webview can only name a server, never supply what it runs.
 */
export function handleMcpImportRoutes(
  ctx: SessionRouteContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: string,
  method: string,
): boolean {
  if (
    method === "GET" &&
    (url === "/mcp/import-sources" || url.startsWith("/mcp/import-sources?"))
  ) {
    const targetCwd = new URL(url, `http://${ctx.host}`).searchParams.get("cwd") ?? ctx.cwd;
    void Promise.all([findForeignMcpServers(os.homedir()), loadServers(targetCwd)])
      .then(([found, configured]) => {
        const names = new Set(configured.map((s) => s.config.name));
        json(res, 200, { sources: importSources(found, names) });
      })
      .catch((err) => {
        log("ERROR", "app-sidecar", "mcp import-sources failed", {
          message: err instanceof Error ? err.message : String(err),
        });
        json(res, 200, { sources: [] });
      });
    return true;
  }

  if (method === "POST" && url === "/mcp/import") {
    void readBody(req, res).then(async (raw) => {
      if (raw === null) return;
      let items: { app: string; name: string }[];
      let scopeValue: string;
      let bodyCwd: string | undefined;
      try {
        const body = JSON.parse(raw) as { items?: unknown; scope?: string; cwd?: string };
        if (!Array.isArray(body.items)) throw new Error("items");
        items = body.items.filter(
          (i): i is { app: string; name: string } =>
            !!i &&
            typeof (i as { app?: unknown }).app === "string" &&
            typeof (i as { name?: unknown }).name === "string",
        );
        scopeValue = body.scope ?? "global";
        bodyCwd = body.cwd;
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      if (items.length === 0 || items.length > MAX_IMPORT_ITEMS) {
        json(res, 400, { error: "Pick at least one server to import." });
        return;
      }
      const scope: MCPScope = scopeValue === "project" ? "project" : "global";
      if (scope === "project" && !bodyCwd) {
        json(res, 400, { error: "project scope requires a project (cwd)." });
        return;
      }
      const targetCwd = bodyCwd ?? ctx.cwd;
      try {
        const found = await findForeignMcpServers(os.homedir());
        const results: McpAddedServer[] = [];
        const toSave: { index: number; server: ForeignMcpServer }[] = [];
        for (const [index, item] of items.entries()) {
          const server = found.find((f) => f.app === item.app && f.name === item.name);
          if (server) toSave.push({ index, server });
          else {
            results[index] = {
              name: item.name,
              ok: false,
              connected: false,
              toolCount: 0,
              error: `"${item.name}" is no longer in that app's settings.`,
            };
          }
        }
        // An import never replaces a server the user already has.
        const saved = await saveMcpServers(
          ctx,
          toSave.map((t) => ({ config: t.server.config })),
          scope,
          targetCwd,
          false,
        );
        saved.forEach((r, i) => (results[toSave[i]!.index] = r));
        json(res, 200, { results });
      } catch (err) {
        json(res, 500, { error: err instanceof Error ? err.message : String(err) });
      }
    });
    return true;
  }

  return false;
}
