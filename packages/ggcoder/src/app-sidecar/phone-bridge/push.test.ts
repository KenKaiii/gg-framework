import { describe, expect, it } from "vitest";
import vectors from "./vectors.json" with { type: "json" };
import { randomBytes } from "./crypto.js";
import {
  DEFAULT_PUSH_PREFS,
  MAX_SEALED_CHARS,
  createPushNotifier,
  openPush,
  parsePushPrefs,
  pushFrame,
  sealPush,
  type PushPayload,
} from "./push.js";

const bytes = (h: string) => new Uint8Array(Buffer.from(h, "hex"));

describe("push seal", () => {
  it("matches the shared vector", () => {
    const v = vectors.push;
    const message = v.message as PushPayload;
    expect(sealPush(bytes(v.key), message, bytes(v.nonce))).toBe(v.sealed);
    expect(openPush(bytes(v.key), v.sealed)).toEqual(message);
  });

  it("opens only with its key, and not after tampering", () => {
    const key = randomBytes(32);
    const p: PushPayload = { v: 1, k: "ask", t: "app", b: "GG has a question" };
    const sealed = sealPush(key, p);
    expect(openPush(key, sealed)).toEqual(p);
    expect(openPush(randomBytes(32), sealed)).toBeNull();
    const raw = Buffer.from(sealed, "base64url");
    raw[20] ^= 1;
    expect(openPush(key, raw.toString("base64url"))).toBeNull();
    expect(openPush(key, "short")).toBeNull();
  });
});

describe("push notifier", () => {
  const session = (status: "run" | "ask" | "idle", extra = {}) => ({
    sessionId: "s1",
    sessionPath: "/s/1.jsonl",
    cwd: "/work/app",
    mode: "code" as const,
    chatAgent: "general" as const,
    title: "Fix the login",
    status,
    window: false,
    phone: true,
    play: { channelId: "c", project: "/work/app" } as
      { channelId: string; project: string | null } | undefined,
    ...extra,
  });

  it("desktop Code and Chat sessions never push", () => {
    let t = 0;
    const n = createPushNotifier({ now: () => t });
    for (const mode of ["code", "chat"] as const) {
      const desk = { play: undefined, mode };
      n.live([session("idle", desk)]);
      n.live([session("run", desk)]);
      t += 60_000;
      expect(n.live([session("idle", desk)])).toEqual([]);
      expect(n.live([session("ask", desk)])).toEqual([]);
    }
  });

  it("first sight is a baseline; every run finishing and new asks are news", () => {
    let t = 0;
    const n = createPushNotifier({ now: () => t });
    expect(n.live([session("ask")])).toEqual([]);
    expect(n.live([session("run")])).toEqual([]);
    t = 2_000;
    expect(n.live([session("idle")])).toEqual([expect.objectContaining({ kind: "done" })]);
    expect(n.live([session("run")])).toEqual([]);
    t += 15_000;
    expect(n.live([session("idle")])).toEqual([
      expect.objectContaining({ kind: "done", title: "app", body: "Finished: Fix the login" }),
    ]);
    t += 60_000;
    expect(n.live([session("ask")])).toEqual([
      expect.objectContaining({
        kind: "ask",
        body: "Needs you: Fix the login",
        sessionPath: "/s/1.jsonl",
      }),
    ]);
  });

  it("a minimum run length keeps shorter runs quiet", () => {
    let t = 0;
    const n = createPushNotifier({ now: () => t, minRunMs: 10_000 });
    n.live([session("idle")]);
    n.live([session("run")]);
    t = 9_000;
    expect(n.live([session("idle")])).toEqual([]);
    n.live([session("run")]);
    t += 10_000;
    expect(n.live([session("idle")])).toEqual([expect.objectContaining({ kind: "done" })]);
  });

  it("names Play threads by channel and says one ask per session", () => {
    let t = 0;
    const n = createPushNotifier({ now: () => t });
    n.play({ channels: [{ id: "c", name: "Site" } as never], requests: [] });
    const play = { play: { channelId: "c", project: "/work/web" } };
    n.live([session("idle", play)]);
    const asks = n.live([session("ask", play)]);
    expect(asks).toEqual([expect.objectContaining({ title: "Site · web", channelId: "c" })]);
    const req = {
      sessionId: "s1",
      channelId: "c",
      project: null,
      sessionPath: null,
      askId: "a",
      questions: [],
    };
    expect(n.play({ channels: [], requests: [req] })).toEqual([]);
    t += 31_000;
    expect(n.play({ channels: [], requests: [{ ...req, askId: "b", sessionId: "s2" }] })).toEqual([
      expect.objectContaining({ body: "The captain asks: has a question." }),
    ]);
  });

  it("prefs pick what's sent, the collapse id hides the session, and text is cut to fit", () => {
    const key = randomBytes(32);
    const note = {
      kind: "done" as const,
      title: "t".repeat(200),
      body: "b".repeat(2000),
      thread: "/s/1.jsonl",
      cwd: "/w",
    };
    expect(pushFrame(note, key, { ...DEFAULT_PUSH_PREFS, enabled: false })).toBeNull();
    expect(pushFrame(note, key, { ...DEFAULT_PUSH_PREFS, done: false })).toBeNull();
    const f = pushFrame(note, key, { ...DEFAULT_PUSH_PREFS, sound: false })!;
    expect(f.sound).toBeNull();
    expect(f.collapse).toMatch(/^[0-9a-f]{32}$/);
    expect(f.sealed.length).toBeLessThanOrEqual(MAX_SEALED_CHARS);
    const opened = openPush(key, f.sealed)!;
    expect([...opened.t]).toHaveLength(80);
    expect([...opened.b]).toHaveLength(300);
  });

  it("reads prefs leniently", () => {
    expect(parsePushPrefs(null)).toEqual(DEFAULT_PUSH_PREFS);
    expect(parsePushPrefs({ done: false, sound: "yes" })).toEqual({
      ...DEFAULT_PUSH_PREFS,
      done: false,
    });
  });
});
