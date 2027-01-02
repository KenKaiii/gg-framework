import path from "node:path";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import type { Locator, Page, Request } from "playwright";
import type { BrowserHost } from "./browser-sandbox.js";
import { SLOW_REQUEST_MS, shortUrl, type BrowserManager } from "./browser-session.js";
import { describeResize, interactiveLines, snapshotChanges } from "./browser-snapshot.js";
import { renderReel, type SlideTone } from "./reel.js";

/** Host functions the sandbox exposes by name (evaluate, wait and log have their own wrappers). */
export const BROWSER_API_NAMES = [
  "open",
  "snapshot",
  "click",
  "fill",
  "check",
  "resize",
  "screenshot",
  "variants",
  "compare",
  "scheme",
  "record",
  "note",
  "stop",
  "problems",
  "requests",
  "request",
  "fetch",
] as const;

export interface Target {
  ref?: string;
  selector?: string;
  role?: string;
  name?: string;
  text?: string;
  label?: string;
  placeholder?: string;
  testid?: string;
  exact?: boolean;
  nth?: number;
}

export interface Screenshot {
  path: string;
  data: Buffer;
}

/** A finished recording the tool result carries in `details.videos`. */
export interface Video {
  path: string;
  poster: string;
  durationMs: number;
  mediaType: string;
  width: number;
  height: number;
}

// Calls that only read what was already recorded still work while the user drives.
const READ_ONLY_CALLS = new Set(["problems", "requests", "request", "note"]);

/** Width and height from a PNG header. */
export function pngSize(data: Buffer): { width: number; height: number } {
  if (data.length < 24 || data.readUInt32BE(12) !== 0x49484452) return { width: 0, height: 0 };
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}

const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const CELL_HEIGHT = 520;

/** Lay labelled images out in rows on a scratch page and screenshot the grid. */
export async function composeGrid(
  m: BrowserManager,
  rows: { label: string; data: Buffer }[][],
): Promise<Buffer> {
  const gap = 16;
  const label = 28;
  const widthOf = (d: Buffer): number => {
    const { width, height } = pngSize(d);
    return height ? Math.round((width / height) * CELL_HEIGHT) : CELL_HEIGHT;
  };
  const pageWidth = Math.max(
    ...rows.map((r) => r.reduce((n, c) => n + widthOf(c.data), 0) + gap * (r.length + 1)),
  );
  const html = `<!doctype html><body style="margin:0;background:#f3f4f6;font:600 15px system-ui,sans-serif;color:#111">
${rows
  .map(
    (r) =>
      `<div style="display:flex;gap:${gap}px;padding:${gap}px ${gap}px 0">${r
        .map(
          (
            c,
          ) => `<figure style="margin:0"><figcaption style="height:${label}px">${esc(c.label)}</figcaption>
<img style="display:block;height:${CELL_HEIGHT}px;box-shadow:0 0 0 1px #d0d4da" src="data:image/png;base64,${c.data.toString("base64")}"></figure>`,
        )
        .join("")}</div>`,
  )
  .join("\n")}<div style="height:${gap}px"></div></body>`;
  const page = await m.scratchPage(Math.min(pageWidth, 4000), 400);
  try {
    await page.setContent(html, { waitUntil: "load" });
    return await page.screenshot({ fullPage: true });
  } finally {
    await page.close().catch(() => {});
  }
}

const TARGET_KEYS = [
  "ref",
  "selector",
  "role",
  "name",
  "text",
  "label",
  "placeholder",
  "testid",
] as const;
const LOCATOR_KEYS = TARGET_KEYS.filter((k) => k !== "name");
const ACTION_TIMEOUT_MS = 5000;
const MAX_WAIT_MS = 30_000;

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const num = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;

// Snapshot refs look like e12, or f2e12 inside a frame.
const REF_SHAPE = /^(f\d+)?e\d+$/;

