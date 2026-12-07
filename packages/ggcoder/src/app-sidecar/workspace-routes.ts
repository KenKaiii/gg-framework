import fs from "node:fs";
import type http from "node:http";
import os from "node:os";
import path from "node:path";
import {
  sessionToMarkdown,
  defaultExportFilename,
} from "@kenkaiiii/gg-engine/internal/core/session-export.js";
import { discoverProjects } from "@kenkaiiii/gg-engine/internal/core/project-discovery.js";
import { managedWorktreePaths } from "./worktrees.js";
import { goalsRoot } from "@kenkaiiii/gg-engine/internal/core/goals-store.js";
import { playRoot } from "@kenkaiiii/gg-engine/internal/core/play-store.js";
import { readChannels } from "@kenkaiiii/gg-engine/internal/core/play-channels.js";
import { CHAT_FOLDER_NAME } from "../chat-agents/shared.js";

/** GG Motion's video workspace inside the projects root (gg-app's motion-workspace.ts). */
const MOTION_FOLDER_NAME = "GG Motion";
import {
  listSidecarSessions,
  pageProjectSessions,
  type HiddenSessions,
} from "../app-sidecar-sessions.js";
import { log } from "@kenkaiiii/gg-core";
import { readBody, json } from "./http.js";
import { parseToolDetail } from "./history.js";
import { searchProjectFiles } from "./file-search.js";
import { loadAppSettings, updateAppSettings } from "./app-settings.js";
import type { SessionRouteContext } from "./route-context.js";

/** Play's coder sessions, recorded by path on their channels. Code's lists skip them. */
export async function playSessionPaths(agentDir: string): Promise<HiddenSessions> {
  const channels = await readChannels(playRoot(agentDir));
  return new Set(channels.flatMap((c) => c.jobs).map((j) => path.resolve(j.sessionPath)));
}

/**
 * The OS temp folders, as written and as resolved (macOS's /var is /private/var).
 * Benchmarks and scripts run sessions in fresh scratch dirs there; listed as
 * projects, a removed one is replaced by its near-identical twin.
 */
export function tempRoots(): string[] {
  const roots = [os.tmpdir(), ...(process.platform === "win32" ? [] : ["/tmp"])];
  const all = roots.flatMap((root) => {
    try {
      return [root, fs.realpathSync(root)];
    } catch {
      return [root];
    }
  });
  return [...new Set(all.map((root) => path.resolve(root)))];
}

