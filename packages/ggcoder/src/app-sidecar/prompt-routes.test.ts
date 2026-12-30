import type http from "node:http";
import { Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { handlePromptRoutes, promptContextFor } from "./prompt-routes.js";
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

describe("promptContextFor", () => {
  it("keeps phone origin separate from unattended runs", () => {
    expect(promptContextFor({ scheduled: true, origin: "phone" }, null)).toEqual({
      userAway: "scheduled",
      fromPhone: false,
    });
    expect(promptContextFor({ origin: "phone" }, null)).toEqual({
      userAway: null,
      fromPhone: true,
    });
    expect(promptContextFor(undefined, "play")).toEqual({ userAway: "play", fromPhone: false });
    expect(promptContextFor({}, null)).toEqual({ userAway: null, fromPhone: false });
  });
});

function post(
  ctx: object,
  url: string,
  body: string,
): Promise<{ handled: boolean; status: number; body: unknown }> {
  return new Promise((resolve) => {
    let status = 0;
    let handled = false;
    const res = {
      headersSent: false,
      writeHead(code: number) {
        status = code;
        this.headersSent = true;
        return this;
      },
      end(payload: string) {
        resolve({ handled, status, body: JSON.parse(payload) as unknown });
      },
    };
    handled = handlePromptRoutes(
      ctx as SessionRouteContext,
      Readable.from([Buffer.from(body)]) as unknown as http.IncomingMessage,
      res as unknown as http.ServerResponse,
      url,
      "POST",
    );
  });
}

describe("POST /tldr", () => {
  it("saves TLDR mode app-wide and replies with the new value", async () => {
    const setTldr = vi.fn(async () => {});
    const reply = await post({ mode: "code", setTldr }, "/tldr", '{"enabled":true}');
    expect(reply).toEqual({ handled: true, status: 200, body: { tldr: true } });
    expect(setTldr).toHaveBeenCalledWith(true);
  });

  it("rejects a bad body and modes other than Code", async () => {
    const setTldr = vi.fn(async () => {});
    expect((await post({ mode: "code", setTldr }, "/tldr", "{nope")).status).toBe(400);
    expect((await post({ mode: "chat", setTldr }, "/tldr", "{}")).status).toBe(404);
    expect(setTldr).not.toHaveBeenCalled();
  });
});

it("queues a PR answer without advancing the card until the message is dispatched", async () => {
  const prAnswer = { url: "https://github.com/acme/app/pull/9", answer: "ship" };
  const text = "Ship it: merge acme/app#9.";
  const queueMessage = vi.fn(
    (_text: string, _attachments: unknown[], _options: { onDispatch: () => void }) => 1,
  );
  const note = vi.fn();
  const ctx = {
    fixAllHolds: async () => false,
    startGoalFromMessage: async () => {},
    asks: { pendingCount: 0, cancelAll: vi.fn() },
    running: true,
    runLifecycle: { running: true, isCancellationRequested: () => false },
    awayReason: () => null,
    prCards: { note },
    session: { queueMessage, listQueuedMessages: () => [] },
    broadcast: vi.fn(),
  };
  const reply = await post(ctx, "/prompt", JSON.stringify({ text, meta: { prAnswer } }));
  expect(reply.status).toBe(202);
  expect(queueMessage).toHaveBeenCalledWith(text, [], expect.objectContaining({ prAnswer }));
  expect(note).not.toHaveBeenCalled();
  queueMessage.mock.calls[0]![2].onDispatch();
  expect(note).toHaveBeenCalledWith(prAnswer.url, "ship");
});
