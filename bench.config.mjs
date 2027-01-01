// node ~/.gg/skills/bench/bench.mjs -P   |   node bench.config.mjs --webkit
// Frame runs: node bench.config.mjs --chromium .bench/before.json [warm rounds]
// Extra groups: --groups git,lists,burst. Pause before named first actions: --idle git,git-close
import { parseArgs } from "node:util";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";

const app = createRequire(new URL("./gg-app/package.json", import.meta.url));
const port = 14723;
const url = `http://127.0.0.1:${port}/`;
export async function serve(plugin) {
  const { build, preview } = await import(pathToFileURL(app.resolve("vite")));
  const root = path.join(import.meta.dirname, "gg-app");
  const outDir = path.join(import.meta.dirname, ".bench", plugin ? "pacing-native" : "app");
  await build({
    root,
    logLevel: "error",
    plugins: [
      plugin,
      {
        name: "app-performance",
        transformIndexHtml: {
          order: "pre",
          handler: (html) => html.replace("/src/main.tsx", "/scripts/fixtures/app-performance.tsx"),
        },
      },
    ],
    build: { outDir, sourcemap: true, rolldownOptions: { output: { strictExecutionOrder: true } } },
  });
  return preview({
    root,
    plugins: [plugin],
    build: { outDir },
    preview: { host: "127.0.0.1", port, strictPort: true },
  });
}

