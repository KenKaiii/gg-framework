#!/usr/bin/env node
// bench-session-open: how long opening a saved session takes in the sidecar,
// per mode (code, chat, motion, goal) and size. It runs the built
// dist/app-sidecar.js against a temp HOME holding copies of the ~/.gg files a
// session open reads, so the real sessions are never written.
//
//   node packages/ggcoder/scripts/bench-session-open.mjs --pick           # choose targets.json
//   node packages/ggcoder/scripts/bench-session-open.mjs --label before --client=sequential
//   node packages/ggcoder/scripts/bench-session-open.mjs --label after --client=parallel
//   node packages/ggcoder/scripts/bench-session-open.mjs --compare before after
//   node packages/ggcoder/scripts/bench-session-open.mjs --label prof --cpu-prof [--mode code]
//   node packages/ggcoder/scripts/bench-session-open.mjs --analyze <file.cpuprofile>
//
// Each target gets a fresh daemon: round 1 is a cold open, rounds 2..N warm.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
function opt(name, fallback) {
  const eq = args.find((a) => a.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
}

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const SIDECAR = path.join(REPO_ROOT, "packages/ggcoder/dist/app-sidecar.js");
const OUT_DIR = path.join(REPO_ROOT, ".gg/bench/session-open");
const TARGETS_FILE = path.resolve(OUT_DIR, opt("targets", "targets.json"));
const REAL_GG = path.join(os.homedir(), ".gg");
const MODES = ["code", "chat", "motion", "goal"];
const TIERS = ["smallest", "p25", "median", "p75", "largest"];

// ── Target picking ────────────────────────────────────────────────────────

/** The session file's text: follows an archived file's redirect stub to its .gz. */
function readSessionText(file, { headOnly = false } = {}) {
  try {
    const raw = fs.readFileSync(file);
    const first = raw.subarray(0, 300).toString("utf8").split("\n")[0];
    const stub = first.startsWith('{"type":"gg_session_redirect"') ? JSON.parse(first) : null;
    if (!stub) return headOnly ? raw.subarray(0, 8192).toString("utf8") : raw.toString("utf8");
    const gz = fs.readFileSync(path.join(path.dirname(file), stub.target));
    return zlib.gunzipSync(gz).toString("utf8");
  } catch {
    return null;
  }
}

function readHeader(file) {
  try {
    const line = readSessionText(file, { headOnly: true })?.split("\n")[0];
    const header = line ? JSON.parse(line) : null;
    return header?.type === "session" ? header : null;
  } catch {
    return null;
  }
}

function dirBytes(dir) {
  let total = 0;
  for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    total += fs.statSync(path.join(dir, name), { throwIfNoEntry: false })?.size ?? 0;
  }
  return total;
}

function jsonlFiles(dir) {
  const out = [];
  for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    const full = path.join(dir, name);
    const st = fs.statSync(full, { throwIfNoEntry: false });
    if (st?.isDirectory() && !name.endsWith(".assets")) out.push(...jsonlFiles(full));
    else if (st?.isFile() && name.endsWith(".jsonl")) out.push({ file: full, st });
  }
  return out;
}

const TMP_PREFIXES = [os.tmpdir(), "/tmp", "/private/var/folders", "/var/folders"];
const goalsRoot = path.join(REAL_GG, "goals");
const worktreesRoot = path.join(REAL_GG, "worktrees");

