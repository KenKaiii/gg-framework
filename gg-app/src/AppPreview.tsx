import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./Icon";
import type { IconName } from "./icons";
import { createPortal } from "react-dom";
import type { PreviewNotes } from "./preview-notes";
import {
  parseEmbedMessage,
  previewUrl,
  type Placement,
  type AppToPage,
  type PickedElement,
} from "../live-preview/protocol";
import { openUrl, type LivePreviewActivity, type LivePreviewPage } from "./agent";
import {
  clampZoom,
  devUrlFor,
  fitScale,
  groupPages,
  pageForUrl,
  routeOf,
  stepZoom,
  thumbSize,
  VIEWPORTS,
  ZOOM_MAX,
  ZOOM_MIN,
  type Viewport,
} from "./preview-pages";
import type { AppPreview as Preview } from "./useAppPreview";
import "./AppPreview.css";
import "./SidePanel.css";
import { previewStart } from "./preview-start";

export interface PickedOnPage {
  placement?: Placement;
  element: PickedElement;
  url: string;
  page: LivePreviewPage | null;
}

// Frames run the user's app: scripts, forms and its own storage, never navigating GG Coder's window.
const FRAME_SANDBOX = "allow-scripts allow-same-origin allow-forms allow-modals allow-downloads";
const THUMB_SANDBOX = "allow-scripts allow-same-origin";
const SHORT_BELOW = 600;
// A thumbnail that never fires load (a hung route) doesn't hold up the rest.
const THUMB_WAIT_MS = 8000;
/** How long a resize must be still before the page gets one clean repaint. */
const FRAME_SETTLE_MS = 160;
/** How long "Updated" stays up after GG reloads the page. */
const UPDATED_MS = 1800;

/**
 * What the preview just did on its own: updated, rebuilding, or why it
 * couldn't. "Updated" fades by itself; a failure stays until it's dismissed
 * or a later refresh replaces it.
 */
export function PreviewActivity({
  activity,
}: {
  activity: LivePreviewActivity | undefined;
}): React.ReactElement | null {
  const [hidden, setHidden] = useState<number | null>(null);
  const at = activity?.at ?? null;
  useEffect(() => {
    if (activity?.state !== "reloaded" || at === null) return;
    const t = window.setTimeout(() => setHidden(at), UPDATED_MS);
    return () => window.clearTimeout(t);
  }, [activity?.state, at]);
  if (!activity || hidden === at) return null;
  if (activity.state === "failed") {
    return (
      <div className="pv-activity" data-state="failed" role="alert">
        <div className="pv-act-head">
          <span className="pv-act-dot" aria-hidden="true" />
          <b>Didn't update cleanly</b>
          <button
            type="button"
            className="key key-sm key-icon"
            aria-label="Dismiss"
            title="Dismiss"
            onClick={() => setHidden(at)}
          >
            <Icon name="close" />
          </button>
        </div>
        {activity.message && <pre className="pv-act-msg">{activity.message}</pre>}
      </div>
    );
  }
  return (
    <div className="pv-activity" data-state={activity.state} role="status">
      <div className="pv-act-head">
        <span className="pv-act-dot" aria-hidden="true" />
        <span>{activity.state === "rebuilding" ? "Rebuilding…" : "Updated"}</span>
      </div>
    </div>
  );
}

/**
 * Paint the scaled page once more at its final scale. Rescaled on every frame
 * of a window resize, WebKit could leave a stale strip of the old raster across
 * it (a thin line through the page) until the scale changed again; a scale
 * change a hair off and back redraws it all.
 */
function repaintFrame(frame: HTMLIFrameElement | null): void {
  if (!frame) return;
  const exact = frame.style.transform;
  const s = /scale\(([\d.]+)\)/.exec(exact)?.[1];
  if (!s) return;
  const nudged = `scale(${Number(s) * 1.0005})`;
  frame.style.transform = nudged;
  // Two frames, so the nudged scale is painted before it's put back.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (frame.style.transform === nudged) frame.style.transform = exact;
    }),
  );
}

/** How long the strip must be still before the next thumbnail starts. */
const THUMB_SETTLE_MS = 220;
const SPLIT_STEP = 24;