const viewport = { width: 1280, height: 900 };
const draft = "Check this draft";
const metrics = async (p) => {
  const { metrics } = await p.cdp("Performance.getMetrics");
  return Object.fromEntries(metrics.map((m) => [m.name, m.value]));
};
export const bottom = () => {
  const el = document.querySelector(".transcript");
  return el && Math.abs(el.scrollHeight - el.clientHeight - el.scrollTop) <= 2;
};
export const loaded = () => window.bench?.ready && window.bench.complete("Alpha");
function scenario(kind, size) {
  const cold = kind === "restore";
  const streaming = kind === "type" || kind === "scroll";
  const address = `${url}?size=${size}`;
  let start;
  return {
    name: `${kind}-${size}`,
    // A real saved draft survives a reload; give each typing sample a clean window.
    cold: cold || kind === "type",
    ...(kind === "switch" ? { warmup: 1 } : {}),
    budget: {
      background_reads: kind === "switch" || kind === "return" ? 4 : 2,
      ...(kind === "idle" ? { replaced_rows: 0 } : {}),
      ...(kind === "return" ? { replaced_rows: 0, offset_drift_px: 1, blank_frames: 0 } : {}),
    },
    check: (result) => result,
    browser: {
      viewport,
      async before(p) {
        if (p.cdp) {
          await p.cdp("Performance.enable", { timeDomain: "threadTicks" });
          if (cold)
            await p.cdp("Page.addScriptToEvaluateOnNewDocument", {
              source: "window.__benchStart?.()",
            });
        }
        if (!cold) {
          await p.goto(address);
          await p.waitFor(loaded);
          await p.waitFor(bottom);
          if (streaming) {
            await p.eval(() => window.bench.stream());
            await p.waitFor(() =>
              document.querySelector(".transcript").textContent.includes("Live response."),
            );
            await p.waitFor(bottom);
          }
          if (kind === "type") await p.focus(".inputrow textarea");
          if (kind === "idle") await p.wait(1000);
        }
        if (p.cdp) start = await metrics(p);
      },
      async action(p, ctx) {
        let id = "Alpha";
        if (cold) {
          await p.goto(address);
          await p.waitFor(
            () => window.bench?.ready && document.querySelector(".transcript .hljs-keyword"),
          );
          ctx.mark("ready");
          await p.waitFor(loaded);
          await p.waitFor(bottom);
        } else if (kind === "return") {
          const result = await p.eval(() => window.bench.roundTrip());
          for (const [name, value] of Object.entries(result)) ctx.metric(name, value);
          if (result.first_correct_ms < 0 || !result.retained_rows)
            throw new Error(JSON.stringify(result));
        } else if (kind === "switch") {
          await p.hover('.srow[title^="Gamma work"]');
          await p.click('.srow[title^="Beta work"]');
          await p.waitFor(
            () =>
              window.bench.complete("Beta") &&
              document.querySelector('.srow[title^="Beta work"][aria-current]'),
          );
          ctx.mark("session");
          await p.click('.rail [aria-label="Chat"]');
          await p.waitFor(() => window.bench.complete("Chat"));
          await p.waitFor(bottom);
          id = "Chat";
        } else if (kind === "idle") {
          const replaced = await p.eval(async () => {
            const rows = [...document.querySelectorAll(".transcript .user-msg")];
            await new Promise((resolve) => setTimeout(resolve, 1000));
            return rows.filter((row) => !row.isConnected).length;
          });
          ctx.metric("replaced_rows", replaced);
          if (replaced) throw new Error(`Idle session replaced ${replaced} rows`);
        } else {
          if (kind === "scroll") {
            await p.scroll(".transcript", -350);
            await p.waitFor(() => {
              const el = document.querySelector(".transcript");
              return el.scrollTop + el.clientHeight < el.scrollHeight - 200;
            });
          }
          const top = await p.eval(() => document.querySelector(".transcript").scrollTop);
          for (const word of draft.split(" ")) {
            await p.eval((chunk) => window.bench.delta(`Next ${chunk}. `), word);
            if (kind === "type")
              await p.type(`${word === "Check" ? "" : " "}${word}`, { delay: 12 });
            else await p.wait(32);
          }
          await p.waitFor(() =>
            document.querySelector(".transcript").textContent.includes("Next draft."),
          );
          if (kind === "scroll") {
            const after = await p.eval(() => document.querySelector(".transcript").scrollTop);
            if (Math.abs(top - after) > 2)
              throw new Error(`Reading anchor moved: ${top} -> ${after}`);
            await p.scroll(".transcript", 100000);
          } else {
            await p.waitFor((length) => window.bench.inputTimes.length === length, {
              arg: draft.length,
            });
          }
          await p.waitFor(bottom);
        }
        if (p.cdp) {
          const end = await metrics(p);
          await p.cdp("Performance.disable");
          ctx.metric("cpu_ms", (end.TaskDuration - start.TaskDuration) * 1000);
          ctx.metric("heap_bytes", end.JSHeapUsedSize);
        }
        const { calls, inputTimes, ready, ok, value, unknown } = await p.eval(
          ({ id, live }) => ({
            calls: window.bench.calls,
            inputTimes: window.bench.inputTimes,
            ready: window.bench.ready,
            ok: window.bench.complete(id, live),
            value: document.querySelector(".inputrow textarea")?.value,
            unknown: window.motionBridge.unknown,
          }),
          {
            id,
            live: streaming
              ? `Live response. ${draft
                  .split(" ")
                  .map((word) => `Next ${word}.`)
                  .join(" ")}`
              : undefined,
          },
        );
        if (cold) ctx.metric("app_ready_ms", ready);
        if (inputTimes.length)
          ctx.metric(
            "input_paint_ms",
            inputTimes.sort((a, b) => a - b)[Math.floor(inputTimes.length / 2)],
          );
        ctx.metric(
          "bridge_calls",
          Object.values(calls).reduce((a, b) => a + b, 0),
        );
        ctx.metric("background_reads", calls.agent_background_sessions ?? 0);
        if (!ok || unknown.length || value !== (kind === "type" ? draft : ""))
          throw new Error(JSON.stringify({ ok, value, unknown }));
        return true;
      },
    },
  };
}
const cases = ["small", "medium"].flatMap((size) =>
  ["restore", "switch", "return", "type", "scroll", "idle"].map((kind) => scenario(kind, size)),
);
export default {
  serve: { cmd: "node bench.config.mjs --serve", url },
  check:
    "pnpm --filter gg-app test useWindowSessions App.mode-switch Markdown.highlight StreamingMarkdown App.session-open App.activity useTranscriptScroll",
  cases,
};
export async function runWebKitAction(test, page) {
  const measured = new Map();
  await test.browser.action(page, {
    metric: (name, value) => measured.set(name, value),
    mark() {},
  });
  if (test.name.startsWith("return-"))
    console.log(test.name, JSON.stringify(Object.fromEntries(measured)));
  for (const [name, limit] of Object.entries(test.budget)) {
    const value = measured.get(name);
    if (!Number.isFinite(value) || value > limit)
      throw new Error(`${test.name}: expected ${name} <= ${limit}, got ${value}`);
  }
}

