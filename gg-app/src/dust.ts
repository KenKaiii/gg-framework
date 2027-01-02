// Dust fill for the Studio's controls: a canvas of ░▒▓ cells behind the label
// fills in left to right on hover, like the hero's dissolve, and crumbles away
// when the pointer leaves. Pressed, current and open controls stay filled.
// Light (primary) controls keep their solid fill and take dark dust instead;
// Home's cards rest on a grain. With reduced motion the fill appears and goes
// at once.

import { heatRgb, inkRgb, mixRgb } from "./studio-ink";
import { prefersReducedMotion } from "./transcript-motion";

/** Everything that takes dust: the Studio shell, its portalled modals and the What's new window. */
export const DUST_SELECTOR =
  ":is(.studio, .modal, .whatsnew-window) :is(.key, .btn, .ghost, .settings-tab, .cs-pill, .send, .side-row, .srow, .rbtn, .card, [data-dust])";
const GRAIN = ".card";
const SOFT = ".side-row, .srow, .rbtn";
const OFF = '[aria-disabled="true"], :disabled, [data-dust="off"]';
const HELD =
  '[aria-pressed="true"], [role="radio"][aria-checked="true"], [role="checkbox"][aria-checked="true"], [aria-current="true"], [aria-current="page"], [aria-expanded="true"], [aria-selected="true"]';

interface DustState {
  readonly el: HTMLElement;
  cv: HTMLCanvasElement;
  g: CanvasRenderingContext2D | null;
  p: number;
  target: number;
  readonly seed: number;
  W: number;
  H: number;
  dpr: number;
  /** 0 to 1: dense cells burn toward --heat while the fill moves, then cool. */
  heat: number;
}

const states = new WeakMap<HTMLElement, DustState>();
const active = new Set<DustState>();
let running = false;
let last = 0;

