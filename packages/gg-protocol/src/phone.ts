// The phone link: GG Coder Mobile drives this computer's daemon through a relay
// that only ever sees ciphertext. Three layers, outermost first:
//   1. Relay frames: plaintext JSON between each endpoint and the relay.
//   2. Phone frames: the opaque payload the relay forwards (handshake, sealed box, chunk).
//   3. Phone messages: JSON sealed inside a box (requests, responses, events).
import type { ChatAgentId } from "./chat.js";
import type { PlayState } from "./play.js";
import type { WorkspaceMode } from "./session.js";

/** Version tag mixed into every key derivation and pairing payload. */
export type PhoneWireVersion = 1;

// ── 1. Relay frames ──────────────────────────────────────────────────────────

/** A token the host lets connect as a client: the SHA-256 (hex) of the token, never the token. */
export interface RelayTokenGrant {
  hash: string;
  /** Unix epoch ms after which the relay refuses it (one-time pairing tokens). */
  expiresAt?: number;
}

/** Relay → host. */
export type RelayToHost =
  /** Sign `gg-relay-host:<room>:<nonce>` with the room's Ed25519 key. */
  | { t: "challenge"; nonce: string }
  | { t: "ready"; clients: string[] }
  | { t: "join"; c: string }
  | { t: "leave"; c: string }
  | { t: "from"; c: string; d: PhoneFrame }
  | { t: "error"; code: RelayErrorCode; message: string };

/** Host → relay. */
export type HostToRelay =
  /** `key`: the room's Ed25519 public key (base64url); `sig`: signature over the challenge. */
  | { t: "auth"; key: string; sig: string }
  /** Replaces the whole set of client tokens the relay accepts. */
  | { t: "tokens"; grants: RelayTokenGrant[] }
  | { t: "to"; c: string; d: PhoneFrame }
  /** Disconnect one client (a phone that was unpaired). */
  | { t: "kick"; c: string }
  /**
   * A push to the phone whose relay token hashes to `to`. `sealed` is opaque to the
   * relay (phone-bridge/push.ts); `sound`: which bundled sound, null for silent.
   */
  | { t: "push"; to: string; sealed: string; sound: PushSound | null; collapse?: string };

/** The app's bundled notification sounds (gg-done.caf, gg-ask.caf). */
export type PushSound = "done" | "ask";

/** Relay → client. */
export type RelayToClient =
  | { t: "ready"; host: boolean }
  | { t: "host"; up: boolean }
  | { t: "msg"; d: PhoneFrame }
  | { t: "error"; code: RelayErrorCode; message: string };

/** Client → relay. */
export type ClientToRelay =
  | { t: "auth"; token: string }
  | { t: "msg"; d: PhoneFrame }
  /**
   * This phone's APNs device token, kept by the relay under its relay-token hash so
   * the host can push without ever seeing it; `apns: null` stops pushes.
   */
  | { t: "push"; apns: string; env: "sandbox" | "production" }
  | { t: "push"; apns: null };

export type RelayErrorCode =
  | "bad_frame"
  | "unauthorized"
  | "too_large"
  | "host_replaced"
  | "no_host"
  | "kicked"
  | "rate_limited";

/** Largest WebSocket message either endpoint may send; bigger payloads go as chunks. */
export type RelayMaxFrameBytes = 1_000_000;

// ── 2. Phone frames (opaque to the relay) ────────────────────────────────────

/**
 * The phone opens a link. `pub` and `eph` are its static and ephemeral X25519
 * keys; `box` seals a PhoneOpen under the open key (key schedule: ggcoder phone-bridge/crypto.ts).
 */
export interface PhoneOpenFrame {
  k: "open";
  pub: string;
  eph: string;
  box: SealedBox;
}

/** The host accepts: its ephemeral key, and a PhoneWelcome sealed with the session key. */
export interface PhoneAcceptFrame {
  k: "accept";
  eph: string;
  box: SealedBox;
}

/** The host refuses a link (unknown phone, expired code). Sent in clear: it carries no secrets. */
export interface PhoneRejectFrame {
  k: "reject";
  reason: "unknown_phone" | "pairing_expired" | "bad_proof" | "bad_box";
}

/** One sealed PhoneMessage. */
export interface PhoneBoxFrame {
  k: "box";
  box: SealedBox;
}

/** One piece of a serialized PhoneFrame too big for one relay message. */
export interface PhoneChunkFrame {
  k: "chunk";
  id: string;
  /** 0-based piece index. */
  i: number;
  /** Piece count. */
  n: number;
  s: string;
}

export type PhoneFrame =
  PhoneOpenFrame | PhoneAcceptFrame | PhoneRejectFrame | PhoneBoxFrame | PhoneChunkFrame;

