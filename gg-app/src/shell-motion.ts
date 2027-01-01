import { viewportScale } from "./motion-geometry";
import { prefersReducedMotion } from "./transcript-motion";

// The shell's own moves: the sidebar sliding in or out beside the panel, and a
// side panel taking the whole room or giving it back. The new layout is
// committed at once; each part then starts from where it was last seen.

// Mirrored by scripts/motion-tokens.test.mjs: the sidebar and panel expansion.
const SIDEBAR_MS = 180;
const PANEL_IN_MS = 200;
const PANEL_OUT_MS = 200;
const EASING = "cubic-bezier(0.28, 0.08, 0.28, 1)";
const LATE_MS = 400;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Parts that only change place: each keeps the edges it's aligned to. */
const MARKS: readonly { sel: string; right?: boolean; top?: boolean }[] = [
  { sel: ":is(.lstrip, .wtop) > .ghost" },
  { sel: ":is(.lstrip, .wtop) > .session-nav" },
  { sel: ":is(.lstrip, .wtop) > .head-keys" },
  { sel: ".head-title, .wtitle" },
  { sel: ".head-trail, .wtrail", right: true },
  { sel: ".open-tabs > .open-track" },
  { sel: ".open-tabs > .head-keys", right: true },
  { sel: ".studio-aside-panel > .pv", top: true },
];
/** What the panel shows, for fading it without fading the panel: a faded box loses the blurs inside it. */
const CHAT = [
  ".studio-main > :is(.transcript-frame, .dock, .play-page)",
  ".head-title, .wtitle",
  ".head-trail, .wtrail",
];
const FADE_OUT: Keyframe[] = [{ opacity: 1 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }];
const SCROLLERS = ".studio-main :is(.transcript, .picker-list)";

type ReadBox = (el: HTMLElement | null) => Box | null;

interface Shot {
  box: ReadBox;
  docked: boolean;
  expanded: boolean;
  asideOpen: boolean;
  ship: Box | null;
  main: Box | null;
  aside: Box | null;
  marks: (Box | null)[];
  fades?: Map<Element, number>;
  /** How much of the list shows beside the rail, in px. */
  list: number;
  /** How solid the chat's grey is under the rail and list: 0 beside the list, 1 without it. */
  shade: number;
  asidePad: string;
  chatScroll: number;
  /** Moving the list to its other place resets these. */
  listScroll: number;
  focused: HTMLElement | null;
  /** The hidden list's projects in the rail, and where: they leave with the rail they're in. */
  strip: { el: HTMLElement; at: Box } | null;
}

export interface ShellMotion {
  /** Just before the DOM changes: where everything is now, mid-move included. */
  capture: (win: HTMLElement) => void;
  /** Just after, before paint: move there from the captured places. */
  play: (win: HTMLElement) => void;
  cancel: () => void;
}

const part = (win: HTMLElement, sel: string): HTMLElement | null =>
  win.querySelector<HTMLElement>(sel);
const listOf = (win: HTMLElement): HTMLElement | null => part(win, ".side-host > *");
const px = (n: number): string => `${Math.round(n * 100) / 100}px`;
const inFlow = (el: HTMLElement): boolean => getComputedStyle(el).position !== "absolute";
const margins = (was: Box, is: Box, left: number, right: number): string =>
  [was.top - is.top, right, is.bottom - was.bottom, left].map(px).join(" ");

