import { describe, expect, it } from "vitest";
import { TOOL_HOLD_MS, playActivity, toolActivity } from "./play-activity";
import type { Item, ToolRow } from "./transcript-item";

const row = (
  name: string,
  args: Record<string, unknown> = {},
  status: ToolRow["status"] = "running",
): ToolRow => ({
  toolCallId: `${name}-1`,
  name,
  args,
  status,
});
const user = (id: number): Item => ({ kind: "user", id, text: "go" }) as Item;
const say = (id: number, text = "On it."): Item => ({ kind: "assistant", id, text }) as Item;
const tools = (id: number, ...rows: ToolRow[]): Item => ({ kind: "tools", id, tools: rows });
const error = (id: number): Item =>
  ({ kind: "error", id, headline: "Provider error", scope: "error" }) as unknown as Item;

describe("toolActivity", () => {
  it.each([
    ["read", { file_path: "/repo/gg-app/src/App.tsx" }, "reading", "Reading App.tsx"],
    ["ls", { path: "/repo/gg-app/src" }, "reading", "Looking in src"],
    ["ls", {}, "reading", "Looking around"],
    ["find", { pattern: "*.css" }, "reading", "Finding *.css"],
    ["grep", { pattern: "useActivity" }, "searching", "Searching for \u201cuseActivity\u201d"],
    [
      "web_search",
      { query: "tauri tray" },
      "searching",
      "Searching the web for \u201ctauri tray\u201d",
    ],
    ["web_fetch", { url: "https://tauri.app" }, "reading", "Reading https://tauri.app"],
    ["edit", { file_path: "src/TranscriptRow.tsx" }, "editing", "Editing TranscriptRow.tsx"],
    ["write", { file_path: "C:\\repo\\notes.md" }, "editing", "Writing notes.md"],
    ["bash", { command: "pnpm test\nmore" }, "running", "Running pnpm test"],
    ["tasks", {}, "running", "Updating the plan"],
    ["browser", { url: "x" }, "running", "Using browser"],
    ["start_job", { project: "/Users/me/gg-app" }, "delegating", "Starting a job in gg-app"],
    ["start_job", {}, "delegating", "Starting a job"],
    ["stop_job", { project: "/work/site" }, "delegating", "Stopping the coder in site"],
    ["channel_status", {}, "searching", "Checking on the coders"],
  ])("%s %j → %s", (name, args, activity, text) => {
    expect(toolActivity(row(name, args))).toEqual({ activity, text });
  });
});

describe("playActivity", () => {
  it("follows the newest running tool of the turn", () => {
    const items = [
      user(1),
      tools(2, row("read", { file_path: "a.ts" }, "done"), row("bash", { command: "ls" })),
    ];
    expect(playActivity({ items, running: true })).toEqual({
      activity: "running",
      text: "Running ls",
    });
  });

  it("thinks between tools, and before any", () => {
    expect(playActivity({ items: [user(1)], running: true })).toEqual({
      activity: "thinking",
      text: "Thinking",
    });
    const between = [user(1), tools(2, row("read", { file_path: "a.ts" }, "done")), say(3)];
    expect(playActivity({ items: between, running: true }).activity).toBe("thinking");
  });

  it("keeps showing a tool that just ended, so a quick one still reads", () => {
    const quick = { ...row("grep", { pattern: "x" }, "done"), at: 10_000 };
    const items = [user(1), tools(2, quick)];
    expect(playActivity({ items, running: true, now: 10_000 + TOOL_HOLD_MS - 1 }).activity).toBe(
      "searching",
    );
    expect(playActivity({ items, running: true, now: 10_000 + TOOL_HOLD_MS }).activity).toBe(
      "thinking",
    );
    expect(playActivity({ items, running: true }).activity).toBe("thinking");
  });

  it("ignores a tool still marked running from an earlier turn", () => {
    const items = [tools(1, row("bash", { command: "old" })), user(2)];
    expect(playActivity({ items, running: true }).activity).toBe("thinking");
  });

  it("needs you while a question waits", () => {
    const items = [user(1), tools(2, row("bash", { command: "x" }))];
    expect(playActivity({ items, running: true, state: "waiting" })).toEqual({
      activity: "needs",
      text: "Needs you",
    });
  });

  it("is done after the turn, or failed when it ended on an error", () => {
    expect(playActivity({ items: [user(1), say(2)], running: false })).toEqual({
      activity: "done",
      text: "Done",
    });
    expect(playActivity({ items: [user(1), tools(2), error(3)], running: false })).toEqual({
      activity: "failed",
      text: "Stopped on an error",
    });
    expect(playActivity({ items: [error(1), user(2), say(3)], running: false }).activity).toBe(
      "done",
    );
  });

  it("lets stopping, retrying and interrupted speak over the tool", () => {
    const items = [user(1), tools(2, row("edit", { file_path: "a.ts" }))];
    expect(playActivity({ items, running: true, state: "stopping" })).toEqual({
      activity: "editing",
      text: "Stopping\u2026",
    });
    expect(playActivity({ items, running: true, state: "retrying" })).toEqual({
      activity: "editing",
      text: "Retrying\u2026",
    });
    expect(playActivity({ items, running: true, state: "interrupted" })).toEqual({
      activity: "idle",
      text: "Interrupted",
    });
  });

  it("says Sending before the run starts", () => {
    expect(playActivity({ items: [user(1)], running: true, sending: true })).toEqual({
      activity: "thinking",
      text: "Sending\u2026",
    });
  });
});
