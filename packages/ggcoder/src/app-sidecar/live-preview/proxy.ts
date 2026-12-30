// Live preview's page proxy: sits in front of the project's dev server on its
// own local port, adds the overlay's page script to HTML documents, and passes
// everything else (assets, API calls, hot-reload websockets) straight through.
// Without a dev server it serves the project's own folders (`roots`). It also
// answers `/__gg_live/*` on the page's own origin: a reload channel and page
// error reports.
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import type { AddressInfo } from "node:net";

/** A page error the page script saw: an uncaught error, or a hot-reload error overlay. */
export interface PageReport {
  kind: "error" | "overlay";
  message: string;
  /** The page's path. */
  page?: string;
}

export interface PreviewProxyOptions {
  /** The dev server, e.g. http://localhost:5173/. Unused when `roots` is set. */
  target: URL;
  /** Tags added right after `<head>` of every HTML document. */
  inject: string;
  /** The page served when the dev server can't be reached. */
  downPage: (target: URL) => string;
  /** Serve these folders (looked up in order) instead of proxying a dev server. */
  roots?: readonly string[];
  onReport?: (report: PageReport) => void;
}

export interface HmrActivity {
  /** Recognised hot-reload connections, excluding the app's own websockets. */
  sockets: number;
  /** When the dev server last sent bytes on any of them (epoch ms, 0 for never). */
  lastBytesAt: number;
}

export interface PreviewProxy {
  server: http.Server;
  listen: (port: number) => Promise<number>;
  close: () => Promise<void>;
  /** Tell every open page to reload; returns how many were told. */
  reload: () => number;
  /** Pages listening on the reload channel. */
  liveClients: () => number;
  hmr: () => HmrActivity;
}

export const LIVE_PREFIX = "/__gg_live/";
export const REPORT_MAX_BYTES = 4096;
export const REPORT_MAX_CHARS = 300;

