import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { ed25519 } from "@noble/curves/ed25519.js";
import type {
  HostToPhone,
  PhoneFrame,
  PhoneLiveSession,
  PhonePairingPayload,
  PhoneWelcome,
  PlayState,
} from "@kenkaiiii/gg-protocol";
import {
  fromB64url,
  newX25519,
  openBox,
  pairingDerivations,
  phoneOpenKey,
  phoneSessionKeys,
  seal,
  toB64url,
  tokenHash,
  type KeyPair,
  type SessionKeys,
} from "./crypto.js";
import { startPhoneBridge, type PhoneBridge, type PhoneSessionHost } from "./bridge.js";
import { PhoneRegistry } from "./pairing.js";
import { Reassembler, splitFrame } from "./frames.js";
import { openPush } from "./push.js";

// ── A relay in memory, speaking the real relay's frames ─────────────────────
class FakeRelay {
  host: FakeSocket | null = null;
  grants: { hash: string; expiresAt?: number }[] = [];
  clients = new Map<string, FakeClient>();
  seq = 0;
  hostAuthed = false;
  pushes: { to: string; sealed: string; sound: string | null; collapse: string }[] = [];
  fromHost(frame: Record<string, unknown>) {
    switch (frame.t) {
      case "push":
        this.pushes.push(frame as unknown as (typeof this.pushes)[number]);
        return;
      case "auth": {
        const ok = ed25519.verify(
          fromB64url(frame.sig as string, 64)!,
          new TextEncoder().encode(`gg-relay-host:${this.room}:n0`),
          fromB64url(frame.key as string, 32)!,
        );
        this.hostAuthed = ok;
        if (ok) this.toHost({ t: "ready", clients: [...this.clients.keys()] });
        return;
      }
      case "tokens":
        this.grants = frame.grants as typeof this.grants;
        for (const [id, c] of this.clients) {
          if (!this.grants.some((g) => g.hash === c.tokenHash)) this.dropClient(id, 4004);
        }
        return;
      case "to":
        this.clients.get(frame.c as string)?.receive(frame.d as PhoneFrame);
        return;
      case "kick":
        this.dropClient(frame.c as string, 4003);
        return;
    }
  }
  room = "";
  toHost(frame: unknown) {
    this.host?.deliver(JSON.stringify(frame));
  }
  connectClient(token: string): FakeClient | null {
    const hash = tokenHash(token);
    if (!this.grants.some((g) => g.hash === hash && (g.expiresAt ?? Infinity) > Date.now()))
      return null;
    const id = `c${++this.seq}`;
    const c = new FakeClient(this, id, hash);
    this.clients.set(id, c);
    this.toHost({ t: "join", c: id });
    return c;
  }
  dropClient(id: string, code: number) {
    const c = this.clients.get(id);
    if (!c) return;
    this.clients.delete(id);
    c.closedWith = code;
    this.toHost({ t: "leave", c: id });
  }
}

class FakeClient {
  frames: PhoneFrame[] = [];
  closedWith: number | null = null;
  constructor(
    private readonly relay: FakeRelay,
    readonly id: string,
    readonly tokenHash: string,
  ) {}
  receive(f: PhoneFrame) {
    this.frames.push(f);
  }
  send(f: PhoneFrame) {
    for (const piece of splitFrame(f)) this.relay.toHost({ t: "from", c: this.id, d: piece });
  }
}

class FakeSocket {
  static relay: FakeRelay;
  readyState = 0;
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  constructor(url: string) {
    const relay = FakeSocket.relay;
    relay.room = /rooms\/([0-9a-f]+)\/host/.exec(url)![1]!;
    relay.host = this;
    queueMicrotask(() => {
      this.readyState = 1;
      this.deliver(JSON.stringify({ t: "challenge", nonce: "n0" }));
    });
  }
  deliver(text: string) {
    this.onmessage?.({ data: text });
  }
  send(text: string) {
    const f = JSON.parse(text) as Record<string, unknown>;
    if (f.t !== "ping") FakeSocket.relay.fromHost(f);
  }
  close() {
    this.readyState = 3;
  }
}

