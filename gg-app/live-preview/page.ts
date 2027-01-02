// Live preview's page script. Added to the previewed app by the page proxy, it
// runs among the app's own scripts, so it holds nothing worth stealing: it
// picks elements, draws outlines and hosts the chat, which is a cross-origin
// iframe (frame/main.tsx). It sends the frame element data only. Inside a frame
// of GG Coder's own preview panel it only picks: the app has the chat.
import {
  APP_ORIGINS,
  chatShortcut,
  parseAppMessage,
  parseFrameMessage,
  type AppToPage,
  type PageToApp,
  type MarkPin,
  type MarkBox,
  type PinView,
  type PageToFrame,
} from "./protocol";

export interface Picked {
  selector: string;
  tag: string;
  text: string;
  /** The route it was picked on. */
  path: string;
  /** Its classes, to recognise it after a re-render. */
  cls: string;
}

export function selectorFor(start: Element | null, root: Element | null = document.body): string {
  const parts: string[] = [];
  let el = start;
  while (el && el.nodeType === 1 && el !== root && parts.length < 5) {
    let part = el.tagName.toLowerCase();
    if (el.id) {
      parts.unshift(`${part}#${CSS.escape(el.id)}`);
      break;
    }
    const cls = [...el.classList]
      .slice(0, 2)
      .map((c) => CSS.escape(c))
      .join(".");
    if (cls) part += `.${cls}`;
    const parent: Element | null = el.parentElement;
    const tag = el.tagName;
    const sibs = parent ? [...parent.children].filter((s) => s.tagName === tag) : [];
    if (sibs.length > 1) part += `:nth-of-type(${sibs.indexOf(el) + 1})`;
    parts.unshift(part);
    el = parent;
  }
  return parts.join(" > ");
}

export const labelFor = (el: Element): { tag: string; text: string } => ({
  tag: el.tagName.toLowerCase(),
  text: (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40),
});

const classesOf = (el: Element): string => [...el.classList].join(" ");

export function pickedFrom(el: Element, pathname = location.pathname): Picked {
  return { selector: selectorFor(el), ...labelFor(el), path: pathname, cls: classesOf(el) };
}

/**
 * Find the picked element again after a reload or hot update replaced it. The
 * same content wins over the same position, since an edit may have shifted its
 * siblings; position decides only when the content itself changed (or is ambiguous).
 */
export function findPicked(
  p: Picked,
  doc: Document = document,
  pathname = location.pathname,
): Element | null {
  if (p.path !== pathname) return null;
  let bySelector: Element | null = null;
  try {
    bySelector = doc.querySelector(p.selector);
  } catch {
    /* a selector from an older page that no longer parses */
  }
  const twins = [...doc.querySelectorAll(p.tag)].filter(
    (el) => classesOf(el) === p.cls && labelFor(el).text === p.text,
  );
  if (twins.length === 1) return twins[0];
  if (twins.length > 1) return bySelector && twins.includes(bySelector) ? bySelector : twins[0];
  return bySelector && bySelector.tagName.toLowerCase() === p.tag ? bySelector : null;
}

// Arrow with click rays at the tip (hotspot 9,7): dark fill and a white edge read on any page.
const PICK_CURSOR = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28"><path d="M9 7v15.6l4.1-4.2 3 6.9 2.7-1.2-3-6.8h5.9z" fill="#16171c" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/><g stroke="#4c5bf0" stroke-width="2" stroke-linecap="round"><path d="M9 1.6v2.2"/><path d="M3.6 7h2.2"/><path d="M4.9 2.9l1.5 1.5"/><path d="M13.1 2.9l-1.5 1.5"/></g></svg>`;

const DOC_CSS = `html.gg-live-picking, html.gg-live-picking * { cursor: url("data:image/svg+xml,${encodeURIComponent(PICK_CURSOR)}") 9 7, default !important; }
gg-live-preview { all: initial !important; position: fixed !important; inset: 0 !important; pointer-events: none !important; margin: 0 !important; padding: 0 !important; border: 0 !important; background: transparent !important; overflow: visible !important; width: auto !important; height: auto !important; max-width: none !important; max-height: none !important; z-index: 2147483647 !important; display: block !important; }
gg-live-marks { all: initial !important; position: absolute !important; left: 0 !important; top: 0 !important; width: 0 !important; height: 0 !important; overflow: visible !important; pointer-events: none !important; z-index: 2147483646 !important; display: block !important; }`;