// Header marking our own "dev server is down" page, so its reload probe can tell it apart.
export const DOWN_HEADER = "x-gg-preview-down";
const MAX_HEAD_BYTES = 256 * 1024;
const META_CSP =
  /<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy(?:-report-only)?["']?[^>]*>/gi;

/** The proxy's own addresses: anything else is a DNS-rebinding attempt. */
export function allowedHosts(port: number): Set<string> {
  return new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
}

/** The dev server's own origins (localhost and 127.0.0.1 are the same server). */
function targetOrigins(target: URL): Set<string> {
  const port = target.port ? `:${target.port}` : "";
  return new Set([
    target.origin,
    `${target.protocol}//localhost${port}`,
    `${target.protocol}//127.0.0.1${port}`,
  ]);
}

/** Redirects to the dev server's own address would leave the preview: send them back here. */
export function rewriteLocation(location: string, target: URL, proxyHost: string): string {
  try {
    const u = new URL(location, target);
    if (targetOrigins(target).has(u.origin))
      return `http://${proxyHost}${u.pathname}${u.search}${u.hash}`;
  } catch {
    /* not a URL: leave it */
  }
  return location;
}

/**
 * Headers for the dev server: its own Host, and Origin/Referer pointing at it
 * rather than the proxy, so dev servers that check them (Next's dev origin
 * guard, Vite's websocket) see a same-origin request.
 */
function upstreamHeaders(
  headers: http.IncomingHttpHeaders,
  target: URL,
  proxyHost: string,
): http.OutgoingHttpHeaders {
  const out: http.OutgoingHttpHeaders = { ...headers, host: target.host };
  const self = [`http://${proxyHost}`];
  if (typeof out.origin === "string" && self.includes(out.origin)) out.origin = target.origin;
  if (typeof out.referer === "string" && out.referer.startsWith(`http://${proxyHost}/`))
    out.referer = target.origin + out.referer.slice(`http://${proxyHost}`.length);
  return out;
}

/** Remove `<meta http-equiv="Content-Security-Policy">` tags from an HTML head. */
export function stripMetaCsp(html: string): string {
  return html.replace(META_CSP, "");
}

/**
 * Where the page script goes in a buffered document start: after `<head>`,
 * else before `<body>`, else after `<html>`. Null for a fragment, which is
 * left alone (htmx-style partials are HTML too).
 */
export function injectionPoint(text: string): number | null {
  const head = /<head\b[^>]*>/i.exec(text);
  if (head) return head.index + head[0].length;
  const body = /<body\b/i.exec(text);
  if (body) return body.index;
  const html = /<html\b[^>]*>/i.exec(text);
  if (html) return html.index + html[0].length;
  return null;
}

/**
 * Streams the page through. The start is held until the head has passed (so
 * a `<meta>` CSP in it can be removed), then the page script is added and the
 * rest streams as it arrives, so streamed (SSR/Suspense) pages aren't held back.
 */
function injectStream(
  upRes: NodeJS.ReadableStream,
  res: http.ServerResponse,
  inject: Buffer,
): void {
  let pending = Buffer.alloc(0);
  let done = false;
  const flush = (final: boolean): boolean => {
    // latin1 keeps byte offsets one to one with characters.
    const text = pending.toString("latin1");
    const headEnd = /<\/head\s*>|<body\b/i.exec(text);
    if (!headEnd && !final && pending.length < MAX_HEAD_BYTES) return false;
    const cut = headEnd ? headEnd.index : text.length;
    const head = stripMetaCsp(text.slice(0, cut));
    const at = injectionPoint(head);
    const start = Buffer.from(head, "latin1");
    const rest = pending.subarray(cut);
    res.write(
      at === null
        ? Buffer.concat([start, rest])
        : Buffer.concat([start.subarray(0, at), inject, start.subarray(at), rest]),
    );
    pending = Buffer.alloc(0);
    done = true;
    return true;
  };
  upRes.on("data", (chunk: Buffer) => {
    if (done) {
      res.write(chunk);
      return;
    }
    pending = Buffer.concat([pending, chunk]);
    flush(false);
  });
  upRes.on("end", () => {
    if (!done) flush(true);
    res.end();
  });
  upRes.on("error", () => res.destroy());
}

/** Whether a request is a page load (gets the overlay), not a fetch or an asset. */
function isDocumentRequest(req: http.IncomingMessage): boolean {
  const dest = req.headers["sec-fetch-dest"];
  if (typeof dest === "string") return dest === "document" || dest === "iframe";
  return req.method === "GET" && String(req.headers.accept ?? "").includes("text/html");
}

const escapeHtml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The page shown while the dev server is down. It still loads the overlay, so the user can ask GG to start it. */
export function defaultDownPage(target: URL, inject: string): string {
  const where = escapeHtml(target.origin);
  return `<!doctype html><html lang="en"><head>${inject}<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dev server isn't running</title>
<style>html{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.55 system-ui,sans-serif;background:Canvas;color:CanvasText}main{max-width:32em;padding:24px;text-align:center}h1{font-size:20px;margin:0 0 8px}p{margin:0;opacity:.75}code{font-size:.92em}</style>
</head><body><main><h1>Your dev server isn't running</h1><p>Live preview can't reach <code>${where}</code>. Ask GG Coder below to start it. This page reloads once it's up.</p></main>
<script>setInterval(function(){fetch(location.href,{method:"HEAD",cache:"no-store"}).then(function(r){if(!r.headers.get("${DOWN_HEADER}"))location.reload()}).catch(function(){})},2000)</script>
</body></html>`;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".cjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".pdf": "application/pdf",
};

/**
 * The file a URL path names inside the served folders, first match wins:
 * the file itself, its `index.html`, or `<path>.html`. Never leaves a root,
 * and never serves dotfiles (`.env`) except under `.well-known`.
 */
export function resolveStatic(
  roots: readonly string[],
  urlPath: string,
): { file: string } | { redirect: string } | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath.split("?")[0]!.split("#")[0]!);
  } catch {
    return null;
  }
  if (decoded.includes("\0") || decoded.includes("\\")) return null;
  const segments = decoded.split("/").filter(Boolean);
  if (segments.some((s) => s === ".." || (s.startsWith(".") && s !== ".well-known"))) return null;
  for (const root of roots) {
    const base = path.resolve(root);
    const full = path.resolve(base, ...segments);
    const rel = path.relative(base, full);
    if (rel.startsWith("..") || path.isAbsolute(rel)) continue;
    const stat = statOrNull(full);
    if (stat?.isFile()) return { file: full };
    if (stat?.isDirectory()) {
      const index = path.join(full, "index.html");
      if (!statOrNull(index)?.isFile()) continue;
      // Relative links in the index resolve against the folder only with the slash.
      if (!decoded.endsWith("/")) return { redirect: `${urlPath.split("?")[0]}/` };
      return { file: index };
    }
    if (segments.length > 0 && !path.extname(full) && statOrNull(`${full}.html`)?.isFile())
      return { file: `${full}.html` };
  }
  return null;
}

