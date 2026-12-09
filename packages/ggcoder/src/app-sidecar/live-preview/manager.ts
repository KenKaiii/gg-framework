// Live preview, per window: the page proxy in front of the project's dev server
// and the frame server for the chat, with one agent session per browser tab.
import fs from "node:fs";
import type http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { SessionContext, SseClient } from "../session-types.js";
import { detectDevUrl, type DetectOptions } from "./dev-url.js";
import { createFrameServer, type FrameServer, type FrameTab } from "./frame-server.js";
import {
  createPreviewProxy,
  defaultDownPage,
  type PageReport,
  type PreviewProxy,
} from "./proxy.js";
import {
  createDriver,
  detectTools,
  listDevices,
  type Device,
  type DeviceDriver,
  type DeviceTools,
} from "./devices.js";
import { createMirrorServer, type MirrorServer } from "./mirror.js";
import {
  createFlutterRefresh,
  createHmrOrReload,
  createNoRefresh,
  createRebuild,
  createRerun,
  HMR_GRACE_MS,
  type RefreshController,
  type RefreshState,
  type Spawner,
} from "./refresh.js";
import { watchProject, type ProjectWatcher } from "./watcher.js";
import type { LivePreviewActivity, LivePreviewStatus } from "@kenkaiiii/gg-protocol";
export type { LivePreviewStatus };

export interface LivePreviewManagerDeps {
  /** Create (and register) a session in `cwd` that the app never shows as a window. */
  createSession: (cwd: string) => Promise<SessionContext>;
  closeSession: (id: string) => Promise<void>;
  usage: (provider: "anthropic" | "moonshot") => Promise<unknown>;
  /** The built overlay; null when this build doesn't have it. */
  assetsDir: string | null;
  /** Finds servers the user started in the project, and checks what answers (servers.ts). */
  scan?: DetectOptions["scan"];
  probe?: DetectOptions["probe"];
  log?: (message: string, fields?: Record<string, string>) => void;
  /** A window's preview started or stopped (by the user or by the agent). */
  onChange?: (windowId: string, status: LivePreviewStatus) => void;
  /** How long a tab's session outlives its last connection (a reload reconnects well within it). */
  tabIdleMs?: number;
  /** Whether the dev server still accepts connections; a quick TCP connect by default. */
  isUp?: (target: URL) => Promise<boolean>;
  /** How long edits stay quiet before they count as one change. */
  settleMs?: number;
  /** How long after a change to check the dev server still answers. */
  downCheckMs?: number;
  /** Simulator and emulator tools (devices.ts by default). */
  devices?: {
    detect: () => Promise<DeviceTools>;
    list: (tools: DeviceTools) => Promise<Device[]>;
    driver: (device: Device, tools: DeviceTools) => DeviceDriver;
  };
  /** Runs rebuild and re-run commands (a shell by default). */
  spawn?: Spawner;
}

interface Tab {
  dropped: boolean;
  session: SessionContext;
  recorder: SseClient;
  replay: string[];
  streams: number;
  idle: ReturnType<typeof setTimeout> | null;
  usedAt: number;
}

interface Preview {
  windowId: string;
  /** The window's own session, told about page errors while it works. */
  window: SessionContext;
  cwd: string;
  target: URL;
  /** The project folders served directly, when no dev server runs. */
  roots: string[] | null;
  /** A phone, native or command-line app: how it's shown and refreshed. */
  mode: AppMode | null;
  /** Its device screen or terminal output page (what the proxy shows). */
  mirror: MirrorServer | null;
  watcher: ProjectWatcher | null;
  refresh: RefreshController | null;
  activity?: LivePreviewActivity;
  /** The dev server was found down after a change (reported once until it's back). */
  down: boolean;
  downCheck: ReturnType<typeof setTimeout> | null;
  /** The last page error told to the agent, and when: the same one isn't repeated. */
  lastReport: { text: string; at: number } | null;
  /** Made at start, so the first tab doesn't wait and a failure shows when starting. */
  spare: SessionContext | null;
  tabs: Map<string, Promise<Tab>>;
  /** The tabs whose session is up, by tab id. */
  ready: Map<string, Tab>;
  /** Every session this preview made, settled or not. */
  sessionIds: Set<string>;
  proxy: PreviewProxy;
  frame: FrameServer;
  proxyPort: number;
}

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const ASSET_DIRS = [
  // Single-file desktop sidecar: resources live beside app-sidecar.mjs.
  path.resolve(MODULE_DIR, "live-preview"),
  // Running from the repo (tauri dev): gg-app's own build output.
  path.resolve(MODULE_DIR, "../../../../../gg-app/dist-live-preview"),
];

