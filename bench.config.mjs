// node ~/.gg/skills/bench/bench.mjs -P   |   node bench.config.mjs --webkit
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";

const app = createRequire(new URL("./gg-app/package.json", import.meta.url));
const port = 14723;
const url = `http://127.0.0.1:${port}/`;
async function serve() {
  const { build, preview } = await import(pathToFileURL(app.resolve("vite")));
  const root = path.resolve("gg-app");
  const outDir = path.resolve(".bench/app");
  await build({
    root,
    logLevel: "error",
    plugins: [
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
const bottom = () => {
  const el = document.querySelector(".transcript");
  return el && Math.abs(el.scrollHeight - el.clientHeight - el.scrollTop) <= 2;
};
const loaded = () => window.bench?.ready && window.bench.complete("Alpha");
function scenario(kind, size) {
  const cold = kind === "restore";
  const streaming = kind === "type" || kind === "scroll";
  const address = `${url}?size=${size}`;
  let start;
  return {
    name: `${kind}-${size}`,
    // A real saved draft survives a reload; give each typing sample a clean window.
    cold: cold || kind === "type",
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
          (id) => ({
            calls: window.bench.calls,
            inputTimes: window.bench.inputTimes,
            ready: window.bench.ready,
            ok: window.bench.complete(id),
            value: document.querySelector(".inputrow textarea")?.value,
            unknown: window.motionBridge.unknown,
          }),
          id,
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

if (process.argv[2] === "--serve") await serve();
if (["--webkit", "--chromium"].includes(process.argv[2])) {
  const server = await serve();
  const browser = await app("playwright")[process.argv[2].slice(2)].launch();
  try {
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
    await browser.close();
    await server.close();
  }
}