function statOrNull(p: string): fs.Stats | null {
  try {
    return fs.statSync(p);
  } catch {
    return null;
  }
}

/** Insert the page script into a whole HTML document (static mode). */
export function injectHtml(html: string, inject: string): string {
  const stripped = stripMetaCsp(html);
  const at = injectionPoint(stripped);
  return at === null ? stripped : stripped.slice(0, at) + inject + stripped.slice(at);
}

/** One line of untrusted page text, capped: it reaches the agent as information only. */
export function cleanReport(raw: unknown): PageReport | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.kind !== "error" && r.kind !== "overlay") return null;
  if (typeof r.message !== "string") return null;
  const line = (s: string, max: number) => {
    const one = s
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return one.length <= max ? one : `${one.slice(0, max - 1)}\u2026`;
  };
  const message = line(r.message, REPORT_MAX_CHARS);
  if (!message) return null;
  return {
    kind: r.kind,
    message,
    ...(typeof r.page === "string" && r.page ? { page: line(r.page, 200) } : {}),
  };
}

// TCP reads may split or combine the upgrade response, control frames and updates.
export function observeHotReload(hot: boolean, onGreeting: () => void, onUpdate: () => void) {
  let upgrading = true;
  let tail = "";
  let greeting = "";
  const header = Buffer.alloc(10);
  let have = 0;
  let remaining = 0;
  let data = false;
  return (chunk: Buffer): boolean => {
    let at = 0;
    if (upgrading) {
      const end = (tail + chunk.toString("latin1", 0, 4)).indexOf("\r\n\r\n");
      if (end >= 0) at = end + 4 - tail.length;
      else {
        const boundary = chunk.indexOf("\r\n\r\n");
        if (boundary < 0) {
          tail = (tail + chunk.toString("latin1", Math.max(0, chunk.length - 3))).slice(-3);
          return true;
        }
        at = boundary + 4;
      }
      upgrading = false;
    }
    while (at < chunk.length) {
      if (!remaining) {
        header[have++] = chunk[at++]!;
        if (have < 2) continue;
        const length = header[1]!;
        // Server frames are unmasked. Leave non-WebSocket streams untouched.
        if (length >= 128) return false;
        if ((length === 126 && have < 4) || (length === 127 && have < 10)) continue;
        remaining =
          length === 126
            ? header.readUInt16BE(2)
            : length === 127
              ? Number(header.readBigUInt64BE(2))
              : length;
        if (!Number.isSafeInteger(remaining)) return false;
        data = (header[0]! & 0x08) === 0;
        have = 0;
        if (!remaining) continue;
        if (data && hot) onUpdate();
      }
      const take = Math.min(remaining, chunk.length - at);
      if (data && !hot) {
        // Webpack can use any path. Inspect only a bounded prefix, never buffer whole frames.
        greeting += chunk.toString("latin1", at, at + Math.min(take, 4096 - greeting.length));
        if (/\{"type":"(?:hot|liveReload)"[},]/.test(greeting)) {
          hot = true;
          greeting = "";
          onGreeting();
        } else if (greeting.length === 4096) return false;
      }
      at += take;
      remaining -= take;
    }
    return true;
  };
}