/** Where the built overlay is, or null when it was never built. */
export function findLivePreviewAssets(candidates: readonly string[] = ASSET_DIRS): string | null {
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "page.js")) && fs.existsSync(path.join(dir, "frame.html")))
      return dir;
  }
  return null;
}

// Enough to rebuild a long chat after a reload, without growing forever.
const REPLAY_LIMIT = 5000;
// Each tab is a whole agent session: past this, the oldest idle tab's chat closes.
const MAX_TABS = 8;
const TAB_IDLE_MS = 10 * 60_000;

/** A user-typed dev server address as a URL, or an error to show. */
export function parseDevUrl(raw: string): URL | { error: string } {
  const text = raw.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return { error: `"${text}" isn't a web address.` };
  }
  if (url.protocol === "https:") return { error: httpsError(url.href) };
  if (url.protocol !== "http:") return { error: `"${text}" isn't a web address.` };
  if (url.hostname === "0.0.0.0" || url.hostname === "[::1]") url.hostname = "localhost";
  return url;
}

const httpsError = (url: string): string =>
  `Your dev server runs on https (${url}). Live preview supports http dev servers only for now.`;

const linkFor = (port: number, target: URL): string =>
  `http://localhost:${port}${target.pathname}${target.search}`;

/** Listen on the port this project used before, so its address (and storage) stays the same. */
async function listenNear(listen: (p: number) => Promise<number>, port: number | undefined) {
  if (port) {
    try {
      return await listen(port);
    } catch {
      /* taken by something else now: any free port */
    }
  }
  return listen(0);
}

