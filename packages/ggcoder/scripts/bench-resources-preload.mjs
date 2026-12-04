// Loaded into the bench app's daemon with NODE_OPTIONS=--import (see
// bench-resources.mjs). It only acts in the daemon process itself: it writes
// the daemon's pid and token to GG_BENCH_DAEMON_DIR, and on SIGUSR2 runs the
// command in <dir>/cmd.json (stats, heap snapshot, CPU profile), writing the
// answer to <dir>/reply-<id>.json. Nothing here ships in the app.
import fs from "node:fs";
import path from "node:path";

const dir = process.env.GG_BENCH_DAEMON_DIR;
const script = path.basename(process.argv[1] ?? "");
const isDaemon =
  Boolean(dir) &&
  /^app-sidecar\.m?js$/.test(script) &&
  !process.argv.includes("--json") &&
  !process.argv.includes("--subagent-worker");

if (isDaemon) {
  const write = (file, value) => {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value));
    fs.renameSync(tmp, file);
  };
  write(path.join(dir, `daemon-${process.pid}.json`), {
    pid: process.pid,
    token: process.env.GG_APP_TOKEN ?? null,
    startedAt: Date.now(),
  });

  const countBy = (names) => {
    const out = {};
    for (const name of names) out[name] = (out[name] ?? 0) + 1;
    return out;
  };

  let profiler = null;
  const session = async () => {
    const inspector = await import("node:inspector/promises");
    const s = new inspector.Session();
    s.connect();
    return s;
  };

  const ops = {
    async stats(cmd) {
      if (cmd.gc && typeof globalThis.gc === "function") {
        globalThis.gc();
        await new Promise((r) => setTimeout(r, 50));
        globalThis.gc();
      }
      const mem = process.memoryUsage();
      const handles = process._getActiveHandles();
      return {
        pid: process.pid,
        uptimeSec: process.uptime(),
        rss: mem.rss,
        heapUsed: mem.heapUsed,
        heapTotal: mem.heapTotal,
        external: mem.external,
        arrayBuffers: mem.arrayBuffers,
        cpu: process.cpuUsage(),
        handles: handles.length,
        handleTypes: countBy(handles.map((h) => h?.constructor?.name ?? "unknown")),
        children: handles.filter((h) => h?.constructor?.name === "ChildProcess").length,
        resources: countBy(process.getActiveResourcesInfo()),
      };
    },
    async "heap-snapshot"(cmd) {
      const v8 = await import("node:v8");
      if (typeof globalThis.gc === "function") globalThis.gc();
      return { file: v8.writeHeapSnapshot(cmd.file) };
    },
    async "cpu-profile-start"() {
      profiler = await session();
      await profiler.post("Profiler.enable");
      await profiler.post("Profiler.setSamplingInterval", { interval: 500 });
      await profiler.post("Profiler.start");
      return { started: true };
    },
    async "cpu-profile-stop"(cmd) {
      if (!profiler) throw new Error("no profile running");
      const { profile } = await profiler.post("Profiler.stop");
      profiler.disconnect();
      profiler = null;
      fs.writeFileSync(cmd.file, JSON.stringify(profile));
      return { file: cmd.file };
    },
  };

  process.on("SIGUSR2", () => {
    let cmd;
    try {
      cmd = JSON.parse(fs.readFileSync(path.join(dir, "cmd.json"), "utf8"));
    } catch {
      return;
    }
    const reply = path.join(dir, `reply-${cmd.id}.json`);
    Promise.resolve()
      .then(() => {
        const op = ops[cmd.op];
        if (!op) throw new Error(`unknown op ${cmd.op}`);
        return op(cmd);
      })
      .then(
        (value) => write(reply, { ok: true, value }),
        (error) => write(reply, { ok: false, error: String(error?.stack ?? error) }),
      );
  });
}