export function createPreviewProxy(opts: PreviewProxyOptions): PreviewProxy {
  const { target } = opts;
  const roots = opts.roots && opts.roots.length > 0 ? opts.roots : null;
  const inject = Buffer.from(opts.inject);
  const port = (): number => (server.address() as AddressInfo | null)?.port ?? 0;
  const hostOk = (host: string | undefined): host is string =>
    typeof host === "string" && allowedHosts(port()).has(host.toLowerCase());
  // A cross-site page could otherwise post fake errors to the agent.
  const originOk = (origin: string | undefined): boolean =>
    origin === undefined ||
    origin === `http://localhost:${port()}` ||
    origin === `http://127.0.0.1:${port()}`;
  const liveStreams = new Set<http.ServerResponse>();
  const hmrSockets = new Set<net.Socket>();
  let lastHmrBytesAt = 0;

  function handleLive(req: http.IncomingMessage, res: http.ServerResponse): void {
    const route = (req.url ?? "").split("?")[0];
    if (route === `${LIVE_PREFIX}events` && req.method === "GET") {
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-store",
        connection: "keep-alive",
      });
      res.write("retry: 1000\n\n");
      liveStreams.add(res);
      req.on("close", () => liveStreams.delete(res));
      return;
    }
    if (route === `${LIVE_PREFIX}report` && req.method === "POST") {
      if (!originOk(req.headers.origin)) {
        res.writeHead(403, { "content-type": "text/plain" }).end("forbidden origin");
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      req.on("data", (c: Buffer) => {
        if (res.headersSent) return;
        size += c.length;
        if (size > REPORT_MAX_BYTES) {
          res
            .writeHead(413, { "content-type": "text/plain", connection: "close" })
            .end("too large");
          return;
        }
        chunks.push(c);
      });
      req.on("end", () => {
        if (res.headersSent) return;
        let report: PageReport | null;
        try {
          report = cleanReport(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch {
          report = null;
        }
        if (!report) {
          res.writeHead(400, { "content-type": "text/plain" }).end("bad report");
          return;
        }
        res.writeHead(204).end();
        try {
          opts.onReport?.(report);
        } catch {
          // An observer must never break the page's request.
        }
      });
      return;
    }
    res.writeHead(404, { "content-type": "text/plain" }).end("not found");
  }

  function serveStatic(
    dirs: readonly string[],
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): void {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { allow: "GET, HEAD", "content-type": "text/plain" }).end();
      return;
    }
    const found = resolveStatic(dirs, req.url ?? "/");
    if (found && "redirect" in found) {
      res.writeHead(301, { location: found.redirect, "cache-control": "no-store" }).end();
      return;
    }
    if (!found) {
      const page = isDocumentRequest(req);
      res.writeHead(404, {
        "content-type": page ? "text/html; charset=utf-8" : "text/plain",
        "cache-control": "no-store",
      });
      res.end(
        req.method === "HEAD"
          ? undefined
          : page
            ? injectHtml(
                "<!doctype html><html><head><title>Not found</title></head><body><p>Nothing here in the served folders.</p></body></html>",
                opts.inject,
              )
            : "not found",
      );
      return;
    }
    const ext = path.extname(found.file).toLowerCase();
    const type = MIME[ext] ?? "application/octet-stream";
    const headers = { "content-type": type, "cache-control": "no-store" };
    if (type.startsWith("text/html") && isDocumentRequest(req)) {
      fs.readFile(found.file, "utf8", (err, html) => {
        if (err) {
          res.writeHead(500, { "content-type": "text/plain" }).end("can't read the file");
          return;
        }
        res
          .writeHead(200, headers)
          .end(req.method === "HEAD" ? undefined : injectHtml(html, opts.inject));
      });
      return;
    }
    res.writeHead(200, headers);
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    const stream = fs.createReadStream(found.file);
    stream.on("error", () => res.destroy());
    stream.pipe(res);
  }

  const server = http.createServer((req, res) => {
    if (!hostOk(req.headers.host)) {
      res.writeHead(403, { "content-type": "text/plain" }).end("forbidden host");
      return;
    }
    if ((req.url ?? "").startsWith(LIVE_PREFIX)) {
      handleLive(req, res);
      return;
    }
    if (roots) {
      serveStatic(roots, req, res);
      return;
    }
    const proxyHost = req.headers.host;
    const up = http.request(
      {
        hostname: target.hostname,
        port: target.port || 80,
        path: req.url,
        method: req.method,
        headers: (() => {
          const h = upstreamHeaders(req.headers, target, proxyHost);
          // Plain bodies, so HTML can be rewritten.
          delete h["accept-encoding"];
          return h;
        })(),
      },
      (upRes) => {
        const out: http.OutgoingHttpHeaders = { ...upRes.headers };
        if (typeof out.location === "string")
          out.location = rewriteLocation(out.location, target, proxyHost);
        const type = String(upRes.headers["content-type"] ?? "");
        if (!type.includes("text/html") || req.method === "HEAD" || !isDocumentRequest(req)) {
          res.writeHead(upRes.statusCode ?? 502, out);
          upRes.pipe(res);
          return;
        }
        delete out["content-length"];
        delete out["content-encoding"];
        delete out["content-security-policy"];
        delete out["content-security-policy-report-only"];
        // The app's preview panel shows the page in a frame, which this would refuse.
        delete out["x-frame-options"];
        res.writeHead(upRes.statusCode ?? 200, out);
        injectStream(upRes, res, inject);
      },
    );
    up.on("error", (err) => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (isDocumentRequest(req)) {
        res
          .writeHead(502, {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-store",
            [DOWN_HEADER]: "1",
          })
          .end(req.method === "HEAD" ? undefined : opts.downPage(target));
        return;
      }
      res
        .writeHead(502, { "content-type": "text/plain", [DOWN_HEADER]: "1" })
        .end(`Live preview can't reach your dev server at ${target.origin}: ${err.message}`);
    });
    req.pipe(up);
  });

  // Forward all sockets, but only dev-server traffic can stand in for a reload.
  server.on("upgrade", (req: http.IncomingMessage, socket: net.Socket, head: Buffer) => {
    if (!hostOk(req.headers.host) || roots) {
      socket.destroy();
      return;
    }
    const proxyHost = req.headers.host;
    const route = (req.url ?? "").split("?")[0]!;
    const protocols = req.headers["sec-websocket-protocol"]?.split(/\s*,\s*/);
    const hot =
      protocols?.includes("vite-hmr") ||
      /\/(?:hmr|webpack-hmr|__webpack_hmr|livereload)\/?$/.test(route) ||
      route.includes("/sockjs-node/");
    if (hot) hmrSockets.add(socket);
    // The page hanging up half-closes the socket: it no longer counts.
    socket.on("end", () => hmrSockets.delete(socket));
    socket.on("close", () => hmrSockets.delete(socket));
    const up = net.connect(Number(target.port || 80), target.hostname, () => {
      const headers = upstreamHeaders(req.headers, target, proxyHost);
      const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
      for (const [k, v] of Object.entries(headers)) {
        if (v === undefined) continue;
        for (const one of Array.isArray(v) ? v : [v]) lines.push(`${k}: ${one}`);
      }
      up.write(`${lines.join("\r\n")}\r\n\r\n`);
      if (head?.length) up.write(head);
      const observe = observeHotReload(
        hot,
        () => {
          if (socket.destroyed || socket.readableEnded) return;
          hmrSockets.add(socket);
        },
        () => {
          if (hmrSockets.has(socket)) lastHmrBytesAt = Date.now();
        },
      );
      const track = (chunk: Buffer) => {
        if (!observe(chunk)) up.off("data", track);
      };
      up.on("data", track);
      up.pipe(socket).pipe(up);
    });
    up.on("error", () => socket.destroy());
    socket.on("error", () => up.destroy());
    socket.on("close", () => up.destroy());
  });

  const sockets = new Set<net.Socket>();
  server.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
  });

  return {
    server,
    listen: (p) =>
      new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(p, "127.0.0.1", () => {
          server.off("error", reject);
          resolve(port());
        });
      }),
    reload: () => {
      for (const res of liveStreams) res.write("event: reload\ndata: {}\n\n");
      return liveStreams.size;
    },
    liveClients: () => liveStreams.size,
    hmr: () => ({ sockets: hmrSockets.size, lastBytesAt: lastHmrBytesAt }),
    close: () =>
      new Promise((resolve) => {
        for (const res of liveStreams) res.end();
        liveStreams.clear();
        // Keep-alive and upgraded sockets would hold close() open forever.
        for (const s of sockets) s.destroy();
        server.close(() => resolve());
      }),
  };
}
