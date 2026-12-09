import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDetachedSessions, reattachConversation } from "./detached-sessions.js";
import { createLiveSessionLookup, type OpeningClient } from "./live-session-lookup.js";
import { createSessionHolds } from "./phone-bridge/holds.js";

const CHANNELS = path.resolve("/home/me/.gg/play/channels");
const CAPTAIN_FILE = path.resolve("/home/me/.gg/sessions/play/captain.jsonl");
const CODER_FILE = path.resolve("/home/me/.gg/sessions/app/coder.jsonl");

interface Fake {
  id: string;
  cwd: string;
  mode: "code";
  chatAgent: "general";
  playChannelId: string | null;
  playProject: string | null;
  busy: boolean;
  sessionPath: () => string | undefined;
  isBusy: () => boolean;
}

function setup() {
  const sessions = new Map<string, Fake>();
  const add = (id: string, file: string, channel: string, project: string | null = null) => {
    const s: Fake = {
      id,
      cwd: project ?? path.join(CHANNELS, channel),
      mode: "code",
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
  const lookup = createLiveSessionLookup({
    sessions: () => sessions.values(),
    headless,
    channelIdOfDir: (cwd) =>
      path.dirname(path.resolve(cwd)) === CHANNELS ? path.basename(cwd) : null,
    reattach: (file, mode, agent) =>
      reattachConversation(detached, file, mode, agent, async () => null),
    findHeld: (file, mode, agent, opts) => holds.findHeld(file, mode, agent, opts),
  });
  const open = (client: OpeningClient, cwd: string, sessionPath?: string) =>
    lookup("code", "general", cwd, sessionPath, client);
  return { add, detached, holds, headless, open };
}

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
