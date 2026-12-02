import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { FeatureMapAction, FeatureMapFeature } from "./agent";
import { PaneHead, PreviewDivider, type HeadTarget } from "./AppPreview";
import { Badge } from "./Badge";
import {
  featureStatus,
  kindLabel,
  kindTone,
  kindVerb,
  problemScore,
  severity,
  sizeLine,
} from "./feature-map";
import {
  boxText,
  clampPan,
  COLS,
  HUB_W,
  layoutMap,
  litCells,
  MARK,
  NODE_W,
  wireRows,
  type LayoutNode,
  type MapLayout,
} from "./feature-map-layout";
import { FixAllDialog, FixAllKey } from "./FixAllDialog";
import { FloatingSurface } from "./FloatingSurface";
import { useAnchoredPopover, useScrollEdges } from "./popover";
import { Pill } from "./settings-ui";
import { StatusGlyph } from "./StatusGlyph";
import { StudioIcon } from "./studio-icons";
import type { FeatureMap } from "./useFeatureMap";
import type { FixAll } from "./useFixAll";
import "./AppPreview.css";
import "./FeatureMap.css";

const SHOWN = 4;
const ZOOM_MIN = 0.35;
const ZOOM_MAX = 2.4;
const ZOOM_STEP = 1.4;
const PAN_STEP = 60;

/**
 * The Feature map panel: every feature as an ASCII box saying what's wrong, wired through the
 * project's shared files. A box opens the actions the code calls for; each runs in the chat.
 */
export function FeatureMapPanel({
  map,
  project,
  open = true,
  overlay,
  toolsHost = null,
  mapKey = null,
  running,
  fixAll = null,
  onClose,
}: {
  map: FeatureMap;
  /** Fix all (code windows): its key heads the map's tools. */
  fixAll?: FixAll | null;
  /** The project's name, for the empty states. */
  project: string;
  /** The panel shows; it stays drawn while it closes, so the close animates the map. */
  open?: boolean;
  /** Narrow window: the panel lies over the chat. */
  overlay: boolean;
  /** The window's title row when it runs across the window: the map's tools go there, as the preview's do. */
  toolsHost?: HTMLElement | null;
  /** The Map key while the panel shows: it heads the map's tools, at the panel's left edge. */
  mapKey?: React.ReactNode;
  /** The window's agent is working (Build map waits for it). */
  running: boolean;
  onClose: () => void;
}): React.ReactElement {
  const { snapshot, error, building } = map;
  const target: HeadTarget = toolsHost ? (open ? toolsHost : null) : "inline";
  const ready = snapshot?.state === "ready" && snapshot.features.length > 0;

  // Over the chat, Esc goes back to it.
  useEffect(() => {
    if (!open || !overlay) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, overlay, onClose]);

  const stamp = building || map.working.size > 0 ? "Updating as GG works" : "";
  return (
    <section
      className="pv fm"
      aria-label="Feature map"
      data-fresh={map.fresh || undefined}
      data-tauri-drag-region
    >
      {!overlay && <PreviewDivider label="Resize the map" />}
      {ready ? (
        <MapView
          map={map}
          stamp={stamp}
          target={target}
          lead={mapKey}
          fixAll={fixAll}
          running={running}
        />
      ) : (
        <>
          {mapKey && <PaneHead target={target} lead={mapKey} label="Feature map" />}
          <Blank map={map} project={project} running={running} onClose={onClose} error={error} />
        </>
      )}
    </section>
  );
}