const quantile = (values, q) => {
  const sorted = [...values].sort((a, b) => a - b);
  if (q === 0.5 && !(sorted.length % 2))
    return (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  return sorted[Math.ceil(q * sorted.length) - 1];
};
export function frameSummary(samples, expected = samples.length) {
  if (
    !samples.length ||
    samples.length !== expected ||
    samples.some(
      (s) =>
        s.focused !== true ||
        (s.idleMs !== undefined && (!Number.isFinite(s.idleMs) || s.idleMs < 32000)) ||
        s.gaps.length < 2 ||
        !Number.isFinite(s.idle) ||
        !(s.idle > 0) ||
        s.gaps.some((g) => g <= 0) ||
        (s.exit &&
          (!Number.isFinite(s.firstMotion) ||
            !Number.isFinite(s.removal) ||
            !Number.isFinite(s.exitEnd) ||
            s.firstMotion < 0 ||
            s.removal < 0 ||
            s.exitEnd <= s.firstMotion ||
            Math.max(s.exitEnd, s.removal) > s.settled ||
            !s.animations)) ||
        (s.replyRequired && (!Number.isFinite(s.reply) || s.reply < 0 || s.reply > s.settled)) ||
        !s.ok ||
        ![s.feedback, s.correct, s.settled, ...s.gaps].every(Number.isFinite) ||
        s.feedback < 0 ||
        s.correct < s.feedback ||
        s.settled < s.correct,
    )
  )
    throw Error("Incomplete frame sample");
  const gaps = samples.flatMap((s) => s.gaps);
  const summary = {
    n: samples.length,
    frames: gaps.length,
    worst: Math.max(...gaps),
    p95Gap: quantile(gaps, 0.95),
    p95Ratio: quantile(
      samples.flatMap((s) => s.gaps.map((g) => g / s.idle)),
      0.95,
    ),
    missed: samples.reduce(
      (total, s) => total + s.gaps.reduce((n, g) => n + Math.max(0, Math.round(g / s.idle) - 1), 0),
      0,
    ),
    stalls: samples.filter((s) => s.gaps.some((g) => g > 50)).length,
    late: samples.filter((s) => (s.firstMotion ?? s.feedback) > 2 * s.idle).length,
    lateTrials: samples.flatMap((s, i) =>
      (s.firstMotion ?? s.feedback) > 2 * s.idle ? [i + 1] : [],
    ),
    spikes: samples.flatMap((s, i) =>
      s.gaps.flatMap((ms, j) =>
        ms > 50 || ms >= 1.5 * s.idle ? [{ trial: i + 1, frame: j + 1, ms }] : [],
      ),
    ),
  };
  for (const field of [
    "idle",
    "feedback",
    "firstMotion",
    "response",
    "removal",
    "exitEnd",
    "reply",
    "correct",
    "settled",
    "cpu",
    "heapBytes",
    "nodes",
    "idleMs",
    "animations",
  ]) {
    const values = samples.map((s) =>
      field === "response" ? (s.firstMotion ?? s.feedback) : s[field],
    );
    if (values.every(Number.isFinite)) {
      summary[field] = quantile(values, 0.5);
      summary[field + "P95"] = quantile(values, 0.95);
    }
  }
  return summary;
}

function actions(group, narrow) {
  const label = (name) => `[aria-label="${name}"]`;
  const rail = (name) => `.rail ${label(name)}`;
  const row = (name) => `.srow[title^="${name} work"]`;
  const toggle = '[aria-label*=" sidebar ("]';
  const right = label("Show side panel"),
    close = label("Close the side panel");
  const open = ".studio-aside[data-open]" + (narrow ? "[data-overlay]" : ":not([data-overlay])");
  const menu = (name, key, surface) => [
    [name, key, surface],
    [name + "-close", "escape", "!" + surface],
  ];
  const session = (name, key, id, signal) => [name, key, "session:" + id, signal];
  switch (group) {
    case "shell":
      return [
        ...(narrow
          ? [
              ["peek", toggle, ".studio-win[data-peek]"],
              ["peek-close", toggle, "!.studio-win[data-peek]"],
            ]
          : [
              ["dock-close", toggle, ".studio-win[data-layout=rail]"],
              ["dock", toggle, ".studio-win[data-layout=open]"],
            ]),
        [
          "reverse",
          toggle,
          narrow ? "!.studio-win[data-peek]" : ".studio-win[data-layout=open]",
          null,
          toggle,
        ],
        ["panel", right, open + ' [aria-label="Preview"]', open],
        [
          "view-tab",
          `.sp-tab${label("GG's view")}`,
          `.studio-aside [role=region]${label("GG's view")}`,
          `.sp-tab${label("GG's view")}[aria-selected=true]`,
        ],
        [
          "app-tab",
          ".sp-tab" + label("App"),
          open + ' [aria-label="Preview"]',
          ".sp-tab[aria-label=App][aria-selected=true]",
        ],
        ...(narrow
          ? []
          : [
              ["expand", label("Expand panel"), ".studio-win[data-expanded]"],
              ["split", label("Restore split view"), "!.studio-win[data-expanded]"],
            ]),
        ["panel-close", close, "!.studio-aside[data-open]"],
        ["panel-reverse", right, "!.studio-aside[data-open]", open, close],
      ];
    case "menus":
      return [
        ...menu("model", ".model-key", ".model-pop .model-current"),
        ...menu("tools", ".tools-key", ".tools-pop[data-panel=switches]"),
        ...menu("more", ".more-key", ".tools-pop[data-panel=more]"),
        ...menu("context", "context", ".ctx-menu .ctx-item"),
        ...menu("slash", "/", ".slash-commands .slash-item"),
        ...menu("mention", "@", ".mention-name"),
        ...menu("search", "search", ".side-search input:focus"),
        ...menu("appearance", rail("Backgrounds and themes"), ".appearance-picker .look-tile"),
      ];
    case "dropdown":
      return menu("dropdown", ".dropdown-trigger", ".dropdown-list [role=option]");
    case "sessions":
      return [
        session("session", row("Beta"), "Beta", row("Beta") + "[aria-current]"),
        session("return", row("Alpha"), "Alpha", row("Alpha") + "[aria-current]"),
        ["settings", rail("Settings"), ".settings-screen .settings-page"],
        session("settings-return", rail("Settings"), "Alpha", rail("Code") + "[aria-current]"),
        session("chat", rail("Chat"), "Chat", rail("Chat") + "[aria-current]"),
        session("motion", rail("Motion"), "Motion", rail("Motion") + "[aria-current]"),
        ["goals", rail("Goal"), ".studio-main[aria-label=Goals]", rail("Goal") + "[aria-current]"],
        ["play", rail("Play"), ".play-page", rail("Play") + "[aria-current]"],
        session("code", rail("Code"), "Alpha", rail("Code") + "[aria-current]"),
        ["project", label("New session in other"), "fresh:other"],
        session("project-return", row("Alpha"), "Alpha", row("Alpha") + "[aria-current]"),
        ["new", rail("New session"), "fresh:bench"],
        session("new-return", row("Alpha"), "Alpha", row("Alpha") + "[aria-current]"),
      ];
    case "git":
      return [
        ["git", "#changes-key", "files", open],
        [
          "branches",
          "#side-panel-branches",
          "branches",
          "#side-panel-branches[aria-selected=true]",
        ],
        ["changes", "#side-panel-changes", "files", "#side-panel-changes[aria-selected=true]"],
        ["git-close", close, "!.studio-aside[data-open]"],
      ];
    case "lists":
      return [
        session("long-session", row("Beta"), "Beta", row("Beta") + "[aria-current]"),
        session("long-return", row("Alpha"), "Alpha", row("Alpha") + "[aria-current]"),
        ["long-search", "search", ".side-search input:focus"],
        ["filter", "filter", "filtered"],
        ["unfilter", "escape", "unfiltered"],
        ["long-search-close", "escape", "!.side-search input:focus"],
      ];
    case "burst":
      return [["burst", "burst", "complete-burst", "first-word"]];
    case "stream":
      return [
        ["typing", "type", "typed", "draft"],
        ["scroll", "scroll", "scrolled", "offset"],
      ];
  }
}

// Sample callback gaps, not browser-supplied frame timestamps that can precede a long task.
export async function observeAction([name, key, goal, signal, reverse]) {
  const find = (s) => document.querySelector(s);
  const input = () => find(".inputrow textarea");
  const bench = window.bench;
  const frame = () =>
    new Promise((resolve) => requestAnimationFrame(() => resolve(performance.now())));
  const setInput = (value, el = input()) => {
    el.focus();
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, value);
    el.dispatchEvent(
      new InputEvent("input", { bubbles: true, inputType: "insertText", data: value }),
    );
  };
  const chat = find(".transcript");
  const top = chat?.scrollTop;
  const initial = input()?.value;
  const text = `${key} delta ${initial?.length}.`;
  const commit = find(".git-ship");
  const burst = key === "burst" ? bench.nextBurst() : null;
  const match = (s) => {
    if (s === "files" || s === "branches") {
      const files = s === "files";
      const list = find(
        `.studio-aside[data-open] .sp-list[aria-label=${files ? "Changes" : "Branches"}]`,
      );
      return (
        list?.childElementCount === 199 &&
        list.lastElementChild.querySelector(".sp-row-name")?.textContent ===
          (files ? "item198.ts" : "topic198")
      );
    }
    if (s === "filtered" || s === "unfiltered") {
      const filtered = s === "filtered";
      return (
        find(".side-search input:focus")?.value === (filtered ? "Archive96" : "") &&
        document.querySelectorAll(".side-scroll .srow:not(.srow-more)").length ===
          (filtered ? 1 : 100) &&
        !!find('.srow[title^="Archive96 work"]')
      );
    }
    if (s === "first-word" || s === "complete-burst") {
      const tail = chat.querySelectorAll(".assistant-msg");
      const text = tail[tail.length - 1].textContent.trim();
      return s === "first-word" ? text.startsWith(burst.first) : text === burst.full;
    }
    if (s.startsWith("session:")) return bench.complete(s.slice(8));
    if (s.startsWith("fresh:"))
      return (
        bench.target.cwd === "/fictional/" + s.slice(6) &&
        bench.target.sessionPath.endsWith("/New.jsonl") &&
        input() &&
        !find(".transcript .user-msg,.transcript-skeleton")
      );
    if (s === "draft") return input().value === initial + "x";
    if (s === "offset") return chat.scrollTop < top - 100;
    if (s === "typed")
      return (
        input().value === initial + "x" &&
        document.activeElement === input() &&
        chat.textContent.includes(text)
      );
    if (s === "scrolled") return chat.scrollTop < top - 100 && chat.textContent.includes(text);
    return s[0] === "!" ? !find(s.slice(1)) : !!find(s);
  };
  const press = (k) => {
    if (k === "escape" || k === "search")
      document.activeElement.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: k === "search" ? "k" : "Escape",
          ctrlKey: k === "search",
          bubbles: true,
          cancelable: true,
        }),
      );
    else if (k === "context")
      find(".srow").dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          clientX: 150,
          clientY: 180,
          cancelable: true,
          button: 2,
        }),
      );
    else if (k === "burst") void burst.send();
    else if (k === "filter") setInput("Archive96", find(".side-search input"));
    else if (k === "/" || k === "@") setInput(k);
    else if (k === "type" || k === "scroll") {
      if (k === "type") setInput(initial + "x");
      else {
        chat.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: -180 }));
        chat.scrollBy(0, -180);
      }
      void bench.delta(" " + text + " ");
    } else {
      const el = find(k);
      if (!el || el.disabled || el.closest("[inert]")) throw Error("Unavailable: " + k);
      el.click();
    }
  };
  if (!reverse && match(goal)) throw Error("Already at " + goal);
  const exitHost =
    key === "escape" && goal.startsWith("!")
      ? find(goal.slice(1))?.closest(".floating-surface")
      : null;
  const expectedExit = exitHost?.firstElementChild?.matches(".slash-menu")
    ? "menu-sink"
    : exitHost?.firstElementChild?.matches(".dropdown-menu,.pop-panel")
      ? "pop-out"
      : null;
  const replyRequired =
    (goal.startsWith("session:") && name !== "settings-return") || goal.startsWith("fresh:");
  const previous = bench.lastReply;
  let firstMotion, removal, exitEnd, reply;
  const onAnimation = (event) => {
    if (event.animationName !== expectedExit) return;
    if (event.type === "animationstart") firstMotion ??= elapsed();
    else if (event.type === "animationend") exitEnd ??= elapsed();
    else cancelled = true;
  };
  let cancelled = false;
  const events = ["animationstart", "animationend", "animationcancel"];
  if (expectedExit) for (const type of events) document.addEventListener(type, onAnimation, true);
  const existing = new Set(document.getAnimations());
  const gaps = [];
  // Dispatch between paints, not inside the callback whose paint we are timing.
  // Don't prime the rendering loop with a frame after a real idle wait.
  let last;
  if (bench.idleStart === undefined) {
    last = await frame();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  const start = performance.now();
  const idleMs = bench.idleStart === undefined ? undefined : start - bench.idleStart;
  bench.idleStart = undefined;
  last ??= start;
  let feedback,
    correct,
    changed = false,
    reversed = false,
    anchored;
  const elapsed = () => performance.now() - start;
  const exitNode = exitHost?.firstElementChild;
  let playback;
  const tick = async () => {
    const now = await frame();
    gaps.push(now - last);
    last = now;
    if (expectedExit) {
      if (!exitNode.isConnected) removal ??= elapsed();
      if (cancelled) throw Error(`Cancelled ${expectedExit}: ${name}`);
      // Some WebKit versions expose pseudo-element animations only through WAAPI.
      if (playback?.currentTime > 0 && playback.playState === "running") firstMotion ??= elapsed();
      if (playback?.playState === "finished") exitEnd ??= elapsed();
    }
    if (
      replyRequired &&
      bench.lastReply !== previous &&
      bench.lastReply?.path === bench.target.sessionPath
    )
      reply ??= bench.lastReply.time - start;
    if (elapsed() > 4000)
      throw Error(`Timeout: ${name} ${goal} motion=${firstMotion} end=${exitEnd} reply=${reply}`);
  };
  const animations = new Set();
  const collect = () => {
    for (const a of document.getAnimations()) {
      if (existing.has(a) || !Number.isFinite(a.effect?.getTiming().iterations)) continue;
      animations.add(a);
      if (expectedExit && a.animationName === expectedExit) playback = a;
    }
  };
  try {
    press(key);
    do {
      await tick();
      if (!changed && (reverse && !signal ? !match(goal) : match(signal || goal))) changed = true;
      const ready = (!reverse || reversed) && match(goal);
      if (name === "return" && !find(".transcript .user-msg")) throw Error("Blank cached return");
      if ((changed && feedback == null) || ready) {
        // First task after the matching frame is a paint proxy, not a display timestamp.
        await new Promise((resolve) => setTimeout(resolve, 0));
        feedback ??= elapsed();
        if (ready) correct = elapsed();
      }
      if (reverse && !reversed && changed && elapsed() >= 50) {
        press(reverse);
        reversed = true;
      }
    } while (correct == null);
    if (goal === "scrolled") anchored = chat.scrollTop;
    await tick();
    collect();
    const capturing = () =>
      exitHost?.hasAttribute("data-local-transitions") ||
      document.documentElement.hasAttribute("data-local-transitions");
    while (
      [...animations].some((a) => a.playState === "running" || a.pending) ||
      capturing() ||
      (replyRequired && reply == null) ||
      (expectedExit && exitEnd == null)
    ) {
      await tick();
      if (expectedExit && !playback && firstMotion == null) collect();
      if (expectedExit && !capturing() && !playback && !firstMotion)
        throw Error(`Missing ${expectedExit}: ${name}`);
    }
    // Include the commit that consumes a delayed reply, not just the bridge resolution.
    if (replyRequired) await tick();
  } finally {
    if (expectedExit)
      for (const type of events) document.removeEventListener(type, onAnimation, true);
  }
  const settled = Math.max(correct, elapsed());
  if (key === "escape" && (name === "mention-close" || name === "slash-close")) setInput("");
  if (anchored != null && Math.abs(chat.scrollTop - anchored) > 1)
    throw Error(`Lost reading anchor: ${top} → ${anchored} → ${chat.scrollTop}`);
  if (!bench.focused || !document.hasFocus() || document.hidden)
    throw Error(`Lost foreground: ${name}`);
  if (
    (name === "git" || name === "git-close") &&
    (!commit || find(name === "git" ? ".git-pane .git-ship" : "#changes-key") !== commit)
  )
    throw Error("Commit control replaced");
  if (burst && Math.abs(chat.scrollHeight - chat.clientHeight - chat.scrollTop) > 1)
    throw Error("Burst lost bottom pin");
  const ok = !!match(goal) && !window.motionBridge.unknown.length;
  if (!ok) throw Error("Incorrect: " + goal + " " + window.motionBridge.unknown.join(","));
  const count = animations.size + Number(!!expectedExit && !playback && firstMotion != null);
  return {
    feedback,
    correct,
    settled,
    gaps,
    focused: true,
    idleMs,
    animations: count,
    ok,
    exit: expectedExit,
    firstMotion,
    removal,
    exitEnd,
    replyRequired,
    reply,
  };
}

