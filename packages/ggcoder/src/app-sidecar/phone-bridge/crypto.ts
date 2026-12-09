// The phone link's end-to-end encryption. The mobile app ports this file line
// for line; vectors.json pins both to the same bytes.
//
// Key schedule (e = ephemeral, s = static X25519 keys; phone first):
//   open key    = HKDF-SHA256(ikm = DH(e_p, s_h) || DH(s_p, s_h), salt = e_p, info = "gg-phone/1 open")
//   session key = HKDF-SHA256(ikm = DH(e_p, e_h) || DH(e_p, s_h) || DH(s_p, e_h) || DH(s_p, s_h),
//                            salt = e_p || e_h, info = "gg-phone/1 session", 64 bytes)
//                 → phone-to-host key (first 32), host-to-phone key (last 32)
// Boxes: XChaCha20-Poly1305, random 24-byte nonce, AAD "gg-phone/1 <open|c2h|h2c>".
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { ed25519, x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { randomBytes as nodeRandomBytes, timingSafeEqual } from "node:crypto";
import type { SealedBox } from "@kenkaiiii/gg-protocol";

const enc = new TextEncoder();
const dec = new TextDecoder();

export type BoxLabel = "open" | "c2h" | "h2c";

export function randomBytes(n: number): Uint8Array {
  return new Uint8Array(nodeRandomBytes(n));
}

export function toB64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

export function fromB64(s: string): Uint8Array {
  return new Uint8Array(Buffer.from(s, "base64"));
}

export function toB64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

/** Strict: rejects anything that isn't canonical base64url of `len` bytes. */
export function fromB64url(s: string, len?: number): Uint8Array | null {
  if (typeof s !== "string" || !/^[A-Za-z0-9_-]*$/.test(s)) return null;
  const bytes = new Uint8Array(Buffer.from(s, "base64url"));
  if (len !== undefined && bytes.length !== len) return null;
  if (toB64url(bytes) !== s) return null;
  return bytes;
}

export function hex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface KeyPair {
  secret: Uint8Array;
  pub: Uint8Array;
}

export function x25519FromSecret(secret: Uint8Array): KeyPair {
  return { secret, pub: x25519.getPublicKey(secret) };
}

export function newX25519(): KeyPair {
  return x25519FromSecret(randomBytes(32));
}

export function ed25519FromSecret(secret: Uint8Array): KeyPair {
  return { secret, pub: ed25519.getPublicKey(secret) };
}

const dh = (secret: Uint8Array, pub: Uint8Array): Uint8Array => x25519.getSharedSecret(secret, pub);

/** Phone side of the open key. */
export function phoneOpenKey(
  phoneStatic: KeyPair,
  phoneEph: KeyPair,
  hostStaticPub: Uint8Array,
): Uint8Array {
  const ikm = concat(dh(phoneEph.secret, hostStaticPub), dh(phoneStatic.secret, hostStaticPub));
  return hkdf(sha256, ikm, phoneEph.pub, enc.encode("gg-phone/1 open"), 32);
}

/** Host side of the open key. */
export function hostOpenKey(
  hostStatic: KeyPair,
  phoneStaticPub: Uint8Array,
  phoneEphPub: Uint8Array,
): Uint8Array {
  const ikm = concat(dh(hostStatic.secret, phoneEphPub), dh(hostStatic.secret, phoneStaticPub));
  return hkdf(sha256, ikm, phoneEphPub, enc.encode("gg-phone/1 open"), 32);
}

export interface SessionKeys {
  c2h: Uint8Array;
  h2c: Uint8Array;
}

function splitSession(
  ikm: Uint8Array,
  phoneEphPub: Uint8Array,
  hostEphPub: Uint8Array,
): SessionKeys {
  const okm = hkdf(
    sha256,
    ikm,
    concat(phoneEphPub, hostEphPub),
    enc.encode("gg-phone/1 session"),
    64,
  );
  return { c2h: okm.slice(0, 32), h2c: okm.slice(32, 64) };
}

export function phoneSessionKeys(
  phoneStatic: KeyPair,
  phoneEph: KeyPair,
  hostStaticPub: Uint8Array,
  hostEphPub: Uint8Array,
): SessionKeys {
  const ikm = concat(
    dh(phoneEph.secret, hostEphPub),
    dh(phoneEph.secret, hostStaticPub),
    dh(phoneStatic.secret, hostEphPub),
    dh(phoneStatic.secret, hostStaticPub),
  );
  return splitSession(ikm, phoneEph.pub, hostEphPub);
}

export function hostSessionKeys(
  hostStatic: KeyPair,
  hostEph: KeyPair,
  phoneStaticPub: Uint8Array,
  phoneEphPub: Uint8Array,
): SessionKeys {
  const ikm = concat(
    dh(hostEph.secret, phoneEphPub),
    dh(hostStatic.secret, phoneEphPub),
    dh(hostEph.secret, phoneStaticPub),
    dh(hostStatic.secret, phoneStaticPub),
  );
  return splitSession(ikm, phoneEphPub, hostEph.pub);
}

const aad = (label: BoxLabel) => enc.encode(`gg-phone/1 ${label}`);

export function seal(
  key: Uint8Array,
  label: BoxLabel,
  message: unknown,
  nonce = randomBytes(24),
): SealedBox {
  const c = xchacha20poly1305(key, nonce, aad(label)).encrypt(enc.encode(JSON.stringify(message)));
  return { n: toB64(nonce), c: toB64(c) };
}

/** The sealed message, or null when it fails to authenticate or parse. */
export function openBox<T = unknown>(key: Uint8Array, label: BoxLabel, box: SealedBox): T | null {
  try {
    if (!box || typeof box.n !== "string" || typeof box.c !== "string") return null;
    const nonce = fromB64(box.n);
    if (nonce.length !== 24) return null;
    const plain = xchacha20poly1305(key, nonce, aad(label)).decrypt(fromB64(box.c));
    return JSON.parse(dec.decode(plain)) as T;
  } catch {
    return null;
  }
}

/** What a pairing secret yields: the relay token the phone first connects with, and the proof it seals to the host. */
export function pairingDerivations(secret: Uint8Array): { relayToken: string; proof: string } {
  const derive = (info: string) =>
    toB64url(hkdf(sha256, secret, new Uint8Array(0), enc.encode(info), 32));
  return { relayToken: derive("gg-phone/1 relay-token"), proof: derive("gg-phone/1 pair-proof") };
}

/** How the relay stores a token: SHA-256 hex of its UTF-8. */
export function tokenHash(token: string): string {
  return hex(sha256(enc.encode(token)));
}

/** A room is named by the first 32 hex chars of SHA-256 over its Ed25519 public key. */
export function roomId(ed25519Pub: Uint8Array): string {
  return hex(sha256(ed25519Pub)).slice(0, 32);
}

export function signChallenge(identity: KeyPair, room: string, nonce: string): string {
  return toB64url(ed25519.sign(enc.encode(`gg-relay-host:${room}:${nonce}`), identity.secret));
}
