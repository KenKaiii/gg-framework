#!/usr/bin/env node
// bench-resources: what the whole desktop app costs in CPU, memory and
// processes. It launches its OWN release-profile app (built with the
// `bench-control` cargo feature) on the bundled sidecar and bundled Node, with a
// temp HOME, a fake model endpoint and its own WebKit data store, and samples
// the whole process tree once a second. macOS only.
//
//   node packages/ggcoder/scripts/bench-resources.mjs --build
//   node packages/ggcoder/scripts/bench-resources.mjs --label before
//   node packages/ggcoder/scripts/bench-resources.mjs --label x --scenario idle,windows [--quick]
//   node packages/ggcoder/scripts/bench-resources.mjs --compare before after
//   node packages/ggcoder/scripts/bench-resources.mjs --passive 60     # installed app, read-only
//   node packages/ggcoder/scripts/bench-resources.mjs --probe          # launch and take commands on stdin
//
// The installed GG Coder is only ever sampled, never signalled. The harness
// kills by exact pid, and only processes it started.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
function opt(name, fallback) {
  const eq = args.find((a) => a.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../../..");
const TAURI_DIR = path.join(REPO_ROOT, "gg-app/src-tauri");
// --bin runs another build of the bench app (an earlier one, to compare against).
const APP_BIN = opt("bin")
  ? path.resolve(opt("bin"))
  : path.join(TAURI_DIR, "target/release/gg-app");
const SIDECAR = path.join(TAURI_DIR, "sidecar/app-sidecar.mjs");
const PRELOAD = path.join(HERE, "bench-resources-preload.mjs");
const OUT_ROOT = path.join(REPO_ROOT, ".gg/bench/resources");
const REAL_GG = path.join(os.homedir(), ".gg");
// The bench app's own WebKit data store (bench_control.rs DATA_STORE). Removed
// before each scenario so every one starts from the same page state.
const WEB_DATA = path.join(
  os.homedir(),
  "Library/WebKit/gg-app/WebsiteDataStore/67672d62-656e-6368-2d73-746f72652d31",
);
const HOME_PARENT = path.join(os.homedir(), "gg-bench-tmp");
const INSTALLED_APP = "/Applications/GG Coder.app/Contents/MacOS/gg-app";
const MODEL_PROVIDER = "openrouter";
const MODEL_ID = "qwen/qwen3.8-max";
const QUICK = flag("quick");
const MB = 1024 * 1024;

// ── Pass lines ────────────────────────────────────────────────────────────
// Written before the first run and not tuned to results. CPU is % of one core
// summed over the whole tree; memory is private memory (footprint) in MB;
// wakeups are idle wakeups per second summed over the tree.
const PASS = {
  launch: {
    daemonListeningMs: { max: 600, what: "spawn until the daemon listens" },
    windowShownMs: { max: 1000, what: "spawn until the window shows" },
    homeRespondsMs: { max: 2000, what: "spawn until Home responds" },
  },
  idle: {
    focusedCpu: { max: 1.0, what: "idle CPU, window focused (%)" },
    focusedWakeups: { max: 30, what: "idle wakeups/s, window focused" },
    unfocusedCpu: { max: 0.5, what: "idle CPU, window unfocused (%)" },
    unfocusedWakeups: { max: 15, what: "idle wakeups/s, window unfocused" },
    hiddenCpu: { max: 0.2, what: "idle CPU, app hidden (%)" },
    hiddenWakeups: { max: 5, what: "idle wakeups/s, app hidden" },
    treeMemMb: { max: 400, what: "private memory, 1 window with a session (MB)" },
    daemonMemMb: { max: 150, what: "daemon private memory, idle (MB)" },
  },
  windows: {
    perExtraWindowMb: { max: 100, what: "private memory per extra window (MB)" },
    backToOneDeltaMb: { max: 30, what: "memory left after closing back to 1 window (MB)" },
    backToOneProcDelta: { max: 0, what: "processes left after closing back to 1 window" },
  },
  cycles: {
    sessionsTreeDeltaMb: { max: 40, what: "memory left after 50 session opens (MB)" },
    sessionsHeapDeltaMb: { max: 10, what: "daemon heap left after 50 session opens (MB)" },
    windowsTreeDeltaMb: { max: 40, what: "memory left after 20 window open/close (MB)" },
    previewTreeDeltaMb: { max: 40, what: "memory left after 10 Live previews (MB)" },
    featureMapTreeDeltaMb: { max: 40, what: "memory left after 10 Feature map opens (MB)" },
    procDelta: { max: 0, what: "processes left after all cycles" },
    handleDelta: { max: 2, what: "daemon handles left after all cycles" },
  },
  bgtasks: {
    cleanQuitSurvivors: { max: 0, what: "background commands alive 15 s after a clean quit" },
    forceQuitSurvivors: { max: 0, what: "background commands alive 15 s after force quit" },
    daemonKillSurvivors: { max: 0, what: "background commands alive 15 s after daemon SIGKILL" },
    treeSurvivors: { max: 0, what: "other app processes alive after any quit" },
  },
  soak: {
    treeSlopeMbPerHour: { max: 20, what: "private memory growth (MB/hour)" },
    daemonHeapSlopeMbPerHour: { max: 5, what: "daemon heap growth (MB/hour)" },
    idleCpu: { max: 1.0, what: "idle CPU between actions (%)" },
    procDelta: { max: 0, what: "processes gained over the soak" },
  },
  worker: {
    startMs: { max: 400, what: "subagent worker: spawn until its first model request" },
    memMb: { max: 120, what: "subagent worker private memory (MB)" },
  },
  // Session switching as seen on screen (scenario ux, run on its own).
  ux: {
    chatJumps: { max: 0, what: "chat rows that moved after the chat showed (all opens)" },
    sidebarFlickers: { max: 0, what: "sidebar rows whose status word flipped and back" },
    sidebarRedraws: { max: 0, what: "sidebar rows redrawn (remounted, spinner restarted, faded)" },
    usageRedraws: { max: 0, what: "usage meter redrawn or hidden during a switch" },
    parkedLost: { max: 0, what: "new unsent session gone after switching away (0/1)" },
    draftLost: { max: 0, what: "its draft missing when reopened (0/1)" },
    sidebarAbrupt: { max: 0, what: "sidebar rows that jumped or popped instead of gliding" },
    streamBehindFrames: { max: 0, what: "frames a followed reply's end was below the fold" },
    streamResized: { max: 0, what: "rows above a streaming reply that changed height" },
    streamSlidDown: { max: 0, what: "frames a followed chat slid back down" },
    streamReaderMoves: { max: 0, what: "rows moved under a reader scrolled up mid-reply" },
    streamYanked: { max: 0, what: "reader pulled back to the bottom mid-reply (0/1)" },
    streamStallMaxMs: { max: 50, what: "longest main-thread stall while a reply streams (ms)" },
    streamDropped: { max: 10, what: "frames dropped while a reply streams, worst reply" },
    listMaxMs: { max: 100, what: "rail click until the mode's list shows, slowest (ms)" },
    idleSideMutsPerSec: { max: 1, what: "sidebar DOM changes per second while idle, worst" },
    launchChatMs: { max: 700, what: "launch until the restored chat is on screen (ms)" },
    stallMaxMs: { max: 50, what: "longest main-thread stall during any action (ms)" },
    litMaxMs: { max: 50, what: "click until the clicked row lights up, slowest (ms)" },
    openMedianMs: { max: 150, what: "click until the opened chat shows, median (ms)" },
    openMaxMs: { max: 300, what: "click until the opened chat shows, slowest (ms)" },
  },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const secs = (full, quick) => (QUICK ? quick : full) * 1000;
const median = (xs) => {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : null;
};
const round = (x, d = 1) => (x === null || x === undefined ? null : Number(x.toFixed(d)));
const log = (...parts) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...parts);

function nodeBin() {
  const dir = path.join(TAURI_DIR, "binaries");
  const name = fs.readdirSync(dir).find((n) => n.startsWith("ggnode-"));
  if (!name) throw new Error("no staged ggnode; run with --build");
  return path.join(dir, name);
}

// ── Process table ─────────────────────────────────────────────────────────

/** Every process: pid, ppid, pgid, rss (bytes), start time (ms), command. */
function processTable() {
  const out = execFileSync("ps", ["-axo", "pid=,ppid=,pgid=,rss=,lstart=,command="], {
    encoding: "utf8",
    maxBuffer: 64 * MB,
  });
  const rows = [];
  for (const line of out.split("\n")) {
    const m = line.match(
      /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\S+\s+\S+\s+\S+\s+\S+\s+\S+)\s+(.*)$/,
    );
    if (!m) continue;
    rows.push({
      pid: Number(m[1]),
      ppid: Number(m[2]),
      pgid: Number(m[3]),
      rss: Number(m[4]) * 1024,
      started: Date.parse(m[5]),
      command: m[6],
    });
  }
  return rows;
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
};

function descendants(table, root) {
  const kids = new Map();
  for (const row of table) {
    if (!kids.has(row.ppid)) kids.set(row.ppid, []);
    kids.get(row.ppid).push(row);
  }
  const out = [];
  const walk = (pid) => {
    for (const kid of kids.get(pid) ?? []) {
      out.push(kid);
      walk(kid.pid);
    }
  };
  walk(root);
  return out;
}

const isWebKit = (command) => /com\.apple\.WebKit\.(WebContent|GPU|Networking)/.test(command);
const webKitRole = (command) =>
  command.includes("WebContent") ? "web" : command.includes(".GPU") ? "gpu" : "net";

function openFiles(pid) {
  const r = spawnSync("lsof", ["-p", String(pid)], { encoding: "utf8", maxBuffer: 64 * MB });
  return r.status === 0 ? Math.max(0, r.stdout.split("\n").length - 2) : null;
}

function parseMem(text) {
  const m = text.match(/^([\d.]+)([BKMG])/);
  if (!m) return 0;
  return Number(m[1]) * { B: 1, K: 1024, M: MB, G: 1024 * MB }[m[2]];
}

// ── Sampler ───────────────────────────────────────────────────────────────

/**
 * One `top` in logging mode for the whole run. `tracked()` names the pids to
 * keep (pid → role); every second a sample of those lands in `samples` and in
 * the run's JSONL file.
 */
class Sampler {
  constructor(file, tracked) {
    this.file = fs.createWriteStream(file);
    this.tracked = tracked;
    this.samples = [];
    this.phase = "start";
    this.lastWake = new Map();
    this.block = null;
    this.first = true;
    this.top = spawn("top", ["-l", "0", "-s", "1", "-stats", "pid,cpu,idlew,power,mem,th,ports"], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    readline.createInterface({ input: this.top.stdout }).on("line", (line) => this.line(line));
  }

  line(line) {
    if (line.startsWith("Processes:")) {
      this.flush();
      this.block = new Map();
      return;
    }
    if (!this.block) return;
    const m = line.match(/^(\d+)\s+([\d.]+)\s+(\d+)\+?-?\s+([\d.]+)\s+(\S+)\s+(\d+)\S*\s+(\d+)/);
    if (!m) return;
    this.block.set(Number(m[1]), {
      cpu: Number(m[2]),
      idlew: Number(m[3]),
      power: Number(m[4]),
      mem: parseMem(m[5]),
      threads: Number(m[6]),
      ports: Number(m[7]),
    });
  }

  flush() {
    const block = this.block;
    this.block = null;
    if (!block) return;
    // top's first block has no interval behind it: its CPU column is empty.
    if (this.first) {
      this.first = false;
      for (const [pid, row] of block) this.lastWake.set(pid, row.idlew);
      return;
    }
    const tracked = this.tracked();
    const sample = {
      t: Date.now(),
      phase: this.phase,
      cpu: 0,
      wake: 0,
      power: 0,
      mem: 0,
      procs: 0,
      roles: {},
      pids: {},
    };
    for (const [pid, role] of tracked) {
      const row = block.get(pid);
      if (!row) continue;
      const before = this.lastWake.get(pid);
      const wake = before === undefined ? 0 : Math.max(0, row.idlew - before);
      const kind = role.split(":")[0];
      const bucket = (sample.roles[kind] ??= { cpu: 0, wake: 0, power: 0, mem: 0, procs: 0 });
      for (const target of [sample, bucket]) {
        target.cpu += row.cpu;
        target.wake += wake;
        target.power += row.power;
        target.mem += row.mem;
        target.procs += 1;
      }
      sample.pids[pid] = {
        role,
        cpu: row.cpu,
        wake,
        mem: row.mem,
        threads: row.threads,
        ports: row.ports,
      };
    }
    for (const [pid, row] of block) this.lastWake.set(pid, row.idlew);
    this.samples.push(sample);
    this.file.write(JSON.stringify(sample) + "\n");
  }

  /** Label the next `ms` of samples and summarize them. */
  async measure(phase, ms) {
    const previous = this.phase;
    this.phase = phase;
    const from = Date.now();
    await sleep(ms);
    this.phase = previous;
    return this.summarize(from, Date.now(), phase);
  }

  summarize(from, to, phase) {
    const window = this.samples.filter((s) => s.t >= from && s.t <= to && s.procs > 0);
    const roles = {};
    for (const kind of new Set(window.flatMap((s) => Object.keys(s.roles)))) {
      const of = (key) => window.map((s) => s.roles[kind]?.[key] ?? 0);
      roles[kind] = {
        cpu: round(avg(of("cpu")), 2),
        wake: round(avg(of("wake")), 1),
        memMb: round(median(of("mem")) / MB, 1),
        procs: median(of("procs")),
      };
    }
    return {
      phase,
      seconds: round((to - from) / 1000, 0),
      samples: window.length,
      cpu: round(avg(window.map((s) => s.cpu)), 2),
      cpuP95: round(
        pct(
          window.map((s) => s.cpu),
          0.95,
        ),
        2,
      ),
      wake: round(avg(window.map((s) => s.wake)), 1),
      power: round(avg(window.map((s) => s.power)), 2),
      memMb: round(median(window.map((s) => s.mem)) / MB, 1),
      procs: median(window.map((s) => s.procs)),
      roles,
    };
  }

  stop() {
    this.top.kill("SIGKILL");
    this.file.end();
  }
}

// ── Fake model endpoint ───────────────────────────────────────────────────

/**
 * An OpenAI-compatible endpoint scripted by the prompt text:
 *   BENCH bg <n> <tag>   n background commands in one turn, then text
 *   BENCH text <n>       n streamed chunks of prose
 *   BENCH tools <n>      n turns of one short command each, then text
 *   BENCH rich <n>       thinking, a line of text and a command, then a long
 *                        markdown reply in n small chunks (code, lists, a table)
 * Anything else (titles, side calls) gets a one-word answer.
 */
async function startModel() {
  const state = {
    requests: 0,
    lastRequestAt: 0,
    bgPids: new Map(),
    hold: null,
    port: 0,
    streaming: 0,
  };
  const textOf = (content) =>
    typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content.map((part) => part?.text ?? "").join("")
        : "";
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", async () => {
      if (req.method === "GET" && req.url.endsWith("/models")) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ object: "list", data: [{ id: MODEL_ID, object: "model" }] }));
        return;
      }
      if (req.method === "GET" && (req.url === "/" || req.url.startsWith("/?"))) {
        res.writeHead(200, { "content-type": "text/html" });
        res.end("<!doctype html><title>bench</title><h1>Bench preview</h1><p>A static page.</p>");
        return;
      }
      if (req.method !== "POST" || !req.url.endsWith("/chat/completions")) {
        res.writeHead(404, { "content-type": "application/json" }).end("{}");
        return;
      }
      state.requests += 1;
      state.lastRequestAt = Date.now();
      let body = {};
      try {
        body = JSON.parse(raw);
      } catch {}
      if (state.hold) await state.hold(body);
      const messages = body.messages ?? [];
      let at = -1;
      let directive = null;
      messages.forEach((message, i) => {
        if (message.role !== "user") return;
        const m = textOf(message.content).match(/BENCH (bg|text|tools|rich) (\d+)(?: (\S+))?/);
        if (m) {
          at = i;
          directive = { kind: m[1], n: Number(m[2]), tag: m[3] ?? "x" };
        }
      });
      const step = at < 0 ? 0 : messages.slice(at + 1).filter((m) => m.role === "assistant").length;
      if (directive?.kind === "bg") {
        const pids = state.bgPids.get(directive.tag) ?? new Set();
        for (const message of messages.slice(at + 1)) {
          if (message.role !== "tool") continue;
          const m = textOf(message.content).match(/PID: (\d+)/);
          if (m) pids.add(Number(m[1]));
        }
        state.bgPids.set(directive.tag, pids);
      }
      const chunk = (delta, finish = null) =>
        res.write(
          `data: ${JSON.stringify({
            id: "bench",
            object: "chat.completion.chunk",
            model: body.model,
            choices: [{ index: 0, delta, finish_reason: finish }],
          })}\n\n`,
        );
      const call = (index, command, background) => ({
        index,
        id: `call_${randomUUID().slice(0, 8)}`,
        type: "function",
        function: {
          name: "bash",
          arguments: JSON.stringify(
            background ? { command, run_in_background: true } : { command },
          ),
        },
      });
      res.writeHead(200, { "content-type": "text/event-stream" });
      state.streaming += 1;
      res.on("close", () => (state.streaming -= 1));
      const hasTools = (body.tools ?? []).length > 0;
      if (hasTools && directive?.kind === "bg" && step === 0) {
        chunk({
          role: "assistant",
          tool_calls: Array.from({ length: directive.n }, (_, i) =>
            call(i, `bash -c 'while :; do sleep 5; done' gg-bench-bg-${directive.tag}-${i}`, true),
          ),
        });
        chunk({}, "tool_calls");
      } else if (hasTools && directive?.kind === "tools" && step < directive.n) {
        chunk({ role: "assistant", tool_calls: [call(0, `echo gg-bench-step-${step}`, false)] });
        chunk({}, "tool_calls");
      } else if (hasTools && directive?.kind === "rich" && step === 0) {
        chunk({ role: "assistant", content: "" });
        for (let i = 0; i < 40; i++) {
          chunk({ reasoning_content: `Weighing option ${i} against the last one. ` });
          await sleep(15);
        }
        for (const word of "Let me look at the files first.".split(/(?<= )/)) {
          chunk({ content: word });
          await sleep(16);
        }
        chunk({ tool_calls: [call(0, "seq 1 30", false)] });
        chunk({}, "tool_calls");
      } else if (directive?.kind === "rich" && step === 1) {
        const text = richReply(directive.n);
        for (let at = 0; at < text.length;) {
          const size = 8 + ((at * 7) % 17);
          chunk(
            at === 0
              ? { role: "assistant", content: text.slice(0, size) }
              : { content: text.slice(at, at + size) },
          );
          at += size;
          await sleep(16);
        }
        chunk({}, "stop");
      } else if (directive?.kind === "text" && step === 0) {
        chunk({ role: "assistant", content: "" });
        for (let i = 0; i < directive.n; i++) {
          const text =
            i % 12 === 0
              ? `\n\n## Section ${i / 12 + 1}\n\n`
              : `Sentence ${i} of the bench reply, with \`code\` in it. `;
          chunk({ content: text });
          await sleep(25);
        }
        chunk({}, "stop");
      } else {
        chunk({ role: "assistant", content: "ok" });
        chunk({}, "stop");
      }
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  state.port = server.address().port;
  state.close = () => server.close();
  /** Resolves once no model request has arrived for `ms` (a run has ended). */
  state.quiet = async (ms, timeout = 120_000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (state.lastRequestAt && Date.now() - state.lastRequestAt >= ms) return true;
      await sleep(100);
    }
    return false;
  };
  return state;
}

