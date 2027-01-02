import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import type { Message } from "@kenkaiiii/gg-ai";
import {
  type HistorySource,
  parsePlayBubble,
  restoredGifPreview,
  restoredWorkerRows,
} from "./history-routes.js";

const spawn = {
  id: "call-1",
  name: "spawn_agent",
  args: {
    tasks: [
      { agent: "builder", task_name: "heat-pumps", prompt: "a" },
      { agent: "builder", task_name: "ev-batteries", prompt: "b" },
    ],
  },
};

const spawned = (...entries: unknown[]) => ({ content: JSON.stringify(entries), isError: false });
type Workers = NonNullable<Parameters<typeof restoredWorkerRows>[3]>;
const worker = (agent_id: string, task_name: string, state: Workers[number]["state"]) =>
  ({
    agent_id,
    task_name,
    state,
    started_at: 1,
    updated_at: 2,
    elapsed_ms: 1,
    turn_count: 1,
    tool_use_count: 4,
    token_usage: { input: 10, output: 2 },
    output: "a long report",
  }) satisfies Workers[number];

describe("restoredWorkerRows", () => {
  it("reports each worker as it stands now, not as finished because its launch returned", () => {
    const rows = restoredWorkerRows(
      spawn,
      spawned(
        { agent_id: "aaaa1111", task_name: "heat-pumps", state: "running" },
        { agent_id: "bbbb2222", task_name: "ev-batteries", state: "running" },
      ),
      false,
      [worker("aaaa1111", "heat-pumps", "running"), worker("bbbb2222", "ev-batteries", "failed")],
    );
    expect(rows.map((row) => [row.id, row.worker?.state])).toEqual([
      ["aaaa1111", "running"],
      ["bbbb2222", "failed"],
    ]);
    expect(rows[0]).toMatchObject({ toolUseCount: 4 });
    expect(rows[0]?.worker).not.toHaveProperty("output");
  });

  it("still says how a worker ended once the session forgot or closed it", () => {
    const rows = restoredWorkerRows(
      spawn,
      spawned({ agent_id: "aaaa1111" }, { agent_id: "bbbb2222" }),
      false,
      [worker("bbbb2222", "ev-batteries", "closed")],
      new Map([
        ["aaaa1111", "failed"],
        ["bbbb2222", "interrupted"],
      ] as const),
    );
    expect(rows[0]).toMatchObject({ id: "aaaa1111", status: "error" });
    expect(rows[1]?.worker?.state).toBe("interrupted");
  });

  it("leaves out a task that never started", () => {
    const rows = restoredWorkerRows(
      spawn,
      spawned(
        { agent_id: "aaaa1111", task_name: "heat-pumps", state: "running" },
        { task_name: "ev-batteries", error: "Agent limit reached" },
      ),
    );
    expect(rows.map((row) => row.agentName)).toEqual(["heat-pumps"]);
  });

  it("finds the workers of a launch still in flight, and waits for the rest", () => {
    const rows = restoredWorkerRows(spawn, null, true, [
      worker("cccc3333", "heat-pumps", "completed"),
      worker("aaaa1111", "heat-pumps", "starting"),
    ]);
    expect(rows.map((row) => row.id)).toEqual(["aaaa1111"]);
  });

  it("shows a blocking subagent as running until its result, only while the session runs", () => {
    const call = { id: "call-2", name: "subagent", args: { agent: "scout" } };
    expect(restoredWorkerRows(call, null, true)[0]).toMatchObject({
      id: "call-2",
      status: "running",
    });
    expect(restoredWorkerRows(call, null, false)[0]?.status).toBe("done");
  });

  it("shows one row per worker a spawn started", () => {
    expect(
      restoredWorkerRows(spawn, { content: "", isError: false }).map((row) => row.agentName),
    ).toEqual(["heat-pumps", "ev-batteries"]);
  });

  it("shows no workers for a refused spawn, which started none", () => {
    // Live bug: a spawn blocked during a goal's briefing came back after a
    // restart as "critters didn't make it back".
    expect(restoredWorkerRows(spawn, { content: "refused", isError: true })).toEqual([]);
  });

  it("keeps a failed synchronous subagent, which did run", () => {
    const call = { id: "call-2", name: "subagent", args: { agent: "scout" } };
    expect(restoredWorkerRows(call, { content: "boom", isError: true })).toEqual([
      { id: "call-2", agentName: "scout", status: "error", toolUseCount: 0 },
    ]);
  });
});

