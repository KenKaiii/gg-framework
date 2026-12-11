// Push notifications for paired phones. The text is sealed with a key only the
// phone (and its notification extension) holds, so the relay and Apple carry an
// opaque blob. The app ports sealPush/openPush; vectors.json pins both.
//
// Seal: ChaCha20-Poly1305 (IETF, 12-byte nonce), AAD "gg-push/1",
// base64url(nonce || ciphertext || tag): CryptoKit's ChaChaPoly combined layout.
import { chacha20poly1305 } from "@noble/ciphers/chacha.js";
import { sha256 } from "@noble/hashes/sha2.js";
import type {
  PhoneLiveSession,
  PhonePushPrefs,
  PlayState,
  PushSound,
} from "@kenkaiiii/gg-protocol";
import { concat, fromB64url, hex, randomBytes, toB64url } from "./crypto.js";

const enc = new TextEncoder();
const dec = new TextDecoder();
const PUSH_AAD = enc.encode("gg-push/1");

/** What the phone's notification extension opens. */
export interface PushPayload {
  v: 1;
  k: "done" | "ask";
  /** Title and body shown on the banner. */
  t: string;
  b: string;
  /** Tap target: a session, or a Play channel. */
  s?: string;
  ch?: string;
  cwd?: string;
}

export function sealPush(key: Uint8Array, payload: PushPayload, nonce = randomBytes(12)): string {
  const ct = chacha20poly1305(key, nonce, PUSH_AAD).encrypt(enc.encode(JSON.stringify(payload)));
  return toB64url(concat(nonce, ct));
}

export function openPush(key: Uint8Array, sealed: string): PushPayload | null {
  try {
    const raw = fromB64url(sealed);
    if (!raw || raw.length < 12 + 16) return null;
    const plain = chacha20poly1305(key, raw.slice(0, 12), PUSH_AAD).decrypt(raw.slice(12));
    const p = JSON.parse(dec.decode(plain)) as PushPayload;
    return p && p.v === 1 ? p : null;
  } catch {
    return null;
  }
}

// ── When to push ─────────────────────────────────────────────────────────────

/** A run shorter than this finishing stays quiet; 0: every finished run is news. */
export const MIN_RUN_MS = 0;
/** One "needs you" per session in this window (a live ask and its Play request). */
const ASK_DEDUPE_MS = 30_000;
const MAX_TITLE = 80;
const MAX_BODY = 300;
const MAX_PATH = 400;
/** The relay refuses longer sealed blobs (APNs caps a payload at 4 KB). */
export const MAX_SEALED_CHARS = 3000;

export const DEFAULT_PUSH_PREFS: PhonePushPrefs = {
  enabled: true,
  done: true,
  ask: true,
  sound: true,
};

export interface PushNotice {
  kind: "done" | "ask";
  title: string;
  body: string;
  /** Groups and replaces a session's banners. */
  thread: string;
  sessionPath?: string;
  channelId?: string;
  cwd?: string;
}

const folder = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;
const clip = (s: string, n: number) =>
  [...s].length > n ? `${[...s].slice(0, n - 1).join("")}…` : s;