export function interactionJobs({
  rounds = 10,
  cold = false,
  idle = [],
  groups = ["shell", "menus", "dropdown", "sessions", "stream"],
} = {}) {
  if (!Number.isInteger(rounds) || rounds < (cold ? 1 : 0)) throw Error("Invalid round count");
  const jobs = [];
  for (let trial = 0; trial < (cold ? rounds : 1); trial++) {
    for (const group of groups)
      for (const narrow of group === "shell" ? [false, true] : [false]) {
        const scene = narrow ? "plain" : "moving";
        const steps = actions(group, narrow);
        if (!steps) throw Error("Unknown group: " + group);
        jobs.push({
          group,
          scene,
          trial,
          rounds: cold ? 0 : rounds,
          steps,
          idle: steps.map(([name]) => name).filter((name) => idle.includes(name)),
          viewport: { width: narrow ? 780 : 1680, height: 900 },
          query: `?scene=${scene}&size=${narrow ? "small" : "long"}${["dropdown", "git", "lists"].includes(group) ? "&" + group : ""}`,
        });
      }
  }
  for (const name of idle)
    if (!jobs.some((job) => job.idle.includes(name))) throw Error("Unknown idle action: " + name);
  return jobs;
}

export async function waitForIdle() {
  window.bench.idleStart = performance.now();
  await new Promise((resolve) => setTimeout(resolve, 32000));
  if (!window.bench.focused) throw Error("Lost foreground while idle");
}