/** XChaCha20-Poly1305: 24-byte random nonce and ciphertext, both standard base64. */
export interface SealedBox {
  n: string;
  c: string;
}

// ── 3. Phone messages (sealed) ───────────────────────────────────────────────

/** Sealed in the open frame. */
export type PhoneOpen =
  /** First link of a new phone: `proof` from the pairing secret. */
  | { t: "pair"; proof: string; name: string; platform: string }
  /** A phone this computer already paired. */
  | { t: "resume" };

/** Sealed in the accept frame. */
export interface PhoneWelcome {
  t: "welcome";
  machine: PhoneMachine;
  /** The daemon's package version. */
  version: string;
  /** Only on pairing: the phone's id and relay token for every later link. */
  device?: { id: string; token: string };
}

export interface PhoneMachine {
  name: string;
  platform: string;
}

/** Every sealed message carries `q`, a per-direction counter; a receiver drops any `q` it has seen. */
export type PhoneToHost = { q: number } & (
  PhoneRequest | { t: "sub"; session: string } | { t: "unsub"; session: string } | { t: "ping" }
);

export type HostToPhone = { q: number } & (
  | PhoneResponse
  | PhoneEvent
  | { t: "live"; sessions: PhoneLiveSession[] }
  /** Play's channels, coders and open requests: on link, then whenever they change. */
  | { t: "play"; state: PlayState }
  | { t: "pong" }
  /** The link ends for good (this phone was unpaired). */
  | { t: "bye"; reason: "unpaired" }
);

/**
 * One daemon route, run as the request's own window would. `session` picks the
 * session for per-session routes; the bridge's own routes live under `/phone/`.
 */
export interface PhoneRequest {
  t: "req";
  id: number;
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  /** Path and query, e.g. `/history?offset=0`. */
  path: string;
  session?: string;
  body?: unknown;
}

export interface PhoneResponse {
  t: "res";
  id: number;
  status: number;
  body: unknown;
}

/** One frame of a session's event stream (`ready`, `text_delta`, ...), as the desktop receives it. */
export interface PhoneEvent {
  t: "evt";
  session: string;
  type: string;
  data: unknown;
}

/** A session alive in the daemon right now: open in a desktop window, on a phone, or in the background. */
export interface PhoneLiveSession {
  sessionId: string;
  sessionPath: string | null;
  cwd: string;
  mode: WorkspaceMode;
  chatAgent: ChatAgentId;
  title: string | null;
  status: "run" | "ask" | "idle";
  /** Who has it open; neither: it works on in the background. */
  window: boolean;
  phone: boolean;
  /** A Play thread: its channel, and the project for a coder (null: the captain). */
  play?: { channelId: string; project: string | null };
}

/** Which pushes a phone wants; applied on the host before anything is sent. */
export interface PhonePushPrefs {
  enabled: boolean;
  /** A run finished. */
  done: boolean;
  /** GG needs an answer: a question, a plan review, a Play request. */
  ask: boolean;
  sound: boolean;
}

/**
 * POST /phone/push: the phone's push key (32 random bytes, base64url) and prefs.
 * `key: null` turns pushes off and forgets the key.
 */
export interface PhonePushRequest {
  key: string | null;
  prefs: PhonePushPrefs;
}

/** POST /phone/open: a phone opens (or creates) a conversation. */
export interface PhoneOpenSessionRequest {
  cwd?: string;
  mode?: WorkspaceMode;
  chatAgent?: ChatAgentId;
  sessionPath?: string;
}

export interface PhoneOpenSessionResponse {
  sessionId: string;
  sessionPath: string | null;
  cwd: string;
}

// ── Pairing ──────────────────────────────────────────────────────────────────

/**
 * What the desktop's pairing QR carries, as `ggcoder://pair?d=<base64url(JSON)>`.
 * Single use, expiring after five minutes.
 */
export interface PhonePairingPayload {
  v: PhoneWireVersion;
  /** Relay WebSocket base URL, e.g. `wss://relay.example.com`. */
  relay: string;
  room: string;
  /** The host's static X25519 public key (base64url). */
  key: string;
  /** 32 random bytes (base64url); the relay token and pairing proof derive from it. */
  secret: string;
  name: string;
  /** Unix epoch ms. */
  exp: number;
}

/** A paired phone, as Settings › Remote lists it. */
export interface PairedPhone {
  id: string;
  name: string;
  platform: string;
  pairedAt: number;
  lastSeenAt: number | null;
  connected: boolean;
}

/** GET /phone. */
export interface PhoneStatus {
  /** The relay this computer's room lives on; null until set. */
  relay: string | null;
  /** Linked to the relay right now. */
  online: boolean;
  phones: PairedPhone[];
  /** The pairing code waiting for a phone, if one is. */
  pairing: { url: string; expiresAt: number } | null;
}
