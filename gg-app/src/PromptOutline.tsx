import { memo, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Dropdown } from "./Dropdown";
import { Icon } from "./Icon";
import { viewportScale } from "./motion-geometry";
import { promptOutline, rangeStart, visiblePrompt } from "./prompt-outline";
import { distanceFromBottom } from "./transcript-pin";
import type { Item } from "./transcript-item";
import "./PromptOutline.css";

interface Props {
  items: readonly Item[];
  hidden: ReadonlySet<number>;
  scroller: RefObject<HTMLDivElement | null>;
  compactSlot: HTMLDivElement | null;
  onJump: (id: number) => void;
  onEarlier?: () => void;
}

export const PromptOutline = memo(function PromptOutline({
  items,
  hidden,
  scroller,
  compactSlot,
  onJump,
  onEarlier,
}: Props) {
  const prompts = useMemo(() => promptOutline(items, hidden), [items, hidden]);
  const rail = useRef<HTMLElement>(null);
  const [current, setCurrent] = useState(prompts.length - 1);
  const [capacity, setCapacity] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const keyboard = useRef(false);
  const show = prompts.length >= 5;
  useLayoutEffect(() => {
    const root = scroller.current;
    const track = rail.current;
    if (!show || !root || !track) return;
    const indices = new Map(prompts.map((p, i) => [p.id, i]));
    let rows: Element[] = [];
    let top = 0,
      bottom = 0;
    let previous = -1;
    const read = () => {
      const id = distanceFromBottom(root) <= 2 ? undefined : visiblePrompt(rows, top, bottom);
      const index = id === undefined ? prompts.length - 1 : (indices.get(id) ?? 0);
      if (index !== previous) setCurrent(index);
      previous = index;
    };
    const measure = () => {
      const rect = root.getBoundingClientRect();
      const scale = viewportScale(root, rect);
      const style = getComputedStyle(root);
      top = rect.top + (parseFloat(style.scrollPaddingTop) || 0) * scale;
      bottom = rect.bottom - (parseFloat(style.scrollPaddingBottom) || 0) * scale;
      const slots = Math.min(24, Math.floor(track.clientHeight / 24));
      setCapacity(parseFloat(style.paddingRight) >= 36 && slots >= 5 ? slots : 0);
      read();
    };
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    const refresh = () => {
      rows = Array.from(root.querySelectorAll("[data-prompt-id]"));
      resize?.disconnect();
      resize?.observe(track);
      resize?.observe(root);
      for (const row of root.children) resize?.observe(row);
      measure();
    };
    const changes = new MutationObserver(refresh);
    changes.observe(root, { childList: true });
    root.addEventListener("scroll", read, { passive: true });
    refresh();
    return () => {
      root.removeEventListener("scroll", read);
      changes.disconnect();
      resize?.disconnect();
    };
  }, [prompts, scroller, show]);

  const more = !!onEarlier || prompts.length > capacity;
  const count = more ? Math.max(0, capacity - 1) : prompts.length;
  const active = Math.max(0, Math.min(current, prompts.length - 1));
  const start = rangeStart(prompts.length, count, focus ?? active);
  const options = useMemo(
    () =>
      more
        ? [
            ...(onEarlier ? [{ value: "earlier", label: "Load earlier prompts" }] : []),
            ...prompts.map(({ id, label, reply }, i) => ({
              value: String(id),
              label: `${i + 1}. ${label}`,
              description: reply,
            })),
          ]
        : [],
    [prompts, more, onEarlier],
  );
  useLayoutEffect(() => {
    if (!keyboard.current || focus === null) return;
    keyboard.current = false;
    rail.current
      ?.querySelector<HTMLButtonElement>(`[data-index="${focus}"]`)
      ?.focus({ preventScroll: true });
  }, [focus]);
  if (!show) return null;
  const preview = hover ?? focus;
  const picker = more && (
    <div className="prompt-picker" title="Jump to a prompt">
      <Dropdown
        options={options}
        label="Jump to a prompt"
        value={String(prompts[active].id)}
        preferAbove
        allowReselect
        onChange={(value) => (value === "earlier" ? onEarlier?.() : onJump(Number(value)))}
      />
      <Icon name="list" size={14} />
    </div>
  );
  return (
    <nav
      className="prompt-outline"
      aria-label="Prompt outline"
      ref={rail}
      aria-hidden={!count || undefined}
    >
      {prompts.slice(start, start + count).map((prompt, i) => {
        const index = start + i;
        const distance = preview === null ? Infinity : Math.abs(index - preview);
        return (
          <button
            type="button"
            className="prompt-mark"
            key={prompt.id}
            data-index={index}
            aria-label={`Prompt ${index + 1} of ${prompts.length}: ${prompt.label}`}
            aria-current={index === active ? "location" : undefined}
            tabIndex={index === (focus ?? active) ? 0 : -1}
            data-near={distance <= 2 ? distance : undefined}
            onMouseEnter={() => setHover(index)}
            onMouseLeave={() => setHover(null)}
            onFocus={(e) => {
              if (e.currentTarget.matches(":focus-visible")) setFocus(index);
            }}
            onBlur={() => {
              if (!keyboard.current) setFocus(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.currentTarget.blur();
                setHover(null);
                return;
              }
              const next =
                e.key === "ArrowUp"
                  ? index - 1
                  : e.key === "ArrowDown"
                    ? index + 1
                    : e.key === "Home"
                      ? 0
                      : e.key === "End"
                        ? prompts.length - 1
                        : null;
              if (next === null) return;
              e.preventDefault();
              if (next < 0 || next >= prompts.length || next === index) return;
              keyboard.current = true;
              setHover(null);
              setFocus(next);
            }}
            onClick={() => onJump(prompt.id)}
          >
            <span className="prompt-tick" />
            {preview === index && (
              <span className="prompt-preview" aria-hidden="true">
                <span>
                  {index + 1} / {prompts.length}
                </span>
                <strong>{prompt.label}</strong>
                {prompt.reply && <span>{prompt.reply}</span>}
              </span>
            )}
          </button>
        );
      })}
      {count ? picker : compactSlot && createPortal(picker, compactSlot)}
    </nav>
  );
});
