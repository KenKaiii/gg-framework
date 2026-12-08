// A ```mermaid fence drawn as ASCII box art right on the reply (mermaid-ascii.ts lays it out).
// No box around it: the drawing takes as much of the panel as it needs, centred on the
// column, with "source · copy" set in a rule beneath. Kinds it doesn't draw stay code blocks.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAnimatedHeight } from "./animated-height";
import { paintLevels } from "./ascii-heat";
import {
  DRAW_CLASSES,
  KIND,
  diagramRuns,
  drawInDuration,
  drawInFrame,
  layoutMermaid,
  type Diagram,
} from "./mermaid-ascii";
import { studioMotionAllowed, subscribeTick } from "./studio-ticker";
import { toast } from "./toast";
import { readMotionLevel } from "./window-motion";
import { contentKey, useRememberedToggle } from "./remembered-toggle";

/** Cascadia's advance, in em: a whole cell, so the drawing's width is known before it paints. */
const ADVANCE = 1200 / 2048;
/** The code blocks' size, down to the smallest the Studio sets text. */
const MAX_PX = 13;
const MIN_PX = 11;
/** Rows a hair shorter than the line glyphs (1.18em), so verticals join unbroken. */
const ROW = 1.16;
/** Narrow drawings still get a rule long enough to read as one. */
const MIN_RULE_PX = 320;
const FALLBACK_RAIL_PX = 16;
const FRAME_MS = 50;
const RUN_CLASS: readonly string[] = DRAW_CLASSES.slice(0, 6);

/** When each diagram's draw-in started: a block remounted mid-play (the reply settling) carries on. */
const DRAW_STARTS_MAX = 64;
const drawStarts = new Map<string, number>();

function drawStartFor(source: string, live: boolean): number | null {
  const now = performance.now();
  const started = drawStarts.get(source);
  if (started !== undefined) return now - started < drawInDuration() ? started : null;
  if (!live || !studioMotionAllowed() || readMotionLevel() !== "full") return null;
  drawStarts.set(source, now);
  while (drawStarts.size > DRAW_STARTS_MAX) drawStarts.delete(drawStarts.keys().next().value!);
  return now;
}

/**
 * `closed`: the fence's closing ``` has arrived. `live`: the reply is streaming in, so an open
 * fence waits and a fresh drawing plays its draw-in once. `fallback` is the plain code block,
 * for kinds this doesn't draw.
 */
export function MermaidBlock({
  source,
  closed,
  live,
  fallback,
}: {
  source: string;
  closed: boolean;
  live: boolean;
  fallback: React.ReactNode;
}): React.ReactElement {
  if (live && !closed) return <MermaidPending />;
  const layout = layoutMermaid(source);
  if (layout === null) return <>{fallback}</>;
  return layout.ok ? (
    <MermaidFigure source={source} diagram={layout.diagram} live={live} />
  ) : (
    <MermaidFailed source={source} error={layout.error} />
  );
}

/** While the fence streams in: a line of dust, not half a drawing. */
function MermaidPending(): React.ReactElement {
  const dust = useRef<HTMLSpanElement>(null);
  useEffect(
    () =>
      subscribeTick((s) => {
        const el = dust.current;
        if (el)
          el.textContent = [0, 1, 2, 3, 4]
            .map((i) => "░▒▓"[Math.floor(s * 9 + i * 1.7) % 3])
            .join("");
      }),
    [],
  );
  return (
    <div className="mermaid-pending" role="status">
      <span ref={dust} className="mermaid-dust" aria-hidden="true">
        ░▒▓▒░
      </span>
      drawing diagram
    </div>
  );
}

