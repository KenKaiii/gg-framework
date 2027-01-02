import { useEffect, useState, type ReactNode } from "react";
import { prefersReducedMotion } from "./transcript-motion";

/** Equal to `--dur-xfade` in App.css; scripts/motion-tokens.test.mjs enforces it. */
const XFADE_MS = 180;

/**
 * Swaps what it shows in place when `swapKey` changes: the old copy sits over
 * the new one and fades out while the new fades in, with no layout change (the
 * old copy is out of flow). Same key, same look. Reduced motion swaps at once.
 */
export function FadeSwap({
  swapKey,
  children,
  className,
  align = "start",
}: {
  readonly swapKey: string;
  readonly children: ReactNode;
  readonly className?: string;
  /** Which edge the old copy keeps to while the new one's width differs. */
  readonly align?: "start" | "end";
}): React.ReactElement {
  const [shown, setShown] = useState<{ key: string; node: ReactNode }>({
    key: swapKey,
    node: children,
  });
  const [leaving, setLeaving] = useState<{ key: string; node: ReactNode } | null>(null);
  if (shown.key !== swapKey) {
    setShown({ key: swapKey, node: children });
    setLeaving(prefersReducedMotion() ? null : shown);
  }
  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(() => setLeaving(null), XFADE_MS);
    return () => window.clearTimeout(t);
  }, [leaving]);
  return (
    <span className={`xfade${className ? ` ${className}` : ""}`} data-align={align}>
      {/* Each copy keeps its element, so a spinning mark doesn't start over as its fade ends. */}
      <span key={swapKey} className={leaving ? "xfade-in" : undefined}>
        {children}
      </span>
      {leaving && (
        <span key={leaving.key} className="xfade-out" aria-hidden="true">
          {leaving.node}
        </span>
      )}
    </span>
  );
}
