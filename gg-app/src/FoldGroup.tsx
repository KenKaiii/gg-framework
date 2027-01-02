import { useRef, type HTMLAttributes, type ReactNode } from "react";
import { useFold } from "./sidebar-fold";

/**
 * A sidebar group that folds open and shut (sidebar-fold.ts): its rows fade
 * before the height closes, and after it opens. Shut, nothing is rendered, so
 * the trigger's `aria-controls` names a group only while it shows.
 */
export function FoldGroup({
  open,
  children,
  ...rest
}: {
  readonly open: boolean;
  readonly children: ReactNode;
} & HTMLAttributes<HTMLDivElement> &
  Record<`data-${string}`, string | undefined>): React.ReactElement | null {
  const ref = useRef<HTMLDivElement>(null);
  const phase = useFold(ref, open);
  if (phase === "closed") return null;
  const folding = phase === "opening" || phase === "closing" ? phase : undefined;
  return (
    <div ref={ref} {...rest} data-folding={folding} inert={phase === "closing" || undefined}>
      {children}
    </div>
  );
}
