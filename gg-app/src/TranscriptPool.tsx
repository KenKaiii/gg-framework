import { Activity, memo, useCallback, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

interface Props {
  active: number;
  parked: readonly number[];
  suspended?: boolean;
  attach: (host: HTMLDivElement | null) => void;
  onScroll: () => void;
  onWheel: (event: WheelEvent) => void;
  children: ReactNode;
  footer?: ReactNode;
}

// Hidden activities can render at idle priority. Never feed them another session's props.
const Rows = memo(
  function Rows({ children }: { children: ReactNode; active: boolean }) {
    return children;
  },
  (_, next) => !next.active,
);

function View({
  active,
  attach,
  onScroll,
  onWheel,
  children,
  footer,
}: Omit<Props, "active" | "parked" | "suspended"> & { active: boolean }) {
  const [host] = useState(() => {
    const el = document.createElement("div");
    el.className = "transcript";
    // Detached controls must not dispatch through a stale React event delegation root.
    el.addEventListener(
      "click",
      (event) => {
        if (!el.isConnected) event.stopImmediatePropagation();
      },
      true,
    );
    return el;
  });
  // Attach before the portal's rows measure themselves, including on reactivation.
  const anchor = useCallback(
    (node: HTMLTemplateElement | null) => {
      if (!node) return;
      node.before(host);
      host.addEventListener("scroll", onScroll);
      host.addEventListener("wheel", onWheel, { passive: true });
      attach(host);
      return () => {
        attach(null);
        host.removeEventListener("scroll", onScroll);
        host.removeEventListener("wheel", onWheel);
        for (const animation of host.getAnimations?.({ subtree: true }) ?? []) animation.cancel();
        host.remove();
      };
    },
    [host, attach, onScroll, onWheel],
  );
  return (
    <>
      {active && <template ref={anchor} />}
      {createPortal(
        <>
          <Activity mode={active ? "visible" : "hidden"}>
            <Rows active={active}>{active ? children : null}</Rows>
          </Activity>
          {active && footer}
        </>,
        host,
      )}
    </>
  );
}

const PooledView = memo(View, (prev, next) => !prev.active && !next.active);

export function TranscriptPool({ active, parked, suspended = false, ...props }: Props) {
  return [...parked, active].map((key) => (
    <PooledView key={key} active={!suspended && key === active} {...props} />
  ));
}
