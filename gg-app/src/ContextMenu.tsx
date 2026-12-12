import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { SolarIcon } from "./SolarIcon";

export interface MenuItem {
  readonly label: string;
  readonly icon?: ReactNode;
  /** A single letter that picks the item while the menu is open. */
  readonly keyHint?: string;
  /** Shown but can't be picked; `title` says why. */
  readonly disabled?: boolean;
  readonly title?: string;
  /** One of a set of choices: a radio item, ticked when it is the current one. */
  readonly checked?: boolean;
  readonly onSelect: () => void;
}
/** An item, or `"sep"` for a divider between groups. */
export type MenuEntry = MenuItem | "sep";

interface MenuState {
  readonly x: number;
  readonly y: number;
  readonly label: string;
  readonly entries: readonly MenuEntry[];
  readonly returnTo: HTMLElement | null;
  readonly fromKeyboard: boolean;
  /** Opened from a button: the menu hangs under it, right edges lined up. */
  readonly underEnd: boolean;
}

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** The app's main panel, else the window: a menu never spills past the panel it opened in. */
function boundsOf(el: HTMLElement | null): Box {
  const panel = el?.closest(".studio-main")?.getBoundingClientRect();
  return panel ?? { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
}

const EDGE = 8;
/** Items that can be picked, plain and radio alike. */
const ENABLED_ITEMS = "[role='menuitem']:not(:disabled), [role='menuitemradio']:not(:disabled)";

/**
 * A right-click menu: icon, words and a letter key per item, groups split by
 * dividers. Arrow keys move, Enter or the letter picks, Escape and any click
 * outside close it.
 */
export function useContextMenu(): {
  readonly open: (
    event: React.MouseEvent,
    label: string,
    entries: readonly MenuEntry[],
    opts?: { readonly under?: boolean },
  ) => void;
  readonly menu: React.ReactElement | null;
} {
  const [state, setState] = useState<MenuState | null>(null);
  const open = useCallback(
    (
      event: React.MouseEvent,
      label: string,
      entries: readonly MenuEntry[],
      opts?: { readonly under?: boolean },
    ) => {
      event.preventDefault();
      event.stopPropagation();
      const target = event.currentTarget as HTMLElement;
      // From the keyboard (Shift+F10) there's no pointer: open under the row.
      let { clientX: x, clientY: y } = event;
      const fromKeyboard = x === 0 && y === 0;
      const underEnd = opts?.under === true;
      if (underEnd) {
        const r = target.getBoundingClientRect();
        x = r.right;
        y = r.bottom + EDGE / 2;
      } else if (fromKeyboard) {
        const r = target.getBoundingClientRect();
        x = r.left + EDGE * 2;
        y = r.bottom;
      }
      setState({ x, y, label, entries, returnTo: target, fromKeyboard, underEnd });
    },
    [],
  );
  const close = useCallback((refocus: boolean) => {
    setState((prev) => {
      if (refocus) prev?.returnTo?.focus();
      return null;
    });
  }, []);
  return {
    open,
    menu: state ? <ContextMenu state={state} onClose={close} /> : null,
  };
}

function ContextMenu({
  state,
  onClose,
}: {
  readonly state: MenuState;
  readonly onClose: (refocus: boolean) => void;
}): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const box = boundsOf(state.returnTo);
    const x = state.underEnd ? state.x - width : state.x;
    setPos({
      left: Math.max(box.left + EDGE, Math.min(x, box.right - width - EDGE)),
      top: Math.max(box.top + EDGE, Math.min(state.y, box.bottom - height - EDGE)),
    });
    // Mouse: nothing lit until pointed at; keyboard: start on the first item.
    if (state.fromKeyboard) el.querySelector<HTMLElement>(ENABLED_ITEMS)?.focus();
    else el.focus();
  }, [state]);

  useLayoutEffect(() => {
    const outside = (e: Event): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose(false);
    };
    const gone = (): void => onClose(false);
    document.addEventListener("mousedown", outside, true);
    document.addEventListener("contextmenu", outside, true);
    document.addEventListener("scroll", gone, true);
    window.addEventListener("blur", gone);
    window.addEventListener("resize", gone);
    return () => {
      document.removeEventListener("mousedown", outside, true);
      document.removeEventListener("contextmenu", outside, true);
      document.removeEventListener("scroll", gone, true);
      window.removeEventListener("blur", gone);
      window.removeEventListener("resize", gone);
    };
  }, [onClose]);

  const pick = (item: MenuItem): void => {
    onClose(false);
    item.onSelect();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      e.stopPropagation();
      onClose(true);
      return;
    }
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(ENABLED_ITEMS));
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      const i = items.indexOf(document.activeElement as HTMLElement);
      const next =
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? items.length - 1
            : (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
      return;
    }
    if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const hit = state.entries.find(
        (x): x is MenuItem =>
          x !== "sep" && !x.disabled && x.keyHint?.toLowerCase() === e.key.toLowerCase(),
      );
      if (hit) {
        e.preventDefault();
        pick(hit);
      }
    }
  };

  return createPortal(
    <div
      ref={ref}
      className="ctx-menu"
      role="menu"
      aria-label={state.label}
      tabIndex={-1}
      style={pos ? { left: pos.left, top: pos.top } : { left: state.x, top: state.y, opacity: 0 }}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      {state.entries.map((entry, i) =>
        entry === "sep" ? (
          <div key={`sep-${i}`} className="ctx-sep" role="separator" />
        ) : (
          <button
            key={`${i}:${entry.label}`}
            type="button"
            role={entry.checked === undefined ? "menuitem" : "menuitemradio"}
            aria-checked={entry.checked}
            className="ctx-item"
            data-dust="off"
            disabled={entry.disabled}
            title={entry.title}
            onClick={() => pick(entry)}
          >
            <span className="ctx-icon" aria-hidden="true">
              {entry.checked === undefined
                ? entry.icon
                : entry.checked && <SolarIcon name="check" />}
            </span>
            <span className="ctx-label">{entry.label}</span>
            {entry.keyHint && (
              <kbd className="ctx-key" aria-hidden="true">
                {entry.keyHint}
              </kbd>
            )}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}
