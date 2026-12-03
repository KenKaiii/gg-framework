// The device mirror: a small local page showing a phone simulator's screen (or
// a command-line app's output), served behind the preview proxy like any dev
// server, so the panel, the browser chat and element picking work unchanged.
// Each accessibility element is a transparent DOM box carrying its role and
// label: the picker picks those, and the agent gets the label to search for.
import http from "node:http";
import type { AddressInfo } from "node:net";
import type net from "node:net";
import { imageType, type DeviceDriver, type DeviceElement, type DeviceKey } from "./devices.js";

/** Screenshots this often for a while after input or a refresh, then slower. */
export const FAST_FRAME_MS = 250;
export const SLOW_FRAME_MS = 1000;
export const FAST_FOR_MS = 3000;
/** The accessibility tree is read at most this often. */
const ELEMENTS_MIN_MS = 700;
/** Retry finding a booted simulator or emulator this often while someone watches. */
const CONNECT_RETRY_MS = 2000;
const INPUT_MAX_BYTES = 4096;
const TEXT_MAX_CHARS = 500;
/** Kept of a command-line app's output. */
export const TERMINAL_MAX_CHARS = 200_000;

export interface TerminalState {
  command: string;
  output: string;
  running: boolean;
  exitCode: number | null;
}

export interface MirrorOptions {
  mode: "device" | "terminal";
  /** The page title, e.g. "iPhone 17 Pro" or the command. */
  title: string;
  /** Device mode: find the simulator or emulator to show, null while none runs. */
  connect?: () => Promise<DeviceDriver | null>;
  /** Shown above the screen: what's missing (idb, adb) or what's happening. */
  note?: string | null;
  log?: (message: string, fields?: Record<string, string>) => void;
}

export interface MirrorServer {
  listen: (port: number) => Promise<number>;
  close: () => Promise<void>;
  /** Something changed (a refresh, a rebuild): capture fast for a while. */
  poke: () => void;
  setNote: (note: string | null) => void;
  setTerminal: (state: TerminalState) => void;
  /** Pages watching right now. */
  watching: () => number;
}

const COLORS = [
  "#1d1f21",
  "#e06c75",
  "#98c379",
  "#e5c07b",
  "#61afef",
  "#c678dd",
  "#56b6c2",
  "#dcdfe4",
];
const BRIGHT = [
  "#5c6370",
  "#ff7b86",
  "#b5e890",
  "#ffd88a",
  "#82c4ff",
  "#e2a0ff",
  "#7fdbe6",
  "#ffffff",
];

const escapeHtml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function color256(n: number): string {
  if (n < 8) return COLORS[n]!;
  if (n < 16) return BRIGHT[n - 8]!;
  if (n >= 232) {
    const v = 8 + (n - 232) * 10;
    return `rgb(${v},${v},${v})`;
  }
  const i = n - 16;
  const level = (c: number) => (c === 0 ? 0 : 55 + c * 40);
  return `rgb(${level(Math.floor(i / 36))},${level(Math.floor(i / 6) % 6)},${level(i % 6)})`;
}

/**
 * Terminal output as HTML: SGR colours and weights kept, every other escape
 * sequence dropped, and a carriage return rewriting its line (progress bars).
 */