/** Not mapped yet, mapping, or can't be mapped: Live preview's empty state, one next step each. */
function Blank({
  map,
  project,
  running,
  error,
  onClose,
}: {
  map: FeatureMap;
  project: string;
  running: boolean;
  error: string | null;
  onClose: () => void;
}): React.ReactElement {
  const { snapshot, building, buildLog } = map;
  let title: string;
  let text: string | null = null;
  let extra: React.ReactNode = null;
  let actions: React.ReactNode = null;
  if (building) {
    title = `Mapping ${project}`;
    extra = (
      <>
        <span className="pv-progress" aria-hidden="true" />
        <div className="pv-log" role="log" aria-live="polite" aria-label="What GG is doing">
          {buildLog.map((line, i) => (
            <code key={`${i}-${line}`}>{line}</code>
          ))}
        </div>
      </>
    );
  } else if (error) {
    title = "The map didn't load";
    text = error;
    actions = (
      <button type="button" className="key primary" onClick={map.reload}>
        Try again
      </button>
    );
  } else if (!snapshot) {
    title = `Reading ${project}`;
    extra = <span className="pv-progress" aria-hidden="true" />;
  } else if (snapshot.state === "unavailable") {
    title = "Can't map this project";
    text = snapshot.reason;
    actions = (
      <button type="button" className="key" onClick={onClose}>
        Close the map
      </button>
    );
  } else {
    title = `${project} has no map yet`;
    text = "See what needs fixing, feature by feature.";
    actions = (
      <button
        type="button"
        className="key primary"
        disabled={running}
        title={running ? "GG is busy. Build the map when it's done." : undefined}
        onClick={map.build}
      >
        Build map
      </button>
    );
  }
  return (
    <div
      className="pv-stage pv-blank fm-blank"
      role="region"
      aria-label="Feature map"
      data-tauri-drag-region
    >
      <div className="pv-empty" key={title} data-tauri-drag-region>
        <div className="fm-ghost" aria-hidden="true">
          <i>
            <b />
            <b />
          </i>
          <span />
          <i data-heat="">
            <b />
            <b />
          </i>
          <span />
          <i>
            <b />
            <b />
          </i>
        </div>
        <h3>{title}</h3>
        {text && <p>{text}</p>}
        {extra}
        {actions && <div className="pv-acts">{actions}</div>}
      </div>
    </div>
  );
}

interface View {
  x: number;
  y: number;
  z: number;
}

