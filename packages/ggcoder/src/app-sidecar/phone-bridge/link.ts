// One phone's encrypted link, host side: the open/accept handshake, then
// sealed messages in both directions with replay protection.
import type {
  HostToPhone,
  PhoneFrame,
  PhoneMachine,
  PhoneOpen,
  PhoneRejectFrame,
  PhoneToHost,
  PhoneWelcome,
} from "@kenkaiiii/gg-protocol";
import {
  fromB64url,
  hostOpenKey,
  hostSessionKeys,
  newX25519,
  openBox,
  seal,
  toB64url,
  type SessionKeys,
} from "./crypto.js";
import { Reassembler } from "./frames.js";
import type { PhoneRecord, PhoneRegistry } from "./pairing.js";

/** A message the host sends, before its counter is stamped on. */
export type HostMessage = HostToPhone extends infer M
  ? M extends { q: number }
    ? Omit<M, "q">
    : never
  : never;

export interface LinkDeps {
  registry: PhoneRegistry;
  machine: () => PhoneMachine;
  version: string;
  now: () => number;
  send: (frame: PhoneFrame) => void;
  /** The handshake finished; `paired`: this link just paired a new phone. */
  onAuthed: (phone: PhoneRecord, paired: boolean) => void;
  onMessage: (msg: PhoneToHost) => void;
  onRejected: (reason: PhoneRejectFrame["reason"]) => void;
}

export class PhoneLink {
  phone: PhoneRecord | null = null;
  private keys: SessionKeys | null = null;
  private sent = 0;
  private heard = 0;
  private handshaking = false;
  private readonly chunks = new Reassembler();

  constructor(private readonly deps: LinkDeps) {}

  async receive(frame: PhoneFrame): Promise<void> {
    if (!frame || typeof frame !== "object") return;
    if (frame.k === "chunk") {
      const whole = this.chunks.push(frame, this.deps.now());
      if (whole) await this.receive(whole);
      return;
    }
    if (frame.k === "open") return this.open(frame.pub, frame.eph, frame.box);
    if (frame.k !== "box" || !this.keys) return;
    const msg = openBox<PhoneToHost>(this.keys.c2h, "c2h", frame.box);
    // Unreadable, or a replay of something already heard: dropped.
    if (!msg || typeof msg.q !== "number" || msg.q <= this.heard) return;
    this.heard = msg.q;
    this.deps.onMessage(msg);
  }

  private reject(reason: PhoneRejectFrame["reason"]): void {
    this.deps.send({ k: "reject", reason });
    this.deps.onRejected(reason);
  }

  private async open(pubRaw: unknown, ephRaw: unknown, box: unknown): Promise<void> {
    if (this.keys || this.handshaking) return;
    const pub = typeof pubRaw === "string" ? fromB64url(pubRaw, 32) : null;
    const eph = typeof ephRaw === "string" ? fromB64url(ephRaw, 32) : null;
    if (!pub || !eph) return this.reject("bad_box");
    const { registry } = this.deps;
    const hello = openBox<PhoneOpen>(hostOpenKey(registry.hostKey, pub, eph), "open", box as never);
    if (!hello) return this.reject("bad_box");
    const pubText = toB64url(pub);
    this.handshaking = true;
    try {
      let phone: PhoneRecord | undefined;
      let device: PhoneWelcome["device"];
      if (hello.t === "resume") {
        phone = registry.findByPub(pubText);
        if (!phone) return this.reject("unknown_phone");
      } else if (hello.t === "pair") {
        const claim = registry.claimPairing(hello.proof, this.deps.now());
        if (claim === "expired") return this.reject("pairing_expired");
        if (claim === "bad_proof") return this.reject("bad_proof");
        const added = await registry.addPhone(
          { pub: pubText, name: hello.name, platform: hello.platform },
          this.deps.now(),
        );
        phone = added.record;
        device = { id: added.record.id, token: added.token };
      } else {
        return this.reject("bad_box");
      }
      const hostEph = newX25519();
      this.keys = hostSessionKeys(registry.hostKey, hostEph, pub, eph);
      this.phone = phone;
      const welcome: PhoneWelcome = {
        t: "welcome",
        machine: this.deps.machine(),
        version: this.deps.version,
        ...(device ? { device } : {}),
      };
      this.deps.send({
        k: "accept",
        eph: toB64url(hostEph.pub),
        box: seal(this.keys.h2c, "h2c", welcome),
      });
      this.deps.onAuthed(phone, device !== undefined);
    } finally {
      this.handshaking = false;
    }
  }

  get authed(): boolean {
    return this.keys !== null && this.phone !== null;
  }

  send(msg: HostMessage): boolean {
    if (!this.keys) return false;
    this.deps.send({ k: "box", box: seal(this.keys.h2c, "h2c", { ...msg, q: ++this.sent }) });
    return true;
  }
}