export function ansiToHtml(text: string): string {
  const lines = text.split("\n").map((line) => {
    const parts = line.split("\r");
    // The last non-empty rewrite of a line is what a terminal would show.
    for (let i = parts.length - 1; i >= 0; i--) if (parts[i]) return parts[i]!;
    return "";
  });
  const src = lines.join("\n");
  let out = "";
  let fg: string | null = null;
  let bg: string | null = null;
  let bold = false;
  let dim = false;
  let italic = false;
  let underline = false;
  let open = false;
  const style = (): string => {
    const css: string[] = [];
    if (fg) css.push(`color:${fg}`);
    if (bg) css.push(`background:${bg}`);
    if (bold) css.push("font-weight:700");
    if (dim) css.push("opacity:.7");
    if (italic) css.push("font-style:italic");
    if (underline) css.push("text-decoration:underline");
    return css.join(";");
  };
  const reopen = () => {
    if (open) out += "</span>";
    const css = style();
    open = css !== "";
    if (open) out += `<span style="${css}">`;
  };
  const re =
    // eslint-disable-next-line no-control-regex
    /\x1b\[([0-9;?]*)([A-Za-z])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][A-Za-z0-9]|\x1b[=>78]/g;
  let last = 0;
  for (const m of src.matchAll(re)) {
    out += escapeHtml(src.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[2] !== "m") continue;
    const codes = (m[1] || "0").split(";").map((c) => Number(c || "0"));
    for (let i = 0; i < codes.length; i++) {
      const c = codes[i]!;
      if (c === 0) {
        fg = bg = null;
        bold = dim = italic = underline = false;
      } else if (c === 1) bold = true;
      else if (c === 2) dim = true;
      else if (c === 3) italic = true;
      else if (c === 4) underline = true;
      else if (c === 22) bold = dim = false;
      else if (c === 23) italic = false;
      else if (c === 24) underline = false;
      else if (c >= 30 && c <= 37) fg = COLORS[c - 30]!;
      else if (c === 39) fg = null;
      else if (c >= 40 && c <= 47) bg = COLORS[c - 40]!;
      else if (c === 49) bg = null;
      else if (c >= 90 && c <= 97) fg = BRIGHT[c - 90]!;
      else if (c >= 100 && c <= 107) bg = BRIGHT[c - 100]!;
      else if ((c === 38 || c === 48) && codes[i + 1] === 5 && codes[i + 2] !== undefined) {
        const v = color256(codes[i + 2]!);
        if (c === 38) fg = v;
        else bg = v;
        i += 2;
      } else if ((c === 38 || c === 48) && codes[i + 1] === 2 && codes[i + 4] !== undefined) {
        const v = `rgb(${codes[i + 2]},${codes[i + 3]},${codes[i + 4]})`;
        if (c === 38) fg = v;
        else bg = v;
        i += 4;
      }
    }
    reopen();
  }
  // eslint-disable-next-line no-control-regex
  out += escapeHtml(src.slice(last).replace(/\x1b/g, ""));
  if (open) out += "</span>";
  return out;
}

/** A command-line app's output, capped from the start (the latest output matters). */
export function capOutput(text: string, max = TERMINAL_MAX_CHARS): string {
  if (text.length <= max) return text;
  const cut = text.slice(text.length - max);
  const nl = cut.indexOf("\n");
  return `[earlier output trimmed]\n${nl >= 0 ? cut.slice(nl + 1) : cut}`;
}

type Input =
  | { type: "tap"; x: number; y: number }
  | { type: "swipe"; x1: number; y1: number; x2: number; y2: number; ms: number }
  | { type: "text"; text: string }
  | { type: "key"; key: DeviceKey };

const frac = (v: unknown): v is number => typeof v === "number" && v >= 0 && v <= 1;

/** A tap, swipe, typed text or key from the mirror page, checked; null when malformed. */
export function parseInput(raw: unknown): Input | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.type === "tap" && frac(r.x) && frac(r.y)) return { type: "tap", x: r.x, y: r.y };
  if (r.type === "swipe" && frac(r.x1) && frac(r.y1) && frac(r.x2) && frac(r.y2)) {
    const ms = typeof r.ms === "number" && r.ms > 0 ? Math.min(r.ms, 3000) : 250;
    return { type: "swipe", x1: r.x1, y1: r.y1, x2: r.x2, y2: r.y2, ms };
  }
  if (r.type === "text" && typeof r.text === "string" && r.text && r.text.length <= TEXT_MAX_CHARS)
    return { type: "text", text: r.text };
  if (r.type === "key" && (r.key === "enter" || r.key === "backspace"))
    return { type: "key", key: r.key };
  return null;
}

/** Elements worth a box: a labelled or sized part of the screen, not the whole screen. */
export function pickable(elements: readonly DeviceElement[]): DeviceElement[] {
  return elements.filter((e) => e.w * e.h < 0.9 && e.w > 0.005 && e.h > 0.005);
}

