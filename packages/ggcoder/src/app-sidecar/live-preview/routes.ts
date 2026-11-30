// The window's live preview controls: start (optionally with a typed dev
// server address), stop, status and the project's pages. Answered for the
// window session in the `x-gg-session` header, before the request reaches it.
import http from "node:http";
import { log } from "../../core/logger.js";
import { daemonJson, daemonReadBody } from "../http.js";
import type { SessionContext } from "../session-types.js";
import type { LivePreviewManager } from "./manager.js";
import { listProjectPages, type PathAnswers, type ProjectPages } from "./pages.js";

const PROBE_TIMEOUT_MS = 1500;

/** Asks the dev server for a path: whether it serves it (2xx). Never follows redirects. */
export function pathAnswers(target: URL): PathAnswers {
  return (urlPath) =>
    new Promise((resolve) => {
      const req = http.request(
        {
          hostname: target.hostname,
          port: target.port || 80,
          path: urlPath,
          method: "GET",
          timeout: PROBE_TIMEOUT_MS,
        },
        (res) => {
          const code = res.statusCode ?? 0;
          res.resume();
          req.destroy();
          resolve(code >= 200 && code < 300);
        },
      );
      req.on("error", () => resolve(false));
      req.on("timeout", () => {
        req.destroy();
        resolve(false);
      });
      req.end();
    });
}

export function handleLivePreviewRoutes(
  manager: LivePreviewManager,
  ctx: SessionContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: string,
  method: string,
  listPages: (
    cwd: string,
    opts?: { answers?: PathAnswers },
  ) => Promise<ProjectPages> = listProjectPages,
): boolean {
  if (!url.startsWith("/live-preview/")) return false;
  if (method === "GET" && url === "/live-preview/status") {
    void manager.check(ctx.id).then(
      (status) => daemonJson(res, 200, status),
      (err: unknown) => daemonJson(res, 500, { error: errorText(err) }),
    );
    return true;
  }
  if (method === "GET" && url === "/live-preview/pages") {
    // With a server running, its pages are where it actually serves them.
    const target = manager.status(ctx.id).target;
    void listPages(ctx.cwd, target ? { answers: pathAnswers(new URL(target)) } : {}).then(
      (pages) => daemonJson(res, 200, pages),
      (err: unknown) => daemonJson(res, 500, { error: errorText(err) }),
    );
    return true;
  }
  if (method === "POST" && url === "/live-preview/stop") {
    void manager.stop(ctx.id).then(
      (status) => daemonJson(res, 200, status),
      (err: unknown) => daemonJson(res, 500, { error: errorText(err) }),
    );
    return true;
  }
  if (method === "POST" && url === "/live-preview/start") {
    // The preview's own session has no window to preview from.
    if (manager.isPreviewSession(ctx.id) || ctx.mode !== "code") {
      daemonJson(res, 400, { error: "Live preview starts from a code window." });
      return true;
    }
    void daemonReadBody(req, res).then(async (raw) => {
      if (raw === null) return;
      let body: { url?: unknown; inApp?: unknown } = {};
      try {
        body = raw ? (JSON.parse(raw) as typeof body) : {};
      } catch {
        daemonJson(res, 400, { error: "invalid JSON" });
        return;
      }
      if (body.url !== undefined && body.url !== null && typeof body.url !== "string") {
        daemonJson(res, 400, { error: "url must be a string" });
        return;
      }
      if (body.inApp !== undefined && typeof body.inApp !== "boolean") {
        daemonJson(res, 400, { error: "inApp must be a boolean" });
        return;
      }
      try {
        const status = await manager.start(ctx, {
          ...(typeof body.url === "string" ? { url: body.url } : {}),
          ...(typeof body.inApp === "boolean" ? { inApp: body.inApp } : {}),
        });
        daemonJson(res, 200, status);
      } catch (err) {
        log("ERROR", "live-preview", "start failed", { message: errorText(err) });
        daemonJson(res, 500, { error: `Couldn't start the live preview: ${errorText(err)}` });
      }
    });
    return true;
  }
  daemonJson(res, 404, { error: "not found" });
  return true;
}

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));
