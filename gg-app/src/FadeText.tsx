import { useLayoutEffect, useRef, useState } from "react";

/**
 * One line of text that fades out at its end, instead of an ellipsis, only
 * when it doesn't fit. Width changes (a resized window) re-check it.
 */
export function FadeText({
  className,
  children,
}: {
  className: string;
  children: string;
}): React.ReactElement {
  const ref = useRef<HTMLSpanElement>(null);
  const [overflow, setOverflow] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = (): void => setOverflow(el.scrollWidth > el.clientWidth + 0.5);
    check();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [children]);
  return (
    <span ref={ref} className={`fade-text ${className}`} data-overflow={overflow || undefined}>
      {children}
    </span>
  );
}