export function createMirrorServer(opts: MirrorOptions): MirrorServer {
  const log = opts.log ?? (() => {});
  const streams = new Set<http.ServerResponse>();
  const sockets = new Set<net.Socket>();
  let note = opts.note ?? null;
  let driver: DeviceDriver | null = null;
  let frame: Buffer | null = null;
  let seq = 0;
  let elements: DeviceElement[] = [];
  let elementsAt = 0;
  let elementsStale = true;
  let fastUntil = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let capturing = false;
  let closed = false;
  let status = opts.mode === "device" ? "Looking for a running simulator or emulator…" : "";
  let terminal: TerminalState | null = null;
  const port = (): number => (server.address() as AddressInfo | null)?.port ?? 0;

  const send = (event: string, data: unknown): void => {
    const frameText = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of streams) res.write(frameText);
  };
  const deviceInfo = () =>
    driver
      ? {
          name: driver.device.name,
          platform: driver.device.platform,
          canInput: driver.canInput,
          canInspect: driver.canInspect,
        }
      : null;
  const setStatus = (text: string): void => {
    if (text === status) return;
    status = text;
    send("status", { status, note, device: deviceInfo() });
  };

  const schedule = (ms: number): void => {
    if (closed || timer) return;
    timer = setTimeout(() => {
      timer = null;
      void capture();
    }, ms);
    timer.unref?.();
  };

  // Screenshots only while a page watches; quick after a change, then calm.
  async function capture(): Promise<void> {
    if (closed || capturing || streams.size === 0 || opts.mode !== "device") return;
    capturing = true;
    let wait = Date.now() < fastUntil ? FAST_FRAME_MS : SLOW_FRAME_MS;
    try {
      if (!driver) {
        driver = (await opts.connect?.().catch(() => null)) ?? null;
        if (!driver) {
          setStatus("No simulator or emulator is running yet.");
          wait = CONNECT_RETRY_MS;
          return;
        }
        log("live preview mirror connected", { device: driver.device.name });
        setStatus("");
        send("status", { status, note, device: deviceInfo() });
      }
      const shot = await driver.screenshot();
      const type = imageType(shot);
      if (type && (!frame || !shot.equals(frame))) {
        frame = shot;
        seq++;
        elementsStale = true;
        send("frame", { seq });
      }
      if (driver.canInspect && elementsStale && Date.now() - elementsAt >= ELEMENTS_MIN_MS) {
        elementsAt = Date.now();
        elementsStale = false;
        elements = pickable(await driver.elements().catch(() => elements));
        send("elements", elements);
      }
      setStatus("");
    } catch (err) {
      // The simulator shut down or the emulator went away: look again.
      log("live preview mirror lost the device", { message: String(err) });
      driver = null;
      setStatus("The simulator or emulator stopped answering. Looking for it again…");
      wait = CONNECT_RETRY_MS;
    } finally {
      capturing = false;
      if (streams.size > 0) schedule(wait);
    }
  }

  const poke = (): void => {
    fastUntil = Date.now() + FAST_FOR_MS;
    elementsStale = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    schedule(0);
  };

  async function applyInput(input: Input): Promise<void> {
    const d = driver;
    if (!d) throw new Error("No simulator or emulator is connected.");
    if (input.type === "tap") await d.tap(input.x, input.y);
    else if (input.type === "swipe")
      await d.swipe(input.x1, input.y1, input.x2, input.y2, input.ms);
    else if (input.type === "text") await d.type(input.text);
    else await d.key(input.key);
    poke();
  }

  const hostOk = (host: string | undefined): boolean =>
    host === `127.0.0.1:${port()}` || host === `localhost:${port()}`;
  // The proxy hands the page's origin on as ours; anything else is another site.
  const originOk = (origin: string | undefined): boolean =>
    origin === undefined ||
    origin === `http://127.0.0.1:${port()}` ||
    origin === `http://localhost:${port()}`;

  const server = http.createServer((req, res) => {
    if (!hostOk(req.headers.host)) {
      res.writeHead(403, { "content-type": "text/plain" }).end("forbidden host");
      return;
    }
    const route = (req.url ?? "/").split("?")[0];
    if (req.method === "GET" && route === "/") {
      res
        .writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" })
        .end(opts.mode === "device" ? devicePage(opts.title) : terminalPage(opts.title));
      return;
    }
    if (req.method === "GET" && route === "/__mirror/events") {
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-store",
        connection: "keep-alive",
      });
      res.write("retry: 1000\n\n");
      streams.add(res);
      res.write(
        `event: status\ndata: ${JSON.stringify({ status, note, device: deviceInfo() })}\n\n`,
      );
      if (frame) res.write(`event: frame\ndata: ${JSON.stringify({ seq })}\n\n`);
      if (elements.length) res.write(`event: elements\ndata: ${JSON.stringify(elements)}\n\n`);
      if (terminal) res.write(`event: terminal\ndata: ${JSON.stringify(terminalView())}\n\n`);
      req.on("close", () => {
        streams.delete(res);
        if (streams.size === 0 && timer) {
          clearTimeout(timer);
          timer = null;
        }
      });
      poke();
      return;
    }
    if (req.method === "GET" && route === "/__mirror/frame") {
      const type = frame ? imageType(frame) : null;
      if (!frame || !type) {
        res.writeHead(404, { "content-type": "text/plain", "cache-control": "no-store" }).end();
        return;
      }
      res.writeHead(200, { "content-type": type, "cache-control": "no-store" }).end(frame);
      return;
    }
    if (req.method === "POST" && route === "/__mirror/input") {
      if (!originOk(req.headers.origin)) {
        res.writeHead(403, { "content-type": "text/plain" }).end("forbidden origin");
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      req.on("data", (c: Buffer) => {
        if (res.headersSent) return;
        size += c.length;
        if (size > INPUT_MAX_BYTES) {
          res.writeHead(413, { "content-type": "text/plain", connection: "close" }).end();
          return;
        }
        chunks.push(c);
      });
      req.on("end", () => {
        if (res.headersSent) return;
        let input: Input | null;
        try {
          input = parseInput(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch {
          input = null;
        }
        if (!input) {
          res.writeHead(400, { "content-type": "text/plain" }).end("bad input");
          return;
        }
        applyInput(input).then(
          () => res.writeHead(204).end(),
          (err: unknown) =>
            res
              .writeHead(409, { "content-type": "text/plain" })
              .end(err instanceof Error ? err.message : String(err)),
        );
      });
      return;
    }
    res.writeHead(404, { "content-type": "text/plain" }).end("not found");
  });
  server.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
  });

  const terminalView = () =>
    terminal
      ? {
          command: terminal.command,
          html: ansiToHtml(terminal.output),
          running: terminal.running,
          exitCode: terminal.exitCode,
        }
      : null;

  return {
    listen: (p) =>
      new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(p, "127.0.0.1", () => {
          server.off("error", reject);
          resolve(port());
        });
      }),
    close: () =>
      new Promise((resolve) => {
        closed = true;
        if (timer) clearTimeout(timer);
        timer = null;
        for (const res of streams) res.end();
        streams.clear();
        for (const s of sockets) s.destroy();
        server.close(() => resolve());
      }),
    poke,
    setNote: (text) => {
      note = text;
      send("status", { status, note, device: deviceInfo() });
    },
    setTerminal: (state) => {
      terminal = { ...state, output: capOutput(state.output) };
      send("terminal", terminalView());
    },
    watching: () => streams.size,
  };
}