// ── A daemon with a few routes ──────────────────────────────────────────────
const TOKEN = "daemon-token";
let daemon: http.Server;
let port: number;
const seen: { method: string; url: string; session: string | undefined; body: string }[] = [];

function startDaemon(): Promise<void> {
  daemon = http.createServer((req, res) => {
    if (req.headers["x-gg-token"] !== TOKEN) {
      res.writeHead(401).end();
      return;
    }
    const session = req.headers["x-gg-session"] as string | undefined;
    const entry = { method: req.method!, url: req.url!, session, body: "" };
    seen.push(entry);
    req.on("data", (chunk: Buffer) => (entry.body += chunk.toString("utf8")));
    if (req.url?.startsWith("/events?session=s1")) {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(`retry: 1000\n\n`);
      res.write(`data: ${JSON.stringify({ type: "ready", data: { running: false } })}\n\n`);
      res.write(`data: ${JSON.stringify({ type: "text_delta", data: { text: "hi" } })}\n\n`);
      return;
    }
    if (req.url?.startsWith("/events")) {
      res.writeHead(404).end();
      return;
    }
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          url: req.url,
          session,
          big: req.url === "/history" ? "x".repeat(900_000) : undefined,
        }),
      );
    });
  });
  return new Promise((resolve) =>
    daemon.listen(0, "127.0.0.1", () => {
      port = (daemon.address() as AddressInfo).port;
      resolve();
    }),
  );
}

// ── The phone ───────────────────────────────────────────────────────────────
class TestPhone {
  static readonly key: KeyPair = newX25519();
  keys: SessionKeys | null = null;
  q = 0;
  read = 0;
  private readonly chunks = new Reassembler();
  constructor(
    public client: FakeClient,
    private readonly hostKey: Uint8Array,
    private readonly me: KeyPair = TestPhone.key,
  ) {}
  async open(hello: unknown): Promise<PhoneWelcome | { reject: string }> {
    const eph = newX25519();
    this.client.send({
      k: "open",
      pub: toB64url(this.me.pub),
      eph: toB64url(eph.pub),
      box: seal(phoneOpenKey(this.me, eph, this.hostKey), "open", hello),
    });
    const f = await this.next();
    if (f.k === "reject") return { reject: f.reason };
    if (f.k !== "accept") throw new Error(`unexpected ${f.k}`);
    this.keys = phoneSessionKeys(this.me, eph, this.hostKey, fromB64url(f.eph, 32)!);
    return openBox<PhoneWelcome>(this.keys.h2c, "h2c", f.box)!;
  }
  async next(): Promise<PhoneFrame> {
    for (let i = 0; i < 200; i++) {
      const f = this.client.frames[this.read];
      if (f) {
        this.read++;
        if (f.k !== "chunk") return f;
        const whole = this.chunks.push(f);
        if (whole) return whole;
        continue;
      }
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error("no frame");
  }
  send(msg: Record<string, unknown>) {
    const box = seal(this.keys!.c2h, "c2h", { ...msg, q: ++this.q });
    this.client.send({ k: "box", box });
    return box;
  }
  async msg(): Promise<HostToPhone> {
    const f = await this.next();
    if (f.k !== "box") throw new Error(`unexpected ${f.k}`);
    return openBox<HostToPhone>(this.keys!.h2c, "h2c", f.box)!;
  }
  /** The next message matching `pred`, skipping live pushes. */
  async until(pred: (m: HostToPhone) => boolean): Promise<HostToPhone> {
    for (;;) {
      const m = await this.msg();
      if (pred(m)) return m;
    }
  }
  async req(id: number, method: string, p: string, extra: Record<string, unknown> = {}) {
    this.send({ t: "req", id, method, path: p, ...extra });
    return (await this.until((m) => m.t === "res" && m.id === id)) as Extract<
      HostToPhone,
      { t: "res" }
    >;
  }
}

// ── Sessions the daemon would hold ─────────────────────────────────────────
const PLAY: PlayState = { channels: [], requests: [] };

function fakeHost(): PhoneSessionHost & {
  held: Map<string, Set<string>>;
  status: Map<string, PhoneLiveSession["status"]>;
  play: Set<string>;
} {
  const held = new Map<string, Set<string>>();
  const status = new Map<string, PhoneLiveSession["status"]>();
  const play = new Set<string>();
  let n = 0;
  return {
    held,
    status,
    play,
    playState: async () => PLAY,
    open: async (req, holder) => {
      const id = req.cwd === os.homedir() ? `home${++n}` : "s1";
      if (!held.has(id)) held.set(id, new Set());
      held.get(id)!.add(holder);
      return { sessionId: id, sessionPath: req.sessionPath ?? null, cwd: req.cwd ?? "/p" };
    },
    release: (id, holder) => {
      held.get(id)?.delete(holder);
    },
    holds: (id, holder) => held.get(id)?.has(holder) ?? false,
    live: (): PhoneLiveSession[] =>
      [...held.keys()].map((id) => ({
        sessionId: id,
        sessionPath: null,
        cwd: "/p",
        mode: "code",
        chatAgent: "general",
        title: null,
        status: status.get(id) ?? "idle",
        window: false,
        phone: (held.get(id)?.size ?? 0) > 0,
        ...(play.has(id) ? { play: { channelId: "web", project: "/p" } } : {}),
      })),
  };
}

let dir: string;
let bridge: PhoneBridge;
let relay: FakeRelay;
let host: ReturnType<typeof fakeHost>;
let skew = 0;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "gg-bridge-"));
  await startDaemon();
  relay = new FakeRelay();
  FakeSocket.relay = relay;
  host = fakeHost();
  skew = 0;
  bridge = await startPhoneBridge({
    now: () => Date.now() + skew,
    file: path.join(dir, "phone.json"),
    daemon: { port, token: TOKEN },
    host,
    version: "9.9.9",
    log: () => {},
    graceMs: 50,
    WebSocketImpl: FakeSocket as unknown as typeof WebSocket,
  });
});

