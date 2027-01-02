import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { SubscriptionUsageProviderSnapshot } from "./agent";
import { FloatingSurface } from "./FloatingSurface";
import { appZoom, placePopover, type PopoverPlace } from "./popover";
import { fullResetLabel } from "./usage-display";

/** Hover intent: the card waits this long to open, and to close (so the pointer can reach it). */
export const CARD_OPEN_MS = 150;
export const CARD_CLOSE_MS = 150;

type Tone = "warn" | "full" | undefined;

function clamp(percent: number): number {
  return Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
}

const count = (n: number): string => Math.round(n).toLocaleString("en-US");

/** A 12px ring: a quiet track, and a round-capped arc from 12 o'clock. */
export function Ring({ percent }: { percent: number }): React.ReactElement {
  const p = clamp(percent);
  return (
    <svg className="uring-svg" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <circle className="uring-track" cx="6" cy="6" r="4.75" />
      {p > 0 && (
        <circle
          className="uring-arc"
          cx="6"
          cy="6"
          r="4.75"
          pathLength={100}
          strokeDasharray={`${p} 100`}
          transform="rotate(-90 6 6)"
        />
      )}
    </svg>
  );
}

/** How full the conversation is. Hidden until the model's window size is known. */
export function ContextRing({
  tokens,
  window: size,
}: {
  tokens: number;
  window: number;
}): React.ReactElement | null {
  if (!(size > 0)) return null;
  const used = Math.max(0, tokens);
  const p = clamp((used / size) * 100);
  const pct = Math.round(p);
  const left = Math.max(0, size - used);
  const tone: Tone = p >= 90 ? "full" : p >= 75 ? "warn" : undefined;
  return (
    <Gauge
      kind="context"
      label="Context"
      percent={p}
      tone={tone}
      valueText={`${pct}% used, ${count(used)} of ${count(size)} tokens, ${count(left)} left`}
    >
      <div className="uring-card-head">
        <span>Context</span>
        <span className="uring-num">{pct}%</span>
      </div>
      <span className="uring-bar" data-tone={tone} style={{ "--p": p } as React.CSSProperties} />
      <div className="uring-card-foot">
        <span className="uring-num">
          {count(used)} / {count(size)} tokens
        </span>
        <span className="uring-num">{count(left)} left</span>
      </div>
    </Gauge>
  );
}

/** The plan's 5-hour and weekly limits. Hidden without a usable reading. */
export function PlanRing({
  snapshot,
  now,
}: {
  snapshot: SubscriptionUsageProviderSnapshot | null;
  now: number;
}): React.ReactElement | null {
  const windows = snapshot?.windows ?? [];
  if (!snapshot || windows.length === 0) return null;
  const elapsed = windows.map(({ durationMs, resetsAt }) => {
    if (
      snapshot.stale ||
      !snapshot.connected ||
      !durationMs ||
      !resetsAt ||
      !Number.isFinite(durationMs) ||
      !Number.isFinite(resetsAt) ||
      !Number.isFinite(now)
    )
      return null;
    const left = resetsAt - now;
    return left > 0 && left <= durationMs ? Math.round(100 * (1 - left / durationMs)) : null;
  });
  const top = Math.max(...windows.map((w) => clamp(w.usedPercent)));
  const tone: Tone = top >= 95 ? "full" : top >= 80 ? "warn" : undefined;
  const title = `${snapshot.displayName} plan`;
  const spoken = windows
    .map(
      (w, i) =>
        `${w.label} ${Math.round(clamp(w.usedPercent))}% used,${elapsed[i] === null ? "" : ` ${elapsed[i]}% elapsed,`} ${fullResetLabel(w.resetsAt, now).toLowerCase()}`,
    )
    .join("; ");
  return (
    <Gauge
      kind="plan"
      label={title}
      percent={top}
      tone={tone}
      valueText={`${spoken}${snapshot.stale ? "; last known" : ""}`}
    >
      <div className="uring-card-head">
        <span>{title}</span>
        {snapshot.stale && <span className="uring-stale">Last known</span>}
      </div>
      <div className="uring-rows">
        {windows.map((w, i) => {
          const p = clamp(w.usedPercent);
          const rowTone: Tone = p >= 95 ? "full" : p >= 80 ? "warn" : undefined;
          return (
            <div key={w.kind} className="uring-win">
              <span className="uring-k">{w.label}</span>
              <span
                className="uring-bar"
                data-tone={rowTone}
                style={{ "--p": p } as React.CSSProperties}
              >
                {elapsed[i] !== null && (
                  <span className="uring-tick" style={{ left: `${elapsed[i]}%` }} />
                )}
              </span>
              <span className="uring-num">{Math.round(p)}%</span>
              <span className="uring-reset uring-num">{fullResetLabel(w.resetsAt, now)}</span>
              {elapsed[i] !== null && (
                <span className="uring-elapsed uring-num">{elapsed[i]}% elapsed</span>
              )}
            </div>
          );
        })}
      </div>
    </Gauge>
  );
}

/**
 * A focusable meter that shows its card on hover (after a beat) or focus (at
 * once). The meter speaks the whole readout, so the card is only for the eye.
 */
function Gauge({
  kind,
  label,
  percent,
  tone,
  valueText,
  children,
}: {
  kind: "context" | "plan";
  label: string;
  percent: number;
  tone: Tone;
  valueText: string;
  children: ReactNode;
}): React.ReactElement {
  const ringRef = useRef<HTMLSpanElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<PopoverPlace | null>(null);

  const later = (next: boolean, ms: number): void => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(next), ms);
  };
  const set = (next: boolean): void => {
    window.clearTimeout(timer.current);
    setOpen(next);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  useLayoutEffect(() => {
    if (!open) {
      setPlace(null);
      return;
    }
    const measure = (): void => {
      const rect = ringRef.current?.getBoundingClientRect();
      const card = cardRef.current;
      if (!rect || !card) return;
      setPlace(
        placePopover(
          rect,
          { width: card.offsetWidth, height: card.offsetHeight },
          { width: window.innerWidth, height: window.innerHeight },
          { side: "above", align: "end", zoom: appZoom() },
        ),
      );
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [open]);

  // A hover card lets Escape through (it's usually meant for the app); only a
  // focused ring eats it, below.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      window.clearTimeout(timer.current);
      setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <span
        ref={ringRef}
        className="uring"
        data-ring={kind}
        data-tone={tone}
        role="meter"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent)}
        aria-valuetext={valueText}
        onPointerEnter={() => later(true, CARD_OPEN_MS)}
        onPointerLeave={() => later(false, CARD_CLOSE_MS)}
        onFocus={() => set(true)}
        onBlur={() => set(false)}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !open) return;
          // Closing the card must not also close a deck panel or stop a run.
          event.preventDefault();
          set(false);
        }}
      >
        <Ring percent={percent} />
      </span>
      {createPortal(
        <FloatingSurface>
          {open && (
            <div
              ref={cardRef}
              className="uring-card"
              data-ring={kind}
              aria-hidden="true"
              style={{
                left: place?.left ?? 0,
                bottom: place?.edge ?? 0,
                visibility: place ? "visible" : "hidden",
              }}
              onPointerEnter={() => window.clearTimeout(timer.current)}
              onPointerLeave={() => later(false, CARD_CLOSE_MS)}
            >
              {children}
            </div>
          )}
        </FloatingSurface>,
        document.body,
      )}
    </>
  );
}