function candidates() {
  const recentCutoff = Date.now() - 90 * 24 * 3600 * 1000;
  const all = [];
  const add = (mode, chatAgent, { file, st }) => {
    if (st.mtimeMs < recentCutoff) return;
    const header = readHeader(file);
    if (!header?.cwd || !fs.existsSync(header.cwd)) return;
    if (TMP_PREFIXES.some((p) => header.cwd.startsWith(p))) return;
    // Logical size: the unpacked transcript plus its externalized images.
    const text = readSessionText(file);
    if (!text || text.split("\n").filter(Boolean).length < 3) return;
    const bytes = Buffer.byteLength(text) + dirBytes(`${file}.assets`);
    all.push({ mode, chatAgent, cwd: header.cwd, sessionPath: file, bytes, mtimeMs: st.mtimeMs });
  };
  for (const f of jsonlFiles(path.join(REAL_GG, "sessions"))) {
    const header = readHeader(f.file);
    if (!header?.cwd) continue;
    if (header.cwd.startsWith(goalsRoot + path.sep)) add("goal", "general", f);
    else if (!header.cwd.startsWith(worktreesRoot)) add("code", "general", f);
  }
  const chatRoot = path.join(REAL_GG, "chat-sessions");
  for (const agent of fs.existsSync(chatRoot) ? fs.readdirSync(chatRoot) : []) {
    for (const f of jsonlFiles(path.join(chatRoot, agent))) add("chat", agent, f);
  }
  for (const f of jsonlFiles(path.join(REAL_GG, "motion-sessions"))) add("motion", "general", f);
  return all;
}

/** Newest file of each conversation only: older generations aren't listed in the app. */
function newestPerConversation(list) {
  const byConversation = new Map();
  for (const c of list) {
    const h = readHeader(c.sessionPath);
    const key = `${path.dirname(c.sessionPath)}\0${h?.conversationId ?? h?.id ?? c.sessionPath}`;
    const prev = byConversation.get(key);
    if (!prev || prev.mtimeMs < c.mtimeMs) byConversation.set(key, c);
  }
  return [...byConversation.values()];
}

/** The sessions with the most saved images: /history's slow case. */
function pickImageTargets() {
  const all = newestPerConversation(candidates()).map((c) => ({
    ...c,
    images: fs.existsSync(`${c.sessionPath}.assets`)
      ? fs.readdirSync(`${c.sessionPath}.assets`).length
      : 0,
  }));
  const targets = all
    .filter((c) => c.images > 0)
    .sort((a, b) => b.images - a.images)
    .slice(0, Number(opt("count", "6")))
    .map((c, i) => ({
      id: `${c.mode}-img${i + 1}`,
      mode: c.mode,
      tier: `${c.images} images`,
      chatAgent: c.chatAgent,
      cwd: c.cwd,
      sessionPath: c.sessionPath,
      bytes: c.bytes,
    }));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(
    TARGETS_FILE,
    JSON.stringify({ pickedAt: new Date().toISOString(), targets }, null, 2),
  );
  console.log(`picked ${targets.length} image targets → ${path.relative(REPO_ROOT, TARGETS_FILE)}`);
  for (const t of targets) console.log(`  ${t.id.padEnd(12)} ${t.tier.padStart(11)}  ${t.cwd}`);
}

function pickTargets() {
  const all = newestPerConversation(candidates());
  const targets = [];
  for (const mode of MODES) {
    const list = all
      .filter((c) => c.mode === mode)
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, 80)
      .sort((a, b) => a.bytes - b.bytes);
    if (list.length === 0) continue;
    const picked = new Set();
    TIERS.forEach((tier, i) => {
      let idx = Math.round((i / (TIERS.length - 1)) * (list.length - 1));
      while (picked.has(idx) && idx < list.length - 1) idx++;
      if (picked.has(idx)) return;
      picked.add(idx);
      const c = list[idx];
      targets.push({
        id: `${mode}-${tier}`,
        mode,
        tier,
        chatAgent: c.chatAgent,
        cwd: c.cwd,
        sessionPath: c.sessionPath,
        bytes: c.bytes,
      });
    });
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(
    TARGETS_FILE,
    JSON.stringify({ pickedAt: new Date().toISOString(), targets }, null, 2),
  );
  console.log(`picked ${targets.length} targets → ${path.relative(REPO_ROOT, TARGETS_FILE)}`);
  for (const t of targets)
    console.log(`  ${t.id.padEnd(16)} ${(t.bytes / 1024).toFixed(0).padStart(7)} KB  ${t.cwd}`);
  return targets;
}

// ── Temp HOME ──────────────────────────────────────────────────────────────

const CLONE = fs.constants.COPYFILE_FICLONE;
function cloneInto(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  // Real file times: session maintenance archives files by age.
  fs.cpSync(src, dest, {
    recursive: true,
    mode: CLONE,
    force: true,
    verbatimSymlinks: true,
    preserveTimestamps: true,
  });
}

