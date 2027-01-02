import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { skipExit, withViewTransition } from "./view-transition";

// Keep the boundary mounted when the owner dismisses the menu or loses its data.
export function FloatingSurface({
  children,
}: {
  children: React.ReactElement | null | false;
}): React.ReactElement {
  const [retained, setRetained] = useState(children);
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const present = Boolean(children);
  const exiting = !present && Boolean(retained);
  const shell = useRef<HTMLSpanElement>(null);
  if (children && retained !== children) setRetained(children);

  useLayoutEffect(() => {
    const host = shell.current;
    if (present || !host?.firstElementChild) return;
    let disposed = false;
    const scoped = host.firstElementChild.matches(
      "body > .floating-surface > .pop-panel, .dropdown > .floating-surface > .dropdown-menu, .inputwrap > .floating-surface > .slash-menu",
    );
    const remove = (): void => {
      if (!disposed) setRetained(null);
    };
    const menu = host.firstElementChild;
    if (scoped && typeof menu.getAnimations === "function" && typeof menu.animate === "function") {
      if (skipExit()) return remove();
      // A close during entry starts at the current pose, not the fully open pose.
      const pose = getComputedStyle(menu);
      const opacity = pose.opacity;
      if (Number(opacity) < 1) {
        const transform = pose.transform;
        host.style.setProperty("--exit-opacity", opacity);
        host.style.setProperty("--exit-transform", transform);
      }
      host.setAttribute("data-live-exit", "");
      const name = menu.matches(".slash-menu") ? "menu-sink" : "pop-out";
      const animation = menu
        .getAnimations()
        .find((a) => "animationName" in a && a.animationName === name);
      if (animation) {
        // Start on dismissal: a pending compositor start can leave the menu frozen for several frames.
        if (animation.pending && animation.timeline === document.timeline)
          animation.startTime = performance.now();
        void animation.finished.then(remove, remove);
      } else remove();
      return () => {
        disposed = true;
        host.removeAttribute("data-live-exit");
        host.style.removeProperty("--exit-opacity");
        host.style.removeProperty("--exit-transform");
      };
    }
    const transition = withViewTransition(remove, true, scoped ? host : undefined);
    return () => {
      disposed = true;
      transition?.skipTransition();
    };
  }, [present]);

  return (
    <span
      ref={shell}
      className="floating-surface"
      data-exiting={exiting ? "" : undefined}
      inert={!present}
      aria-hidden={!present || undefined}
      style={{ "--floating-name": `gg-floating-${id}` } as CSSProperties}
      onClickCapture={(event) => {
        if (!present) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onKeyDownCapture={(event) => {
        if (!present) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      {children || retained}
    </span>
  );
}
