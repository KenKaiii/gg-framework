import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createDetachedSessions } from "./detached-sessions.js";
import { createLiveSessionLookup, type OpeningClient } from "./live-session-lookup.js";
import { createSessionHolds } from "./phone-bridge/holds.js";

const CHAT = path.resolve("/home/me/GG Chat");
const CHANNELS = path.resolve("/home/me/.gg/play/channels");
const CAPTAIN_FILE = path.resolve("/home/me/.gg/sessions/play/captain.jsonl");
const CODER_FILE = path.resolve("/home/me/.gg/sessions/app/coder.jsonl");

interface Fake {
  id: string;
  cwd: string;
  mode: "code" | "chat";
  chatAgent: "general" | "therapist";
  playChannelId: string | null;
  playProject: string | null;
  busy: boolean;
  sessionPath: () => string | undefined;
  isBusy: () => boolean;
}

function setup() {
  const sessions = new Map<string, Fake>();
  const add = (id: string, file: string, channel: string | null, project: string | null = null) => {
    const s: Fake = {
      id,
      cwd: project ?? (channel ? path.join(CHANNELS, channel) : CHAT),
      mode: channel ? "code" : "chat",
      chatAgent: "general",
      playChannelId: channel,
      playProject: project,
      busy: true,
      sessionPath: () => file,
      isBusy: () => s.busy,
    };
    sessions.set(id, s);
    return s;
  };
  const detached = createDetachedSessions({
    get: (id) => sessions.get(id),
    close: (id) => sessions.delete(id),
    announce: () => {},
  });
  const holds = createSessionHolds({ get: (id) => sessions.get(id), letGo: () => {} });
  const headless = new Set<string>();
  const newestCheckpoint = vi.fn(async (file: string) => file);
  const lookup = createLiveSessionLookup({
    sessions: () => sessions.values(),
    headless,
    channelIdOfDir: (cwd) =>
      path.dirname(path.resolve(cwd)) === CHANNELS ? path.basename(cwd) : null,
    newestCheckpoint,
    reattach: detached.reattach,
    findHeld: holds.findHeld,
  });
  const open = (client: OpeningClient, cwd: string, sessionPath?: string) =>
    lookup("code", cwd, sessionPath, client);
  return { add, detached, holds, headless, open, lookup, newestCheckpoint };
}

describe("reopening a conversation", () => {
  it("finds a detached session through the conversation's newest checkpoint", async () => {
    const t = setup();
    t.add("a", "/s/compacted.jsonl", null);
    t.detached.detach("a");
    t.newestCheckpoint.mockResolvedValue("/s/compacted.jsonl");
    await expect(t.lookup("chat", CHAT, "/s/original.jsonl", "window")).resolves.toBe("a");
    expect(t.detached.size).toBe(0);
  });

  it("skips the lookup when the path matches, and misses an unrelated conversation", async () => {
    const t = setup();
    t.add("a", "/s/a.jsonl", null);
    t.detached.detach("a");
    await expect(t.lookup("chat", CHAT, "/s/a.jsonl", "window")).resolves.toBe("a");
    expect(t.newestCheckpoint).not.toHaveBeenCalled();
    await expect(t.lookup("chat", CHAT, "/s/b.jsonl", "window")).resolves.toBeNull();
  });

  it("shares a handed-off chat that a phone compacted while the window was away", async () => {
    const t = setup();
    const chat = t.add("a", "/s/original.jsonl", null);
    t.holds.phoneHold("a", "phone:a");
    chat.chatAgent = "therapist";
    chat.sessionPath = () => "/s/compacted.jsonl";
    t.newestCheckpoint.mockResolvedValue("/s/compacted.jsonl");
    await expect(t.lookup("chat", CHAT, "/s/original.jsonl", "window")).resolves.toBe("a");
    expect(t.newestCheckpoint).toHaveBeenCalledWith("/s/original.jsonl", CHAT);
    await expect(t.lookup("code", CHAT, "/s/original.jsonl", "window")).resolves.toBeNull();
  });
});

const CLIENTS: OpeningClient[] = ["window", "phone"];

describe("opening a Play thread shares its live session", () => {
  it.each(CLIENTS)(
    "a %s opening a headless captain by its file gets the same session",
    async (client) => {
      const t = setup();
      t.add("lead", CAPTAIN_FILE, "web");
      t.headless.add("lead");
      expect(await t.open(client, path.join(CHANNELS, "web"), CAPTAIN_FILE)).toBe("lead");
    },
  );

  it.each(CLIENTS)(
    "a %s opening a channel's folder with no file gets its live captain",
    async (client) => {
      const t = setup();
      t.add("lead", CAPTAIN_FILE, "web");
      t.headless.add("lead");
      expect(await t.open(client, path.join(CHANNELS, "web"))).toBe("lead");
      expect(await t.open(client, path.join(CHANNELS, "other"))).toBeNull();
    },
  );

  it.each(CLIENTS)("a %s takes back a captain working in the background", async (client) => {
    const t = setup();
    t.add("lead", CAPTAIN_FILE, "web");
    expect(t.detached.detach("lead")).toBe(true);
    expect(await t.open(client, path.join(CHANNELS, "web"))).toBe("lead");
    expect(t.detached.size).toBe(0);
  });

  it.each(CLIENTS)(
    "a %s opening a headless coder by its file gets the same session",
    async (client) => {
      const t = setup();
      t.add("coder", CODER_FILE, "web", "/home/me/app");
      t.headless.add("coder");
      expect(await t.open(client, "/home/me/app", CODER_FILE)).toBe("coder");
    },
  );

  it("a window shares what a phone holds; a phone shares what a window holds", async () => {
    const t = setup();
    t.add("lead", CAPTAIN_FILE, "web");
    t.holds.phoneHold("lead", "phone:a");
    expect(await t.open("window", path.join(CHANNELS, "web"), CAPTAIN_FILE)).toBe("lead");
    const u = setup();
    u.add("lead", CAPTAIN_FILE, "web");
    u.holds.windowOpened("lead");
    expect(await u.open("phone", path.join(CHANNELS, "web"), CAPTAIN_FILE)).toBe("lead");
    // A second window opens its own, as before.
    expect(await u.open("window", path.join(CHANNELS, "web"), CAPTAIN_FILE)).toBeNull();
  });
});
