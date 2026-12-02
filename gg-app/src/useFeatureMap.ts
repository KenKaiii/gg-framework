import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  getFeatureMap,
  markFeatureMapAction,
  subscribe,
  type FeatureMapAction,
  type FeatureMapFeature,
  type FeatureMapSnapshot,
} from "./agent";
import { kindVerb, parseFeatureMapSnapshot } from "./feature-map";
import { filePathsIn, isWriteTool } from "./preview-pages";
import { followOtherWindows } from "./useAppPreview";

export interface FeatureMap {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  /** The width the user chose for the panel, per project; null for the default. */
  width: number | null;
  setWidth: (width: number) => void;
  snapshot: FeatureMapSnapshot | null;
  error: string | null;
  /** GG is writing the project's feature list. */
  building: boolean;
  /** What GG is doing while it builds, newest last. */
  buildLog: string[];
  /** Boxes GG is working on right now. */
  working: ReadonlySet<string>;
  /** The map was just built: its boxes land one after another. */
  fresh: boolean;
  /** Boxes a live re-check just changed. */
  changed: ReadonlySet<string>;
  /** The last snapshot came from a live re-check, not the first read. */
  live: boolean;
  build: () => void;
  /** Send one of a box's actions (or "explain") to the window's agent. */
  run: (feature: FeatureMapFeature, action: FeatureMapAction | "explain") => boolean;
  reload: () => void;
}

const LOG_LINES = 5;
const FRESH_MS = 1600;
const CHANGED_MS = 1400;
const openKey = (cwd: string): string => `gg-feature-map-open:${cwd}`;
const widthKey = (cwd: string): string => `gg-feature-map-width:${cwd}`;

