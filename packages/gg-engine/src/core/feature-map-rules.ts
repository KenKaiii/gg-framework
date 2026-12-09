import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { FeatureMapAction } from "@kenkaiiii/gg-protocol";
import { instructionFileFor } from "./blocked-packages-file.js";
import { action, DONE, plural, type CheckContext } from "./feature-map-checks.js";
import { UNCHARTED } from "./feature-map-scan.js";
import { isTestPath } from "./source-paths.js";

// Project rules: checks that only make sense for one codebase. Each runs only when the project's
// context file (the CLAUDE.md or AGENTS.md GG loads) states the rule, and every finding quotes
// that line, so the map never invents a convention the project doesn't have.

export type ProjectRuleId = "bridge" | "handler" | "windows" | "models" | "log" | "wording";

export interface ProjectRule {
  readonly id: ProjectRuleId;
  /** The context-file line, as written (list marker removed). */
  readonly line: string;
  /** The context file it came from, e.g. CLAUDE.md. */
  readonly file: string;
  /** models: the packages that own model logic. log: the log file. wording: the words to keep off screen. */
  readonly names: readonly string[];
}

const MAX_CONTEXT_BYTES = 256 * 1024;
const MAX_LOG_BYTES = 2 * 1024 * 1024;
const LOG_DAYS = 30;
const DAY_MS = 86_400_000;