afterEach(async () => {
  bridge.stop();
  daemon.closeAllConnections();
  await new Promise((r) => daemon.close(r));
  await fs.rm(dir, { recursive: true, force: true });
  seen.length = 0;
});

const settle = () => new Promise((r) => setTimeout(r, 20));

async function pairPhone() {
  await bridge.setRelay("wss://relay.example.com");
  const { url } = bridge.startPairing();
  // Grants go out only after the phone file is re-read, which can outlast a fixed wait on CI.
  await vi.waitFor(() => expect(relay.grants.length).toBeGreaterThan(0));
  expect(relay.hostAuthed).toBe(true);
  const payload = JSON.parse(
    Buffer.from(new URL(url).searchParams.get("d")!, "base64url").toString(),
  ) as PhonePairingPayload;
  const { relayToken, proof } = pairingDerivations(fromB64url(payload.secret, 32)!);
  const client = relay.connectClient(relayToken)!;
  expect(client).not.toBeNull();
  const phone = new TestPhone(client, fromB64url(payload.key, 32)!);
  const welcome = (await phone.open({
    t: "pair",
    proof,
    name: "iPhone",
    platform: "ios",
  })) as PhoneWelcome;
  // The spent pairing token is revoked at once; the phone comes back with its device token.
  await settle();
  expect(client.closedWith).toBe(4004);
  const linked = new TestPhone(
    relay.connectClient(welcome.device!.token)!,
    fromB64url(payload.key, 32)!,
  );
  expect(await linked.open({ t: "resume" })).toMatchObject({ t: "welcome" });
  return { phone: linked, welcome, relayToken, payload };
}

