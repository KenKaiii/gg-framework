// Splitting phone frames too big for one relay message, and putting them back together.
import { randomUUID } from "node:crypto";
import type { PhoneChunkFrame, PhoneFrame } from "@kenkaiiii/gg-protocol";

/** Serialized frames above this go as chunks (the relay refuses messages over 1 MB). */
export const CHUNK_CHARS = 512 * 1024;
const MAX_PIECES = 128;
const STALE_MS = 60_000;

export function splitFrame(frame: PhoneFrame, max = CHUNK_CHARS): PhoneFrame[] {
  const text = JSON.stringify(frame);
  if (text.length <= max) return [frame];
  const n = Math.ceil(text.length / max);
  if (n > MAX_PIECES) throw new Error("frame too large for the phone link");
  const id = randomUUID();
  return Array.from({ length: n }, (_, i) => ({
    k: "chunk",
    id,
    i,
    n,
    s: text.slice(i * max, (i + 1) * max),
  }));
}

/** Collects chunks per sender; hands back the whole frame once every piece is in. */
export class Reassembler {
  private open = new Map<string, { parts: string[]; got: number; at: number }>();

  push(frame: PhoneChunkFrame, now = Date.now()): PhoneFrame | null {
    for (const [id, p] of this.open) if (now - p.at > STALE_MS) this.open.delete(id);
    const { id, i, n, s } = frame;
    if (
      typeof id !== "string" ||
      !Number.isInteger(n) ||
      n < 1 ||
      n > MAX_PIECES ||
      !Number.isInteger(i) ||
      i < 0 ||
      i >= n ||
      typeof s !== "string" ||
      s.length > CHUNK_CHARS
    ) {
      return null;
    }
    let p = this.open.get(id);
    if (!p) {
      if (this.open.size >= 8) return null;
      p = { parts: new Array<string>(n), got: 0, at: now };
      this.open.set(id, p);
    }
    if (p.parts.length !== n || p.parts[i] !== undefined) return null;
    p.parts[i] = s;
    p.got += 1;
    if (p.got < n) return null;
    this.open.delete(id);
    try {
      const whole = JSON.parse(p.parts.join("")) as PhoneFrame;
      return whole && whole.k !== "chunk" ? whole : null;
    } catch {
      return null;
    }
  }
}