// One blue-violet that holds 3:1 on light and dark pages and doesn't read as an error.
const MARKS_CSS = `:host { --pick: #4c5bf0; --pick-rgb: 76 91 240; --ease: cubic-bezier(0.16, 1, 0.3, 1); }
.outline { position: absolute; left: 0; top: 0; border-radius: 6px; opacity: 0; pointer-events: none; box-sizing: border-box;
  transition: transform 200ms var(--ease), width 200ms var(--ease), height 200ms var(--ease), opacity 160ms ease-out; }
.outline.on { opacity: 1; }
.outline.snap { transition: opacity 160ms ease-out; }
.hovering { background: rgb(var(--pick-rgb) / 0.08); box-shadow: inset 0 0 0 1px rgb(var(--pick-rgb) / 0.8); }
.picked { background: rgb(var(--pick-rgb) / 0.05); box-shadow: inset 0 0 0 1.5px var(--pick), 0 0 0 1px rgb(255 255 255 / 0.55); }
.pulse { position: absolute; inset: 0; border-radius: inherit; animation: pulse 560ms cubic-bezier(0.22, 1, 0.36, 1) both; }
@keyframes pulse { from { box-shadow: 0 0 0 0 rgb(var(--pick-rgb) / 0.4); } to { box-shadow: 0 0 0 10px rgb(var(--pick-rgb) / 0); } }
.label { position: absolute; left: 0; bottom: calc(100% + 6px); display: flex; gap: 6px; align-items: baseline; max-width: 300px; padding: 3px 8px;
  font: 12px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif; white-space: nowrap; color: #fff; background: var(--pick); border-radius: 5px;
  box-shadow: 0 4px 14px -4px rgb(var(--pick-rgb) / 0.55); }
.label b { font-weight: 600; }
.label span { overflow: hidden; text-overflow: ellipsis; opacity: 0.86; }
.label.below { bottom: auto; top: calc(100% + 6px); }
.label:empty { display: none; }
:host { --pin-ink: #fff; --pin-font: system-ui, sans-serif; }
.pin { position:absolute; box-sizing:border-box; border:2px solid var(--pick); border-radius:4px; box-shadow:0 0 0 1px var(--pin-ink); }
.pin.active { outline: 3px solid var(--pick); outline-offset: 2px; }
.pin b { position:absolute; left:-2px; top:-2px; border-radius:50%; min-width:24px; text-align:center; font: bold 14px/24px var(--pin-font); background: var(--pick); color: var(--pin-ink); box-shadow:0 0 0 1px var(--pin-ink); }
@media (prefers-reduced-motion: reduce) { .outline, .pulse { transition: none; animation: none; } }`;

// The frame and the page must agree on color-scheme, or the browser paints the
// transparent frame with an opaque backdrop.
// The iframe spans the viewport and is clipped to the chat's box: resizing an iframe can
// draw it blank for a frame, a clip never does, and the clipped-out part takes no clicks.
const HOST_CSS = `iframe { display: block; border: 0; width: 100%; height: 100%; background: transparent; color-scheme: dark; pointer-events: auto; clip-path: inset(100% 0 0 0); }`;

// Open or minimised, kept by the page (first-party storage): browsers may drop
// or partition what the cross-origin frame stores.
const OPEN_KEY = "__gg_live_open";
const PAD = 6;

type Box = { x: number; y: number; w: number; h: number; viewTop: number };
const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height, viewTop: r.top };
};

function outline(root: ShadowRoot, kind: "picked" | "hovering") {
  const el = document.createElement("div");
  el.className = `outline ${kind}`;
  const label = document.createElement("span");
  label.className = "label";
  el.appendChild(label);
  root.appendChild(el);
  let on = false;
  return {
    show(box: Box | null, opts: { snap?: boolean; label?: { tag: string; text: string } } = {}) {
      if (!box) {
        on = false;
        el.classList.remove("on");
        return;
      }
      // Appearing fades in where it is; moving glides from the last element.
      el.classList.toggle("snap", Boolean(opts.snap) || !on);
      el.style.transform = `translate3d(${box.x - PAD}px, ${box.y - PAD}px, 0)`;
      el.style.width = `${box.w + PAD * 2}px`;
      el.style.height = `${box.h + PAD * 2}px`;
      label.replaceChildren();
      if (opts.label) {
        const b = document.createElement("b");
        b.textContent = opts.label.tag;
        label.appendChild(b);
        if (opts.label.text) {
          const s = document.createElement("span");
          s.textContent = opts.label.text;
          label.appendChild(s);
        }
        label.classList.toggle("below", box.viewTop < 36);
      }
      on = true;
      el.classList.add("on");
    },
    pulse() {
      el.querySelector(".pulse")?.remove();
      const p = document.createElement("span");
      p.className = "pulse";
      el.appendChild(p);
    },
  };
}

