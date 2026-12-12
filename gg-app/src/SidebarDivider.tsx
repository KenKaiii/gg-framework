import {
  SIDE_MAX,
  SIDE_MIN,
  SIDE_STEP,
  clampSideWidth,
  setSidebarWidth,
  useSidebarWidth,
} from "./sidebar-width";

/** The session list's right edge: drag it, use the arrow keys, or double-click for the usual width (248). */
export function SidebarDivider(): React.ReactElement {
  const width = useSidebarWidth();

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    const win = el.closest<HTMLElement>(".studio-win");
    const x0 = e.clientX;
    let value = width;
    el.setPointerCapture?.(e.pointerId);
    el.dataset.drag = "";
    win?.setAttribute("data-dragging", "");
    // Only the custom property moves while dragging; the width is kept once let go.
    const move = (ev: PointerEvent): void => {
      value = clampSideWidth(width + (ev.clientX - x0));
      win?.style.setProperty("--side-w", `${value}px`);
    };
    const up = (): void => {
      delete el.dataset.drag;
      win?.removeAttribute("data-dragging");
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      setSidebarWidth(value);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  const onKeyDown = (e: React.KeyboardEvent): void => {
    const next =
      e.key === "ArrowLeft"
        ? width - SIDE_STEP
        : e.key === "ArrowRight"
          ? width + SIDE_STEP
          : e.key === "Home"
            ? SIDE_MIN
            : e.key === "End"
              ? SIDE_MAX
              : null;
    if (next === null) return;
    e.preventDefault();
    setSidebarWidth(next);
  };

  return (
    <div
      className="side-split"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the sidebar"
      aria-valuenow={width}
      aria-valuemin={SIDE_MIN}
      aria-valuemax={SIDE_MAX}
      title="Drag to resize, double-click to reset"
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={() => setSidebarWidth(null)}
    />
  );
}