export function createShellMotion(): ShellMotion {
  let shot: Shot | null = null;
  // The sidebar's move and the side panel's own can overlap: each ends its own.
  type Move = "dock" | "panel" | "split";
  const ends: Record<Move, (() => void) | null> = {
    split: null,
    dock: null,
    panel: null,
  };

  const reader = (win: HTMLElement): ReadBox => {
    const scale = viewportScale(win, win.getBoundingClientRect());
    return (el) => {
      if (!el?.getClientRects().length) return null;
      const r = el.getBoundingClientRect();
      return {
        left: r.left / scale,
        top: r.top / scale,
        right: r.right / scale,
        bottom: r.bottom / scale,
      };
    };
  };
  const shadeOf = (win: HTMLElement): number =>
    win.dataset.shellDock
      ? Number(getComputedStyle(part(win, ".shell-shade") ?? win).opacity)
      : win.dataset.layout === "open"
        ? 0
        : 1;

  const read = (win: HTMLElement, destination = false): Shot => {
    const box = reader(win);
    const main = part(win, ".studio-main");
    const list = destination ? null : listOf(win);
    const docked = win.dataset.layout === "open";
    // The list stays anchored; only its visible window changes size on a reversal.
    const reveal = win.dataset.shellDock === "hide" ? ".peek" : ".lcol .side-slot";
    const visible = destination ? null : (box(part(win, reveal)) ?? box(list));
    const panel = part(win, ".studio-aside-panel");
    const scroller = part(win, SCROLLERS);
    const active = document.activeElement;
    const strip = destination ? null : part(win, ".rail-host > .proj-strip");
    const stripBox = box(strip);
    return {
      box,
      docked,
      expanded: win.hasAttribute("data-expanded"),
      asideOpen: part(win, ".studio-aside[data-open]") !== null,
      ship: destination ? null : box(part(win, ".ship-host .git-ship")),
      main: box(main),
      aside: box(part(win, ".studio-aside")),
      // Marks ride on the starting geometry; their final coordinates are never used.
      marks: destination ? [] : MARKS.map(({ sel }) => box(part(win, sel))),
      fades:
        !destination && ends.panel
          ? new Map(
              Array.from(win.querySelectorAll(CHAT.join(",")), (el) => [
                el,
                Number(getComputedStyle(el).opacity),
              ]),
            )
          : undefined,
      list:
        visible && (docked || win.dataset.shellDock === "hide") ? visible.right - visible.left : 0,
      shade: destination ? 0 : shadeOf(win),
      asidePad: panel ? getComputedStyle(panel).padding : "0px",
      chatScroll: destination ? 0 : (scroller?.scrollTop ?? 0),
      listScroll: list?.querySelector(".side-scroll")?.scrollTop ?? 0,
      focused: active instanceof HTMLElement && list?.contains(active) ? active : null,
      strip: strip && stripBox ? { el: strip, at: stripBox } : null,
    };
  };

  /** Run one move: `data-shell-<kind>` is on for as long as its animations are. */
  const run = (
    win: HTMLElement,
    kind: Move,
    name: string,
    begin: (add: (el: Element | null, frames: Keyframe[]) => void) => void,
    undo?: () => void,
  ): void => {
    const attr = `data-shell-${kind}`;
    const timing = {
      ...(kind === "split" && { fill: "both" }),
      duration: kind !== "panel" ? SIDEBAR_MS : name === "expand" ? PANEL_IN_MS : PANEL_OUT_MS,
      easing: EASING,
    } satisfies KeyframeAnimationOptions;
    const flights: Animation[] = [];
    win.setAttribute(attr, name);
    begin((el, frames) => {
      if (el) flights.push(el.animate(frames, timing));
    });
    let late = 0;
    const end = (): void => {
      if (ends[kind] !== end) return;
      ends[kind] = null;
      window.clearTimeout(late);
      // Writing back the same scrollTop loses a pixel in zoomed WebKit.
      const scroller = kind === "split" ? null : part(win, SCROLLERS);
      const top = scroller?.scrollTop ?? 0;
      // Settled with every transition still off, so none starts from where the move ended.
      if (name !== "overlay") win.setAttribute(attr, "end");
      for (const flight of flights) flight.cancel();
      undo?.();
      for (const el of [part(win, ".peek"), part(win, ".studio-aside")])
        if (el) void getComputedStyle(el).width;
      if (scroller) scroller.scrollTop = top;
      win.removeAttribute(attr);
    };
    ends[kind] = end;
    const clock = flights[0];
    if (!clock) return end();
    clock.onfinish = end;
    // WebKit counts setup against the animation. Don't skip the opening frames on a cold toggle.
    if (kind !== "panel" && clock.ready) {
      void clock.ready.then(
        () => {
          if (ends[kind] !== end || typeof clock.currentTime !== "number") return;
          const frame = 1000 / 60;
          if (clock.currentTime > frame) {
            for (const flight of flights) flight.currentTime = frame;
          }
        },
        () => {},
      );
    }
    // A window hidden mid-move draws no frames.
    late = window.setTimeout(end, timing.duration + LATE_MS);
  };

  // Travel above both clips. Leave the slot's space reserved so its neighbours stay still.
  const moveShip = (
    win: HTMLElement,
    from: Shot,
    add: (el: Element | null, frames: Keyframe[]) => void,
  ): (() => void) | undefined => {
    const host = part(win, ".ship-slot > .ship-host");
    const slot = host?.parentElement;
    if (!from.ship || !host || !slot || !host.querySelector(".git-ship")) return;
    const at = from.box(host);
    const origin = from.box(win);
    if (!at || !origin || at.right <= at.left) return;
    const x = from.ship.left - at.left;
    const y = from.ship.top - at.top;
    if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) return;
    slot.style.width = px(at.right - at.left);
    host.style.left = px(at.left - origin.left);
    host.style.top = px(at.top - origin.top);
    win.append(host);
    add(host, [{ transform: `translate(${px(x)}, ${px(y)})` }, { transform: "none" }]);
    return () => {
      const focus = document.activeElement;
      if (host.parentElement === win) slot.append(host);
      slot.style.removeProperty("width");
      host.style.removeProperty("left");
      host.style.removeProperty("top");
      if (focus instanceof HTMLElement && host.contains(focus))
        focus.focus({ preventScroll: true });
    };
  };

  const playSplit = (win: HTMLElement, from: Shot): void => {
    const aside = part(win, ".studio-aside");
    const panel = part(win, ".studio-aside-panel");
    if (!aside || !panel || !from.aside) return;
    const overlay = aside.hasAttribute("data-overlay");
    const opening = aside.hasAttribute("data-open");
    if (overlay && !from.ship) return;
    const left = from.aside.left;
    let land: (() => void) | undefined;
    run(
      win,
      "split",
      overlay ? "overlay" : "slide",
      (add) => {
        const bounds = from.box(panel);
        land = moveShip(win, from, add);
        if (!overlay && bounds) {
          const full = bounds.right - bounds.left;
          if (!full) return;
          const start = Math.max(0, Math.min(full, bounds.right - left));
          const end = opening ? full : 0;
          const edges = [start, end];
          // Opposing translations move the clip, not the files, tabs or buttons inside it.
          add(
            aside,
            edges.map((n) => ({
              transform: `translateX(${px(full - n)})`,
              opacity: n / full,
            })),
          );
          add(
            panel,
            edges.map((n) => ({ transform: `translateX(${px(n - full)})` })),
          );
          // Stop at the left gutter when a compact split needs to wrap the text at rest.
          const column = edges.map((n) => {
            const shift = `min(${px(n / 2)}, var(--gutter) - var(--rail))`;
            return {
              translate: `calc(-1 * ${shift}) 0`,
              clipPath: `inset(calc(-1 * var(--space-12)) calc(${px(n)} - ${shift}) calc(-1 * var(--space-12)) 0)`,
            };
          });
          for (const el of win.querySelectorAll(
            ".studio-main > :is(.transcript-frame, .dock, .play-page)",
          ))
            add(el, column);
          if (win.hasAttribute("data-overlay-head")) {
            add(
              part(win, ".studio-head, .wtop"),
              edges.map((n) => ({ right: px(n) })),
            );
          }
          if (!opening)
            add(part(win, ".head-trail, .wtrail"), [
              { opacity: 0 },
              { opacity: 0, offset: 0.75 },
              { opacity: 1 },
            ]);
        }
      },
      () => land?.(),
    );
  };

  const playDock = (win: HTMLElement, from: Shot, to: Shot): void => {
    const { box } = to;
    const main = part(win, ".studio-main");
    const aside = part(win, ".studio-aside");
    const panel = part(win, ".studio-aside-panel");
    const list = box(listOf(win));
    const fullList = list ? list.right - list.left : 0;
    const railBox = box(part(win, ".rail"));
    const rail = railBox ? railBox.right : 0;
    const fit = from.asideOpen && to.asideOpen;
    const split = fit && aside && inFlow(aside);
    // Its own node, already out of React's hands, so its canvases keep their picture.
    const strip = from.strip && !from.strip.el.isConnected ? from.strip : null;
    run(
      win,
      "dock",
      to.docked ? "show" : "hide",
      (add) => {
        add(part(win, ".shell-shade"), [
          { width: px(rail + from.list), opacity: from.shade },
          { width: px(rail + (to.docked ? fullList : 0)), opacity: to.docked ? 0 : 1 },
        ]);
        if (strip) {
          strip.el.inert = true;
          Object.assign(strip.el.style, {
            position: "absolute",
            left: px(strip.at.left),
            top: px(strip.at.top),
            width: px(strip.at.right - strip.at.left),
            height: px(strip.at.bottom - strip.at.top),
            animation: "none",
          });
          win.append(strip.el);
          add(strip.el, FADE_OUT);
        }
        const reveal = part(win, to.docked ? ".lcol .side-slot" : ".peek");
        add(reveal, [
          { width: px(from.list), opacity: fullList ? from.list / fullList : 0 },
          { width: px(to.docked ? fullList : 0), opacity: to.docked ? 1 : 0 },
        ]);
        // What the list has given up of its room so far already moved the panel's edge.
        const given = to.docked ? fullList - from.list : 0;
        if (main && from.main && to.main) {
          const left = from.main.left - to.main.left + given;
          const right = split ? 0 : to.main.right - from.main.right;
          add(main, [{ margin: margins(from.main, to.main, left, right) }, { margin: "0px" }]);
        }
        if (fit && aside && from.aside && to.aside) {
          const was = from.aside;
          const is = to.aside;
          // A former overlay still covers part of the chat at the start of a split.
          const covered = from.main ? Math.max(0, from.main.right - was.left) : 0;
          const overlap = split ? covered : 0;
          if (!split && from.main && to.main) {
            // The chat and the slot both resize here. Only their intersection is hidden.
            add(main, [
              { "--shell-cut": px(covered) },
              { "--shell-cut": px(to.main.right - is.left) },
            ]);
          } else if (overlap > 0) {
            add(main, [{ "--shell-cut": px(overlap) }, { "--shell-cut": "0px" }]);
            add(part(win, ".wtop"), [
              { marginRight: px(is.left - was.left) },
              { marginRight: "0px" },
            ]);
          }
          aside.setAttribute("data-fit", "");
          add(aside, [
            {
              width: px(was.right - was.left),
              margin: margins(was, is, -overlap, is.right - was.right),
            },
            { width: px(is.right - is.left), margin: "0px" },
          ]);
        }
        if (fit && panel && from.asidePad !== to.asidePad)
          add(panel, [{ padding: from.asidePad }, { padding: to.asidePad }]);
        moveMarks(win, from, add);
      },
      () => {
        aside?.removeAttribute("data-fit");
        strip?.el.remove();
      },
    );
  };

  /** Read with everything else already at its start, so a part that rides on a moving one isn't moved twice. */
  const moveMarks = (
    win: HTMLElement,
    from: Shot,
    add: (el: Element | null, frames: Keyframe[]) => void,
  ): void => {
    // Zoom is constant within a synchronous commit; coordinates still come from the live layout.
    const moves = MARKS.map(({ sel, right, top }, i) => {
      const el = part(win, sel);
      const was = from.marks[i];
      if (!el || !was) return null;
      const is = from.box(el);
      if (!is) return null;
      const x = right ? was.right - is.right : was.left - is.left;
      const y = top ? was.top - is.top : (was.top + was.bottom - is.top - is.bottom) / 2;
      if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) return null;
      const margin = el.matches(".open-track, .head-title, .wtitle")
        ? parseFloat(getComputedStyle(el).marginLeft) || 0
        : null;
      return { el, x, y, margin };
    });
    for (const move of moves) {
      if (!move) continue;
      const { el, x, y, margin } = move;
      // Reserve the offset in flex layout so a long title never paints over the actions.
      if (margin !== null)
        add(el, [
          { marginLeft: px(margin + x), translate: `0px ${px(y)}` },
          { marginLeft: px(margin), translate: "0px 0px" },
        ]);
      else if (el.matches(".head-trail, .head-keys"))
        add(el, [
          { left: px(x), top: px(y) },
          { left: "0px", top: "0px" },
        ]);
      else add(el, [{ translate: `${px(x)} ${px(y)}` }, { translate: "0px 0px" }]);
    }
  };

  const playPanel = (win: HTMLElement, from: Shot, to: Shot): void => {
    const main = part(win, ".studio-main");
    const aside = part(win, ".studio-aside");
    const body = to.box(part(win, ".wbody"));
    if (!main || !aside || !body || !from.aside) {
      win.removeAttribute("data-shell-panel");
      return;
    }
    const was = from.aside;
    const top = part(win, ".wtop");
    const topFrames = [was.left, to.asideOpen && to.aside ? to.aside.left : body.right].map(
      (edge) => ({ right: px(body.right - edge) }),
    );
    /** Hold one of the two at a size while the other takes the room. */
    const hold = (el: HTMLElement, at: Box): void => {
      Object.assign(el.style, {
        left: px(at.left - body.left),
        top: px(at.top - body.top),
        width: px(at.right - at.left),
        height: px(at.bottom - at.top),
      });
    };
    const release = (el: HTMLElement) => (): void => {
      for (const key of ["left", "top", "width", "height"]) el.style.removeProperty(key);
    };
    // A load dissolve still in progress must not compete with the panel fade.
    if (!to.expanded) {
      for (const region of main.querySelectorAll(
        ":scope > .transcript-frame, :scope > .dock > :is(.liveregion, .deck)",
      )) {
        for (const animation of region.getAnimations?.() ?? []) {
          if ("animationName" in animation && animation.animationName === "dissolve-in")
            animation.finish();
        }
      }
    }
    const chat = win.querySelectorAll<HTMLElement>(CHAT.join(","));
    const fadeIn = (el: HTMLElement): Keyframe[] => [
      { opacity: from.fades?.get(el) ?? 0 },
      { opacity: 1 },
    ];
    /** The chat keeps its size and is cut at the side panel's edge, wherever that is. */
    const cutAt = (at: Box, edge: number): Keyframe => ({
      "--shell-cut": px(Math.max(0, at.right - edge)),
    });
    if (to.expanded && from.main && to.aside) {
      const { left } = to.aside;
      hold(main, from.main);
      run(
        win,
        "panel",
        "expand",
        (add) => {
          add(aside, [{ marginLeft: px(was.left - left) }, { marginLeft: "0px" }]);
          add(top, topFrames);
          if (from.main) add(main, [cutAt(from.main, was.left), cutAt(from.main, left)]);
          for (const el of chat)
            add(el, [{ opacity: from.fades?.get(el) ?? 1 }, ...FADE_OUT.slice(1)]);
          moveMarks(win, from, add);
        },
        release(main),
      );
    } else if (to.asideOpen && to.aside) {
      const is = to.aside;
      run(win, "panel", "collapse", (add) => {
        add(aside, [
          { marginLeft: px(was.left - is.left), width: px(was.right - was.left) },
          { marginLeft: "0px", width: px(is.right - is.left) },
        ]);
        add(top, topFrames);
        if (to.main) add(main, [cutAt(to.main, was.left), cutAt(to.main, is.left)]);
        for (const el of chat) add(el, fadeIn(el));
        moveMarks(win, from, add);
      });
    } else {
      hold(aside, was);
      run(
        win,
        "panel",
        "reveal",
        (add) => {
          // WebKit can advance a composited translate ahead of the chat's clip.
          add(aside, [
            { marginLeft: "0px", opacity: 1, visibility: "visible" },
            { marginLeft: px(was.right - was.left), opacity: 1, visibility: "visible" },
          ]);
          add(top, topFrames);
          if (to.main) add(main, [cutAt(to.main, was.left), cutAt(to.main, was.right)]);
          add(main, [{ backgroundColor: "transparent" }, {}]);
          for (const el of chat) add(el, fadeIn(el));
        },
        release(aside),
      );
    }
  };

  const cancel = (): void => {
    shot = null;
    ends.split?.();
    ends.dock?.();
    ends.panel?.();
  };
  return {
    cancel,
    capture(win) {
      shot = read(win);
      ends.split?.();
      // Release the old sidebar widths before measuring a reversal's destination.
      ends.dock?.();
    },
    play(win) {
      const from = shot;
      shot = null;
      if (!from) return;
      const docking = from.docked !== (win.dataset.layout === "open");
      if (docking) {
        const list = listOf(win);
        if (from.listScroll) {
          const scroll = list?.querySelector(".side-scroll");
          if (scroll) scroll.scrollTop = from.listScroll;
        }
        if (from.focused && list?.contains(from.focused) && !from.focused.closest("[inert]"))
          from.focused.focus({ preventScroll: true });
      }
      const expanding = from.expanded !== win.hasAttribute("data-expanded");
      const sliding =
        !docking && !expanding && from.asideOpen !== !!part(win, ".studio-aside[data-open]");
      if (expanding || sliding) ends.panel?.();
      if (
        (!docking && !expanding && !sliding) ||
        typeof win.animate !== "function" ||
        document.hidden ||
        prefersReducedMotion() ||
        // A window crossing a breakpoint under the pointer just follows it.
        document.documentElement.hasAttribute("data-resizing")
      )
        return;
      if (sliding) return playSplit(win, from);
      // Read the destination without the side panel's independent width transition.
      if (docking) win.setAttribute("data-shell-dock", "wait");
      if (expanding) win.setAttribute("data-shell-panel", "wait");
      const to = read(win, true);
      if (docking) {
        playDock(win, from, to);
        // Measuring wrapped the chat at its new width, which can scroll it; it's back at the old one.
        const scroller = part(win, SCROLLERS);
        if (scroller) scroller.scrollTop = from.chatScroll;
      }
      if (expanding) playPanel(win, from, to);
    },
  };
}