function hash(a: number, b: number): number {
  let h = Math.imul(a, 374761393) + Math.imul(b, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function target(node: EventTarget | null): HTMLElement | null {
  const el = node instanceof Element ? node.closest<HTMLElement>(DUST_SELECTOR) : null;
  return el && !el.matches(OFF) ? el : null;
}

const held = (el: HTMLElement): boolean => el.matches(HELD);
const rest = (el: HTMLElement): number => (held(el) ? 1.4 : 0);

function stateOf(el: HTMLElement, W = el.offsetWidth, H = el.offsetHeight): DustState {
  let o = states.get(el);
  if (!o || o.cv.parentNode !== el) {
    // React can replace a control's children (a text-only label update), so
    // the canvas is put back whenever it has gone.
    const cv = document.createElement("canvas");
    cv.className = "dust";
    cv.setAttribute("aria-hidden", "true");
    // One fill per control: a canvas this module doesn't own would hold its last frame.
    el.querySelectorAll(":scope > canvas.dust").forEach((old) => old.remove());
    el.prepend(cv);
    o = {
      el,
      cv,
      g: cv.getContext("2d"),
      p: o?.p ?? 0,
      target: o?.target ?? 0,
      seed: o?.seed ?? Math.random() * 97,
      heat: o?.heat ?? 0,
      W: 0,
      H: 0,
      dpr: 1,
    };
    states.set(el, o);
  }
  const dpr = Math.max(1, Math.round(window.devicePixelRatio || 1));
  if (W !== o.W || H !== o.H || dpr !== o.dpr) {
    o.W = W;
    o.H = H;
    o.dpr = dpr;
    // Only the bitmap is sized here; CSS fits the box to the control exactly.
    // A whole-pixel style size overhung a fractional-width row and scrolled
    // its list sideways (a scrollbar that nudged the sidebar's footer).
    o.cv.width = W * dpr;
    o.cv.height = H * dpr;
  }
  return o;
}

const grainTick = (seconds: number) => Math.floor(seconds * 8);

function draw(o: DustState, t: number, palette?: { ink: string; on: string; heat: string }): void {
  const { g, W, H, dpr } = o;
  if (!g) return;
  const cw = 3;
  const ch = 4;
  const cols = Math.ceil(W / cw);
  const rows = Math.ceil(H / ch);
  const grain = o.el.matches(GRAIN);
  const primary = o.el.matches('.primary, .btn-primary, [data-primary="true"]');
  const soft = o.el.matches(SOFT);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  if (o.p < 0.002 && !grain) return;
  const rgb = primary ? (palette?.on ?? inkRgbOn()) : (palette?.ink ?? inkRgb());
  const hot = o.heat > 0 ? (palette?.heat ?? heatRgb()) : null;
  const base = primary ? 0.17 : soft ? 0.15 : 0.2;
  const full = Math.min(1, Math.max(0, o.p - 1) * 2.5);
  // Every cell in this frame shares one of four ink levels.
  const colors = [0.25, 0.5, 0.75, 1].map((q) => {
    const w = hot ? o.heat * q * q : 0;
    const fill = hot && w > 0 ? mixRgb(rgb, hot, w) : rgb;
    return `rgba(${fill},${q * (base + (primary ? 0.5 : 0.45) * w)})`;
  });
  const tick = grainTick(t);
  let lastLevel = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const n = hash(x + Math.floor(o.seed) * 31, y);
      // The front sweeps left to right; grains ahead of it are sparse dust.
      const front = Math.min(1, o.p) * 1.35 - (x / cols) * 0.7 - n * 0.35;
      let lvl = Math.max(n < 0.12 && o.p > 0.2 ? 0.25 : 0, Math.min(0.75, front * 2));
      lvl = lvl + (1 - lvl) * full;
      if (o.p > 0.6 && o.p <= 1.05 && hash(x * 5 + tick, y) < 0.04) lvl = Math.max(0, lvl - 0.25);
      if (grain) lvl = Math.max(lvl * 0.8, 0.12 + hash(x * 7 + 3, y * 13 + 1) * 0.5);
      if (lvl <= 0) continue;
      const level = Math.ceil(lvl * 4);
      if (level !== lastLevel) g.fillStyle = colors[level - 1]!;
      lastLevel = level;
      g.fillRect(x * cw, y * ch, cw - 1, ch - 1);
    }
  }
}

/** The ink that sits on a bright fill (--on-bright), as `r,g,b`. */
function inkRgbOn(): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue("--on-bright").trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(v)?.[1];
  return hex ? [0, 2, 4].map((k) => parseInt(hex.slice(k, k + 2), 16)).join(",") : "20,22,26";
}

function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000 || 0.016);
  const grainChanged = grainTick(now / 1000) !== grainTick(last / 1000);
  last = now;
  for (const o of active) {
    if (!o.el.isConnected) {
      active.delete(o);
      continue;
    }
    o.p += (o.target - o.p) * Math.min(1, dt * 9);
    const moving = Math.abs(o.target - o.p) > 0.03;
    o.heat = moving ? Math.min(1, o.heat + dt * 6) : Math.max(0, o.heat - dt * 1.4);
    const settled = Math.abs(o.target - o.p) < 0.002 && o.heat === 0;
    // After the sweep cools, only the eight grain frames per second change.
    if (!settled || o.target !== 1 || grainChanged) draw(o, now / 1000);
    if (settled && o.target === 0) active.delete(o);
    // Held controls rest once filled.
    else if (settled && o.target > 1) active.delete(o);
  }
  running = active.size > 0;
  if (running) requestAnimationFrame(frame);
}

/** Move a control's fill toward `to` (0 empty, 1 hovered, 1.4 held). */
export function wakeDust(el: HTMLElement, to: number): void {
  const o = stateOf(el);
  o.target = to;
  if (prefersReducedMotion()) {
    o.p = to;
    o.heat = 0;
    draw(o, 0);
    return;
  }
  o.heat = Math.max(o.heat, 0.6);
  active.add(o);
  if (!running) {
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }
}

