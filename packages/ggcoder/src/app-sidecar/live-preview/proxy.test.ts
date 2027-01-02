import fs from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import {
  DOWN_HEADER,
  REPORT_MAX_CHARS,
  cleanReport,
  createPreviewProxy,
  resolveStatic,
  type PageReport,
  defaultDownPage,
  injectionPoint,
  observeHotReload,
  rewriteLocation,
  stripMetaCsp,
  type PreviewProxy,
} from "./proxy.js";

const INJECT = `<script src="http://127.0.0.1:1/page.js"></script>`;
const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

async function stub(handler: http.RequestListener): Promise<{ server: http.Server; url: URL }> {
  const server = http.createServer(handler);
  const sockets = new Set<net.Socket>();
  server.on("connection", (s: net.Socket) => sockets.add(s));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  closers.push(
    () =>
      new Promise((r) => {
        // Upgraded sockets aren't covered by closeAllConnections().
        for (const s of sockets) s.destroy();
        server.close(() => r());
      }),
  );
  return { server, url: new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`) };
}

async function proxyTo(target: URL): Promise<{ proxy: PreviewProxy; port: number }> {
  const proxy = createPreviewProxy({
    target,
    inject: INJECT,
    downPage: (t) => defaultDownPage(t, INJECT),
  });
  const port = await proxy.listen(0);
  closers.push(proxy.close);
  return { proxy, port };
}

function get(
  port: number,
  path: string,
  headers: Record<string, string> = {},
  method = "GET",
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path,
        method,
        headers: { host: `localhost:${port}`, "sec-fetch-dest": "document", ...headers },
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (c: string) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

function textFrame(message: string): Buffer {
  const body = Buffer.from(message);
  return Buffer.concat([Buffer.from([0x81, body.length]), body]);
}

describe("live preview proxy helpers", () => {
  it("separates split and coalesced upgrade, ping, pong and data frames", () => {
    const handshake = Buffer.from("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n\r\n");
    const ping = Buffer.from([0x89, 2, 0x81, 0x55, 0x8a, 0]);
    const update = textFrame("update");
    const bytes = Buffer.concat([handshake, ping, update, ping, update]);
    for (let cut = 0; cut <= bytes.length; cut++) {
      let updates = 0;
      const observe = observeHotReload(
        true,
        () => {},
        () => updates++,
      );
      observe(bytes.subarray(0, cut));
      if (cut <= handshake.length + ping.length) expect(updates).toBe(0);
      observe(bytes.subarray(cut));
      expect(updates).toBe(2);
    }
  });

  it("skips extended payloads and stops inspecting unrecognised connections", () => {
    let updates = 0;
    const observe = observeHotReload(
      true,
      () => {},
      () => updates++,
    );
    const header = Buffer.from("\r\n\r\n");
    observe(header);
    for (const length of [256, 65536]) {
      const prefix = Buffer.alloc(length === 256 ? 4 : 10);
      prefix[0] = 0x82;
      prefix[1] = length === 256 ? 126 : 127;
      if (length === 256) prefix.writeUInt16BE(length, 2);
      else prefix.writeBigUInt64BE(BigInt(length), 2);
      for (const byte of prefix) observe(Buffer.from([byte]));
      observe(Buffer.alloc(length, 0x89));
    }
    expect(updates).toBe(2);
    const other = observeHotReload(
      false,
      () => {},
      () => updates++,
    );
    other(header);
    expect(other(Buffer.concat([Buffer.from([0x82, 126, 16, 0]), Buffer.alloc(4096)]))).toBe(false);
  });
  it("finds where the page script goes", () => {
    expect(injectionPoint("<html><head lang=x><title>")).toBe("<html><head lang=x>".length);
    expect(injectionPoint("<html><body>")).toBe("<html>".length);
    expect(injectionPoint("<li>fragment</li>")).toBeNull();
  });

  it("removes meta CSP tags of both kinds", () => {
    const html = `<head><meta http-equiv="Content-Security-Policy" content="default-src 'self'"><meta http-equiv='content-security-policy-report-only' content="x"><meta charset="utf-8">`;
    expect(stripMetaCsp(html)).toBe(`<head><meta charset="utf-8">`);
  });

  it("points redirects at the dev server back at the proxy", () => {
    const target = new URL("http://localhost:5173/");
    expect(rewriteLocation("http://127.0.0.1:5173/a?b#c", target, "localhost:9000")).toBe(
      "http://localhost:9000/a?b#c",
    );
    expect(rewriteLocation("/login", target, "localhost:9000")).toBe("http://localhost:9000/login");
    expect(rewriteLocation("https://example.com/x", target, "localhost:9000")).toBe(
      "https://example.com/x",
    );
  });
});

describe("live preview proxy", () => {
  it("adds the page script after <head> and strips CSP, even split across chunks", async () => {
    const { url } = await stub((_req, res) => {
      res.writeHead(200, {
        "content-type": "text/html",
        "content-security-policy": "script-src 'self'",
      });
      res.write("<!doctype html><html><he");
      setTimeout(() => {
        res.write(`ad><meta http-equiv="Content-Security-Policy" content="x"><title>t</title>`);
        setTimeout(() => res.end("</head><body>hi</body></html>"), 10);
      }, 10);
    });
    const { port } = await proxyTo(url);
    const r = await get(port, "/");
    expect(r.status).toBe(200);
    expect(r.headers["content-security-policy"]).toBeUndefined();
    expect(r.body).toBe(
      `<!doctype html><html><head>${INJECT}<title>t</title></head><body>hi</body></html>`,
    );
  });

  it("lets documents show in a frame, and leaves other responses' headers alone", async () => {
    const { url } = await stub((req, res) => {
      const page = req.url === "/";
      res.writeHead(200, {
        "content-type": page ? "text/html" : "application/json",
        "x-frame-options": "DENY",
      });
      res.end(page ? "<html><head></head><body>hi</body></html>" : "{}");
    });
    const { port } = await proxyTo(url);
    expect((await get(port, "/", { "sec-fetch-dest": "iframe" })).headers["x-frame-options"]).toBe(
      undefined,
    );
    expect(
      (await get(port, "/api", { "sec-fetch-dest": "empty" })).headers["x-frame-options"],
    ).toBe("DENY");
  });

  it("streams the body without waiting for the end once the head has passed", async () => {
    let finish!: () => void;
    const { url } = await stub((_req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.write("<html><head></head><body>first");
      finish = () => res.end("</body></html>");
    });
    const { port } = await proxyTo(url);
    const first = await new Promise<string>((resolve) => {
      http.get(
        {
          host: "127.0.0.1",
          port,
          path: "/",
          headers: { host: `localhost:${port}`, "sec-fetch-dest": "document" },
        },
        (res) => res.once("data", (c: Buffer) => resolve(c.toString())),
      );
    });
    expect(first).toContain(INJECT);
    expect(first).toContain("first");
    finish();
  });

  it("leaves assets, fetches and fragments untouched", async () => {
    const { url } = await stub((req, res) => {
      if (req.url === "/app.js") {
        res.writeHead(200, { "content-type": "text/javascript" }).end("console.log(1)");
        return;
      }
      res.writeHead(200, { "content-type": "text/html" }).end("<li>row</li>");
    });
    const { port } = await proxyTo(url);
    expect((await get(port, "/app.js", { "sec-fetch-dest": "script" })).body).toBe(
      "console.log(1)",
    );
    expect((await get(port, "/rows", { "sec-fetch-dest": "empty" })).body).toBe("<li>row</li>");
    expect((await get(port, "/rows")).body).toBe("<li>row</li>");
  });

  it("rewrites redirects and gives the dev server its own Host and Origin", async () => {
    let seen: http.IncomingHttpHeaders = {};
    const { url } = await stub((req, res) => {
      seen = req.headers;
      res.writeHead(302, { location: `${url.origin}/login` }).end();
    });
    const { port } = await proxyTo(url);
    const r = await get(port, "/", { origin: `http://localhost:${port}` });
    expect(r.headers.location).toBe(`http://localhost:${port}/login`);
    expect(seen.host).toBe(url.host);
    expect(seen.origin).toBe(url.origin);
    expect(seen["accept-encoding"]).toBeUndefined();
  });

  it("rejects other Host names (DNS rebinding)", async () => {
    const { url } = await stub((_req, res) => res.end("secret"));
    const { port } = await proxyTo(url);
    const r = await get(port, "/", { host: `evil.example:${port}` });
    expect(r.status).toBe(403);
    expect(r.body).not.toContain("secret");
  });

  it("serves the overlay on a down page while the dev server is off", async () => {
    const { server, url } = await stub(() => {});
    await new Promise<void>((r) => server.close(() => r()));
    const { port } = await proxyTo(url);
    const page = await get(port, "/");
    expect(page.status).toBe(502);
    expect(page.headers[DOWN_HEADER]).toBe("1");
    expect(page.body).toContain(INJECT);
    expect(page.body).toContain("isn't running");
    const asset = await get(port, "/x.js", { "sec-fetch-dest": "script" });
    expect(asset.status).toBe(502);
    expect(asset.body).not.toContain(INJECT);
  });

  it("passes websocket upgrades through with the dev server's Host", async () => {
    const { server, url } = await stub(() => {});
    let upstreamHost = "";
    server.on("upgrade", (req: http.IncomingMessage, socket: net.Socket) => {
      upstreamHost = req.headers.host ?? "";
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n",
      );
      socket.on("data", (d) => socket.write(d));
    });
    const { port } = await proxyTo(url);
    const echoed = await new Promise<string>((resolve, reject) => {
      const s = net.connect(port, "127.0.0.1", () => {
        s.write(
          `GET /hmr HTTP/1.1\r\nHost: localhost:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n`,
        );
      });
      let buf = "";
      s.on("data", (d) => {
        buf += d.toString();
        if (buf.includes("\r\n\r\n") && !buf.includes("ping")) s.write("ping");
        if (buf.endsWith("ping")) {
          s.destroy();
          resolve(buf);
        }
      });
      s.on("error", reject);
    });
    expect(echoed).toContain("101 Switching Protocols");
    expect(upstreamHost).toBe(url.host);
  });

  it("drops websocket upgrades for other Host names", async () => {
    const { url } = await stub(() => {});
    const { port } = await proxyTo(url);
    const closed = await new Promise<boolean>((resolve) => {
      const s = net.connect(port, "127.0.0.1", () =>
        s.write(
          `GET / HTTP/1.1\r\nHost: evil.example\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n`,
        ),
      );
      s.on("close", () => resolve(true));
      s.on("error", () => resolve(true));
    });
    expect(closed).toBe(true);
  });
});

