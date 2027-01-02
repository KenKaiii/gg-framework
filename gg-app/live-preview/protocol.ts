// Messages between the page script (runs in the previewed app, untrusted) and
// the chat frame (cross-origin iframe, the only route to the agent). The page
// only ever sends element data and layout; the frame only sends UI requests.
// Each side checks the sender's window and origin before reading a message.

export interface PickedElement {
  selector: string;
  tag: string;
  text: string;
  html: string;
}

export const MARK_LIMIT = 12;
export const NOTE_LIMIT = 500;
export interface MarkBox {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Placement {
  box: MarkBox;
  anchor: MarkBox;
}
export interface PreviewMark extends Placement {
  id: number;
  url: string;
  element: PickedElement;
  note: string;
}
export interface MarkPin extends Placement {
  id: number;
  selector: string;
  tag: string;
  text: string;
}
export interface PinView {
  pins: MarkPin[];
  active: number | null;
  reveal: boolean;
}
export interface MarkCheck {
  id: number;
  moved: boolean;
}

export type PageToFrame =
  | { type: "gg-live:mark"; element: PickedElement; url: string; placement: Placement }
  | { type: "gg-live:checked"; checks: MarkCheck[] }
  | { type: "gg-live:hello"; url: string; viewport: Viewport }
  | { type: "gg-live:viewport"; viewport: Viewport }
  | { type: "gg-live:url"; url: string }
  | { type: "gg-live:picked"; element: PickedElement | null; missing: boolean }
  | { type: "gg-live:picking"; on: boolean }
  | { type: "gg-live:focus" };

export type FrameToPage =
  | ({ type: "gg-live:marks" } & PinView)
  | { type: "gg-live:ready" }
  | { type: "gg-live:hide" }
  | { type: "gg-live:size"; width: number; height: number; left?: number; top?: number }
  | { type: "gg-live:picking"; on: boolean }
  | { type: "gg-live:clear-pick" }
  | { type: "gg-live:open"; open: boolean };

export function chatShortcut(e: KeyboardEvent): boolean {
  return (
    e.altKey &&
    e.shiftKey &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.repeat &&
    !e.isComposing &&
    e.code === "KeyG"
  );
}

export interface Viewport {
  width: number;
  height: number;
}

const LIMITS = { url: 2000, selector: 400, tag: 40, text: 120, html: 4000 } as const;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const str = (v: unknown, max: number): string | null =>
  typeof v === "string" ? v.slice(0, max) : null;
const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 100_000 ? v : null;

function viewport(v: unknown): Viewport | null {
  if (!isObj(v)) return null;
  const width = num(v.width);
  const height = num(v.height);
  return width === null || height === null ? null : { width, height };
}

function element(v: unknown): PickedElement | null {
  if (!isObj(v)) return null;
  const selector = str(v.selector, LIMITS.selector);
  const tag = str(v.tag, LIMITS.tag);
  const text = str(v.text, LIMITS.text);
  const html = str(v.html, LIMITS.html);
  if (selector === null || tag === null || text === null || html === null) return null;
  return { selector, tag: tag.replace(/[^a-z0-9-]/gi, ""), text, html };
}

export function previewUrl(value: unknown, origins?: readonly string[]): string | null {
  if (typeof value !== "string" || value.length > LIMITS.url) return null;
  try {
    const u = new URL(value);
    return /^https?:$/.test(u.protocol) &&
      !u.username &&
      !u.password &&
      !u.pathname.startsWith("//") &&
      (!origins || origins.includes(u.origin))
      ? u.href
      : null;
  } catch {
    return null;
  }
}

function box(v: unknown): MarkBox | null {
  if (!isObj(v)) return null;
  const x = num(v.x),
    y = num(v.y),
    width = num(v.width),
    height = num(v.height);
  if (
    x === null ||
    y === null ||
    width === null ||
    height === null ||
    x + width > 100000 ||
    y + height > 100000
  )
    return null;
  return { x, y, width, height };
}
function placement(v: unknown): Placement | null {
  if (!isObj(v)) return null;
  const area = box(v.box),
    anchor = box(v.anchor);
  return area && anchor && (area.width === 0) === (area.height === 0)
    ? { box: area, anchor }
    : null;
}
const validId = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v < 1000000;
function pinView(v: Record<string, unknown>): PinView | null {
  if (
    !Array.isArray(v.pins) ||
    v.pins.length > MARK_LIMIT ||
    !(v.active === null || validId(v.active))
  )
    return null;
  const pins: MarkPin[] = [];
  for (const p of v.pins) {
    const at = placement(p);
    if (!isObj(p) || !at || !validId(p.id)) return null;
    const el = element({ selector: p.selector, tag: p.tag, text: p.text, html: "" });
    if (!el) return null;
    pins.push({ ...at, id: p.id, selector: el.selector, tag: el.tag, text: el.text });
  }
  return { pins, active: v.active, reveal: v.reveal === true };
}
function checked(raw: unknown): MarkCheck[] | null {
  if (!Array.isArray(raw) || raw.length > MARK_LIMIT) return null;
  const checks: MarkCheck[] = [];
  for (const c of raw) {
    if (!isObj(c) || !validId(c.id) || typeof c.moved !== "boolean") return null;
    checks.push({ id: c.id, moved: c.moved });
  }
  return checks;
}

/** A message from the page, validated field by field; null for anything else. */
export function parsePageMessage(data: unknown): PageToFrame | null {
  if (!isObj(data) || typeof data.type !== "string") return null;
  switch (data.type) {
    case "gg-live:hello": {
      const url = previewUrl(data.url);
      const vp = viewport(data.viewport);
      return url !== null && vp ? { type: data.type, url, viewport: vp } : null;
    }
    case "gg-live:viewport": {
      const vp = viewport(data.viewport);
      return vp ? { type: data.type, viewport: vp } : null;
    }
    case "gg-live:url": {
      const url = previewUrl(data.url);
      return url !== null ? { type: data.type, url } : null;
    }
    case "gg-live:checked": {
      const checks = checked(data.checks);
      return checks && { type: data.type, checks };
    }
    case "gg-live:mark": {
      const url = previewUrl(data.url),
        el = element(data.element),
        at = placement(data.placement);
      return url && el && at ? { type: data.type, url, element: el, placement: at } : null;
    }
    case "gg-live:picked":
      return data.element === null || element(data.element)
        ? { type: data.type, element: element(data.element), missing: data.missing === true }
        : null;
    case "gg-live:picking":
      return { type: data.type, on: data.on === true };
    case "gg-live:focus":
      return { type: data.type };
    default:
      return null;
  }
}

/** A message from the frame, validated; null for anything else. */
export function parseFrameMessage(data: unknown): FrameToPage | null {
  if (!isObj(data) || typeof data.type !== "string") return null;
  switch (data.type) {
    case "gg-live:marks": {
      const view = pinView(data);
      return view && { type: data.type, ...view };
    }
    case "gg-live:ready":
    case "gg-live:hide":
    case "gg-live:clear-pick":
      return { type: data.type };
    case "gg-live:size": {
      const width = num(data.width);
      const height = num(data.height);
      if (width === null || height === null) return null;
      if (data.left === undefined && data.top === undefined)
        return { type: data.type, width, height };
      const left = num(data.left),
        top = num(data.top);
      return left === null || top === null ? null : { type: data.type, width, height, left, top };
    }
    case "gg-live:picking":
      return { type: data.type, on: data.on === true };
    case "gg-live:open":
      return { type: data.type, open: data.open === true };
    default:
      return null;
  }
}

/**
 * The page's address as the dev server's: the agent edits the real app, so
 * it's told the dev URL, not the proxy's.
 */
export function toDevUrl(pageUrl: string, devUrl: string, proxyOrigins: readonly string[]): string {
  try {
    const u = new URL(pageUrl);
    if (!previewUrl(pageUrl, proxyOrigins)) return pageUrl;
    return new URL(u.pathname + u.search + u.hash, devUrl).href;
  } catch {
    return pageUrl;
  }
}

export const chipName = (el: Pick<PickedElement, "tag" | "text">): string =>
  `<${el.tag}> ${el.text}`.trim();

// ── Embedded mode: the page in a frame of GG Coder's own preview panel ──
// No chat here: the app only asks the page to pick an element, and the page
// answers with that element and where it is. Both sides check the other's origin.

/** GG Coder's windows: Tauri on macOS and Linux, on Windows, and `tauri dev`. */
export const APP_ORIGINS: readonly string[] = [
  "tauri://localhost",
  "http://tauri.localhost",
  "https://tauri.localhost",
  "http://localhost:1420",
];

export type AppToPage =
  | ({ type: "gg-embed:marks" } & PinView)
  | { type: "gg-embed:hello" }
  | { type: "gg-embed:picking"; on: boolean }
  | { type: "gg-embed:clear-pick" };

export type PageToApp =
  | { type: "gg-embed:url"; url: string; title: string }
  | { type: "gg-embed:picking"; on: boolean }
  | { type: "gg-embed:picked"; element: PickedElement; url: string; placement?: Placement }
  | { type: "gg-embed:checked"; checks: MarkCheck[] }
  /** A pinch or ⌘/Ctrl+scroll on the page: zoom the panel by `factor` around (x, y), in page px. */
  | { type: "gg-embed:zoom"; factor: number; x: number; y: number };

const coord = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 100_000 ? v : null;

/** A message from the app's panel, validated; null for anything else. */
export function parseAppMessage(data: unknown): AppToPage | null {
  if (!isObj(data) || typeof data.type !== "string") return null;
  switch (data.type) {
    case "gg-embed:marks": {
      const view = pinView(data);
      return view && { type: data.type, ...view };
    }
    case "gg-embed:hello":
    case "gg-embed:clear-pick":
      return { type: data.type };
    case "gg-embed:picking":
      return { type: data.type, on: data.on === true };
    default:
      return null;
  }
}

/** A message from the framed page (untrusted), validated and capped; null for anything else. */
export function parseEmbedMessage(data: unknown): PageToApp | null {
  if (!isObj(data) || typeof data.type !== "string") return null;
  switch (data.type) {
    case "gg-embed:url": {
      const url = previewUrl(data.url);
      const title = str(data.title, LIMITS.text) ?? "";
      return url !== null ? { type: data.type, url, title } : null;
    }
    case "gg-embed:picking":
      return { type: data.type, on: data.on === true };
    case "gg-embed:zoom": {
      const factor = coord(data.factor);
      const x = coord(data.x);
      const y = coord(data.y);
      if (factor === null || x === null || y === null || factor <= 0) return null;
      // One event never zooms by more than 2x either way.
      return { type: data.type, factor: Math.min(2, Math.max(0.5, factor)), x, y };
    }
    case "gg-embed:checked": {
      const checks = checked(data.checks);
      return checks && { type: data.type, checks };
    }
    case "gg-embed:picked": {
      const url = previewUrl(data.url);
      const el = element(data.element);
      const at = placement(data.placement);
      if (data.placement !== undefined && !at) return null;
      return url && el
        ? { type: data.type, element: el, url, ...(at ? { placement: at } : {}) }
        : null;
    }
    default:
      return null;
  }
}