/** A long markdown reply of about `chunks` stream chunks, with every kind of block. */
function richReply(chunks) {
  const parts = [];
  for (let i = 1; parts.join("").length < chunks * 16; i++) {
    parts.push(
      `## Part ${i}\n\nThe change touches **three files** and keeps the \`public API\` as it is. ` +
        `Each step below is small, and the reply keeps going so the chat has to follow it.\n\n`,
      `- Read the config with \`loadConfig()\`\n- Check **every** entry against the schema\n- Write back only what changed\n\n`,
      "```ts\n" +
        Array.from(
          { length: 10 },
          (_, j) => `const value${j} = compute(${j}, "part ${i}"); // line ${j + 1}`,
        ).join("\n") +
        "\n```\n\n",
      `| File | Lines | State |\n| --- | --- | --- |\n| a.ts | ${i * 10} | done |\n| b.ts | ${i * 7} | open |\n| c.ts | ${i * 3} | done |\n\n`,
      `1. First, run the tests.\n2. Then the build.\n3. Last, the lint.\n\n> A note on part ${i}: nothing here is slow.\n\n`,
    );
  }
  return parts.join("").slice(0, chunks * 16);
}

// ── Temp HOME ─────────────────────────────────────────────────────────────

const encodeCwd = (cwd) =>
  cwd
    .replace(/[\\/]/g, "_")
    .replace(/[<>:"|?*]/g, "")
    .replace(/^_/, "");

/**
 * A HOME of the bench's own: a fake sign-in that points at the fake model, a
 * clone of this repo as the project, and copies of some of its saved sessions
 * (with their paths rewritten to the clone). Nothing real is opened or written.
 */
function buildHome(model) {
  // Not under the temp dir: the app never lists temp folders as projects.
  fs.mkdirSync(HOME_PARENT, { recursive: true });
  const home = fs.realpathSync(fs.mkdtempSync(path.join(HOME_PARENT, "home-")));
  const gg = path.join(home, ".gg");
  const projectsRoot = path.join(home, "gg-projects");
  const project = path.join(projectsRoot, "gg-coder");
  fs.mkdirSync(gg, { recursive: true });
  fs.mkdirSync(projectsRoot, { recursive: true });
  fs.writeFileSync(
    path.join(gg, "auth.json"),
    JSON.stringify({
      [MODEL_PROVIDER]: {
        accessToken: "gg-bench-not-a-key",
        refreshToken: "",
        expiresAt: Date.now() + 365 * 86_400_000,
        baseUrl: `http://127.0.0.1:${model.port}/v1`,
      },
    }),
    { mode: 0o600 },
  );
  fs.writeFileSync(
    path.join(gg, "settings.json"),
    JSON.stringify({
      defaultProvider: MODEL_PROVIDER,
      defaultModel: MODEL_ID,
      sandboxMode: "off",
      cachePrewarm: false,
      lspDiagnostics: true,
      keepAwake: false,
      trustedProjects: [project],
    }),
  );
  fs.writeFileSync(
    path.join(gg, "gg-app.json"),
    JSON.stringify({ projectsRoot, shellTrusted: [project] }),
  );
  execFileSync(
    "git",
    ["clone", "--quiet", "--depth", "1", pathToFileURL(REPO_ROOT).href, project],
    {
      stdio: "ignore",
    },
  );

  // Saved sessions: plain (not archived) code sessions of this repo, spread by size.
  const realDir = path.join(REAL_GG, "sessions", encodeCwd(REPO_ROOT));
  const sessionsDir = path.join(gg, "sessions", encodeCwd(project));
  fs.mkdirSync(sessionsDir, { recursive: true });
  const candidates = (fs.existsSync(realDir) ? fs.readdirSync(realDir) : [])
    .filter((name) => name.endsWith(".jsonl"))
    .map((name) => ({ name, size: fs.statSync(path.join(realDir, name)).size }))
    .filter((f) => f.size > 20_000 && f.size < 4 * MB)
    .sort((a, b) => a.size - b.size);
  const picked = [];
  const want = Math.min(10, candidates.length);
  for (let i = 0; i < want; i++) {
    picked.push(candidates[Math.floor((i * (candidates.length - 1)) / Math.max(1, want - 1))]);
  }
  const sessions = [];
  for (const file of new Set(picked)) {
    const text = fs.readFileSync(path.join(realDir, file.name), "utf8");
    if (text.startsWith('{"type":"gg_session_redirect"')) continue;
    const dest = path.join(sessionsDir, file.name);
    fs.writeFileSync(dest, text.split(REPO_ROOT).join(project));
    sessions.push({ path: dest, bytes: file.size });
  }
  return { home, gg, project, projectsRoot, sessions };
}

function writeWorkspace(env, windows, size = { width: 2560, height: 1640 }) {
  const file = path.join(env.gg, "gg-app-workspace.json");
  if (windows.length === 0) {
    fs.rmSync(file, { force: true });
    return;
  }
  fs.writeFileSync(
    file,
    JSON.stringify({
      windows: windows.map((w, i) => ({
        mode: "code",
        chatAgent: "general",
        cwd: w.cwd,
        sessionPath: w.sessionPath ?? null,
        x: 160 + i * 80,
        y: 160 + i * 80,
        width: size.width,
        height: size.height,
      })),
    }),
  );
}

// ── App under test ────────────────────────────────────────────────────────

let launchCount = 0;
/** Every app this run launched, so none outlives it. */
const launched = [];

/** Launch the bench app; resolves once its control channel answers. */
async function launchApp(env, runDir, { traceTimers = false } = {}) {
  const ctlDir = path.join(env.home, "bench-ctl");
  fs.rmSync(ctlDir, { recursive: true, force: true });
  fs.mkdirSync(ctlDir, { recursive: true });
  const token = randomUUID();
  fs.writeFileSync(path.join(ctlDir, "token"), token, { mode: 0o600 });
  const logFile = path.join(runDir, `app-${++launchCount}.log`);
  const logStream = fs.createWriteStream(logFile);
  const app = { env, ctlDir, token, logFile, daemonListening: [], exited: false, ctlPort: 0 };
  app.t0 = Date.now();
  const child = spawn(APP_BIN, [], {
    cwd: env.home,
    env: {
      ...process.env,
      HOME: env.home,
      GG_NODE_BIN: nodeBin(),
      GG_SIDECAR_PATH: SIDECAR,
      GG_BENCH_CONTROL: ctlDir,
      GG_BENCH_DAEMON_DIR: ctlDir,
      NODE_OPTIONS: `--expose-gc --import ${pathToFileURL(PRELOAD).href}`,
      ...(traceTimers ? { GG_BENCH_TIMERS: "1" } : {}),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  app.pid = child.pid;
  launched.push(app);
  app.exit = new Promise((resolve) =>
    child.on("exit", (code, signal) => {
      app.exited = true;
      resolve({ code, signal });
    }),
  );
  for (const stream of [child.stdout, child.stderr]) {
    readline.createInterface({ input: stream }).on("line", (line) => {
      logStream.write(line + "\n");
      if (/daemon listening on port \d+/.test(line)) app.daemonListening.push(Date.now());
    });
  }

  app.ctl = (op, extra = {}) =>
    new Promise((resolve, reject) => {
      const conn = net.connect(app.ctlPort, "127.0.0.1");
      let data = "";
      conn.setTimeout((extra.timeoutMs ?? 30_000) + 10_000, () =>
        conn.destroy(new Error(`${op} timed out`)),
      );
      conn.on("connect", () => conn.write(JSON.stringify({ token, op, ...extra }) + "\n"));
      conn.on("data", (d) => (data += d));
      conn.on("error", reject);
      conn.on("close", () => {
        try {
          const reply = JSON.parse(data);
          if (reply.ok) resolve(reply.value);
          else reject(new Error(`${op}: ${reply.error}`));
        } catch {
          reject(new Error(`${op}: no reply`));
        }
      });
    });
  app.eval = (label, js, timeoutMs = 30_000) => app.ctl("eval", { label, js, timeoutMs });
  app.windows = () => app.ctl("windows");
  /** Poll `js` in a window until it returns something truthy. */
  app.until = async (label, js, timeoutMs = 30_000) => {
    const deadline = Date.now() + timeoutMs;
    let last;
    while (Date.now() < deadline) {
      try {
        last = await app.eval(label, js, 5000);
        if (last) return last;
      } catch (error) {
        last = error;
      }
      await sleep(50);
    }
    throw new Error(`timed out waiting in ${label}: ${js.slice(0, 80)} (last: ${last})`);
  };

  app.daemon = () => {
    let best = null;
    for (const name of fs.readdirSync(ctlDir)) {
      if (!/^daemon-\d+\.json$/.test(name)) continue;
      try {
        const info = JSON.parse(fs.readFileSync(path.join(ctlDir, name), "utf8"));
        if (alive(info.pid) && (!best || info.startedAt > best.startedAt)) best = info;
      } catch {}
    }
    return best;
  };
  app.daemonCmd = async (op, extra = {}, timeoutMs = 20_000) => {
    const daemon = app.daemon();
    if (!daemon) return null;
    const id = randomUUID().slice(0, 8);
    fs.writeFileSync(path.join(ctlDir, "cmd.json"), JSON.stringify({ id, op, ...extra }));
    process.kill(daemon.pid, "SIGUSR2");
    const reply = path.join(ctlDir, `reply-${id}.json`);
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (fs.existsSync(reply)) {
        const out = JSON.parse(fs.readFileSync(reply, "utf8"));
        fs.rmSync(reply, { force: true });
        if (!out.ok) throw new Error(`daemon ${op}: ${out.error}`);
        return out.value;
      }
      await sleep(20);
    }
    return null;
  };
  app.daemonStats = (gc = false) => app.daemonCmd("stats", { gc });

  /** pid → role for everything that belongs to this app right now. */
  app.webkit = new Map();
  app.tracked = new Map();
  app.refresh = async () => {
    if (app.exited) return app.tracked;
    const table = processTable();
    const tracked = new Map([[app.pid, "shell"]]);
    const daemon = app.daemon();
    for (const row of descendants(table, app.pid)) {
      tracked.set(row.pid, row.pid === daemon?.pid ? "daemon" : "child");
    }
    try {
      const webkit = new Map();
      for (const win of await app.ctl("windows", { timeoutMs: 5000 })) {
        if (win.webPid) webkit.set(win.webPid, `web:${win.label}`);
        if (win.gpuPid) webkit.set(win.gpuPid, "gpu");
        if (win.netPid) webkit.set(win.netPid, "net");
      }
      app.webkit = webkit;
    } catch {}
    const live = new Set(table.map((row) => row.pid));
    for (const [pid, role] of app.webkit) if (live.has(pid)) tracked.set(pid, role);
    app.tracked = tracked;
    return tracked;
  };
  app.refresher = setInterval(() => void app.refresh().catch(() => {}), 3000);

  app.quit = async () => {
    clearInterval(app.refresher);
    if (app.exited) return;
    await app.ctl("quit").catch(() => {});
    const done = await Promise.race([app.exit, sleep(15_000).then(() => null)]);
    if (!done) {
      log("app did not quit in 15 s; killing pid", app.pid);
      process.kill(app.pid, "SIGKILL");
      await app.exit;
    }
  };
  /** Bring the window to the front; true once its page reports focus. */
  app.hasFocus = (label = "main") =>
    app
      .eval(label, "return document.hasFocus() && document.visibilityState === 'visible';", 5000)
      .catch(() => false);
  app.focus = async (label = "main") => {
    for (let attempt = 0; attempt < 6; attempt++) {
      spawnSync("osascript", [
        "-e",
        `tell application "System Events" to set frontmost of (first process whose unix id is ${app.pid}) to true`,
      ]);
      await app.ctl("focus", { label }).catch(() => {});
      await sleep(400);
      if (await app.hasFocus(label)) return true;
    }
    log("could not focus", label, "(is something else holding the keyboard?)");
    return false;
  };

  const deadline = Date.now() + 60_000;
  const portFile = path.join(ctlDir, "control-port");
  while (!fs.existsSync(portFile)) {
    if (app.exited) throw new Error(`app exited during launch; see ${logFile}`);
    if (Date.now() > deadline) throw new Error("bench control never started (built with --build?)");
    await sleep(5);
  }
  app.ctlPort = Number(fs.readFileSync(portFile, "utf8"));
  return app;
}

const HOME_READY = `return document.querySelector(".home2") ? performance.timeOrigin + performance.now() : null;`;
const twoFrames = `await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));`;

async function waitVisible(app, label, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const visible = await app.ctl("visible").catch(() => []);
    if (visible.includes(label)) return Date.now();
    await sleep(10);
  }
  throw new Error(`window ${label} never showed`);
}

/** Launch, wait for the first window to be usable, and start sampling it. */
async function launchSampled(env, runDir, name, options) {
  const app = await launchApp(env, runDir, options);
  await waitVisible(app, "main");
  await app.refresh();
  const sampler = new Sampler(path.join(runDir, `samples-${name}.jsonl`), () => app.tracked);
  return { app, sampler };
}

const frontmostPid = () => {
  const r = spawnSync(
    "osascript",
    [
      "-e",
      'tell application "System Events" to get unix id of first process whose frontmost is true',
    ],
    { encoding: "utf8" },
  );
  return Number(r.stdout.trim()) || null;
};
const activatePid = (pid) =>
  pid &&
  spawnSync("osascript", [
    "-e",
    `tell application "System Events" to set frontmost of (first process whose unix id is ${pid}) to true`,
  ]);

/** Tree footprint, process count, daemon internals and open files, after a GC. */
async function checkpoint(app, sampler, name, seconds = 10) {
  // The GPU process holds each visible window's surfaces, so memory is only
  // comparable between checkpoints taken in the same state: focused, in front.
  await app.focus();
  await sleep(1500);
  await app.refresh();
  const stats = await app.daemonStats(true);
  const window = await sampler.measure(name, seconds * 1000);
  const daemon = app.daemon();
  const focused = await app.hasFocus();
  return {
    name,
    focused,
    memMb: window.memMb,
    procs: window.procs,
    cpu: window.cpu,
    roles: window.roles,
    daemonHeapMb: stats ? round(stats.heapUsed / MB, 1) : null,
    daemonRssMb: stats ? round(stats.rss / MB, 1) : null,
    daemonHandles: stats?.handles ?? null,
    daemonHandleTypes: stats?.handleTypes ?? null,
    daemonResources: stats?.resources ?? null,
    daemonOpenFiles: daemon ? openFiles(daemon.pid) : null,
    shellOpenFiles: openFiles(app.pid),
  };
}

// ── In-page actions ───────────────────────────────────────────────────────

const invoke = (cmd, payload = {}) =>
  `return await window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(payload)});`;

const IN_SESSION = `return !document.querySelector(".home2") && document.querySelector(".deck-compose") ? true : null;`;
const HYDRATED = `return document.querySelector(".transcript .user-turn, .transcript .assistant-msg") ? true : null;`;
const wait = (ms) => `await new Promise((r) => setTimeout(r, ${ms}));`;

/** Click the sidebar's n-th other session and wait for its transcript. */
const SWITCH_SESSION = (n) => `
  const more = document.querySelector("button.srow-more");
  if (more && /more/i.test(more.innerText)) { more.click(); ${wait(150)} }
  const rows = [...document.querySelectorAll("button.srow:not(.srow-more)")]
    .filter((row) => row.getAttribute("aria-current") !== "true");
  if (rows.length === 0) throw new Error("no other session in the sidebar");
  const row = rows[${n} % rows.length];
  const before = document.querySelector(".head-title")?.innerText;
  row.click();
  const deadline = performance.now() + 20000;
  while (performance.now() < deadline) {
    ${wait(50)}
    if (document.querySelector(".head-title")?.innerText !== before &&
        document.querySelector(".transcript .user-turn, .transcript .assistant-msg")) break;
  }
  ${twoFrames}
  return document.querySelector(".head-title")?.innerText ?? null;`;

// The Map key is a different button while the map is open (it moves into the
// panel), so it is looked up again for every click.
const FEATURE_MAP_CYCLE = `
  const key = () => document.querySelector("button.map-key");
  const isOpen = () => key()?.getAttribute("aria-expanded") === "true";
  if (!key()) throw new Error("no Feature map button");
  let deadline = performance.now() + 10000;
  if (isOpen()) {
    key().click();
    while (performance.now() < deadline && isOpen()) { ${wait(50)} }
  }
  key().click();
  deadline = performance.now() + 20000;
  while (performance.now() < deadline && !document.querySelector(".fm-stage .fm-node")) { ${wait(50)} }
  const nodes = document.querySelectorAll(".fm-stage .fm-node").length;
  ${wait(1000)}
  key().click();
  deadline = performance.now() + 10000;
  while (performance.now() < deadline && (isOpen() || document.querySelector(".fm-stage"))) { ${wait(50)} }
  if (isOpen()) throw new Error("the Feature map did not close");
  return nodes;`;

const PREVIEW_CYCLE = (url) => `
  const inv = window.__TAURI_INTERNALS__.invoke;
  if (!document.querySelector(".studio-aside .pv-stage")) document.querySelector("button.live-key")?.click();
  await inv("live_preview_start", { url: ${JSON.stringify(url)}, inApp: true });
  let deadline = performance.now() + 20000;
  while (performance.now() < deadline && !document.querySelector(".studio-aside iframe")) { ${wait(50)} }
  const shown = Boolean(document.querySelector(".studio-aside iframe"));
  ${wait(1500)}
  await inv("live_preview_stop");
  deadline = performance.now() + 10000;
  while (performance.now() < deadline && document.querySelector(".studio-aside iframe")) { ${wait(50)} }
  return shown;`;

/** Open a new window, wait for its Home, close it. */
async function windowCycle(app) {
  const before = new Set((await app.windows()).map((w) => w.label));
  await app.eval("main", invoke("new_window"));
  let fresh = null;
  const deadline = Date.now() + 20_000;
  while (!fresh && Date.now() < deadline) {
    await sleep(50);
    fresh = (await app.windows()).map((w) => w.label).find((l) => !before.has(l)) ?? null;
  }
  if (!fresh) throw new Error("new window never appeared");
  await waitVisible(app, fresh);
  await app.until(fresh, HOME_READY);
  await app.ctl("close", { label: fresh });
  while ((await app.windows()).some((w) => w.label === fresh)) await sleep(50);
}

/** Least-squares slope of ys over xs. */
function slope(xs, ys) {
  const n = xs.length;
  if (n < 2) return null;
  const mx = avg(xs);
  const my = avg(ys);
  const den = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  return den === 0 ? null : xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / den;
}

const benchCommands = (tag) => {
  const table = processTable();
  const roots = table.filter((row) => row.command.includes(`gg-bench-bg-${tag}-`));
  const rootPids = new Set(roots.map((row) => row.pid));
  return [...roots, ...table.filter((row) => rootPids.has(row.ppid))];
};
/** Still the bench daemon, not a recycled pid. */
const ownDaemon = (pid) =>
  processTable().some((row) => row.pid === pid && row.command.includes(SIDECAR));
const killExact = (pids) => {
  for (const pid of pids) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {}
  }
};

/** The window's own session exists in the daemon: prompts can be sent. */
const SESSION_READY = `return (await window.__TAURI_INTERNALS__.invoke("sidecar_port")) ?? null;`;

async function prompt(app, label, model, text, quietMs = 2500) {
  await app.until(label, SESSION_READY, 60_000);
  const before = model.requests;
  await app.eval(label, invoke("agent_prompt", { text, attachments: [], meta: null }), 30_000);
  const deadline = Date.now() + 30_000;
  while (model.requests === before && Date.now() < deadline) await sleep(50);
  if (model.requests === before) throw new Error(`prompt reached no model: ${text}`);
  await model.quiet(quietMs);
}

// ── UX: what a session switch looks like on screen, frame by frame ────────

/**
 * Installed in the window once: records every frame while on. The chat's rows
 * on screen (by class and text, so a row re-mounted with the same words still
 * matches) with their position and seen opacity; the sidebar's rows with their
 * status word, element identity (a remount is a redraw) and spinner canvas;
 * the usage meter; the composer's text.
 */
const UX_PROBE = `
if (!window.__ux) {
  const ids = new WeakMap();
  let next = 1;
  const idOf = (el) => {
    if (!el) return 0;
    let v = ids.get(el);
    if (!v) { v = next++; ids.set(el, v); }
    return v;
  };
  const opacityOf = (el) => {
    let o = 1;
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
    return o;
  };
  const r1 = (x) => Math.round(x * 10) / 10;
  const sc0 = () => document.querySelector(".transcript-frame");
  const ux = (window.__ux = { frames: [], on: false, calls: [] });
  // Every call to the agent side, timed, so an open can be split into its steps.
  const tauri = window.__TAURI_INTERNALS__;
  const invoke = tauri.invoke.bind(tauri);
  tauri.invoke = async (cmd, args, options) => {
    const t0 = performance.now();
    try {
      return await invoke(cmd, args, options);
    } finally {
      if (ux.on) ux.calls.push({ cmd, t0, t1: performance.now() });
    }
  };
  ux.sample = () => {
    ux.watchSide?.();
    const sc = document.querySelector(".transcript");
    let chat = null;
    if (sc) {
      const box = sc.getBoundingClientRect();
      const scOp = opacityOf(sc);
      const rows = [];
      for (const el of sc.children) {
        const r = el.getBoundingClientRect();
        if (r.height === 0 || r.bottom <= box.top || r.top >= box.bottom) continue;
        const text = (el.textContent || "").replace(/\\s+/g, " ").trim();
        rows.push({
          id: idOf(el),
          k: (el.className.split(" ")[0] || el.tagName) + ":" + text.slice(0, 60) + ":" + text.length,
          top: r1(r.top),
          h: r1(r.height),
          op: r1(scOp * Number(getComputedStyle(el).opacity)),
        });
      }
      chat = {
        op: r1(scOp),
        skel: Boolean(sc.querySelector(".transcript-skeleton")),
        rows,
        st: r1(sc.scrollTop),
        sh: sc.scrollHeight,
        ch: sc.clientHeight,
        kids: sc.children.length,
        pb: getComputedStyle(sc).paddingBottom,
        tail: [...sc.children].slice(-3).map((el) => {
          const r = el.getBoundingClientRect();
          return (el.className.split(" ")[0] || el.tagName) + "@" + r1(r.top) + "+" + r1(r.height);
        }),
        bottom: r1(box.bottom),
      };
    }
    const side = [...document.querySelectorAll("button.srow:not(.srow-more):not([data-ghost])")].map((el) => ({
      k: el.getAttribute("data-glide"),
      w: el.querySelector(".srow-word")?.textContent ?? "",
      id: idOf(el),
      cv: idOf(el.querySelector("canvas.ring")),
      op: r1(opacityOf(el)),
      t: (el.querySelector(".t")?.textContent ?? "").slice(0, 24),
      here: el.getAttribute("aria-current") === "true",
      top: Math.round(el.getBoundingClientRect().top),
      at: el.closest("[data-glide-scope]")?.getAttribute("data-glide-scope") ?? el.parentElement?.id ?? el.parentElement?.className ?? "",
    }));
    const dock = document.querySelector(".dock");
    const us = document.querySelector(".rusage");
    const sideScroll = document.querySelector(".side-scroll");
    ux.frames.push({
      t: performance.now(),
      chat,
      side,
      usage: us ? idOf(us) + ":" + us.textContent : null,
      draft: document.querySelector("textarea[data-composer-input]")?.value ?? null,
      region: (() => { const r = ux.region; ux.region = {}; return r; })(),
      rail: [...document.querySelectorAll("nav.rail button.rbtn[aria-current='true']")].map((b) => b.getAttribute("aria-label")).join(","),
      sideTop: sideScroll ? Math.round(sideScroll.scrollTop) : null,
      view: document.querySelector("nav.slist")?.dataset.list ?? null,
      ghosts: [...document.querySelectorAll("[data-ghost]")].map((g) => g.getAttribute("data-ghost")),
      sideMuts: ux.sideMuts,
      dock: dock
        ? [dock.offsetHeight, ...[...dock.children].map((c) => (c.className.split(" ")[0] || c.tagName) + ":" + c.offsetHeight)].join(" ")
        : null,
      pad: sc0()?.style.getPropertyValue("--dock-h") ?? null,
    });
  };
  // Read each frame at the last step before it paints: a resize observer made
  // after the app's own runs after theirs (they re-pin the chat there), so it
  // sees what the frame paints. A one-pixel box resized every frame triggers it.
  const tick = document.createElement("div");
  tick.style.cssText = "position:fixed;left:-10px;top:0;width:1px;height:1px;pointer-events:none;";
  document.body.appendChild(tick);
  let wide = false;
  new ResizeObserver(() => {
    if (ux.on) ux.sample();
  }).observe(tick);
  const after = {
    port2: {
      postMessage: () => {
        wide = !wide;
        tick.style.width = wide ? "2px" : "1px";
      },
    },
  };
  // Gaps between animation frames: a long one is the main thread stalled (dropped frames).
  ux.stalls = [];
  let lastFrame = 0;
  const loop = (now) => {
    if (!ux.on) return;
    if (lastFrame && now - lastFrame > 34) ux.stalls.push({ at: now, ms: Math.round(now - lastFrame) });
    lastFrame = now;
    after.port2.postMessage(0);
    requestAnimationFrame(loop);
  };
  // Every change to the sidebar's DOM, to catch one that keeps re-rendering while nothing happens.
  ux.sideMuts = 0;
  ux.sideWhat = new Map();
  ux.sideObs = new MutationObserver((list) => {
    for (const m of list) {
      ux.sideMuts++;
      const at = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      const what = (at?.className?.toString().split(" ")[0] || at?.tagName || "?") + ":" + m.type + (m.attributeName ? "." + m.attributeName : "");
      ux.sideWhat.set(what, (ux.sideWhat.get(what) ?? 0) + 1);
    }
  });
  // Attached once the sidebar exists (not yet, early in a launch).
  ux.watchSide = () => {
    const side = document.querySelector(".slist");
    if (!side || ux.sideOn === side) return;
    ux.sideObs.disconnect();
    ux.sideObs.observe(side, { subtree: true, childList: true, attributes: true, characterData: true });
    ux.sideOn = side;
  };
  ux.watchSide();
  // DOM changes per region since the last frame, to tell what a slow frame rebuilt.
  ux.region = {};
  new MutationObserver((list) => {
    if (!ux.on) return;
    for (const m of list) {
      const at = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      const region = at?.closest?.(".transcript") ? "chat" : at?.closest?.(".dock") ? "dock" : at?.closest?.(".slist") ? "side" : at?.closest?.(".head, .studio-head, header") ? "head" : (at?.className?.toString().split(" ")[0] || at?.tagName || "?");
      const n = m.type === "childList" ? m.addedNodes.length + m.removedNodes.length : 1;
      ux.region[region] = (ux.region[region] ?? 0) + n;
    }
  }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  // Every status change in the sidebar, even one that comes and goes between two frames.
  ux.muts = [];
  const mo = new MutationObserver((list) => {
    if (!ux.on) return;
    const t = performance.now();
    for (const m of list) {
      const row = m.target.closest?.("button.srow");
      if (!row) continue;
      const k = row.getAttribute("data-glide");
      if (m.type === "attributes")
        ux.muts.push({ t, k, a: m.attributeName, from: m.oldValue, to: m.target.getAttribute(m.attributeName) });
      else if (m.addedNodes.length || m.removedNodes.length)
        ux.muts.push({ t, k, a: "children", in: [...m.addedNodes].map((n) => n.className || n.nodeName).join(","), out: [...m.removedNodes].map((n) => n.className || n.nodeName).join(",") });
    }
  });
  mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeOldValue: true, attributeFilter: ["data-state", "data-status"] });
  ux.start = () => { ux.frames = []; ux.muts = []; ux.calls = []; ux.stalls = []; lastFrame = 0; ux.on = true; requestAnimationFrame(loop); };
  ux.stop = () => {
    ux.on = false;
    const f = ux.frames;
    ux.frames = [];
    if (f.length) Object.assign(f[f.length - 1], { muts: ux.muts, calls: ux.calls, stalls: ux.stalls });
    return f;
  };
}
return true;`;

const UX_ROWS = `return [...document.querySelectorAll("button.srow:not(.srow-more):not([data-ghost])")].map((el) => ({
  k: el.getAttribute("data-glide"),
  t: el.querySelector(".t")?.textContent ?? "",
  w: el.querySelector(".srow-word")?.textContent ?? "",
  here: el.getAttribute("aria-current") === "true",
}));`;
/** Click a sidebar row; `hoverMs` first rests the pointer on it that long, as a hand does. */
const UX_CLICK_ROW = (key, hoverMs = 0) => `
  const el = [...document.querySelectorAll("button.srow")].find((e) => e.getAttribute("data-glide") === ${JSON.stringify(key)});
  if (!el) throw new Error("no sidebar row " + ${JSON.stringify(key)});
  if (${hoverMs} > 0) {
    el.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
    await new Promise((r) => setTimeout(r, ${hoverMs}));
  }
  el.click();
  return performance.now();`;
const UX_HOVER_MS = 150;
const UX_MENU = (key, label) => `
  const el = [...document.querySelectorAll("button.srow")].find((e) => e.getAttribute("data-glide") === ${JSON.stringify(key)});
  if (!el) throw new Error("no sidebar row " + ${JSON.stringify(key)});
  const box = el.getBoundingClientRect();
  el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: box.left + 20, clientY: box.top + 8 }));
  await new Promise((r) => setTimeout(r, 120));
  const item = [...document.querySelectorAll(".ctx-menu .ctx-item")].find((b) => b.querySelector(".ctx-label")?.textContent === ${JSON.stringify(label)});
  if (!item) throw new Error("no menu item " + ${JSON.stringify(label)});
  item.click();
  return performance.now();`;
const UX_NOW = `return performance.now();`;
const UX_CLICK_NEW = `
  const el = document.querySelector("nav.rail button.rbtn");
  if (!el) throw new Error("no new-session key");
  el.click();
  return performance.now();`;
const UX_TYPE = (text) => `
  const ta = document.querySelector("textarea[data-composer-input]");
  if (!ta) throw new Error("no composer");
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, ${JSON.stringify(text)});
  ta.dispatchEvent(new Event("input", { bubbles: true }));
  return ta.value;`;

/** Types into the composer and presses Enter, as a hand does. */
const UX_SEND = (text) => `
  const ta = document.querySelector("textarea[data-composer-input]");
  if (!ta) throw new Error("no composer");
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, ${JSON.stringify(text)});
  ta.dispatchEvent(new Event("input", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
  const t = performance.now();
  ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  return t;`;
/** Scrolls the chat up by a wheel's worth, over a few frames. */
const UX_READ_UP = `
  const el = document.querySelector(".transcript");
  if (!el) throw new Error("no transcript");
  const t = performance.now();
  for (let i = 0; i < 6; i++) {
    el.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true }));
    el.scrollTop -= 100;
    await new Promise((r) => requestAnimationFrame(r));
  }
  return [t, performance.now()];`;

/** Pure: what one click did on screen, from the frames around it. */
function uxAnalyze(
  frames,
  clickT,
  { allow = [], arrives = false, clicked = null, rail = null, allowScroll = false } = {},
) {
  const out = {
    openMs: null,
    settledMs: null,
    jumps: [],
    flickers: [],
    redraws: [],
    usage: [],
    abrupt: [],
    steps: {},
  };
  // The open's steps: the row lighting up, each call to the agent side, the
  // skeleton, the first rows laid out, then visible (openMs) and settled.
  const rel = (t) => Math.round(t - clickT);
  if (clicked) {
    const lit = frames.find((f) => f.t > clickT && f.side.some((r) => r.k === clicked && r.here));
    if (lit) out.steps.lit = rel(lit.t);
  }
  if (rail) {
    const lit = frames.find((f) => f.t > clickT && f.rail.split(",").includes(rail));
    if (lit) out.steps.lit = rel(lit.t);
  }
  // The sidebar's scroll position moving by itself.
  for (let j = 1; j < frames.length; j++) {
    const a = frames[j - 1].sideTop;
    const b = frames[j].sideTop;
    if (a !== null && b !== null && Math.abs(b - a) > 2 && !allowScroll)
      out.abrupt.push({ row: "sidebar scroll", why: `scrolled ${b - a}px by itself`, at: j });
  }
  const skel = frames.find((f) => f.t > clickT && f.chat?.skel);
  if (skel) out.steps.skeleton = rel(skel.t);
  const stalls = frames.at(-1)?.stalls ?? [];
  out.stallMaxMs = stalls.length ? Math.max(...stalls.map((x) => x.ms)) : 0;
  out.stalls = stalls.map((x) => `${rel(x.at)}:${x.ms}`);
  out.steps.calls = (frames.at(-1)?.calls ?? [])
    .filter((c) => c.t0 >= clickT - 5)
    .map((c) => `${c.cmd} ${rel(c.t0)}→${rel(c.t1)}`);
  const seen = (f) => (f?.chat && !f.chat.skel ? f.chat.rows.filter((r) => r.op >= 0.5) : []);
  const keyed = (rows) => {
    const n = new Map();
    return new Map(
      rows.map((r) => {
        const i = n.get(r.k) ?? 0;
        n.set(r.k, i + 1);
        return [`${r.k}#${i}`, r];
      }),
    );
  };
  const before = [...frames].reverse().find((f) => f.t <= clickT);
  const beforeKeys = seen(before)
    .map((r) => r.k)
    .join("\n");
  let prev = null;
  for (const f of frames) {
    if (f.t <= clickT) continue;
    const rows = seen(f);
    if (out.openMs === null) {
      if (rows.length === 0 || rows.map((r) => r.k).join("\n") === beforeKeys) continue;
      out.openMs = Math.round(f.t - clickT);
    }
    if (out.settledMs === null && rows.length > 0 && rows.every((r) => r.op >= 0.95))
      out.settledMs = Math.round(f.t - clickT);
    const now = keyed(rows);
    if (prev) {
      for (const [k, r] of now) {
        const was = prev.get(k);
        if (was && Math.abs(r.top - was.top) > 1)
          out.jumps.push({
            at: Math.round(f.t - clickT),
            dy: Math.round(r.top - was.top),
            row: k.slice(0, 50),
          });
      }
      // A row that was showing and went (mostly) invisible while still laid out: a blink.
      const all = keyed(f.chat?.rows ?? []);
      for (const [k] of prev) {
        const r = all.get(k);
        if (r && r.op < 0.5 && !k.startsWith("home2:"))
          out.jumps.push({ at: Math.round(f.t - clickT), blink: true, row: k.slice(0, 50) });
      }
    }
    prev = now;
  }

  // Sidebar: each row through every frame. Many rows arriving or leaving in
  // one frame is a list swapped for another (a mode change), not a pop.
  const keysAt = frames.map((f) => new Set(f.side.map((r) => r.k)));
  const swapped = new Set();
  for (let j = 1; j < frames.length; j++) {
    let came = 0;
    let went = 0;
    for (const k of keysAt[j]) if (!keysAt[j - 1].has(k)) came++;
    for (const k of keysAt[j - 1]) if (!keysAt[j].has(k)) went++;
    if (came >= 6 || went >= 6) swapped.add(j);
    // Another mode's list: it has to fade in, not swap in one frame.
    if (frames[j].view !== frames[j - 1].view) {
      swapped.add(j);
      const shownRows = frames[j].side;
      if (shownRows.length > 0 && shownRows.every((r) => r.op >= 0.95))
        out.abrupt.push({ row: `${frames[j].view} list`, why: "swapped in without a fade", at: j });
    }
  }
  out.steps.listSwapped = [...swapped].map((j) => rel(frames[j].t));
  // A mode's rows landing while its list is still fading in are part of the swap.
  for (const j of [...swapped])
    for (let n = j + 1; n < frames.length && frames[n].t - frames[j].t < 160; n++) swapped.add(n);
  const rows = new Map();
  frames.forEach((f, i) => {
    for (const r of f.side) {
      if (!rows.has(r.k)) rows.set(r.k, []);
      rows.get(r.k).push({ i, ...r });
    }
  });
  for (const [k, seq] of rows) {
    if (allow.some((a) => k.startsWith(a))) continue;
    const words = seq.map((s) => s.w).filter((w, i, a) => i === 0 || a[i - 1] !== w);
    // Working → Done → Working: a word that comes back after another.
    if (new Set(words).size < words.length) out.flickers.push({ row: k.slice(0, 60), words });
    const existed = seq[0].i === 0;
    for (let j = 1; j < seq.length; j++) {
      const a = seq[j - 1];
      const b = seq[j];
      if (b.i !== a.i + 1) out.redraws.push({ row: k.slice(0, 60), why: "vanished", at: b.i });
      else if (b.id !== a.id && b.at === a.at)
        out.redraws.push({ row: k.slice(0, 60), why: "remounted", at: b.i });
      else if (b.id !== a.id)
        (out.moves ??= []).push({ row: k.slice(0, 60), from: a.at, to: b.at });
      else if (a.cv && b.cv && a.cv !== b.cv && a.w === b.w)
        out.redraws.push({ row: k.slice(0, 60), why: "spinner restarted", at: b.i });
    }
    if (existed && seq[0].op >= 0.95 && seq.some((s) => s.op < 0.9))
      out.redraws.push({ row: k.slice(0, 60), why: "faded" });
    // Abrupt: a row that moves more than 8px in a single step, with no other
    // movement within 60ms either side (a glide moves a little every frame).
    // Judged on distinct positions over time, since frames are read faster
    // than the screen may repaint a moving row.
    const changes = [];
    for (let j = 1; j < seq.length; j++) {
      if (seq[j].i !== seq[j - 1].i + 1) continue;
      // Only movement that can be seen: a row still fading in from nothing isn't.
      if (seq[j].top !== seq[j - 1].top && Math.max(seq[j].op, seq[j - 1].op) >= 0.5)
        changes.push({ t: frames[seq[j].i].t, dy: seq[j].top - seq[j - 1].top, i: seq[j].i });
    }
    changes.forEach((c, j) => {
      const before = changes[j - 1];
      const after = changes[j + 1];
      if (Math.abs(c.dy) > 8 && (!before || c.t - before.t > 60) && (!after || after.t - c.t > 60))
        out.abrupt.push({ row: seq[0].t, why: `jumped ${Math.round(c.dy)}px at once`, at: c.i });
    });
    if (
      !existed &&
      seq[0].op >= 0.95 &&
      !swapped.has(seq[0].i) &&
      !allow.some((a) => k.startsWith(a))
    )
      out.abrupt.push({ row: seq[0].t, why: "popped in", at: seq[0].i });
    if (
      existed &&
      seq.at(-1).i !== frames.length - 1 &&
      seq.at(-1).op >= 0.95 &&
      !swapped.has(seq.at(-1).i + 1) &&
      !(frames[seq.at(-1).i + 1]?.ghosts ?? []).includes(k)
    )
      out.abrupt.push({ row: seq.at(-1).t, why: "popped out", at: seq.at(-1).i });
    const titles = seq.map((s) => s.t).filter((t, i, a) => i === 0 || a[i - 1] !== t);
    if (titles.length > 1) out.redraws.push({ row: k.slice(0, 60), why: "retitled", titles });
    if (!existed && !arrives && !swapped.has(seq[0].i))
      out.redraws.push({ row: k.slice(0, 60), why: "appeared", title: seq[0].t, at: seq[0].i });
    else if (
      seq.at(-1).i !== frames.length - 1 &&
      !swapped.has(seq.at(-1).i + 1) &&
      !(frames[seq.at(-1).i + 1]?.ghosts ?? []).includes(k)
    )
      out.redraws.push({
        row: k.slice(0, 60),
        why: "disappeared",
        title: seq[0].t,
        at: seq.at(-1).i,
      });
  }
  const meter = frames.map((f) => f.usage);
  if (meter.some(Boolean)) {
    const distinct = meter.filter((v, i) => i === 0 || meter[i - 1] !== v);
    if (meter.some((v) => !v) || new Set(meter.map((v) => v?.split(":")[0])).size > 1)
      out.usage.push(distinct);
  }
  return out;
}

/**
 * Pure: what a streaming reply looked like, from the frames after it was sent.
 * While following (before `readerT`): the chat's bottom stays on screen, rows
 * above the newest one keep their height, and nothing slides back down. After
 * the reader scrolls up at `readerT`: what they read holds still.
 */
function uxStreamAnalyze(frames, sentT, reader = null) {
  // The reader scrolls from reader[0] to reader[1]: what they read holds still after.
  const [readerT, readerDone] = reader ?? [null, null];
  const out = {
    frames: 0,
    behindMaxPx: 0,
    behindFrames: 0,
    resized: [],
    backDown: [],
    readerMoves: [],
    readerYanked: false,
    firstRowMs: null,
  };
  const stalls = frames.at(-1)?.stalls ?? [];
  out.stallMaxMs = stalls.length ? Math.max(...stalls.map((x) => x.ms)) : 0;
  out.droppedFrames = stalls.reduce((n, x) => n + Math.max(0, Math.round(x.ms / 16.7) - 1), 0);
  out.stalls = stalls.map((x) => `${Math.round(x.at - sentT)}:${x.ms}`);
  const before = [...frames].reverse().find((f) => f.t <= sentT)?.chat?.kids ?? 0;
  let prev = null;
  // Sent while scrolled up, the chat lands at the bottom first: judged from there.
  let landed = false;
  for (const f of frames) {
    if (f.t <= sentT || !f.chat || f.chat.skel) continue;
    out.frames++;
    const c = f.chat;
    const at = Math.round(f.t - sentT);
    if (out.firstRowMs === null && c.kids > before) out.firstRowMs = at;
    const following = readerT === null || f.t < readerT;
    const behind = Math.round(c.sh - c.st - c.ch);
    if (!landed && behind > 2) {
      if (at > 300) out.behindFrames++;
      continue;
    }
    landed = true;
    if (following) {
      out.behindMaxPx = Math.max(out.behindMaxPx, behind);
      if (behind > 2) out.behindFrames++;
    }
    const rows = new Map(c.rows.map((r, i) => [r.id, { ...r, last: i === c.rows.length - 1 }]));
    if (prev) {
      for (const [id, r] of rows) {
        const was = prev.get(id);
        if (!was) continue;
        const dy = Math.round(r.top - was.top);
        if (following) {
          if (!r.last && !was.last && Math.abs(r.h - was.h) > 1)
            out.resized.push({ at, dh: Math.round(r.h - was.h), row: r.k.slice(0, 50) });
          if (dy > 1) out.backDown.push({ at, dy, row: r.k.slice(0, 50) });
        } else if (f.t > readerDone + 34 && Math.abs(dy) > 1)
          out.readerMoves.push({ at, dy, row: r.k.slice(0, 50) });
      }
      if (!following && f.t > readerDone + 34 && behind <= 2) out.readerYanked = true;
    }
    prev = rows;
  }
  return out;
}

/** Copies a real project's newest sessions with images into the bench HOME. */
function uxCopyProject(env, realCwd) {
  if (!realCwd) return [];
  const dir = path.join(env.projectsRoot, path.basename(realCwd));
  fs.mkdirSync(dir, { recursive: true });
  const from = path.join(REAL_GG, "sessions", encodeCwd(realCwd));
  const to = path.join(env.gg, "sessions", encodeCwd(dir));
  fs.mkdirSync(to, { recursive: true });
  const files = fs
    .readdirSync(from)
    .filter((n) => n.endsWith(".jsonl"))
    .map((n) => ({ n, st: fs.statSync(path.join(from, n)) }))
    .filter((f) => f.st.size > 20_000 && f.st.size < 6 * MB)
    .sort((a, b) => b.st.mtimeMs - a.st.mtimeMs);
  const copied = [];
  for (const f of files) {
    if (copied.length >= 4) break;
    const text = fs.readFileSync(path.join(from, f.n), "utf8");
    if (text.startsWith('{"type":"gg_session_redirect"') || !text.includes('"type":"image"'))
      continue;
    fs.writeFileSync(path.join(to, f.n), text.split(realCwd).join(dir));
    // Lists keep each conversation's newest file by time: keep the real times.
    fs.utimesSync(path.join(to, f.n), f.st.atime, f.st.mtime);
    const assets = path.join(from, `${f.n}.assets`);
    if (fs.existsSync(assets))
      fs.cpSync(assets, path.join(to, `${f.n}.assets`), { recursive: true });
    copied.push(path.join(to, f.n));
  }
  return copied;
}

/**
 * Copies the newest chats and goals into the bench HOME (paths rewritten), so
 * the Chat and Goal lists have rows. Motion stays empty unless there are some.
 */
function uxCopyModes(env) {
  const realRoot = (() => {
    try {
      return JSON.parse(fs.readFileSync(path.join(REAL_GG, "gg-app.json"), "utf8")).projectsRoot;
    } catch {
      return null;
    }
  })();
  const copyDir = (from, to, swaps, take) => {
    if (!fs.existsSync(from)) return 0;
    fs.mkdirSync(to, { recursive: true });
    const files = fs
      .readdirSync(from)
      .filter((n) => n.endsWith(".jsonl"))
      .map((n) => ({ n, st: fs.statSync(path.join(from, n)) }))
      .filter((f) => f.st.size < 4 * MB)
      .sort((a, b) => b.st.mtimeMs - a.st.mtimeMs)
      .slice(0, take);
    for (const f of files) {
      let text = fs.readFileSync(path.join(from, f.n), "utf8");
      if (text.startsWith('{"type":"gg_session_redirect"')) continue;
      for (const [a, b] of swaps) text = text.split(a).join(b);
      fs.writeFileSync(path.join(to, f.n), text);
      fs.utimesSync(path.join(to, f.n), f.st.atime, f.st.mtime);
    }
    return files.length;
  };
  const out = { chats: 0, goals: 0, motion: 0 };
  if (realRoot) {
    const swaps = [[realRoot, env.projectsRoot]];
    const chatFrom = path.join(
      REAL_GG,
      "chat-sessions",
      "general",
      encodeCwd(path.join(realRoot, "GG Chat")),
    );
    const chatTo = path.join(
      env.gg,
      "chat-sessions",
      "general",
      encodeCwd(path.join(env.projectsRoot, "GG Chat")),
    );
    fs.mkdirSync(path.join(env.projectsRoot, "GG Chat"), { recursive: true });
    out.chats = copyDir(chatFrom, chatTo, swaps, 6);
    const motionFrom = path.join(REAL_GG, "sessions", encodeCwd(path.join(realRoot, "GG Motion")));
    const motionTo = path.join(
      env.gg,
      "sessions",
      encodeCwd(path.join(env.projectsRoot, "GG Motion")),
    );
    fs.mkdirSync(path.join(env.projectsRoot, "GG Motion"), { recursive: true });
    out.motion = copyDir(motionFrom, motionTo, swaps, 4);
  }
  const goalsFrom = path.join(REAL_GG, "goals");
  if (fs.existsSync(goalsFrom)) {
    const goals = fs
      .readdirSync(goalsFrom)
      .filter((n) => fs.existsSync(path.join(goalsFrom, n, "goal.json")))
      .map((n) => ({ n, m: fs.statSync(path.join(goalsFrom, n, "goal.json")).mtimeMs }))
      .sort((a, b) => b.m - a.m)
      .slice(0, 4);
    for (const { n } of goals) {
      const swaps = [[path.join(REAL_GG, "goals", n), path.join(env.gg, "goals", n)]];
      fs.mkdirSync(path.join(env.gg, "goals", n), { recursive: true });
      let goal = fs.readFileSync(path.join(goalsFrom, n, "goal.json"), "utf8");
      for (const [a, b] of swaps) goal = goal.split(a).join(b);
      fs.writeFileSync(path.join(env.gg, "goals", n, "goal.json"), goal);
      copyDir(
        path.join(REAL_GG, "sessions", encodeCwd(path.join(REAL_GG, "goals", n))),
        path.join(env.gg, "sessions", encodeCwd(path.join(env.gg, "goals", n))),
        swaps,
        3,
      );
      out.goals++;
    }
  }
  return out;
}

/** Records the main screen to a movie while `run` goes (--record; ffmpeg). */
async function uxRecord(app, file, run) {
  if (!flag("record")) return run();
  const rec = spawn(
    "ffmpeg",
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "avfoundation",
      "-pixel_format",
      "nv12",
      "-capture_cursor",
      "1",
      "-framerate",
      "60",
      "-i",
      "Capture screen 0:none",
      "-vf",
      "scale=1800:-2",
      "-y",
      file,
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  await sleep(1500);
  const t0 = Date.now();
  try {
    return await run();
  } finally {
    rec.kill("SIGINT");
    await Promise.race([new Promise((r) => rec.on("exit", r)), sleep(10_000)]);
    log(
      "recorded",
      file,
      `(acts start ${((t0 - Date.now()) / -1000).toFixed(1)} s before its end)`,
    );
  }
}

const UX_DRAFT = "ux draft: keep me";

async function uxScenario(ctx) {
  const { env, model } = ctx;
  const extra = uxCopyProject(env, opt("ux-project"));
  const modes = uxCopyModes(env);
  log(
    `ux: copied ${extra.length} image sessions, ${modes.chats} chats, ${modes.goals} goals, ${modes.motion} motion`,
  );
  const middle = env.sessions[Math.floor(env.sessions.length / 2)];
  writeWorkspace(env, [{ cwd: env.project, sessionPath: middle.path }], {
    width: 2600,
    height: 1700,
  });
  const app = await launchApp(env, ctx.runDir);
  const holds = [];
  const acts = [];
  const result = { acts };
  // Frames from as early in the launch as the page answers.
  const launchedAt = Date.now();
  let probed = false;
  while (!probed && Date.now() - launchedAt < 30_000) {
    probed = await app
      .eval(
        "main",
        `${UX_PROBE.replace(/return true;$/, "")} window.__ux.start(); return true;`,
        2000,
      )
      .catch(() => false);
    if (!probed) await sleep(20);
  }
  const launchProbeMs = Date.now() - launchedAt;
  await sleep(5000);
  const launchFrames = await app.eval("main", "return window.__ux.stop();", 30_000);
  const launch = uxAnalyze(launchFrames, launchFrames[0]?.t ?? 0);
  const firstRows = launchFrames.find((f) => f.side.length > 0);
  const firstChat = launchFrames.find((f) => f.chat?.rows.some((r) => r.op >= 0.5) && !f.chat.skel);
  const boot = await app.eval("main", "return window.__ggBoot ?? [];").catch(() => []);
  log(
    `ux launch marks (page ms): ${boot.join(" | ")}; first frame at page ${Math.round(launchFrames[0]?.t ?? 0)}, chat at page ${firstChat ? Math.round(firstChat.t) : "-"}`,
  );
  const launchChatMs = firstChat
    ? Math.round(firstChat.t - launchFrames[0].t) + launchProbeMs
    : null;
  acts.push({ name: "launch", ...launch, openMs: undefined });
  if (flag("ux-dump")) {
    fs.mkdirSync(path.join(ctx.runDir, "frames"), { recursive: true });
    fs.writeFileSync(
      path.join(ctx.runDir, "frames", "00-launch.json"),
      JSON.stringify({
        name: "launch",
        clickT: launchFrames[0]?.t ?? 0,
        frames: launchFrames,
      }),
    );
  }
  result.launchChatMs = launchChatMs;
  log(
    `ux launch: daemon listening at ${app.daemonListening[0] ? app.daemonListening[0] - app.t0 : "-"} ms after spawn; chat on screen at ~${launchChatMs ?? "-"} ms`,
  );
  log(
    `ux launch: probe in at ${launchProbeMs} ms, sidebar rows at +${firstRows ? Math.round(firstRows.t - launchFrames[0].t) : "-"} ms, chat at +${firstChat ? Math.round(firstChat.t - launchFrames[0].t) : "-"} ms, abrupt ${launch.abrupt.length}, redraws ${launch.redraws.length}, jumps ${launch.jumps.length}`,
  );
  for (const a of launch.abrupt) log(`    abrupt: ${a.row} ${a.why}`);
  await waitVisible(app, "main");
  await app.focus("main");
  await app.until("main", IN_SESSION, 60_000);
  await app.until("main", HYDRATED, 60_000);
  await sleep(1500);

  const act = async (
    name,
    js,
    {
      ms = 2500,
      allow = [],
      arrives = false,
      clicked = null,
      trigger = null,
      rail = null,
      allowScroll = false,
    } = {},
  ) => {
    await app.eval("main", "window.__ux.start(); return true;");
    await sleep(250);
    const clickT = await app.eval("main", js);
    if (clickT === null) {
      await app.eval("main", "window.__ux.stop(); return true;");
      log(`ux ${name}: skipped (nothing to click)`);
      return { r: null, last: null };
    }
    if (trigger) await trigger();
    await sleep(ms);
    const frames = await app.eval("main", "return window.__ux.stop();", 30_000);
    const r = {
      name,
      at: Date.now(),
      frames: frames.length,
      ...uxAnalyze(frames, clickT, { allow, arrives, clicked, rail, allowScroll }),
    };
    acts.push(r);
    if (flag("ux-dump")) {
      const dir = path.join(ctx.runDir, "frames");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, `${String(acts.length).padStart(2, "0")}.json`),
        JSON.stringify({ name, clickT, frames }),
      );
    }
    log(
      `ux ${name}: stall ${r.stallMaxMs}ms [${r.stalls.join(" ")}], lit ${r.steps.lit ?? "-"} ms, shows ${r.openMs ?? "-"} ms, list ${r.steps.listSwapped?.[0] ?? "-"} ms, jumps ${r.jumps.length}, flickers ${r.flickers.length}, redraws ${r.redraws.length}, abrupt ${r.abrupt.length}`,
    );
    for (const a of r.abrupt) log(`    abrupt: ${a.row} ${a.why}`);
    const marks = await app
      .eval("main", "const m = window.__ggBoot ?? []; window.__ggBoot = []; return m;")
      .catch(() => []);
    if (flag("ux-steps") && marks.length)
      log(`    marks: ${marks.join(" | ")} (click at ${Math.round(clickT)})`);
    for (const d of r.redraws)
      log(`    redraw: ${d.why} ${d.title ?? d.titles ?? ""} ${d.row.slice(-30)}`);
    if (r.jumps.length) log(`    jump: ${JSON.stringify(r.jumps[0])}`);
    return { r, last: frames.at(-1) };
  };
  const RAIL = (label) => `
    const b = document.querySelector('nav.rail button.rbtn[aria-label="${label}"]');
    if (!b) throw new Error("no rail key ${label}");
    b.click();
    return performance.now();`;
  const sidebar = () => app.eval("main", UX_ROWS);
  const saved = (rows) => rows.filter((r) => /^s:\/.*\.jsonl$/.test(r.k) && !r.here);
  const unfold = async () => {
    for (let i = 0; i < 4; i++) {
      const more = await app.eval(
        "main",
        `const b = [...document.querySelectorAll("button.srow-more")].find((e) => /older/i.test(e.innerText)); if (b) b.click(); return Boolean(b);`,
      );
      if (!more) break;
      await sleep(400);
    }
  };
  const working = async (key) => {
    const before = model.requests;
    await app.until("main", SESSION_READY, 60_000);
    await app.eval(
      "main",
      invoke("agent_prompt", {
        text: `BENCH text 1 ${key.slice(-12)}`,
        attachments: [],
        meta: null,
      }),
    );
    const deadline = Date.now() + 30_000;
    while (model.requests === before && Date.now() < deadline) await sleep(50);
    if (model.requests === before) throw new Error("the prompt reached no model");
    await sleep(800);
  };
  const idle = async (name, ms = 6000) => {
    await app.eval("main", "window.__ux.sideWhat.clear(); window.__ux.start(); return true;");
    await sleep(ms);
    const frames = await app.eval("main", "return window.__ux.stop();", 30_000);
    const what = await app.eval(
      "main",
      "return [...window.__ux.sideWhat].sort((a, b) => b[1] - a[1]).slice(0, 5);",
    );
    const muts = (frames.at(-1)?.sideMuts ?? 0) - (frames[0]?.sideMuts ?? 0);
    const perSec = Math.round((muts / (ms / 1000)) * 10) / 10;
    const r = { name, ...uxAnalyze(frames, frames[0]?.t ?? 0), sideMutsPerSec: perSec, what };
    acts.push(r);
    const why = await app.eval(
      "main",
      "const w = window.__ggWhy ?? []; window.__ggWhy = []; return w;",
    );
    if (why.length) log(`    sidebar re-rendered ${why.length}×: ${[...new Set(why)].join(" | ")}`);
    log(
      `ux ${name}: sidebar changes ${perSec}/s (${what.map(([w, n]) => `${w}×${n}`).join(", ") || "none"}), abrupt ${r.abrupt.length}, redraws ${r.redraws.length}`,
    );
    return r;
  };

  // A long reply streaming in: first followed at the bottom, then read from above.
  const streamOne = async (name, { readUp = false } = {}) => {
    await app.until("main", SESSION_READY, 60_000);
    await app.eval("main", "window.__ux.start(); return true;");
    await sleep(250);
    const before = model.requests;
    const sentT = await app.eval("main", UX_SEND(`BENCH rich ${opt("ux-stream-chunks", "450")}`));
    let reader = null;
    const deadline = Date.now() + 60_000;
    // The reply is the run's second model call (after the command).
    while (Date.now() < deadline && !(model.requests >= before + 2 && model.streaming === 0)) {
      if (readUp && reader === null && model.requests >= before + 2) {
        await sleep(1500);
        reader = await app.eval("main", UX_READ_UP);
      }
      await sleep(50);
    }
    await sleep(2500);
    const frames = await app.eval("main", "return window.__ux.stop();", 60_000);
    const r = { name, at: Date.now(), ...uxStreamAnalyze(frames, sentT, reader) };
    acts.push(r);
    if (flag("ux-dump")) {
      const dir = path.join(ctx.runDir, "frames");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, `${String(acts.length).padStart(2, "0")}.json`),
        JSON.stringify({ name, clickT: sentT, reader, frames }),
      );
    }
    log(
      `ux ${name}: ${r.frames} frames, first row ${r.firstRowMs ?? "-"} ms, behind max ${r.behindMaxPx}px (${r.behindFrames} frames), resized ${r.resized.length}, slid down ${r.backDown.length}, reader moved ${r.readerMoves.length}${r.readerYanked ? " YANKED" : ""}, stall ${r.stallMaxMs}ms, dropped ${r.droppedFrames} [${r.stalls.slice(0, 12).join(" ")}]`,
    );
    for (const x of [...r.resized, ...r.backDown, ...r.readerMoves].slice(0, 8))
      log(`    ${JSON.stringify(x)}`);
    return r;
  };
  const streamActs = async () => {
    await streamOne("stream: follow the reply");
    await streamOne("stream: read above while it streams", { readUp: true });
    await streamOne("stream: follow again");
  };

  try {
    await uxRecord(app, path.join(ctx.runDir, "ux.mov"), async () => {
      if (flag("ux-stream-only")) return streamActs();
      await app.eval("main", "window.__ggWhy = []; return true;");
      await idle("idle after launch");
      const why = await app.eval("main", "return window.__ggWhy?.slice(-40) ?? [];");
      log(`    sidebar re-renders while idle: ${why.length}: ${[...new Set(why)].join(" | ")}`);
      if (flag("ux-launch-only")) return;
      // ── Modes, back and forth ──
      for (const [i, label] of [
        "Chat",
        "Goal",
        "Motion",
        "Code",
        "Chat",
        "Code",
        "Goal",
        "Code",
      ].entries())
        await act(`mode → ${label} #${i + 1}`, RAIL(label), { rail: label, ms: 2000 });
      // ── Chat: open and switch ──
      await act("mode → Chat", RAIL("Chat"), { rail: "Chat", ms: 2000 });
      const chats = saved(await sidebar()).slice(0, 3);
      for (const pass of [1, 2])
        for (const c of chats)
          await act(`chat #${pass}: ${c.t.slice(0, 24)}`, UX_CLICK_ROW(c.k, UX_HOVER_MS), {
            clicked: c.k,
          });
      // ── Goals ──
      await act("mode → Goal", RAIL("Goal"), { rail: "Goal", ms: 2000 });
      const goals = (await sidebar()).filter((r) => !r.here).slice(0, 2);
      for (const g of goals)
        await act(`goal: ${g.t.slice(0, 24)}`, UX_CLICK_ROW(g.k, UX_HOVER_MS), { clicked: g.k });
      // ── Code: working sessions ──
      await act("mode → Code", RAIL("Code"), { rail: "Code", ms: 2000 });
      model.hold = () => new Promise((resolve) => holds.push(resolve));
      await unfold();
      const pick = saved(await sidebar()).filter((r) => !extra.some((e) => r.k === `s:${e}`));
      const [w1, w2] = pick;
      if (!w1 || !w2) throw new Error("fewer than two saved sessions in the sidebar");
      await act("open first to work", UX_CLICK_ROW(w1.k, UX_HOVER_MS), { clicked: w1.k });
      await working(w1.k);
      await act("open second to work", UX_CLICK_ROW(w2.k, UX_HOVER_MS), { clicked: w2.k });
      await working(w2.k);
      for (let i = 1; i <= 3; i++) {
        await act(`working: switch to first #${i}`, UX_CLICK_ROW(w1.k, UX_HOVER_MS), {
          clicked: w1.k,
        });
        await act(`working: switch to second #${i}`, UX_CLICK_ROW(w2.k, UX_HOVER_MS), {
          clicked: w2.k,
        });
      }
      await idle("idle, two working");
      // Modes while two work: Now must come back as it was.
      await act("mode → Chat (two working)", RAIL("Chat"), { rail: "Chat", ms: 2000 });
      await act("mode → Code (two working)", RAIL("Code"), { rail: "Code", ms: 2000 });
      // ── Finished sessions: hover first, then straight clicks ──
      const rows = saved(await sidebar()).filter((r) => r.k !== w1.k && r.k !== w2.k);
      const done = [
        ...rows.filter((r) => extra.some((e) => r.k === `s:${e}`)),
        ...rows.filter((r) => !extra.some((e) => r.k === `s:${e}`)),
      ].slice(0, 6);
      for (const pass of [1, 2])
        for (const r of done)
          await act(
            `done #${pass}: ${r.t.slice(0, 30)}`,
            UX_CLICK_ROW(r.k, pass === 1 ? UX_HOVER_MS : 0),
            {
              clicked: r.k,
            },
          );
      // ── Lists: show more/fewer, fold a project, pin ──
      const pager = (word) => `
        const b = [...document.querySelectorAll("button.srow-more")].find((e) => /${word}/i.test(e.innerText));
        if (!b) return null;
        b.click();
        return performance.now();`;
      for (const word of ["fewer", "older", "fewer"])
        await act(`list: ${word}`, pager(word), { arrives: true, allowScroll: true }).catch((e) =>
          log(`    skipped: ${e.message}`),
        );
      const fold = `
        const b = document.querySelector(".proj .proj-row[aria-expanded]");
        if (!b) return null;
        b.click();
        return performance.now();`;
      await act("fold a project", fold, { arrives: true, allowScroll: true }).catch((e) =>
        log(`    skipped: ${e.message}`),
      );
      await act("unfold it", fold, { arrives: true, allowScroll: true }).catch((e) =>
        log(`    skipped: ${e.message}`),
      );
      const pinMe = done.at(-1);
      if (pinMe) {
        await act("pin a session", UX_MENU(pinMe.k, "Pin"), { arrives: true });
        await act("unpin it", UX_MENU(pinMe.k, "Unpin"), { arrives: true });
      }
      await act("first finishes, out of Now", UX_NOW, {
        ms: 4500,
        trigger: async () => holds.shift()?.(),
      });
      await idle("idle, one working");
      // ── A new session left unsent ──
      await act("new session", UX_CLICK_NEW, { arrives: true });
      await app.until(
        "main",
        `return document.querySelector("textarea[data-composer-input]") && !document.querySelector(".transcript .user-turn") ? true : null;`,
      );
      await app.eval("main", UX_TYPE(UX_DRAFT));
      await sleep(800);
      const away = done[0] ?? w1;
      const own = (await sidebar()).find((r) => r.here);
      const left = await act("leave the new session", UX_CLICK_ROW(away.k, UX_HOVER_MS));
      const parked = own && left.last?.side.find((r) => r.k === own.k && r.t === "New session");
      result.parkedLost = parked ? 0 : 1;
      if (parked) {
        const back = await act("back to the new session", UX_CLICK_ROW(parked.k, UX_HOVER_MS));
        result.draftLost = back.last?.draft === UX_DRAFT ? 0 : 1;
      } else result.draftLost = 1;
      // Replies stream freely from here on.
      model.hold = null;
      for (const release of holds.splice(0)) release();
      await model.quiet(1500);
      await streamActs();
    });
  } finally {
    model.hold = null;
    for (const release of holds) release();
    await app.quit();
  }
  const opens = acts.map((a) => a.openMs).filter((v) => v !== null && v !== undefined);
  const sum = (f) => acts.reduce((n, a) => n + (f(a) ?? 0), 0);
  result.chatJumps = sum((a) => a.jumps?.length);
  result.sidebarFlickers = sum((a) => a.flickers?.length);
  result.sidebarRedraws = sum((a) => a.redraws?.length);
  result.usageRedraws = sum((a) => a.usage?.length);
  result.sidebarAbrupt = sum((a) => a.abrupt?.length);
  const lit = acts.map((a) => a.steps?.lit).filter((v) => v !== undefined);
  result.litMaxMs = lit.length ? Math.max(...lit) : null;
  const lists = acts
    .filter((a) => a.name.startsWith("mode →"))
    .map((a) => a.steps?.listSwapped?.[0])
    .filter((v) => v !== undefined);
  result.listMaxMs = lists.length ? Math.max(...lists) : null;
  const idles = acts.map((a) => a.sideMutsPerSec).filter((v) => v !== undefined);
  result.idleSideMutsPerSec = idles.length ? Math.max(...idles) : null;
  const streams = acts.filter((a) => a.name.startsWith("stream:"));
  if (streams.length) {
    result.streamBehindFrames = streams.reduce((n, a) => n + a.behindFrames, 0);
    result.streamResized = streams.reduce((n, a) => n + a.resized.length, 0);
    result.streamSlidDown = streams.reduce((n, a) => n + a.backDown.length, 0);
    result.streamReaderMoves = streams.reduce((n, a) => n + a.readerMoves.length, 0);
    result.streamYanked = streams.some((a) => a.readerYanked) ? 1 : 0;
    result.streamStallMaxMs = Math.max(...streams.map((a) => a.stallMaxMs));
    result.streamDropped = Math.max(...streams.map((a) => a.droppedFrames));
  }
  const stallsAll = acts
    .filter((a) => !a.name.startsWith("stream:"))
    .map((a) => a.stallMaxMs)
    .filter((v) => typeof v === "number");
  result.stallMaxMs = stallsAll.length ? Math.max(...stallsAll) : null;
  result.openMedianMs = median(opens);
  result.openMaxMs = opens.length ? Math.max(...opens) : null;
  fs.writeFileSync(path.join(ctx.runDir, "ux.json"), JSON.stringify(result, null, 2));
  return result;
}

