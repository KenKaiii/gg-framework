// Plain words for the chat's tool blocks: "Ran `pnpm test`", "Read 2 files".
import { formatElapsed } from "./activity-format";

export type ToolKind =
  "command" | "read" | "edit" | "write" | "search" | "list" | "web" | "plan" | "other";

/** What a block's rows need to be summed up. */
export interface ToolSummaryRow {
  name: string;
  args: Record<string, unknown>;
  status: "running" | "done";
  isError?: boolean;
}

const KINDS: Record<string, ToolKind> = {
  bash: "command",
  read: "read",
  edit: "edit",
  write: "write",
  grep: "search",
  find: "list",
  ls: "list",
  web_search: "web",
  web_fetch: "web",
  tasks: "plan",
};

/** Tools the chat already shows as their own row (sub-agents, images, questions, plans). */
const OWN_ROW_TOOLS = new Set([
  "subagent",
  "spawn_agent",
  "generate_image",
  "ask_user",
  "enter_plan",
  "exit_plan",
]);

/** False for a tool with its own transcript row: it stays out of tool blocks. */
export function inToolBlock(name: string): boolean {
  return !OWN_ROW_TOOLS.has(name);
}

export function toolKind(name: string): ToolKind {
  return KINDS[name] ?? "other";
}

const VERBS: Record<Exclude<ToolKind, "other">, string> = {
  command: "Ran",
  read: "Read",
  edit: "Edited",
  write: "Wrote",
  search: "Searched",
  list: "Listed",
  web: "Searched the web",
  plan: "Updated the plan",
};

/** The row's leading verb: "Ran", "Edited", "Used browser". */
export function toolVerb(name: string): string {
  const kind = toolKind(name);
  return kind === "other" ? `Used ${name}` : VERBS[kind];
}

const str = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

/** Every file a call touches: one, or several for a multi-file edit. */
export function toolFiles(name: string, args: Record<string, unknown>): string[] {
  const kind = toolKind(name);
  if (kind !== "read" && kind !== "edit" && kind !== "write") return [];
  const own = str(args.file_path) ?? str(args.path);
  const nested = Array.isArray(args.files)
    ? args.files
        .map((f) =>
          f && typeof f === "object" ? str((f as { file_path?: unknown }).file_path) : null,
        )
        .filter((f): f is string => f !== null)
    : [];
  return [...new Set([...(own ? [own] : []), ...nested])];
}

/** What the call worked on: a command's first line, a path, a pattern or a URL. */
export function toolTarget(name: string, args: Record<string, unknown>): string | null {
  switch (toolKind(name)) {
    case "command": {
      const command = str(args.command);
      return command ? (command.split("\n")[0] ?? command) : null;
    }
    case "read":
    case "edit":
    case "write": {
      const files = toolFiles(name, args);
      if (files.length > 1) return `${files.length} files`;
      return files[0] ?? null;
    }
    case "search":
    case "list":
      return str(args.pattern) ?? str(args.path);
    case "web": {
      const urls = Array.isArray(args.urls) ? args.urls.filter((u) => typeof u === "string") : [];
      return str(args.query) ?? str(args.url) ?? (urls[0] as string | undefined) ?? null;
    }
    case "plan":
      return null;
    case "other": {
      for (const key of ["file_path", "path", "url", "query", "command", "pattern", "name"]) {
        const value = str(args[key]);
        if (value) return value.split("\n")[0] ?? value;
      }
      return null;
    }
  }
}

/** What a live block is on: the newest running call's target, else the last call's, so it never blinks out between calls. */
export function currentTarget(rows: readonly ToolSummaryRow[]): string | null {
  const running = rows.filter((row) => row.status === "running");
  const row = running[running.length - 1] ?? rows[rows.length - 1];
  return row ? toolTarget(row.name, row.args) : null;
}

const n = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

/** "ran 1 command · read 2 files · 1 failed", in the order kinds first appear. */
function parts(rows: readonly ToolSummaryRow[]): string[] {
  const order: ToolKind[] = [];
  const calls = new Map<ToolKind, number>();
  const files = new Map<ToolKind, Set<string>>();
  for (const row of rows) {
    const kind = toolKind(row.name);
    if (!calls.has(kind)) order.push(kind);
    calls.set(kind, (calls.get(kind) ?? 0) + 1);
    const touched = toolFiles(row.name, row.args);
    if (touched.length > 0) {
      const set = files.get(kind) ?? new Set<string>();
      for (const f of touched) set.add(f);
      files.set(kind, set);
    }
  }
  const out = order.map((kind) => {
    const count = calls.get(kind) ?? 0;
    const fileCount = files.get(kind)?.size || count;
    switch (kind) {
      case "command":
        return `ran ${n(count, "command", "commands")}`;
      case "read":
        return `read ${n(fileCount, "file", "files")}`;
      case "edit":
        return `edited ${n(fileCount, "file", "files")}`;
      case "write":
        return `wrote ${n(fileCount, "file", "files")}`;
      case "search":
        return `ran ${n(count, "search", "searches")}`;
      case "list":
        return `listed ${n(count, "folder", "folders")}`;
      case "web":
        return count === 1 ? "searched the web" : `searched the web ${count} times`;
      case "plan":
        return "updated the plan";
      case "other":
        return `used ${n(count, "tool", "tools")}`;
    }
  });
  const failed = rows.filter((row) => row.isError).length;
  if (failed > 0) out.push(`${failed} failed`);
  return out;
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** A block's header: "Ran 1 command · read 2 files". */
export function summarizeTools(rows: readonly ToolSummaryRow[]): string {
  return capital(parts(rows).join(" · "));
}

/** The turn's last block, folded: "Worked for 12s · ran 2 commands · edited 1 file". */
export function workedFor(ms: number, rows: readonly ToolSummaryRow[], questionWaitMs = 0): string {
  const wait =
    Number.isFinite(questionWaitMs) && questionWaitMs >= 1000 && questionWaitMs <= ms
      ? questionWaitMs
      : 0;
  return [
    `Worked for ${formatElapsed(Math.max(0, ms - wait))}`,
    ...(wait ? [`waited ${formatElapsed(wait)} for answers`] : []),
    ...parts(rows),
  ].join(" · ");
}