describe("phone bridge", () => {
  it("stays off the relay until there's a phone or a pairing code", async () => {
    await bridge.setRelay("wss://relay.example.com");
    await settle();
    expect(relay.host).toBeNull();
    expect(bridge.status()).toMatchObject({
      relay: "wss://relay.example.com",
      online: false,
      phones: [],
    });
  });

  it("pairs a phone once, then only its device token gets in", async () => {
    const { welcome, relayToken, payload } = await pairPhone();
    expect(welcome.device?.token).toBeTruthy();
    expect(welcome.version).toBe("9.9.9");
    await settle();
    expect(relay.connectClient(relayToken)).toBeNull();
    expect(bridge.status().phones).toMatchObject([
      { name: "iPhone", platform: "ios", connected: true },
    ]);
    expect(bridge.status().pairing).toBeNull();

    const again = relay.connectClient(welcome.device!.token)!;
    const second = new TestPhone(again, fromB64url(payload.key, 32)!);
    expect(await second.open({ t: "resume" })).toMatchObject({ t: "welcome" });
    // A link that already finished its handshake ignores another open.
    await expect(second.open({ t: "resume" })).rejects.toThrow(/unexpected box|no frame/);
  });

  // Regression: two GG Coders on one computer share the file and the room. The one that hadn't
  // paired the phone pushed its stale list on taking the room, and the relay turned the phone away.
  it("keeps a phone another GG Coder on this computer paired, when this one takes the room", async () => {
    await pairPhone();
    const other = await PhoneRegistry.load(path.join(dir, "phone.json"));
    const second = await other.addPhone(
      { pub: toB64url(newX25519().pub), name: "iPad", platform: "ios" },
      Date.now(),
    );
    relay.grants.push({ hash: tokenHash(second.token) });
    const client = relay.connectClient(second.token)!;

    relay.toHost({ t: "ready", clients: [...relay.clients.keys()] });
    await vi.waitFor(() =>
      expect(bridge.status().phones.map((p) => p.name)).toEqual(["iPhone", "iPad"]),
    );
    await settle();
    expect(relay.grants.some((g) => g.hash === tokenHash(second.token))).toBe(true);
    expect(client.closedWith).toBeNull();
    expect(bridge.status().phones.map((p) => p.name)).toEqual(["iPhone", "iPad"]);
  });

  it("refuses an unknown phone and a wrong pairing proof", async () => {
    const { welcome, payload } = await pairPhone();
    const stranger = new TestPhone(
      relay.connectClient(welcome.device!.token)!,
      fromB64url(payload.key, 32)!,
      newX25519(),
    );
    expect(await stranger.open({ t: "resume" })).toEqual({ reject: "unknown_phone" });

    bridge.startPairing();
    await settle();
    const p2 = JSON.parse(
      Buffer.from(
        new URL(bridge.status().pairing!.url).searchParams.get("d")!,
        "base64url",
      ).toString(),
    );
    const { relayToken } = pairingDerivations(fromB64url(p2.secret, 32)!);
    const guesser = new TestPhone(
      relayToken ? relay.connectClient(relayToken)! : null!,
      fromB64url(payload.key, 32)!,
      newX25519(),
    );
    expect(
      await guesser.open({
        t: "pair",
        proof: toB64url(new Uint8Array(32)),
        name: "x",
        platform: "ios",
      }),
    ).toEqual({
      reject: "bad_proof",
    });
  });

  it("runs allowlisted routes in sessions the phone holds, and streams their events", async () => {
    const { phone } = await pairPhone();
    const opened = await phone.req(1, "POST", "/phone/open", { body: { cwd: "/p", mode: "code" } });
    expect(opened).toMatchObject({ status: 200, body: { sessionId: "s1" } });

    const state = await phone.req(2, "GET", "/state", { session: "s1" });
    expect(state).toMatchObject({ status: 200, body: { url: "/state", session: "s1" } });

    expect(await phone.req(3, "POST", "/auth/logout", { session: "s1" })).toMatchObject({
      status: 403,
    });
    expect(await phone.req(4, "POST", "/steroids/install", { session: "s1" })).toMatchObject({
      status: 403,
    });
    expect(await phone.req(5, "GET", "/state", { session: "someone-elses" })).toMatchObject({
      status: 409,
    });

    const projects = await phone.req(6, "GET", "/projects");
    expect((projects.body as { session: string }).session).toMatch(/^home/);

    const play = await phone.req(7, "GET", "/play");
    expect(play.body).toMatchObject({ url: "/play" });
    expect(seen.find((s) => s.url === "/play")?.session).toBeUndefined();
    const renamed = await phone.req(8, "PATCH", "/play/channels/web", { body: { name: "site" } });
    expect(renamed.body).toMatchObject({ url: "/play/channels/web" });
    expect(seen.find((s) => s.url === "/play/channels/web")?.method).toBe("PATCH");
    expect(await phone.req(9, "GET", "/checklist")).toMatchObject({ status: 403 });
    // A message to the agent is marked as the phone's, so the desktop window shows its bubble.
    await phone.req(10, "POST", "/prompt", { session: "s1", body: { text: "hey", meta: {} } });
    expect(JSON.parse(seen.find((s) => s.url === "/prompt")!.body)).toEqual({
      text: "hey",
      meta: { origin: "phone" },
    });

    phone.send({ t: "sub", session: "s1" });
    const ready = await phone.until((m) => m.t === "evt");
    expect(ready).toMatchObject({ t: "evt", session: "s1", type: "ready" });
    expect(await phone.until((m) => m.t === "evt")).toMatchObject({
      type: "text_delta",
      data: { text: "hi" },
    });
  });

  it("opens a chat in the home folder and refuses a code session without a project", async () => {
    const { phone } = await pairPhone();
    const chat = await phone.req(1, "POST", "/phone/open", { body: { mode: "chat" } });
    expect(chat).toMatchObject({ status: 200, body: { cwd: os.homedir() } });
    expect(await phone.req(2, "POST", "/phone/open", { body: { mode: "code" } })).toMatchObject({
      status: 400,
    });
  });

  it("sends Play's state when a phone links, and again whenever it changes", async () => {
    const { phone } = await pairPhone();
    expect(await phone.until((m) => m.t === "play")).toMatchObject({ t: "play", state: PLAY });
    const next: PlayState = {
      channels: [],
      requests: [
        {
          sessionId: "s1",
          channelId: "web",
          project: null,
          sessionPath: null,
          askId: "a1",
          questions: [],
        },
      ],
    };
    bridge.pushPlay(next);
    expect(await phone.until((m) => m.t === "play")).toMatchObject({ state: next });
  });

  it("sends replies too big for one relay message in chunks", async () => {
    const { phone } = await pairPhone();
    await phone.req(1, "POST", "/phone/open", { body: { cwd: "/p" } });
    const before = phone.client.frames.length;
    const history = await phone.req(2, "GET", "/history", { session: "s1" });
    expect((history.body as { big: string }).big).toHaveLength(900_000);
    expect(phone.client.frames.slice(before).some((f) => f.k === "chunk")).toBe(true);
  });

  it("drops replayed messages", async () => {
    const { phone } = await pairPhone();
    const box = phone.send({ t: "ping" });
    expect(await phone.until((m) => m.t === "pong")).toMatchObject({ t: "pong" });
    phone.client.send({ k: "box", box });
    phone.send({ t: "req", id: 9, method: "GET", path: "/phone/live" });
    const next = await phone.until((m) => m.t !== "live");
    expect(next).toMatchObject({ t: "res", id: 9 });
  });

  it("unpairing says goodbye, revokes the token and lets go of its sessions", async () => {
    const { phone, welcome } = await pairPhone();
    await phone.req(1, "POST", "/phone/open", { body: { cwd: "/p" } });
    expect(host.holds("s1", `phone:${welcome.device!.id}`)).toBe(true);
    expect(await bridge.unpair(welcome.device!.id)).toBe(true);
    expect(await phone.until((m) => m.t === "bye")).toMatchObject({ t: "bye", reason: "unpaired" });
    await settle();
    expect(relay.grants.some((g) => g.hash === tokenHash(welcome.device!.token))).toBe(false);
    expect(host.holds("s1", `phone:${welcome.device!.id}`)).toBe(false);
    expect(bridge.status().phones).toEqual([]);
  });

  it("a phone that drops off keeps its sessions through the grace period only", async () => {
    const { phone, welcome } = await pairPhone();
    await phone.req(1, "POST", "/phone/open", { body: { cwd: "/p" } });
    relay.dropClient(phone.client.id, 1006);
    expect(host.holds("s1", `phone:${welcome.device!.id}`)).toBe(true);
    await new Promise((r) => setTimeout(r, 120));
    expect(host.holds("s1", `phone:${welcome.device!.id}`)).toBe(false);
  });
});