/** A temp HOME holding what a session open reads; target paths are mapped into it. */
function buildHome(targets) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "gg-bench-open-"));
  const gg = path.join(home, ".gg");
  fs.mkdirSync(gg, { recursive: true });
  for (const name of fs.readdirSync(REAL_GG)) {
    if (name.endsWith(".json")) cloneInto(path.join(REAL_GG, name), path.join(gg, name));
  }
  for (const dir of ["skills", "agents", "commands"])
    cloneInto(path.join(REAL_GG, dir), path.join(gg, dir));
  // Read-only and huge: link, don't copy.
  if (fs.existsSync(path.join(REAL_GG, "claude-code")))
    fs.symlinkSync(path.join(REAL_GG, "claude-code"), path.join(gg, "claude-code"));
  const mapped = targets.map((t) => {
    // The whole folder: resuming reads the sibling generations of the conversation.
    const relDir = path.relative(REAL_GG, path.dirname(t.sessionPath));
    cloneInto(path.dirname(t.sessionPath), path.join(gg, relDir));
    let cwd = t.cwd;
    if (t.mode === "goal") {
      cwd = path.join(gg, path.relative(REAL_GG, t.cwd));
      cloneInto(t.cwd, cwd);
    }
    return { ...t, cwd, sessionPath: path.join(gg, path.relative(REAL_GG, t.sessionPath)) };
  });
  return { home, targets: mapped };
}

// ── Daemon ────────────────────────────────────────────────────────────────

