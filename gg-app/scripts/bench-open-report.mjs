#!/usr/bin/env node
// bench-open-report: turns the in-app bench log (src/bench-open.ts) into JSON
// and compares two runs.
//   node gg-app/scripts/bench-open-report.mjs <label>            # app-<label>.log → app-<label>.json
//   node gg-app/scripts/bench-open-report.mjs --compare before after
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OUT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../.gg/bench/session-open",
);
const MODES = ["code", "chat", "motion", "goal", "all"];
const PHASES = ["highlight", "ready", "painted"];

function parse(label) {
  const file = path.join(OUT_DIR, `app-${label}.log`);
  const samples = [];
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line.includes("[bench-open] label=")) continue;
    const kv = Object.fromEntries([...line.matchAll(/(\w+)=(\S+)/g)].map((m) => [m[1], m[2]]));
    if (kv.label !== label) continue;
    const num = (v) => (v === undefined || v === "na" ? null : Number(v));
    samples.push({
      id: kv.id,
      mode: kv.mode,
      round: Number(kv.round),
      highlight: num(kv.highlight),
      ready: num(kv.ready),
      painted: num(kv.painted),
      timeout: kv.timeout === "1",
    });
  }
  const run = { label, samples };
  fs.writeFileSync(path.join(OUT_DIR, `app-${label}.json`), JSON.stringify(run, null, 2));
  return run;
}

function load(label) {
  const json = path.join(OUT_DIR, `app-${label}.json`);
  return fs.existsSync(path.join(OUT_DIR, `app-${label}.log`))
    ? parse(label)
    : JSON.parse(fs.readFileSync(json, "utf8"));
}

function pct(values, p) {
  if (values.length === 0) return NaN;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
}

function stats(run, mode, phase, which = "all") {
  const vals = run.samples
    .filter((s) => (mode === "all" || s.mode === mode) && s[phase] !== null)
    .filter((s) => (which === "cold" ? s.round === 1 : true))
    .map((s) => s[phase]);
  return { median: pct(vals, 50), p95: pct(vals, 95), n: vals.length };
}

function change(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === 0) return "    n/a";
  const d = ((a - b) / a) * 100;
  return `${d >= 0 ? "-" : "+"}${Math.abs(d).toFixed(0)}%`.padStart(7);
}

function summary(run) {
  console.log(
    `${run.label}: ${run.samples.length} opens, ${run.samples.filter((s) => s.timeout).length} timed out`,
  );
  console.log("mode    phase      median    p95  cold");
  for (const mode of MODES)
    for (const phase of PHASES) {
      const a = stats(run, mode, phase);
      if (!a.n) continue;
      const c = stats(run, mode, phase, "cold");
      console.log(
        `${mode.padEnd(7)} ${phase.padEnd(9)} ${a.median.toFixed(0).padStart(7)} ${a.p95.toFixed(0).padStart(6)} ${c.median.toFixed(0).padStart(5)}`,
      );
    }
}

function compare(aLabel, bLabel) {
  const a = load(aLabel);
  const b = load(bLabel);
  console.log(`${aLabel} → ${bLabel} (click → phase, ms); "-" is faster`);
  console.log("mode    phase     stat     before    after   change");
  for (const mode of MODES)
    for (const phase of PHASES)
      for (const [stat, which, key] of [
        ["median", "all", "median"],
        ["p95", "all", "p95"],
        ["cold", "cold", "median"],
      ]) {
        const x = stats(a, mode, phase, which);
        const y = stats(b, mode, phase, which);
        if (!x.n || !y.n) continue;
        console.log(
          `${mode.padEnd(7)} ${phase.padEnd(9)} ${stat.padEnd(6)} ${x[key].toFixed(0).padStart(8)} ${y[key].toFixed(0).padStart(8)} ${change(x[key], y[key])}`,
        );
      }
}

const args = process.argv.slice(2);
if (args[0] === "--compare") compare(args[1], args[2]);
else if (args[0]) summary(parse(args[0]));
else console.log("usage: bench-open-report.mjs <label> | --compare <a> <b>");