describe("push notifications", () => {
  const key = new Uint8Array(32).fill(7);
  const prefs = { enabled: true, done: true, ask: true, sound: true };

  /** The bridge's live feed looks again whenever a phone opens a session. */
  const tick = (phone: TestPhone, id: number) =>
    phone.req(id, "POST", "/phone/open", { body: { cwd: "/p" } });

  async function withPushes(p = prefs, asPlay = true) {
    if (asPlay) host.play.add("s1");
    const paired = await pairPhone();
    const r = await paired.phone.req(1, "POST", "/phone/push", {
      body: { key: toB64url(key), prefs: p },
    });
    expect(r.status).toBe(200);
    await tick(paired.phone, 2);
    return paired;
  }

  it("a long run finishing and a question each push a sealed note to the phone's token hash", async () => {
    const { phone, welcome } = await withPushes();
    host.status.set("s1", "run");
    await tick(phone, 3);
    skew += 20_000;
    host.status.set("s1", "idle");
    await tick(phone, 4);
    host.status.set("s1", "ask");
    await tick(phone, 5);
    expect(relay.pushes.map((p) => [p.to, p.sound])).toEqual([
      [tokenHash(welcome.device!.token), "done"],
      [tokenHash(welcome.device!.token), "ask"],
    ]);
    expect(openPush(key, relay.pushes[0]!.sealed)).toMatchObject({
      v: 1,
      k: "done",
      t: "p",
      b: "Finished. Tap to see what it did.",
      cwd: "/p",
    });
    expect(relay.pushes[0]!.collapse).toMatch(/^[0-9a-f]{32}$/);
    expect(JSON.stringify(relay.pushes)).not.toContain("/p");
  });

  it("every finished run pushes, turned-off kinds don't; sound follows the pref", async () => {
    const { phone } = await withPushes({ ...prefs, ask: false, sound: false });
    host.status.set("s1", "run");
    await tick(phone, 3);
    host.status.set("s1", "idle");
    await tick(phone, 4);
    expect(relay.pushes.map((p) => p.sound)).toEqual([null]);
    host.status.set("s1", "ask");
    await tick(phone, 5);
    expect(relay.pushes).toHaveLength(1);
    host.status.set("s1", "run");
    await tick(phone, 6);
    skew += 20_000;
    host.status.set("s1", "idle");
    await tick(phone, 7);
    expect(relay.pushes.map((p) => p.sound)).toEqual([null, null]);
  });

  it("each new Play request pushes its question once", async () => {
    const { phone } = await withPushes();
    const request = (askId: string, sessionId: string) => ({
      sessionId,
      channelId: "web",
      project: "/work/site",
      sessionPath: `/s/${sessionId}.jsonl`,
      askId,
      questions: [{ id: "q", question: "Ship it?", kind: "confirm" as const }],
    });
    const channel = { id: "web", name: "Website" } as PlayState["channels"][number];
    bridge.pushPlay({ channels: [channel], requests: [request("a1", "x1")] });
    bridge.pushPlay({ channels: [channel], requests: [request("a1", "x1"), request("a2", "x2")] });
    bridge.pushPlay({ channels: [channel], requests: [request("a1", "x1"), request("a2", "x2")] });
    expect(relay.pushes).toHaveLength(2);
    expect(openPush(key, relay.pushes[1]!.sealed)).toMatchObject({
      k: "ask",
      t: "Website",
      b: "site asks: Ship it?",
      s: "/s/x2.jsonl",
      ch: "web",
      cwd: "/work/site",
    });
    void phone;
  });

  it("a desktop Code session finishing or asking pushes nothing", async () => {
    const { phone } = await withPushes(prefs, false);
    host.status.set("s1", "run");
    await tick(phone, 3);
    skew += 20_000;
    host.status.set("s1", "idle");
    await tick(phone, 4);
    host.status.set("s1", "ask");
    await tick(phone, 5);
    expect(relay.pushes).toEqual([]);
  });

  it("refuses a bad key, and a null key turns pushes off", async () => {
    const { phone } = await withPushes();
    const bad = await phone.req(3, "POST", "/phone/push", { body: { key: "short", prefs } });
    expect(bad.status).toBe(400);
    expect(await phone.req(4, "POST", "/phone/push", { body: { key: null, prefs } })).toMatchObject(
      {
        status: 200,
      },
    );
    host.status.set("s1", "ask");
    await tick(phone, 5);
    expect(relay.pushes).toEqual([]);
  });
});
