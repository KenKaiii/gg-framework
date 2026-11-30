import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** The shell's title row, open for a screen to fill (null outside the shell). */
export interface ShellHeadSlots {
  readonly title: HTMLElement | null;
  readonly trail: HTMLElement | null;
}

export const ShellHeadContext = createContext<ShellHeadSlots | null>(null);

/**
 * A screen's heading. Inside the Studio shell it goes into the shell's own
 * title row, the one a session's title uses, so it sits in the same place
 * with the sidebar shown or hidden. Outside it (tests, a bare window) it
 * draws the picker's own head row.
 */
export function ScreenHead({
  title,
  trail,
}: {
  readonly title: ReactNode;
  readonly trail?: ReactNode;
}): React.ReactElement | null {
  const slots = useContext(ShellHeadContext);
  if (slots) {
    return (
      <>
        {slots.title ? createPortal(title, slots.title) : null}
        {trail && slots.trail ? createPortal(trail, slots.trail) : null}
      </>
    );
  }
  return (
    <div className="picker-head" data-tauri-drag-region>
      {title}
      {trail}
    </div>
  );
}
