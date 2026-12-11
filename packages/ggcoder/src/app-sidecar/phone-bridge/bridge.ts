// The phone bridge: links paired phones to this daemon through the relay.
// Runs inside the daemon; every phone request becomes one of the daemon's own
// loopback routes (rpc.ts), every watched session its own event stream.
import os from "node:os";
import type {
  PhoneLiveSession,
  PhoneMachine,
  PhoneOpenSessionRequest,
  PhoneOpenSessionResponse,
  PhoneRequest,
  PhoneStatus,
  PhoneToHost,
  PlayState,
} from "@kenkaiiii/gg-protocol";
import { PhoneLink } from "./link.js";
import { createLiveFeed } from "./live.js";
import { DEFAULT_RELAY, PhoneRegistry } from "./pairing.js";
import { fromB64url } from "./crypto.js";
import { createPushNotifier, parsePushPrefs, pushFrame, type PushNotice } from "./push.js";
import { RelayHostClient } from "./relay-client.js";
import {
  daemonRequest,
  matchRoute,
  type DaemonAddress,
  type DaemonReply,
  phoneBody,
} from "./rpc.js";
import { subscribe, type Subscription } from "./subscriptions.js";

/** What the daemon lends the bridge (implemented in app-sidecar.ts). */
export interface PhoneSessionHost {
  /** Open (or join) a conversation and hold it for this phone. */
  open(req: PhoneOpenSessionRequest, holder: string): Promise<PhoneOpenSessionResponse>;
  release(sessionId: string, holder: string): void;
  holds(sessionId: string, holder: string): boolean;
  live(): PhoneLiveSession[];
  /** Play's state as the desktop's windows get it (play-routes.ts buildPlayState). */
  playState(): Promise<PlayState>;
}

export interface PhoneBridgeOptions {
  file: string;
  daemon: DaemonAddress;
  host: PhoneSessionHost;
  version: string;
  log: (level: "INFO" | "WARN", message: string, data?: Record<string, string>) => void;
  /** The relay used until one is set; null: none (Settings must set one). */
  defaultRelay?: string | null;
  /** A phone that drops off keeps its sessions this long before they're let go. */
  graceMs?: number;
  now?: () => number;
  WebSocketImpl?: typeof WebSocket;
}

const HOME_HOLDER = "phone:home";

export function machineInfo(): PhoneMachine {
  const name = os.hostname().replace(/\.local$/i, "") || "Computer";
  return { name, platform: process.platform };
}

interface LinkState {
  link: PhoneLink;
  subs: Map<string, Subscription>;
}

export type PhoneBridge = Awaited<ReturnType<typeof startPhoneBridge>>;