/**
 * The chat lives in the browser's top layer (a manual popover), above the page's
 * own dialogs and popovers. A modal <dialog> makes everything outside it inert,
 * so while one is open the chat moves inside it, and back out when it closes.
 */
function keepOnTop(host: HTMLElement): void {
  if (!("showPopover" in host)) {
    document.documentElement.appendChild(host);
    return;
  }
  host.popover = "manual";
  const topModal = () =>
    [...document.querySelectorAll("dialog")].filter((d) => d.matches(":modal")).pop() ?? null;
  const place = (parent: Element) => {
    if (host.parentNode === parent) return;
    // moveBefore keeps the iframe loaded; a plain move reloads it (the chat replays).
    const move = (parent as Element & { moveBefore?: (n: Node, c: Node | null) => void })
      .moveBefore;
    if (move && host.isConnected) {
      try {
        move.call(parent, host, null);
        return;
      } catch {
        /* fall back below */
      }
    }
    parent.appendChild(host);
  };
  const raise = () => {
    place(topModal() ?? document.documentElement);
    if (host.matches(":popover-open")) host.hidePopover();
    host.showPopover();
  };
  raise();
  // Something else entered the top layer: a page popover or dialog opening.
  document.addEventListener(
    "toggle",
    (e) => {
      if (e.target !== host && (e as ToggleEvent).newState === "open") raise();
    },
    true,
  );
  new MutationObserver(() => {
    if (!host.isConnected || host.parentNode !== (topModal() ?? document.documentElement)) raise();
  }).observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["open"],
  });
}

export function watchPageUrl(check: () => void): void {
  const navigation = (window as Window & { navigation?: EventTarget }).navigation;
  if (navigation && "oncurrententrychange" in navigation) {
    navigation.addEventListener("currententrychange", check);
  } else {
    addEventListener("popstate", check);
    addEventListener("hashchange", check);
    // Older webviews have no event for pushState or replaceState.
    setInterval(check, 500);
  }
}

