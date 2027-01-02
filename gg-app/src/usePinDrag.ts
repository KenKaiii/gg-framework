import { useEffect, useRef } from "react";
import { playSound } from "./sounds";

/** Spread on each pinned item (a row, or a project's whole group). */
export interface PinItemProps {
  readonly "data-pin-key": string;
  readonly "data-pin-group": string;
}

/** Spread on the item's button: drag it, or Alt+Up/Down while focused. */
export interface PinHandleProps {
  readonly "aria-keyshortcuts": string;
  readonly onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  readonly onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  readonly onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
  readonly onPointerCancel: () => void;
  readonly onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void;
}

export type PinMove = (group: string, key: string, target: string, after: boolean) => void;

/** How far the pointer travels before a press becomes a drag. */
const SLOP = 4;
/** How far into a neighbour the dragged item's edge goes before they swap. */
const SWAP_INTO = 16;
/** The dropped item gliding into its slot (Studio.css `[data-settling]`). */
const SETTLE_MS = 180;
/** When that ease-out glide looks landed: the set-down sound plays then. */
const LANDS_S = 0.09;

interface Press {
  readonly key: string;
  readonly group: string;
  readonly pointer: number;
  readonly y: number;
  live: boolean;
  /** Set once the drag starts: the group's items, where each sat, and how much room each takes. */
  peers: HTMLElement[];
  tops: number[];
  slots: number[];
  self: number;
  /** Where the dragged item would land, as an index into `peers`. */
  at: number;
}

/** The pins sharing a group with `el`, in the order they're listed. */
function peersOf(el: HTMLElement, group: string): HTMLElement[] {
  const box = el.closest<HTMLElement>("[data-pin-key]")?.parentElement;
  if (!box) return [];
  return [...box.children].filter(
    (c): c is HTMLElement => c instanceof HTMLElement && c.dataset.pinGroup === group,
  );
}

/** The drag ends in a click on the row it started on; that click must not open it. */
function swallowNextClick(): void {
  const stop = (e: MouseEvent): void => {
    e.stopPropagation();
    e.preventDefault();
  };
  window.addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", stop, true), 0);
}

const reducedMotion = (): boolean =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/**
 * Pure: the slot an item dragged `dy` px from slot `self` lands in. Items can
 * be tall (a project lists its sessions), so a neighbour gives way once the
 * dragged edge is a little way into it, not at its middle.
 */
export function landingSlot(
  tops: readonly number[],
  slots: readonly number[],
  self: number,
  dy: number,
): number {
  const top = tops[self]! + dy;
  const bottom = top + slots[self]!;
  const into = (i: number): number => Math.min(slots[i]! / 2, SWAP_INTO);
  const last = tops.length - 1;
  let at = self;
  while (at < last && bottom > tops[at + 1]! + into(at + 1)) at++;
  if (at > self) return at;
  while (at > 0 && top < tops[at - 1]! + slots[at - 1]! - into(at - 1)) at--;
  return at;
}

/** Distance the dragged item travels to sit in slot `at`. */
function offsetTo(p: Press, at: number): number {
  let d = 0;
  for (let i = p.self + 1; i <= at; i++) d += p.slots[i]!;
  for (let i = at; i < p.self; i++) d -= p.slots[i]!;
  return d;
}

/**
 * Reorder pinned items by dragging them: the item lifts and follows the
 * pointer, the others slide aside to show where it lands, and it glides into
 * place on release. Pointer events, not HTML5 drag and drop: Tauri's native
 * file-drop handler swallows HTML5 drags on Windows. Styles are set directly
 * on the nodes so a drag doesn't re-render the sidebar every frame.
 */