/** A ref string ("e12"), other text to find on the page, or an object naming the element. */
export function toTarget(v: unknown): Target {
  if (typeof v === "string") return REF_SHAPE.test(v) ? { ref: v } : { text: v };
  const o = obj(v);
  const t: Target = {};
  for (const k of TARGET_KEYS) if (typeof o[k] === "string") t[k] = o[k];
  if (typeof o.exact === "boolean") t.exact = o.exact;
  if (num(o.nth) !== undefined) t.nth = num(o.nth);
  return t;
}

export const hasTarget = (t: Target): boolean => LOCATOR_KEYS.some((k) => t[k] !== undefined);

export const describeTarget = (t: Target): string =>
  t.ref ??
  t.selector ??
  (t.role ? `${t.role}${t.name ? ` "${t.name}"` : ""}` : undefined) ??
  t.label ??
  t.placeholder ??
  t.testid ??
  t.text ??
  "page";

export function locate(p: Page, t: Target): Locator {
  let loc: Locator;
  if (t.ref) loc = p.getByRef(t.ref);
  else if (t.selector) loc = p.locator(t.selector);
  else if (t.role)
    loc = p.getByRole(
      t.role as Parameters<Page["getByRole"]>[0],
      t.name ? { name: t.name, exact: t.exact ?? true } : {},
    );
  else if (t.label) loc = p.getByLabel(t.label, { exact: t.exact });
  else if (t.placeholder) loc = p.getByPlaceholder(t.placeholder, { exact: t.exact });
  else if (t.testid) loc = p.getByTestId(t.testid);
  else if (t.text) loc = p.getByText(t.text, { exact: t.exact ?? false });
  else
    throw new Error(
      "No element given: use a ref, or role (+name), text, label, placeholder, testid or selector.",
    );
  return t.nth !== undefined ? loc.nth(t.nth) : loc;
}

/** Run an element action; if it fails, say why in terms the script can act on. */
async function onElement<T>(p: Page, t: Target, fn: (loc: Locator) => Promise<T>): Promise<T> {
  const loc = locate(p, t);
  try {
    return await fn(loc);
  } catch (err) {
    const first = err instanceof Error ? (err.message.split("\n")[0] ?? err.message) : String(err);
    const n = await loc.count().catch(() => -1);
    const what = describeTarget(t);
    if (n === 0)
      throw new Error(
        `No element matches ${what}.${t.ref ? " Refs change when the page changes; use refs from the latest result or snapshot." : ""}`,
        { cause: err },
      );
    if (n > 1 && t.nth === undefined)
      throw new Error(`${n} elements match ${what}; add nth (0-based) or a more specific target.`, {
        cause: err,
      });
    if (
      n >= 1 &&
      !(await loc
        .first()
        .isVisible()
        .catch(() => true))
    )
      throw new Error(`${what} exists but is hidden.`, { cause: err });
    if (
      n >= 1 &&
      !(await loc
        .first()
        .isEnabled()
        .catch(() => true))
    )
      throw new Error(`${what} is disabled.`, { cause: err });
    throw new Error(first, { cause: err });
  }
}

