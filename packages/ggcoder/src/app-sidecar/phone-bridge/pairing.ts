// This computer's phone identity and paired phones, kept in ~/.gg/phone.json
// (mode 0600: it holds the room's signing key). Pairing codes live only in
// memory: single use, five minutes.
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { PhonePairingPayload, PhonePushPrefs, RelayTokenGrant } from "@kenkaiiii/gg-protocol";
import {
  ed25519FromSecret,
  fromB64url,
  pairingDerivations,
  randomBytes,
  roomId,
  sameBytes,
  toB64url,
  tokenHash,
  x25519FromSecret,
  type KeyPair,
} from "./crypto.js";

export const PAIRING_TTL_MS = 5 * 60_000;
export const MAX_PHONES = 16;

export interface PhoneRecord {
  id: string;
  name: string;
  platform: string;
  /** The phone's static X25519 key (base64url). */
  pub: string;
  /** SHA-256 of its relay token; the token itself lives only on the phone. */
  tokenHash: string;
  pairedAt: number;
  lastSeenAt: number | null;
  /** Its push key (base64url, 32 bytes) and which pushes it wants; absent: no pushes. */
  push?: PhonePush;
}

export interface PhonePush {
  key: string;
  prefs: PhonePushPrefs;
}

function parsePush(raw: unknown): PhonePush | undefined {
  const p = raw as Partial<PhonePush> | undefined;
  if (!p || typeof p.key !== "string" || !fromB64url(p.key, 32) || !p.prefs) return undefined;
  const flags = ["enabled", "done", "ask", "sound"] as const;
  if (!flags.every((k) => typeof p.prefs![k] === "boolean")) return undefined;
  const { enabled, done, ask, sound } = p.prefs;
  return { key: p.key, prefs: { enabled, done, ask, sound } };
}

interface PhoneFile {
  v: 1;
  relay: string | null;
  identity: { ed25519: string; x25519: string };
  phones: PhoneRecord[];
}

interface Pending {
  secret: Uint8Array;
  expiresAt: number;
}

/** GG's own relay: used until a relay is set in Settings › Remote › Phone. */
export const DEFAULT_RELAY = "wss://gg-relay.buzzbeamaustralia.workers.dev";

/** ws:// only on this machine or the local network (a dev relay); anything else must be wss://. */
export function validRelayUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.username || u.password || u.search || u.hash) return null;
  const local =
    /^(localhost|127(\.\d+){3}|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2}|\[::1\])$/i.test(
      u.hostname,
    ) || u.hostname.endsWith(".local");
  if (u.protocol !== "wss:" && !(u.protocol === "ws:" && local)) return null;
  return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, "")}`;
}

export function cleanLabel(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const s = [...raw]
    .filter((ch) => ch.charCodeAt(0) > 0x1f && ch.charCodeAt(0) !== 0x7f)
    .join("")
    .trim()
    .slice(0, 64);
  return s || fallback;
}

export function pairingUrl(payload: PhonePairingPayload): string {
  return `ggcoder://pair?d=${Buffer.from(JSON.stringify(payload)).toString("base64url")}`;
}

async function writePrivate(file: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(tmp, content, { mode: 0o600 });
    await fs.chmod(tmp, 0o600);
    await fs.rename(tmp, file);
    await fs.chmod(file, 0o600);
  } finally {
    await fs.unlink(tmp).catch(() => {});
  }
}

function parseFile(raw: string): PhoneFile | null {
  try {
    const f = JSON.parse(raw) as Partial<PhoneFile>;
    if (f.v !== 1 || !f.identity || !Array.isArray(f.phones)) return null;
    if (!fromB64url(f.identity.ed25519, 32) || !fromB64url(f.identity.x25519, 32)) return null;
    const phones = f.phones.filter(
      (p): p is PhoneRecord =>
        !!p &&
        typeof p.id === "string" &&
        typeof p.name === "string" &&
        typeof p.pub === "string" &&
        fromB64url(p.pub, 32) !== null &&
        typeof p.tokenHash === "string" &&
        /^[0-9a-f]{64}$/.test(p.tokenHash),
    );
    return {
      v: 1,
      relay: typeof f.relay === "string" ? validRelayUrl(f.relay) : null,
      identity: f.identity,
      phones: phones.map(({ push, ...p }) => {
        const valid = parsePush(push);
        return {
          ...p,
          platform: typeof p.platform === "string" ? p.platform : "unknown",
          pairedAt: typeof p.pairedAt === "number" ? p.pairedAt : 0,
          lastSeenAt: typeof p.lastSeenAt === "number" ? p.lastSeenAt : null,
          ...(valid ? { push: valid } : {}),
        };
      }),
    };
  } catch {
    return null;
  }
}

