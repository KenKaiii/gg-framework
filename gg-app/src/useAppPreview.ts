import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  getLivePreviewPages,
  getLivePreviewStatus,
  startLivePreview,
  stopLivePreview,
  subscribe,
  type LivePreviewPage,
  type LivePreviewStatus,
  type PreviewStack,
} from "./agent";
import { filePathsIn, isWriteTool, pagesForFile } from "./preview-pages";

/**
 * What the panel shows. `live`: the page. `starting`: GG is starting the dev
 * server. `off`: nothing runs yet. `stopped`: the dev server stopped
 * answering. `none`: the project has no web app. `error`: it can't be shown
 * (an https dev server, say).
 */
export type PreviewPhase = "loading" | "live" | "starting" | "off" | "stopped" | "none" | "error";

export type PageMark = "editing" | "updated";

export interface AppPreview {
  open: boolean;
  /** Counts the times the user opened the panel (a restored panel doesn't count). */
  opens: number;
  setOpen: (open: boolean) => void;
  /** Close the panel for now; the project still opens with it next time. */
  hide: () => void;
  toggle: () => void;
  /** The width the user chose for the panel, per project; null for the default. */
  width: number | null;
  setWidth: (width: number) => void;
  phase: PreviewPhase;
  status: LivePreviewStatus | null;
  pages: LivePreviewPage[];
  devCommand: string | null;
  /** How the project shows its UI; null until its pages are read. */
  stack: PreviewStack | null;
  appDir: string;
  error: string | null;
  /** What GG runs while starting the dev server, newest last. */
  startLog: string[];
  /** Pages whose file the agent is writing, or just wrote, by route. */
  marks: Readonly<Record<string, PageMark>>;
  /** Counts up each time a page's file finishes changing, by route. */
  updates: Readonly<Record<string, number>>;
  /** Ask the window's GG to start the dev server (Start and Restart). */
  start: () => void;
  /** Stop showing the app and hide the panel; the dev server keeps running. Opening it again reconnects. */
  disconnect: () => void;
}

export const UPDATED_MS = 4000;
const CHECK_MS = 4000;
const DETECT_MS = 6000;
const LOG_LINES = 5;

const widthKey = (cwd: string): string => `gg-preview-width:${cwd}`;
const openKey = (cwd: string): string => `gg-preview-open:${cwd}`;

