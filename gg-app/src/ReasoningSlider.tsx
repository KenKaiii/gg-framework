import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { DecodeText } from "./AsciiDecode";
import { reasoningField, thinkingKey } from "./reasoning-field";
import { studioMotionAllowed, subscribeTick } from "./studio-ticker";
import { thinkingLabel } from "./thinking-display";

/** The track's inset plus the knob's radius: notch 0 and the last notch sit this far in. */
const KNOB_INSET = 12;
/** The field's glyph width at its 9px monospace size. */
const GLYPH_PX = 5.4;

/**
 * Reasoning as a slider: every supported level (including Off when available), one notch
 * each. The fill behind the knob is a drifting ░▒▓ field in the level's colour,
 * denser the higher it goes. Arrow keys, Home and End move it; a drag snaps to
 * the nearest notch and is sent on release; a click on the track jumps there.
 */
export function ReasoningSlider({
  levels,
  level,
  locked,
  active = true,
  allowOff = true,
  onChange,
}: {
  levels: readonly string[];
  level: string | null;
  locked: boolean;
  /** The field drifts only while its panel is open. */
  active?: boolean;
  allowOff?: boolean;
  /** A returned promise that rejects puts the slider back where it was. */
  onChange: (level: string | null) => Promise<unknown> | void;
}): React.ReactElement {
  const choices: readonly (string | null)[] = allowOff ? [null, ...levels] : levels;
  const current = Math.max(0, level ? choices.indexOf(level) : 0);
  // A drag in progress previews its notch; it's sent only on release.
  const [dragAt, setDragAt] = useState<number | null>(null);
  // A level sent but not yet confirmed: the slider holds it, so the label
  // doesn't snap back to the old level and decode a second time. It lapses
  // once the confirmed level changes.
  const [sent, setSent] = useState<{ index: number; from: number } | null>(null);
  const held = sent !== null && sent.from === current ? sent.index : null;
  const shownIndex = dragAt ?? held ?? current;
  const shown = choices[shownIndex] ?? null;
  const position = choices.length > 1 ? shownIndex / (choices.length - 1) : 0;
  const trackRef = useRef<HTMLDivElement>(null);
  const [trackWidth, setTrackWidth] = useState(0);
  const [drift, setDrift] = useState(0);
  const labelId = useId();

  useLayoutEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    setTrackWidth(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setTrackWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!active || position === 0 || !studioMotionAllowed()) return;
    return subscribeTick((seconds) => setDrift(Math.floor(seconds * 2.5)));
  }, [active, position]);

  const fillPx = 2 * KNOB_INSET + Math.max(0, trackWidth - 2 * KNOB_INSET) * position;
  const [top, bottom] = reasoningField(
    Math.ceil((fillPx - KNOB_INSET) / GLYPH_PX),
    position,
    drift,
  );

  function indexAt(clientX: number): number {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 2 * KNOB_INSET || choices.length < 2) return current;
    const frac = (clientX - rect.left - KNOB_INSET) / (rect.width - 2 * KNOB_INSET);
    return Math.min(choices.length - 1, Math.max(0, Math.round(frac * (choices.length - 1))));
  }

  function commit(index: number): void {
    if (locked || index === (held ?? current)) return;
    const mark = { index, from: current };
    setSent(mark);
    void Promise.resolve(onChange(choices[index] ?? null)).catch(() =>
      setSent((now) => (now === mark ? null : now)),
    );
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    const last = choices.length - 1;
    const next =
      event.key === "ArrowRight" || event.key === "ArrowUp"
        ? Math.min(last, (held ?? current) + 1)
        : event.key === "ArrowLeft" || event.key === "ArrowDown"
          ? Math.max(0, (held ?? current) - 1)
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    commit(next);
  }

  return (
    <div
      className="rslider"
      data-think={thinkingKey(shown)}
      data-locked={locked || undefined}
      style={{ "--pos": position } as React.CSSProperties}
    >
      <div className="rslider-head">
        <span id={labelId} className="rslider-name">
          Reasoning
        </span>
        <DecodeText text={thinkingLabel(shown)} className="rslider-value" />
      </div>
      <div
        ref={trackRef}
        className="rslider-track"
        role="slider"
        tabIndex={0}
        aria-labelledby={labelId}
        aria-valuemin={0}
        aria-valuemax={choices.length - 1}
        aria-valuenow={shownIndex}
        aria-valuetext={thinkingLabel(shown)}
        aria-disabled={locked || undefined}
        title={locked ? "Can't change reasoning while the agent is working" : undefined}
        onKeyDown={onKeyDown}
        onPointerDown={(event) => {
          if (locked || event.button !== 0) return;
          // No text selection: dragging selected glyphs starts a native drag,
          // which the window reads as a file being dropped on the message box.
          event.preventDefault();
          event.currentTarget.focus({ preventScroll: true });
          event.currentTarget.setPointerCapture?.(event.pointerId);
          setDragAt(indexAt(event.clientX));
        }}
        onPointerMove={(event) => {
          if (dragAt !== null) setDragAt(indexAt(event.clientX));
        }}
        onPointerUp={(event) => {
          if (dragAt === null) return;
          setDragAt(null);
          commit(indexAt(event.clientX));
        }}
        onPointerCancel={() => setDragAt(null)}
        onDragStart={(event) => event.preventDefault()}
      >
        <span className="rslider-fill" aria-hidden="true">
          <span className="rslider-field">
            {top}
            {"\n"}
            {bottom}
          </span>
        </span>
        {choices.map((choice, i) => (
          <i
            key={choice ?? "off"}
            className="rslider-notch"
            aria-hidden="true"
            style={
              { "--at": choices.length > 1 ? i / (choices.length - 1) : 0 } as React.CSSProperties
            }
          />
        ))}
        <span className="rslider-knob" aria-hidden="true" />
      </div>
    </div>
  );
}