export class PhoneRegistry {
  private pending: Pending | null = null;
  readonly identity: KeyPair;
  readonly hostKey: KeyPair;
  readonly room: string;

  private constructor(
    private readonly file: string,
    private data: PhoneFile,
    private readonly defaultRelay: string | null,
  ) {
    this.identity = ed25519FromSecret(fromB64url(data.identity.ed25519, 32)!);
    this.hostKey = x25519FromSecret(fromB64url(data.identity.x25519, 32)!);
    this.room = roomId(this.identity.pub);
  }

  /** Reads the file; without one, makes keys in memory, saved once phones are set up. */
  static async load(
    file: string,
    { defaultRelay = null }: { defaultRelay?: string | null } = {},
  ): Promise<PhoneRegistry> {
    const raw = await fs.readFile(file, "utf8").catch(() => null);
    const parsed = raw === null ? null : parseFile(raw);
    if (parsed) return new PhoneRegistry(file, parsed, defaultRelay);
    const fresh: PhoneFile = {
      v: 1,
      relay: null,
      identity: { ed25519: toB64url(randomBytes(32)), x25519: toB64url(randomBytes(32)) },
      phones: [],
    };
    // A corrupt file is kept aside rather than silently losing its pairings.
    if (raw !== null) await fs.rename(file, `${file}.corrupt-${Date.now()}`).catch(() => {});
    return new PhoneRegistry(file, fresh, defaultRelay);
  }

  save(): Promise<void> {
    return writePrivate(this.file, `${JSON.stringify(this.data, null, 2)}\n`);
  }

  private tail: Promise<unknown> = Promise.resolve();

  /** One at a time, so a read of the file is never mixed into another change. */
  private inTurn<T>(run: () => Promise<T>): Promise<T> {
    const next = this.tail.then(run, run);
    this.tail = next.catch(() => {});
    return next;
  }

  private async reread(): Promise<boolean> {
    const raw = await fs.readFile(this.file, "utf8").catch(() => null);
    const parsed = raw === null ? null : parseFile(raw);
    // No file yet, or another room's: keep what we have.
    if (!parsed || parsed.identity.ed25519 !== this.data.identity.ed25519) return false;
    const changed =
      parsed.relay !== this.data.relay ||
      JSON.stringify(parsed.phones) !== JSON.stringify(this.data.phones);
    this.data = parsed;
    return changed;
  }

  /**
   * Takes the phones and relay saved since this was loaded: a second GG Coder on this computer
   * shares the file. Without it, the copy that didn't pair a phone would tell the relay to turn
   * that phone away. Pairing codes stay as they are. True when something changed.
   */
  refresh(): Promise<boolean> {
    return this.inTurn(() => this.reread());
  }

  /** Changes the file from what's on it now, never from a stale copy. */
  private change<T>(run: () => T): Promise<T> {
    return this.inTurn(async () => {
      await this.reread();
      const out = run();
      await this.save();
      return out;
    });
  }

  /** The relay set in Settings, else the default (never written to the file). */
  get relay(): string | null {
    return this.data.relay ?? this.defaultRelay;
  }

  async setRelay(url: string): Promise<string> {
    const clean = validRelayUrl(url);
    if (!clean) throw new Error("The relay must be a wss:// address (ws:// only on this network).");
    if (clean !== this.relay || this.data.relay === null) {
      await this.change(() => {
        this.data.relay = clean;
        this.pending = null;
      });
    }
    return clean;
  }

  phones(): readonly PhoneRecord[] {
    return this.data.phones;
  }

  pendingPairing(
    now: number,
  ): { expiresAt: number; url: string; payload: PhonePairingPayload } | null {
    const relay = this.relay;
    if (!this.pending || this.pending.expiresAt <= now || !relay) return null;
    return this.describe(this.pending, relay);
  }

  private machineName = "Computer";