/** Whether something accepts connections at the dev server's address. */
export function tcpAnswers(target: URL, timeoutMs = 800): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect(Number(target.port || 80), target.hostname);
    const done = (up: boolean) => {
      socket.destroy();
      resolve(up);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

/**
 * The folders to serve, inside the project, in lookup order; or why not.
 * Paths may be relative to the project.
 */
export function resolveServeDirs(
  cwd: string,
  serve: readonly string[],
): string[] | { error: string } {
  const out: string[] = [];
  const base = path.resolve(cwd);
  for (const raw of serve) {
    const dir = path.resolve(base, raw.trim() || ".");
    const rel = path.relative(base, dir);
    if (rel.startsWith("..") || path.isAbsolute(rel))
      return { error: `"${raw}" is outside the project; serve folders inside it.` };
    let isDir: boolean;
    try {
      isDir = fs.statSync(dir).isDirectory();
    } catch {
      isDir = false;
    }
    if (!isDir) return { error: `"${raw}" isn't a folder in the project.` };
    if (!out.includes(dir)) out.push(dir);
  }
  if (out.length === 0) return { error: "Name at least one folder to serve." };
  return out;
}

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((x, i) => x === b[i]);

// The same page error again within this long isn't news.
const REPORT_REPEAT_MS = 30_000;

/**
 * A phone, native or command-line app: show the simulator or emulator
 * (`device`), run `rebuild` after changes (native apps), or re-run `run` and
 * show its output (command-line apps).
 */
export interface AppMode {
  device?: boolean;
  rebuild?: string;
  run?: string;
}

export const COMMAND_MAX_CHARS = 2000;

/** The app mode a start asks for, null for none, or why it can't be. */
export function appModeOf(opts: LivePreviewStartOptions): AppMode | null | { error: string } {
  const rebuild = opts.rebuild?.trim();
  const run = opts.run?.trim();
  if (!opts.device && !rebuild && !run) return null;
  if (run && (opts.device || rebuild))
    return { error: "Pass `run` on its own: a command-line app has no device or rebuild." };
  if ((rebuild?.length ?? 0) > COMMAND_MAX_CHARS || (run?.length ?? 0) > COMMAND_MAX_CHARS)
    return { error: "That command is too long." };
  return {
    ...(opts.device ? { device: true } : {}),
    ...(rebuild ? { rebuild } : {}),
    ...(run ? { run } : {}),
  };
}

const sameMode = (a: AppMode | null, b: AppMode | null): boolean =>
  Boolean(a && b && a.device === b.device && a.rebuild === b.rebuild && a.run === b.run);

const IDB_NOTE =
  "View only: install idb (brew install facebook/fb/idb-companion, then pip install fb-idb) to tap, type and pick elements on the iOS Simulator.";

/** What's missing to show a phone app, said plainly; null when the tools are there. */
export function missingToolsNote(tools: DeviceTools, platform = process.platform): string | null {
  const missing: string[] = [];
  if (platform === "darwin" && !tools.simctl)
    missing.push("Xcode isn't installed, so there's no iOS Simulator.");
  if (!tools.adb) missing.push("Android's adb isn't installed, so there's no Android emulator.");
  if (platform !== "darwin" && !tools.adb) missing.push("The iOS Simulator needs a Mac.");
  return missing.length > 0 ? missing.join(" ") : null;
}

async function isFlutterProject(cwd: string): Promise<boolean> {
  const text = await fs.promises.readFile(path.join(cwd, "pubspec.yaml"), "utf8").catch(() => "");
  return /^flutter\s*:/m.test(text);
}

export interface LivePreviewStartOptions {
  url?: string;
  /** Serve these project folders directly instead of a dev server. */
  serve?: string[];
  /** Show the running iOS Simulator or Android emulator. */
  device?: boolean;
  /** Rebuilds (and relaunches) a native app; run after each change. */
  rebuild?: string;
  /** A command-line app: run now and after each change, its output shown. */
  run?: string;
  /**
   * True from the window's own preview panel: no spare session is made (the
   * browser chat makes its sessions when a tab opens), and starts that follow
   * (the agent's) open nothing in the browser. False from the browser path.
   */
  inApp?: boolean;
}

export interface LivePreviewManager {
  start: (window: SessionContext, opts?: LivePreviewStartOptions) => Promise<LivePreviewStatus>;
  stop: (windowId: string) => Promise<LivePreviewStatus>;
  status: (windowId: string) => LivePreviewStatus;
  /** The status, plus whether the dev server still answers while the preview runs. */
  check: (windowId: string) => Promise<LivePreviewStatus>;
  /** A session went away: stop the preview it owned or was. */
  onSessionClosed: (id: string) => Promise<void>;
  isPreviewSession: (id: string) => boolean;
  stopAll: () => Promise<void>;
}

export function createLivePreviewManager(deps: LivePreviewManagerDeps): LivePreviewManager {
  const log = deps.log ?? (() => {});
  const previews = new Map<string, Preview>();
  const starting = new Map<string, Promise<LivePreviewStatus>>();
  // Per project for the app's lifetime: reopening keeps the same address.
  const ports = new Map<string, { proxy: number; frame: number }>();
  // Windows showing their preview in the app's panel.
  const inAppWindows = new Set<string>();
  const isUp = deps.isUp ?? ((target: URL) => tcpAnswers(target));
  // Per project for the app's lifetime: a later plain start shows the same app the same way.
  const modes = new Map<string, AppMode>();
  const deviceDeps = deps.devices ?? {
    detect: () => detectTools(),
    list: (tools: DeviceTools) => listDevices(tools),
    driver: (device: Device, tools: DeviceTools) => createDriver(device, tools),
  };
  let tools: Promise<DeviceTools> | null = null;

  const statusOf = (p: Preview | undefined, windowId = p?.windowId): LivePreviewStatus => {
    const base: LivePreviewStatus = p
      ? {
          running: true,
          url: linkFor(p.proxyPort, p.target),
          target: p.target.href,
          ...(p.activity ? { activity: p.activity } : {}),
        }
      : { running: false, url: null, target: null };
    return windowId && inAppWindows.has(windowId) ? { ...base, inApp: true } : base;
  };

  const tabIdleMs = deps.tabIdleMs ?? TAB_IDLE_MS;
  const current = (p: Preview): boolean => previews.get(p.windowId) === p;

  function setActivity(p: Preview, activity: Omit<LivePreviewActivity, "at">): void {
    if (!current(p)) return;
    p.activity = { ...activity, at: Date.now() };
    deps.onChange?.(p.windowId, statusOf(p));
  }

  /** Tell this preview's agents that are mid-run (never wakes an idle one). */
  function notifyWorking(p: Preview, text: string): void {
    const contexts = [p.window, ...[...p.ready.values()].map((t) => t.session)];
    for (const ctx of contexts) {
      if (!ctx.isBusy()) continue;
      try {
        ctx.session.notifyPreview(text);
      } catch {
        // A session going away mid-call has nothing to be told.
      }
    }
  }

  function onReport(p: Preview, report: PageReport): void {
    if (!current(p)) return;
    const where = report.page ? ` at ${report.page}` : "";
    const what = report.kind === "overlay" ? "shows a build error" : "threw an error";
    const text = `Live preview: the page${where} ${what}: "${report.message}"`;
    setActivity(p, { state: "failed", message: report.message });
    const last = p.lastReport;
    if (last && last.text === text && Date.now() - last.at < REPORT_REPEAT_MS) return;
    p.lastReport = { text, at: Date.now() };
    notifyWorking(p, text);
  }

  /** After a change, a dev server that stopped answering is worth saying once. */
  function checkStillUp(p: Preview): void {
    if (p.roots || p.mode || p.downCheck) return;
    p.downCheck = setTimeout(
      () => {
        p.downCheck = null;
        if (!current(p)) return;
        void isUp(p.target)
          .catch(() => false)
          .then((up) => {
            if (!current(p)) return;
            if (up) {
              p.down = false;
              return;
            }
            if (p.down) return;
            p.down = true;
            const message = `The dev server at ${p.target.origin} stopped answering.`;
            setActivity(p, { state: "failed", message });
            notifyWorking(p, `Live preview: ${message}`);
          });
      },
      deps.downCheckMs ?? HMR_GRACE_MS + 500,
    );
    p.downCheck.unref?.();
  }

  /** A rebuild, re-run or hot reload moved on: show it, and tell working agents about failures. */
  function onRefreshState(p: Preview, state: RefreshState, message?: string): void {
    setActivity(p, { state, ...(message ? { message } : {}) });
    if (state !== "rebuilding") p.mirror?.poke();
    if (state !== "failed") return;
    const what = p.mode?.run
      ? `\`${p.mode.run}\` failed`
      : p.mode?.rebuild
        ? "The rebuild failed"
        : "It didn't update";
    notifyWorking(p, `Live preview: ${what}: ${message ?? ""}`);
  }

  /** Tell the background `flutter run` to hot reload; why it couldn't, or null. */
  async function flutterReload(p: Preview): Promise<string | null> {
    const proc = p.window.session
      .listBackgroundProcesses()
      .find((b) => b.exitCode === null && /\bflutter\b[^\n]*\brun\b/.test(b.command));
    if (!proc)
      return "No `flutter run` is running in the background, so the change wasn't hot reloaded.";
    const result = await p.window.session.sendBackgroundInput(proc.id, "r");
    return result.startsWith("Sent input") ? null : result;
  }

  const isWriting = (p: Preview): boolean =>
    [p.window, ...[...p.ready.values()].map((t) => t.session)].some((ctx) =>
      ctx.session.isWritingFiles(),
    );

  async function refreshFor(p: Preview, proxy: PreviewProxy): Promise<RefreshController> {
    const mode = p.mode;
    if (!mode) {
      return createHmrOrReload({
        hmr: proxy.hmr,
        reload: proxy.reload,
        onReloaded: () => setActivity(p, { state: "reloaded" }),
      });
    }
    const onState = (state: RefreshState, message?: string) => {
      if (current(p)) onRefreshState(p, state, message);
    };
    const command = {
      cwd: p.cwd,
      isWriting: () => isWriting(p),
      onState,
      onFresh: () => p.mirror?.poke(),
      ...(deps.spawn ? { spawn: deps.spawn } : {}),
    };
    if (mode.run) {
      return createRerun({
        ...command,
        command: mode.run,
        onTerminal: (t) => p.mirror?.setTerminal(t),
      });
    }
    if (mode.rebuild) {
      return createRebuild({
        ...command,
        command: mode.rebuild,
        // A native desktop app keeps its own window: the panel shows the build.
        ...(mode.device ? {} : { onTerminal: (t) => p.mirror?.setTerminal(t) }),
      });
    }
    if (await isFlutterProject(p.cwd)) {
      return createFlutterRefresh({ hotReload: () => flutterReload(p), onState });
    }
    // Expo and React Native: Metro's Fast Refresh updates the app itself.
    return createNoRefresh();
  }

  /** The simulator or emulator to mirror, saying what's missing when there's none. */
  async function connectDevice(mirror: MirrorServer): Promise<DeviceDriver | null> {
    tools ??= deviceDeps.detect().catch(() => ({ simctl: false, idb: null, adb: null }));
    const found = await tools;
    const list = await deviceDeps.list(found).catch(() => [] as Device[]);
    if (list.length === 0) {
      mirror.setNote(missingToolsNote(found));
      return null;
    }
    const driver = deviceDeps.driver(list[0]!, found);
    mirror.setNote(driver.device.platform === "ios" && !driver.canInput ? IDB_NOTE : null);
    return driver;
  }

  function onProjectChange(p: Preview, files: string[], since: number): void {
    if (!current(p)) return;
    p.refresh?.onChange(files, since);
    checkStillUp(p);
  }

  function dropTab(p: Preview, id: string, tab: Tab): void {
    if (tab.dropped) return;
    tab.dropped = true;
    if (p.ready.get(id) === tab) {
      p.ready.delete(id);
      p.tabs.delete(id);
    }
    p.sessionIds.delete(tab.session.id);
    if (tab.idle) clearTimeout(tab.idle);
    tab.session.clients.delete(tab.recorder);
    void deps.closeSession(tab.session.id).catch(() => {});
    log("live preview tab closed", { window: p.windowId, session: tab.session.id });
  }

  // Closed tabs never come back (a new tab gets a new id): close their sessions once idle.
  function armIdle(p: Preview, id: string, tab: Tab): void {
    if (tab.idle) clearTimeout(tab.idle);
    tab.idle = setTimeout(() => {
      tab.idle = null;
      if (!current(p) || tab.streams > 0) return;
      if (tab.session.isBusy()) armIdle(p, id, tab);
      else dropTab(p, id, tab);
    }, tabIdleMs);
    tab.idle.unref?.();
  }

  async function makeTab(p: Preview, id: string): Promise<Tab> {
    let session = p.spare;
    p.spare = null;
    if (!session) {
      session = await deps.createSession(p.cwd);
      p.sessionIds.add(session.id);
    }
    if (!current(p)) {
      p.sessionIds.delete(session.id);
      await deps.closeSession(session.id).catch(() => {});
      throw new Error("live preview stopped");
    }
    // Record what the session broadcasts, so a reloaded page rebuilds its chat.
    const replay: string[] = [];
    const recorder: SseClient = {
      id: -1,
      res: {
        write: (frame: string) => {
          replay.push(frame);
          if (replay.length > REPLAY_LIMIT) replay.splice(0, replay.length - REPLAY_LIMIT);
          return true;
        },
        end: () => {},
      } as unknown as http.ServerResponse,
    };
    session.clients.add(recorder);
    const tab: Tab = {
      dropped: false,
      session,
      recorder,
      replay,
      streams: 0,
      idle: null,
      usedAt: Date.now(),
    };
    p.ready.set(id, tab);
    armIdle(p, id, tab);
    log("live preview tab opened", { window: p.windowId, session: session.id });
    return tab;
  }

  async function tabFor(
    p: Preview,
    id: string,
  ): Promise<FrameTab | { status: number; error: string }> {
    if (!current(p)) {
      return { status: 503, error: "Live preview has stopped. Start it again from GG Coder." };
    }
    let pending = p.tabs.get(id);
    // No await until the new tab is in the map: a tab's parallel first requests share it.
    if (!pending) {
      if (p.tabs.size >= MAX_TABS) {
        const idle = [...p.ready]
          .filter(([, t]) => t.streams === 0 && !t.session.isBusy())
          .sort((a, b) => a[1].usedAt - b[1].usedAt)[0];
        if (!idle) {
          return {
            status: 429,
            error: "Too many tabs have this preview open. Close one, then reload this page.",
          };
        }
        dropTab(p, idle[0], idle[1]);
      }
      pending = makeTab(p, id);
      p.tabs.set(id, pending);
      pending.catch(() => {
        if (p.tabs.get(id) === pending) p.tabs.delete(id);
      });
    }
    const tab = await pending;
    if (!current(p)) {
      return { status: 503, error: "Live preview has stopped. Start it again from GG Coder." };
    }
    tab.usedAt = Date.now();
    return {
      session: tab.session,
      replay: tab.replay,
      watch: () => {
        tab.streams++;
        if (tab.idle) clearTimeout(tab.idle);
        tab.idle = null;
        let open = true;
        return () => {
          if (!open) return;
          open = false;
          tab.streams--;
          tab.usedAt = Date.now();
          if (tab.streams === 0 && p.ready.get(id) === tab) armIdle(p, id, tab);
        };
      },
    };
  }

  async function teardown(p: Preview): Promise<void> {
    previews.delete(p.windowId);
    p.watcher?.close();
    p.refresh?.close();
    await p.mirror?.close();
    if (p.downCheck) clearTimeout(p.downCheck);
    p.downCheck = null;
    const tabs = await Promise.all([...p.tabs.values()].map((t) => t.catch(() => null)));
    p.tabs.clear();
    p.ready.clear();
    for (const tab of tabs) {
      if (!tab) continue;
      if (tab.idle) clearTimeout(tab.idle);
      tab.session.clients.delete(tab.recorder);
    }
    await Promise.all([p.proxy.close(), p.frame.close()]);
    const ids = [...p.sessionIds];
    p.sessionIds.clear();
    p.spare = null;
    await Promise.all(ids.map((id) => deps.closeSession(id).catch(() => {})));
    log("live preview stopped", { window: p.windowId });
    deps.onChange?.(p.windowId, statusOf(undefined, p.windowId));
  }

  async function launch(
    window: SessionContext,
    source: { target: URL } | { roots: string[] } | { mode: AppMode },
  ): Promise<LivePreviewStatus> {
    const roots = "roots" in source ? source.roots : null;
    const mode = "mode" in source ? source.mode : null;
    // Serving folders, the preview is its own server: the real address is known once it listens.
    let target = "target" in source ? source.target : new URL("http://localhost/");
    const assetsDir = deps.assetsDir;
    if (!assetsDir) {
      return {
        ...statusOf(undefined, window.id),
        error: "Live preview isn't included in this build.",
      };
    }
    // The panel needs no chat session: the browser makes one when a tab opens.
    const session = inAppWindows.has(window.id) ? null : await deps.createSession(window.cwd);
    const remembered = ports.get(window.cwd);
    let proxyPort = 0;
    let preview: Preview | null = null;
    const frame = createFrameServer({
      assetsDir,
      tab: (id) =>
        preview
          ? tabFor(preview, id)
          : Promise.resolve({ status: 503, error: "Live preview is still starting." }),
      config: () => ({
        devUrl: target.href,
        proxyOrigins: proxyPort
          ? [`http://localhost:${proxyPort}`, `http://127.0.0.1:${proxyPort}`]
          : [],
      }),
      usage: deps.usage,
    });
    let proxy: PreviewProxy | null = null;
    let mirror: MirrorServer | null = null;
    try {
      if (mode) {
        const made: MirrorServer = createMirrorServer(
          mode.device
            ? { mode: "device", title: "Device", connect: () => connectDevice(made), log }
            : { mode: "terminal", title: mode.run ?? mode.rebuild ?? "", log },
        );
        mirror = made;
        target = new URL(`http://127.0.0.1:${await made.listen(0)}/`);
      }
      const framePort = await listenNear(frame.listen, remembered?.frame);
      const inject = `<script defer src="http://127.0.0.1:${framePort}/page.js"></script>`;
      proxy = createPreviewProxy({
        target,
        inject,
        downPage: (t) => defaultDownPage(t, inject),
        ...(roots ? { roots } : {}),
        onReport: (report) => {
          if (preview) onReport(preview, report);
        },
      });
      proxyPort = await listenNear(proxy.listen, remembered?.proxy);
      ports.set(window.cwd, { proxy: proxyPort, frame: framePort });
      if (roots) target = new URL(`http://localhost:${proxyPort}/`);
    } catch (err) {
      await Promise.all([proxy?.close(), frame.close(), mirror?.close()]);
      if (session) await deps.closeSession(session.id).catch(() => {});
      throw err;
    }
    const shown: Preview = {
      windowId: window.id,
      window,
      cwd: window.cwd,
      target,
      roots,
      mode,
      mirror,
      watcher: null,
      refresh: null,
      down: false,
      downCheck: null,
      lastReport: null,
      spare: session,
      tabs: new Map(),
      ready: new Map(),
      sessionIds: new Set(session ? [session.id] : []),
      proxy,
      frame,
      proxyPort,
    };
    preview = shown;
    previews.set(window.id, shown);
    const refresh = await refreshFor(shown, proxy);
    if (!current(shown)) {
      refresh.close();
      return statusOf(undefined, window.id);
    }
    shown.refresh = refresh;
    shown.watcher = watchProject(
      [window.cwd, ...(roots ?? [])],
      (files, since) => onProjectChange(shown, files, since),
      { log, ...(deps.settleMs !== undefined ? { settleMs: deps.settleMs } : {}) },
    );
    log("live preview started", {
      window: window.id,
      session: session?.id ?? "none",
      target: target.href,
      port: String(proxyPort),
    });
    deps.onChange?.(window.id, statusOf(shown));
    return statusOf(shown);
  }

  async function startOnce(
    window: SessionContext,
    opts: LivePreviewStartOptions,
  ): Promise<LivePreviewStatus> {
    if (opts.inApp === true) inAppWindows.add(window.id);
    else if (opts.inApp === false) inAppWindows.delete(window.id);
    const asked = appModeOf(opts);
    if (asked && "error" in asked)
      return { ...statusOf(previews.get(window.id), window.id), error: asked.error };
    const explicit = Boolean(opts.url?.trim() || opts.serve?.length);
    if (asked) modes.set(window.cwd, asked);
    else if (explicit) modes.delete(window.cwd);
    const mode = asked ?? (explicit ? null : (modes.get(window.cwd) ?? null));
    if (mode) {
      const running = previews.get(window.id);
      if (running && sameMode(running.mode, mode)) return statusOf(running);
      if (running) await teardown(running);
      return launch(window, { mode });
    }
    if (opts.serve && opts.serve.length > 0) {
      const dirs = resolveServeDirs(window.cwd, opts.serve);
      const running = previews.get(window.id);
      if (!Array.isArray(dirs)) return { ...statusOf(running, window.id), error: dirs.error };
      if (running?.roots && sameList(running.roots, dirs)) return statusOf(running);
      if (running) await teardown(running);
      return launch(window, { roots: dirs });
    }
    let target: URL;
    if (opts.url !== undefined && opts.url.trim()) {
      const parsed = parseDevUrl(opts.url);
      if (!(parsed instanceof URL))
        return { ...statusOf(previews.get(window.id), window.id), error: parsed.error };
      target = parsed;
    } else {
      const found = await detectDevUrl(window.session.listBackgroundProcesses(), undefined, {
        cwd: window.cwd,
        scan: deps.scan,
        probe: deps.probe,
      });
      const current = previews.get(window.id);
      if (found.kind === "https")
        return { ...statusOf(current, window.id), error: httpsError(found.url) };
      if (found.kind === "none") {
        if (current) return statusOf(current);
        return {
          ...statusOf(undefined, window.id),
          needsUrl: true,
          error: "No web app is running for this project.",
        };
      }
      target = new URL(found.url);
    }
    // The preview's own address would proxy to itself forever.
    const own = ports.get(window.cwd)?.proxy;
    if (
      own &&
      Number(target.port) === own &&
      ["localhost", "127.0.0.1"].includes(target.hostname)
    ) {
      const running = previews.get(window.id);
      if (running) return statusOf(running);
      return { ...statusOf(undefined, window.id), error: "That's the live preview's own address." };
    }
    const current = previews.get(window.id);
    if (current) {
      if (!current.roots && current.target.origin === target.origin) return statusOf(current);
      await teardown(current);
    }
    return launch(window, { target });
  }

  return {
    start: (window, opts = {}) => {
      // A double click, or the agent and the user at once: one preview.
      const pending = starting.get(window.id);
      if (pending) return pending;
      const run = startOnce(window, opts).finally(() => starting.delete(window.id));
      starting.set(window.id, run);
      return run;
    },
    stop: async (windowId) => {
      await starting.get(windowId)?.catch(() => {});
      const p = previews.get(windowId);
      if (p) await teardown(p);
      return statusOf(undefined, windowId);
    },
    status: (windowId) => statusOf(previews.get(windowId), windowId),
    check: async (windowId) => {
      const p = previews.get(windowId);
      const status = statusOf(p, windowId);
      return p ? { ...status, up: await isUp(p.target).catch(() => false) } : status;
    },
    onSessionClosed: async (id) => {
      inAppWindows.delete(id);
      for (const p of [...previews.values()]) {
        if (p.windowId === id) {
          await teardown(p);
          continue;
        }
        if (!p.sessionIds.has(id)) continue;
        // One tab's session went away: only that tab starts over.
        if (p.spare?.id === id) p.spare = null;
        for (const [key, tab] of [...p.ready]) {
          if (tab.session.id === id) dropTab(p, key, tab);
        }
        p.sessionIds.delete(id);
      }
    },
    isPreviewSession: (id) => [...previews.values()].some((p) => p.sessionIds.has(id)),
    stopAll: async () => {
      await Promise.all([...previews.values()].map((p) => teardown(p).catch(() => {})));
    },
  };
}