export async function prepareFixture({ group, scene }) {
  if (group === "stream") await window.bench.stream();
  await new Promise((resolve) => setTimeout(resolve, 400));
  const root = document.documentElement;
  if (!document.hasFocus() || document.hidden) throw Error("Fixture must be in foreground");
  window.bench.focused = true;
  const invalidate = () => {
    window.bench.focused = false;
  };
  window.addEventListener("blur", invalidate);
  document.addEventListener("visibilitychange", invalidate);
  if (group === "lists" && !document.querySelector('.srow[title^="Archive96 work"]'))
    throw Error("Missing long session list");
  if (
    root.dataset.wallpaper !== (scene === "plain" ? "onyx" : "glade") ||
    root.hasAttribute("data-drift") !== (scene === "moving")
  )
    throw Error("Appearance not installed");
  const gaps = [];
  let last;
  for (let i = 0; i < 26; i++) {
    const t = await new Promise((resolve) =>
      requestAnimationFrame(() => resolve(performance.now())),
    );
    if (i) gaps.push(t - last);
    last = t;
  }
  return gaps.sort((a, b) => a - b)[12];
}

export async function collectInteractions(options, run) {
  const data = {},
    startup = {};
  const jobs = interactionJobs(options);
  for (const job of jobs) {
    const { samples, launchToReady, ready } = await run(job);
    if (
      !Number.isFinite(ready) ||
      ready <= 0 ||
      (options.cold && !(launchToReady > 0)) ||
      samples.length !== job.steps.length * (job.rounds + 1)
    )
      throw Error("Incomplete job: " + job.group);
    (startup[`${job.scene}/${job.group}`] ??= []).push({ ready, launchToReady });
    for (const [i, sample] of samples.entries()) {
      const name = job.steps[i % job.steps.length][0];
      const phase = i >= job.steps.length ? "warm" : job.idle.includes(name) ? "idle" : "first";
      const key = `${job.scene}/${name}/${phase}`;
      if ((phase === "idle") !== (sample.idleMs !== undefined)) throw Error(`Wrong phase: ${key}`);
      if (sample.name !== name) throw Error(`Unexpected sample: ${key}`);
      (data[key] ??= []).push(sample);
      options.onSample?.(key, sample);
    }
    console.log(
      job.scene,
      job.group,
      options.cold ? `first use ${job.trial + 1}` : `${job.rounds + 1} rounds checked`,
    );
  }
  const summary = Object.fromEntries(
    Object.entries(data).map(([k, v]) => [
      k,
      frameSummary(v, options.cold || k.endsWith("/warm") ? (options.rounds ?? 10) : 1),
    ]),
  );
  return { cold: !!options.cold, startup, data, summary };
}

