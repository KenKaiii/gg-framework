import type http from "node:http";
import {
  loadTasksSync,
  saveTasksSync,
  pruneDoneTasksSync,
} from "@kenkaiiii/gg-engine/internal/core/tasks-store.js";
import { readChecklistSnapshot } from "@kenkaiiii/gg-engine/internal/core/checklist-snapshot.js";
import { setKnowledgeOff } from "@kenkaiiii/gg-engine/internal/core/knowledge-switch.js";
import { log } from "@kenkaiiii/gg-core";
import {
  RADIO_STATIONS,
  getCurrentStation,
  getRadioVolume,
  playRadio,
  setRadioVolume,
  stopRadio,
} from "@kenkaiiii/gg-engine/internal/core/radio.js";
import { getGitHubRepoSlug } from "@kenkaiiii/gg-engine/internal/utils/github.js";
import { getGitHubPage, getGitOverview } from "../utils/git-overview.js";
import { readBody, json } from "./http.js";
import type { SessionRouteContext } from "./route-context.js";

export function handleTaskRoutes(
  ctx: SessionRouteContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: string,
  method: string,
): boolean {
  if (method === "GET" && url === "/tasks") {
    json(res, 200, { tasks: pruneDoneTasksSync(ctx.cwd) });
    return true;
  }

  if (method === "GET" && url === "/checklist") {
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    void (async () => {
      try {
        const result = await readChecklistSnapshot(ctx.cwd, new Date(), controller.signal);
        if (res.destroyed) return;
        if (!result.ok) {
          log("WARN", "app-sidecar", "checklist read failed", { error: result.error });
          json(res, 500, { error: result.error });
          return;
        }
        json(res, 200, result.value);
      } catch (error) {
        log("WARN", "app-sidecar", "checklist snapshot failed", { error: String(error) });
        if (!res.destroyed) json(res, 500, { error: "Could not read the project checklist" });
      }
    })();
    return true;
  }

  if (method === "POST" && url === "/knowledge/switch") {
    void readBody(req, res).then(async (raw) => {
      if (raw === null) return;
      let off: unknown;
      try {
        off = (JSON.parse(raw) as { off?: unknown } | null)?.off;
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      if (typeof off !== "boolean") {
        json(res, 400, { error: "off must be true or false" });
        return;
      }
      try {
        await setKnowledgeOff(ctx.cwd, off);
        json(res, 200, { off });
      } catch (error) {
        log("WARN", "app-sidecar", "knowledge switch failed", { error: String(error) });
        if (!res.destroyed)
          json(res, 500, { error: "Could not save the project knowledge setting" });
      }
    });
    return true;
  }

  if (method === "GET" && url.startsWith("/git/github-page?")) {
    const params = new URL(url, "http://localhost").searchParams;
    const kind = params.get("kind");
    const after = params.get("after");
    if (
      (kind !== "issues" && kind !== "pulls") ||
      !after ||
      after.length > 1024 ||
      /\s|\0/.test(after)
    ) {
      json(res, 400, { error: "Invalid GitHub list or cursor" });
      return true;
    }
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    void (async () => {
      const slug = await getGitHubRepoSlug(ctx.cwd);
      const page = slug && (await getGitHubPage(kind, slug, after, controller.signal));
      if (res.destroyed) return;
      if (page) json(res, 200, page);
      else json(res, 502, { error: "Could not load this page from GitHub" });
    })();
    return true;
  }

  // The Git panel: open issues and PRs on the project's GitHub repo, and the
  // working tree's changed files with line counts (see utils/git-overview).
  if (method === "GET" && url === "/git/overview") {
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    void (async () => {
      try {
        const slug = await getGitHubRepoSlug(ctx.cwd);
        const overview = await getGitOverview(ctx.cwd, slug, controller.signal);
        if (!res.destroyed) json(res, 200, overview);
      } catch (error) {
        log("WARN", "app-sidecar", "git overview failed", { error: String(error) });
        if (!res.destroyed) json(res, 500, { error: "Could not read this project's git status" });
      }
    })();
    return true;
  }

  // ── Radio (app-wide) ──────────────────────────────────────
  // Radio is now APP-WIDE: all windows share one daemon process, and the
  // player lives in `core/radio.ts` module-level singletons (one stream for
  // the whole app). Any window's /radio reads/controls that single stream —
  // starting a station in one window replaces whatever was playing, and every
  // window's footer reflects the same `current`. This intentionally prevents
  // duplicate audio across windows (the original per-window goal), now for
  // free. (To restore per-window radio, key playback by sessionId.)
  if (method === "GET" && url === "/radio") {
    json(res, 200, {
      stations: RADIO_STATIONS,
      current: getCurrentStation(),
      volume: getRadioVolume(),
    });
    return true;
  }

  if (method === "POST" && url === "/radio/volume") {
    void readBody(req, res).then((raw) => {
      if (raw === null) return;
      let volume: number;
      try {
        volume = Number((JSON.parse(raw) as { volume?: number }).volume);
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      if (!Number.isFinite(volume)) {
        json(res, 400, { error: "volume must be a number" });
        return;
      }
      const result = setRadioVolume(volume);
      if (!result.ok) {
        json(res, 400, { error: result.error ?? "Radio volume failed to update." });
        return;
      }
      json(res, 200, { current: getCurrentStation(), volume: getRadioVolume() });
    });
    return true;
  }

  if (method === "POST" && url === "/radio") {
    void readBody(req, res).then((raw) => {
      if (raw === null) return;
      let station: string;
      try {
        station = (JSON.parse(raw) as { station?: string }).station ?? "";
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      if (!station || station === "off") {
        stopRadio();
        json(res, 200, { current: null });
        return;
      }
      const result = playRadio(station);
      if (!result.ok) {
        json(res, 400, { error: result.error ?? "Radio failed to start." });
        return;
      }
      json(res, 200, { current: getCurrentStation() });
    });
    return true;
  }

  if (method === "POST" && url === "/tasks/run") {
    void readBody(req, res).then((raw) => {
      if (raw === null) return;
      let id: string | null;
      let all: boolean;
      try {
        const body = JSON.parse(raw) as { id?: string | null; all?: boolean };
        id = body.id ?? null;
        all = Boolean(body.all);
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      if (ctx.running || ctx.runClaim.active || ctx.autopilotActive) {
        json(res, 409, { error: "cannot run a task while the agent is running" });
        return;
      }
      json(res, 202, { accepted: true });
      void ctx.runTasks(id, all);
    });
    return true;
  }

  if (method === "POST" && url === "/tasks/delete") {
    void readBody(req, res).then((raw) => {
      if (raw === null) return;
      let id: string;
      try {
        id = (JSON.parse(raw) as { id?: string }).id ?? "";
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      if (!id.trim()) {
        json(res, 400, { error: "missing task id" });
        return;
      }
      const remaining = loadTasksSync(ctx.cwd).filter((t) => t.id !== id && !t.id.startsWith(id));
      saveTasksSync(ctx.cwd, remaining);
      json(res, 200, { tasks: remaining });
    });
    return true;
  }

  return false;
}