/** Draw labelled boxes over elements for one screenshot; returns how many were drawn. */
async function annotate(p: Page, marks: unknown[]): Promise<number> {
  const boxes: { x: number; y: number; w: number; h: number; label: string }[] = [];
  for (const [i, raw] of marks.slice(0, 12).entries()) {
    const o = obj(raw);
    const t = toTarget(typeof raw === "string" ? raw : (o.target ?? o));
    if (!hasTarget(t)) continue;
    const box = await locate(p, t)
      .first()
      .boundingBox({ timeout: 1000 })
      .catch(() => null);
    if (box)
      boxes.push({
        x: box.x,
        y: box.y,
        w: box.width,
        h: box.height,
        label: str(o.label) ?? String(i + 1),
      });
  }
  if (!boxes.length) return 0;
  await p.evaluate((list) => {
    for (const b of list) {
      const d = document.createElement("div");
      d.setAttribute("data-gg-annotation", "");
      d.style.cssText = `position:absolute;left:${b.x + scrollX - 3}px;top:${b.y + scrollY - 3}px;width:${b.w + 6}px;height:${b.h + 6}px;border:3px solid #e5484d;border-radius:6px;z-index:2147483647;pointer-events:none;box-sizing:border-box`;
      const tag = document.createElement("span");
      tag.textContent = b.label;
      tag.style.cssText =
        "position:absolute;left:-3px;top:-26px;background:#e5484d;color:#fff;font:600 13px system-ui,sans-serif;padding:2px 7px;border-radius:5px;white-space:nowrap";
      d.appendChild(tag);
      document.body.appendChild(d);
    }
  }, boxes);
  return boxes.length;
}

/** Resolve to `fallback` if `promise` takes longer than `ms`. */
const within = <T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> =>
  Promise.race([
    promise.catch(() => fallback),
    new Promise<T>((r) => setTimeout(() => r(fallback), ms).unref()),
  ]);

const clip = (s: string, n: number): string =>
  s.length > n ? `${s.slice(0, n)}\n… (${s.length - n} more chars)` : s;

// Request types an action's effects depend on; long-lived streams and media are ignored.
const AWAITED = new Set(["document", "fetch", "xhr", "script", "stylesheet"]);