// ── Scenarios ─────────────────────────────────────────────────────────────

const scenarios = {
  ux: uxScenario,
  async launch(ctx) {
    const runs = [];
    writeWorkspace(ctx.env, []);
    // One untimed launch first: it fills WebKit's caches and the data store.
    const warm = await launchApp(ctx.env, ctx.runDir);
    await waitVisible(warm, "main");
    await warm.until("main", HOME_READY);
    await warm.quit();
    for (let i = 0; i < (QUICK ? 2 : 5); i++) {
      const app = await launchApp(ctx.env, ctx.runDir);
      const shownAt = await waitVisible(app, "main");
      const paintedAt = await app.until("main", `${twoFrames} ${HOME_READY}`);
      // Responds: Home is painted and the window's session can take a prompt.
      await app.until("main", SESSION_READY, 60_000);
      const readyAt = await app.eval(
        "main",
        `${twoFrames} return performance.timeOrigin + performance.now();`,
      );
      runs.push({
        daemonListeningMs: app.daemonListening[0] ? app.daemonListening[0] - app.t0 : null,
        windowShownMs: shownAt - app.t0,
        homePaintedMs: Math.round(paintedAt - app.t0),
        homeRespondsMs: Math.round(Math.max(paintedAt, readyAt) - app.t0),
      });
      log("launch", JSON.stringify(runs.at(-1)));
      await app.quit();
      await sleep(1000);
    }
    return {
      runs,
      daemonListeningMs: median(runs.map((r) => r.daemonListeningMs)),
      windowShownMs: median(runs.map((r) => r.windowShownMs)),
      homePaintedMs: median(runs.map((r) => r.homePaintedMs)),
      homeRespondsMs: median(runs.map((r) => r.homeRespondsMs)),
    };
  },

  async idle(ctx) {
    const session = ctx.env.sessions[Math.floor(ctx.env.sessions.length / 2)];
    writeWorkspace(ctx.env, [{ cwd: ctx.env.project, sessionPath: session?.path }]);
    const { app, sampler } = await launchSampled(ctx.env, ctx.runDir, "idle", ctx.options);
    try {
      await app.focus();
      await sampler.measure("settle", secs(45, 10));
      await app.refresh();
      const windows = await app.windows();
      const focused = await sampler.measure("focused", secs(300, 20));
      focused.focusHeld = await app.hasFocus();
      const focusedTimers = ctx.options.traceTimers ? await timerSnapshot(app) : null;
      spawnSync("osascript", ["-e", 'tell application "Finder" to activate']);
      await sleep(2000);
      if (ctx.options.traceTimers) await timerReset(app);
      const unfocused = await sampler.measure("unfocused", secs(300, 20));
      const unfocusedTimers = ctx.options.traceTimers ? await timerSnapshot(app) : null;
      await app.ctl("app_hide");
      await sleep(2000);
      if (ctx.options.traceTimers) await timerReset(app);
      const hidden = await sampler.measure("hidden", secs(300, 20));
      const hiddenTimers = ctx.options.traceTimers ? await timerSnapshot(app) : null;
      await app.ctl("app_show");
      await app.focus();
      await sleep(1500);
      const end = await checkpoint(app, sampler, "idle-end", 5);
      return {
        windows,
        focused,
        unfocused,
        hidden,
        end,
        timers: ctx.options.traceTimers
          ? { focused: focusedTimers, unfocused: unfocusedTimers, hidden: hiddenTimers }
          : undefined,
        focusedCpu: focused.cpu,
        focusedWakeups: focused.wake,
        unfocusedCpu: unfocused.cpu,
        unfocusedWakeups: unfocused.wake,
        hiddenCpu: hidden.cpu,
        hiddenWakeups: hidden.wake,
        treeMemMb: focused.memMb,
        daemonMemMb: focused.roles.daemon?.memMb ?? null,
      };
    } finally {
      sampler.stop();
      await app.quit();
    }
  },

  async windows(ctx) {
    writeWorkspace(ctx.env, []);
    const { app, sampler } = await launchSampled(ctx.env, ctx.runDir, "windows", ctx.options);
    try {
      await app.until("main", HOME_READY);
      await sampler.measure("settle", secs(20, 8));
      const steps = [];
      const measureAt = async (count) => {
        await sampler.measure(`settle-${count}`, secs(15, 6));
        const point = await checkpoint(app, sampler, `windows-${count}`, QUICK ? 5 : 15);
        steps.push({ windows: count, ...point });
        log("windows", count, `${point.memMb} MB`, `${point.procs} procs`, `${point.cpu}% cpu`);
      };
      await measureAt(1);
      for (const target of [2, 4, 8]) {
        let labels = (await app.windows()).map((w) => w.label);
        while (labels.length < target) {
          await app.eval("main", invoke("new_window"));
          const deadline = Date.now() + 20_000;
          const had = labels.length;
          while (labels.length === had && Date.now() < deadline) {
            await sleep(100);
            labels = (await app.windows()).map((w) => w.label);
          }
          const fresh = labels.at(-1);
          await waitVisible(app, fresh).catch(() => {});
        }
        for (const label of labels) await app.until(label, HOME_READY).catch(() => {});
        await measureAt(target);
      }
      for (const win of await app.windows()) {
        if (win.label !== "main") await app.ctl("close", { label: win.label });
      }
      await sampler.measure("settle-closed", secs(30, 10));
      const back = await checkpoint(app, sampler, "windows-back-to-1", QUICK ? 5 : 15);
      const one = steps[0];
      const eight = steps.at(-1);
      return {
        steps,
        back,
        perExtraWindowMb: round((eight.memMb - one.memMb) / (eight.windows - 1), 1),
        backToOneDeltaMb: round(back.memMb - one.memMb, 1),
        backToOneProcDelta: back.procs - one.procs,
      };
    } finally {
      sampler.stop();
      await app.quit();
    }
  },

  async worker(ctx) {
    const runs = [];
    for (let i = 0; i < (QUICK ? 2 : 5); i++) {
      let release;
      const held = new Promise((resolve) => (release = resolve));
      let firstAt = 0;
      ctx.model.hold = async () => {
        if (!firstAt) firstAt = Date.now();
        await held;
      };
      const t0 = Date.now();
      const child = spawn(
        nodeBin(),
        [
          SIDECAR,
          "--json",
          "--provider",
          MODEL_PROVIDER,
          "--model",
          MODEL_ID,
          "--max-turns",
          "1",
          "say ok",
        ],
        { cwd: ctx.env.project, env: { ...process.env, HOME: ctx.env.home }, stdio: "ignore" },
      );
      const exited = new Promise((resolve) => child.on("exit", resolve));
      const deadline = Date.now() + 30_000;
      while (!firstAt && Date.now() < deadline) await sleep(5);
      let memMb = null;
      let rssMb = null;
      if (firstAt) {
        const top = spawnSync("top", ["-l", "1", "-stats", "pid,mem", "-pid", String(child.pid)], {
          encoding: "utf8",
        });
        const row = top.stdout.split("\n").find((l) => l.startsWith(String(child.pid)));
        memMb = row ? round(parseMem(row.trim().split(/\s+/)[1]) / MB, 1) : null;
        const rss = processTable().find((r) => r.pid === child.pid)?.rss;
        rssMb = rss ? round(rss / MB, 1) : null;
      }
      ctx.model.hold = null;
      release();
      await Promise.race([exited, sleep(15_000)]);
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      runs.push({ startMs: firstAt ? firstAt - t0 : null, memMb, rssMb });
      log("worker", JSON.stringify(runs.at(-1)));
    }
    return {
      runs,
      startMs: median(runs.map((r) => r.startMs)),
      memMb: median(runs.map((r) => r.memMb)),
      rssMb: median(runs.map((r) => r.rssMb)),
    };
  },

  async cycles(ctx) {
    const session = ctx.env.sessions[Math.floor(ctx.env.sessions.length / 2)];
    writeWorkspace(ctx.env, [{ cwd: ctx.env.project, sessionPath: session?.path }]);
    const { app, sampler } = await launchSampled(ctx.env, ctx.runDir, "cycles", ctx.options);
    try {
      await app.focus();
      await app.until("main", HYDRATED, 60_000);
      await sampler.measure("settle", secs(30, 10));
      const points = [await checkpoint(app, sampler, "cycles-base")];
      const group = async (name, count, once) => {
        const started = Date.now();
        for (let i = 0; i < count; i++) await once(i);
        await sampler.measure(`settle-${name}`, secs(20, 8));
        const point = await checkpoint(app, sampler, `cycles-${name}`);
        points.push({ ...point, count, tookSec: Math.round((Date.now() - started) / 1000) });
        log(
          "cycles",
          name,
          `${point.memMb} MB`,
          `heap ${point.daemonHeapMb} MB`,
          `${point.procs} procs`,
        );
      };
      await group("sessions", QUICK ? 6 : 50, (i) => app.eval("main", SWITCH_SESSION(i), 40_000));
      await group("windows", QUICK ? 3 : 20, () => windowCycle(app));
      await group("preview", QUICK ? 2 : 10, () =>
        app.eval("main", PREVIEW_CYCLE(`http://127.0.0.1:${ctx.model.port}/`), 60_000),
      );
      await group("featureMap", QUICK ? 2 : 10, () => app.eval("main", FEATURE_MAP_CYCLE, 60_000));
      const delta = (i, key) =>
        points[i]?.[key] === null || points[i - 1]?.[key] === null
          ? null
          : round(points[i][key] - points[i - 1][key], 1);
      const base = points[0];
      const last = points.at(-1);
      return {
        points,
        sessionsTreeDeltaMb: delta(1, "memMb"),
        sessionsHeapDeltaMb: delta(1, "daemonHeapMb"),
        windowsTreeDeltaMb: delta(2, "memMb"),
        previewTreeDeltaMb: delta(3, "memMb"),
        featureMapTreeDeltaMb: delta(4, "memMb"),
        procDelta: last.procs - base.procs,
        handleDelta: last.daemonHandles === null ? null : last.daemonHandles - base.daemonHandles,
      };
    } finally {
      sampler.stop();
      await app.quit();
    }
  },

  async bgtasks(ctx) {
    const WAIT = secs(15, 15);
    /** Launch into the project and have the agent start 5 background commands. */
    const start = async (tag) => {
      writeWorkspace(ctx.env, [{ cwd: ctx.env.project }]);
      const app = await launchApp(ctx.env, ctx.runDir);
      await waitVisible(app, "main");
      await app
        .until("main", IN_SESSION, 30_000)
        .catch(() => log("bgtasks: window stayed on Home"));
      try {
        await prompt(app, "main", ctx.model, `BENCH bg 5 ${tag}`);
      } catch (error) {
        await app.quit();
        throw error;
      }
      await app.refresh();
      const commands = benchCommands(tag);
      const mine = new Set(commands.map((row) => row.pid));
      const tree = [...app.tracked].filter(([pid]) => !mine.has(pid));
      log(
        "bgtasks",
        tag,
        `started ${commands.filter((r) => r.command.includes("gg-bench-bg-")).length} commands`,
      );
      return {
        app,
        tree,
        started: commands.filter((r) => r.command.includes("gg-bench-bg-")).length,
      };
    };
    const count = (tag) =>
      benchCommands(tag).filter((r) => r.command.includes("gg-bench-bg-")).length;
    const leftOf = (tree) =>
      tree.filter(([pid]) => alive(pid)).map(([pid, role]) => ({ pid, role }));
    const relaunchCount = async (tag) => {
      writeWorkspace(ctx.env, []);
      const app = await launchApp(ctx.env, ctx.runDir);
      await waitVisible(app, "main");
      await sleep(8000);
      const left = count(tag);
      await app.quit();
      return left;
    };
    const out = {};

    {
      const { app, tree, started } = await start("clean");
      await app.quit();
      await sleep(WAIT);
      out.clean = { started, survivors: count("clean"), tree: leftOf(tree) };
      log("bgtasks clean quit", JSON.stringify(out.clean));
      killExact(benchCommands("clean").map((r) => r.pid));
      killExact(out.clean.tree.map((p) => p.pid));
    }
    {
      const { app, tree, started } = await start("force");
      clearInterval(app.refresher);
      process.kill(app.pid, "SIGKILL");
      await app.exit;
      await sleep(WAIT);
      out.force = { started, survivors: count("force"), tree: leftOf(tree) };
      out.force.survivorsAfterRelaunch = await relaunchCount("force");
      out.force.treeAfterRelaunch = leftOf(tree);
      log("bgtasks force quit", JSON.stringify(out.force));
      killExact(benchCommands("force").map((r) => r.pid));
      killExact(out.force.treeAfterRelaunch.map((p) => p.pid));
    }
    {
      const { app, tree, started } = await start("dkill");
      const daemon = app.daemon();
      const listens = app.daemonListening.length;
      process.kill(daemon.pid, "SIGKILL");
      const deadline = Date.now() + 60_000;
      while (app.daemonListening.length === listens && Date.now() < deadline) await sleep(100);
      const respawned = app.daemonListening.length > listens;
      await sleep(WAIT);
      out.dkill = { started, respawned, survivors: count("dkill") };
      await app.quit();
      await sleep(5000);
      out.dkill.survivorsAfterQuit = count("dkill");
      out.dkill.tree = leftOf(tree);
      out.dkill.survivorsAfterRelaunch = await relaunchCount("dkill");
      log("bgtasks daemon kill", JSON.stringify(out.dkill));
      killExact(benchCommands("dkill").map((r) => r.pid));
      killExact(out.dkill.tree.map((p) => p.pid));
    }
    return {
      ...out,
      cleanQuitSurvivors: out.clean.survivors,
      forceQuitSurvivors: out.force.survivors,
      daemonKillSurvivors: out.dkill.survivors,
      treeSurvivors: Math.max(out.clean.tree.length, out.force.tree.length, out.dkill.tree.length),
    };
  },

  async soak(ctx) {
    const blocks = QUICK ? 3 : 12;
    const blockMs = secs(300, 70);
    const session = ctx.env.sessions[Math.floor(ctx.env.sessions.length / 2)];
    writeWorkspace(ctx.env, [
      { cwd: ctx.env.project, sessionPath: session?.path },
      { cwd: ctx.env.project },
    ]);
    const { app, sampler } = await launchSampled(ctx.env, ctx.runDir, "soak", ctx.options);
    try {
      await app.until("main", HYDRATED, 60_000);
      const other = (await app.windows()).map((w) => w.label).find((l) => l !== "main");
      if (!other) throw new Error("the second window was not restored");
      await app.until(other, IN_SESSION, 30_000).catch(() => {});
      await app.focus();
      await sampler.measure("settle", secs(30, 10));
      const points = [];
      let interrupted = null;
      for (let block = 0; block < blocks; block++) {
        // The windows are on the user's screen for an hour: if they get closed,
        // judge the blocks already recorded instead of measuring nothing.
        if (app.exited) {
          interrupted = `the app exited before block ${block}`;
          log("soak:", interrupted);
          break;
        }
        const started = Date.now();
        const step = async (name, action) => {
          try {
            await action();
          } catch (error) {
            log(`soak block ${block} ${name} failed:`, error.message);
          }
        };
        await step("text run", () => prompt(app, other, ctx.model, "BENCH text 200"));
        await step("tool run", () => prompt(app, other, ctx.model, "BENCH tools 6"));
        await step("session open", () => app.eval("main", SWITCH_SESSION(block * 2), 40_000));
        await step("session open", () => app.eval("main", SWITCH_SESSION(block * 2 + 1), 40_000));
        await step("window", () => windowCycle(app));
        await step("feature map", () => app.eval("main", FEATURE_MAP_CYCLE, 60_000));
        await app.focus();
        const idleMs = secs(60, 15);
        await sleep(Math.max(0, blockMs - (Date.now() - started) - idleMs - 2000));
        await app.focus();
        await app.refresh();
        const stats = await app.daemonStats(true);
        const idle = await sampler.measure(`idle-${block}`, idleMs);
        if (app.exited || !idle.procs) continue;
        points.push({
          block,
          atMin: round((Date.now() - app.t0) / 60_000, 1),
          memMb: idle.memMb,
          cpu: idle.cpu,
          wake: idle.wake,
          procs: idle.procs,
          roles: idle.roles,
          daemonHeapMb: stats ? round(stats.heapUsed / MB, 1) : null,
          daemonHandles: stats?.handles ?? null,
        });
        log("soak", JSON.stringify({ ...points.at(-1), roles: undefined }));
      }
      // The first blocks warm caches; growth is judged on the rest.
      const steady = points.slice(Math.min(2, points.length - 2));
      const hours = steady.map((p) => p.atMin / 60);
      const heap = steady.filter((p) => p.daemonHeapMb !== null);
      return {
        points,
        interrupted,
        minutes: points.at(-1)?.atMin ?? 0,
        treeSlopeMbPerHour: round(
          slope(
            hours,
            steady.map((p) => p.memMb),
          ),
          1,
        ),
        daemonHeapSlopeMbPerHour: round(
          slope(
            heap.map((p) => p.atMin / 60),
            heap.map((p) => p.daemonHeapMb),
          ),
          1,
        ),
        idleCpu: round(avg(steady.map((p) => p.cpu)), 2),
        procDelta: points.at(-1).procs - points[0].procs,
      };
    } finally {
      sampler.stop();
      await app.quit();
    }
  },
};

