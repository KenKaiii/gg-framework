import { describe, expect, it } from "vitest";
import type { PhoneFrame } from "@kenkaiiii/gg-protocol";
import { Reassembler, splitFrame } from "./frames.js";
import { createSessionHolds } from "./holds.js";
import { matchRoute } from "./rpc.js";
import { SseParser } from "./subscriptions.js";
import { backoffMs } from "./relay-client.js";

describe("route allowlist", () => {
  it("lets the phone drive Play's threads", () => {
    expect(matchRoute("POST", "/prompt")?.scope).toBe("session");
    expect(matchRoute("POST", "/new-session")?.scope).toBe("session");
    expect(matchRoute("POST", "/ask/abc-123")).not.toBeNull();
    expect(matchRoute("GET", "/files?q=src")).not.toBeNull();
    expect(matchRoute("GET", "/image?path=shot.png")?.scope).toBe("session");
    expect(matchRoute("GET", "/proofs/media-part?path=a.mp4&offset=0")?.scope).toBe("session");
    expect(matchRoute("GET", "/projects")?.scope).toBe("session");
    expect(matchRoute("POST", "/mcp/elicit/e1")).not.toBeNull();
    expect(
      matchRoute("GET", "/pr-status?url=https%3A%2F%2Fgithub.com%2Fo%2Fr%2Fpull%2F1")?.scope,
    ).toBe("session");
  });

  it("lets the phone run Play's channels, at daemon scope", () => {
    for (const [m, p] of [
      ["GET", "/play"],
      ["POST", "/play/channels"],
      ["PATCH", "/play/channels/web"],
      ["DELETE", "/play/channels/web"],
      ["POST", "/play/channels/web/folders"],
      ["DELETE", "/play/channels/web/folders"],
      ["PUT", "/play/channels/web/about"],
      ["POST", "/play/channels/web/about/refresh"],
      ["POST", "/play/answer"],
      ["GET", "/play/channels/web/memory"],
      ["DELETE", "/play/channels/web/memory/m1"],
    ] as const) {
      expect(matchRoute(m, p)?.scope, `${m} ${p}`).toBe("daemon");
    }
  });

  it("matches one whole segment for *, nothing more", () => {
    expect(matchRoute("PATCH", "/play/channels/")).toBeNull();
    expect(matchRoute("PATCH", "/play/channels/a/b")).toBeNull();
    expect(matchRoute("PATCH", "/play/channels/a?x=1")).toBeNull();
    expect(matchRoute("PUT", "/play/channels/../about")).toBeNull();
    expect(matchRoute("PUT", "/play/channels/a%2fb/about")).toBeNull();
    expect(matchRoute("GET", "/play/channels/web")).toBeNull();
  });

  it("leaves out what Play doesn't use", () => {
    for (const [m, p] of [
      ["GET", "/goals"],
      ["GET", "/git/overview"],
      ["GET", "/checklist"],
      ["GET", "/feature-map"],
      ["GET", "/memories"],
      ["POST", "/shell/run"],
      ["GET", "/progress"],
      ["GET", "/trophies"],
      ["GET", "/usage?provider=anthropic"],
      ["POST", "/autopilot"],
    ] as const) {
      expect(matchRoute(m, p), `${m} ${p}`).toBeNull();
    }
  });

  it("keeps sign-in, keys, installs and desktop hardware off the phone", () => {
    for (const [m, p] of [
      ["POST", "/auth/apikey"],
      ["POST", "/auth/oauth/start"],
      ["GET", "/auth/status"],
      ["POST", "/mcp/add"],
      ["POST", "/mcp/login"],
      ["POST", "/steroids/install"],
      ["POST", "/telegram"],
      ["POST", "/shell/trust"],
      ["POST", "/workspace/add-dir"],
      ["POST", "/live-preview/start"],
      ["POST", "/hf/pull"],
      ["POST", "/local/endpoints"],
      ["POST", "/session"],
      ["DELETE", "/session/abc"],
      ["POST", "/keep-awake"],
      ["GET", "/export?path=/tmp/x"],
    ] as const) {
      expect(matchRoute(m, p), `${m} ${p}`).toBeNull();
    }
  });

  it("refuses look-alike and traversal paths", () => {
    expect(matchRoute("GET", "/stateX")).toBeNull();
    expect(matchRoute("POST", "/ask/a/b")).toBeNull();
    expect(matchRoute("POST", "/ask/")).toBeNull();
    expect(matchRoute("POST", "/mcp/elicit/..%2fx")).toBeNull();
    expect(matchRoute("GET", "/files/../auth")).toBeNull();
    expect(matchRoute("GET", "state")).toBeNull();
    expect(matchRoute("PUT", "/state")).toBeNull();
    expect(matchRoute("PATCH", "/prompt")).toBeNull();
  });
});