export function handleWorkspaceRoutes(
  ctx: SessionRouteContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: string,
  method: string,
): boolean {
  // "Add folder" / "Remove folder" in the More panel: another folder GG can
  // work in, in Code and Chat windows. The model hears from the environment note.
  if (method === "POST" && (url === "/workspace/add-dir" || url === "/workspace/remove-dir")) {
    void readBody(req, res).then(async (raw) => {
      if (raw === null) return;
      let dir: unknown;
      try {
        dir = (JSON.parse(raw) as { path?: unknown }).path;
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      if (typeof dir !== "string" || !dir.trim()) {
        json(res, 400, { error: "path is required" });
        return;
      }
      if (ctx.mode !== "code" && ctx.mode !== "chat") {
        json(res, 403, { error: "folders can be changed only in Code and Chat windows" });
        return;
      }
      const result =
        url === "/workspace/add-dir"
          ? await ctx.session.addDirectory(dir)
          : await ctx.session.removeDirectory(dir);
      if (!result.ok) {
        json(res, 400, { error: result.error });
        return;
      }
      // The header's root badge and the `/` menu follow the extras.
      ctx.broadcast("extras", ctx.footerExtras());
      json(res, 200, { root: result.root, additionalRoots: ctx.session.getAdditionalRoots() });
    });
    return true;
  }

  // Dismiss a project from the picker (or restore it with hidden:false). The
  // path is kept rather than the row: sessions in scratch dirs keep
  // re-surfacing, so the user's decision has to outlive any one scan.
  if (method === "POST" && url === "/projects/hidden") {
    void readBody(req, res).then(async (raw) => {
      if (raw === null) return;
      let body: { path?: string; hidden?: boolean };
      try {
        body = JSON.parse(raw) as { path?: string; hidden?: boolean };
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      const target = body.path?.trim();
      if (!target) {
        json(res, 400, { error: "path is required" });
        return;
      }
      const key = path.resolve(target);
      try {
        const current = await updateAppSettings((settings) => {
          const next = new Set((settings.hiddenProjects ?? []).map((p) => path.resolve(p)));
          if (body.hidden === false) next.delete(key);
          else next.add(key);
          settings.hiddenProjects = next.size > 0 ? Array.from(next) : undefined;
          return next;
        });
        json(res, 200, { hidden: Array.from(current) });
      } catch (err) {
        json(res, 500, { error: err instanceof Error ? err.message : String(err) });
      }
    });
    return true;
  }

  if (method === "GET" && url === "/projects") {
    // Session stores (ggcoder + Claude Code + Codex) for projects with
    // history, plus a filesystem scan of the configured projects folder so
    // projects you have not opened yet are still listed.
    void loadAppSettings()
      .then(({ projectsRoot, projectRoots, hiddenProjects }) =>
        discoverProjects({
          projectsRoot,
          extraRoots: projectRoots,
          hiddenPaths: hiddenProjects,
          // Goal workspaces have their own list; they are not coding projects.
          // GG-made worktrees are listed under their project, not as projects.
          // Chat's and Motion's folders have their own lists too, however
          // they were found (a scan skips them by name; old sessions don't).
          excludeRoots: [
            goalsRoot(ctx.paths.agentDir),
            // Play's Lead and channel folders are Play's, not projects.
            playRoot(ctx.paths.agentDir),
            path.join(ctx.paths.agentDir, "worktrees"),
            ...(projectsRoot
              ? [
                  path.join(projectsRoot, CHAT_FOLDER_NAME),
                  path.join(projectsRoot, MOTION_FOLDER_NAME),
                ]
              : []),
            ...tempRoots(),
          ],
        }),
      )
      .then((projects) => json(res, 200, { projects }))
      .catch((err) => {
        log("ERROR", "app-sidecar", "discoverProjects failed", {
          message: err instanceof Error ? err.message : String(err),
        });
        json(res, 200, { projects: [] });
      });
    return true;
  }

  if (method === "GET" && url.startsWith("/sessions")) {
    const target = new URL(url, `http://${ctx.host}`).searchParams.get("cwd");
    if (!target) {
      json(res, 400, { error: "missing cwd query param" });
      return true;
    }
    const requestedAgent = new URL(url, `http://${ctx.host}`).searchParams.get("chatAgent");
    // An omitted chatAgent means coding history; chat callers identify one
    // agent or request the combined, recency-sorted "all" listing; the
    // reserved value "motion" lists Motion sessions.
    // A project's GG-made worktrees are not projects of their own: their
    // conversations (moved there from the branch picker) are listed here.
    const worktrees = requestedAgent
      ? Promise.resolve([])
      : managedWorktreePaths(target, path.join(ctx.paths.agentDir, "worktrees")).catch(() => []);
    const params = new URL(url, `http://${ctx.host}`).searchParams;
    const limit = params.get("limit");
    const query = params.get("q");
    // Play's coder conversations stay in Play.
    const hidden: Promise<HiddenSessions> = requestedAgent
      ? Promise.resolve(new Set())
      : playSessionPaths(ctx.paths.agentDir).catch(() => new Set());
    // A sidebar page (`limit`, optionally a search `q`): coding sessions with `hasMore`.
    if (!requestedAgent && (limit || query)) {
      void Promise.all([worktrees, hidden])
        .then(([cwds, skip]) =>
          pageProjectSessions(
            target,
            ctx.paths.sessionsDir,
            { limit: Number(limit) || 20, query: query ?? undefined, hidden: skip },
            undefined,
            cwds,
          ),
        )
        .then((page) => json(res, 200, page))
        .catch(() => json(res, 200, { sessions: [], hasMore: false }));
      return true;
    }
    void Promise.all([worktrees, hidden])
      .then(([cwds, skip]) =>
        listSidecarSessions(target, requestedAgent, ctx.paths.sessionsDir, undefined, cwds, skip),
      )
      .then((sessions) => json(res, 200, { sessions }))
      .catch(() => json(res, 200, { sessions: [] }));
    return true;
  }

  if (method === "GET" && url.startsWith("/files")) {
    const q = new URL(url, `http://${ctx.host}`).searchParams.get("q") ?? "";
    void searchProjectFiles(ctx.cwd, q)
      .then((files) => json(res, 200, { files }))
      .catch((err) => {
        log("ERROR", "app-sidecar", "searchProjectFiles failed", {
          message: err instanceof Error ? err.message : String(err),
        });
        json(res, 200, { files: [] });
      });
    return true;
  }

  // Markdown transcript export for the app's download button. Serialized
  // here rather than in the webview because the webview's transcript model
  // deliberately keeps tool activity in the LiveToolPanel — exporting from
  // there would hand the user a coding session with the coding missing.
  // `?name=1` asks for the suggested filename only (the save dialog needs it
  // before there is a path), so the markdown never crosses IPC twice.
  if (method === "GET" && (url === "/export" || url.startsWith("/export?"))) {
    const query = new URLSearchParams(url.slice(url.indexOf("?") + 1));
    const st = ctx.session.getState();
    const filename = defaultExportFilename(ctx.mode);
    if (query.get("name") === "1") {
      json(res, 200, { filename });
      return true;
    }
    const markdown = sessionToMarkdown(
      {
        mode: ctx.mode,
        cwd: ctx.cwd,
        provider: st.provider,
        model: st.model,
        ...(st.sessionId ? { sessionId: st.sessionId } : {}),
      },
      ctx.session.getMessages(),
      { toolDetail: parseToolDetail(query.get("tools")) },
    );
    json(res, 200, { filename, markdown });
    void ctx.trophies.count("exports", ctx.sessionId);
    return true;
  }

  return false;
}