describe("restoredGifPreview", () => {
  it("replays a generated GIF from its file so a reopened chat still animates", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "gg-history-gif-"));
    try {
      const frames = await Promise.all(
        [255, 0].map((r) =>
          sharp({ create: { width: 64, height: 32, channels: 3, background: { r, g: 0, b: 0 } } })
            .png()
            .toBuffer(),
        ),
      );
      const gif = await sharp(frames, { join: { animated: true } })
        .gif()
        .toBuffer();
      const gifPath = path.join(dir, "loop.gif");
      await writeFile(gifPath, gif);

      const src = await restoredGifPreview("generate_image", gifPath);
      expect(src?.startsWith("data:image/gif;base64,")).toBe(true);
      const meta = await sharp(Buffer.from(src!.split(",")[1]!, "base64"), {
        animated: true,
      }).metadata();
      expect(meta.pages).toBe(2);

      // Other tools, still images and missing files keep the persisted still.
      expect(await restoredGifPreview("read", gifPath)).toBeNull();
      expect(await restoredGifPreview("generate_image", path.join(dir, "a.png"))).toBeNull();
      expect(await restoredGifPreview("generate_image", path.join(dir, "gone.gif"))).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("/history PR cards", () => {
  it("restores PR cards and card answers where the live run put them", async () => {
    const { handleHistoryRoutes } = await import("./history-routes.js");
    const url = "https://github.com/acme/app/pull/9";
    const messages = [
      { role: "user", content: "open a PR" },
      { role: "assistant", content: [{ type: "text", text: "Opened #9." }] },
      { role: "user", content: "Merge it please" },
      { role: "assistant", content: [{ type: "text", text: "Merge failed." }] },
    ];
    const marker = (afterMessageCount: number, kind: string, data: Record<string, unknown>) => ({
      version: 1,
      kind,
      afterMessageCount,
      data,
    });
    const ctx = {
      shell: { live: () => [] },
      session: {
        getMessages: () => messages,
        getMessageTime: () => undefined,
        getKenTurns: () => [],
        getAutopilotMarkers: () => [],
        getAppMarkers: () => [
          marker(2, "pr_card", { owner: "acme", repo: "app", number: 9, url }),
          marker(3, "user_hint", { prAnswer: { url, answer: "ship" } }),
          marker(4, "pr_card", { url, after: "ship", afterReply: true }),
          marker(4, "pr_card", { url: "https://example.com/a/b/pull/1" }),
        ],
        loadCustomCommands: async () => [],
      },
    } as unknown as Parameters<typeof handleHistoryRoutes>[0];
    const body = await new Promise<string>((resolve) => {
      const res = { writeHead: () => {}, end: resolve } as unknown as Parameters<
        typeof handleHistoryRoutes
      >[2];
      handleHistoryRoutes(
        ctx,
        {} as Parameters<typeof handleHistoryRoutes>[1],
        res,
        "/history",
        "GET",
      );
    });
    const rows = (
      JSON.parse(body) as {
        history: Array<{ text: string; prCard?: { after?: string }; prAnswer?: unknown }>;
      }
    ).history;
    expect(
      rows.map((r) => (r.prCard ? `card${r.prCard.after ? `:${r.prCard.after}` : ""}` : r.text)),
    ).toEqual(["open a PR", "Opened #9.", "card", "Merge it please", "Merge failed.", "card:ship"]);
    expect(rows[2]?.prCard).toEqual({ owner: "acme", repo: "app", number: 9, url });
    expect(rows[3]?.prAnswer).toEqual({ url, answer: "ship" });
    expect(rows[5]?.prCard).toMatchObject({ afterReply: true });
  });
});

describe("/history times", () => {
  it("sends each user and assistant row's recorded time, and none for summaries", async () => {
    const { handleHistoryRoutes } = await import("./history-routes.js");
    const messages = [
      { role: "user", content: "[Previous conversation summary]\nolder work" },
      { role: "user", content: "fix the build" },
      { role: "assistant", content: [{ type: "text", text: "Fixed." }] },
      { role: "user", content: "untimed" },
    ];
    const times = new Map<unknown, number>([
      [messages[0], 1_000],
      [messages[1], 2_000],
      [messages[2], 3_000],
    ]);
    const ctx = {
      shell: { live: () => [] },
      session: {
        getMessages: () => messages,
        getMessageTime: (msg: unknown) => times.get(msg),
        getKenTurns: () => [],
        getAutopilotMarkers: () => [],
        getAppMarkers: () => [],
        loadCustomCommands: async () => [],
      },
    } as unknown as Parameters<typeof handleHistoryRoutes>[0];
    const body = await new Promise<string>((resolve) => {
      const res = { writeHead: () => {}, end: resolve } as unknown as Parameters<
        typeof handleHistoryRoutes
      >[2];
      handleHistoryRoutes(
        ctx,
        {} as Parameters<typeof handleHistoryRoutes>[1],
        res,
        "/history",
        "GET",
      );
    });
    const rows = (JSON.parse(body) as { history: Array<{ text: string; at?: number }> }).history;
    expect(rows.map((row) => [row.text.slice(0, 13), row.at])).toEqual([
      ["[Previous con", undefined],
      ["fix the build", 2_000],
      ["Fixed.", 3_000],
      ["untimed", undefined],
    ]);
  });
});

describe("/history image previews", () => {
  async function png(width: number, color: { r: number; g: number; b: number }) {
    return sharp({
      create: { width, height: Math.round(width / 2), channels: 3, background: color },
    })
      .png()
      .toBuffer();
  }

  async function getHistory(messages: unknown[]): Promise<string> {
    const { handleHistoryRoutes } = await import("./history-routes.js");
    const ctx = {
      shell: { live: () => [] },
      session: {
        getMessages: () => messages,
        getMessageTime: () => undefined,
        getKenTurns: () => [],
        getAutopilotMarkers: () => [],
        getAppMarkers: () => [],
        loadCustomCommands: async () => [],
      },
    } as unknown as Parameters<typeof handleHistoryRoutes>[0];
    return new Promise<string>((resolve) => {
      const res = { writeHead: () => {}, end: resolve } as unknown as Parameters<
        typeof handleHistoryRoutes
      >[2];
      handleHistoryRoutes(
        ctx,
        {} as Parameters<typeof handleHistoryRoutes>[1],
        res,
        "/history",
        "GET",
      );
    });
  }

  it("shares a screenshot resize between simultaneous preview and history reads", async () => {
    const image = await import("@kenkaiiii/gg-engine/internal/utils/image.js");
    const resize = vi.spyOn(image, "downscaleForPreview");
    try {
      const data = (await png(820, { r: 63, g: 75, b: 91 })).toString("base64");
      const content = [{ type: "image", mediaType: "image/png", data }];
      const messages = [{ role: "tool", content: [{ toolCallId: "capture", content }] }];
      const [first, second] = await Promise.all([getHistory(messages), getHistory(messages)]);
      expect(first).toContain("data:image/png;base64,");
      expect(second).toBe(first);
      expect(resize).toHaveBeenCalledTimes(1);
    } finally {
      resize.mockRestore();
    }
  });

  it("sends the same rows, in order, as resizing each image one by one", async () => {
    // Regression for the concurrent + cached restore: output must not change.
    const { downscaleForPreview } = await import("@kenkaiiii/gg-engine/internal/utils/image.js");
    const dir = await mkdtemp(path.join(os.tmpdir(), "gg-history-img-"));
    try {
      const big = await png(1600, { r: 200, g: 30, b: 30 });
      const small = await png(200, { r: 30, g: 200, b: 30 });
      const wide = await png(900, { r: 30, g: 30, b: 200 });
      const extra = path.join(dir, "second.png");
      await writeFile(extra, await png(1200, { r: 90, g: 90, b: 0 }));
      const img = (buf: Buffer) => ({
        type: "image",
        data: buf.toString("base64"),
        mediaType: "image/png",
      });
      const call = (id: string, name: string) => ({
        role: "assistant",
        content: [{ type: "tool_call", id, name, args: {} }],
      });
      const result = (id: string, text: string, images: Buffer[]) => ({
        role: "tool",
        content: [{ toolCallId: id, content: [{ type: "text", text }, ...images.map(img)] }],
      });
      const messages = [
        { role: "user", content: "look" },
        call("a", "browser"),
        // A slow (large) image first, then quick ones: order must still hold.
        result("a", "Screenshots → /s/1.png, /s/2.png, /s/3.png", [big, small, wide]),
        call("b", "generate_image"),
        result("b", `Generated 2 images → /gone/first.png, ${extra}`, [wide]),
        call("c", "read"),
        result("c", "Read image file /s/again.png [image/png]", [big]),
        { role: "assistant", content: [{ type: "text", text: "Done." }] },
      ];

      const b64 = async (buf: Buffer) => (await downscaleForPreview(buf)).toString("base64");
      const expected = JSON.stringify({
        history: [
          { role: "user", text: "look", images: [], hook: null, command: false, compacted: false },
          {
            role: "assistant",
            text: "",
            tools: {
              calls: [
                {
                  id: "a",
                  name: "browser",
                  args: {},
                  isError: false,
                  result: "Screenshots → /s/1.png, /s/2.png, /s/3.png",
                },
              ],
            },
          },
          {
            role: "assistant",
            text: "",
            toolImages: [
              { src: `data:image/png;base64,${await b64(big)}`, path: "/s/1.png" },
              { src: `data:image/png;base64,${await b64(small)}`, path: "/s/2.png" },
              { src: `data:image/png;base64,${await b64(wide)}`, path: "/s/3.png" },
            ],
          },
          {
            role: "assistant",
            text: "",
            toolImages: [
              { src: `data:image/png;base64,${await b64(wide)}`, path: "/gone/first.png" },
              {
                src: `data:image/png;base64,${await b64(await png(1200, { r: 90, g: 90, b: 0 }))}`,
                path: extra,
              },
            ],
          },
          {
            role: "assistant",
            text: "",
            tools: {
              calls: [
                {
                  id: "c",
                  name: "read",
                  args: {},
                  isError: false,
                  result: "Read image file /s/again.png [image/png]",
                },
              ],
            },
          },
          {
            role: "assistant",
            text: "",
            toolImages: [{ src: `data:image/png;base64,${await b64(big)}`, path: "/s/again.png" }],
          },
          {
            role: "assistant",
            text: "Done.",
            images: [],
            hook: null,
            command: false,
            compacted: false,
          },
        ],
      });

      const first = await getHistory(messages);
      expect(first).toBe(expected);
      // Reopened: previews come from the cache, byte for byte the same.
      expect(await getHistory(messages)).toBe(first);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("/history stopped runs", () => {
  it("puts back the 'stopped' row where the user stopped the run", async () => {
    const { handleHistoryRoutes } = await import("./history-routes.js");
    const messages = [
      { role: "user", content: "measure it" },
      { role: "assistant", content: [{ type: "text", text: "Measuring now." }] },
    ];
    const ctx = {
      shell: { live: () => [] },
      session: {
        getMessages: () => messages,
        getMessageTime: () => undefined,
        getKenTurns: () => [],
        getAutopilotMarkers: () => [],
        getAppMarkers: () => [
          { version: 1, kind: "run_stopped", afterMessageCount: 2, data: { source: "esc" } },
        ],
        loadCustomCommands: async () => [],
      },
    } as unknown as Parameters<typeof handleHistoryRoutes>[0];
    const body = await new Promise<string>((resolve) => {
      const res = { writeHead: () => {}, end: resolve } as unknown as Parameters<
        typeof handleHistoryRoutes
      >[2];
      handleHistoryRoutes(
        ctx,
        {} as Parameters<typeof handleHistoryRoutes>[1],
        res,
        "/history",
        "GET",
      );
    });
    const rows = (JSON.parse(body) as { history: Array<{ text: string; stopped?: unknown }> })
      .history;
    expect(rows.map((r) => (r.stopped ? "stopped" : r.text))).toEqual([
      "measure it",
      "Measuring now.",
      "stopped",
    ]);
    expect(rows[2]?.stopped).toEqual({ source: "esc" });
  });
});

describe("/history model switches", () => {
  it("puts back a line where the model changed", async () => {
    const { handleHistoryRoutes } = await import("./history-routes.js");
    const messages = [
      { role: "user", content: "start" },
      { role: "assistant", content: [{ type: "text", text: "Started." }] },
      { role: "user", content: "go on" },
    ];
    const ctx = {
      shell: { live: () => [] },
      session: {
        getMessages: () => messages,
        getMessageTime: () => undefined,
        getKenTurns: () => [],
        getAutopilotMarkers: () => [],
        getAppMarkers: () => [
          {
            version: 1,
            kind: "model_switch",
            afterMessageCount: 2,
            data: { from: "claude-opus-5-5", to: "gpt-5", provider: "openai" },
          },
        ],
        loadCustomCommands: async () => [],
      },
    } as unknown as Parameters<typeof handleHistoryRoutes>[0];
    const body = await new Promise<string>((resolve) => {
      const res = { writeHead: () => {}, end: resolve } as unknown as Parameters<
        typeof handleHistoryRoutes
      >[2];
      handleHistoryRoutes(
        ctx,
        {} as Parameters<typeof handleHistoryRoutes>[1],
        res,
        "/history",
        "GET",
      );
    });
    const rows = (JSON.parse(body) as { history: Array<{ text: string; modelSwitch?: unknown }> })
      .history;
    expect(rows.map((r) => (r.modelSwitch ? "switch" : r.text))).toEqual([
      "start",
      "Started.",
      "switch",
      "go on",
    ]);
    expect(rows[2]?.modelSwitch).toEqual({ from: "claude-opus-5-5", to: "gpt-5" });
  });
});

describe("parsePlayBubble", () => {
  it("restores a Play message or reply label from a user bubble's hint", () => {
    expect(parsePlayBubble({ playMessage: { from: "Lead", messageId: "m1" } })).toEqual({
      kind: "message",
      from: "Lead",
    });
    expect(parsePlayBubble({ playReply: { from: "Fern", messageId: "m1" } })).toEqual({
      kind: "reply",
      from: "Fern",
    });
    expect(
      parsePlayBubble({
        playReply: { from: "app", messageId: "m2", project: "/w/app", sessionPath: "/s/a.jsonl" },
      }),
    ).toEqual({ kind: "reply", from: "app", project: "/w/app", sessionPath: "/s/a.jsonl" });
    expect(
      parsePlayBubble({ playMessage: { from: "Kapitan", messageId: "m3", title: "Fix login" } }),
    ).toEqual({ kind: "message", from: "Kapitan", title: "Fix login" });
    expect(parsePlayBubble({ command: "/init" })).toBeNull();
    expect(parsePlayBubble(undefined)).toBeNull();
  });
});

describe("/history tool blocks", () => {
  it("restores measured question time only on its completed turn", async () => {
    const { buildHistory } = await import("./history-routes.js");
    const messages = ["a", "b", "c"].flatMap((id) => [
      { role: "user", content: "run" },
      {
        role: "assistant",
        content: [{ type: "tool_call", id, name: "bash", args: { command: "ls" } }],
      },
      { role: "tool", content: [{ toolCallId: id, content: "ok" }] },
      { role: "assistant", content: [{ type: "text", text: "Done" }] },
    ]);
    const history = await buildHistory({
      getMessages: () => messages,
      getMessageTime: (msg: (typeof messages)[number]) => 1000 * (1 + messages.indexOf(msg)),
      getKenTurns: () => [],
      getAutopilotMarkers: () => [],
      getAppMarkers: () => [
        {
          version: 1,
          kind: "completed_reply",
          afterMessageCount: 4,
          data: { questionWaitMs: 2000 },
        },
        {
          version: 1,
          kind: "run_timing",
          afterMessageCount: 8,
          data: { questionWaitMs: 1500 },
        },
      ],
      loadCustomCommands: async () => [],
    } as unknown as Parameters<typeof buildHistory>[0]);
    expect(history.filter((r) => r.tools).map((r) => r.tools?.questionWaitMs)).toEqual([
      2000,
      1500,
      undefined,
    ]);
    expect(history.some((r) => r.completedReply)).toBe(false);
  });
  it("restores only answered ask_user cards from the matching saved tool results", async () => {
    const { buildHistory } = await import("./history-routes.js");
    const { formatAskResult } = await import("@kenkaiiii/gg-engine/internal/core/ask-user.js");
    const questions = [
      { id: "which", kind: "multi" as const, question: "Which ones?" },
      { id: "why", kind: "text" as const, question: "Why?" },
    ];
    const answer = { action: "answer" as const, answers: { which: ["a", "b"], why: "one\n\ntwo" } };
    const messages = [
      {
        role: "assistant",
        content: ["human", "ken", "skipped", "other"].map((id) => ({
          type: "tool_call",
          id,
          name: id === "other" ? "read" : "ask_user",
          args: { questions },
        })),
      },
      {
        role: "tool",
        content: [
          { toolCallId: "human", content: formatAskResult(questions, answer) },
          { toolCallId: "ken", content: formatAskResult(questions, { ...answer, by: "ken" }) },
          { toolCallId: "skipped", content: formatAskResult(questions, { action: "cancel" }) },
          { toolCallId: "other", content: formatAskResult(questions, answer) },
        ],
      },
    ];
    const history = await buildHistory({
      getMessages: () => messages,
      getMessageTime: () => undefined,
      getKenTurns: () => [],
      getAutopilotMarkers: () => [],
      getAppMarkers: () => [],
      loadCustomCommands: async () => [],
    } as unknown as Parameters<typeof buildHistory>[0]);
    const answers = { which: "a, b", why: "one\n\ntwo" };
    expect(history.flatMap((row) => row.ask ?? [])).toEqual([
      { prompt: { id: "human", questions }, answers },
      { prompt: { id: "ken", questions }, answers, answeredBy: "ken" },
    ]);
  });

  it("groups each run of tool calls between text, with results and the turn's time", async () => {
    const { buildHistory } = await import("./history-routes.js");
    const messages = [
      { role: "user", content: "fix the build" },
      {
        role: "assistant",
        content: [
          { type: "text", text: "Looking." },
          { type: "tool_call", id: "p", name: "update_progress", args: { now: "Checking" } },
          { type: "tool_call", id: "a", name: "bash", args: { command: "pnpm test" } },
          { type: "tool_call", id: "b", name: "read", args: { file_path: "src/a.ts", limit: 5 } },
        ],
      },
      {
        role: "tool",
        content: [
          { toolCallId: "a", content: "1 failed", isError: true },
          { toolCallId: "b", content: [{ type: "text", text: "export {}" }] },
        ],
      },
      {
        role: "assistant",
        content: [
          {
            type: "tool_call",
            id: "c",
            name: "write",
            args: { file_path: "w.ts", content: "x".repeat(9_000) },
          },
          { type: "tool_call", id: "d", name: "subagent", args: { agent: "scout" } },
        ],
      },
      {
        role: "tool",
        content: [
          { toolCallId: "c", content: "ok" },
          { toolCallId: "d", content: "ok" },
        ],
      },
      { role: "assistant", content: [{ type: "text", text: "Fixed." }] },
    ];
    const times = new Map<unknown, number>([
      [messages[0], 1_000],
      [messages[1], 2_000],
      [messages[3], 3_000],
      [messages[5], 13_000],
    ]);
    const history = await buildHistory({
      getMessages: () => messages,
      getMessageTime: (msg: unknown) => times.get(msg),
      getKenTurns: () => [],
      getAutopilotMarkers: () => [],
      getAppMarkers: () => [],
      loadCustomCommands: async () => [],
    } as unknown as Parameters<typeof buildHistory>[0]);
    const blocks = history.filter((row) => row.tools);
    // Two assistant messages in a row with no text between: one block.
    expect(blocks).toHaveLength(1);
    const tools = blocks[0]!.tools!;
    expect(tools.calls.map((c) => [c.id, c.name, c.isError])).toEqual([
      ["a", "bash", true],
      ["b", "read", false],
      ["c", "write", false],
    ]);
    expect(tools.calls[0]!.result).toBe("1 failed");
    expect(tools.calls[1]!.result).toBe("export {}");
    // Only the arguments a row is worded from travel; file bodies stay home.
    expect(tools.calls[2]!.args).toEqual({ file_path: "w.ts" });
    expect(tools.turnMs).toBe(12_000);
    expect(history.some((row) => row.subagentGroup)).toBe(true);
  });

  it("marks a call with no result yet as still running, only while the session runs", async () => {
    const { buildHistory } = await import("./history-routes.js");
    const source = {
      getMessages: () => [
        { role: "user", content: "go" },
        {
          role: "assistant",
          content: [{ type: "tool_call", id: "t1", name: "bash", args: { command: "pnpm test" } }],
        },
      ],
      getMessageTime: () => undefined,
      getKenTurns: () => [],
      getAutopilotMarkers: () => [],
      getAppMarkers: () => [],
      loadCustomCommands: async () => [],
    } as unknown as Parameters<typeof buildHistory>[0];
    const call = async (running: boolean) =>
      (await buildHistory(source, running)).find((row) => row.tools)!.tools!.calls[0]!;
    expect((await call(true)).running).toBe(true);
    expect((await call(false)).running).toBeUndefined();
  });

  it("restores a session's background workers with their own state", async () => {
    const { buildHistory } = await import("./history-routes.js");
    const history = await buildHistory({
      getMessages: () => [
        { role: "user", content: "go" },
        { role: "assistant", content: [{ type: "tool_call", ...spawn }] },
        {
          role: "tool",
          content: [
            {
              toolCallId: spawn.id,
              ...spawned({ agent_id: "aaaa1111" }, { agent_id: "bbbb2222" }),
            },
          ],
        },
      ],
      listSubAgents: () => [
        worker("aaaa1111", "heat-pumps", "running"),
        worker("bbbb2222", "ev-batteries", "completed"),
      ],
      getMessageTime: () => undefined,
      getKenTurns: () => [],
      getAutopilotMarkers: () => [],
      getAppMarkers: () => [],
      loadCustomCommands: async () => [],
    } as unknown as Parameters<typeof buildHistory>[0]);
    const group = history.find((row) => row.subagentGroup)?.subagentGroup;
    expect(group?.map((row) => row.worker?.state)).toEqual(["running", "completed"]);
  });

  it("restores an image still being generated, only while the session runs", async () => {
    const { buildHistory } = await import("./history-routes.js");
    const source = {
      getMessages: () => [
        { role: "user", content: "draw" },
        {
          role: "assistant",
          content: [
            { type: "tool_call", id: "g1", name: "generate_image", args: { prompt: "a fox" } },
          ],
        },
      ],
      getMessageTime: () => 5_000,
      getKenTurns: () => [],
      getAutopilotMarkers: () => [],
      getAppMarkers: () => [],
      loadCustomCommands: async () => [],
    } as unknown as Parameters<typeof buildHistory>[0];
    const placeholder = async (running: boolean) =>
      (await buildHistory(source, running)).find((row) => row.generatingImage)?.generatingImage;
    expect(await placeholder(true)).toEqual({
      toolCallId: "g1",
      prompt: "a fox",
      gif: false,
      startedAt: 5_000,
    });
    expect(await placeholder(false)).toBeUndefined();
  });

  it("shows calls that ended as done while the rest of their step still runs", async () => {
    const { buildHistory, endedCallResult } = await import("./history-routes.js");
    const image = (id: string) => ({
      type: "tool_call",
      id,
      name: "generate_image",
      args: { prompt: id },
    });
    const source = {
      getMessages: () => [
        { role: "user", content: "draw" },
        {
          role: "assistant",
          content: [
            image("g1"),
            image("g2"),
            { type: "tool_call", id: "s1", name: "subagent", args: { agent: "scout" } },
            { type: "tool_call", id: "s2", name: "subagent", args: { agent: "scout" } },
            { type: "tool_call", id: "b1", name: "bash", args: { command: "ls" } },
          ],
        },
      ],
      getMessageTime: () => undefined,
      getKenTurns: () => [],
      getAutopilotMarkers: () => [],
      getAppMarkers: () => [],
      loadCustomCommands: async () => [],
    } as unknown as Parameters<typeof buildHistory>[0];
    const png = await sharp({
      create: { width: 2, height: 2, channels: 3, background: "red" },
    })
      .png()
      .toBuffer();
    const unsaved = new Map([
      [
        "g1",
        endedCallResult({
          result: "Generated image",
          isError: false,
          details: { imagePreviews: [{ base64: png.toString("base64"), mediaType: "image/png" }] },
        }),
      ],
      ["s1", endedCallResult({ result: "boom", isError: true })],
      ["b1", endedCallResult({ result: "a.ts", isError: false })],
    ]);
    const building = buildHistory(source, true, [], unsaved);
    unsaved.clear();
    const history = await building;
    expect(history.flatMap((row) => row.generatingImage?.toolCallId ?? [])).toEqual(["g2"]);
    expect(history.flatMap((row) => row.toolImages ?? [])).toHaveLength(1);
    expect(
      history.flatMap((row) => row.subagentGroup ?? []).map((row) => [row.id, row.status]),
    ).toEqual([
      ["s1", "error"],
      ["s2", "running"],
    ]);
    const bash = history.find((row) => row.tools)?.tools?.calls[0];
    expect(bash).toMatchObject({ id: "b1", result: "a.ts" });
    expect(bash?.running).toBeUndefined();
  });

  it("restores a command still running, but not one saved while the history was read", async () => {
    const { buildHistory } = await import("./history-routes.js");
    const source = {
      getMessages: () => [{ role: "user", content: "go" }],
      getMessageTime: () => undefined,
      getKenTurns: () => [],
      getAutopilotMarkers: () => [],
      getAppMarkers: () => [
        { version: 1, kind: "shell", afterMessageCount: 1, data: { runId: "r1", command: "ls" } },
      ],
      loadCustomCommands: async () => [],
    } as unknown as Parameters<typeof buildHistory>[0];
    const live = (runId: string) => ({
      runId,
      command: "pnpm test",
      cwd: "/p",
      startedAt: 1,
      output: "ok",
      outputEnd: 2,
    });
    const shells = (await buildHistory(source, false, [live("r1"), live("r2")])).flatMap((row) =>
      row.shell ? [row.shell] : [],
    );
    expect(shells.map((shell) => [shell.runId, shell.running])).toEqual([
      ["r1", undefined],
      ["r2", { startedAt: 1, outputEnd: 2 }],
    ]);
  });
});

describe("restored recordings and Proofs", () => {
  it("rebuilds video and Proof rows from the result's path lines", async () => {
    const { buildHistory } = await import("./history-routes.js");
    const { createProof, updateProof } =
      await import("@kenkaiiii/gg-engine/internal/core/proof-store.js");
    const cwd = await mkdtemp(path.join(os.tmpdir(), "gg-hist-proof-"));
    try {
      const video = path.join(cwd, ".gg", "browser", "video-1.mp4");
      const { mkdir } = await import("node:fs/promises");
      await mkdir(path.dirname(video), { recursive: true });
      await writeFile(video, "mp4");
      await writeFile(video.replace(".mp4", ".jpg"), "jpg");
      const gone = path.join(cwd, ".gg", "browser", "video-gone.mp4");
      const p = await createProof(cwd, { title: "Login", target: "web", plan: ["Sign in"] });
      await updateProof(cwd, p.id, {
        stage: "pass",
        steps: [{ title: "Sign in", status: "pass", evidence: [video] }],
      });
      const proofLine = `Proof → ${path.join(cwd, ".gg", "proof", p.id, "proof.json")}`;
      const messages = [
        { role: "user", content: "record it" },
        {
          role: "assistant",
          content: [
            { type: "tool_call", id: "b", name: "browser", args: { code: "…" } },
            { type: "tool_call", id: "p", name: "proof", args: { stage: "pass" } },
            { type: "tool_call", id: "x", name: "bash", args: { command: "echo" } },
          ],
        },
        {
          role: "tool",
          content: [
            {
              toolCallId: "b",
              content: [
                { type: "text", text: `Videos → ${video}, ${gone}` },
                { type: "text", text: "Saved video" },
              ],
            },
            {
              toolCallId: "p",
              content: [
                { type: "text", text: proofLine },
                { type: "text", text: "PASS" },
              ],
            },
            // Another tool can't fake either row.
            {
              toolCallId: "x",
              content: [
                { type: "text", text: `Videos → ${video}` },
                { type: "text", text: proofLine },
              ],
            },
          ],
        },
      ];
      const history = await buildHistory({
        getMessages: () => messages,
        getMessageTime: () => undefined,
        getKenTurns: () => [],
        getAutopilotMarkers: () => [],
        getAppMarkers: () => [],
        loadCustomCommands: async () => [],
      } as unknown as Parameters<typeof buildHistory>[0]);
      const videos = history.filter((r) => r.toolVideos).flatMap((r) => r.toolVideos!);
      expect(videos).toEqual([
        {
          kind: "video",
          path: video,
          mediaType: "video/mp4",
          poster: video.replace(".mp4", ".jpg"),
        },
      ]);
      const proofs = history.filter((r) => r.proof);
      expect(proofs).toHaveLength(1);
      expect(proofs[0]!.proof).toMatchObject({ id: p.id, stage: "pass" });
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });
});

it("restores a Ken thread by run ID, not the newer build at the end of the file", async () => {
  const { buildHistory } = await import("./history-routes.js");
  const source = { conversationId: "c", runId: "r" };
  const history = await buildHistory({
    getMessages: () => [
      { role: "assistant", content: "First" },
      { role: "assistant", content: "Second" },
    ],
    getMessageTime: () => undefined,
    loadCustomCommands: async () => [],
    getAutopilotMarkers: () => [],
    getAppMarkers: () => [
      { version: 1, kind: "completed_reply", afterMessageCount: 1, data: source },
    ],
    getKenTurns: () => [
      { version: 1, question: "Why?", reply: "Because", source, afterMessageCount: 2 },
    ],
  } as unknown as Parameters<typeof buildHistory>[0]);
  expect(history).toMatchObject([
    { text: "First", completedReply: source },
    { text: "Second" },
    { kenSource: source },
    { kenSource: source },
  ]);
});

describe("paged history", () => {
  it("rejects malformed page requests and keeps the unpaged API", async () => {
    const { historyRequest } = await import("./history-routes.js");
    const parse = (s: string) => historyRequest(new URLSearchParams(s));
    expect(parse("")).toBeUndefined();
    expect(parse("limit=20&before=51")).toEqual({ limit: 20, before: 51 });
    for (const query of [
      "before=20",
      "limit=-1",
      "limit=101",
      "limit=2.5",
      "limit=20&before=0",
      "limit=4&before=NaN",
    ])
      expect(parse(query)).toBeNull();
  });

  it("counts earlier Goal workers without replaying their turns or sending reports", async () => {
    const { buildHistoryPage } = await import("./history-routes.js");
    const source = {
      getMessages: (): Message[] => [
        { role: "user", content: "old" },
        { role: "assistant", content: [{ type: "tool_call", ...spawn }] },
        {
          role: "tool",
          content: [
            {
              type: "tool_result",
              toolCallId: spawn.id,
              ...spawned({ agent_id: "a" }, { agent_id: "b" }),
            },
          ],
        },
        { role: "user", content: "latest" },
      ],
      listSubAgents: () => [
        worker("a", "heat-pumps", "completed"),
        worker("b", "ev-batteries", "failed"),
      ],
      getMessageTime: () => undefined,
      getKenTurns: () => [],
      getAppMarkers: () => [],
      getAutopilotMarkers: () => [],
      loadCustomCommands: async () => [],
    } satisfies HistorySource;
    const page = await buildHistoryPage(source, { limit: 1, goal: true });
    expect(page.history.map((r) => r.text)).toEqual(["latest"]);
    expect(page.earlierWorkers).toEqual([
      { key: "a", phase: "done" },
      { key: "b", phase: "failed" },
    ]);
    expect((await buildHistoryPage(source, { limit: 1 })).earlierWorkers).toBeUndefined();
  });

  it("reassembles complete turns, tool calls and markers without replaying older turns on open", async () => {
    const { buildHistory, buildHistoryPage } = await import("./history-routes.js");
    const messages: Message[] = [{ role: "system", content: "private" }];
    const getMessageTime = vi.fn((m: (typeof messages)[number]) => messages.indexOf(m) * 1000);
    const source = {
      getMessages: () => messages,
      getMessageTime,
      getKenTurns: () => [{ version: 1, question: "why", reply: "because", afterMessageCount: 6 }],
      getAppMarkers: () => [
        { version: 1, kind: "task", data: { title: "start" }, afterMessageCount: 0 },
        {
          version: 1,
          kind: "completed_reply",
          data: { conversationId: "c", runId: "r", questionWaitMs: 20 },
          afterMessageCount: 6,
        },
        { version: 1, kind: "user_hint", data: { command: "/review" }, afterMessageCount: 7 },
      ],
      getAutopilotMarkers: () => [{ version: 1, phase: "human", afterMessageCount: 6 }],
      loadCustomCommands: async () => [],
    } satisfies HistorySource;
    for (let i = 0; i < 43; i++) {
      const id = `call-${i}`;
      messages.push(
        { role: "user", content: `prompt ${i}` },
        {
          role: "assistant",
          content: [{ type: "tool_call", name: "bash", id, args: { command: "pwd" } }],
        },
        {
          role: "tool",
          content: [{ type: "tool_result", toolCallId: id, content: `output ${i}` }],
        },
        {
          role: "user",
          content: "hidden",
          provenance: { kind: "notification", source: "runtime", visibility: "hidden" },
        },
        { role: "user", content: "Re-ground. The conversation was just compacted" },
        { role: "assistant", content: `reply ${i}` },
      );
    }
    const newest = await buildHistoryPage(source, { limit: 20 });
    expect(newest.before).toBe(23 * 6);
    expect(newest.history[0]?.text).toBe("prompt 23");
    expect(getMessageTime.mock.calls.every(([m]) => messages.indexOf(m) > 23 * 6)).toBe(true);
    const expected = await buildHistory(source);
    messages.push({ role: "user", content: "sent while reading" });
    for (const limit of [1, 2, 3, 4, 7, 10, 20, 23, 24, 50]) {
      let page = newest;
      const pages = [page.history];
      while (page.before !== undefined) {
        const cursor = page.before;
        page = await buildHistoryPage(source, { limit, before: cursor });
        expect(page.before ?? 0).toBeLessThan(cursor);
        pages.push(page.history);
      }
      expect(pages.reverse().flat()).toEqual(expected);
    }
    expect(messages).toHaveLength(43 * 6 + 2);
  });
});