function startDaemon(home, { cpuProfDir } = {}) {
  const execArgv = cpuProfDir ? ["--cpu-prof", `--cpu-prof-dir=${cpuProfDir}`] : [];
  const child = spawn(process.execPath, [...execArgv, SIDECAR], {
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      GG_APP_PORT: "0",
      GG_APP_CWD: home,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  const exited = new Promise((resolve) => child.on("exit", resolve));
  const ready = new Promise((resolve, reject) => {
    let out = "";
    const timer = setTimeout(() => reject(new Error(`daemon never listened\n${stderr}`)), 60_000);
    child.stdout.on("data", (d) => {
      out += d;
      const m = /GG_APP_LISTENING (\d+) (\S+)/.exec(out);
      if (m) {
        clearTimeout(timer);
        resolve({ port: Number(m[1]), token: m[2] });
      }
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`daemon exited ${code}\n${stderr}`));
    });
  });
  return {
    pid: child.pid,
    ready,
    async stop() {
      child.kill("SIGTERM");
      const done = await Promise.race([exited.then(() => true), sleep(15_000).then(() => false)]);
      if (!done) {
        child.kill("SIGKILL");
        await exited;
      }
    },
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function request(conn, method, url, { body, session } = {}) {
  const headers = { "x-gg-token": conn.token };
  if (session) headers["x-gg-session"] = session;
  if (body) headers["content-type"] = "application/json";
  const res = await fetch(`http://127.0.0.1:${conn.port}${url}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${text.slice(0, 300)}`);
  return text;
}

/** The app's hydrate requests after the session exists (App.tsx hydrate()). */
async function hydrate(conn, session, client) {
  const requests = {};
  const get = async (url) => {
    const t = performance.now();
    const body = await request(conn, "GET", url, { session });
    requests[url.slice(1)] = Number((performance.now() - t).toFixed(1));
    return body;
  };
  // The model list is fired and not awaited, as in the app.
  const models = get("/models").catch(() => "");
  let history;
  if (client === "parallel") {
    [, , , history] = await Promise.all([
      get("/state"),
      get("/commands"),
      get("/tasks"),
      get("/history"),
    ]);
  } else {
    await get("/state");
    await get("/commands");
    await get("/tasks");
    history = await get("/history");
  }
  return { history, models, requests };
}

/**
 * One open, then its hydrate. `switchFrom` (switch mode) is the window's
 * previous session: released as the app releases it, alongside this open
 * (not awaited), and this one is left open for the next switch.
 */
async function openOnce(conn, target, client, switchFrom) {
  const t0 = performance.now();
  if (switchFrom !== undefined) {
    if (switchFrom)
      void request(conn, "DELETE", `/session/${encodeURIComponent(switchFrom)}?detach=1`).catch(
        () => {},
      );
  }
  const created = JSON.parse(
    await request(conn, "POST", "/session", {
      body: {
        mode: target.mode === "goal" ? "code" : target.mode,
        chatAgent: target.chatAgent,
        cwd: target.cwd,
        sessionPath: target.sessionPath,
      },
    }),
  );
  const t1 = performance.now();
  const { history, models, requests } = await hydrate(conn, created.sessionId, client);
  const t2 = performance.now();
  // --feature-map: the open Feature map panel asks for the map once the session is up.
  if (flag("feature-map"))
    void request(conn, "GET", "/feature-map", { session: created.sessionId }).catch(() => {});
  await models;
  if (switchFrom === undefined)
    await request(conn, "DELETE", `/session/${encodeURIComponent(created.sessionId)}`);
  const rows = JSON.parse(history).history.length;
  // --dump: keep each target's first /history body, to diff two builds.
  if (
    flag("dump") &&
    !fs.existsSync(path.join(OUT_DIR, "dump", `${opt("label")}-${target.id}.json`))
  ) {
    fs.mkdirSync(path.join(OUT_DIR, "dump"), { recursive: true });
    fs.writeFileSync(path.join(OUT_DIR, "dump", `${opt("label")}-${target.id}.json`), history);
  }
  return {
    createMs: t1 - t0,
    hydrateMs: t2 - t1,
    totalMs: t2 - t0,
    historyBytes: Buffer.byteLength(history),
    historyRows: rows,
    historyHash: createHash("sha256").update(history).digest("hex").slice(0, 16),
    requests,
    sessionId: created.sessionId,
  };
}

async function run() {
  const label = opt("label");
  if (!label) throw new Error("--label <name> is required");
  const client = opt("client", "parallel");
  const rounds = Number(opt("rounds", "5"));
  const onlyMode = opt("mode");
  if (!fs.existsSync(SIDECAR)) throw new Error(`build first: ${SIDECAR} is missing (pnpm build)`);
  const saved = fs.existsSync(TARGETS_FILE)
    ? JSON.parse(fs.readFileSync(TARGETS_FILE, "utf8")).targets
    : pickTargets();
  const only = opt("only")?.split(",");
  const chosen = saved.filter(
    (t) => (!onlyMode || t.mode === onlyMode) && (!only || only.includes(t.id)),
  );
  const { home, targets } = buildHome(chosen);
  const cpuProfDir = flag("cpu-prof") ? path.join(OUT_DIR, `prof-${label}`) : undefined;
  if (cpuProfDir) fs.mkdirSync(cpuProfDir, { recursive: true });
  const results = [];
  const bootMs = {};
  console.log(`bench ${label}: ${targets.length} targets × ${rounds} rounds, client=${client}`);
  try {
    if (flag("switch")) await runSwitching({ home, targets, rounds, client, results });
    else
      for (const target of targets) {
        const spawnedAt = performance.now();
        const daemon = startDaemon(home, { cpuProfDir });
        try {
          const conn = await daemon.ready;
          if (cpuProfDir) bootMs[daemon.pid] = performance.now() - spawnedAt + 1500;
          // Let boot-time background work (sweeps, feeds) settle off the clock.
          await sleep(1500);
          const samples = [];
          for (let r = 0; r < rounds; r++) {
            samples.push(await openOnce(conn, target, client));
            await sleep(250);
          }
          results.push({
            id: target.id,
            mode: target.mode,
            tier: target.tier,
            bytes: target.bytes,
            samples,
          });
          const s = samples.map((x) => x.totalMs.toFixed(0)).join(" ");
          console.log(
            `  ${target.id.padEnd(16)} rows=${String(samples[0].historyRows).padStart(5)} total ms: ${s}`,
          );
        } catch (err) {
          console.log(
            `  ${target.id.padEnd(16)} FAILED: ${err instanceof Error ? err.message : err}`,
          );
          results.push({
            id: target.id,
            mode: target.mode,
            tier: target.tier,
            bytes: target.bytes,
            error: String(err),
          });
        } finally {
          await daemon.stop();
        }
      }
  } finally {
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 });
  }
  if (cpuProfDir) fs.writeFileSync(path.join(cpuProfDir, "boot.json"), JSON.stringify(bootMs));
  const out = path.join(OUT_DIR, `${label}.json`);
  fs.writeFileSync(
    out,
    JSON.stringify(
      {
        label,
        client,
        rounds,
        switching: flag("switch"),
        node: process.version,
        at: new Date().toISOString(),
        results,
      },
      null,
      2,
    ),
  );
  console.log(`wrote ${path.relative(REPO_ROOT, out)}`);
  printSummary(JSON.parse(fs.readFileSync(out, "utf8")));
}

