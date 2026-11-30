// While a window is being resized, mark <html data-resizing> so the
// stylesheet can hold loops still and skip transitions for the drag: each
// frame is then only the new layout, with nothing easing in behind the edge.
// Nothing visible is switched off, so the drag never flickers.

const SETTLE_MS = 160;

export function installResizeQuiet(root: HTMLElement = document.documentElement): () => void {
  let timer = 0;
  const onResize = (): void => {
    if (!root.hasAttribute("data-resizing")) root.setAttribute("data-resizing", "");
    window.clearTimeout(timer);
    timer = window.setTimeout(() => root.removeAttribute("data-resizing"), SETTLE_MS);
  };
  window.addEventListener("resize", onResize);
  return () => {
    window.removeEventListener("resize", onResize);
    window.clearTimeout(timer);
    root.removeAttribute("data-resizing");
  };
}