function readNumber(key: string): number | null {
  try {
    const n = Number(localStorage.getItem(key));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

function remember(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Unavailable storage: the choice lasts for this window only.
  }
}

/** Another window on the same project opening or closing its panel; returns the unsubscribe. */
export function followOtherWindows(
  enabled: boolean,
  project: string,
  keyFor: (cwd: string) => string,
  setOpen: (open: boolean) => void,
): (() => void) | undefined {
  if (!enabled || !project) return;
  const key = keyFor(project);
  const onStorage = (e: StorageEvent) => {
    if (e.key === key && e.newValue !== null) setOpen(e.newValue === "1");
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}

const isStatus = (v: unknown): v is LivePreviewStatus =>
  typeof v === "object" && v !== null && typeof (v as LivePreviewStatus).running === "boolean";

/**
 * This window's in-app preview: whether the panel is open and how wide, the
 * project's pages, what the dev server is doing, and which pages the agent is
 * changing. Polls only while the panel is open.
 */
export function useAppPreview({
  enabled,
  cwd,
  running,
  session = null,
  onStartDevServer,
}: {
  enabled: boolean;
  cwd: string | null;
  /** The window's agent is working. */
  running: boolean;
  /** The conversation the window shows: switching it ends its session's preview. */
  session?: string | null;
  /** Sends the start-dev-server prompt through the window's own session. */
  onStartDevServer: (stack: PreviewStack | null) => void;
}): AppPreview {
  const project = cwd ?? "";
  const [open, setOpenState] = useState(false);
  const [opens, setOpens] = useState(0);
  const [width, setWidthState] = useState<number | null>(null);
  const [status, setStatus] = useState<LivePreviewStatus | null>(null);
  const [phase, setPhase] = useState<PreviewPhase>("loading");
  const [pages, setPages] = useState<LivePreviewPage[]>([]);
  const [devCommand, setDevCommand] = useState<string | null>(null);
  const [stack, setStack] = useState<PreviewStack | null>(null);
  const stackRef = useRef<PreviewStack | null>(null);
  const [appDir, setAppDir] = useState("");
  const [hasWebApp, setHasWebApp] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [startLog, setStartLog] = useState<string[]>([]);
  const [marks, setMarks] = useState<Record<string, PageMark>>({});
  const [updates, setUpdates] = useState<Record<string, number>>({});
  // Read by event handlers and async answers, which must see the latest values.
  const phaseRef = useRef(phase);
  const pagesRef = useRef(pages);
  const hasWebAppRef = useRef(hasWebApp);
  useLayoutEffect(() => {
    phaseRef.current = phase;
    pagesRef.current = pages;
    hasWebAppRef.current = hasWebApp;
  }, [phase, pages, hasWebApp]);

  // A new project: its own width, open state, pages and status.
  useEffect(() => {
    if (!enabled || !project) return;
    setWidthState(readNumber(widthKey(project)));
    let wasOpen = false;
    try {
      wasOpen = localStorage.getItem(openKey(project)) === "1";
    } catch {
      /* closed by default */
    }
    setOpenState(wasOpen);
    setPages([]);
    setMarks({});
    setUpdates({});
    setError(null);
    setStartLog([]);
    setPhase("loading");
  }, [enabled, project]);

  const setOpen = useCallback(
    (next: boolean) => {
      if (next) setOpens((n) => n + 1);
      setOpenState(next);
      if (project) remember(openKey(project), next ? "1" : "0");
    },
    [project],
  );
  const hide = useCallback(() => setOpenState(false), []);
  const toggle = useCallback(() => setOpen(!open), [open, setOpen]);
  useEffect(() => followOtherWindows(enabled, project, openKey, setOpenState), [enabled, project]);
  const setWidth = useCallback(
    (next: number) => {
      const w = Math.round(next);
      setWidthState(w);
      if (project) remember(widthKey(project), String(w));
    },
    [project],
  );

  // What a start or status answer means for the panel.
  const apply = useCallback((s: LivePreviewStatus) => {
    setStatus(s);
    if (s.running) {
      setError(null);
      setStartLog([]);
      setPhase(s.up === false ? "stopped" : "live");
      return;
    }
    if (s.error && !s.needsUrl) {
      setError(s.error);
      setPhase("error");
      return;
    }
    // Still waiting on GG: a "not found yet" changes nothing.
    if (phaseRef.current === "starting") return;
    setPhase(hasWebAppRef.current ? "off" : "none");
  }, []);

  // The Live key needs the status with the panel closed too; the agent's starts arrive as events.
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    getLivePreviewStatus()
      .then((s) => {
        if (!live) return;
        setStatus(s);
        if (s.running) setPhase("live");
      })
      .catch(() => {});
    const off = subscribe((e) => {
      if (e.type === "live_preview" && isStatus(e.data)) apply(e.data);
    });
    return () => {
      live = false;
      off();
    };
  }, [enabled, project, apply]);

  const loadPages = useCallback(async () => {
    const result = await getLivePreviewPages();
    setPages(result.pages);
    setDevCommand(result.devCommand);
    stackRef.current = result.stack ?? null;
    setStack(stackRef.current);
    setAppDir(result.appDir);
    setHasWebApp(result.hasWebApp);
    hasWebAppRef.current = result.hasWebApp;
    return result;
  }, []);

  // The stack, before the panel opens: the Tools panel's start key says it too.
  useEffect(() => {
    if (enabled) void loadPages().catch(() => {});
  }, [enabled, project, loadPages]);

  // Opening: the pages, then the dev server if one runs (marking the window as showing it here).
  useEffect(() => {
    if (!enabled || !open) return;
    let live = true;
    void (async () => {
      try {
        await loadPages();
        const s = await startLivePreview(undefined, { inApp: true });
        if (live) apply(s);
      } catch (e) {
        if (!live) return;
        setError(e instanceof Error ? e.message : String(e));
        setPhase("error");
      }
    })();
    return () => {
      live = false;
    };
  }, [enabled, open, project, loadPages, apply]);

  // While open: is the dev server still up, or (not running yet) has one started?
  const runningPreview = status?.running ?? false;
  useEffect(() => {
    if (!enabled || !open) return;
    const watching = runningPreview || phase === "off" || phase === "starting";
    if (!watching) return;
    const id = setInterval(
      () => {
        const ask = runningPreview
          ? getLivePreviewStatus()
          : startLivePreview(undefined, { inApp: true });
        ask.then(apply).catch(() => {});
      },
      runningPreview ? CHECK_MS : DETECT_MS,
    );
    return () => clearInterval(id);
  }, [enabled, open, runningPreview, phase, apply]);

  // Starting ends when the agent's run does: if nothing came up, say so.
  const sawRun = useRef(false);
  useEffect(() => {
    if (phase !== "starting") {
      sawRun.current = false;
      return;
    }
    if (running) {
      sawRun.current = true;
      return;
    }
    if (!sawRun.current) return;
    sawRun.current = false;
    startLivePreview(undefined, { inApp: true })
      .then((s) => {
        if (s.running) {
          apply(s);
          return;
        }
        setStatus(s);
        setError(s.error ?? "It didn't start. The chat says why.");
        setPhase("off");
      })
      .catch(() => setPhase("off"));
  }, [phase, running, apply]);

  // A switch closes the old conversation's preview with its session: open this
  // one's at once instead of showing "isn't running" until the next check.
  const shownSession = useRef(session);
  useEffect(() => {
    const was = shownSession.current;
    shownSession.current = session;
    if (!enabled || !open || session === null || was === session) return;
    startLivePreview(undefined, { inApp: true })
      .then(apply)
      .catch(() => {});
  }, [session, enabled, open, apply]);

  // Pages are listed where the running server serves them (a plain site may
  // serve one of its folders), so a new dev server lists them again.
  const servedAt = status?.running ? status.target : null;
  useEffect(() => {
    if (servedAt && enabled && open) void loadPages().catch(() => {});
  }, [servedAt, enabled, open, loadPages]);

  // A run that ends while open may have added pages.
  const wasRunning = useRef(running);
  useEffect(() => {
    const ended = wasRunning.current && !running;
    wasRunning.current = running;
    if (ended && enabled && open) void loadPages().catch(() => {});
  }, [running, enabled, open, loadPages]);

  // The agent's file writes, matched to pages; and while starting, the commands it runs.
  useEffect(() => {
    if (!enabled) return;
    const pending = new Map<string, string[]>();
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const off = subscribe((e) => {
      const d = (e.data ?? {}) as Record<string, unknown>;
      if (e.type === "tool_call_start") {
        const name = String(d.name ?? "");
        if (phaseRef.current === "starting" && name === "bash") {
          const command = (d.args as { command?: unknown } | undefined)?.command;
          if (typeof command === "string" && command.trim())
            setStartLog((log) => [...log, `$ ${command.trim().split("\n")[0]}`].slice(-LOG_LINES));
        }
        if (!isWriteTool(name) || !project) return;
        const routes = filePathsIn(d.args).flatMap((f) =>
          pagesForFile(pagesRef.current, f, project).map((p) => p.route),
        );
        if (routes.length === 0) return;
        pending.set(String(d.toolCallId ?? ""), routes);
        setMarks((m) => ({ ...m, ...Object.fromEntries(routes.map((r) => [r, "editing"])) }));
        return;
      }
      if (e.type === "tool_call_end") {
        const id = String(d.toolCallId ?? "");
        const routes = pending.get(id);
        if (!routes) return;
        pending.delete(id);
        if (d.isError) {
          setMarks((m) =>
            Object.fromEntries(Object.entries(m).filter(([r]) => !routes.includes(r))),
          );
          return;
        }
        setMarks((m) => ({ ...m, ...Object.fromEntries(routes.map((r) => [r, "updated"])) }));
        setUpdates((u) => ({
          ...u,
          ...Object.fromEntries(routes.map((r) => [r, (u[r] ?? 0) + 1])),
        }));
        const t = setTimeout(() => {
          timers.delete(t);
          setMarks((m) =>
            Object.fromEntries(
              Object.entries(m).filter(([r, v]) => !(routes.includes(r) && v === "updated")),
            ),
          );
        }, UPDATED_MS);
        timers.add(t);
      }
    });
    return () => {
      off();
      for (const t of timers) clearTimeout(t);
    };
  }, [enabled, project]);

  const start = useCallback(() => {
    setError(null);
    setStartLog([]);
    sawRun.current = false;
    phaseRef.current = "starting";
    setPhase("starting");
    onStartDevServer(stackRef.current);
  }, [onStartDevServer]);

  const disconnect = useCallback(() => {
    setOpen(false);
    stopLivePreview()
      .then(apply)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [setOpen, apply]);

  return {
    open,
    opens,
    setOpen,
    hide,
    toggle,
    width,
    setWidth,
    phase,
    status,
    pages,
    devCommand,
    stack,
    appDir,
    error,
    startLog,
    marks,
    updates,
    start,
    disconnect,
  };
}