/**
 * One daemon, switching between the targets as the app's window does (every
 * target, then again): background work one open starts (session maintenance
 * archiving the previous one) lands on the next. Round 1 per target is cold.
 */
async function runSwitching({ home, targets, rounds, client, results }) {
  const daemon = startDaemon(home);
  try {
    const conn = await daemon.ready;
    await sleep(1500);
    const byId = new Map(targets.map((t) => [t.id, []]));
    let open = null;
    for (let r = 0; r < rounds; r++) {
      for (const target of targets) {
        try {
          const sample = await openOnce(conn, target, client, open);
          open = sample.sessionId;
          byId.get(target.id).push(sample);
        } catch (err) {
          console.log(
            `  ${target.id.padEnd(16)} FAILED: ${err instanceof Error ? err.message : err}`,
          );
        }
        await sleep(1000);
      }
    }
    for (const target of targets) {
      const samples = byId.get(target.id);
      results.push({
        id: target.id,
        mode: target.mode,
        tier: target.tier,
        bytes: target.bytes,
        samples,
      });
      console.log(
        `  ${target.id.padEnd(16)} total ms: ${samples.map((x) => x.totalMs.toFixed(0)).join(" ")}`,
      );
    }
  } finally {
    await daemon.stop();
  }
}

// ── Reporting ────────────────────────────────────────────────────────────

function pct(values, p) {
  if (values.length === 0) return NaN;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
}
const median = (v) => pct(v, 50);

function phaseStats(run, mode, phase, which = "all") {
  const vals = [];
  for (const r of run.results) {
    if (r.mode !== mode && mode !== "all") continue;
    if (!r.samples) continue;
    r.samples.forEach((s, i) => {
      if (which === "cold" && i !== 0) return;
      if (which === "warm" && i === 0) return;
      vals.push(s[phase]);
    });
  }
  return { median: median(vals), p95: pct(vals, 95), n: vals.length };
}

function printSummary(run) {
  console.log(`\n${run.label} (client=${run.client})`);
  console.log("mode    phase     median    p95   cold-median");
  for (const mode of [...MODES, "all"]) {
    for (const phase of ["createMs", "hydrateMs", "totalMs"]) {
      const a = phaseStats(run, mode, phase);
      if (!a.n) continue;
      const c = phaseStats(run, mode, phase, "cold");
      console.log(
        `${mode.padEnd(7)} ${phase.replace("Ms", "").padEnd(8)} ${a.median.toFixed(0).padStart(7)} ${a.p95.toFixed(0).padStart(6)} ${c.median.toFixed(0).padStart(10)}`,
      );
    }
  }
}

function change(before, after) {
  if (!Number.isFinite(before) || before === 0) return "    n/a";
  const d = ((before - after) / before) * 100;
  return `${d >= 0 ? "-" : "+"}${Math.abs(d).toFixed(0)}%`.padStart(7);
}