function MapView({
  map,
  stamp,
  target,
  lead,
  fixAll = null,
  running = false,
}: {
  map: FeatureMap;
  stamp: string;
  target: HeadTarget;
  lead: React.ReactNode;
  fixAll?: FixAll | null;
  running?: boolean;
}): React.ReactElement {
  const [confirming, setConfirming] = useState(false);
  // Fix all's preview was read when the project opened, maybe before it was mapped: re-read it
  // whenever the map is re-checked, so the key counts what the map shows now.
  const checkedAt = map.snapshot?.checkedAt;
  const fixAllIdle = fixAll?.state?.status === "idle";
  const reloadFixAll = fixAll?.reload;
  useEffect(() => {
    if (fixAllIdle && checkedAt) reloadFixAll?.();
  }, [checkedAt, fixAllIdle, reloadFixAll]);
  const listed = map.snapshot?.features;
  const features = useMemo(() => listed ?? [], [listed]);
  const byId = useMemo(() => new Map(features.map((f) => [f.id, f])), [features]);
  const layout = useMemo(() => layoutMap(features), [features]);
  const [sel, setSel] = useState<string | null>(null);
  const selected = sel ? (byId.get(sel) ?? null) : null;
  const lit = useMemo(
    () => (selected ? litCells(layout, [selected.id, ...selected.links]) : new Set<string>()),
    [layout, selected],
  );
  const rows = useMemo(() => wireRows(layout, lit), [layout, lit]);

  const stageRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef<HTMLButtonElement>(null);
  const view = useRef<View>({ x: 0, y: 0, z: 1 });
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const frame = useRef(0);

  const apply = useCallback(() => {
    frame.current = 0;
    const world = worldRef.current;
    const stage = stageRef.current;
    if (world && stage?.clientWidth)
      view.current = clampPan(
        view.current,
        { w: stage.clientWidth, h: stage.clientHeight },
        world.offsetWidth,
        world.offsetHeight,
      );
    const { x, y, z } = view.current;
    if (world) world.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${z})`;
    if (zoomRef.current) zoomRef.current.textContent = `${Math.round(z * 100)}%`;
  }, []);
  const schedule = useCallback(() => {
    frame.current ||= requestAnimationFrame(apply);
  }, [apply]);
  const moving = useCallback((fly: boolean) => {
    const world = worldRef.current;
    if (!world) return;
    world.classList.add("moving");
    world.classList.toggle("flying", fly);
    if (settle.current) clearTimeout(settle.current);
    settle.current = setTimeout(() => world.classList.remove("moving", "flying"), fly ? 420 : 160);
  }, []);
  const zoomAt = useCallback((px: number, py: number, f: number) => {
    const v = view.current;
    const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v.z * f));
    v.x = px - (px - v.x) * (z / v.z);
    v.y = py - (py - v.y) * (z / v.z);
    v.z = z;
  }, []);
  const fit = useCallback(
    (fly: boolean) => {
      const stage = stageRef.current;
      const world = worldRef.current;
      if (!stage || !world || !stage.clientWidth) return;
      const w = world.offsetWidth;
      const h = world.offsetHeight;
      const z = Math.max(
        ZOOM_MIN,
        Math.min(1.25, (stage.clientWidth - 32) / w, (stage.clientHeight - 40) / h),
      );
      view.current = {
        z,
        x: (stage.clientWidth - w * z) / 2,
        y: Math.max(12, (stage.clientHeight - h * z) / 2),
      };
      moving(fly);
      apply();
    },
    [apply, moving],
  );

  // Fit when the map's shape changes; the user's own moves stand otherwise.
  const shape = `${layout.rows}:${layout.nodes.length}`;
  useLayoutEffect(() => fit(false), [shape, fit]);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === "undefined") return;
    let first = true;
    const ro = new ResizeObserver(() => {
      if (first) first = false;
      else fit(false);
    });
    ro.observe(stage);
    return () => ro.disconnect();
  }, [fit]);
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      if (settle.current) clearTimeout(settle.current);
    },
    [],
  );

  // ⌘ scroll or pinch zooms; plain scroll pans. Non-passive, so the page never scrolls.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      const r = stage.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey)
        zoomAt(
          e.clientX - r.left,
          e.clientY - r.top,
          Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.004)),
        );
      else {
        view.current.x -= e.deltaX;
        view.current.y -= e.deltaY;
      }
      setSel(null);
      moving(false);
      schedule();
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [zoomAt, moving, schedule]);

  const drag = useRef<{ x: number; y: number; vx: number; vy: number; id: number } | null>(null);
  const dragged = useRef(false);
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      vx: view.current.x,
      vy: view.current.y,
      id: e.pointerId,
    };
    dragged.current = false;
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    if (!dragged.current && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
    if (!dragged.current) {
      dragged.current = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      e.currentTarget.classList.add("grabbing");
      setSel(null);
    }
    view.current.x = d.vx + e.clientX - d.x;
    view.current.y = d.vy + e.clientY - d.y;
    moving(false);
    schedule();
  };
  const endDrag = (e: React.PointerEvent<HTMLDivElement>): void => {
    drag.current = null;
    e.currentTarget.classList.remove("grabbing");
  };
  const zoomBy = (f: number): void => {
    const stage = stageRef.current;
    if (!stage) return;
    zoomAt(stage.clientWidth / 2, stage.clientHeight / 2, f);
    moving(true);
    apply();
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const step = (
      {
        ArrowLeft: [PAN_STEP, 0],
        ArrowRight: [-PAN_STEP, 0],
        ArrowUp: [0, PAN_STEP],
        ArrowDown: [0, -PAN_STEP],
      } as Record<string, [number, number]>
    )[e.key];
    if (step && e.target === e.currentTarget) {
      e.preventDefault();
      view.current.x += step[0];
      view.current.y += step[1];
      moving(false);
      schedule();
    } else if (e.key === "+" || e.key === "=" || e.key === "-") {
      e.preventDefault();
      zoomBy(e.key === "-" ? 1 / ZOOM_STEP : ZOOM_STEP);
    } else if (e.key === "0") {
      e.preventDefault();
      fit(true);
    }
  };

  const anchor = useAnchoredPopover<HTMLButtonElement, HTMLDivElement>(
    selected !== null,
    () => setSel(null),
    "below",
  );

  return (
    <>
      <PaneHead target={target} lead={lead} label="Feature map">
        <span className="fm-stamp" role="status" data-tauri-drag-region>
          {stamp}
        </span>
        <div className="seg" role="group" aria-label="Zoom">
          <button
            type="button"
            className="key key-sm key-icon"
            aria-label="Zoom out"
            title="Zoom out (−)"
            onClick={() => zoomBy(1 / ZOOM_STEP)}
          >
            <StudioIcon name="minus" size={14} />
          </button>
          <button
            ref={zoomRef}
            type="button"
            className="key key-sm zoom-level"
            title="Fit (0)"
            onClick={() => fit(true)}
          >
            Fit
          </button>
          <button
            type="button"
            className="key key-sm key-icon"
            aria-label="Zoom in"
            title="Zoom in (+)"
            onClick={() => zoomBy(ZOOM_STEP)}
          >
            <StudioIcon name="plus" size={14} />
          </button>
        </div>
        <button
          type="button"
          className="key key-sm"
          disabled={map.building}
          title="Ask GG to add new features and fix files that moved"
          onClick={map.build}
        >
          Update map
        </button>
        {fixAll && (
          <FixAllKey
            fixAll={fixAll}
            ready={map.snapshot?.state === "ready" && !map.building}
            running={running}
            onOpen={() => setConfirming(true)}
          />
        )}
      </PaneHead>
      {fixAll && confirming && (
        <FixAllDialog fixAll={fixAll} onClose={() => setConfirming(false)} />
      )}
      <div
        ref={stageRef}
        className="fm-stage"
        tabIndex={0}
        role="region"
        aria-label="Feature map. Drag to move, plus and minus to zoom, 0 to fit."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={(e) => {
          if (!dragged.current) return;
          dragged.current = false;
          e.stopPropagation();
          e.preventDefault();
        }}
        onKeyDown={onKeyDown}
      >
        <div
          ref={worldRef}
          className="fm-world"
          style={{ width: `${COLS}ch`, height: `calc(${layout.rows} * var(--lh))` }}
        >
          <pre className="fm-wires" aria-hidden="true">
            {rows.map((runs, y) => (
              <span key={y}>
                {runs.map((r, i) => (r.lit ? <b key={i}>{r.text}</b> : r.text))}
                {"\n"}
              </span>
            ))}
          </pre>
          {layout.nodes.map((node) => {
            const f = byId.get(node.id);
            if (!f) return null;
            return (
              <MapNode
                key={node.id}
                node={node}
                feature={f}
                layout={layout}
                working={map.working.has(f.id)}
                changed={map.changed.has(f.id)}
                selected={sel === f.id}
                anchorRef={sel === f.id ? anchor.anchorRef : undefined}
                onSelect={() => setSel((cur) => (cur === f.id ? null : f.id))}
              />
            );
          })}
        </div>
      </div>
      {createPortal(
        <FloatingSurface>
          {selected && (
            <Actions
              key={selected.id}
              feature={selected}
              stamp={stamp}
              popoverRef={anchor.popoverRef}
              style={anchor.style}
              onRun={(action) => {
                if (!map.run(selected, action)) return false;
                setSel(null);
                return true;
              }}
            />
          )}
        </FloatingSurface>,
        document.body,
      )}
    </>
  );
}

function MapNode({
  node,
  feature,
  layout,
  working,
  changed,
  selected,
  anchorRef,
  onSelect,
}: {
  node: LayoutNode;
  feature: FeatureMapFeature;
  layout: MapLayout;
  working: boolean;
  changed: boolean;
  selected: boolean;
  anchorRef: React.RefObject<HTMLButtonElement | null> | undefined;
  onSelect: () => void;
}): React.ReactElement {
  const sev = severity(problemScore(feature));
  const hub = node.side === "center";
  const status = featureStatus(feature);
  const second = hub ? `shared · ${sizeLine(feature)}` : sizeLine(feature);
  const hubs = layout.nodes.filter((d) => d.side === "center");
  const text = boxText(feature.name, [`${MARK} ${status}`, second], hub ? HUB_W : NODE_W, {
    right: node.side === "left" || (hub && node.row === layout.join),
    left: node.side === "right" || (hub && node.row === layout.join),
    down: hub && hubs[hubs.length - 1]?.id !== node.id,
    heavy: sev === 2,
  });
  const [before, after = ""] = text.split(MARK);
  const worst = feature.actions[0];
  return (
    <button
      ref={anchorRef}
      type="button"
      className={hub ? "fm-node fm-hub" : "fm-node"}
      data-sev={sev}
      data-changed={changed || undefined}
      aria-haspopup="dialog"
      aria-expanded={selected}
      aria-label={`${feature.name}${hub ? ", shared by many features" : ""}: ${working ? "GG is working on it" : status}, ${second}`}
      title={feature.say || undefined}
      style={
        {
          "--i": node.index,
          left: `${node.x}ch`,
          top: `calc(${node.y} * var(--lh))`,
        } as React.CSSProperties
      }
      onClick={onSelect}
    >
      <pre aria-hidden="true">
        {before}
        <span className="fm-g" data-tone={!working && worst ? kindTone(worst) : undefined}>
          <StatusGlyph status={working ? "run" : worst ? "ask" : "ok"} size={12} />
        </span>
        {after}
      </pre>
    </button>
  );
}

/** The app's Project Health popover, row for row: what's wrong, how bad, and the key that fixes it. */
function Actions({
  feature,
  stamp,
  popoverRef,
  style,
  onRun,
}: {
  feature: FeatureMapFeature;
  stamp: string;
  popoverRef: React.RefObject<HTMLDivElement | null>;
  style: React.CSSProperties;
  onRun: (action: FeatureMapAction | "explain") => boolean;
}): React.ReactElement {
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const onScroll = useScrollEdges(scrollRef, true);
  const shown = more ? feature.actions : feature.actions.slice(0, SHOWN);
  const rest = feature.actions.length - shown.length;
  const run = (action: FeatureMapAction | "explain"): void => setFailed(!onRun(action));
  return (
    <div
      ref={popoverRef}
      className="pop-panel health-popover fm-pop"
      data-side="below"
      role="dialog"
      aria-label={`${feature.name}: actions`}
      style={style}
    >
      <header className="pop-head">
        <h2 className="pop-title">{feature.name}</h2>
        <span className="pop-count">
          {feature.actions.length ? `${feature.actions.length} to fix` : "Looks fine"}
        </span>
      </header>
      {feature.actions.length > 0 && (
        <div ref={scrollRef} className="pop-scroll pop-body" onScroll={onScroll}>
          <ul className="pop-list fm-findings">
            {shown.map((a, i) => (
              <li
                key={a.id}
                className="pop-row health-category fm-finding"
                style={{ "--i": i } as React.CSSProperties}
              >
                <span className="fm-finding-text">
                  <span className="health-stat-label" title={a.subject}>
                    {a.subject}
                  </span>
                  <span
                    className="health-category-summary"
                    title={a.rule ? `${a.why}\n\n${a.rule}` : a.why}
                  >
                    {a.why}
                  </span>
                </span>
                <Badge tone={kindTone(a)}>{kindLabel(a)}</Badge>
                <button
                  type="button"
                  className="key key-sm"
                  aria-label={a.label}
                  title={a.label}
                  data-pop-focus={i === 0 || undefined}
                  onClick={() => run(a)}
                >
                  {kindVerb(a)}
                </button>
              </li>
            ))}
          </ul>
          {rest > 0 && (
            <button
              type="button"
              className="health-category-fix fm-more"
              onClick={() => setMore(true)}
            >
              {`Show ${rest} more`}
            </button>
          )}
        </div>
      )}
      <footer className="pop-foot">
        <span className="pop-note" role={failed ? "alert" : undefined}>
          {failed ? "Agent not ready. Try again." : stamp}
        </span>
        <Pill
          primary
          className="pop-action"
          data-pop-focus={feature.actions.length === 0 || undefined}
          onClick={() => run("explain")}
        >
          Explain how it works
        </Pill>
      </footer>
    </div>
  );
}
