import { useLayoutEffect, useRef, type PointerEvent } from "react";
import type { ParentBridge } from "./bridge";

type Position = { x: number; y: number };
const POSITION_KEY = "gg-live-position";
const clamp = (n: number) => Math.min(1, Math.max(0, n));

function readPosition(): Position {
  try {
    const p = JSON.parse(sessionStorage.getItem(POSITION_KEY) ?? "null");
    if (Number.isFinite(p?.x) && Number.isFinite(p?.y)) return { x: clamp(p.x), y: clamp(p.y) };
  } catch {
    // Storage can be blocked in a third-party frame.
  }
  return { x: 1, y: 1 };
}

// Fractions of the free space keep the same anchor through a resize or minimise.
export function dragPosition(
  start: Position,
  dx: number,
  dy: number,
  roomX: number,
  roomY: number,
): Position {
  return {
    x: roomX > 0 ? clamp(start.x + dx / roomX) : start.x,
    y: roomY > 0 ? clamp(start.y + dy / roomY) : start.y,
  };
}

export function useFloatingChat(bridge: ParentBridge, ready: boolean) {
  const rootRef = useRef<HTMLDivElement>(null);
  const position = useRef<Position | null>(null);
  const drag = useRef<{ id: number; x: number; y: number; start: Position } | null>(null);
  const moved = useRef(false);
  const report = useRef(() => {});

  const place = (p: Position, save = true) => {
    position.current = p;
    const root = rootRef.current!;
    root.style.setProperty("--x", `${p.x * 100}%`);
    root.style.setProperty("--y", `${p.y * 100}%`);
    report.current();
    if (save) {
      try {
        sessionStorage.setItem(POSITION_KEY, JSON.stringify(p));
      } catch {
        // The position still lasts until reload.
      }
    }
  };

  useLayoutEffect(() => {
    const root = rootRef.current!;
    place(position.current ?? readPosition(), false);
    if (!ready) return;
    let last = "";
    let surfaces: NodeListOf<HTMLElement>;
    const measure = () => {
      const rect = root.getBoundingClientRect();
      let left = rect.left,
        top = rect.top,
        right = rect.right,
        bottom = rect.bottom;
      // The model list and usage cards are portaled outside the chat, on either side of it.
      for (const surface of surfaces) {
        const pop = surface.firstElementChild as HTMLElement | null;
        if (!pop || pop.style.visibility === "hidden") continue;
        left = Math.min(left, pop.offsetLeft - 16);
        top = Math.min(top, pop.offsetTop - 16);
        right = Math.max(right, pop.offsetLeft + pop.offsetWidth + 16);
        bottom = Math.max(bottom, pop.offsetTop + pop.offsetHeight + 16);
      }
      left = Math.max(0, Math.floor(left));
      top = Math.max(0, Math.floor(top));
      const width = Math.ceil(right) - left;
      const height = Math.ceil(bottom) - top;
      const key = `${left},${top},${width},${height}`;
      if (key === last) return;
      last = key;
      bridge.post({ type: "gg-live:size", left, top, width, height });
    };
    report.current = measure;
    const resize = new ResizeObserver(measure);
    const observe = () => {
      resize.disconnect();
      resize.observe(root);
      observer.disconnect();
      observer.observe(document.body, { childList: true });
      surfaces = document.querySelectorAll("body > .floating-surface");
      for (const surface of surfaces) {
        observer.observe(surface, { childList: true });
        const popup = surface.firstElementChild;
        if (popup) {
          resize.observe(popup);
          // The anchor can move after the resize event without changing the popup's size.
          observer.observe(popup, { attributes: true, attributeFilter: ["style"] });
        }
      }
      measure();
    };
    const observer = new MutationObserver(observe);
    observe();
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("resize", measure);
      resize.disconnect();
      observer.disconnect();
      report.current = () => {};
    };
  }, [bridge, ready]);

  const handle = {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (!e.isPrimary || e.button !== 0 || !position.current) return;
      if ((e.target as Element).closest("button") && e.currentTarget.tagName !== "BUTTON") return;
      moved.current = false;
      drag.current = { id: e.pointerId, start: position.current, x: e.clientX, y: e.clientY };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      const dx = e.clientX - d.x,
        dy = e.clientY - d.y;
      if (!moved.current && Math.hypot(dx, dy) < 4) return;
      moved.current = true;
      const root = rootRef.current!;
      place(
        dragPosition(
          d.start,
          dx,
          dy,
          innerWidth - root.offsetWidth,
          innerHeight - root.offsetHeight,
        ),
        false,
      );
    },
    onLostPointerCapture(e: PointerEvent<HTMLElement>) {
      if (drag.current?.id !== e.pointerId) return;
      drag.current = null;
      if (moved.current) place(position.current!);
    },
  };
  return { rootRef, place, handle, moved };
}
