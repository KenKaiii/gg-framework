import { useLayoutEffect, type RefObject } from "react";

// The textarea's text metrics, copied onto the mirror so it wraps the same way.
const COPIED = [
  "boxSizing",
  "width",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "fontStyle",
  "fontVariant",
  "fontWeight",
  "fontStretch",
  "fontSize",
  "lineHeight",
  "fontFamily",
  "fontKerning",
  "fontVariantLigatures",
  "textAlign",
  "textTransform",
  "textIndent",
  "letterSpacing",
  "wordSpacing",
  "tabSize",
  "whiteSpace",
  "overflowWrap",
  "wordBreak",
] as const;

/**
 * How far from the textarea's left edge the character at `index` starts, in
 * layout px. Measured with offsets on a hidden copy placed beside the field,
 * so an app-wide CSS zoom applies to both and cancels out.
 */
export function caretLeft(el: HTMLTextAreaElement, index: number): number {
  const host = el.parentElement;
  if (!host) return 0;
  const style = getComputedStyle(el);
  const mirror = document.createElement("div");
  for (const key of COPIED) mirror.style[key] = style[key];
  mirror.style.position = "absolute";
  mirror.style.visibility = "hidden";
  mirror.style.pointerEvents = "none";
  mirror.style.top = "0";
  mirror.style.left = "0";
  mirror.style.overflow = "hidden";
  mirror.style.height = "auto";
  mirror.style.whiteSpace = "pre-wrap";
  mirror.textContent = el.value.slice(0, index);
  const mark = document.createElement("span");
  // A zero-width character still gets a box to measure, even at a line's end.
  mark.textContent = "​";
  mirror.appendChild(mark);
  host.appendChild(mirror);
  try {
    return el.clientLeft + mark.offsetLeft - el.scrollLeft;
  } finally {
    mirror.remove();
  }
}

/** `el`'s left edge inside `ancestor`, summed along the offset chain (layout px). */
export function offsetLeftWithin(el: HTMLElement, ancestor: HTMLElement): number {
  let x = 0;
  let node: HTMLElement | null = el;
  while (node && node !== ancestor) {
    x += node.offsetLeft;
    const parent = node.offsetParent as HTMLElement | null;
    // The chain skipped over the ancestor: it isn't positioned, so no answer.
    if (parent && !ancestor.contains(parent) && parent !== ancestor) return 0;
    if (parent && parent !== ancestor) x += parent.clientLeft;
    node = parent;
  }
  return node === ancestor ? x : 0;
}

// The composer menus' width; keep in step with `.slash-menu` in Studio.css.
const MENU_WIDTH = 320;

/**
 * Sets `--menu-x` on the message box to where its menu should start: the
 * caret x of `anchor` (the word that opened it), kept inside the box.
 */
export function useMenuAnchorX(
  boxRef: RefObject<HTMLElement | null>,
  anchor: number | null,
  text: string,
): void {
  useLayoutEffect(() => {
    const wrap = boxRef.current;
    const field = wrap?.querySelector<HTMLTextAreaElement>("textarea[data-composer-input]");
    // Keep the last x when a menu closes, so its exit animation doesn't jump left.
    if (anchor === null || !wrap || !field) return;
    // The menus are placed against the box's nearest positioned ancestor (the
    // deck's, when the box itself isn't positioned), so measure from there.
    const base =
      getComputedStyle(wrap).position === "static"
        ? ((wrap.offsetParent as HTMLElement | null) ?? wrap)
        : wrap;
    const boxLeft = base === wrap ? 0 : offsetLeftWithin(wrap, base);
    const x = offsetLeftWithin(field, base) + caretLeft(field, anchor);
    const width = Math.min(MENU_WIDTH, base.clientWidth);
    const max = Math.max(boxLeft, boxLeft + wrap.offsetWidth - width);
    wrap.style.setProperty("--menu-x", `${Math.round(Math.min(Math.max(boxLeft, x), max))}px`);
  }, [boxRef, anchor, text]);
}
