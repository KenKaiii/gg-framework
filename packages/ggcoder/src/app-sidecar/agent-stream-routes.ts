// The app's side of the live view: GET status, POST watch on/off (frames ride the
// session's SSE stream as `agent_stream` events), POST input for Take over.
import type http from "node:http";
import type { AgentStreamInput } from "@kenkaiiii/gg-protocol";
import type { AgentStream } from "./agent-stream.js";
import { json, readBody } from "./http.js";

export interface AgentStreamRouteContext {
  readonly agentStream: AgentStream;
  readonly broadcast: (type: string, data: unknown) => void;
  /** Whether the app still has an event stream open; once it has none, watching stops. */
  readonly hasClients?: () => boolean;
  /** The app's subscription, if it is watching. */
  appWatch: (() => void) | null;
}

/** A take-over message from the app or phone, checked field by field. */
export function parseStreamInput(raw: unknown): AgentStreamInput | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  const num = (v: unknown): number | undefined =>
    typeof v === "number" && Number.isFinite(v) ? v : undefined;
  switch (m.type) {
    case "take":
    case "give":
      return { type: m.type };
    case "mouse": {
      const x = num(m.x);
      const y = num(m.y);
      if (x === undefined || y === undefined) return null;
      if (m.action !== "move" && m.action !== "down" && m.action !== "up" && m.action !== "wheel")
        return null;
      return {
        type: "mouse",
        action: m.action,
        x,
        y,
        ...(m.button === "left" || m.button === "right" || m.button === "middle"
          ? { button: m.button }
          : {}),
        ...(num(m.clickCount) !== undefined ? { clickCount: num(m.clickCount) } : {}),
        ...(num(m.deltaX) !== undefined ? { deltaX: num(m.deltaX) } : {}),
        ...(num(m.deltaY) !== undefined ? { deltaY: num(m.deltaY) } : {}),
      };
    }
    case "key":
      if (
        (m.action !== "down" && m.action !== "up") ||
        typeof m.key !== "string" ||
        m.key.length > 32
      )
        return null;
      return {
        type: "key",
        action: m.action,
        key: m.key,
        ...(typeof m.code === "string" ? { code: m.code.slice(0, 32) } : {}),
        ...(typeof m.text === "string" ? { text: m.text.slice(0, 8) } : {}),
      };
    case "text":
      return typeof m.text === "string" && m.text.length <= 2000
        ? { type: "text", text: m.text }
        : null;
    default:
      return null;
  }
}

export function handleAgentStreamRoutes(
  ctx: AgentStreamRouteContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: string,
  method: string,
): boolean {
  const s = ctx.agentStream;
  if (method === "GET" && url === "/agent-stream") {
    json(res, 200, { source: s.source, owner: s.owner, watching: ctx.appWatch !== null });
    return true;
  }
  if (method === "POST" && url === "/agent-stream/watch") {
    void readBody(req, res).then((raw) => {
      if (raw === null) return;
      let on: unknown;
      try {
        on = (JSON.parse(raw) as { on?: unknown }).on;
      } catch {
        on = undefined;
      }
      if (typeof on !== "boolean") {
        json(res, 400, { error: "on must be a boolean" });
        return;
      }
      if (on && !ctx.appWatch)
        ctx.appWatch = s.watch((f) => {
          if (ctx.hasClients && !ctx.hasClients()) {
            ctx.appWatch?.();
            ctx.appWatch = null;
            return;
          }
          ctx.broadcast("agent_stream", f);
        });
      if (!on && ctx.appWatch) {
        ctx.appWatch();
        ctx.appWatch = null;
      }
      json(res, 200, { watching: on, source: s.source, owner: s.owner });
    });
    return true;
  }
  if (method === "POST" && url === "/agent-stream/input") {
    void readBody(req, res).then(async (raw) => {
      if (raw === null) return;
      let msg: AgentStreamInput | null;
      try {
        msg = parseStreamInput(JSON.parse(raw));
      } catch {
        msg = null;
      }
      if (!msg) {
        json(res, 400, { error: "invalid input" });
        return;
      }
      try {
        await s.input(msg);
        json(res, 200, { owner: s.owner });
      } catch (err) {
        json(res, 409, { error: err instanceof Error ? err.message : String(err) });
      }
    });
    return true;
  }
  return false;
}
