// A phone watching a session gets the same event stream a desktop window does:
// one loopback SSE connection per (phone link, session), `ready` first.
import http from "node:http";
import type { DaemonAddress } from "./rpc.js";

export interface SseFrame {
  type: string;
  data: unknown;
}

/** Parses an SSE byte stream into `data:` JSON frames. */
export class SseParser {
  private buf = "";
  push(chunk: string): SseFrame[] {
    this.buf += chunk;
    const out: SseFrame[] = [];
    let end: number;
    while ((end = this.buf.search(/\r?\n\r?\n/)) !== -1) {
      const block = this.buf.slice(0, end);
      this.buf = this.buf.slice(end).replace(/^\r?\n\r?\n/, "");
      const data = block
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).replace(/^ /, ""))
        .join("\n");
      if (!data) continue;
      try {
        const f = JSON.parse(data) as { type?: unknown; data?: unknown };
        if (typeof f.type === "string") out.push({ type: f.type, data: f.data ?? null });
      } catch {
        /* not a frame */
      }
    }
    return out;
  }
}

export interface Subscription {
  close(): void;
}

/**
 * Streams one session's events until closed. A dropped stream (daemon busy,
 * restarted) reconnects; a session that no longer exists ends with `gone`.
 */
export function subscribe(
  addr: DaemonAddress,
  session: string,
  onFrame: (f: SseFrame) => void,
  onGone: () => void,
): Subscription {
  let closed = false;
  let req: http.ClientRequest | null = null;
  let retry: NodeJS.Timeout | null = null;
  let failures = 0;

  const connect = () => {
    retry = null;
    if (closed) return;
    const parser = new SseParser();
    req = http.get(
      {
        host: "127.0.0.1",
        port: addr.port,
        path: `/events?session=${encodeURIComponent(session)}`,
        headers: { host: `127.0.0.1:${addr.port}`, "x-gg-token": addr.token },
      },
      (res) => {
        if (res.statusCode === 404) {
          res.resume();
          closed = true;
          onGone();
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          return again();
        }
        failures = 0;
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          for (const f of parser.push(chunk)) onFrame(f);
        });
        res.on("end", again);
        res.on("error", again);
      },
    );
    req.on("error", again);
  };
  const again = () => {
    if (closed || retry) return;
    retry = setTimeout(connect, Math.min(10_000, 500 * 2 ** failures++));
    retry.unref?.();
  };
  connect();
  return {
    close() {
      closed = true;
      if (retry) clearTimeout(retry);
      req?.destroy();
    },
  };
}