const VIEWPORT_KEYS: ReadonlyArray<[Viewport, IconName, string]> = [
  ["desktop", "monitor", "Desktop width"],
  ["tablet", "tablet", "Tablet width"],
  ["phone", "phone", "Phone width"],
];

const originOf = (url: string | null | undefined): string | null => {
  try {
    return url ? new URL(url).origin : null;
  } catch {
    return null;
  }
};

/**
 * The window's preview panel: the open page on top, scaled to fit, and every
 * page as a live thumbnail underneath. Picking an element hands it to the
 * window's own message box; there's no chat here.
 */
export function AppPreview({
  preview,
  project,
  overlay,
  toolsHost = null,
  tabs = null,
  onClose,
  onCompare,
  onPick,
  notes,
}: {
  notes?: PreviewNotes;
  preview: Preview;
  /** The project's name, for the empty states. */
  project: string;
  /** Narrow window: the panel lies over the chat. */
  overlay: boolean;
  /**
   * The window's title row, when it runs across the window (sidebar hidden): the
   * page's tools go there, beside Live and Commit. Without it they get a row here.
   */
  toolsHost?: HTMLElement | null;
  /** The side panel's tab row, over everything else. */
  tabs?: React.ReactNode;
  onClose: () => void;
  onCompare?: () => void;
  onPick: (picked: PickedOnPage) => void;
}): React.ReactElement {
  const { phase, open } = preview;
  const headTarget: HeadTarget = toolsHost ? (open ? toolsHost : null) : "inline";
  const live = phase === "live" && Boolean(preview.status?.url);
  const [short, setShort] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() =>
      setShort(el.clientHeight > 0 && el.clientHeight < SHORT_BELOW),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Over the chat, Esc goes back to it (the Live key does too).
  useEffect(() => {
    if (!open || !overlay) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, overlay, onClose]);

  return (
    <section
      ref={sectionRef}
      className="pv"
      aria-label="App preview"
      data-short={short || undefined}
      data-tools-in-title={toolsHost ? "" : undefined}
    >
      {!overlay && <PreviewDivider />}
      {tabs}
      {live ? (
        <LiveView
          key={preview.status?.url ?? ""}
          preview={preview}
          short={short}
          toolsTarget={headTarget}
          compareKey={
            onCompare && (
              <button
                type="button"
                className="key key-sm key-icon"
                aria-label="Compare proofs"
                title="Compare proofs"
                onClick={onCompare}
              >
                <Icon name="diff" />
              </button>
            )
          }
          onPick={onPick}
          notes={notes}
        />
      ) : (
        <EmptyState preview={preview} project={project} onClose={onClose} onCompare={onCompare} />
      )}
    </section>
  );
}

/** Where the panel's head goes: a row of its own, the title row, or nowhere (panel closed). */
export type HeadTarget = "inline" | HTMLElement | null;

/**
 * The panel's tools row, under its tabs: a meta text on the left (the page's
 * address, the map's stamp), quiet tool keys on the right. With the title row
 * running across the window the tools move there instead.
 */
export function PaneHead({
  target,
  label = "Preview",
  meta,
  children,
}: {
  target: HeadTarget;
  label?: string;
  /** Short status on the row's left. */
  meta?: React.ReactNode;
  children?: React.ReactNode;
}): React.ReactElement | null {
  const metaNode = meta ? (
    <span className="sp-meta" data-tauri-drag-region>
      {meta}
    </span>
  ) : null;
  if (target === "inline")
    return (
      <div className="pv-bar sp-tools" data-tauri-drag-region>
        {metaNode}
        <div className="pv-tools" role="toolbar" aria-label={label} data-tauri-drag-region>
          {children}
        </div>
      </div>
    );
  return target
    ? createPortal(
        <div className="pv-tools" role="toolbar" aria-label={label} data-tauri-drag-region>
          {metaNode}
          {children}
        </div>,
        target,
      )
    : null;
}