/** The fill level a control is at, for tests. */
export function dustLevel(el: HTMLElement): number | null {
  return states.get(el)?.p ?? null;
}

function syncDust(nodes: Iterable<HTMLElement>): void {
  // Read all sizes and ink before inserting any canvas in this commit.
  const fills = [];
  for (const el of nodes) {
    if (el.matches(OFF)) continue;
    const to = rest(el);
    if (!to && !el.matches(GRAIN)) {
      if ((states.get(el)?.target ?? 0) > 1) wakeDust(el, 0);
      continue;
    }
    fills.push({ el, to, width: el.offsetWidth, height: el.offsetHeight });
  }
  if (!fills.length) return;
  const palette = { ink: inkRgb(), on: inkRgbOn(), heat: heatRgb() };
  for (const { el, to, width, height } of fills) {
    const o = stateOf(el, width, height);
    if (to) o.p = o.target = to;
    draw(o, 0, palette);
  }
}

/** Fill held controls and lay the grain under cards, without waiting for a pointer. */
export function scanDust(root: ParentNode = document): void {
  syncDust(root.querySelectorAll<HTMLElement>(DUST_SELECTOR));
}

/**
 * Listen for pointers on the whole document, and refill a control when its
 * pressed / current / expanded state changes. Returns the uninstall.
 */
export function installDust(doc: Document = document): () => void {
  const over = (e: PointerEvent): void => {
    const el = target(e.target);
    if (el && !el.contains(e.relatedTarget as Node | null)) wakeDust(el, Math.max(1, rest(el)));
  };
  const out = (e: PointerEvent): void => {
    const el = target(e.target);
    if (el && !el.contains(e.relatedTarget as Node | null)) wakeDust(el, rest(el));
  };
  const down = (e: PointerEvent): void => {
    const el = target(e.target);
    if (el) wakeDust(el, 1.4);
  };
  const up = (e: PointerEvent): void => {
    const el = target(e.target);
    if (el) wakeDust(el, Math.max(el.matches(":hover") ? 1 : 0, rest(el)));
  };
  doc.addEventListener("pointerover", over);
  doc.addEventListener("pointerout", out);
  doc.addEventListener("pointerdown", down);
  doc.addEventListener("pointerup", up);
  let observer: MutationObserver | null = null;
  if (typeof MutationObserver !== "undefined") {
    observer = new MutationObserver((records) => {
      const added = new Set<HTMLElement>();
      for (const r of records) {
        if (r.type === "attributes") {
          const el =
            r.target instanceof HTMLElement && r.target.matches(DUST_SELECTOR) ? r.target : null;
          if (el?.isConnected && !el.matches(OFF)) {
            const to = Math.max(el.matches(":hover") ? 1 : 0, rest(el));
            if (to || states.has(el)) wakeDust(el, to);
          }
        } else {
          r.addedNodes.forEach((n) => {
            if (!(n instanceof HTMLElement) || n.className === "dust" || !n.isConnected) return;
            // A batch of new session rows must not remeasure every sibling for each addition.
            if (n.matches(DUST_SELECTOR)) added.add(n);
            if (n.querySelector(`${GRAIN}, ${HELD}`))
              for (const child of n.querySelectorAll<HTMLElement>(DUST_SELECTOR)) added.add(child);
          });
        }
      }
      if (added.size) syncDust(added);
    });
    observer.observe(doc.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        "aria-pressed",
        "aria-current",
        "aria-expanded",
        "aria-selected",
        "aria-checked",
      ],
    });
  }
  // A reinstall (a hot reload in dev) starts clean: the last install's canvases
  // are frozen at whatever they last drew, so a key held then stays dusted.
  doc.querySelectorAll(`${DUST_SELECTOR} > canvas.dust`).forEach((old) => old.remove());
  scanDust(doc);
  return () => {
    doc.removeEventListener("pointerover", over);
    doc.removeEventListener("pointerout", out);
    doc.removeEventListener("pointerdown", down);
    doc.removeEventListener("pointerup", up);
    observer?.disconnect();
  };
}