function post(port: number, pathname: string, body: string, headers: Record<string, string> = {}) {
  return new Promise<number>((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: pathname,
        method: "POST",
        headers: { host: `localhost:${port}`, "content-type": "text/plain", ...headers },
      },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode ?? 0));
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

async function tempSite(): Promise<string> {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "gg-static-")));
  closers.push(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.mkdir(path.join(dir, "public", "docs"), { recursive: true });
  await fs.mkdir(path.join(dir, "dist"), { recursive: true });
  await fs.writeFile(
    path.join(dir, "public", "index.html"),
    `<html><head><meta http-equiv="Content-Security-Policy" content="x"><title>t</title></head><body>home</body></html>`,
  );
  await fs.writeFile(path.join(dir, "public", "docs", "index.html"), "<html><head></head>docs");
  await fs.writeFile(path.join(dir, "public", "about.html"), "<html><head></head>about");
  await fs.writeFile(path.join(dir, "public", ".env"), "SECRET=1");
  await fs.writeFile(path.join(dir, "dist", "app.js"), "console.log('built')");
  await fs.writeFile(path.join(dir, "secret.txt"), "outside");
  return dir;
}

describe("live preview proxy: static folders", () => {
  it("resolves files, indexes and extensionless pages without leaving the roots", async () => {
    const dir = await tempSite();
    const roots = [path.join(dir, "public"), path.join(dir, "dist")];
    expect(resolveStatic(roots, "/")).toEqual({ file: path.join(dir, "public", "index.html") });
    expect(resolveStatic(roots, "/app.js?v=1")).toEqual({ file: path.join(dir, "dist", "app.js") });
    expect(resolveStatic(roots, "/about")).toEqual({
      file: path.join(dir, "public", "about.html"),
    });
    expect(resolveStatic(roots, "/docs")).toEqual({ redirect: "/docs/" });
    expect(resolveStatic(roots, "/docs/")).toEqual({
      file: path.join(dir, "public", "docs", "index.html"),
    });
    expect(resolveStatic(roots, "/../secret.txt")).toBeNull();
    expect(resolveStatic(roots, "/%2e%2e/secret.txt")).toBeNull();
    expect(resolveStatic(roots, "/..%5csecret.txt")).toBeNull();
    expect(resolveStatic(roots, "/.env")).toBeNull();
    expect(resolveStatic(roots, "/missing.css")).toBeNull();
  });

  it("serves the folders with the page script, no caching and no dev server", async () => {
    const dir = await tempSite();
    const proxy = createPreviewProxy({
      target: new URL("http://127.0.0.1:1/"),
      inject: INJECT,
      downPage: () => "down",
      roots: [path.join(dir, "public"), path.join(dir, "dist")],
    });
    const port = await proxy.listen(0);
    closers.push(proxy.close);
    const home = await get(port, "/");
    expect(home.status).toBe(200);
    expect(home.headers["cache-control"]).toBe("no-store");
    expect(home.body).toBe(`<html><head>${INJECT}<title>t</title></head><body>home</body></html>`);
    const js = await get(port, "/app.js", { "sec-fetch-dest": "script" });
    expect(js.headers["content-type"]).toContain("text/javascript");
    expect(js.body).toBe("console.log('built')");
    expect((await get(port, "/.env")).status).toBe(404);
    const missing = await get(port, "/nope");
    expect(missing.status).toBe(404);
    expect(missing.body).toContain(INJECT);
    expect((await get(port, "/", {}, "DELETE")).status).toBe(405);
  });
});