export async function measureInteractions(browser, options = {}) {
  return collectInteractions(options, async (job) => {
    const start = performance.now();
    const processBrowser = options.cold ? await browser.launch() : browser;
    const page = await processBrowser.newPage({ viewport: job.viewport });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e));
    const cdp =
      processBrowser.browserType().name() === "chromium"
        ? await page.context().newCDPSession(page)
        : null;
    const task = async () =>
      Object.fromEntries(
        (await cdp.send("Performance.getMetrics")).metrics.map(({ name, value }) => [name, value]),
      );
    if (cdp) await cdp.send("Performance.enable", { timeDomain: "threadTicks" });
    let step;
    try {
      await page.goto(url + job.query);
      await page.waitForFunction(loaded, undefined, { timeout: 6000 });
      await page.waitForFunction(bottom);
      const launchToReady = options.cold ? performance.now() - start : undefined;
      const ready = await page.evaluate(() => window.bench.ready);
      const idle = await page.evaluate(prepareFixture, job);
      const samples = [];
      for (let i = 0; i <= job.rounds; i++)
        for (step of job.steps) {
          if (i === 0 && job.idle.includes(step[0])) await page.evaluate(waitForIdle);
          const before = cdp ? await task() : null;
          const sample = await page.evaluate(observeAction, step);
          if (cdp) {
            const after = await task();
            sample.cpu = (after.TaskDuration - before.TaskDuration) * 1000;
            sample.heapBytes = after.JSHeapUsedSize;
            sample.nodes = after.Nodes;
          }
          if (errors.length) throw errors[0];
          samples.push({ ...sample, name: step[0], idle });
        }
      return { samples, ready, launchToReady };
    } catch (e) {
      console.error(
        step,
        await page.evaluate(() => [
          window.motionBridge?.unknown,
          window.bench?.target,
          document.activeElement?.className,
          document.body.innerText.slice(-340),
        ]),
      );
      throw e;
    } finally {
      await page.close();
      if (options.cold) await processBrowser.close();
    }
  });
}