export function createPushNotifier(opts: { now: () => number; minRunMs?: number }) {
  const minRunMs = opts.minRunMs ?? MIN_RUN_MS;
  const seen = new Map<string, { status: PhoneLiveSession["status"]; runSince: number }>();
  const asked = new Map<string, number>();
  const channels = new Map<string, string>();
  let playSeen: Set<string> | null = null;

  const where = (s: Pick<PhoneLiveSession, "cwd" | "mode" | "play">): string => {
    const channel = s.play ? channels.get(s.play.channelId) : undefined;
    if (s.play && channel)
      return s.play.project ? `${channel} · ${folder(s.play.project)}` : channel;
    return s.mode === "chat" ? "Chat" : folder(s.cwd);
  };

  const askOnce = (sessionId: string): boolean => {
    const now = opts.now();
    const last = asked.get(sessionId);
    asked.set(sessionId, now);
    return last === undefined || now - last > ASK_DEDUPE_MS;
  };

  const notice = (s: PhoneLiveSession, kind: "done" | "ask"): PushNotice => ({
    kind,
    title: where(s),
    body:
      kind === "done"
        ? s.title
          ? `Finished: ${s.title}`
          : "Finished. Tap to see what it did."
        : s.title
          ? `Needs you: ${s.title}`
          : "GG needs your answer.",
    thread: s.sessionPath ?? s.sessionId,
    ...(s.sessionPath ? { sessionPath: s.sessionPath } : {}),
    ...(s.play ? { channelId: s.play.channelId } : {}),
    cwd: s.cwd,
  });

  return {
    /** The live list changed: a Play run that went idle, or a Play thread that started waiting on the user. */
    live(sessions: PhoneLiveSession[]): PushNotice[] {
      const now = opts.now();
      const out: PushNotice[] = [];
      const ids = new Set<string>();
      for (const s of sessions) {
        // The phone is for Play: desktop Code and Chat sessions never push.
        if (!s.play) continue;
        ids.add(s.sessionId);
        const prev = seen.get(s.sessionId);
        const runSince =
          s.status === "run"
            ? prev?.status === "run"
              ? prev.runSince
              : now
            : (prev?.runSince ?? 0);
        seen.set(s.sessionId, { status: s.status, runSince });
        // First sight is the baseline: a daemon restart shouldn't replay old states.
        if (!prev || prev.status === s.status) continue;
        if (s.status === "ask" && askOnce(s.sessionId)) out.push(notice(s, "ask"));
        else if (s.status === "idle" && prev.status === "run" && now - prev.runSince >= minRunMs) {
          out.push(notice(s, "done"));
        }
      }
      for (const id of [...seen.keys()]) if (!ids.has(id)) seen.delete(id);
      for (const [id, at] of asked) if (now - at > ASK_DEDUPE_MS) asked.delete(id);
      return out;
    },
    /** Play changed: each request that wasn't open before. */
    play(state: PlayState): PushNotice[] {
      for (const c of state.channels) channels.set(c.id, c.name);
      const ids = new Set(state.requests.map((r) => r.askId));
      const before = playSeen;
      playSeen = ids;
      if (!before) return [];
      const out: PushNotice[] = [];
      for (const r of state.requests) {
        if (before.has(r.askId) || !askOnce(r.sessionId)) continue;
        const channel = channels.get(r.channelId) ?? "Play";
        const who = r.project ? folder(r.project) : "The captain";
        const first = r.questions[0]?.question.trim() || "has a question.";
        const more = r.questions.length > 1 ? ` (+${r.questions.length - 1} more)` : "";
        out.push({
          kind: "ask",
          title: channel,
          body: `${who} asks: ${first}${more}`,
          thread: r.sessionPath ?? r.sessionId,
          ...(r.sessionPath ? { sessionPath: r.sessionPath } : {}),
          channelId: r.channelId,
          ...(r.project ? { cwd: r.project } : {}),
        });
      }
      return out;
    },
    /** Forget everything (the bridge went off the relay). */
    reset(): void {
      seen.clear();
      asked.clear();
      playSeen = null;
    },
  };
}

export type PushNotifier = ReturnType<typeof createPushNotifier>;

/** One phone's push for a notice, or null when its prefs say no. */
export function pushFrame(
  notice: PushNotice,
  key: Uint8Array,
  prefs: PhonePushPrefs,
  nonce?: Uint8Array,
): { sealed: string; sound: PushSound | null; collapse: string } | null {
  if (!prefs.enabled || !prefs[notice.kind]) return null;
  const payload: PushPayload = {
    v: 1,
    k: notice.kind,
    t: clip(notice.title, MAX_TITLE),
    b: clip(notice.body, MAX_BODY),
    ...(notice.sessionPath && notice.sessionPath.length <= MAX_PATH
      ? { s: notice.sessionPath }
      : {}),
    ...(notice.channelId ? { ch: notice.channelId.slice(0, 64) } : {}),
    ...(notice.cwd && notice.cwd.length <= MAX_PATH ? { cwd: notice.cwd } : {}),
  };
  let sealed = sealPush(key, payload, nonce);
  if (sealed.length > MAX_SEALED_CHARS)
    sealed = sealPush(key, { v: 1, k: payload.k, t: payload.t, b: payload.b }, nonce);
  return {
    sealed,
    sound: prefs.sound ? notice.kind : null,
    // A hash, so the relay and Apple learn nothing from it.
    collapse: hex(sha256(enc.encode(notice.thread))).slice(0, 32),
  };
}

export function parsePushPrefs(raw: unknown): PhonePushPrefs {
  const p = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const flag = (k: keyof PhonePushPrefs) =>
    typeof p[k] === "boolean" ? (p[k] as boolean) : DEFAULT_PUSH_PREFS[k];
  return { enabled: flag("enabled"), done: flag("done"), ask: flag("ask"), sound: flag("sound") };
}