// ── Profiling (step 2 of the plan: find the cost) ──────────────────────────

/** Where an idle app spends its time: page timers, daemon CPU, shell stacks, daemon memory. */
scenarios.profile = async (ctx) => {
  const options = { traceTimers: true };
  const out = {};
  const states = async (app, sampler, prefix, ms, during = {}) => {
    const result = {};
    for (const state of ["focused", "unfocused", "hidden"]) {
      if (state === "focused") await app.focus();
      if (state === "unfocused")
        spawnSync("osascript", ["-e", 'tell application "Finder" to activate']);
      if (state === "hidden") await app.ctl("app_hide");
      await sleep(2500);
      await timerReset(app);
      await during[state]?.start?.();
      const window = await sampler.measure(`${prefix}-${state}`, ms);
      const focusHeld = await app.hasFocus();
      await during[state]?.stop?.();
      result[state] = { ...window, focusHeld, timers: await timerSnapshot(app) };
      log(
        "profile",
        prefix,
        state,
        `${window.cpu}% cpu`,
        `${window.wake} wakeups/s`,
        `focus=${focusHeld}`,
      );
    }
    await app.ctl("app_show");
    await app.focus();
    return result;
  };

  {
    writeWorkspace(ctx.env, []);
    const { app, sampler } = await launchSampled(ctx.env, ctx.runDir, "profile-home", options);
    try {
      await app.until("main", HOME_READY);
      await sampler.measure("settle", secs(15, 8));
      out.home = await states(app, sampler, "home", secs(30, 10));
      out.homeDaemon = await app.daemonStats(true);
    } finally {
      sampler.stop();
      await app.quit();
    }
  }
  {
    const session = ctx.env.sessions[Math.floor(ctx.env.sessions.length / 2)];
    writeWorkspace(ctx.env, [{ cwd: ctx.env.project, sessionPath: session?.path }]);
    const { app, sampler } = await launchSampled(ctx.env, ctx.runDir, "profile-session", options);
    try {
      await app.until("main", HYDRATED, 60_000);
      // Daemon memory is ~170 MB higher for the first minutes after a session
      // opens: capture it then, and again once it has settled.
      const memoryAt = async (when) => {
        const daemon = app.daemon();
        out[`daemonStats-${when}`] = await app.daemonStats(false);
        for (const tool of ["vmmap", "footprint"]) {
          const argv = tool === "vmmap" ? ["--summary", String(daemon.pid)] : [String(daemon.pid)];
          const r = spawnSync(tool, argv, { encoding: "utf8", maxBuffer: 64 * MB });
          fs.writeFileSync(
            path.join(ctx.runDir, `daemon-${tool}-${when}.txt`),
            r.stdout || r.stderr || "",
          );
        }
      };
      await sleep(10_000);
      await memoryAt("early");
      await sampler.measure("settle", secs(20, 5));
      const ms = secs(60, 15);
      const cpuFile = (state) => path.join(ctx.runDir, `daemon-${state}.cpuprofile`);
      const profiled = (state) => ({
        start: async () => {
          await app.daemonCmd("cpu-profile-start");
          if (state === "focused") {
            spawn(
              "sample",
              [
                String(app.pid),
                String(Math.round(ms / 1000) - 2),
                "-file",
                path.join(ctx.runDir, "shell-sample.txt"),
              ],
              { stdio: "ignore" },
            );
          }
        },
        stop: () => app.daemonCmd("cpu-profile-stop", { file: cpuFile(state) }),
      });
      out.session = await states(app, sampler, "session", ms, {
        focused: profiled("focused"),
        unfocused: profiled("unfocused"),
      });
      await memoryAt("late");
      out.sessionDaemon = await app.daemonStats(true);
      if (!flag("no-heap")) {
        await app.daemonCmd(
          "heap-snapshot",
          { file: path.join(ctx.runDir, "daemon-idle.heapsnapshot") },
          120_000,
        );
      }
      // The same window after agent runs have finished, and with the map open.
      await prompt(app, "main", ctx.model, "BENCH text 200");
      await prompt(app, "main", ctx.model, "BENCH tools 6");
      await sleep(5000);
      out.afterRun = await states(app, sampler, "after-run", secs(30, 10));
      await app.eval(
        "main",
        `document.querySelector("button.map-key").click(); ${wait(3000)} return true;`,
      );
      out.mapOpen = await states(app, sampler, "map-open", secs(30, 10));
    } finally {
      sampler.stop();
      await app.quit();
    }
  }
  {
    // Home again, now that this HOME has history (sessions, runs, trophies).
    writeWorkspace(ctx.env, []);
    const { app, sampler } = await launchSampled(ctx.env, ctx.runDir, "profile-home-used", options);
    try {
      await app.until("main", HOME_READY);
      await sampler.measure("settle", secs(15, 8));
      out.homeUsed = await states(app, sampler, "home-used", secs(30, 10));
    } finally {
      sampler.stop();
      await app.quit();
    }
  }
  return out;
};

