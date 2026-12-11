// A phone's requests run as the daemon's own routes, over loopback with the
// daemon token, through a fixed allowlist: nothing that signs in, stores keys,
// installs software or reaches desktop-only hardware.
import http from "node:http";

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
/** session: needs a session the phone holds; daemon: app-wide, no session. */
type Scope = "session" | "daemon";

interface Rule {
  method: Method;
  /** Exact path, a prefix ending in `/` or `?`, or a path with `*` standing for one segment. */
  path: string;
  scope: Scope;
}

const r = (method: Method, path: string, scope: Scope = "session"): Rule => ({
  method,
  path,
  scope,
});

// Only what Play on the phone uses; any other route is one more rule here.
export const PHONE_ROUTES: readonly Rule[] = [
  // A thread: its state and the conversation.
  r("GET", "/state"),
  r("GET", "/history"),
  r("GET", "/commands"),
  r("GET", "/models"),
  r("GET", "/queued"),
  r("GET", "/files?"),
  // Images a reply shows (`![](shot.png)`), read like desktop chat reads them.
  r("GET", "/image?"),
  // Recordings, in base64 parts the phone writes to a file and plays.
  r("GET", "/proofs/media-part?"),
  r("POST", "/prompt"),
  r("POST", "/cancel"),
  // More › New session: a fresh conversation in the same project; the old one stays saved.
  r("POST", "/new-session"),
  r("POST", "/model"),
  r("POST", "/thinking"),
  r("POST", "/queued/cancel"),
  r("POST", "/queued/mode"),
  r("POST", "/queued/send-now"),
  r("POST", "/plan/accept"),
  r("POST", "/ask/"),
  r("POST", "/mcp/elicit/"),
  // A PR card's live title and state (gh, read-only).
  r("GET", "/pr-status?"),
  // Projects to add to a channel.
  r("GET", "/projects"),
  // Play: channels, their projects, and answering requests.
  r("GET", "/play", "daemon"),
  r("POST", "/play/channels", "daemon"),
  r("PATCH", "/play/channels/*", "daemon"),
  r("DELETE", "/play/channels/*", "daemon"),
  r("POST", "/play/channels/*/folders", "daemon"),
  r("DELETE", "/play/channels/*/folders", "daemon"),
  r("PUT", "/play/channels/*/about", "daemon"),
  r("POST", "/play/channels/*/about/refresh", "daemon"),
  r("POST", "/play/answer", "daemon"),
  // A captain's memory: the Space's Memory tab lists it and deletes entries.
  r("GET", "/play/channels/*/memory", "daemon"),
  r("DELETE", "/play/channels/*/memory/*", "daemon"),
];

const SEGMENT = /^[^/?*]+$/;

function matchesPattern(pattern: string, path: string): boolean {
  if (path.includes("?")) return false;
  const want = pattern.split("/");
  const got = path.split("/");
  if (want.length !== got.length) return false;
  return want.every((w, i) => (w === "*" ? SEGMENT.test(got[i] ?? "") : w === got[i]));
}

export function matchRoute(method: string, path: string): Rule | null {
  if (typeof path !== "string" || !path.startsWith("/") || path.length > 4096) return null;
  // No traversal or encoded tricks in the route part.
  const route = path.split("?")[0]!;
  if (route.includes("..") || route.includes("//") || /%2f|%5c/i.test(route)) return null;
  for (const rule of PHONE_ROUTES) {
    if (rule.method !== method) continue;
    if (rule.path.includes("*")) {
      if (matchesPattern(rule.path, path)) return rule;
    } else if (rule.path.endsWith("?")) {
      const bare = rule.path.slice(0, -1);
      if (path === bare || path.startsWith(rule.path)) return rule;
    } else if (rule.path.endsWith("/")) {
      const rest = path.slice(rule.path.length);
      if (
        path.startsWith(rule.path) &&
        rest.length > 0 &&
        !rest.includes("/") &&
        !rest.includes("?")
      ) {
        return rule;
      }
    } else if (path === rule.path) {
      return rule;
    }
  }
  return null;
}

/** A message the phone sends the agent is marked as the phone's, whatever the phone app sent. */
export function phoneBody(method: string, path: string, body: unknown): unknown {
  if (method !== "POST" || path !== "/prompt") return body;
  if (typeof body !== "object" || body === null || Array.isArray(body)) return body;
  const { meta } = body as { meta?: unknown };
  const base = typeof meta === "object" && meta !== null && !Array.isArray(meta) ? meta : {};
  return { ...body, meta: { ...base, origin: "phone" } };
}

export interface DaemonAddress {
  port: number;
  token: string;
}

export interface DaemonReply {
  status: number;
  body: unknown;
}

const TIMEOUT_MS = 5 * 60_000;
const MAX_REPLY_BYTES = 48 * 1024 * 1024;

/** One loopback request to the daemon, as the desktop shell makes it. */
export function daemonRequest(
  addr: DaemonAddress,
  method: string,
  path: string,
  opts: { session?: string; body?: unknown } = {},
): Promise<DaemonReply> {
  return new Promise((resolve) => {
    const payload = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const req = http.request(
      {
        host: "127.0.0.1",
        port: addr.port,
        method,
        path,
        headers: {
          host: `127.0.0.1:${addr.port}`,
          "x-gg-token": addr.token,
          ...(opts.session ? { "x-gg-session": opts.session } : {}),
          ...(payload !== undefined
            ? { "content-type": "application/json", "content-length": Buffer.byteLength(payload) }
            : {}),
        },
        timeout: TIMEOUT_MS,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > MAX_REPLY_BYTES) {
            req.destroy();
            resolve({ status: 502, body: { error: "The reply is too large for the phone." } });
            return;
          }
          chunks.push(c);
        });
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let body: unknown = text;
          try {
            body = text ? JSON.parse(text) : null;
          } catch {
            /* plain text reply */
          }
          resolve({ status: res.statusCode ?? 502, body });
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("timed out")));
    req.on("error", (err) => resolve({ status: 502, body: { error: err.message } }));
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}
