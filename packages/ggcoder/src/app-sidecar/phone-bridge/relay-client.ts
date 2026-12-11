// The daemon's single link to its relay room, as the host. Reconnects with
// backoff; the room is ours because we sign its challenge.
import type {
  HostToRelay,
  PhoneFrame,
  PushSound,
  RelayToHost,
  RelayTokenGrant,
} from "@kenkaiiii/gg-protocol";
import { signChallenge, type KeyPair } from "./crypto.js";
import { splitFrame } from "./frames.js";

export interface RelayHostEvents {
  onReady(clients: string[]): void;
  onJoin(client: string): void;
  onLeave(client: string): void;
  onFrame(client: string, frame: PhoneFrame): void;
  onOffline(): void;
  log(level: "INFO" | "WARN", message: string, data?: Record<string, string>): void;
}

export interface RelayHostOptions {
  relay: string;
  room: string;
  identity: KeyPair;
  grants: () => RelayTokenGrant[];
  /** Runs before the grants go out each time the room becomes ours: reads what may have changed meanwhile. */
  refresh?: () => Promise<unknown>;
  events: RelayHostEvents;
  /** Injected in tests. */
  WebSocketImpl?: typeof WebSocket;
}

const PING_MS = 25_000;
const DEAD_MS = 70_000;

export function backoffMs(attempt: number, random = Math.random): number {
  const base = Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5));
  return Math.round(base / 2 + random() * (base / 2));
}

export class RelayHostClient {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private stopped = false;
  private retry: NodeJS.Timeout | null = null;
  private ping: NodeJS.Timeout | null = null;
  private lastHeard = 0;
  /** Phone frames that arrive while `ready` is still being settled. */
  private held: RelayToHost[] | null = null;
  online = false;

  constructor(private readonly opts: RelayHostOptions) {}

  start(): void {
    this.stopped = false;
    if (!this.ws && !this.retry) this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.teardown();
  }

  private teardown(): void {
    if (this.ping) clearInterval(this.ping);
    this.ping = null;
    this.held = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      try {
        ws.close(1000, "bye");
      } catch {
        /* already closed */
      }
    }
    if (this.online) {
      this.online = false;
      this.opts.events.onOffline();
    }
  }

  private connect(): void {
    this.retry = null;
    const Impl = this.opts.WebSocketImpl ?? WebSocket;
    let ws: WebSocket;
    try {
      ws = new Impl(`${this.opts.relay}/v1/rooms/${this.opts.room}/host`);
    } catch (err) {
      this.opts.events.log("WARN", "relay connect failed", { error: String(err) });
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    this.lastHeard = Date.now();
    ws.onmessage = (e) => {
      this.lastHeard = Date.now();
      let frame: RelayToHost | { t: "pong" };
      try {
        frame = JSON.parse(String(e.data)) as RelayToHost;
      } catch {
        return;
      }
      this.handle(frame);
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.opts.events.log("INFO", "relay link closed", { code: String(e.code) });
      this.teardown();
      // Another host took the room (a second daemon): don't fight over it quickly.
      if (e.code === 4001) this.attempt = Math.max(this.attempt, 5);
      this.scheduleRetry();
    };
    ws.onerror = () => {
      /* onclose follows */
    };
    this.ping = setInterval(() => {
      if (Date.now() - this.lastHeard > DEAD_MS) {
        this.opts.events.log("WARN", "relay link went quiet; reconnecting");
        this.teardown();
        this.scheduleRetry();
        return;
      }
      this.raw({ t: "ping" });
    }, PING_MS);
    this.ping.unref?.();
  }

  private scheduleRetry(): void {
    if (this.stopped || this.retry) return;
    const wait = backoffMs(this.attempt++);
    this.retry = setTimeout(() => this.connect(), wait);
    this.retry.unref?.();
  }

  /**
   * The room is ours. Another GG Coder on this computer may have held it meanwhile and paired a
   * phone: read that first, or our stale grants would have the relay turn the phone away.
   */
  private async settle(clients: string[]): Promise<void> {
    const ws = this.ws;
    this.held = [];
    try {
      await this.opts.refresh?.();
    } catch (err) {
      this.opts.events.log("WARN", "phone list refresh failed", { error: String(err) });
    }
    if (this.ws !== ws || !this.online) return;
    const held = this.held ?? [];
    this.held = null;
    this.pushGrants();
    this.opts.events.onReady(clients);
    for (const frame of held) this.handle(frame);
  }

  private handle(frame: RelayToHost | { t: "pong" }): void {
    if (this.held && (frame.t === "join" || frame.t === "leave" || frame.t === "from")) {
      this.held.push(frame);
      return;
    }
    switch (frame.t) {
      case "challenge":
        this.raw({
          t: "auth",
          key: Buffer.from(this.opts.identity.pub).toString("base64url"),
          sig: signChallenge(this.opts.identity, this.opts.room, frame.nonce),
        });
        return;
      case "ready":
        this.attempt = 0;
        this.online = true;
        void this.settle(frame.clients);
        return;
      case "join":
        return this.opts.events.onJoin(frame.c);
      case "leave":
        return this.opts.events.onLeave(frame.c);
      case "from":
        return this.opts.events.onFrame(frame.c, frame.d);
      case "error":
        this.opts.events.log("WARN", "relay error", { code: frame.code, message: frame.message });
        return;
      default:
        return;
    }
  }

  private raw(frame: HostToRelay | { t: "ping" }): boolean {
    const ws = this.ws;
    if (!ws || ws.readyState !== 1) return false;
    ws.send(JSON.stringify(frame));
    return true;
  }

  pushGrants(): void {
    if (this.online) this.raw({ t: "tokens", grants: this.opts.grants() });
  }

  sendTo(client: string, frame: PhoneFrame): boolean {
    if (!this.online) return false;
    for (const piece of splitFrame(frame))
      if (!this.raw({ t: "to", c: client, d: piece })) return false;
    return true;
  }

  kick(client: string): void {
    this.raw({ t: "kick", c: client });
  }

  /** A sealed push to the phone with this token hash; the relay holds its device token. */
  push(to: string, sealed: string, sound: PushSound | null, collapse: string): boolean {
    if (!this.online) return false;
    return this.raw({ t: "push", to, sealed, sound, collapse });
  }
}
