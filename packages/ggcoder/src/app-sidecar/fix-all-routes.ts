import type http from "node:http";
import { log } from "@kenkaiiii/gg-core";
import type { FixAllResumeRequest, FixAllState } from "@kenkaiiii/gg-protocol";
import { FixAllGuardError } from "./fix-all-git.js";
import type { FixAllRunner } from "./fix-all-runner.js";
import { json, readBody } from "./http.js";

const BODY_BYTES = 1024;
const BASE = "/feature-map/fix-all";
const POSTS = new Set(["start", "pause", "resume", "stop"]);

/** An empty body or a JSON object; resume's `confirmRestructure` must be a boolean. */
function parseBody(raw: string, action: string): FixAllResumeRequest | null {
  if (!raw.trim()) return {};
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof o !== "object" || o === null || Array.isArray(o)) return null;
  const confirm = (o as Record<string, unknown>).confirmRestructure;
  if (confirm === undefined) return {};
  if (action !== "resume" || typeof confirm !== "boolean") return null;
  return { confirmRestructure: confirm };
}

/**
 * Fix all on the Feature map: `GET /feature-map/fix-all` is the run's state (or, idle, what a run
 * would do); `POST …/start|pause|resume|stop` control it. A refused start or control answers 409
 * with the reason in plain words. Code windows only (`runner` null elsewhere).
 */
export function handleFixAllRoutes(
  /** The run `action` goes to: the repository's, whichever session drives it (start: this one's). */
  runnerFor: ((action: string) => Promise<FixAllRunner | null>) | null,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: string,
  method: string,
): boolean {
  if (url !== BASE && !url.startsWith(`${BASE}/`)) return false;
  const action = url === BASE ? "" : url.slice(BASE.length + 1);
  if (action !== "" && !POSTS.has(action)) return false;
  if (!runnerFor) {
    json(res, 404, { error: "Fix all is only in code windows" });
    return true;
  }
  const reply = (work: (runner: FixAllRunner) => Promise<FixAllState>): void => {
    runnerFor(action)
      .then((runner) => {
        if (!runner) throw new FixAllGuardError("Fix all is only in code windows.");
        return work(runner);
      })
      .then((state) => {
        if (!res.destroyed) json(res, 200, { state });
      })
      .catch((error: unknown) => {
        if (res.destroyed) return;
        if (error instanceof FixAllGuardError) {
          json(res, 409, { error: error.message });
          return;
        }
        log("WARN", "fix-all", "route failed", { action, error: String(error) });
        json(res, 500, { error: "Fix all couldn't do that. See the app log." });
      });
  };
  if (action === "") {
    if (method !== "GET") json(res, 405, { error: "method not allowed" });
    else reply((runner) => runner.state());
    return true;
  }
  if (method !== "POST") {
    json(res, 405, { error: "method not allowed" });
    return true;
  }
  void (async () => {
    const raw = await readBody(req, res, BODY_BYTES);
    if (raw === null) return;
    const body = parseBody(raw, action);
    if (!body) {
      json(res, 400, { error: "invalid body" });
      return;
    }
    reply((runner) =>
      action === "start"
        ? runner.start()
        : action === "pause"
          ? runner.pause()
          : action === "resume"
            ? runner.resume(body)
            : runner.stop(),
    );
  })().catch((error: unknown) => {
    log("WARN", "fix-all", "route failed", { action, error: String(error) });
    if (!res.destroyed) json(res, 500, { error: "Fix all couldn't do that. See the app log." });
  });
  return true;
}