  private describe(p: Pending, relay: string) {
    const payload: PhonePairingPayload = {
      v: 1,
      relay,
      room: this.room,
      key: toB64url(this.hostKey.pub),
      secret: toB64url(p.secret),
      name: this.machineName,
      exp: p.expiresAt,
    };
    return { expiresAt: p.expiresAt, url: pairingUrl(payload), payload };
  }

  /** A fresh single-use code; replaces any earlier one. */
  startPairing(machineName: string, now: number) {
    const relay = this.relay;
    if (!relay) throw new Error("Set the relay address first.");
    if (this.data.phones.length >= MAX_PHONES)
      throw new Error(`At most ${MAX_PHONES} phones can be paired.`);
    this.machineName = cleanLabel(machineName, "Computer");
    this.pending = { secret: randomBytes(32), expiresAt: now + PAIRING_TTL_MS };
    return this.describe(this.pending, relay);
  }

  cancelPairing(): void {
    this.pending = null;
  }

  /** Every token the relay should accept now. */
  grants(now: number): RelayTokenGrant[] {
    const out: RelayTokenGrant[] = this.data.phones.map((p) => ({ hash: p.tokenHash }));
    if (this.pending && this.pending.expiresAt > now) {
      out.push({
        hash: tokenHash(pairingDerivations(this.pending.secret).relayToken),
        expiresAt: this.pending.expiresAt,
      });
    }
    return out;
  }

  /** Spends the pairing code when `proof` matches it in time. Single use. */
  claimPairing(proof: unknown, now: number): "ok" | "expired" | "bad_proof" {
    const p = this.pending;
    if (!p || p.expiresAt <= now) return "expired";
    const given = typeof proof === "string" ? fromB64url(proof, 32) : null;
    const want = fromB64url(pairingDerivations(p.secret).proof, 32)!;
    if (!given || !sameBytes(given, want)) return "bad_proof";
    this.pending = null;
    return "ok";
  }

  /** Records a newly paired phone and mints its relay token (returned once, never stored). */
  async addPhone(input: { pub: string; name: unknown; platform: unknown }, now: number) {
    if (!fromB64url(input.pub, 32)) throw new Error("bad phone key");
    const token = toB64url(randomBytes(32));
    const record: PhoneRecord = {
      id: randomUUID(),
      name: cleanLabel(input.name, "Phone"),
      platform: cleanLabel(input.platform, "unknown"),
      pub: input.pub,
      tokenHash: tokenHash(token),
      pairedAt: now,
      lastSeenAt: now,
    };
    await this.change(() => {
      // Pairing again from the same phone replaces its old record.
      this.data.phones = this.data.phones.filter((p) => p.pub !== input.pub);
      this.data.phones.push(record);
    });
    return { record, token };
  }

  findByPub(pub: string): PhoneRecord | undefined {
    return this.data.phones.find((p) => p.pub === pub);
  }

  /** Last-seen time, saved at most once a minute per phone. */
  async touch(id: string, now: number): Promise<void> {
    const p = this.data.phones.find((x) => x.id === id);
    if (!p) return;
    const stale = p.lastSeenAt === null || now - p.lastSeenAt > 60_000;
    p.lastSeenAt = now;
    if (!stale) return;
    await this.inTurn(async () => {
      await this.reread();
      // Unpaired from the other GG Coder meanwhile: nothing to keep.
      const kept = this.data.phones.find((x) => x.id === id);
      if (!kept) return;
      kept.lastSeenAt = now;
      await this.save();
    });
  }

  /** A phone's push key and prefs; null turns its pushes off. False: no such phone or a bad key. */
  async setPush(id: string, push: PhonePush | null): Promise<boolean> {
    const valid = push === null ? null : parsePush(push);
    if (push !== null && !valid) return false;
    if (!this.data.phones.some((x) => x.id === id)) return false;
    return this.change(() => {
      // Unpaired from the other GG Coder meanwhile: nothing to keep.
      const p = this.data.phones.find((x) => x.id === id);
      if (!p) return false;
      if (valid) p.push = valid;
      else delete p.push;
      return true;
    });
  }

  async unpair(id: string): Promise<PhoneRecord | null> {
    return this.change(() => {
      const p = this.data.phones.find((x) => x.id === id);
      if (!p) return null;
      this.data.phones = this.data.phones.filter((x) => x.id !== id);
      return p;
    });
  }
}