/** Every "nothing to show" case names its cause and offers one next step. */
function EmptyState({
  preview,
  project,
  onClose,
  onCompare,
}: {
  onCompare?: () => void;
  preview: Preview;
  project: string;
  onClose: () => void;
}): React.ReactElement {
  const { phase, error, startLog } = preview;
  const restart = (
    <button type="button" className="key primary" onClick={preview.start}>
      Restart
    </button>
  );
  const close = (
    <button type="button" className="key" onClick={onClose}>
      Close the preview
    </button>
  );
  let title: string;
  // Only a reason the user can't see elsewhere: a failed start, an https dev server.
  let text: string | null = null;
  let extra: React.ReactNode = null;
  let actions: React.ReactNode = null;
  switch (phase) {
    case "loading":
    case "live":
      title = `Looking for ${project}'s dev server`;
      extra = <span className="pv-progress" aria-hidden="true" />;
      break;
    case "starting":
      title = `Starting ${project}`;
      extra = (
        <>
          <span className="pv-progress" aria-hidden="true" />
          <div className="pv-log" role="log" aria-live="polite" aria-label="What GG runs">
            {startLog.map((line, i) => (
              <code key={`${i}-${line}`}>{line}</code>
            ))}
          </div>
        </>
      );
      break;
    case "stopped":
      title = "The dev server stopped";
      actions = restart;
      break;
    case "none":
      title = `Nothing to preview in ${project}`;
      actions = close;
      break;
    case "error":
      title = "This app can't show here";
      text = error ?? "The preview didn't start.";
      actions = close;
      break;
    default: {
      const start = previewStart(preview.stack);
      title = `${project} isn't running`;
      text = start.note;
      actions = (
        <button type="button" className="key primary" onClick={preview.start}>
          {start.label}
        </button>
      );
    }
  }
  return (
    <div className="pv-stage pv-blank" role="region" aria-label="Preview" data-tauri-drag-region>
      <div className="pv-empty" key={phase} data-tauri-drag-region>
        <div className="pv-ghost" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <h3>{title}</h3>
        {text && <p>{text}</p>}
        {phase === "off" && error && (
          <p className="pv-note" role="alert">
            {error}
          </p>
        )}
        {extra}
        {(actions || onCompare) && (
          <div className="pv-acts">
            {actions}
            {onCompare && (
              <button type="button" className="key" onClick={onCompare}>
                Compare proofs
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function LiveView({
  preview,
  short,
  toolsTarget,
  compareKey,
  onPick,
  notes,
}: {
  notes?: PreviewNotes;
  preview: Preview;
  short: boolean;
  /** Where the tools go: a row of their own, the title row, or nowhere (panel closed). */
  toolsTarget: HeadTarget;
  compareKey?: React.ReactNode;
  onPick: (picked: PickedOnPage) => void;
}): React.ReactElement {
  const { pages, status, marks, updates } = preview;
  const base = status?.url ?? "";
  const origin = originOf(base);
  const [viewport, setViewport] = useState<Viewport>("desktop");
  const [strip, setStrip] = useState(true);
  const [picking, setPicking] = useState(false);
  // What the frame loads; `n` reloads it, even for the same route.
  const startRoute = useMemo(() => routeOf(base) || "/", [base]);
  const [nav, setNav] = useState<{ route: string; n: number }>({ route: startRoute, n: 0 });
  const [shownUrl, setShownUrl] = useState<string>(() => new URL(startRoute, base).href);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const size = VIEWPORTS[viewport];
  const current = pageForUrl(pages, shownUrl);

  const go = useCallback(
    (route: string) => {
      setNav((n) => ({ route, n: n.n + 1 }));
      if (origin) setShownUrl(new URL(route, origin).href);
    },
    [origin],
  );

  const post = useCallback(
    (msg: AppToPage) => {
      if (origin) frameRef.current?.contentWindow?.postMessage(msg, origin);
    },
    [origin],
  );

  useEffect(() => {
    if (preview.open || !picking) return;
    setPicking(false);
    post({ type: "gg-embed:picking", on: false });
  }, [preview.open, picking, post]);

  const togglePick = (): void => {
    const next = !picking;
    setPicking(next);
    post({ type: "gg-embed:picking", on: next });
    if (next) frameRef.current?.focus();
  };

  // Scaled to fit the stage (never above 100%) until the user zooms; then the stage scrolls.
  const stageRef = useRef<HTMLDivElement>(null);
  const fitRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0.5);
  const [zoom, setZoom] = useState<number | null>(null);
  const scale = zoom ?? fit;
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    let settle = 0;
    const measure = (): void => {
      setFit(fitScale({ width: el.clientWidth, height: el.clientHeight }, size));
      window.clearTimeout(settle);
      settle = window.setTimeout(() => repaintFrame(frameRef.current), FRAME_SETTLE_MS);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return () => window.clearTimeout(settle);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      ro.disconnect();
      window.clearTimeout(settle);
    };
  }, [size]);

  // Zooming keeps the point under the pointer (or the stage's middle) where it was.
  const scaleRef = useRef(scale);
  const anchor = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const zoomAt = useCallback((factor: number, clientX?: number, clientY?: number): void => {
    const stage = stageRef.current;
    const box = fitRef.current;
    if (!stage || !box) return;
    const s0 = scaleRef.current;
    const next = clampZoom(s0 * factor);
    if (Math.abs(next - s0) < 0.0005) return;
    const sr = stage.getBoundingClientRect();
    const br = box.getBoundingClientRect();
    const cx = clientX ?? sr.left + sr.width / 2;
    const cy = clientY ?? sr.top + sr.height / 2;
    anchor.current = {
      px: cx - sr.left,
      py: cy - sr.top,
      x: (cx - br.left) / s0,
      y: (cy - br.top) / s0,
    };
    setZoom(next);
  }, []);
  const zoomAtRef = useRef(zoomAt);
  useLayoutEffect(() => {
    zoomAtRef.current = zoomAt;
  }, [zoomAt]);
  useLayoutEffect(() => {
    scaleRef.current = scale;
    const a = anchor.current;
    const stage = stageRef.current;
    const box = fitRef.current;
    anchor.current = null;
    if (!a || !stage || !box) return;
    const sr = stage.getBoundingClientRect();
    const br = box.getBoundingClientRect();
    stage.scrollLeft += br.left + a.x * scale - (sr.left + a.px);
    stage.scrollTop += br.top + a.y * scale - (sr.top + a.py);
  }, [scale]);
  const zoomStep = (dir: 1 | -1): void =>
    zoomAt(stepZoom(scaleRef.current, dir) / scaleRef.current);
  const zoomStepRef = useRef(zoomStep);
  useLayoutEffect(() => {
    zoomStepRef.current = zoomStep;
  });

  // Pinch or ⌘/Ctrl+scroll over the stage zooms (the page itself forwards its own);
  // ⌘+, ⌘− and ⌘0 work while the panel has focus.
  useEffect(() => {
    const stage = stageRef.current;
    const panel = stage?.closest<HTMLElement>(".pv");
    if (!stage || !panel) return;
    const onWheel = (e: WheelEvent): void => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      zoomAtRef.current(Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
    };
    let gestureScale = 1;
    const onGesture = (e: Event): void => {
      e.preventDefault();
      const g = e as Event & { scale?: number; clientX?: number; clientY?: number };
      if (e.type === "gesturestart") {
        gestureScale = 1;
        return;
      }
      const s = typeof g.scale === "number" && g.scale > 0 ? g.scale : 1;
      zoomAtRef.current(s / gestureScale, g.clientX, g.clientY);
      gestureScale = s;
    };
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      if (e.key === "=" || e.key === "+") zoomStepRef.current(1);
      else if (e.key === "-") zoomStepRef.current(-1);
      else if (e.key === "0") setZoom(null);
      else return;
      e.preventDefault();
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    stage.addEventListener("gesturestart", onGesture, { passive: false });
    stage.addEventListener("gesturechange", onGesture, { passive: false });
    panel.addEventListener("keydown", onKey);
    return () => {
      stage.removeEventListener("wheel", onWheel);
      stage.removeEventListener("gesturestart", onGesture);
      stage.removeEventListener("gesturechange", onGesture);
      panel.removeEventListener("keydown", onKey);
    };
  }, []);
  const percent = Math.round(scale * 100);

  const visit = notes?.revisit;
  const viewed = useRef<typeof visit>(null);
  const noteView = notes?.view;
  const target = notes?.draft.find((m) => m.id === visit?.id)?.url;
  useEffect(() => {
    if (!noteView || !origin) return;
    const reveal = Boolean(visit && visit !== viewed.current);
    if (reveal && target && target !== shownUrl && previewUrl(target, [origin])) {
      go(target);
      return;
    }
    viewed.current = visit;
    post({ type: "gg-embed:marks", ...noteView(shownUrl, reveal) });
  }, [visit, noteView, origin, target, shownUrl, go, post]);

  // Messages from the framed page: only its own window, only from the proxy's origin.
  const pagesRef = useRef(pages);
  const onPickRef = useRef(onPick);
  useLayoutEffect(() => {
    pagesRef.current = pages;
    onPickRef.current = onPick;
  }, [pages, onPick]);
  useEffect(() => {
    const onMessage = (e: MessageEvent): void => {
      if (!origin || e.origin !== origin || e.source !== frameRef.current?.contentWindow) return;
      const msg = parseEmbedMessage(e.data);
      if (!msg || ("url" in msg && !previewUrl(msg.url, [origin]))) return;
      if (msg.type === "gg-embed:url") setShownUrl(msg.url);
      else if (msg.type === "gg-embed:checked") notes?.check(msg.checks, shownUrl);
      else if (msg.type === "gg-embed:picking") {
        if (!msg.on) setPicking(false);
      } else if (msg.type === "gg-embed:zoom") {
        // The page's own coordinates, unscaled: where they sit in the window now.
        const r = frameRef.current?.getBoundingClientRect();
        const s = scaleRef.current;
        if (r) zoomAtRef.current(msg.factor, r.left + msg.x * s, r.top + msg.y * s);
      } else {
        // Pick mode stays on: the page keeps picking until the key or Esc turns it off.
        if (!picking || !preview.open || (msg.placement && msg.url !== shownUrl)) return;
        onPickRef.current({
          ...(msg.placement ? { placement: msg.placement } : {}),
          element: msg.element,
          url: msg.url,
          page: pageForUrl(pagesRef.current, msg.url),
        });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [origin, notes, shownUrl, picking, preview.open]);

  // The open page's file changed: a soft ring says so as it hot-reloads.
  const currentUpdates = current ? (updates[current.route] ?? 0) : 0;
  const [flash, setFlash] = useState(0);
  const seen = useRef(currentUpdates);
  useEffect(() => {
    if (currentUpdates > seen.current) setFlash((f) => f + 1);
    seen.current = currentUpdates;
  }, [currentUpdates]);

  const route = routeOf(shownUrl);
  const tools = (
    <>
      <button
        type="button"
        className="key key-sm key-icon reload"
        aria-label="Reload page"
        title={`Reload ${route}`}
        onClick={() => go(route)}
      >
        <Icon name="reload" />
      </button>
      <div className="seg vp" role="group" aria-label="Page width">
        {VIEWPORT_KEYS.map(([key, icon, label]) => (
          <button
            key={key}
            type="button"
            className="key key-sm key-icon"
            aria-pressed={viewport === key}
            aria-label={label}
            title={label}
            onClick={() => {
              setViewport(key);
              setZoom(null);
            }}
          >
            <Icon name={icon} />
          </button>
        ))}
      </div>
      <div className="seg zoom" role="group" aria-label="Zoom">
        <button
          type="button"
          className="key key-sm key-icon"
          aria-label="Zoom out"
          title="Zoom out (⌘−)"
          disabled={scale <= ZOOM_MIN + 0.0005}
          onClick={() => zoomStep(-1)}
        >
          <Icon name="minus" />
        </button>
        <button
          type="button"
          className="key key-sm zoom-level"
          aria-label={
            zoom === null ? `Zoom ${percent}%, fitted` : `Zoom ${percent}%. Fit to the panel`
          }
          title="Fit to the panel (⌘0)"
          onClick={() => setZoom(null)}
        >
          {percent}%
        </button>
        <button
          type="button"
          className="key key-sm key-icon"
          aria-label="Zoom in"
          title="Zoom in (⌘+)"
          disabled={scale >= ZOOM_MAX - 0.0005}
          onClick={() => zoomStep(1)}
        >
          <Icon name="add" />
        </button>
      </div>
      <button
        type="button"
        className="key key-sm key-icon"
        aria-pressed={picking}
        aria-label="Pick an element"
        title="Click for a point or drag a region. Use arrows, Shift+arrows for a region, then Enter. Esc stops picking."
        onClick={togglePick}
      >
        <Icon name="cursor" />
      </button>
      {compareKey}
      {pages.length > 1 && (
        <button
          type="button"
          className="key key-sm key-icon strip-key"
          aria-expanded={strip}
          aria-controls="pv-strip"
          aria-label={strip ? "Hide the page strip" : "Show the page strip"}
          title="Page strip"
          onClick={() => setStrip((s) => !s)}
        >
          <Icon name="file" />
        </button>
      )}
      <button
        type="button"
        className="key key-sm key-icon open-web"
        aria-label="Open in browser"
        title="Open in browser"
        onClick={() => void openUrl(shownUrl)}
      >
        <Icon name="globe" />
      </button>
      <button
        type="button"
        className="key key-sm key-icon disconnect"
        aria-label="Disconnect the preview"
        title="Disconnect and hide the preview. Your dev server keeps running."
        onClick={preview.disconnect}
      >
        <Icon name="unlink" />
      </button>
    </>
  );
  return (
    <>
      <PaneHead
        target={toolsTarget}
        meta={devUrlFor(shownUrl, status?.target).replace(/^https?:\/\//, "")}
      >
        {tools}
      </PaneHead>
      <div className="pv-view">
        <div
          ref={stageRef}
          id="pv-stage"
          className="pv-stage"
          role="region"
          aria-label={`${current?.name ?? route} page`}
          data-pick={picking || undefined}
          data-zoomed={zoom !== null || undefined}
          // Its empty space moves the window, except once zoomed: then it scrolls,
          // and a press on its scrollbar must not start a window drag.
          data-tauri-drag-region={zoom === null || undefined}
        >
          <div
            ref={fitRef}
            className="pv-fit"
            style={{
              width: Math.round(size.width * scale),
              height: Math.round(size.height * scale),
            }}
          >
            <div className="pv-device">
              {/* Remounting only the ring replays it; the page itself stays loaded. */}
              {flash > 0 && <span className="pv-ring" key={flash} aria-hidden="true" />}
              <iframe
                ref={frameRef}
                key={nav.n}
                className="pv-frame"
                title={`${current?.name ?? route}, your app's page`}
                src={new URL(nav.route, base).href}
                sandbox={FRAME_SANDBOX}
                style={{ width: size.width, height: size.height, transform: `scale(${scale})` }}
                onLoad={() => {
                  post({ type: "gg-embed:hello" });
                  if (noteView)
                    post({
                      type: "gg-embed:marks",
                      ...noteView(shownUrl, Boolean(visit && target === shownUrl)),
                    });
                  if (picking) post({ type: "gg-embed:picking", on: true });
                }}
              />
            </div>
          </div>
        </div>
        <PreviewActivity activity={status?.activity} />
      </div>
      {/* One page needs no strip: it's already on show. */}
      {pages.length > 1 && (
        <PageStrip
          hidden={!strip}
          open={preview.open}
          pages={pages}
          base={base}
          selected={current?.route ?? null}
          size={size}
          short={short}
          marks={marks}
          updates={updates}
          onOpen={go}
        />
      )}
    </>
  );
}

/**
 * Thumbnail frames load one at a time, only once visible, and only while the
 * strip is still: each one boots the whole app on the thread that paints the
 * strip, so starting one mid-scroll made the scroll stutter.
 */
function useThumbQueue(
  routes: readonly string[],
  stripRef: React.RefObject<HTMLElement | null>,
  enabled: boolean,
) {
  const [started, setStarted] = useState<ReadonlySet<string>>(new Set());
  const mounted = useRef(new Set<string>());
  useEffect(() => {
    const strip = stripRef.current;
    const frames = mounted.current;
    if (!strip || !enabled) {
      frames.clear();
      setStarted(new Set());
      return;
    }
    const visible = new Set<string>();
    let active = true;
    let loading: string | undefined;
    let wait = 0;
    let settle = 0;
    const pump = () => {
      if (!active || settle) return;
      let changed = false;
      for (const route of frames) {
        if (visible.has(route)) continue;
        frames.delete(route);
        changed = true;
        if (loading === route) {
          window.clearTimeout(wait);
          loading = undefined;
        }
      }
      if (!loading) {
        loading = routes.find((r) => visible.has(r) && !frames.has(r));
        if (loading) {
          frames.add(loading);
          changed = true;
          wait = window.setTimeout(done, THUMB_WAIT_MS);
        }
      }
      if (changed) setStarted(new Set(frames));
    };
    function done(event?: Event) {
      if (event && (event.target as HTMLElement).dataset.route !== loading) return;
      window.clearTimeout(wait);
      loading = undefined;
      pump();
    }
    const onScroll = () => {
      window.clearTimeout(settle);
      settle = window.setTimeout(() => {
        settle = 0;
        pump();
      }, THUMB_SETTLE_MS);
    };
    strip.addEventListener("load", done, true);
    strip.addEventListener("scroll", onScroll, { passive: true });
    let io: IntersectionObserver | undefined;
    if (typeof IntersectionObserver === "undefined") {
      for (const r of routes) visible.add(r);
      pump();
    } else {
      io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            const route = (e.target as HTMLElement).dataset.route!;
            if (e.isIntersecting) visible.add(route);
            else visible.delete(route);
          }
          pump();
        },
        { root: strip, rootMargin: "0px 100px" },
      );
      for (const el of strip.querySelectorAll(".pv-thumb")) io.observe(el);
    }
    return () => {
      active = false;
      io?.disconnect();
      strip.removeEventListener("scroll", onScroll);
      strip.removeEventListener("load", done, true);
      window.clearTimeout(settle);
      window.clearTimeout(wait);
    };
  }, [enabled, routes, stripRef]);
  return started;
}

function Thumbnail({
  revision,
  ...props
}: React.IframeHTMLAttributes<HTMLIFrameElement> & { revision: number }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [version, setVersion] = useState(revision);
  useEffect(() => {
    if (version === revision || !frame.current?.contentWindow) return;
    // A bare HTML fragment has no injected script. Reload only if it doesn't answer.
    const { port1, port2 } = new MessageChannel();
    const timer = setTimeout(() => setVersion(revision), 250);
    port1.onmessage = () => {
      clearTimeout(timer);
      port1.close();
    };
    frame.current.contentWindow.postMessage(
      "gg-embed:check-live",
      new URL(frame.current.src).origin,
      [port2],
    );
    return () => {
      clearTimeout(timer);
      port1.close();
    };
  }, [revision, version]);
  return <iframe {...props} ref={frame} key={version} />;
}

const PageStrip = memo(function PageStrip({
  hidden,
  open,
  pages,
  base,
  selected,
  size,
  short,
  marks,
  updates,
  onOpen,
}: {
  hidden: boolean;
  open: boolean;
  pages: readonly LivePreviewPage[];
  base: string;
  selected: string | null;
  size: { width: number; height: number };
  short: boolean;
  marks: Preview["marks"];
  updates: Preview["updates"];
  onOpen: (route: string) => void;
}): React.ReactElement {
  const groups = useMemo(() => groupPages(pages), [pages]);
  const order = useMemo(() => groups.flatMap((g) => g.pages.map((p) => p.route)), [groups]);
  const stripRef = useRef<HTMLDivElement>(null);
  const queue = useThumbQueue(order, stripRef, open && !hidden);
  const thumb = thumbSize(size, short);
  const focusable = selected && order.includes(selected) ? selected : order[0];

  useEffect(() => {
    if (!selected) return;
    const el = stripRef.current?.querySelector<HTMLElement>(
      `[data-route="${CSS.escape(selected)}"]`,
    );
    el?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [selected]);

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const at = order.indexOf((e.target as HTMLElement).dataset.route ?? "");
    if (at === -1) return;
    e.preventDefault();
    const n = order.length;
    const to =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? n - 1
          : (at + (e.key === "ArrowRight" ? 1 : -1) + n) % n;
    onOpen(order[to]);
    stripRef.current
      ?.querySelector<HTMLElement>(`[data-route="${CSS.escape(order[to])}"]`)
      ?.focus();
  };

  return (
    <div
      ref={stripRef}
      id="pv-strip"
      className="pv-strip"
      role="tablist"
      aria-label="Pages"
      hidden={hidden}
      onKeyDown={onKeyDown}
    >
      {groups.map((g) => (
        // The strip itself scrolls (its scrollbar must not drag), so its groups carry the drag.
        <div className="pv-group" role="presentation" key={g.label} data-tauri-drag-region>
          <span className="pv-glabel" data-tauri-drag-region>
            {g.label}
          </span>
          <div className="pv-row" role="presentation" data-tauri-drag-region>
            {g.pages.map((p) => {
              const mark = marks[p.route];
              const portrait = size.height > size.width;
              return (
                <button
                  key={p.route}
                  type="button"
                  role="tab"
                  className="pv-thumb"
                  data-route={p.route}
                  data-portrait={portrait || undefined}
                  data-editing={mark === "editing" || undefined}
                  aria-selected={p.route === selected}
                  aria-controls="pv-stage"
                  tabIndex={p.route === focusable ? 0 : -1}
                  title={p.route}
                  style={
                    {
                      "--tw": `${thumb.width}px`,
                      "--th": `${thumb.height}px`,
                    } as React.CSSProperties
                  }
                  onClick={() => onOpen(p.route)}
                >
                  <span className="shot" aria-hidden="true">
                    {open && !hidden && queue.has(p.route) && (
                      <Thumbnail
                        revision={updates[p.route] ?? 0}
                        data-route={p.route}
                        src={new URL(p.route, base).href}
                        title=""
                        tabIndex={-1}
                        sandbox={THUMB_SANDBOX}
                        style={{
                          width: size.width,
                          height: size.height,
                          transform: `scale(${thumb.scale})`,
                        }}
                      />
                    )}
                  </span>
                  <span className="nm">
                    <b>{p.name}</b>
                    {mark && <em>{mark === "editing" ? "Editing" : "Updated"}</em>}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
});

/** The edge between chat and preview: drag it, or use the arrow keys. */
export function PreviewDivider({
  label = "Resize the preview",
}: {
  label?: string;
}): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState<{ value: number; min: number; max: number } | null>(null);
  const slotOf = (): HTMLElement | null =>
    ref.current?.closest<HTMLElement>(".studio-aside") ?? null;
  const read = useCallback(() => {
    const slot = slotOf();
    if (!slot) return null;
    return {
      value: Math.round(Number(slot.dataset.width) || slot.getBoundingClientRect().width),
      min: Number(slot.dataset.min) || 0,
      max: Number(slot.dataset.max) || 0,
    };
  }, []);
  // The shell sets the numbers as the window resizes: follow them.
  useEffect(() => {
    setNow(read());
    const slot = slotOf();
    if (!slot || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setNow(read()));
    ro.observe(slot);
    return () => ro.disconnect();
  }, [read]);
  const commit = (value: number): void => {
    slotOf()?.dispatchEvent(new CustomEvent("gg-aside-width", { detail: value, bubbles: true }));
    setNow(read());
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    const start = read();
    const slot = slotOf();
    if (!start || !slot) return;
    e.preventDefault();
    const el = e.currentTarget;
    const x0 = e.clientX;
    el.setPointerCapture?.(e.pointerId);
    el.dataset.drag = "";
    slot.closest(".studio-win")?.setAttribute("data-dragging", "");
    let value = start.value;
    const move = (ev: PointerEvent): void => {
      value = Math.min(start.max, Math.max(start.min, start.value - (ev.clientX - x0)));
      slot.style.setProperty("--aside-w", `${value}px`);
      slot.closest<HTMLElement>(".studio-win")?.style.setProperty("--aside-w", `${value}px`);
    };
    const up = (): void => {
      delete el.dataset.drag;
      slot.closest(".studio-win")?.removeAttribute("data-dragging");
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      commit(value);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  const onKeyDown = (e: React.KeyboardEvent): void => {
    const cur = read();
    if (!cur) return;
    let next: number | null = null;
    if (e.key === "ArrowLeft") next = cur.value + SPLIT_STEP;
    else if (e.key === "ArrowRight") next = cur.value - SPLIT_STEP;
    else if (e.key === "Home") next = cur.max;
    else if (e.key === "End") next = cur.min;
    if (next === null) return;
    e.preventDefault();
    commit(Math.min(cur.max, Math.max(cur.min, next)));
  };

  return (
    <div
      ref={ref}
      className="pv-split"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={now?.value}
      aria-valuemin={now?.min}
      aria-valuemax={now?.max}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
    />
  );
}
