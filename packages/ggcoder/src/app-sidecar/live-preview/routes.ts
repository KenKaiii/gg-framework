// The window's live preview controls: start (optionally with a typed dev
// server address), stop, status and the project's pages. Answered for the
// window session in the `x-gg-session` header, before the request reaches it.
import http from "node:http";
import { log } from "@kenkaiiii/gg-core";
import { daemonJson, daemonReadBody } from "../http.js";
import type { SessionContext } from "../session-types.js";
import { detectTools, type DeviceTools } from "./devices.js";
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
  detect: () => Promise<DeviceTools> = detectTools,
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
    void listPages(ctx.cwd, target ? { answers: pathAnswers(new URL(target)) } : {})
      .then(async (pages) => {
        // A phone app: say up front what's missing to show it.
        if (pages.stack.kind !== "mobile") return pages;
        const tools = await detect().catch(() => null);
        if (!tools) return pages;
        const stack = {
          ...pages.stack,
          tools: { ios: tools.simctl, android: tools.adb !== null, idb: tools.idb !== null },
        };
        return { ...pages, stack };
      })
      .then(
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
      let body: {
        url?: unknown;
        inApp?: unknown;
        serve?: unknown;
        device?: unknown;
        rebuild?: unknown;
        run?: unknown;
      } = {};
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
      const serve = stringList(body.serve);
      if (serve === false) {
        daemonJson(res, 400, { error: "serve must be a list of up to 10 folder paths" });
        return;
      }
      if (body.device !== undefined && typeof body.device !== "boolean") {
        daemonJson(res, 400, { error: "device must be a boolean" });
        return;
      }
      for (const key of ["rebuild", "run"] as const) {
        const v = body[key];
        if (v !== undefined && v !== null && (typeof v !== "string" || v.length > 2000)) {
          daemonJson(res, 400, { error: `${key} must be a command of up to 2000 characters` });
          return;
        }
      }
      try {
        const status = await manager.start(ctx, {
          ...(typeof body.url === "string" ? { url: body.url } : {}),
          ...(serve ? { serve } : {}),
          ...(body.device === true ? { device: true } : {}),
          ...(typeof body.rebuild === "string" ? { rebuild: body.rebuild } : {}),
          ...(typeof body.run === "string" ? { run: body.run } : {}),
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

/** A short list of short, non-empty strings; undefined when absent, false when invalid. */
function stringList(value: unknown, max = 10): string[] | undefined | false {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.length > max) return false;
  if (!value.every((v) => typeof v === "string" && v.trim() && v.length <= 500)) return false;
  return value as string[];
}

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));