export function createBrowserApi(
  m: BrowserManager,
  cwd: string,
  shots: Screenshot[],
  videos: Video[] = [],
  signal: AbortSignal = new AbortController().signal,
  runSignal = signal,
): BrowserHost {
  const outDir = path.join(cwd, ".gg", "browser");
  const saveShot = async (data: Buffer, kind = "shot"): Promise<string> => {
    const out = path.join(outDir, `${kind}-${Date.now()}-${shots.length + 1}.png`);
    await mkdir(outDir, { recursive: true });
    await writeFile(out, data);
    shots.push({ path: out, data });
    return out;
  };

  /** Mark where a click lands so the reel can draw the cursor and ripple there. */
  const markClick = async (loc: Locator): Promise<void> => {
    if (!m.recording) return;
    const box = await loc.boundingBox({ timeout: 500 }).catch(() => null);
    if (box) m.recording.click(box.x + box.width / 2, box.y + box.height / 2);
  };

  /** Let an action's effects land; a slow endpoint costs at most ~0.5 s. Returns what's still loading. */
  const settle = async (p: Page, since = performance.now()): Promise<string[]> => {
    await p.waitForLoadState("domcontentloaded").catch(() => {});
    // Two frames let a click's re-render and fetches start; capped in case frames are paused.
    await Promise.race([
      p
        .evaluate(
          () =>
            new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
        )
        .catch(() => {}),
      p.waitForTimeout(100),
    ]);
    const mine = (): [Request, number][] =>
      [...m.pending].filter(([r, t0]) => t0 >= since && AWAITED.has(r.resourceType()));
    const deadline = performance.now() + 400;
    while (mine().length && performance.now() < deadline) await p.waitForTimeout(50);
    return mine().map(
      ([r, t0]) =>
        `${r.method()} ${shortUrl(r.url())} (${Math.round(performance.now() - t0)} ms so far)`,
    );
  };

  const changeCount = (p: Page): Promise<string> =>
    p
      .evaluate(() => String((globalThis as { __ggChanges?: string }).__ggChanges ?? ""))
      .catch(() => "");

  /** Take the page tree, noting the change count first so a change during the walk isn't missed. */
  const freshSnapshot = async (p: Page): Promise<string> => {
    const at = await changeCount(p);
    const snap = await p.ariaSnapshot({ mode: "ai" });
    m.lastSnapshot.set(p, { snap, at });
    return snap;
  };

  /** The tree before an action: the last one, if the page hasn't changed since it was taken. */
  const beforeSnapshot = async (p: Page): Promise<string> => {
    const cached = m.lastSnapshot.get(p);
    if (cached?.at && cached.at === (await changeCount(p))) return cached.snap;
    return freshSnapshot(p);
  };

  const snapshotText = async (p: Page, interactiveOnly: boolean): Promise<string> => {
    const snap = await freshSnapshot(p);
    return interactiveOnly ? interactiveLines(snap) : snap;
  };

  /** Run an action and describe its effect: page changes, or the new page after a navigation. */
  const act = async (
    p: Page,
    run: () => Promise<string>,
    describeChanges?: (changes: string[]) => string,
  ): Promise<string> => {
    const before = await beforeSnapshot(p).catch(() => null);
    const url0 = p.url();
    const t0 = performance.now();
    const msg = await run();
    const loading = await settle(p, t0);
    const page = await m.page();
    const out = [msg];
    if (page !== p || page.url() !== url0)
      out.push(
        `Now at ${page.url()} — "${await page.title().catch(() => "")}"`,
        await snapshotText(page, true).catch(() => ""),
      );
    else if (before !== null) {
      const after = await freshSnapshot(page).catch(() => null);
      if (after !== null) {
        const changes = snapshotChanges(before, after);
        out.push(
          describeChanges
            ? describeChanges(changes)
            : changes.length
              ? `Page changes:\n${changes.join("\n")}`
              : "No visible change on the page.",
        );
      }
    }
    if (loading.length) out.push(`Still loading:\n${loading.join("\n")}`);
    return out.filter(Boolean).join("\n");
  };

  const probe = async (fn: () => Promise<boolean>): Promise<boolean> => {
    try {
      return await fn();
    } catch {
      return false;
    }
  };

  const api: Record<string, (...args: unknown[]) => Promise<unknown>> = {
    async open(url) {
      if (typeof url !== "string" || !url) throw new Error("open(url) needs a URL string.");
      const p = await m.page();
      await p.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
      await settle(p);
      return `Opened ${p.url()} — "${await p.title()}"\n${await snapshotText(p, true)}`;
    },

    async snapshot(opts) {
      const o = obj(opts);
      return clip(await snapshotText(await m.page(), o.interactiveOnly === true), 20_000);
    },

    async click(target, opts) {
      const t = toTarget(target);
      const double = obj(opts).double === true;
      const p = await m.page();
      return act(p, async () => {
        await onElement(p, t, async (loc) => {
          await markClick(loc);
          return double
            ? loc.dblclick({ timeout: ACTION_TIMEOUT_MS })
            : loc.click({ timeout: ACTION_TIMEOUT_MS });
        });
        return `${double ? "Double-clicked" : "Clicked"} ${describeTarget(t)}.`;
      });
    },

    async fill(fields, opts) {
      const list = Array.isArray(fields)
        ? fields.map((f) => {
            const o = obj(f);
            return { t: toTarget(o.target ?? o), value: String(o.value ?? ""), type: str(o.type) };
          })
        : Object.entries(obj(fields)).map(([label, value]) => ({
            t: { label } as Target,
            value: String(value),
            type: undefined,
          }));
      if (!list.length)
        throw new Error("fill() needs fields: {Label: value} or [{...target, value}].");
      const submit = obj(opts).submit === true;
      const p = await m.page();
      return act(p, async () => {
        for (const f of list) {
          await onElement(p, f.t, async (loc) => {
            await markClick(loc);
            if (f.type === "checkbox" || f.type === "radio")
              return loc.setChecked(f.value === "true", { timeout: ACTION_TIMEOUT_MS });
            if (f.type === "combobox")
              return loc
                .selectOption(f.value, { timeout: ACTION_TIMEOUT_MS })
                .then(() => undefined);
            return loc.fill(f.value, { timeout: ACTION_TIMEOUT_MS });
          });
        }
        if (submit) await locate(p, list.at(-1)!.t).press("Enter");
        return `Filled ${list.length} field(s)${submit ? " and submitted" : ""}.`;
      });
    },

    async check(spec) {
      const s = obj(spec);
      const t = toTarget(s.target ?? s);
      const p = await m.page();
      type Check = { label: string; ok: () => Promise<boolean>; got?: () => Promise<unknown> };
      const checks: Check[] = [];
      const url = str(s.url);
      const title = str(s.page_title);
      if (url !== undefined)
        checks.push({
          label: `URL contains "${url}"`,
          ok: async () => p.url().includes(url),
          got: async () => p.url(),
        });
      if (title !== undefined)
        checks.push({
          label: `title contains "${title}"`,
          ok: async () => (await p.title()).includes(title),
          got: () => p.title(),
        });
      const texts = Array.isArray(s.texts)
        ? s.texts.filter((x): x is string => typeof x === "string")
        : [];
      for (const text of texts)
        checks.push({
          label: `"${text}" is visible`,
          ok: () => probe(() => p.getByText(text).first().isVisible()),
        });
      const elementTarget = t;
      if (hasTarget(elementTarget)) {
        const loc = locate(p, elementTarget);
        const one = loc.first();
        const label = `"${describeTarget(elementTarget)}"`;
        const value = str(s.value);
        const count = num(s.count);
        const inputValue = (): Promise<string | false> =>
          one.inputValue({ timeout: 200 }).catch(() => false as const);
        if (value !== undefined)
          checks.push({
            label: `${label} has value "${value}"`,
            ok: async () => (await inputValue()) === value,
            got: inputValue,
          });
        if (count !== undefined)
          checks.push({
            label: `${label} matches ${count} element(s)`,
            ok: async () => (await loc.count()) === count,
            got: () => loc.count(),
          });
        const state =
          str(s.state) ?? (value === undefined && count === undefined ? "visible" : undefined);
        const states: Record<string, () => Promise<boolean>> = {
          visible: () => probe(() => one.isVisible()),
          hidden: async () => !(await probe(() => one.isVisible())),
          enabled: () => probe(() => one.isEnabled({ timeout: 200 })),
          disabled: () => probe(() => one.isDisabled({ timeout: 200 })),
          checked: () => probe(() => one.isChecked({ timeout: 200 })),
          unchecked: async () =>
            !(await probe(() => one.isChecked({ timeout: 200 }))) && (await loc.count()) > 0,
          editable: () => probe(() => one.isEditable({ timeout: 200 })),
        };
        if (state) {
          const ok = states[state];
          if (!ok)
            throw new Error(`Unknown state "${state}": use ${Object.keys(states).join(", ")}.`);
          checks.push({ label: `${label} is ${state}`, ok });
        }
      }
      if (!checks.length)
        throw new Error("Nothing to check: give text, texts, url, page_title or an element.");
      const deadline = performance.now() + Math.min(num(s.timeout_ms) ?? 3000, MAX_WAIT_MS);
      let failed: Check[];
      for (;;) {
        failed = [];
        for (const c of checks) if (!(await c.ok())) failed.push(c);
        if (!failed.length || performance.now() >= deadline) break;
        await p.waitForTimeout(100);
      }
      if (!failed.length)
        return { pass: true, detail: `PASS: ${checks.map((c) => c.label).join("; ")}.` };
      const lines: string[] = [];
      for (const c of failed)
        lines.push(`${c.label}${c.got ? ` (got ${JSON.stringify(await c.got())})` : ""}`);
      return { pass: false, detail: `FAIL: ${lines.join("; ")}.` };
    },

    async resize(width, height) {
      const w = num(width);
      const h = num(height);
      if (!w || !h)
        throw new Error("resize(width, height) needs two numbers, e.g. resize(390, 844).");
      const p = await m.page();
      const size = `${Math.round(w)}×${Math.round(h)}`;
      return act(
        p,
        async () => {
          await p.setViewportSize({ width: Math.round(w), height: Math.round(h) });
          return `Viewport ${size}.`;
        },
        (changes) => describeResize(changes, size),
      );
    },

    async screenshot(opts) {
      const o = obj(opts);
      const p = await m.page();
      const element = o.element === undefined ? undefined : toTarget(o.element);
      const marks = Array.isArray(o.annotate) ? o.annotate : [];
      const overlays = marks.length ? await annotate(p, marks) : 0;
      let data: Buffer;
      try {
        data =
          element && hasTarget(element)
            ? await onElement(p, element, (loc) => loc.screenshot({ timeout: ACTION_TIMEOUT_MS }))
            : await p.screenshot({ fullPage: o.full_page === true });
      } finally {
        if (overlays)
          await p
            .evaluate(() =>
              document.querySelectorAll("[data-gg-annotation]").forEach((n) => n.remove()),
            )
            .catch(() => {});
      }
      const hash = createHash("sha1").update(data).digest("hex");
      const unchanged = m.lastShotHash.get(p) === hash;
      m.lastShotHash.set(p, hash);
      const name = str(o.as);
      if (o.if_changed === true && unchanged) {
        if (name) m.namedShots.set(name, m.namedShots.get(name) ?? { path: "", data });
        return "Unchanged since the last screenshot (not attached).";
      }
      const out = await saveShot(data);
      if (name) m.namedShots.set(name, { path: out, data });
      return `Saved ${out}${name ? ` as "${name}"` : ""}${overlays ? ` with ${overlays} annotation(s)` : ""}`;
    },

    async variants(opts) {
      const o = obj(opts);
      const p = await m.page();
      const widths = (Array.isArray(o.widths) ? o.widths : [1280, 390])
        .map(num)
        .filter((n): n is number => n !== undefined && n >= 200)
        .slice(0, 4);
      const schemes = (Array.isArray(o.schemes) ? o.schemes : [m.scheme ?? "light"])
        .filter((x): x is "light" | "dark" => x === "light" || x === "dark")
        .slice(0, 2);
      if (!widths.length || !schemes.length)
        throw new Error('variants() needs widths like [1280, 390] and schemes ["light", "dark"].');
      const viewport = p.viewportSize() ?? { width: 1280, height: 800 };
      const scheme0 = m.scheme;
      const rows: { label: string; data: Buffer }[][] = [];
      const notes: string[] = [];
      try {
        for (const scheme of schemes) {
          await m.setScheme(scheme);
          const row: { label: string; data: Buffer }[] = [];
          for (const w of widths) {
            await p.setViewportSize({ width: w, height: w <= 480 ? 844 : 800 });
            await settle(p);
            const label = `${w}px ${scheme}`;
            row.push({ label, data: await p.screenshot({ fullPage: o.full_page === true }) });
            const scroll = await p
              .evaluate(() => document.documentElement.scrollWidth)
              .catch(() => 0);
            if (scroll > w + 1)
              notes.push(`${label}: the page scrolls sideways (${scroll}px wide).`);
          }
          rows.push(row);
        }
      } finally {
        await p.setViewportSize(viewport).catch(() => {});
        await m.setScheme(scheme0).catch(() => {});
      }
      const out = await saveShot(await composeGrid(m, rows), "variants");
      const labels = rows.flat().map((c) => c.label);
      return [`Saved ${out}: ${labels.join(", ")}`, ...notes].join("\n");
    },

    async compare(opts) {
      const o = obj(opts);
      const beforeName = str(o.before) ?? "before";
      const before = m.namedShots.get(beforeName);
      if (!before)
        throw new Error(
          `No screenshot named "${beforeName}". Take screenshot({as: "${beforeName}"}) before editing.`,
        );
      const afterName = str(o.after);
      let after = afterName ? m.namedShots.get(afterName) : undefined;
      if (afterName && !after) throw new Error(`No screenshot named "${afterName}".`);
      if (!after) {
        const data = await (await m.page()).screenshot();
        after = { path: "", data };
        m.namedShots.set("after", after);
      }
      const out = await saveShot(
        await composeGrid(m, [
          [
            { label: "Before", data: before.data },
            { label: "After", data: after.data },
          ],
        ]),
        "compare",
      );
      return before.data.equals(after.data)
        ? `Saved ${out}. Before and after are pixel-identical: the change isn't visible here.`
        : `Saved ${out}`;
    },

    async scheme(value) {
      if (value !== "light" && value !== "dark" && value !== null)
        throw new Error('scheme() takes "light", "dark" or null (the page default).');
      await m.page();
      await m.setScheme(value ?? undefined);
      return value ? `Colour scheme: ${value}.` : "Colour scheme: page default.";
    },

    async record(opts) {
      if (m.recording)
        return `Already recording (started ${Math.round((Date.now() - m.recording.startedAt) / 1000)} s ago).`;
      const o = obj(opts);
      const rec = await m.startRecording(outDir, runSignal);
      const title = str(o.title);
      if (title)
        rec.intro = {
          title,
          lines: Array.isArray(o.steps) ? o.steps.map(String).slice(0, 6) : undefined,
        };
      return "Recording. Use note(text) for captions, then stop().";
    },

    async note(text) {
      if (typeof text !== "string" || !text.trim()) throw new Error("note(text) needs a caption.");
      if (!m.recording) return "Not recording; call record() first.";
      m.recording.note(text.trim().slice(0, 140));
      return "Noted.";
    },

    async stop(opts) {
      const rec = m.takeRecording();
      if (!rec) return "Not recording.";
      try {
        await rec.stop();
        if (!rec.frames.length) throw new Error("The recording captured no frames.");
        const o = obj(opts);
        const verdict = str(o.verdict);
        const tone: SlideTone | undefined =
          verdict === "pass" || verdict === "fail" || verdict === "partial" ? verdict : undefined;
        const outroTitle = str(o.title);
        const out = await renderReel(
          {
            source: { kind: "frames", frames: rec.frames },
            events: rec.events,
            startedAt: rec.startedAt,
            stoppedAt: rec.stoppedAt ?? Date.now(),
            intro: rec.intro,
            outro:
              outroTitle || tone
                ? {
                    title: outroTitle ?? (tone === "pass" ? "Works" : "Needs work"),
                    tone: tone ?? "neutral",
                    lines: Array.isArray(o.lines) ? o.lines.map(String) : undefined,
                  }
                : undefined,
          },
          {
            newPage: (w, h) => m.scratchPage(w, h),
            outBase: path.join(outDir, `video-${Date.now()}`),
          },
        );
        videos.push({
          path: out.path,
          poster: out.poster,
          durationMs: out.durationMs,
          mediaType: out.mediaType,
          width: out.width,
          height: out.height,
        });
        const notes = rec.events.filter((e) => e.kind === "note").length;
        return `Saved video ${out.path} (${(out.durationMs / 1000).toFixed(1)} s, ${notes} caption(s); poster ${out.poster})`;
      } finally {
        await rec.dispose();
      }
    },

    async evaluate(what, ...rest) {
      const w = obj(what);
      const p = await m.page();
      if (typeof w.fn === "string")
        return p.evaluate(`(${w.fn})(${rest.length ? JSON.stringify(rest[0]) : ""})`);
      if (typeof w.expr === "string") return p.evaluate(w.expr);
      throw new Error("evaluate() needs a function or an expression string.");
    },

    async problems() {
      const { console: logs, network } = m.evicted;
      return {
        ...(logs || network ? { evicted: { console: logs, network } } : {}),
        console: m.console
          .filter((c) => c.level === "error" || c.level === "pageerror")
          .map((c) => `[${c.level}] ${c.text}${c.where ? ` (${c.where})` : ""}`),
        network: m.network
          .filter((n) => n.status >= 400 || n.failure)
          .map((n) => `#${n.id} ${n.method} ${shortUrl(n.url)} → ${n.failure ?? n.status}`),
      };
    },

    async requests(opts) {
      const o = obj(opts);
      const all = o.all === true;
      const filter = str(o.filter);
      const lines = m.network
        .filter(
          (n) =>
            (!filter || n.url.includes(filter)) &&
            (all || n.status >= 400 || n.failure || (n.ms ?? 0) > SLOW_REQUEST_MS),
        )
        .map(
          (n) => `#${n.id} ${n.method} ${shortUrl(n.url)} → ${n.failure ?? n.status} (${n.ms} ms)`,
        );
      if (m.omittedPending)
        lines.unshift(`${m.omittedPending} earlier pending requests not shown.`);
      if (m.evicted.network) lines.unshift(`${m.evicted.network} earlier requests evicted.`);
      const now = performance.now();
      for (const [r, t0] of m.pending)
        if ((!filter || r.url().includes(filter)) && (all || now - t0 > SLOW_REQUEST_MS))
          lines.push(
            `${r.method()} ${shortUrl(r.url())} → pending (${Math.round(now - t0)} ms so far)`,
          );
      return lines.length
        ? clip(lines.join("\n"), 8000)
        : all
          ? "No requests."
          : "No failed or slow requests.";
    },

    async request(id) {
      const n = m.network.find((r) => r.id === num(id));
      const requestId = num(id);
      if (
        !n &&
        requestId !== undefined &&
        Number.isInteger(requestId) &&
        requestId > 0 &&
        requestId <= m.evicted.network
      )
        return `Request #${requestId} was evicted.`;
      if (!n) return `No request #${String(id)}.`;
      const out = [
        `#${n.id} ${n.method} ${n.url} → ${n.failure ?? n.status} (${n.ms} ms, ${n.type})`,
      ];
      const body = n.request.postData();
      if (body)
        out.push(
          `Request body (${n.request.headers()["content-type"] ?? "unknown type"}): ${clip(body, 2000)}`,
        );
      if (n.response) {
        out.push(`Response type: ${n.response.headers()["content-type"] ?? "unknown"}`);
        // Chrome never delivers a body the page didn't read (e.g. an ignored 500).
        out.push(
          `Response body: ${clip(await within(n.response.text(), 2000, "(not available: the page never read it)"), 4000)}`,
        );
      }
      return out.join("\n");
    },

    async fetch(url, init) {
      if (typeof url !== "string") throw new Error("fetch(url) needs a URL string.");
      const o = obj(init);
      const p = await m.page();
      return p.evaluate(
        async ([u, i]) => {
          const r = await fetch(u, i);
          return {
            status: r.status,
            ok: r.ok,
            statusText: r.statusText,
            url: r.url,
            headers: Object.fromEntries(r.headers),
            body: await r.text(),
          };
        },
        [
          url,
          {
            method: str(o.method),
            headers: obj(o.headers) as Record<string, string>,
            body: str(o.body),
            credentials: "include" as const,
          },
        ] as const,
      );
    },

    async wait(ms) {
      const t = Math.max(0, Math.min(num(ms) ?? 0, MAX_WAIT_MS));
      await new Promise((r) => setTimeout(r, t));
      return null;
    },
  };

  return async (name, args) => {
    const fn = Object.hasOwn(api, name) ? api[name] : undefined;
    if (!fn) throw new Error(`Unknown browser function ${name}.`);
    // Only the sandbox owns a lease: an abandoned page evaluation may never settle.
    if (!READ_ONLY_CALLS.has(name) && (await m.owner()) === "human")
      throw new Error(
        "The user has taken over the browser. Wait until they give it back, then call again.",
      );
    signal.throwIfAborted();
    return fn(...args);
  };
}
