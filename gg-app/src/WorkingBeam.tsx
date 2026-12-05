import { lazy, Suspense, useEffect, useMemo, useState } from "react";

const BorderBeam = lazy(() =>
  import("border-beam").then((module) => ({ default: module.BorderBeam })),
);

/** How long after the message box appears the beam is set up, clear of a launch or an open. */
export const BEAM_WARM_MS = 2000;

const RADIUS_VAR = { md: "--radius-input", sm: "--radius-pill" } as const;

/** The surface's corner radius, given up front so the package never measures it and rewrites its stylesheet. */
function radiusOf(size: "md" | "sm"): number | undefined {
  if (typeof getComputedStyle !== "function") return undefined;
  const px = parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue(RADIUS_VAR[size]),
  );
  return Number.isFinite(px) && px > 0 ? px : undefined;
}

/** Decorative overlay: never wraps or remounts the editable field or its controls. */
export function WorkingBeam({
  active,
  size = "md",
}: {
  active: boolean;
  size?: "md" | "sm";
}): React.ReactElement | null {
  // Set up once, while idle, and kept: the package brings its own <style>, and
  // adding or removing a stylesheet restyles the whole window, a stall that
  // grew with the chat at every run's start and end. A run only flips `active`.
  const [kept, setKept] = useState(active);
  if (active && !kept) setKept(true);
  useEffect(() => {
    if (kept) return;
    const timer = window.setTimeout(() => setKept(true), BEAM_WARM_MS);
    return () => window.clearTimeout(timer);
  }, [kept]);
  const radius = useMemo(() => (kept ? radiusOf(size) : undefined), [kept, size]);
  if (!kept) return null;

  return (
    <Suspense fallback={null}>
      <BorderBeam
        className={`working-beam working-beam-${size}`}
        size={size}
        colorVariant="colorful"
        strength={0.7}
        theme="auto"
        active={active}
        borderRadius={radius}
        aria-hidden="true"
      >
        <div className="working-beam-surface" />
      </BorderBeam>
    </Suspense>
  );
}