function mount(frameOrigin: string): void {
  const host = document.createElement("gg-live-preview");
  const shadow = host.attachShadow({ mode: "open" });
  const hostStyle = document.createElement("style");
  hostStyle.textContent = HOST_CSS;
  const iframe = document.createElement("iframe");
  iframe.title = "GG Coder chat";
  iframe.allow = "clipboard-write";
  let savedOpen: string | null = null;
  try {
    savedOpen = sessionStorage.getItem(OPEN_KEY);
  } catch {
    /* storage off: the frame's own memory decides */
  }
  // In the hash, so the frame starts minimised instead of flashing open first.
  iframe.src = `${frameOrigin}/frame${savedOpen === "0" || savedOpen === "1" ? `#open=${savedOpen}` : ""}`;
  shadow.append(hostStyle, iframe);
  document.documentElement.appendChild(host);
  keepOnTop(host);

  const post = (msg: PageToFrame) => iframe.contentWindow?.postMessage(msg, frameOrigin);
  const viewport = () => ({ width: innerWidth, height: innerHeight });
  let chatSize: { width: number; height: number; left?: number; top?: number } = {
    width: 0,
    height: 0,
  };
  const clipToChat = () => {
    const w = host.clientWidth;
    const h = host.clientHeight;
    const left = chatSize.left ?? Math.max(0, w - chatSize.width);
    const top = chatSize.top ?? Math.max(0, h - chatSize.height);
    const right = Math.max(0, w - left - chatSize.width);
    const bottom = Math.max(0, h - top - chatSize.height);
    iframe.style.clipPath = `inset(${top}px ${right}px ${bottom}px ${left}px)`;
  };

  const picker = createEmbeddedPicker((msg) => {
    switch (msg.type) {
      case "gg-embed:url":
        post({ type: "gg-live:url", url: msg.url });
        break;
      case "gg-embed:checked":
        post({ type: "gg-live:checked", checks: msg.checks });
        break;
      case "gg-embed:picking":
        post({ type: "gg-live:picking", on: msg.on });
        break;
      case "gg-embed:picked":
        if (!msg.placement) return;
        post({
          type: "gg-live:mark",
          element: msg.element,
          url: msg.url,
          placement: msg.placement,
        });
        picker.receive({ type: "gg-embed:picking", on: false });
        post({ type: "gg-live:picking", on: false });
        iframe.focus();
        post({ type: "gg-live:focus" });
        break;
    }
  }, host);
  const hideChat = (hidden: boolean) => {
    // WebKit keeps routing keys to a hidden iframe if only the frame's body had focus.
    if (hidden && document.activeElement === host) {
      host.tabIndex = -1;
      host.focus({ preventScroll: true });
      host.blur();
    }
    iframe.style.visibility = hidden ? "hidden" : "";
    picker.setHidden(hidden);
  };
  addEventListener(
    "keydown",
    (e) => {
      if (!chatShortcut(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      hideChat(!host.inert);
    },
    true,
  );
  watchPageUrl(picker.checkUrl);
  addEventListener("resize", () => {
    clipToChat();
    post({ type: "gg-live:viewport", viewport: viewport() });
  });
  // ── Messages from the frame ──
  const hello = () => {
    post({ type: "gg-live:hello", url: location.href, viewport: viewport() });
  };
  iframe.addEventListener("load", hello);
  addEventListener("message", (e) => {
    if (e.source !== iframe.contentWindow || e.origin !== frameOrigin) return;
    const msg = parseFrameMessage(e.data);
    if (!msg) return;
    switch (msg.type) {
      case "gg-live:ready":
        hello();
        break;
      case "gg-live:hide":
        hideChat(true);
        break;
      case "gg-live:size":
        chatSize = msg;
        clipToChat();
        break;
      case "gg-live:picking":
        picker.receive({ type: "gg-embed:picking", on: msg.on });
        break;
      case "gg-live:marks":
        picker.receive({ ...msg, type: "gg-embed:marks" });
        break;
      case "gg-live:clear-pick":
        picker.receive({ type: "gg-embed:clear-pick" });
        break;
      case "gg-live:open":
        try {
          sessionStorage.setItem(OPEN_KEY, msg.open ? "1" : "0");
        } catch {
          /* the frame still remembers it where it can */
        }
        if (!msg.open) picker.receive({ type: "gg-embed:picking", on: false });
        break;
    }
  });
}

/** Only GG Coder's window, framing this page directly, may drive the embedded picker. */
export const isAppMessage = (
  source: MessageEventSource | null,
  origin: string,
  parent: Window,
): boolean => source === parent && APP_ORIGINS.includes(origin);

function anchorOf(el: Element): MarkBox {
  const b = boxOf(el);
  return { x: Math.max(0, b.x), y: Math.max(0, b.y), width: b.w, height: b.h };
}

export function markTarget(pin: MarkPin): Element | null {
  try {
    const matches = document.querySelectorAll(pin.selector);
    if (matches.length !== 1) return null;
    const el = matches[0];
    const label = labelFor(el);
    if (label.tag !== pin.tag || label.text !== pin.text) return null;
    const now = anchorOf(el);
    return (Object.keys(now) as (keyof MarkBox)[]).every(
      (k) => Math.abs(now[k] - pin.anchor[k]) <= 3,
    )
      ? el
      : null;
  } catch {
    return null;
  }
}

export interface EmbeddedPicker {
  setHidden: (hidden: boolean) => void;
  receive: (msg: AppToPage) => void;
  /** Tell the app when client-side navigation moved the page. */
  checkUrl: () => void;
}

/**
 * The picker for a page shown in the app's preview panel: hover outlines,
 * a click picks instead of reaching the page, and the element goes to the app.
 */
export function createEmbeddedPicker(
  post: (msg: PageToApp) => void,
  host?: HTMLElement,
): EmbeddedPicker {
  const docStyle = document.createElement("style");
  docStyle.textContent = DOC_CSS;
  document.head.appendChild(docStyle);
  const marksHost = document.createElement("gg-live-marks");
  const marks = marksHost.attachShadow({ mode: "open" });
  const marksStyle = document.createElement("style");
  marksStyle.textContent = MARKS_CSS;
  marks.appendChild(marksStyle);
  document.documentElement.appendChild(marksHost);
  const pickedOutline = outline(marks, "picked");
  const hoverOutline = outline(marks, "hovering");

  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  marks.append(layer);
  let view: PinView = { pins: [], active: null, reveal: false };
  let lastCheck = "";
  const draw = () => {
    const checks = view.pins.map((pin) => {
      const el = markTarget(pin);
      if (el) {
        const node = document.createElement("div");
        const { x, y, width, height } = pin.box;
        node.className = pin.id === view.active ? "pin active" : "pin";
        if (!width) node.style.borderRadius = "50%";
        Object.assign(node.style, {
          left: `${x}px`,
          top: `${y}px`,
          width: `${width || 24}px`,
          height: `${height || 24}px`,
        });
        const badge = document.createElement("b");
        badge.textContent = String(pin.id);
        node.append(badge);
        layer.append(node);
        if (view.reveal && pin.id === view.active)
          node.scrollIntoView?.({ block: "center", inline: "center" });
      }
      return { id: pin.id, moved: !el };
    });
    view.reveal = false;
    const key = JSON.stringify(checks);
    if (checks.length && key !== lastCheck) post({ type: "gg-embed:checked", checks });
    lastCheck = key;
  };
  let scheduled = 0;
  const refresh = () => {
    if (scheduled || !view.pins.length) return;
    scheduled = requestAnimationFrame(() => {
      scheduled = 0;
      layer.replaceChildren();
      draw();
    });
  };
  new MutationObserver(refresh).observe(document.body, {
    attributes: true,
    childList: true,
    subtree: true,
    characterData: true,
  });
  addEventListener("resize", refresh);
  addEventListener("scroll", refresh, true);
  let pickedEl: Element | null = null;
  let hovered: Element | null = null;
  let picking = false;
  const pickable = (t: EventTarget | null): t is Element =>
    t instanceof Element &&
    t !== host &&
    t !== marksHost &&
    t !== document.body &&
    t !== document.documentElement;
  const showHover = (el: Element | null, snap: boolean) => {
    hovered = el;
    hoverOutline.show(el && el !== pickedEl ? boxOf(el) : null, {
      snap,
      ...(el ? { label: labelFor(el) } : {}),
    });
  };
  const syncPicked = (snap: boolean) => {
    if (pickedEl && !pickedEl.isConnected) pickedEl = null;
    pickedOutline.show(pickedEl ? boxOf(pickedEl) : null, { snap });
  };
  type Point = { x: number; y: number };
  let start: (Point & { el: Element }) | null = null;
  let cursor: Point | null = null;
  const area = (p: Point): MarkBox => {
    const a = start ?? p;
    const w = Math.abs(p.x - a.x),
      h = Math.abs(p.y - a.y);
    return w >= 4 && h >= 4
      ? { x: Math.min(a.x, p.x) + scrollX, y: Math.min(a.y, p.y) + scrollY, width: w, height: h }
      : { x: p.x + scrollX, y: p.y + scrollY, width: 0, height: 0 };
  };
  const track = (el: Element | null, p: Point) => {
    const b = area(p);
    if (b.width || cursor) {
      hovered = null;
      hoverOutline.show(
        { x: b.x, y: b.y, w: b.width, h: b.height, viewTop: b.y - scrollY },
        { snap: true, label: { tag: b.width ? "Region" : "Point", text: "Enter to mark" } },
      );
    } else if (el !== hovered) showHover(el, false);
  };
  const onMove = (e: PointerEvent) => {
    cursor = null;
    track(pickable(e.target) ? e.target : null, { x: e.clientX, y: e.clientY });
  };
  const choose = (el: Element, p: Point) => {
    const box = area(p);
    start = cursor = null;
    pickedEl = el;
    syncPicked(false);
    pickedOutline.pulse();
    showHover(null, true);
    const { selector, tag, text } = pickedFrom(el);
    post({
      type: "gg-embed:picked",
      element: { selector, tag, text, html: el.outerHTML.slice(0, 1500) },
      url: location.href,
      placement: { box, anchor: anchorOf(el) },
    });
  };
  const block = (e: Event) => {
    if (!(e.target instanceof Element) || e.target === host) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const mouse = e as MouseEvent;
    const p = { x: mouse.clientX, y: mouse.clientY };
    if (e.type === "pointerdown") start = pickable(e.target) ? { ...p, el: e.target } : null;
    if (e.type === "pointercancel") start = null;
    if (e.type === "click") {
      const el = start?.el ?? e.target;
      if (pickable(el)) choose(el, p);
    }
  };
  if (host)
    document.addEventListener(
      "contextmenu",
      (e) => {
        if (host.inert || e.shiftKey || !pickable(e.target)) return;
        e.preventDefault();
        start = null;
        choose(e.target, { x: e.clientX, y: e.clientY });
      },
      true,
    );
  const BLOCKED = [
    "pointerdown",
    "pointercancel",
    "mousedown",
    "pointerup",
    "mouseup",
    "click",
    "dblclick",
  ];
  function setPicking(on: boolean, fromApp = false) {
    if (on === picking) return;
    picking = on;
    document.documentElement.classList.toggle("gg-live-picking", on);
    if (on) {
      if (host) {
        marksHost.tabIndex = -1;
        marksHost.focus({ preventScroll: true });
      }
      addEventListener("pointermove", onMove, true);
      for (const k of BLOCKED) addEventListener(k, block, true);
    } else {
      start = cursor = null;
      removeEventListener("pointermove", onMove, true);
      for (const k of BLOCKED) removeEventListener(k, block, true);
      showHover(null, false);
    }
    if (!fromApp) post({ type: "gg-embed:picking", on });
  }
  addEventListener(
    "keydown",
    (e) => {
      if (!picking || e.target === host) return;
      if (e.key === "Enter" || e.key === " " || e.key.startsWith("Arrow")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.repeat && !e.key.startsWith("Arrow")) return;
        const focused = document.activeElement;
        const rect = pickable(focused) ? focused.getBoundingClientRect() : null;
        const p: Point = cursor ?? {
          x: rect ? rect.left + rect.width / 2 : innerWidth / 2,
          y: rect ? rect.top + rect.height / 2 : innerHeight / 2,
        };
        const at = (pos: Point) => document.elementFromPoint?.(pos.x, pos.y) ?? focused;
        const el = !cursor && pickable(focused) ? focused : at(p);
        if (!e.key.startsWith("Arrow")) {
          const target = start?.el ?? el;
          if (pickable(target)) choose(target, p);
          return;
        }
        if (!e.shiftKey) start = null;
        else if (!start && pickable(el)) start = { ...p, el };
        const d = e.altKey ? 1 : 12;
        cursor = {
          x: Math.min(
            innerWidth - 1,
            Math.max(0, p.x + (e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0)),
          ),
          y: Math.min(
            innerHeight - 1,
            Math.max(0, p.y + (e.key === "ArrowUp" ? -d : e.key === "ArrowDown" ? d : 0)),
          ),
        };
        track(at(cursor), cursor);
        return;
      }
      if (e.key === "Tab") {
        start = cursor = null;
        if (document.activeElement === marksHost) {
          const first = document.querySelector<HTMLElement>(
            "button:not(:disabled), a[href], input:not(:disabled), [tabindex='0']",
          );
          if (first) {
            e.preventDefault();
            first.focus();
            showHover(first, true);
          }
        }
      }
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setPicking(false);
    },
    true,
  );
  addEventListener(
    "scroll",
    () => {
      syncPicked(true);
      if (picking && hovered) showHover(hovered, true);
    },
    true,
  );
  addEventListener("resize", () => syncPicked(true));

  // Pinch and ⌘/Ctrl+scroll zoom the panel, not the page; a plain scroll still scrolls it.
  // Only once the app has said hello, so a page framed elsewhere keeps its own gestures.
  let connected = false;
  addEventListener(
    "wheel",
    (e) => {
      if (!connected || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      post({
        type: "gg-embed:zoom",
        factor: Math.exp(-e.deltaY * 0.01),
        x: e.clientX,
        y: e.clientY,
      });
    },
    { passive: false, capture: true },
  );
  // WebKit reports a trackpad pinch as gesture events with a running scale.
  let gestureScale = 1;
  const onGesture = (e: Event) => {
    if (!connected) return;
    const g = e as Event & { scale?: number; clientX?: number; clientY?: number };
    e.preventDefault();
    if (e.type === "gesturestart") {
      gestureScale = 1;
      return;
    }
    const scale = typeof g.scale === "number" && g.scale > 0 ? g.scale : 1;
    post({
      type: "gg-embed:zoom",
      factor: scale / gestureScale,
      x: g.clientX ?? innerWidth / 2,
      y: g.clientY ?? innerHeight / 2,
    });
    gestureScale = scale;
  };
  addEventListener("gesturestart", onGesture, { passive: false });
  addEventListener("gesturechange", onGesture, { passive: false });

  const sendUrl = () =>
    post({ type: "gg-embed:url", url: location.href, title: document.title.slice(0, 120) });
  let lastUrl = location.href;
  return {
    setHidden(hidden) {
      if (!host) return;
      host.inert = hidden;
      if (hidden) setPicking(false);
      marksHost.style.setProperty("visibility", hidden ? "hidden" : "", "important");
    },
    receive(msg) {
      switch (msg.type) {
        case "gg-embed:hello":
          connected = true;
          lastUrl = location.href;
          sendUrl();
          break;
        case "gg-embed:picking":
          setPicking(msg.on && !host?.inert, true);
          break;
        case "gg-embed:marks":
          view = { ...msg };
          pickedEl = null;
          syncPicked(true);
          layer.replaceChildren();
          lastCheck = "";
          draw();
          break;
        case "gg-embed:clear-pick":
          pickedEl = null;
          syncPicked(false);
          break;
      }
    },
    checkUrl() {
      if (location.href === lastUrl) return;
      lastUrl = location.href;
      pickedEl = null;
      syncPicked(false);
      sendUrl();
    },
  };
}

function mountEmbedded(): void {
  const parent = window.parent;
  // Only the main page receives hello. Thumbnails need no picker or navigation listeners.
  let picker: EmbeddedPicker | undefined;
  addEventListener("message", (e) => {
    if (!isAppMessage(e.source, e.origin, parent)) return;
    if (e.data === "gg-embed:check-live" && typeof EventSource === "function") {
      e.ports[0]?.postMessage(true);
      return;
    }
    const msg = parseAppMessage(e.data);
    if (!msg) return;
    if (msg.type === "gg-embed:hello" && !picker) {
      const origin = e.origin;
      picker = createEmbeddedPicker((reply) => parent.postMessage(reply, origin));
      watchPageUrl(picker.checkUrl);
    }
    picker?.receive(msg);
  });
}

// ── Staying current: GG's reload channel, scroll restore and error reports ──

export const LIVE_EVENTS_PATH = "/__gg_live/events";
export const LIVE_REPORT_PATH = "/__gg_live/report";
const SCROLL_KEY = "__gg_live_scroll";
const SCROLL_TTL_MS = 10_000;
const REPORT_MAX_CHARS = 300;
const REPORT_REPEAT_MS = 10_000;
const REPORT_MIN_GAP_MS = 2_000;
// One connection per origin: the panel and every thumbnail would otherwise use up
// the browser's six connections to the page's server.
const LEADER_LOCK = "__gg_live_events";
const RELOAD_CHANNEL = "__gg_live_reload";

export interface LiveReport {
  kind: "error" | "overlay";
  message: string;
  page: string;
}

// The panel and thumbnails share session storage: the top page and frames keep separate spots.
const scrollKey = (where: string, top: boolean): string =>
  `${SCROLL_KEY}:${top ? "top" : "frame"}:${where}`;

export function saveScroll(
  storage: Storage,
  where: string,
  top: boolean,
  x: number,
  y: number,
  now = Date.now(),
): void {
  try {
    storage.setItem(scrollKey(where, top), JSON.stringify({ x, y, at: now }));
  } catch {
    /* storage full or blocked: the reload just starts at the top */
  }
}

/** Where this page was scrolled before GG reloaded it, if that was just now. */
export function readScroll(
  storage: Storage,
  where: string,
  top: boolean,
  now = Date.now(),
): { x: number; y: number } | null {
  try {
    const raw = storage.getItem(scrollKey(where, top));
    if (!raw) return null;
    const v = JSON.parse(raw) as { x?: unknown; y?: unknown; at?: unknown };
    if (typeof v.x !== "number" || typeof v.y !== "number" || typeof v.at !== "number") return null;
    return now - v.at <= SCROLL_TTL_MS ? { x: v.x, y: v.y } : null;
  } catch {
    return null;
  }
}

/** The text of a dev server's error overlay on the page (Vite, Next), or null. */
export function overlayMessage(doc: Document = document): string | null {
  const vite = doc.querySelector("vite-error-overlay");
  if (vite) {
    const root = vite.shadowRoot;
    const text = root?.querySelector(".message")?.textContent ?? root?.textContent ?? "";
    return text.trim() || "Vite shows a build error.";
  }
  for (const portal of doc.querySelectorAll("nextjs-portal")) {
    const dialog = portal.shadowRoot?.querySelector("[data-nextjs-dialog]");
    if (!dialog) continue;
    const desc =
      dialog.querySelector("#nextjs__container_errors_desc, [data-nextjs-dialog-header] p") ??
      dialog;
    return (desc.textContent ?? "").trim() || "Next.js shows an error.";
  }
  return null;
}

/** Sends page errors, one line each, never the same one twice in a row or too often. */
export function createReporter(send: (r: LiveReport) => void, now: () => number = Date.now) {
  let last: { text: string; at: number } | null = null;
  let lastSentAt = -Infinity;
  return (kind: LiveReport["kind"], raw: string, page: string): boolean => {
    let message = raw.replace(/\s+/g, " ").trim();
    if (!message) return false;
    if (message.length > REPORT_MAX_CHARS)
      message = `${message.slice(0, REPORT_MAX_CHARS - 1)}\u2026`;
    const t = now();
    if (last && last.text === message && t - last.at < REPORT_REPEAT_MS) return false;
    if (t - lastSentAt < REPORT_MIN_GAP_MS) return false;
    last = { text: message, at: t };
    lastSentAt = t;
    send({ kind, message, page });
    return true;
  };
}

const errorText = (value: unknown): string => {
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
};

export interface LiveChannelDeps {
  /** Reload this page (after saving where it was scrolled). */
  reload: () => void;
  EventSourceCtor?: typeof EventSource | undefined;
  locks?: LockManager | undefined;
  BroadcastChannelCtor?: typeof BroadcastChannel | undefined;
}

/**
 * Listen for GG's "reload". With Web Locks, one page per origin holds the
 * connection and passes reloads on to the others through a BroadcastChannel.
 */
export function connectLiveChannel(deps: LiveChannelDeps): () => void {
  let disconnect: (() => void) | null = openLiveChannel(deps);
  const hide = () => {
    disconnect?.();
    disconnect = null;
  };
  const show = (event: PageTransitionEvent) => {
    if (event.persisted && !disconnect) disconnect = openLiveChannel(deps);
  };
  addEventListener("pagehide", hide);
  addEventListener("pageshow", show);
  return () => {
    removeEventListener("pagehide", hide);
    removeEventListener("pageshow", show);
    hide();
  };
}

function openLiveChannel(deps: LiveChannelDeps): () => void {
  const ES = deps.EventSourceCtor;
  if (!ES) return () => {};
  const BC = deps.BroadcastChannelCtor;
  const channel = BC ? new BC(RELOAD_CHANNEL) : null;
  let source: EventSource | null = null;
  let release: (() => void) | null = null;
  let closed = false;
  let leaving = false;
  let resume: ReturnType<typeof setTimeout> | undefined;
  channel?.addEventListener("message", (e: MessageEvent) => {
    if (closed || e.data !== "reload") return;
    // A canceled beforeunload leaves this page subscribed and eligible to lead.
    leaving = true;
    clearTimeout(resume);
    resume = setTimeout(() => {
      leaving = false;
      if (release && !source && !closed) open();
    }, 250);
    deps.reload();
  });
  const open = () => {
    source = new ES(LIVE_EVENTS_PATH);
    source.addEventListener("reload", () => {
      if (closed) return;
      channel?.postMessage("reload");
      deps.reload();
    });
  };
  if (deps.locks && channel) {
    void deps.locks
      .request(
        LEADER_LOCK,
        () =>
          new Promise<void>((resolve) => {
            if (closed) {
              resolve();
              return;
            }
            release = resolve;
            if (!leaving) open();
          }),
      )
      .catch(() => {
        if (!closed && !source) open();
      });
  } else {
    open();
  }
  return () => {
    closed = true;
    clearTimeout(resume);
    source?.close();
    channel?.close();
    release?.();
  };
}

function startLive(): void {
  const top = window.top === window;
  const where = () => location.pathname + location.search;
  let storage: Storage | null = null;
  try {
    storage = sessionStorage;
  } catch {
    storage = null;
  }

  // Back where it was: retried while a client-rendered page is still growing.
  const saved = storage ? readScroll(storage, where(), top) : null;
  if (saved && (saved.x || saved.y)) {
    let tries = 0;
    let stopped = false;
    const stop = () => (stopped = true);
    for (const k of ["wheel", "touchstart", "keydown"])
      addEventListener(k, stop, { once: true, passive: true });
    const tick = () => {
      if (stopped || tries++ > 30) return;
      scrollTo(saved.x, saved.y);
      if (Math.abs(scrollY - saved.y) > 2 || Math.abs(scrollX - saved.x) > 2) setTimeout(tick, 100);
    };
    tick();
  }

  connectLiveChannel({
    reload: () => {
      if (storage) saveScroll(storage, where(), top, scrollX, scrollY);
      location.reload();
    },
    EventSourceCtor: typeof EventSource === "function" ? EventSource : undefined,
    locks: typeof navigator !== "undefined" ? navigator.locks : undefined,
    BroadcastChannelCtor: typeof BroadcastChannel === "function" ? BroadcastChannel : undefined,
  });

  const report = createReporter((r) => {
    void fetch(LIVE_REPORT_PATH, {
      method: "POST",
      body: JSON.stringify(r),
      headers: { "content-type": "text/plain" },
      keepalive: true,
    }).catch(() => {});
  });
  addEventListener("error", (e) => {
    // A failed image or script load bubbles here too, with no message: not a page error.
    if (!(e instanceof ErrorEvent)) return;
    report("error", e.error ? errorText(e.error) : e.message, location.pathname);
  });
  addEventListener("unhandledrejection", (e) => {
    report("error", `Unhandled rejection: ${errorText(e.reason)}`, location.pathname);
  });
  let shown: string | null = null;
  setInterval(() => {
    const text = overlayMessage();
    if (text && text !== shown) report("overlay", text, location.pathname);
    shown = text;
  }, 1000);
}

declare global {
  interface Window {
    __ggLivePreview?: boolean;
  }
}

// Read now: currentScript is only set while this script first runs.
const script = typeof document !== "undefined" ? document.currentScript : null;
if (script instanceof HTMLScriptElement && script.src && !window.__ggLivePreview) {
  window.__ggLivePreview = true;
  const frameOrigin = new URL(script.src).origin;
  // In a frame (the app's preview panel, or a thumbnail): the picker only, never a chat.
  const start = () => {
    startLive();
    if (window.top === window) mount(frameOrigin);
    else mountEmbedded();
  };
  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
}