const FIND: readonly [ProjectRuleId, RegExp][] = [
  ["bridge", /waitForReady\(\)/],
  ["handler", /generate_handler!/],
  ["windows", /hide_console/],
  ["models", /owns (?:all )?model/i],
  ["log", /\blogs?\b[^`]*`[^`]+\.log`/i],
  [
    "wording",
    /\b(?:jargon|plain words|UI (?:copy|text|wording)|on-?screen (?:text|words|copy))\b[^`]*`/i,
  ],
];

/** The project rules a context file states. */
export function detectProjectRules(text: string, file = "CLAUDE.md"): ProjectRule[] {
  const lines = text.split("\n");
  const rules: ProjectRule[] = [];
  for (const [id, re] of FIND) {
    const raw = lines.find((l) => re.test(l));
    if (!raw) continue;
    const line = raw.replace(/^\s*(?:[-*+]|\d+\.)\s*/, "").trim();
    const ticks = [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? "");
    const names =
      id === "models"
        ? ticks.filter((t) => /^[\w@/.-]+$/.test(t))
        : id === "log"
          ? ticks.filter((t) => t.endsWith(".log")).slice(0, 1)
          : id === "wording"
            ? ticks.filter((t) => /^[\w .-]+$/.test(t))
            : [];
    rules.push({ id, line, file, names });
  }
  return rules;
}

/** The rules in the root context file GG loads; none when it has none. */
export async function readProjectRules(root: string): Promise<ProjectRule[]> {
  try {
    const file = await instructionFileFor(root);
    const stat = await fs.stat(file);
    if (!stat.isFile() || stat.size > MAX_CONTEXT_BYTES) return [];
    return detectProjectRules(await fs.readFile(file, "utf8"), path.basename(file));
  } catch {
    return [];
  }
}

export interface LogGroup {
  readonly component: string;
  /** The message with ids, numbers and paths taken out, so the same problem groups. */
  readonly what: string;
  readonly level: "ERROR" | "WARN";
  readonly count: number;
  /** Newest entry, ms. */
  readonly last: number;
}

/** Group a log's recent ERROR and WARN lines (`[time] … [LEVEL] [component] message`). */
export function groupLogLines(
  text: string,
  now: number,
  since = now - LOG_DAYS * DAY_MS,
): LogGroup[] {
  const groups = new Map<
    string,
    { component: string; what: string; level: "ERROR" | "WARN"; count: number; last: number }
  >();
  for (const line of text.split("\n")) {
    const m = /^\[([^\]]+)\].*?\[(ERROR|WARN)\] \[([\w-]+)\] (.*)$/.exec(line);
    if (!m) continue;
    const at = Date.parse(m[1] ?? "");
    if (!Number.isFinite(at) || at <= since || at > now + DAY_MS) continue;
    // Keep the words, drop ids, numbers and paths, so nothing private reaches the prompt.
    const what =
      (m[4] ?? "")
        .split(/ [\w]+=/)[0]
        ?.replace(/\/[^\s]+/g, "…")
        .replace(/\b[0-9a-f]{6,}\b|\d+/g, "N")
        .slice(0, 80) ?? "";
    const component = m[3] ?? "";
    const level = m[2] === "ERROR" ? "ERROR" : "WARN";
    const key = `${component}|${what}`;
    const g = groups.get(key) ?? { component, what, level, count: 0, last: at };
    g.count++;
    g.last = Math.max(g.last, at);
    if (level === "ERROR") g.level = "ERROR";
    groups.set(key, g);
  }
  return [...groups.values()];
}

/** A cached reader of a log's tail: re-read only when the file grew or changed. */
export function createLogReader(): (logPath: string, now: number) => Promise<LogGroup[]> {
  let cache: { key: string; groups: LogGroup[] } | null = null;
  return async (logPath, now) => {
    const file = logPath.startsWith("~/") ? path.join(os.homedir(), logPath.slice(2)) : logPath;
    try {
      const stat = await fs.lstat(file);
      if (!stat.isFile()) return [];
      const key = `${file}|${stat.mtimeMs}|${stat.size}|${Math.floor(now / DAY_MS)}`;
      if (cache?.key === key) return cache.groups;
      const handle = await fs.open(file, "r");
      try {
        const length = Math.min(stat.size, MAX_LOG_BYTES);
        const buf = Buffer.alloc(length);
        await handle.read(buf, 0, length, stat.size - length);
        const groups = groupLogLines(buf.toString("utf8"), now);
        cache = { key, groups };
        return groups;
      } finally {
        await handle.close();
      }
    } catch {
      return [];
    }
  };
}

const base = (rel: string): string => rel.slice(rel.lastIndexOf("/") + 1);
const stem = (rel: string): string => base(rel).replace(/\.[^.]+$/, "");

/** Every project-rule finding, by owner id, each quoting the rule it follows. */
export function ruleChecks(
  ctx: CheckContext,
  rules: readonly ProjectRule[],
  log: readonly LogGroup[] = [],
): Map<string, FeatureMapAction[]> {
  const out = new Map<string, FeatureMapAction[]>();
  const { model, manifest, assignment } = ctx;
  const ruleOf = new Map(rules.map((r) => [r.id, r]));
  const add = (owner: string | undefined, rule: ProjectRule, a: FeatureMapAction): void => {
    if (!owner) return;
    const quoted: FeatureMapAction = {
      ...a,
      rule: rule.line,
      why: `${a.why} · ${rule.file} rule`,
      ask: `${a.ask}\nThe project's rule, from ${rule.file}: "${rule.line}"`,
    };
    out.set(owner, [...(out.get(owner) ?? []), quoted]);
  };
  const listedBy = (cmd: string): string | undefined =>
    manifest.features.find((f) => f.commands.includes(cmd))?.id;
  const files = [...model.files].filter(([rel]) => !isTestPath(rel));

  const bridge = ruleOf.get("bridge");
  if (bridge) {
    const bridgeFiles = files.filter(([, f]) => f.definesReady);
    const wrapped = new Map<string, { rel: string; name: string; ready: boolean }>();
    for (const [rel, f] of bridgeFiles)
      for (const w of f.wrappers)
        for (const c of w.commands) wrapped.set(c, { rel, name: w.name, ready: w.ready });
    for (const [cmd, w] of wrapped) {
      const owner = listedBy(cmd);
      if (w.ready || !owner) continue;
      add(
        owner,
        bridge,
        action(
          "race",
          cmd,
          90,
          `${w.name}()`,
          `Make ${w.name}() wait until it's ready`,
          "can fail while the app starts",
          `\`${w.name}()\` in \`${w.rel}\` invokes \`${cmd}\` without awaiting \`waitForReady()\`, so a call during startup can fail. Add \`await waitForReady()\` the way the other wrappers do, and add a test if the file has tests for its wrappers. ${DONE}`,
          [w.rel],
        ),
      );
    }
    if (bridgeFiles.length) {
      const bridgeSet = new Set(bridgeFiles.map(([rel]) => rel));
      for (const [rel, f] of files) {
        if (bridgeSet.has(rel) || isTestPath(rel)) continue;
        for (const cmd of f.invokes) {
          const owner = listedBy(cmd);
          if (!owner) continue;
          const via = wrapped.get(cmd);
          add(
            owner,
            bridge,
            action(
              "bypass",
              `${cmd}:${rel}`,
              85,
              cmd,
              `Route ${cmd} through ${via ? `${via.name}()` : "a typed wrapper"}`,
              "called without the typed wrapper",
              `\`${rel}\` calls \`${cmd}\` directly${via ? ` instead of through \`${via.name}()\` in \`${via.rel}\`` : ", and it has no typed wrapper yet"}. Every call should go through a typed wrapper that awaits \`waitForReady()\`. ${via ? "Switch the caller to it" : "Add the wrapper and switch the callers to it"}. ${DONE}`,
              [rel, ...(via ? [via.rel] : [])],
            ),
          );
        }
      }
    }
  }

  const handler = ruleOf.get("handler");
  const registry = files.find(([, f]) => f.rustHandler !== null);
  if (handler && registry) {
    const registered = new Set(registry[1].rustHandler ?? []);
    for (const [rel, f] of files) {
      for (const cmd of f.rustCommands) {
        if (registered.has(cmd)) continue;
        add(
          listedBy(cmd) ?? assignment.owners.get(rel),
          handler,
          action(
            "unwired",
            cmd,
            95,
            cmd,
            `Register ${cmd}`,
            "missing from generate_handler!",
            `\`${cmd}\` in \`${rel}\` is a command the app can't call: it isn't in \`generate_handler!\` in \`${registry[0]}\`. Add it there, or delete the command if nothing calls it. ${DONE}`,
            [rel, registry[0]],
          ),
        );
      }
    }
  }

  const windows = ruleOf.get("windows");
  if (windows) {
    for (const [rel, f] of files) {
      if (!f.rustSpawns.length) continue;
      add(
        assignment.owners.get(rel),
        windows,
        action(
          "windows",
          rel,
          90,
          base(rel),
          `Hide the console window in ${base(rel)}`,
          `${plural(f.rustSpawns.length, "spawn")} ${f.rustSpawns.length === 1 ? "skips" : "skip"} hide_console`,
          `\`${rel}\` spawns child processes without \`hide_console\` (lines ${f.rustSpawns.join(", ")}), which flashes a console window on Windows. Route each through \`hide_console\` like the rest of the code. ${DONE}`,
          [rel],
        ),
      );
    }
  }

  const models = ruleOf.get("models");
  if (models?.names.length) {
    const owners = models.names.map((n) => n.replace(/^@[\w-]+\//, ""));
    const ownedBy = (rel: string): boolean => owners.some((o) => rel.split("/").includes(o));
    for (const [rel, f] of files) {
      if (!f.modelIds.length || ownedBy(rel) || /benchmark/i.test(rel) || isTestPath(rel)) continue;
      const ids = f.modelIds;
      add(
        assignment.owners.get(rel),
        models,
        action(
          "models",
          rel,
          45,
          base(rel),
          `Move model names into ${owners[0]}`,
          `${ids.slice(0, 2).join(", ")}${ids.length > 2 ? ` +${ids.length - 2}` : ""} hard-coded here`,
          `\`${rel}\` hard-codes model IDs (${ids.join(", ")}). ${owners[0]} owns model logic, so move these there and read them from it, or explain why this file needs its own copy. ${DONE}`,
          [rel],
        ),
      );
    }
  }

  const wording = ruleOf.get("wording");
  if (wording?.names.length) {
    const banned = new RegExp(
      `\\b(?:${wording.names.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`,
      "i",
    );
    const byOwner = new Map<string, { rel: string; s: string }[]>();
    for (const [rel, f] of files) {
      const owner = assignment.owners.get(rel);
      if (!owner || !f.ui) continue;
      for (const s of f.ui.shown)
        if (banned.test(s)) byOwner.set(owner, [...(byOwner.get(owner) ?? []), { rel, s }]);
    }
    for (const [owner, hits] of byOwner) {
      const first = hits[0];
      if (!first) continue;
      add(
        owner,
        wording,
        action(
          "voice",
          `rule:${owner}`,
          24,
          `"${first.s.length > 32 ? `${first.s.slice(0, 31)}…` : first.s}"`,
          "Reword for users",
          hits.length > 1
            ? `+${hits.length - 1} more like it`
            : "a word the project keeps off screen",
          `On-screen text that uses words this project keeps off screen:\n${hits
            .slice(0, 12)
            .map((h) => `- \`${h.rel}\`: "${h.s}"`)
            .join("\n")}\nReword each in plain, sentence-case words. ${DONE}`,
          [...new Set(hits.map((h) => h.rel))],
        ),
      );
    }
  }

  const logRule = ruleOf.get("log");
  if (logRule && log.length) {
    // Each feature's log names, its id, or a shared file named after the component.
    const ownerOfComponent = (c: string): string | undefined =>
      manifest.features.find((f) => f.logs.includes(c))?.id ??
      manifest.features.find((f) => f.id === c.toLowerCase())?.id ??
      [...assignment.hubs].find(([, rel]) => stem(rel) === c)?.[0];
    for (const g of [...log].sort((a, b) => b.count - a.count)) {
      const owner = ownerOfComponent(g.component);
      if (!owner || owner === UNCHARTED || (g.level !== "ERROR" && g.count < 3)) continue;
      const id = `errors:${g.component}|${g.what}`;
      // Entries from before the owner's files last changed may already be fixed.
      const paths =
        assignment.hubs.get(owner) !== undefined
          ? [assignment.hubs.get(owner) ?? ""]
          : (assignment.features.get(owner) ?? []);
      const changed = Math.max(0, ...paths.map((rel) => model.files.get(rel)?.mtimeMs ?? 0));
      if (g.last <= Math.max(changed, ctx.evidenceSince(id))) continue;
      if ((out.get(owner) ?? []).filter((a) => a.kind === "errors").length >= 2) continue;
      const day = new Date(g.last).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      });
      add(
        owner,
        logRule,
        action(
          "errors",
          `${g.component}|${g.what}`,
          g.level === "ERROR" ? 88 : 75,
          g.what.length > 34 ? `${g.what.slice(0, 33)}…` : g.what,
          "Find out why this keeps happening",
          `${plural(g.count, "time")} in your log · last on ${day}`,
          `The app's log (${logRule.names[0] ?? "the app log"}) shows this ${g.level === "ERROR" ? "error" : "warning"} ${plural(g.count, "time")} in the last ${LOG_DAYS} days, most recently ${new Date(g.last).toISOString()}: "${g.what}" (from [${g.component}]). Find where it's raised, work out whether it's a real problem or noise, and either fix the cause or lower it to a debug line. ${DONE}`,
          paths.slice(0, 20),
        ),
      );
    }
  }
  return out;
}