function useCopy(source: string): { copied: boolean; copy: () => void } {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = useCallback(() => {
    void navigator.clipboard
      .writeText(source.trim())
      .then(() => {
        setCopied(true);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => toast("Couldn't copy to the clipboard.", "error"));
  }, [source]);
  return { copied, copy };
}

/* ui-design: keep middot-join — "source · copy" is the user's pick from the Ruled design lab (taste.md 2026-12-06) */
function MermaidRule({
  copied,
  onCopy,
  showSource,
  onToggleSource,
}: {
  copied: boolean;
  onCopy: () => void;
  showSource?: boolean;
  onToggleSource?: () => void;
}): React.ReactElement {
  return (
    <div className="mermaid-rule">
      {onToggleSource && (
        <>
          <button type="button" className="mermaid-act" onClick={onToggleSource}>
            {showSource ? "diagram" : "source"}
          </button>
          <span className="mermaid-dot" aria-hidden="true">
            ·
          </span>
        </>
      )}
      <button type="button" className="mermaid-act" onClick={onCopy} aria-live="polite">
        {copied ? "copied" : "copy"}
      </button>
    </div>
  );
}

function MermaidFailed({ source, error }: { source: string; error: string }): React.ReactElement {
  const { copied, copy } = useCopy(source);
  return (
    <figure className="mermaid">
      <p className="mermaid-note">
        <span className="mermaid-x" aria-hidden="true">
          ×
        </span>
        {`couldn't draw this · ${error}`}
      </p>
      <pre className="mermaid-src">{source.trim()}</pre>
      <MermaidRule copied={copied} onCopy={copy} />
    </figure>
  );
}

function MermaidFigure({
  source,
  diagram: d,
  live,
}: {
  source: string;
  diagram: Diagram;
  live: boolean;
}): React.ReactElement {
  const [showSource, setShowSource] = useRememberedToggle(contentKey("mermaid", source), false);
  const { copied, copy } = useCopy(source);
  const [playFrom] = useState(() => drawStartFor(source, live));
  const [playing, setPlaying] = useState(playFrom !== null);
  const blockRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const finalRef = useRef<HTMLPreElement>(null);
  const drawRef = useRef<HTMLPreElement>(null);
  const runs = useMemo(() => diagramRuns(d), [d]);

  // Sized before paint: the widest the panel allows at code size, shrinking to 11px, then
  // scrolling. Centred on the column, so a wide drawing reaches past it on both sides.
  useLayoutEffect(() => {
    const block = blockRef.current;
    const grid = gridRef.current;
    const scroll = scrollRef.current;
    const column = block?.parentElement;
    if (!block || !grid || !scroll || !column) return;
    const transcript = block.closest<HTMLElement>(".transcript");
    const rail = transcript
      ? parseFloat(getComputedStyle(transcript).getPropertyValue("--rail")) || FALLBACK_RAIL_PX
      : 0;
    const fit = (): void => {
      const col = column.clientWidth;
      if (showSource) {
        block.style.width = "";
        block.style.marginLeft = "";
        return;
      }
      const room = transcript ? Math.max(col, transcript.clientWidth - 2 * rail) : col;
      const perPx = d.cols * ADVANCE;
      const px = Math.max(MIN_PX, Math.min(MAX_PX, room / perPx));
      const width = Math.min(room, Math.max(Math.ceil(perPx * px), Math.min(col, MIN_RULE_PX)));
      grid.style.fontSize = `${px}px`;
      grid.style.setProperty("--mm-row", `${Math.floor(px * ROW)}px`);
      block.style.width = `${width}px`;
      block.style.marginLeft = `${(col - width) / 2}px`;
      scroll.classList.toggle("clipped", perPx * px > room + 1);
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(column);
    if (transcript) observer.observe(transcript);
    return () => observer.disconnect();
  }, [d, showSource]);

  // Swapping to the source and back eases the reply's height, like a code block's "Show full output".
  const captureHeight = useAnimatedHeight(blockRef, showSource);

  // The draw-in: dust swept down into the drawing, landing in heat, painted over the real
  // drawing (held invisible) so nothing moves when it hands over.
  useLayoutEffect(() => {
    const el = drawRef.current;
    if (!playing || playFrom === null || !el) return;
    const duration = drawInDuration();
    let raf = 0;
    let lastStep = -1;
    const paint = (now: number): void => {
      const t = now - playFrom;
      if (t >= duration) {
        setPlaying(false);
        return;
      }
      const step = Math.floor(t / FRAME_MS);
      if (step !== lastStep) {
        lastStep = step;
        const frame = drawInFrame(d, t);
        paintLevels(el, frame.text, frame.levels, DRAW_CLASSES);
      }
      raf = requestAnimationFrame(paint);
    };
    paint(performance.now());
    return () => cancelAnimationFrame(raf);
  }, [d, playFrom, playing]);

  // Hover lights a box or message and what it's wired to: a few spans flip, nothing re-renders.
  const spansByOwner = useRef<Map<string, HTMLElement[]> | null>(null);
  const lit = useRef<{ id: string | null; spans: HTMLElement[] }>({ id: null, spans: [] });
  const light = useCallback(
    (id: string | null) => {
      if (lit.current.id === id) return;
      for (const span of lit.current.spans) span.classList.remove("hot");
      const spans: HTMLElement[] = [];
      if (id) {
        if (!spansByOwner.current) {
          const map = new Map<string, HTMLElement[]>();
          for (const span of finalRef.current?.querySelectorAll<HTMLElement>("span[data-o]") ??
            []) {
            for (const owner of span.dataset.o!.split(" "))
              map.set(owner, [...(map.get(owner) ?? []), span]);
          }
          spansByOwner.current = map;
        }
        for (const owner of d.related(id))
          for (const span of spansByOwner.current.get(owner) ?? []) {
            span.classList.add("hot");
            spans.push(span);
          }
      }
      lit.current = { id, spans };
    },
    [d],
  );
  useEffect(() => {
    spansByOwner.current = null;
    lit.current = { id: null, spans: [] };
  }, [d, showSource]);

  const onPointerMove = (e: React.PointerEvent): void => {
    const pre = finalRef.current;
    if (!pre || playing) return;
    const rect = pre.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * d.cols);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * d.rows);
    const hit = d.hits.find((h) => x >= h.x && x < h.x + h.w && y >= h.y && y < h.y + h.h);
    light(hit?.id ?? null);
  };

  const name = d.title || (d.kind === "flowchart" ? "Flowchart" : "Sequence diagram");
  const unit =
    d.kind === "flowchart"
      ? d.count === 1
        ? "step"
        : "steps"
      : d.count === 1
        ? "message"
        : "messages";
  return (
    <figure ref={blockRef} className="mermaid">
      {showSource ? (
        <pre className="mermaid-src">{source.trim()}</pre>
      ) : (
        <div ref={scrollRef} className="mermaid-scroll">
          <div
            ref={gridRef}
            className="mermaid-grid"
            role="img"
            aria-label={`${name}, ${d.count} ${unit}`}
            onPointerMove={onPointerMove}
            onPointerLeave={() => light(null)}
          >
            <pre
              ref={finalRef}
              className={`ascii mermaid-ink${playing ? " drawing" : ""}`}
              aria-hidden="true"
            >
              {runs.map((row, y) => (
                <Row key={y} runs={row} last={y === runs.length - 1} />
              ))}
            </pre>
            {playing && <pre ref={drawRef} className="ascii mermaid-draw" aria-hidden="true" />}
          </div>
        </div>
      )}
      {!showSource && d.loops.length > 0 && (
        <ul className="mermaid-loops">
          {d.loops.map((loop) => (
            <li key={loop}>{`↺ ${loop}`}</li>
          ))}
        </ul>
      )}
      <MermaidRule
        copied={copied}
        onCopy={copy}
        showSource={showSource}
        onToggleSource={() => {
          captureHeight();
          setShowSource((v) => !v);
        }}
      />
    </figure>
  );
}

function Row({
  runs,
  last,
}: {
  runs: ReturnType<typeof diagramRuns>[number];
  last: boolean;
}): React.ReactElement {
  return (
    <>
      {runs.map((run, i) =>
        run.kind === KIND.none ? (
          run.text
        ) : (
          <span key={i} className={RUN_CLASS[run.kind]} data-o={run.owners.join(" ") || undefined}>
            {run.text}
          </span>
        ),
      )}
      {last ? null : "\n"}
    </>
  );
}
