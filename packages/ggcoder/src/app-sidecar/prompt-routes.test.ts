import type http from "node:http";
import { describe, expect, it } from "vitest";
import { awayReasonFor, handlePromptRoutes } from "./prompt-routes.js";
import type { SessionRouteContext } from "./route-context.js";

function get(ctx: object, url: string): { handled: boolean; status: number; body: unknown } {
  let status = 0;
  let body: unknown = null;
  const res = {
    headersSent: false,
    writeHead(code: number) {
      status = code;
      this.headersSent = true;
      return this;
    },
    end(payload: string) {
      body = JSON.parse(payload) as unknown;
    },
  };
  const handled = handlePromptRoutes(
    ctx as SessionRouteContext,
    {} as http.IncomingMessage,
    res as unknown as http.ServerResponse,
    url,
    "GET",
  );
  return { handled, status, body };
}

describe("GET /skills", () => {
  it("lists the session's skills for the message box's $ picker", () => {
    const skills = [{ name: "ui-design", description: "Use when styling a UI." }];
    const reply = get({ mode: "code", session: { getSkills: () => skills } }, "/skills");
    expect(reply).toEqual({ handled: true, status: 200, body: { skills } });
  });
});

describe("awayReasonFor", () => {
  it("marks scheduled and phone prompts as away, else keeps the session's reason", () => {
    expect(awayReasonFor({ scheduled: true }, null)).toBe("scheduled");
    expect(awayReasonFor({ origin: "phone" }, null)).toBe("phone");
    expect(awayReasonFor(undefined, "play")).toBe("play");
    expect(awayReasonFor({}, null)).toBeNull();
  });
});
