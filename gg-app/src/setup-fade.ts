import { prefersReducedMotion } from "./transcript-motion";

// AppKit fades the entire window. Opaque desktops fade only the page, once per handoff.
export function fadeSetupPage(
  element: HTMLElement | null,
  phase: "out" | "in",
): Animation | undefined {
  const root = document.documentElement;
  if (!element?.animate || root.classList.contains("platform-macos") || prefersReducedMotion())
    return;
  const leaving = phase === "out";
  const style = getComputedStyle(root);
  const duration = parseFloat(style.getPropertyValue(leaving ? "--dur-enter" : "--dur-row"));
  return element.animate(
    { opacity: leaving ? [1, 0] : [0, 1] },
    {
      duration: Number.isFinite(duration) ? duration : 0,
      easing: style.getPropertyValue(leaving ? "--ease-in" : "--ease-out").trim() || "ease",
      fill: leaving ? "forwards" : "none",
    },
  );
}
