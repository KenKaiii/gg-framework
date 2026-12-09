import { useEffect, type RefObject } from "react";

/** Pure: whether rows sit under the search (scrolled down) or under the foot (more below). */
export function frostEdges(el: Pick<HTMLElement, "scrollTop" | "scrollHeight" | "clientHeight">): {
  top: boolean;
  foot: boolean;
} {
  return {
    top: el.scrollTop > 1,
    foot: el.scrollHeight - el.clientHeight - el.scrollTop > 1,
  };
}

/**
 * Frosts the sidebar's search and foot while rows scroll under them, and keeps
 * `--side-foot-h` (layout pixels, so the app's zoom isn't applied twice) for
 * the list to clear the foot at its end. Written to the DOM, not state, so
 * scrolling never re-renders the sidebar.
 */
export function useSidebarFrost(
  nav: RefObject<HTMLElement | null>,
  scroll: RefObject<HTMLElement | null>,
  foot: RefObject<HTMLElement | null>,
  hasFoot: boolean,
): void {
  useEffect(() => {
    const n = nav.current;
    const s = scroll.current;
    if (!n || !s) return;
    let frame = 0;
    const apply = (): void => {
      frame = 0;
      const edges = frostEdges(s);
      n.toggleAttribute("data-frost-top", edges.top);
      n.toggleAttribute("data-frost-foot", edges.foot);
      n.style.setProperty("--side-foot-h", `${foot.current?.offsetHeight ?? 0}px`);
    };
    const schedule = (): void => {
      if (!frame) frame = requestAnimationFrame(apply);
    };
    apply();
    s.addEventListener("scroll", schedule, { passive: true });
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    resize?.observe(s);
    if (foot.current) resize?.observe(foot.current);
    // Rows coming and going change how far the list scrolls.
    const rows = typeof MutationObserver === "undefined" ? null : new MutationObserver(schedule);
    rows?.observe(s, { childList: true, subtree: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      s.removeEventListener("scroll", schedule);
      resize?.disconnect();
      rows?.disconnect();
    };
  }, [nav, scroll, foot, hasFoot]);
}