if (process.argv[2] === "--serve") await serve();
if (["--webkit", "--chromium"].includes(process.argv[2])) {
  const server = await serve();
  const engine = app("playwright")[process.argv[2].slice(2)];
  const {
    values: { cold, groups, idle },
    positionals: [out, rounds],
  } = parseArgs({
    args: process.argv.slice(3),
    allowPositionals: true,
    options: { cold: { type: "boolean" }, groups: { type: "string" }, idle: { type: "string" } },
  });
  const browser = cold ? engine : await engine.launch();
  try {
    if (cold && !out) throw Error("--cold needs an output path");
    if (out) {
      const { writeFile } = await import("node:fs/promises");
      const result = await measureInteractions(browser, {
        rounds: Number(rounds ?? 10),
        cold,
        groups: groups?.split(","),
        idle: idle?.split(","),
      });
      await writeFile(out, JSON.stringify(result, null, 2), { flag: "wx" });
    } else
      for (const test of cases.flatMap((t) =>
        t.name.startsWith("return-") ? Array(5).fill(t) : [t],
      )) {
        const page = await browser.newPage({ viewport });
        page.setDefaultTimeout(5000);
        const errors = [];
        page.on("pageerror", (error) => errors.push(error));
        const p = {
          goto: (u) => page.goto(u),
          waitFor: (fn, opts) => page.waitForFunction(fn, opts?.arg),
          wait: (ms) => page.waitForTimeout(ms),
          eval: (fn, arg) => page.evaluate(fn, arg),
          focus: (s) => page.focus(s),
          type: (text, opts) => page.keyboard.type(text, opts),
          click: (s) => page.click(s),
          hover: (s) => page.hover(s),
          scroll: async (s, dy) => {
            await page.hover(s);
            await page.mouse.wheel(0, dy);
          },
        };
        try {
          await test.browser.before(p);
          await runWebKitAction(test, p);
          if (errors.length) throw errors[0];
          console.log(test.name, "passed");
        } catch (error) {
          console.error(
            test.name,
            await page.evaluate(() => [
              window.motionBridge?.unknown,
              window.bench?.calls,
              document.body.innerText.slice(-400),
            ]),
          );
          throw error;
        } finally {
          await page.close();
        }
      }
  } finally {
    if (!cold) await browser.close();
    await server.close();
  }
}