export async function startPhoneBridge(opts: PhoneBridgeOptions) {
  const now = opts.now ?? (() => Date.now());
  const graceMs = opts.graceMs ?? 60_000;
  const registry = await PhoneRegistry.load(opts.file, {
    defaultRelay: opts.defaultRelay === undefined ? DEFAULT_RELAY : opts.defaultRelay,
  });
  const links = new Map<string, LinkState>();
  const letGoTimers = new Map<string, NodeJS.Timeout>();
  let relay: RelayHostClient | null = null;
  let home: Promise<string> | null = null;
  let homeTimer: NodeJS.Timeout | null = null;

  const holderFor = (phoneId: string) => `phone:${phoneId}`;
  const linksOf = (phoneId: string) =>
    [...links.entries()].filter(([, s]) => s.link.phone?.id === phoneId);

  const notifier = createPushNotifier({ now });

  /** Each phone with pushes on gets its own sealed copy; phones watching still get it (they hide the banner). */
  const sendPushes = (notices: PushNotice[]) => {
    if (notices.length === 0 || !relay?.online) return;
    for (const phone of registry.phones()) {
      const key = phone.push ? fromB64url(phone.push.key, 32) : null;
      if (!phone.push || !key) continue;
      for (const n of notices) {
        const frame = pushFrame(n, key, phone.push.prefs);
        if (frame) relay.push(phone.tokenHash, frame.sealed, frame.sound, frame.collapse);
      }
    }
  };

  const live = createLiveFeed({
    list: () => opts.host.live(),
    push: (sessions) => {
      for (const { link } of links.values()) if (link.authed) link.send({ t: "live", sessions });
      sendPushes(notifier.live(sessions));
    },
  });

  const wanted = () =>
    registry.relay !== null &&
    (registry.phones().length > 0 || registry.pendingPairing(now()) !== null);

  /** Connect when there's a phone (or a pairing code) to serve; otherwise stay off the relay. */
  const syncRelay = () => {
    if (!wanted()) {
      relay?.stop();
      relay = null;
      live.stop();
      notifier.reset();
      return;
    }
    if (relay) return;
    relay = new RelayHostClient({
      relay: registry.relay!,
      room: registry.room,
      identity: registry.identity,
      grants: () => registry.grants(now()),
      refresh: () => registry.refresh(),
      WebSocketImpl: opts.WebSocketImpl,
      events: {
        onReady: (clients) => {
          opts.log("INFO", "phone relay online", { clients: String(clients.length) });
          for (const c of clients) addLink(c);
        },
        onJoin: (c) => addLink(c),
        onLeave: (c) => dropLink(c),
        onFrame: (c, frame) => {
          const state = links.get(c) ?? addLink(c);
          void state.link.receive(frame).catch((err: unknown) => {
            opts.log("WARN", "phone frame failed", { error: String(err) });
          });
        },
        onOffline: () => {
          for (const c of [...links.keys()]) dropLink(c);
        },
        log: (level, message, data) => opts.log(level, message, data),
      },
    });
    relay.start();
    live.start();
    // Requests already open aren't news: only ones that appear after this are pushed.
    void opts.host.playState().then(
      (state) => void notifier.play(state),
      () => {},
    );
  };

  const addLink = (client: string): LinkState => {
    const existing = links.get(client);
    if (existing) return existing;
    const state: LinkState = {
      subs: new Map(),
      link: new PhoneLink({
        registry,
        machine: machineInfo,
        version: opts.version,
        now,
        send: (frame) => relay?.sendTo(client, frame),
        onAuthed: (phone, paired) => {
          opts.log("INFO", paired ? "phone paired" : "phone linked", { phone: phone.id });
          const pending = letGoTimers.get(phone.id);
          if (pending) clearTimeout(pending);
          letGoTimers.delete(phone.id);
          if (homeTimer) clearTimeout(homeTimer);
          homeTimer = null;
          // The pairing token is spent: the relay should now accept only the device token.
          if (paired) relay?.pushGrants();
          void registry.touch(phone.id, now());
          state.link.send({ t: "live", sessions: live.current() });
          void opts.host.playState().then(
            (play) => state.link.send({ t: "play", state: play }),
            (err: unknown) => opts.log("WARN", "phone play state failed", { error: String(err) }),
          );
        },
        onMessage: (msg) => void handle(client, state, msg),
        onRejected: (reason) => {
          opts.log("WARN", "phone link refused", { reason });
          relay?.kick(client);
        },
      }),
    };
    links.set(client, state);
    return state;
  };

  const dropLink = (client: string) => {
    const state = links.get(client);
    if (!state) return;
    links.delete(client);
    for (const sub of state.subs.values()) sub.close();
    const phoneId = state.link.phone?.id;
    if (!phoneId || linksOf(phoneId).length > 0) return;
    // A phone that drops briefly (app in the background) keeps its sessions.
    const timer = setTimeout(() => {
      letGoTimers.delete(phoneId);
      if (linksOf(phoneId).length > 0) return;
      releaseAll(phoneId);
    }, graceMs);
    timer.unref?.();
    letGoTimers.set(phoneId, timer);
    if (links.size === 0 && home && !homeTimer) {
      homeTimer = setTimeout(() => {
        homeTimer = null;
        if (links.size > 0 || !home) return;
        const h = home;
        home = null;
        void h.then((id) => opts.host.release(id, HOME_HOLDER)).catch(() => {});
      }, graceMs);
      homeTimer.unref?.();
    }
  };

  const releaseAll = (phoneId: string) => {
    const holder = holderFor(phoneId);
    for (const id of opts.host.live().map((s) => s.sessionId)) {
      if (opts.host.holds(id, holder)) opts.host.release(id, holder);
    }
    live.refresh();
  };

  /** The session home-screen requests run in (projects, goals), opened on first need. */
  const homeSession = (): Promise<string> => {
    home ??= opts.host
      .open({ cwd: os.homedir(), mode: "code" }, HOME_HOLDER)
      .then((r) => r.sessionId)
      .catch((err: unknown) => {
        home = null;
        throw err;
      });
    return home;
  };

  const reply = (state: LinkState, id: number, r: DaemonReply): void => {
    state.link.send({ t: "res", id, status: r.status, body: r.body });
  };

  const handle = async (client: string, state: LinkState, msg: PhoneToHost): Promise<void> => {
    const phone = state.link.phone;
    if (!phone) return;
    void registry.touch(phone.id, now());
    const holder = holderFor(phone.id);
    switch (msg.t) {
      case "ping":
        state.link.send({ t: "pong" });
        return;
      case "sub": {
        const session = msg.session;
        if (typeof session !== "string" || state.subs.has(session)) return;
        if (!opts.host.holds(session, holder)) {
          state.link.send({ t: "evt", session, type: "session_gone", data: null });
          return;
        }
        state.subs.set(
          session,
          subscribe(
            opts.daemon,
            session,
            (f) => state.link.send({ t: "evt", session, type: f.type, data: f.data }),
            () => {
              state.subs.delete(session);
              state.link.send({ t: "evt", session, type: "session_gone", data: null });
            },
          ),
        );
        return;
      }
      case "unsub":
        state.subs.get(msg.session)?.close();
        state.subs.delete(msg.session);
        return;
      case "req": {
        const r = await request(holder, msg).catch((err: unknown) => ({
          status: 500,
          body: { error: err instanceof Error ? err.message : String(err) },
        }));
        reply(state, msg.id, r);
        return;
      }
      default:
        void client;
    }
  };

  const request = async (holder: string, msg: PhoneRequest): Promise<DaemonReply> => {
    if (typeof msg.path !== "string") return { status: 400, body: { error: "bad request" } };
    if (msg.path.startsWith("/phone/")) return phoneRoute(holder, msg);
    const rule = matchRoute(msg.method, msg.path);
    if (!rule) return { status: 403, body: { error: "Not available from the phone." } };
    if (rule.scope === "daemon")
      return daemonRequest(opts.daemon, msg.method, msg.path, { body: msg.body });
    let session = msg.session;
    if (session === undefined) session = await homeSession();
    else if (typeof session !== "string" || !opts.host.holds(session, holder)) {
      return { status: 409, body: { error: "Open this session first." } };
    }
    return daemonRequest(opts.daemon, msg.method, msg.path, {
      session,
      body: phoneBody(msg.method, msg.path, msg.body),
    });
  };

  const phoneRoute = async (holder: string, msg: PhoneRequest): Promise<DaemonReply> => {
    const body = (msg.body ?? {}) as Record<string, unknown>;
    if (msg.method === "POST" && msg.path === "/phone/open") {
      const req: PhoneOpenSessionRequest = {};
      if (typeof body.cwd === "string" && body.cwd) req.cwd = body.cwd;
      if (body.mode === "code" || body.mode === "chat") req.mode = body.mode;
      if (
        body.chatAgent === "general" ||
        body.chatAgent === "therapist" ||
        body.chatAgent === "research"
      ) {
        req.chatAgent = body.chatAgent;
      }
      if (typeof body.sessionPath === "string" && body.sessionPath)
        req.sessionPath = body.sessionPath;
      // A chat (no project) lives in the home folder, as on the desktop's Chat screen.
      if (!req.cwd && !req.sessionPath && req.mode === "chat") req.cwd = os.homedir();
      if (!req.cwd && !req.sessionPath)
        return { status: 400, body: { error: "cwd or sessionPath is required" } };
      const opened = await opts.host.open(req, holder);
      live.refresh();
      return { status: 200, body: opened };
    }
    if (msg.method === "POST" && msg.path === "/phone/release") {
      if (typeof body.session === "string") opts.host.release(body.session, holder);
      live.refresh();
      return { status: 200, body: { ok: true } };
    }
    // The phone unpairs itself (its Settings › Unpair).
    if (msg.method === "POST" && msg.path === "/phone/forget") {
      const id = holder.slice("phone:".length);
      setTimeout(() => void control.unpair(id), 0);
      return { status: 200, body: { ok: true } };
    }
    // The phone's push key and prefs (Settings › Notifications), or null to stop pushes.
    if (msg.method === "POST" && msg.path === "/phone/push") {
      const id = holder.slice("phone:".length);
      const key = body.key;
      if (key !== null && (typeof key !== "string" || !fromB64url(key, 32))) {
        return { status: 400, body: { error: "key must be 32 bytes, base64url" } };
      }
      const ok = await registry.setPush(
        id,
        key === null ? null : { key, prefs: parsePushPrefs(body.prefs) },
      );
      return ok
        ? { status: 200, body: { ok: true } }
        : { status: 404, body: { error: "unknown phone" } };
    }
    if (msg.method === "GET" && msg.path === "/phone/live") {
      return { status: 200, body: { sessions: live.current() } };
    }
    return { status: 404, body: { error: "unknown phone route" } };
  };

  syncRelay();

  const control = {
    status(): PhoneStatus {
      const connected = new Set(
        [...links.values()].flatMap((s) => (s.link.phone ? [s.link.phone.id] : [])),
      );
      const pending = registry.pendingPairing(now());
      return {
        relay: registry.relay,
        online: relay?.online ?? false,
        phones: registry.phones().map((p) => ({
          id: p.id,
          name: p.name,
          platform: p.platform,
          pairedAt: p.pairedAt,
          lastSeenAt: p.lastSeenAt,
          connected: connected.has(p.id),
        })),
        pairing: pending ? { url: pending.url, expiresAt: pending.expiresAt } : null,
      };
    },
    async setRelay(url: string): Promise<void> {
      const before = registry.relay;
      await registry.setRelay(url);
      if (registry.relay !== before) {
        relay?.stop();
        relay = null;
      }
      syncRelay();
    },
    startPairing(): { url: string; expiresAt: number } {
      const p = registry.startPairing(machineInfo().name, now());
      syncRelay();
      relay?.pushGrants();
      // Off the relay again once the code lapses unused (and no phone is paired).
      const t = setTimeout(syncRelay, p.expiresAt - now() + 1000);
      t.unref?.();
      return { url: p.url, expiresAt: p.expiresAt };
    },
    /** Play changed: every linked phone gets the new state. */
    pushPlay(state: PlayState): void {
      for (const { link } of links.values()) if (link.authed) link.send({ t: "play", state });
      sendPushes(notifier.play(state));
    },
    cancelPairing(): void {
      registry.cancelPairing();
      relay?.pushGrants();
      syncRelay();
    },
    async unpair(id: string): Promise<boolean> {
      const gone = await registry.unpair(id);
      if (!gone) return false;
      for (const [client, state] of linksOf(id)) {
        state.link.send({ t: "bye", reason: "unpaired" });
        dropLink(client);
        relay?.kick(client);
      }
      const timer = letGoTimers.get(id);
      if (timer) clearTimeout(timer);
      letGoTimers.delete(id);
      releaseAll(id);
      // Revokes its token at the relay, which also closes any link it still has.
      relay?.pushGrants();
      syncRelay();
      opts.log("INFO", "phone unpaired", { phone: id });
      return true;
    },
    stop(): void {
      for (const c of [...links.keys()]) dropLink(c);
      for (const t of letGoTimers.values()) clearTimeout(t);
      if (homeTimer) clearTimeout(homeTimer);
      relay?.stop();
      relay = null;
      live.stop();
    },
  };
  return control;
}