export function usePinDrag(onMove: PinMove): {
  readonly item: (group: string, key: string) => PinItemProps;
  readonly handle: (group: string, key: string) => PinHandleProps;
} {
  const press = useRef<Press | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** Put every node back as React left it. */
  const reset = (p: Press): void => {
    const box = p.peers[0]?.parentElement;
    // No glide back: the new order is already in the DOM, or nothing moved.
    box?.setAttribute("data-pin-instant", "");
    for (const el of p.peers) {
      el.style.transform = "";
      el.removeAttribute("data-dragging");
      el.removeAttribute("data-settling");
    }
    box?.removeAttribute("data-pin-sorting");
    document.documentElement.classList.remove("pin-grabbing");
    requestAnimationFrame(() => box?.removeAttribute("data-pin-instant"));
  };

  /** Glide the item to slot `at`, then commit (or just tidy up when it's home). */
  const settle = (p: Press, at: number, commit: boolean): void => {
    press.current = null;
    document.documentElement.classList.remove("pin-grabbing");
    playSound("drop", reducedMotion() ? 0 : LANDS_S);
    const el = p.peers[p.self]!;
    el.setAttribute("data-settling", "");
    el.style.transform = `translateY(${offsetTo(p, at)}px)`;
    if (!commit) p.peers.forEach((peer, i) => i !== p.self && (peer.style.transform = ""));
    timer.current = setTimeout(
      () => {
        timer.current = null;
        if (commit && at !== p.self) {
          onMove(p.group, p.key, p.peers[at]!.dataset.pinKey!, at > p.self);
        }
        reset(p);
      },
      reducedMotion() ? 0 : SETTLE_MS,
    );
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const p = press.current;
      if (e.key !== "Escape" || !p?.live) return;
      e.preventDefault();
      e.stopPropagation();
      swallowNextClick();
      settle(p, p.self, false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (timer.current) clearTimeout(timer.current);
      const p = press.current;
      if (p?.live) reset(p);
    };
    // settle/reset only touch refs and DOM nodes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = (p: Press, el: HTMLElement, pointer: number): void => {
    const peers = peersOf(el, p.group);
    const self = peers.findIndex((n) => n.dataset.pinKey === p.key);
    if (self < 0) return;
    p.live = true;
    p.peers = peers;
    p.self = p.at = self;
    p.tops = peers.map((n) => n.getBoundingClientRect().top);
    p.slots = peers.map((n) => {
      const s = getComputedStyle(n);
      return (
        n.getBoundingClientRect().height + parseFloat(s.marginTop) + parseFloat(s.marginBottom)
      );
    });
    try {
      el.setPointerCapture(pointer);
    } catch {
      // No capture (pointer already gone): the drag still tracks over the list.
    }
    peers[0]!.parentElement?.setAttribute("data-pin-sorting", "");
    peers[self]!.setAttribute("data-dragging", "");
    document.documentElement.classList.add("pin-grabbing");
    playSound("lift");
  };

  const item = (group: string, key: string): PinItemProps => ({
    "data-pin-key": key,
    "data-pin-group": group,
  });

  const handle = (group: string, key: string): PinHandleProps => ({
    "aria-keyshortcuts": "Alt+ArrowUp Alt+ArrowDown",
    onPointerDown: (e) => {
      if (e.button !== 0 || e.ctrlKey || press.current || timer.current) return;
      press.current = {
        key,
        group,
        pointer: e.pointerId,
        y: e.clientY,
        live: false,
        peers: [],
        tops: [],
        slots: [],
        self: -1,
        at: -1,
      };
    },
    onPointerMove: (e) => {
      const p = press.current;
      if (!p || p.pointer !== e.pointerId) return;
      if (!p.live) {
        if (Math.abs(e.clientY - p.y) < SLOP) return;
        start(p, e.currentTarget, e.pointerId);
        if (!p.live) return;
      }
      const last = p.peers.length - 1;
      // Held within the group: it can't be dragged off the end of Pinned.
      const dy = Math.min(Math.max(e.clientY - p.y, offsetTo(p, 0)), offsetTo(p, last));
      p.peers[p.self]!.style.transform = `translateY(${dy}px)`;
      const at = landingSlot(p.tops, p.slots, p.self, dy);
      if (at === p.at) return;
      p.at = at;
      playSound("slot");
      const room = p.slots[p.self]!;
      p.peers.forEach((peer, i) => {
        if (i === p.self) return;
        const shift = i > p.self && i <= at ? -room : i < p.self && i >= at ? room : 0;
        peer.style.transform = shift ? `translateY(${shift}px)` : "";
      });
    },
    onPointerUp: (e) => {
      const p = press.current;
      if (!p || p.pointer !== e.pointerId) return;
      if (p.live) {
        swallowNextClick();
        settle(p, p.at, true);
      } else press.current = null;
    },
    onPointerCancel: () => {
      const p = press.current;
      if (p?.live) settle(p, p.self, false);
      else press.current = null;
    },
    onKeyDown: (e) => {
      if (!e.altKey || e.metaKey || e.ctrlKey) return;
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      const down = e.key === "ArrowDown";
      const peers = peersOf(e.currentTarget, group);
      const self = peers.findIndex((el) => el.dataset.pinKey === key);
      const target = peers[down ? self + 1 : self - 1]?.dataset.pinKey;
      if (self < 0 || !target) return;
      const box = peers[self]!.parentElement;
      onMove(group, key, target, down);
      // Moving a focused node in the DOM can drop its focus: put it back, and
      // flash the row so the move reads.
      requestAnimationFrame(() => {
        const moved = [...(box?.children ?? [])].find(
          (c): c is HTMLElement => c instanceof HTMLElement && c.dataset.pinKey === key,
        );
        (moved?.matches("button") ? moved : moved?.querySelector("button"))?.focus();
        if (!moved || reducedMotion()) return;
        moved.removeAttribute("data-moved");
        void moved.offsetWidth;
        moved.setAttribute("data-moved", "");
        setTimeout(() => moved.removeAttribute("data-moved"), 600);
      });
    },
  });

  return { item, handle };
}