function readKey(key: string): string | null {
  try {
    return localStorage.getItem(key);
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

const norm = (p: string): string => p.replace(/\\/g, "/").replace(/\/+$/, "");
/** A path the agent wrote, relative to the project. */
export function relativeTo(cwd: string, file: string): string {
  const rel = norm(file);
  const root = norm(cwd);
  return (
    root && rel.toLowerCase().startsWith(`${root.toLowerCase()}/`)
      ? rel.slice(root.length + 1)
      : rel
  ).replace(/^\.\//, "");
}

/** The boxes that own these files. */
export function featuresForFiles(
  features: readonly FeatureMapFeature[],
  files: readonly string[],
): string[] {
  return features.filter((f) => files.some((p) => f.paths.includes(p))).map((f) => f.id);
}

/** Which boxes changed what they show between two snapshots. */
function changedIds(a: FeatureMapSnapshot | null, b: FeatureMapSnapshot): string[] {
  if (!a) return [];
  const before = new Map(a.features.map((f) => [f.id, JSON.stringify(f.actions.map((x) => x.id))]));
  return b.features
    .filter(
      (f) => before.has(f.id) && before.get(f.id) !== JSON.stringify(f.actions.map((x) => x.id)),
    )
    .map((f) => f.id);
}

/**
 * This window's Feature map: whether the panel is open and how wide, the snapshot (kept live by
 * the sidecar's `feature_map` events), and which boxes GG is working on, straight from tool events.
 */
export function useFeatureMap({
  enabled,
  cwd,
  running,
  onSend,
}: {
  enabled: boolean;
  cwd: string | null;
  /** The window's agent is working. */
  running: boolean;
  /** Sends a request through the window's own session; false when it couldn't. */
  onSend: (prompt: string, label: string) => boolean;
}): FeatureMap {
  const project = cwd ?? "";
  const [open, setOpenState] = useState(false);
  const [width, setWidthState] = useState<number | null>(null);
  const [snapshot, setSnapshot] = useState<FeatureMapSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  const [buildLog, setBuildLog] = useState<string[]>([]);
  const [writing, setWriting] = useState<Record<string, string[]>>({});
  const [acting, setActing] = useState<string[]>([]);
  const [fresh, setFresh] = useState(false);
  const [changed, setChanged] = useState<ReadonlySet<string>>(new Set());
  const [live, setLive] = useState(false);
  const snapshotRef = useRef(snapshot);
  const buildingRef = useRef(building);
  useLayoutEffect(() => {
    snapshotRef.current = snapshot;
    buildingRef.current = building;
  }, [snapshot, building]);

  // A new project: its own open state, width and map.
  useEffect(() => {
    if (!enabled || !project) return;
    setOpenState(readKey(openKey(project)) === "1");
    const w = Number(readKey(widthKey(project)));
    setWidthState(Number.isFinite(w) && w > 0 ? w : null);
    setSnapshot(null);
    setError(null);
    setBuilding(false);
    setBuildLog([]);
    setWriting({});
    setActing([]);
    setLive(false);
  }, [enabled, project]);

  const setOpen = useCallback(
    (next: boolean) => {
      setOpenState(next);
      if (project) remember(openKey(project), next ? "1" : "0");
    },
    [project],
  );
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

  const reload = useCallback(() => {
    getFeatureMap()
      .then((s) => {
        setSnapshot(s);
        setError(null);
        setLive(false);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  // Reading the map also starts the sidecar keeping it current.
  useEffect(() => {
    if (enabled && open && project) reload();
  }, [enabled, open, project, reload]);

  // Live re-checks, and the agent's tool calls: which boxes it's in, and what it does while building.
  useEffect(() => {
    if (!enabled || !project) return;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const off = subscribe((e) => {
      if (e.type === "feature_map") {
        const next = parseFeatureMapSnapshot(e.data);
        if (!next) return;
        const ids = changedIds(snapshotRef.current, next);
        setSnapshot(next);
        setError(null);
        setLive(true);
        if (ids.length) {
          setChanged(new Set(ids));
          const t = setTimeout(() => {
            timers.delete(t);
            setChanged(new Set());
          }, CHANGED_MS);
          timers.add(t);
        }
        return;
      }
      const d = (e.data ?? {}) as Record<string, unknown>;
      const id = String(d.toolCallId ?? "");
      if (e.type === "tool_call_start") {
        const name = String(d.name ?? "");
        const files = filePathsIn(d.args).map((f) => relativeTo(project, f));
        if (buildingRef.current) {
          const command = (d.args as { command?: unknown } | undefined)?.command;
          const line =
            name === "bash" && typeof command === "string" && command.trim()
              ? `$ ${command.trim().split("\n")[0]}`
              : isWriteTool(name) && files.some((f) => f.endsWith(".gg-feature-map.json"))
                ? "Writing the map"
                : files[0]
                  ? `Reading ${files[0]}`
                  : null;
          if (line) setBuildLog((log) => [...log, line].slice(-LOG_LINES));
        }
        if (!isWriteTool(name)) return;
        const ids = featuresForFiles(snapshotRef.current?.features ?? [], files);
        if (ids.length) setWriting((w) => ({ ...w, [id]: ids }));
        return;
      }
      if (e.type === "tool_call_end") {
        setWriting((w) => {
          if (!(id in w)) return w;
          const { [id]: _gone, ...rest } = w;
          return rest;
        });
      }
    });
    return () => {
      off();
      for (const t of timers) clearTimeout(t);
    };
  }, [enabled, project]);

  // A run that ends finishes the build and any action in flight.
  const wasRunning = useRef(running);
  useEffect(() => {
    const ended = wasRunning.current && !running;
    wasRunning.current = running;
    if (!ended) return;
    setActing([]);
    setWriting({});
    if (!buildingRef.current) return;
    setBuilding(false);
    setBuildLog([]);
    setFresh(true);
    reload();
    const t = setTimeout(() => setFresh(false), FRESH_MS);
    return () => clearTimeout(t);
  }, [running, reload]);

  const build = useCallback(() => {
    const prompt = snapshotRef.current?.buildPrompt;
    if (!prompt) return;
    const update = snapshotRef.current?.state === "ready";
    if (!onSend(prompt, update ? "Update the feature map" : "Build the feature map")) return;
    setBuildLog([]);
    setBuilding(true);
  }, [onSend]);

  const run = useCallback(
    (feature: FeatureMapFeature, action: FeatureMapAction | "explain"): boolean => {
      if (action === "explain") return onSend(feature.explain, `Explain how ${feature.name} works`);
      if (!onSend(action.ask, `${kindVerb(action)}: ${action.subject}`)) return false;
      void markFeatureMapAction(feature.id, action.id);
      setActing((ids) => (ids.includes(feature.id) ? ids : [...ids, feature.id]));
      return true;
    },
    [onSend],
  );

  const working = new Set([...acting, ...Object.values(writing).flat()]);
  return {
    open,
    setOpen,
    toggle,
    width,
    setWidth,
    snapshot,
    error,
    building,
    buildLog,
    working,
    fresh,
    changed,
    live,
    build,
    run,
    reload,
  };
}