describe("live preview proxy: reload channel and reports", () => {
  it("tells listening pages to reload", async () => {
    const { url } = await stub((_req, res) => res.end("ok"));
    const { proxy, port } = await proxyTo(url);
    const frames = new Promise<string>((resolve, reject) => {
      const req = http.get(
        {
          host: "127.0.0.1",
          port,
          path: "/__gg_live/events",
          headers: { host: `localhost:${port}` },
        },
        (res) => {
          let buf = "";
          res.on("data", (c: Buffer) => {
            buf += c.toString();
            if (buf.includes("retry:") && proxy.liveClients() === 1 && !buf.includes("reload"))
              proxy.reload();
            if (buf.includes("event: reload")) {
              req.destroy();
              resolve(buf);
            }
          });
        },
      );
      req.on("error", reject);
    });
    expect(await frames).toContain("event: reload\ndata: {}");
  });

  it("takes capped page reports from the page's own origin only", async () => {
    const { url } = await stub((_req, res) => res.end("ok"));
    const reports: PageReport[] = [];
    const proxy = createPreviewProxy({
      target: url,
      inject: INJECT,
      downPage: () => "down",
      onReport: (r) => reports.push(r),
    });
    const port = await proxy.listen(0);
    closers.push(proxy.close);
    const long = "x".repeat(1000);
    expect(
      await post(
        port,
        "/__gg_live/report",
        JSON.stringify({ kind: "error", message: `a\n${long}` }),
        {
          origin: `http://localhost:${port}`,
        },
      ),
    ).toBe(204);
    expect(
      await post(port, "/__gg_live/report", JSON.stringify({ kind: "error", message: "x" }), {
        origin: "https://evil.example",
      }),
    ).toBe(403);
    expect(await post(port, "/__gg_live/report", "y".repeat(5000))).toBe(413);
    expect(await post(port, "/__gg_live/report", "{}")).toBe(400);
    expect(reports).toHaveLength(1);
    expect(reports[0]!.message.length).toBeLessThanOrEqual(REPORT_MAX_CHARS);
    expect(reports[0]!.message.startsWith("a x")).toBe(true);
  });

  it("cleans report text to one line", () => {
    expect(
      cleanReport({ kind: "overlay", message: " Failed\r\n  to compile\u0007 ", page: "/x" }),
    ).toEqual({ kind: "overlay", message: "Failed to compile", page: "/x" });
    expect(cleanReport({ kind: "other", message: "x" })).toBeNull();
    expect(cleanReport({ kind: "error", message: "   " })).toBeNull();
  });

  it.each([
    ["/prices", "", false],
    ["/ws", "", false],
    ["/project/ws", "", false],
    ["/ws/", "", false],
    ["/chat?from=/hmr", "", false],
    ["/project/?token=local", "vite-hmr", true],
    ["/project/_next/webpack-hmr?session=1", "", true],
    ["/_next/hmr", "", true],
  ] as const)("forwards %s but only counts hot-reload data", async (route, protocol, hot) => {
    const { server, url } = await stub(() => {});
    server.on("upgrade", (_req: http.IncomingMessage, socket: net.Socket) => {
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n",
      );
      socket.on("data", (data) => socket.write(data));
    });
    const { proxy, port } = await proxyTo(url);
    const client = net.connect(port, "127.0.0.1");
    const exchange = (message: string | Buffer) =>
      new Promise<Buffer>((resolve, reject) => {
        client.once("error", reject);
        client.once("data", resolve);
        client.write(message);
      });
    try {
      const header = protocol ? `Sec-WebSocket-Protocol: ${protocol}\r\n` : "";
      await exchange(
        `GET ${route} HTTP/1.1\r\nHost: localhost:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n${header}\r\n`,
      );
      expect(proxy.hmr()).toEqual({ sockets: Number(hot), lastBytesAt: 0 });
      expect(await exchange(textFrame("update"))).toEqual(textFrame("update"));
      expect(proxy.hmr().lastBytesAt > 0).toBe(hot);
      if (["/ws", "/project/ws", "/ws/"].includes(route)) {
        await exchange(textFrame('{"type":"hot"}'));
        expect(proxy.hmr().sockets).toBe(1);
        await exchange(textFrame('{"type":"hash","data":"changed"}'));
        expect(proxy.hmr().lastBytesAt).toBeGreaterThan(0);
      }
    } finally {
      client.destroy();
    }
  });

  it("counts hot-reload sockets and when the dev server last spoke on them", async () => {
    const { server, url } = await stub(() => {});
    let upstream: net.Socket | null = null;
    server.on("upgrade", (_req: http.IncomingMessage, socket: net.Socket) => {
      upstream = socket;
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n",
      );
    });
    const { proxy, port } = await proxyTo(url);
    expect(proxy.hmr()).toEqual({ sockets: 0, lastBytesAt: 0 });
    const client = net.connect(port, "127.0.0.1", () =>
      client.write(
        `GET /hmr HTTP/1.1\r\nHost: localhost:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n`,
      ),
    );
    await new Promise<void>((r) => client.once("data", () => r()));
    expect(proxy.hmr().sockets).toBe(1);
    const before = Date.now();
    await new Promise((r) => setTimeout(r, 20));
    upstream!.write(textFrame("update"));
    await new Promise<void>((r) => client.once("data", () => r()));
    expect(proxy.hmr().lastBytesAt).toBeGreaterThanOrEqual(before);
    client.destroy();
    await new Promise((r) => setTimeout(r, 50));
    expect(proxy.hmr().sockets).toBe(0);
  });
});