/** Top self-time functions of a .cpuprofile, idle excluded. */
function analyzeCpu(file) {
  const profile = JSON.parse(fs.readFileSync(file, "utf8"));
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map();
  let total = 0;
  profile.samples.forEach((id, i) => {
    const dt = profile.timeDeltas[i] ?? 0;
    total += dt;
    self.set(id, (self.get(id) ?? 0) + dt);
  });
  const parent = new Map();
  for (const node of profile.nodes) for (const kid of node.children ?? []) parent.set(kid, node.id);
  const name = (node) => {
    const f = node.callFrame;
    const where = f.url ? `${path.basename(f.url)}:${f.lineNumber + 1}` : "";
    return `${f.functionName || "(anonymous)"} ${where}`.trim();
  };
  const rows = new Map();
  let busy = 0;
  for (const [id, us] of self) {
    const node = byId.get(id);
    const label = name(node);
    if (/^\((idle|program)\)/.test(label)) continue;
    busy += us;
    // Attribute to the nearest named caller chain: self, parent, grandparent.
    const chain = [label];
    for (let p = parent.get(id), n = 0; p && n < 3; p = parent.get(p), n++)
      chain.push(name(byId.get(p)));
    const key = chain.join(" < ");
    rows.set(key, (rows.get(key) ?? 0) + us);
  }
  console.log(
    `total ${(total / 1e6).toFixed(1)} s, busy ${(busy / 1000).toFixed(0)} ms (${((busy / total) * 100).toFixed(2)}%)`,
  );
  for (const [key, us] of [...rows]
    .sort((a, b) => b[1] - a[1])
    .slice(0, Number(opt("top", "30")))) {
    console.log(`${(us / 1000).toFixed(1).padStart(8)} ms  ${key}`);
  }
}