function compare(aLabel, bLabel) {
  const load = (l) => JSON.parse(fs.readFileSync(path.join(OUT_DIR, `${l}.json`), "utf8"));
  const a = load(aLabel);
  const b = load(bLabel);
  console.log(`${aLabel} (client=${a.client}) → ${bLabel} (client=${b.client}); "-" is faster`);
  console.log("mode    phase     stat     before    after   change");
  for (const mode of [...MODES, "all"]) {
    for (const phase of ["createMs", "hydrateMs", "totalMs"]) {
      for (const [stat, which, key] of [
        ["median", "all", "median"],
        ["p95", "all", "p95"],
        ["cold", "cold", "median"],
      ]) {
        const x = phaseStats(a, mode, phase, which);
        const y = phaseStats(b, mode, phase, which);
        if (!x.n || !y.n) continue;
        console.log(
          `${mode.padEnd(7)} ${phase.replace("Ms", "").padEnd(8)} ${stat.padEnd(6)} ${x[key].toFixed(0).padStart(8)} ${y[key].toFixed(0).padStart(8)} ${change(x[key], y[key])}`,
        );
      }
    }
  }
  // Restored transcripts must not change.
  const mismatched = [];
  for (const r of a.results) {
    const other = b.results.find((x) => x.id === r.id);
    const h1 = r.samples?.[0]?.historyHash;
    const h2 = other?.samples?.[0]?.historyHash;
    if (h1 && h2 && h1 !== h2) mismatched.push(r.id);
  }
  console.log(
    mismatched.length === 0
      ? "\n/history output identical for every target"
      : `\n/history output DIFFERS for: ${mismatched.join(", ")}`,
  );
}

// ── CPU profile ranking ───────────────────────────────────────────────────

/** Rank self CPU time during the opens (boot + settle skipped) across a run's profiles. */
function analyze(target) {
  const files = fs.statSync(target).isDirectory()
    ? fs
        .readdirSync(target)
        .filter((f) => f.endsWith(".cpuprofile"))
        .map((f) => path.join(target, f))
    : [target];
  const bootFile = path.join(
    fs.statSync(target).isDirectory() ? target : path.dirname(target),
    "boot.json",
  );
  const boot = fs.existsSync(bootFile) ? JSON.parse(fs.readFileSync(bootFile, "utf8")) : {};
  const byFn = new Map();
  const byFile = new Map();
  let total = 0;
  for (const file of files) {
    const pid = /\.(\d+)\.\d+\.\d+\.cpuprofile$/.exec(file)?.[1];
    const skipUs = (boot[pid] ?? 0) * 1000;
    const prof = JSON.parse(fs.readFileSync(file, "utf8"));
    const byId = new Map(prof.nodes.map((n) => [n.id, n]));
    let t = 0;
    prof.samples.forEach((id, i) => {
      const us = prof.timeDeltas[i] ?? 0;
      t += us;
      if (t < skipUs) return;
      const cf = byId.get(id).callFrame;
      if (["(idle)", "(program)"].includes(cf.functionName)) return;
      total += us;
      const url = cf.url.replace(/^file:\/\//, "");
      const short = url.includes("/node_modules/")
        ? url.split("/node_modules/").pop()
        : path.basename(url);
      const fnKey = `${cf.functionName || "(anonymous)"} ${short}:${cf.lineNumber + 1}`;
      byFn.set(fnKey, (byFn.get(fnKey) ?? 0) + us);
      const fileKey = short || cf.functionName;
      byFile.set(fileKey, (byFile.get(fileKey) ?? 0) + us);
    });
  }
  const top = Number(opt("top", "25"));
  const print = (title, map) => {
    console.log(`\n${title}`);
    for (const [k, us] of [...map].sort((x, y) => y[1] - x[1]).slice(0, top))
      console.log(
        `${(us / 1000).toFixed(1).padStart(8)}ms ${((us / total) * 100).toFixed(1).padStart(5)}%  ${k}`,
      );
  };
  console.log(
    `busy CPU during opens: ${(total / 1000).toFixed(0)}ms over ${files.length} profile(s)`,
  );
  print("by function (self)", byFn);
  print("by file (self)", byFile);
}

if (flag("pick")) (flag("images") ? pickImageTargets : pickTargets)();
else if (flag("compare")) {
  const i = args.indexOf("--compare");
  compare(args[i + 1], args[i + 2]);
} else if (flag("analyze")) analyze(opt("analyze"));
else await run();