const PAGE_CSS = `html,body{margin:0;height:100%;background:#16171c;color:#dfe5eb;font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
.note{position:fixed;left:0;right:0;top:0;padding:8px 14px;background:#2a2b2f;color:#dfe5eb;font-size:13px;z-index:2}
.note:empty{display:none}`;

function devicePage(title: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title>
<style>${PAGE_CSS}
main{height:100%;display:grid;place-items:center;padding:16px;box-sizing:border-box}
.screen{position:relative;height:calc(100vh - 32px);max-width:calc(100vw - 32px);touch-action:none;user-select:none;-webkit-user-select:none}
.screen img{display:block;height:100%;max-width:100%;object-fit:contain;border-radius:28px;box-shadow:0 0 0 1px #3a3d44;-webkit-user-drag:none}
.screen.empty img{display:none}
.boxes{position:absolute;inset:0}
.boxes>*{position:absolute;display:block;color:transparent;font-size:0;line-height:0;overflow:hidden}
.status{position:absolute;inset:0;display:grid;place-items:center;text-align:center;padding:24px;color:#9da5af}
.status:empty{display:none}
.screen:not(.empty) .status{display:none}
</style></head><body><div class="note" role="status"></div><main><div class="screen empty"><img alt="The device's screen"><div class="boxes"></div><p class="status"></p></div></main>
<script>(function(){
var screen=document.querySelector(".screen"),img=screen.querySelector("img"),boxes=screen.querySelector(".boxes"),statusEl=screen.querySelector(".status"),noteEl=document.querySelector(".note");
var canInput=false;
function post(body){fetch("/__mirror/input",{method:"POST",headers:{"content-type":"text/plain"},body:JSON.stringify(body)}).catch(function(){})}
var es=new EventSource("/__mirror/events");
es.addEventListener("frame",function(e){var d=JSON.parse(e.data);var next=new Image();next.onload=function(){img.src=next.src;screen.classList.remove("empty")};next.src="/__mirror/frame?seq="+d.seq});
es.addEventListener("status",function(e){var d=JSON.parse(e.data);statusEl.textContent=d.status||"";var parts=[];if(d.note)parts.push(d.note);if(d.device&&!d.device.canInput)parts.push("View only: taps and typing don't reach "+d.device.name+".");noteEl.textContent=parts.join(" ");canInput=!!(d.device&&d.device.canInput)});
es.addEventListener("elements",function(e){var list=JSON.parse(e.data);boxes.textContent="";list.forEach(function(el){var tag="ax-"+(String(el.role||"element").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"element");var b=document.createElement(tag);b.textContent=el.label||"";if(el.label){b.setAttribute("aria-label",el.label);b.title=el.label}b.setAttribute("data-native-role",el.role||"");b.style.left=(el.x*100)+"%";b.style.top=(el.y*100)+"%";b.style.width=(el.w*100)+"%";b.style.height=(el.h*100)+"%";boxes.appendChild(b)})});
function at(e){var r=img.getBoundingClientRect();return{x:Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),y:Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))}}
var down=null;
screen.addEventListener("pointerdown",function(e){if(!canInput||document.documentElement.classList.contains("gg-live-picking"))return;down={p:at(e),t:Date.now()};screen.setPointerCapture(e.pointerId)});
screen.addEventListener("pointerup",function(e){if(!down)return;var p=at(e),d=down;down=null;var dx=p.x-d.p.x,dy=p.y-d.p.y;if(Math.sqrt(dx*dx+dy*dy)<0.015)post({type:"tap",x:d.p.x,y:d.p.y});else post({type:"swipe",x1:d.p.x,y1:d.p.y,x2:p.x,y2:p.y,ms:Math.max(80,Date.now()-d.t)})});
var typed="",flush=null;
document.addEventListener("keydown",function(e){if(!canInput||e.metaKey||e.ctrlKey||e.altKey)return;if(e.key==="Enter"||e.key==="Backspace"){if(typed){post({type:"text",text:typed});typed=""}post({type:"key",key:e.key.toLowerCase()});e.preventDefault();return}if(e.key.length!==1)return;typed+=e.key;e.preventDefault();clearTimeout(flush);flush=setTimeout(function(){if(typed)post({type:"text",text:typed});typed=""},150)});
})();</script></body></html>`;
}

function terminalPage(title: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title>
<style>${PAGE_CSS}
header{position:sticky;top:0;display:flex;gap:12px;align-items:baseline;padding:10px 16px;background:#1e1f23;border-bottom:1px solid #34363a;font:13px/1.3 ui-monospace,SFMono-Regular,Menlo,monospace}
header code{flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
header span{color:#9da5af;white-space:nowrap}
header span[data-failed]{color:#ff7d70}
pre{margin:0;padding:14px 16px;font:13px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
</style></head><body><header><code></code><span role="status"></span></header><pre></pre>
<script>(function(){
var cmd=document.querySelector("header code"),state=document.querySelector("header span"),out=document.querySelector("pre");
var es=new EventSource("/__mirror/events");
es.addEventListener("terminal",function(e){var d=JSON.parse(e.data);if(!d)return;var atEnd=innerHeight+scrollY>=document.body.scrollHeight-4;cmd.textContent="$ "+d.command;out.innerHTML=d.html;if(d.running){state.textContent="Running…";state.removeAttribute("data-failed")}else{state.textContent="Exited "+d.exitCode;if(d.exitCode)state.setAttribute("data-failed","");else state.removeAttribute("data-failed")}if(atEnd)scrollTo(0,document.body.scrollHeight)});
})();</script></body></html>`;
}