/** The busiest timer sites of a profile run, per state. */
function analyzeTimers(label) {
  const { results } = JSON.parse(
    fs.readFileSync(path.join(OUT_ROOT, label, "summary.json"), "utf8"),
  );
  for (const view of ["home", "session", "afterRun", "mapOpen", "homeUsed"]) {
    for (const [state, data] of Object.entries(results.profile?.[view] ?? {})) {
      const key = state === "focused" ? "visible" : state;
      console.log(
        `\n== ${view} / ${state}: ${data.cpu}% cpu, ${data.wake} wakeups/s over ${data.seconds}s ==`,
      );
      for (const [window, snap] of Object.entries(data.timers ?? {})) {
        if (!snap) continue;
        const fires = (e) => e.visible + e.hidden + e.unfocused;
        const rows = snap.sites.filter((e) => fires(e) > 0).sort((a, b) => fires(b) - fires(a));
        console.log(`  [${window}] running CSS/Web animations: ${snap.animations}`);
        for (const a of snap.running ?? []) {
          console.log(
            `      anim ${a.what} ×${a.count} ${a.duration}ms iter=${a.iterations} props=${a.props.join(",")} onscreen=${a.visible} parent=${a.parent}`,
          );
        }
        for (const e of rows.slice(0, Number(opt("top", "14")))) {
          console.log(
            `  ${String(fires(e)).padStart(6)} fires (${(fires(e) / data.seconds).toFixed(1)}/s, in-state ${e[key]})  ${e.kind}${e.delay !== null ? `(${e.delay})` : ""}  live=${e.live}\n           src: ${e.src.replace(/\s+/g, " ").slice(0, 110)}\n           at:  ${e.site.replace(/tauri:\/\/localhost\/assets\//g, "").slice(0, 200)}`,
          );
        }
        const invokes = Object.entries(snap.invokes)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 12);
        console.log(`  invokes: ${invokes.map(([k, n]) => `${k}=${n}`).join(", ") || "none"}`);
      }
    }
  }
}

