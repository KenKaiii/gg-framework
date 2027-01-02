// No app entry point, sidecar, accounts, plugins or native commands.
import { spawn, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import {
  bottom,
  collectInteractions,
  loaded,
  observeAction,
  prepareFixture,
  serve,
  waitForIdle,
} from "../../bench.config.mjs";

const { values } = parseArgs({
  options: {
    smoke: { type: "boolean" },
    cold: { type: "boolean" },
    rounds: { type: "string" },
    groups: { type: "string" },
    idle: { type: "string" },
    out: { type: "string" },
  },
});
if (!values.smoke && !values.out) throw Error("Specify --out <new.json> or --smoke");
const build = execFileSync(
  "cargo",
  [
    "build",
    "--locked",
    "--offline",
    "--example",
    "interaction_pacing",
    "--message-format=json-render-diagnostics",
  ],
  {
    cwd: new URL("../src-tauri/", import.meta.url),
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    stdio: ["ignore", "pipe", "inherit"],
  },
);
const binary = build
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line))
  .find((item) => item.target?.name === "interaction_pacing" && item.executable)?.executable;
if (!binary) throw Error("Missing example binary");

async function runPage(job, path) {
  const send = async (data) => {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!response.ok) throw Error("Report rejected");
  };
  let failure;
  window.addEventListener("error", (e) => {
    failure = e.message;
  });
  window.addEventListener("unhandledrejection", (e) => {
    failure = String(e.reason);
  });
  let step;
  try {
    while (!loaded() || !bottom()) {
      if (failure || performance.now() > 10000)
        throw Error(failure || "Fixture not ready: " + window.motionBridge?.unknown);
      await new Promise(requestAnimationFrame);
    }
    await send({ ready: window.bench.ready });
    if (innerWidth !== job.viewport.width || innerHeight !== job.viewport.height)
      throw Error(`Unexpected viewport: ${innerWidth}x${innerHeight}`);
    if (job.pause) await new Promise((resolve) => setTimeout(resolve, job.pause));
    // An inactive window intentionally suppresses the composer menus. Never time that wait.
    const foreground = async () => {
      const deadline = performance.now() + 15000;
      while (!document.hasFocus()) {
        if (performance.now() > deadline) throw Error("Fixture window needs foreground focus");
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    };
    if (!document.hasFocus()) await foreground();
    const idle = await prepareFixture(job);
    const samples = [];
    for (let i = 0; i <= job.rounds; i++)
      for (step of job.steps) {
        if (!document.hasFocus()) await foreground();
        if (i === 0 && job.idle.includes(step[0])) await waitForIdle();
        const sample = await observeAction(step);
        if (failure || document.hidden || window.motionBridge.unknown.length)
          throw Error(failure || "Hidden or unknown bridge calls: " + window.motionBridge.unknown);
        samples.push({ ...sample, name: step[0], idle });
      }
    await send({ samples });
  } catch (e) {
    const focus = document.hasFocus() ? "" : " (window inactive)";
    await send({ error: `${job.group}/${step?.[0] ?? "load"}${focus}: ${e}` });
  }
}

let current;
const server = await serve({
  name: "isolated-pacing",
  // Define substitution can leave the RHS of the mocks' nullish assignment pointing at Tauri.
  transform(code) {
    if (!code.includes("__TAURI_")) return;
    return code
      .replaceAll("__TAURI_INTERNALS__", "__FIXTURE_INTERNALS__")
      .replaceAll("__TAURI_EVENT_PLUGIN_INTERNALS__", "__FIXTURE_EVENT_INTERNALS__");
  },
  generateBundle(_, bundle) {
    for (const chunk of Object.values(bundle))
      if (chunk.type === "chunk" && /__TAURI_(EVENT_PLUGIN_)?INTERNALS__/.test(chunk.code))
        throw Error("Unisolated Tauri API reference");
  },
  transformIndexHtml: () => [
    { tag: "script", attrs: { src: "/pacing.js" }, injectTo: "head-prepend" },
  ],
  configurePreviewServer(server) {
    server.middlewares.use(async (req, res, next) => {
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'",
      );
      if (!current) return res.writeHead(404).end();
      const { path, job, result } = current;
      if (req.url === "/pacing.js") {
        res.writeHead(200, { "Content-Type": "text/javascript", "Cache-Control": "no-store" });
        return res.end(
          `const loaded=${loaded},bottom=${bottom};\n${prepareFixture}\n${waitForIdle}\n${observeAction}\n(${runPage})(${JSON.stringify(job)},${JSON.stringify(path)});`,
        );
      }
      if (req.url !== path) return next();
      if (
        req.method !== "POST" ||
        req.headers.origin !== "http://127.0.0.1:14723" ||
        req.headers["content-type"] !== "application/json"
      )
        return res.writeHead(403).end();
      try {
        let body = "";
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 4_000_000) throw Error("Report too large");
        }
        const message = JSON.parse(body);
        res.writeHead(204).end();
        if (message.ready) {
          current.launchToReady = performance.now() - current.start;
          current.ready = message.ready;
          console.log("Visible fixture ready:", job.scene, job.group);
        } else if (message.error) result.reject(Error(message.error));
        else
          result.resolve({
            samples: message.samples,
            ready: current.ready,
            launchToReady: current.launchToReady,
          });
      } catch (error) {
        res.writeHead(400).end();
        result.reject(error);
      }
    });
  },
});

async function launch(job) {
  const result = Promise.withResolvers();
  if (values.smoke && job.group === "shell" && job.scene === "moving") job.pause = 12000;
  current = { job, path: `/result/${randomUUID()}`, result, start: performance.now() };
  const child = spawn(binary, [job.query], { stdio: ["pipe", "inherit", "inherit"] });
  const exited = once(child, "exit");
  const timeout = setTimeout(
    () => result.reject(Error("No webview result for " + job.group)),
    60000 + job.rounds * 30000 + job.idle.length * 33000,
  );
  try {
    return await Promise.race([
      result.promise,
      exited.then(([code]) => {
        throw Error("Webview exited before reporting: " + code);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
    current = undefined;
    child.stdin.end();
    const kill = setTimeout(() => child.kill(), 5000);
    try {
      const [code] = await exited;
      if (code !== 0) throw Error(`Webview failed: ${code}`);
    } finally {
      clearTimeout(kill);
    }
  }
}
try {
  const report = await collectInteractions(
    {
      rounds: values.smoke ? 0 : Number(values.rounds ?? 10),
      cold: values.cold,
      groups: values.groups?.split(","),
      idle: values.idle?.split(","),
    },
    launch,
  );
  if (values.out) await writeFile(values.out, JSON.stringify(report, null, 2), { flag: "wx" });
  console.log(Object.keys(report.summary).length, "native action series checked");
} finally {
  await server.close();
}