describe("session holds", () => {
  const make = () => {
    const sessions = new Map([
      [
        "s1",
        { mode: "code" as const, chatAgent: "general", sessionPath: () => "/sessions/a.jsonl" },
      ],
    ]);
    const letGo: string[] = [];
    return {
      holds: createSessionHolds({ get: (id) => sessions.get(id), letGo: (id) => letGo.push(id) }),
      letGo,
    };
  };

  it("the last holder letting go detaches or closes it", () => {
    const { holds, letGo } = make();
    holds.windowOpened("s1");
    holds.phoneHold("s1", "p1");
    expect(holds.windowClosed("s1")).toBe(true);
    expect(letGo).toEqual([]);
    holds.phoneRelease("s1", "p1");
    expect(letGo).toEqual(["s1"]);
  });

  it("a phone letting go of a window's session leaves it alone", () => {
    const { holds, letGo } = make();
    holds.windowOpened("s1");
    holds.phoneHold("s1", "p1");
    holds.phoneRelease("s1", "p1");
    expect(letGo).toEqual([]);
    expect(holds.windowClosed("s1")).toBe(false);
  });

  it("finds the live session a window or phone already has open", () => {
    const { holds } = make();
    holds.windowOpened("s1");
    expect(holds.findHeld("/sessions/a.jsonl", "code", "general", { windows: false })).toBeNull();
    expect(holds.findHeld("/sessions/a.jsonl", "code", "general", { windows: true })).toBe("s1");
    expect(holds.findHeld("/sessions/a.jsonl", "chat", "general", { windows: true })).toBeNull();
    holds.phoneHold("s1", "p1");
    expect(holds.findHeld("/sessions/a.jsonl", "code", "general", { windows: false })).toBe("s1");
    expect(holds.heldBy("p1")).toEqual(["s1"]);
    holds.forget("s1");
    expect(holds.heldBy("p1")).toEqual([]);
  });
});

describe("SSE parsing", () => {
  it("parses frames split across chunks and skips comments", () => {
    const p = new SseParser();
    expect(p.push('retry: 1000\n\n: ping\n\ndata: {"type":"rea')).toEqual([]);
    expect(p.push('dy","data":{"a":1}}\n\ndata: {"type":"x"}\r\n\r\n')).toEqual([
      { type: "ready", data: { a: 1 } },
      { type: "x", data: null },
    ]);
  });
});

describe("chunks", () => {
  it("round-trips a large frame in any order, once", () => {
    const frame: PhoneFrame = { k: "box", box: { n: "n", c: "z".repeat(1_300_000) } };
    const pieces = splitFrame(frame);
    expect(pieces.length).toBe(3);
    const r = new Reassembler();
    const [a, b, c] = pieces as Extract<PhoneFrame, { k: "chunk" }>[];
    expect(r.push(c!)).toBeNull();
    expect(r.push(c!)).toBeNull();
    expect(r.push(a!)).toBeNull();
    expect(r.push(b!)).toEqual(frame);
  });

  it("leaves small frames whole", () => {
    const f: PhoneFrame = { k: "reject", reason: "bad_box" };
    expect(splitFrame(f)).toEqual([f]);
  });
});

describe("relay backoff", () => {
  it("grows to 30s with jitter", () => {
    expect(backoffMs(0, () => 0)).toBe(500);
    expect(backoffMs(0, () => 1)).toBe(1000);
    expect(backoffMs(10, () => 1)).toBe(30_000);
  });
});