const ORDER = ["launch", "idle", "windows", "cycles", "bgtasks", "worker", "soak"];

// ── Timer tracing (--trace-timers) ────────────────────────────────────────

/** Every running animation in the page: what it is on and what it changes. */
const ANIMATIONS = `
  const name = (el) => !el ? "?" : (el.tagName || "").toLowerCase() + (typeof el.className === "string" && el.className ? "." + el.className.trim().split(/\\s+/).slice(0, 3).join(".") : "");
  const rows = new Map();
  for (const a of document.getAnimations()) {
    if (a.playState !== "running") continue;
    const effect = a.effect;
    const target = effect?.target;
    const timing = effect?.getTiming?.() ?? {};
    const props = [...new Set((effect?.getKeyframes?.() ?? []).flatMap((k) => Object.keys(k)))].filter((k) => !["offset", "easing", "composite", "computedOffset"].includes(k));
    const rect = target?.getBoundingClientRect?.();
    const key = [a.animationName || a.transitionProperty || a.constructor.name, name(target), effect?.pseudoElement ?? ""].join(" on ");
    const row = rows.get(key) ?? { what: key, count: 0, duration: timing.duration, iterations: String(timing.iterations), props, visible: false, parent: name(target?.parentElement) };
    row.count++;
    row.visible ||= Boolean(rect && rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight);
    rows.set(key, row);
  }
  return [...rows.values()];`;

