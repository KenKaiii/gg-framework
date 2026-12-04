// Bench-only timer tracer (bench-control builds with GG_BENCH_TIMERS=1).
// Counts every setInterval / setTimeout / requestAnimationFrame callback and
// every Tauri invoke by where it was scheduled, split by page visibility.
(() => {
  if (window.__ggBench) return;
  const sites = new Map();
  const invokes = new Map();
  const siteOf = () => {
    const lines = (new Error().stack || "").split("\n");
    return lines.slice(2, 7).join(" < ");
  };
  const entry = (kind, fn, delay) => {
    const site = siteOf();
    const key = `${kind}|${delay ?? ""}|${site}`;
    let e = sites.get(key);
    if (!e) {
      e = { kind, delay: delay ?? null, site, src: String(fn).slice(0, 160), created: 0, live: 0, visible: 0, hidden: 0, unfocused: 0 };
      sites.set(key, e);
    }
    e.created++;
    return e;
  };
  const fired = (e) => {
    if (document.visibilityState !== "visible") e.hidden++;
    else if (!document.hasFocus()) e.unfocused++;
    else e.visible++;
  };
  const wrap = (kind, e, fn, once) =>
    function (...args) {
      fired(e);
      if (once) e.live--;
      return typeof fn === "function" ? fn.apply(this, args) : undefined;
    };
  const intervals = new Map();
  const timeouts = new Map();
  const frames = new Map();
  const native = {
    setInterval: window.setInterval.bind(window),
    clearInterval: window.clearInterval.bind(window),
    setTimeout: window.setTimeout.bind(window),
    clearTimeout: window.clearTimeout.bind(window),
    raf: window.requestAnimationFrame.bind(window),
    caf: window.cancelAnimationFrame.bind(window),
  };
  window.setInterval = (fn, delay, ...rest) => {
    const e = entry("interval", fn, delay);
    e.live++;
    const id = native.setInterval(wrap("interval", e, fn, false), delay, ...rest);
    intervals.set(id, e);
    return id;
  };
  window.clearInterval = (id) => {
    const e = intervals.get(id);
    if (e) {
      e.live--;
      intervals.delete(id);
    }
    return native.clearInterval(id);
  };
  window.setTimeout = (fn, delay, ...rest) => {
    const e = entry("timeout", fn, delay);
    e.live++;
    let id;
    const inner = wrap("timeout", e, fn, true);
    id = native.setTimeout(function (...args) {
      timeouts.delete(id);
      return inner.apply(this, args);
    }, delay, ...rest);
    timeouts.set(id, e);
    return id;
  };
  window.clearTimeout = (id) => {
    const e = timeouts.get(id);
    if (e) {
      e.live--;
      timeouts.delete(id);
    }
    return native.clearTimeout(id);
  };
  window.requestAnimationFrame = (fn) => {
    const e = entry("raf", fn, null);
    e.live++;
    let id;
    const inner = wrap("raf", e, fn, true);
    id = native.raf((t) => {
      frames.delete(id);
      return inner(t);
    });
    frames.set(id, e);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    const e = frames.get(id);
    if (e) {
      e.live--;
      frames.delete(id);
    }
    return native.caf(id);
  };
  const patchInvoke = () => {
    const internals = window.__TAURI_INTERNALS__;
    if (!internals || internals.__ggBenchPatched || typeof internals.invoke !== "function") return;
    const original = internals.invoke;
    internals.invoke = function (cmd, ...rest) {
      const state = document.visibilityState !== "visible" ? "hidden" : document.hasFocus() ? "visible" : "unfocused";
      const key = `${cmd}|${state}`;
      invokes.set(key, (invokes.get(key) || 0) + 1);
      return original.call(this, cmd, ...rest);
    };
    internals.__ggBenchPatched = true;
  };
  const patcher = native.setInterval(() => {
    patchInvoke();
    if (window.__TAURI_INTERNALS__?.__ggBenchPatched) native.clearInterval(patcher);
  }, 5);
  window.__ggBench = {
    reset() {
      for (const e of sites.values()) e.created = e.visible = e.hidden = e.unfocused = 0;
      invokes.clear();
    },
    snapshot() {
      return {
        sites: [...sites.values()].filter((e) => e.created || e.live || e.visible || e.hidden || e.unfocused),
        invokes: Object.fromEntries(invokes),
        animations: document.getAnimations().filter((a) => a.playState === "running").length,
      };
    },
  };
})();