async function timerSnapshot(app) {
  const out = {};
  for (const win of await app.windows()) {
    const snap = await app
      .eval(win.label, "return window.__ggBench ? window.__ggBench.snapshot() : null;")
      .catch(() => null);
    const running = await app.eval(win.label, ANIMATIONS).catch(() => []);
    out[win.label] = {
      ...(snap ?? { sites: [], invokes: {}, animations: running.length }),
      running,
    };
  }
  return out;
}
async function timerReset(app) {
  for (const win of await app.windows()) {
    await app.eval(win.label, "window.__ggBench?.reset(); return true;").catch(() => {});
  }
}

// ── Passive sampling of the installed app ─────────────────────────────────

async function passive(seconds) {
  const table = processTable();
  const shell = table.find((row) => row.command === INSTALLED_APP);
  if (!shell) throw new Error("the installed GG Coder is not running");
  const tracked = new Map([[shell.pid, "shell"]]);
  const kids = descendants(table, shell.pid);
  for (const row of kids) tracked.set(row.pid, row.ppid === shell.pid ? "daemon" : "child");
  // WebKit helpers are launchd's children: matched by starting with the app.
  for (const row of table) {
    if (isWebKit(row.command) && Math.abs(row.started - shell.started) <= 5000) {
      tracked.set(row.pid, webKitRole(row.command));
    }
  }
  fs.mkdirSync(OUT_ROOT, { recursive: true });
  const sampler = new Sampler(path.join(OUT_ROOT, "passive.jsonl"), () => tracked);
  const summary = await sampler.measure("passive", seconds * 1000);
  sampler.stop();
  console.log(JSON.stringify({ pid: shell.pid, ...summary }, null, 2));
}

// ── Build ─────────────────────────────────────────────────────────────────

function build() {
  const run = (cmd, argv) => {
    log("$", cmd, argv.join(" "));
    const r = spawnSync(cmd, argv, { cwd: REPO_ROOT, stdio: "inherit" });
    if (r.status !== 0) process.exit(r.status ?? 1);
  };
  run("pnpm", ["build"]);
  run("pnpm", ["--filter", "gg-app", "prebundle"]);
  run("pnpm", [
    "--filter",
    "gg-app",
    "tauri",
    "build",
    "--no-bundle",
    "--features",
    "bench-control",
  ]);
}

// ── Report ────────────────────────────────────────────────────────────────

function verdicts(results) {
  const rows = [];
  for (const [scenario, lines] of Object.entries(PASS)) {
    const result = results[scenario];
    if (!result) continue;
    for (const [key, line] of Object.entries(lines)) {
      const value = result[key];
      rows.push({
        scenario,
        key,
        what: line.what,
        value: value ?? null,
        max: line.max,
        pass: value === null || value === undefined ? null : value <= line.max,
      });
    }
  }
  return rows;
}

function reportTable(rows) {
  const lines = ["| Scenario | Measure | Value | Pass line | |", "|---|---|---:|---:|---|"];
  for (const row of rows) {
    const mark = row.pass === null ? "n/a" : row.pass ? "ok" : "MISS";
    lines.push(`| ${row.scenario} | ${row.what} | ${row.value ?? "-"} | ≤ ${row.max} | ${mark} |`);
  }
  return lines.join("\n");
}

function compare(a, b) {
  const load = (label) =>
    JSON.parse(fs.readFileSync(path.join(OUT_ROOT, label, "summary.json"), "utf8"));
  const before = verdicts(load(a).results);
  const after = verdicts(load(b).results);
  const lines = [
    `| Scenario | Measure | ${a} | ${b} | Change | Pass line | |`,
    "|---|---|---:|---:|---:|---:|---|",
  ];
  for (const row of after) {
    const old = before.find((r) => r.scenario === row.scenario && r.key === row.key);
    const change =
      old?.value && row.value !== null
        ? `${round(((row.value - old.value) / old.value) * 100, 0)}%`
        : "-";
    const mark = row.pass === null ? "n/a" : row.pass ? "ok" : "MISS";
    lines.push(
      `| ${row.scenario} | ${row.what} | ${old?.value ?? "-"} | ${row.value ?? "-"} | ${change} | ≤ ${row.max} | ${mark} |`,
    );
  }
  console.log(lines.join("\n"));
}

// ── Probe: launch and take commands on stdin ──────────────────────────────

async function probe(ctx) {
  const session = ctx.env.sessions[0];
  writeWorkspace(
    ctx.env,
    flag("session") && session ? [{ cwd: ctx.env.project, sessionPath: session.path }] : [],
  );
  const app = await launchApp(ctx.env, ctx.runDir, ctx.options);
  await waitVisible(app, "main");
  await app.refresh();
  const sampler = new Sampler(path.join(ctx.runDir, "samples-probe.jsonl"), () => app.tracked);
  log(
    "probe ready",
    JSON.stringify({ pid: app.pid, home: ctx.env.home, sessions: ctx.env.sessions.length }),
  );
  for await (const line of readline.createInterface({ input: process.stdin })) {
    const [cmd, ...rest] = line.trim().split(" ");
    try {
      if (cmd === "quit") break;
      else if (cmd === "windows") console.log(JSON.stringify(await app.windows()));
      else if (cmd === "measure") {
        await app.refresh();
        const m = await sampler.measure("probe", Number(rest[0] ?? 15) * 1000);
        const roles = Object.fromEntries(Object.entries(m.roles).map(([k, v]) => [k, v.cpu]));
        console.log(JSON.stringify({ cpu: m.cpu, wake: m.wake, memMb: m.memMb, roles }));
      } else if (cmd === "stats") console.log(JSON.stringify(await app.daemonStats(true)));
      else if (cmd === "tracked") console.log(JSON.stringify([...(await app.refresh())]));
      else if (cmd === "eval")
        console.log(JSON.stringify(await app.eval(rest[0], rest.slice(1).join(" "))));
      else if (cmd === "ctl")
        console.log(JSON.stringify(await app.ctl(rest[0], rest[1] ? { label: rest[1] } : {})));
      else if (cmd === "prompt") {
        await prompt(app, rest[0], ctx.model, rest.slice(1).join(" "));
        console.log(
          "run ended",
          JSON.stringify([...ctx.model.bgPids].map(([k, v]) => [k, [...v]])),
        );
      } else
        console.log(
          "commands: windows | stats | tracked | eval <label> <js> | ctl <op> [label] | prompt <label> <text> | quit",
        );
    } catch (error) {
      console.log("error:", error.message);
    }
    console.log("PROBE_DONE");
  }
  sampler.stop();
  await app.quit();
}

// ── Main ──────────────────────────────────────────────────────────────────

async function main() {
  if (process.platform !== "darwin") throw new Error("bench-resources runs on macOS only");
  if (flag("build")) return build();
  if (flag("compare")) {
    const i = args.indexOf("--compare");
    return compare(args[i + 1], args[i + 2]);
  }
  if (flag("passive")) return passive(Number(opt("passive", "60")));
  if (flag("analyze-cpu")) return analyzeCpu(opt("analyze-cpu"));
  if (flag("analyze-timers")) return analyzeTimers(opt("analyze-timers"));
  if (!fs.existsSync(APP_BIN))
    throw new Error(`no bench app at ${APP_BIN}; run with --build first`);

  const label = opt("label", "run");
  const runDir = path.join(OUT_ROOT, label);
  fs.mkdirSync(runDir, { recursive: true });
  const wanted = (opt("scenario", ORDER.join(",")) ?? "").split(",").filter(Boolean);
  const model = await startModel();
  const env = buildHome(model);
  const ctx = { env, model, runDir, options: { traceTimers: flag("trace-timers") } };
  const front = frontmostPid();
  const summaryFile = path.join(runDir, "summary.json");
  const summary =
    fs.existsSync(summaryFile) && flag("resume")
      ? JSON.parse(fs.readFileSync(summaryFile, "utf8"))
      : { label, startedAt: new Date().toISOString(), quick: QUICK, pass: PASS, results: {} };
  log("home", env.home, `sessions=${env.sessions.length}`);
  try {
    if (flag("probe")) return await probe(ctx);
    for (const name of wanted) {
      const scenario = scenarios[name];
      if (!scenario) throw new Error(`unknown scenario ${name}`);
      log(`── ${name} ──`);
      fs.rmSync(WEB_DATA, { recursive: true, force: true });
      const started = Date.now();
      try {
        summary.results[name] = await scenario(ctx);
      } catch (error) {
        summary.results[name] = { error: String(error?.stack ?? error) };
        log(`${name} failed:`, error?.message ?? error);
      }
      summary.results[name].tookSec = Math.round((Date.now() - started) / 1000);
      fs.writeFileSync(summaryFile, JSON.stringify(summary, null, 2));
    }
    const rows = verdicts(summary.results);
    fs.writeFileSync(path.join(runDir, "report.md"), reportTable(rows) + "\n");
    console.log(reportTable(rows));
  } finally {
    model.close();
    activatePid(front);
    // Anything of ours still alive is a finding already counted; stop it by pid.
    for (const app of launched) {
      clearInterval(app.refresher);
      const daemons = fs.existsSync(app.ctlDir)
        ? fs.readdirSync(app.ctlDir).flatMap((n) => (/^daemon-(\d+)\.json$/.exec(n) ?? []).slice(1))
        : [];
      if (!app.exited) killExact([app.pid]);
      killExact(daemons.map(Number).filter((pid) => alive(pid) && ownDaemon(pid)));
    }
    for (const row of processTable()) {
      if (row.command.includes(env.home) || /gg-bench-bg-/.test(row.command)) {
        if (row.pid !== process.pid) {
          try {
            process.kill(row.pid, "SIGKILL");
          } catch {}
        }
      }
    }
    fs.rmSync(env.home, { recursive: true, force: true, maxRetries: 3 });
    fs.rmSync(WEB_DATA, { recursive: true, force: true });
    if (fs.readdirSync(HOME_PARENT).length === 0) fs.rmdirSync(HOME_PARENT);
    log("BENCH_DONE", label);
  }
}

main().then(
  () => process.exit(process.exitCode ?? 0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
