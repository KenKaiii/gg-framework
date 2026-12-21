import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  clampProviderContextImages,
  downgradeUnsupportedVideos,
  providerImageDropCount,
  toAnthropicMessages,
  toAnthropicThinking,
  toAnthropicTools,
  toOpenAIMessages,
  toOpenAITools,
  toGlmReasoningEffort,
  toLocalReasoningEffort,
  toOpenAIReasoningEffort,
  effortForRequest,
  toCodexReasoningEffort,
} from "./transform.js";
import { supportsStrictToolSampling } from "../utils/strict-tool-schema.js";
import type { Message, Tool } from "../types.js";
import { markContinuesTurn } from "../utils/turn-continuation.js";
import { markCacheAnchor } from "../utils/cache-anchor.js";

const exampleTools: Tool[] = [
  {
    name: "read_file",
    description: "Read a file.",
    parameters: z.object({ filePath: z.string() }),
  },
  {
    name: "write_file",
    description: "Write a file.",
    parameters: z.object({ filePath: z.string(), content: z.string() }),
  },
];

const MAX_TOKENS = 16_000;

const image = (data: string) => ({ type: "image" as const, mediaType: "image/png", data });

const sentImages = (messages: Message[]): string[] =>
  messages.flatMap((message) => {
    if (message.role === "user" && Array.isArray(message.content))
      return message.content.flatMap((part) => (part.type === "image" ? [part.data] : []));
    if (message.role === "tool")
      return message.content.flatMap((result) =>
        Array.isArray(result.content)
          ? result.content.flatMap((part) => (part.type === "image" ? [part.data] : []))
          : [],
      );
    return [];
  });

describe("provider image budgeting", () => {
  // Two images over budget drop a whole batch: a third of the budget, at most 30.
  it.each([
    ["anthropic", 90, 62],
    ["minimax", 90, 62],
    ["openai", 200, 172],
    ["gemini", 200, 172],
    ["openrouter", 90, 62],
    ["palsu", 5, 5],
  ] as const)("caps %s context at %i images, keeping %i", (provider, budget, kept) => {
    const messages: Message[] = [
      {
        role: "user",
        content: Array.from({ length: budget + 2 }, (_, index) => image(String(index))),
      },
    ];
    const result = sentImages(clampProviderContextImages(messages, provider, true));
    expect(result).toHaveLength(kept);
    expect(result.at(-1)).toBe(String(budget + 1));
  });

  it.each([
    { name: "nothing within budget", count: 90, budget: 90, expected: 0 },
    { name: "a whole batch for one image over", count: 91, budget: 90, expected: 30 },
    { name: "the same batch up to its last image", count: 120, budget: 90, expected: 30 },
    { name: "the next batch past it", count: 121, budget: 90, expected: 60 },
    { name: "one at a time for tiny budgets", count: 7, budget: 2, expected: 5 },
    { name: "never more than exist", count: 3, budget: 0, expected: 3 },
  ])("drops $name", ({ count, budget, expected }) => {
    expect(providerImageDropCount(count, budget)).toBe(expected);
  });

  it("keeps the sent conversation start identical while new images arrive", () => {
    // A Motion session: every check adds screenshots to an already-full history.
    const history: Message[] = Array.from({ length: 95 }, (_, index) => ({
      role: "tool" as const,
      content: [
        { type: "tool_result" as const, toolCallId: `t${index}`, content: [image(`i${index}`)] },
      ],
    }));
    const first = clampProviderContextImages(history, "anthropic", true);
    for (let added = 1; added <= 25; added++) {
      const longer: Message[] = [
        ...history,
        ...Array.from({ length: added }, (_, index) => ({
          role: "user" as const,
          content: [image(`new${index}`)],
        })),
      ];
      const sent = clampProviderContextImages(longer, "anthropic", true);
      expect(sent.slice(0, history.length)).toEqual(first);
      expect(sentImages(sent).length).toBeLessThanOrEqual(90);
    }
  });

  it("is a no-op while supported context is within budget", () => {
    const messages: Message[] = [{ role: "user", content: [image("one"), image("two")] }];
    expect(clampProviderContextImages(messages, "openai", true)).toBe(messages);
  });

  it("removes oldest user/tool images first and preserves newest attachments", () => {
    const messages: Message[] = [
      { role: "user", content: [image("old-user")] },
      {
        role: "tool",
        content: [{ type: "tool_result", toolCallId: "t1", content: [image("old-tool")] }],
      },
      {
        role: "user",
        content: [
          { type: "text", text: "new" },
          image("new-1"),
          image("new-2"),
          image("new-3"),
          image("new-4"),
          image("new-5"),
        ],
      },
    ];

    const result = clampProviderContextImages(messages, "palsu", true);
    expect(result[0]).toEqual({
      role: "user",
      content: [{ type: "text", text: "[image omitted: provider image limit]" }],
    });
    expect(result[1]).toEqual({
      role: "tool",
      content: [
        {
          type: "tool_result",
          toolCallId: "t1",
          content: [{ type: "text", text: "[image omitted: provider image limit]" }],
        },
      ],
    });
    expect(JSON.stringify(result)).toContain("new-1");
    expect(JSON.stringify(result)).toContain("new-5");
  });

  it("does not mutate persisted source messages", () => {
    const messages: Message[] = Array.from({ length: 6 }, (_, index) => ({
      role: "user" as const,
      content: [image(`image-${index}`)],
    }));
    const before = structuredClone(messages);
    const result = clampProviderContextImages(messages, "palsu", true);
    expect(messages).toEqual(before);
    expect(result).not.toBe(messages);
    expect(JSON.stringify(result)).not.toContain("image-0");
    expect(JSON.stringify(result)).toContain("image-5");
  });

  it("leaves unsupported-image history for the existing downgrade pass", () => {
    const messages: Message[] = Array.from({ length: 6 }, (_, index) => ({
      role: "user" as const,
      content: [image(`image-${index}`)],
    }));
    expect(clampProviderContextImages(messages, "palsu", false)).toBe(messages);
  });
});

describe("Anthropic transform", () => {
  it("splits system prompt into cached and uncached blocks at the marker", () => {
    const cacheControl = { type: "ephemeral" as const };
    const messages: Message[] = [
      {
        role: "system",
        content: "Stable prompt\n\n<!-- uncached -->\nToday's date: 17 May 2026",
      },
      { role: "user", content: "Hello" },
    ];

    const result = toAnthropicMessages(messages, cacheControl);

    expect(result.system).toEqual([
      { type: "text", text: "Stable prompt", cache_control: cacheControl },
      { type: "text", text: "Today's date: 17 May 2026" },
    ]);
    expect(result.messages).toEqual([
      {
        role: "user",
        content: [{ type: "text", text: "Hello", cache_control: cacheControl }],
      },
    ]);
  });

  it("leaves the date block uncached when Anthropic cache control is enabled", () => {
    const result = toAnthropicMessages(
      [
        {
          role: "system",
          content: "Reusable prefix\n<!-- uncached -->\nToday's date: 17 May 2026",
        },
      ],
      { type: "ephemeral" },
    );

    expect(result.system).toHaveLength(2);
    expect(result.system?.[0]).toHaveProperty("cache_control");
    expect(result.system?.[1]).not.toHaveProperty("cache_control");
    expect(result.system?.[1]?.text).toBe("Today's date: 17 May 2026");
  });

  describe("deferred server tool calls", () => {
    // web_search called alongside a client tool: the API defers the search and
    // returns its result at the start of the NEXT response.
    const deferred: Message[] = [
      { role: "user", content: "research this" },
      {
        role: "assistant",
        content: [
          { type: "tool_call", id: "toolu_a", name: "web_fetch", args: { url: "https://a" } },
          {
            type: "server_tool_call",
            id: "srvtoolu_1",
            name: "web_search",
            input: { query: "q1" },
          },
        ],
      },
      {
        role: "tool",
        content: [{ type: "tool_result", toolCallId: "toolu_a", content: "page a" }],
      },
    ];
    const blockTypes = (result: ReturnType<typeof toAnthropicMessages>) =>
      result.messages.map((m) =>
        typeof m.content === "string" ? ["string"] : m.content.map((b) => b.type),
      );

    it("keeps an unresolved call while the follow-up holds only tool results", () => {
      expect(blockTypes(toAnthropicMessages(deferred))).toEqual([
        ["string"],
        ["tool_use", "server_tool_use"],
        ["tool_result"],
      ]);
    });

    it("keeps a call whose result arrived in the next assistant message", () => {
      const resolved: Message[] = [
        ...deferred,
        {
          role: "assistant",
          content: [
            {
              type: "server_tool_result",
              toolUseId: "srvtoolu_1",
              resultType: "web_search_tool_result",
              data: { type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content: [] },
            },
            { type: "text", text: "done" },
          ],
        },
        { role: "user", content: "thanks" },
      ];
      expect(blockTypes(toAnthropicMessages(resolved))).toEqual([
        ["string"],
        ["tool_use", "server_tool_use"],
        ["tool_result"],
        ["web_search_tool_result", "text"],
        ["string"],
      ]);
    });

    // Regression: a post-compaction re-grounding note (or a new prompt after
    // a failed run) after the tool results closes the turn, and the API 400s:
    // "`web_search` tool use with id … was found without a corresponding
    // `web_search_tool_result` block" on every later request.
    it("drops an unresolved call once something other than tool results closes the turn", () => {
      const closed: Message[] = [...deferred, { role: "user", content: "re-grounding note" }];
      const result = toAnthropicMessages(closed);
      expect(blockTypes(result)).toEqual([["string"], ["tool_use"], ["tool_result"], ["string"]]);
      expect(JSON.stringify(result.messages)).not.toContain("srvtoolu_1");
    });
  });

  describe("conversation cache breakpoints with a 1-h TTL", () => {
    const long = { type: "ephemeral" as const, ttl: "1h" as const };
    const short = { type: "ephemeral" as const };
    const call = (id: string): Message => ({
      role: "assistant",
      content: [{ type: "tool_call", id, name: "bash", args: { command: "ls" } }],
    });
    const result = (id: string): Message => ({
      role: "tool",
      content: [{ type: "tool_result", toolCallId: id, content: "ok" }],
    });
    // cache_control per wire message (last block), in order.
    const marks = (messages: Message[], cc: typeof long | typeof short) =>
      toAnthropicMessages(messages, cc).messages.map((m) => {
        const content = m.content;
        if (typeof content === "string") return undefined;
        return (content.at(-1) as { cache_control?: unknown } | undefined)?.cache_control;
      });

    it("writes the opening user message of a turn at 1 h", () => {
      expect(marks([{ role: "user", content: "fix it" }], long)).toEqual([long]);
    });

    it("pins the turn's user message at 1 h and caches the tool loop at 5 min", () => {
      const messages: Message[] = [
        { role: "user", content: "fix it" },
        call("a"),
        result("a"),
        call("b"),
        result("b"),
      ];

      expect(marks(messages, long)).toEqual([long, undefined, undefined, undefined, short]);
    });

    it("advances the 1-h anchor onto the tail after a blocking tool", () => {
      const messages: Message[] = [
        { role: "user", content: "fix it" },
        {
          role: "assistant",
          content: [{ type: "tool_call", id: "w", name: "wait_agent", args: {} }],
        },
        result("w"),
      ];
      expect(marks(messages, long)).toEqual([long, undefined, long]);
    });

    // Regression: switching the tail to 1 h after 6 rounds re-wrote the whole
    // tool loop, because a 1-h breakpoint never reads the 5-min entries.
    it("keeps the tail at 5 min for a long ordinary tool loop", () => {
      const messages: Message[] = [{ role: "user", content: "fix it" }];
      for (let i = 0; i < 30; i++) {
        messages.push(call(`c${i}`), result(`c${i}`));
        expect(marks(messages, long).at(-1)).toEqual(short);
      }
    });

    it("treats a runtime notice as part of the tool loop, not a new turn", () => {
      const messages: Message[] = [
        { role: "user", content: "fix it" },
        call("a"),
        result("a"),
        markContinuesTurn({ role: "user", content: "a worker finished" }),
      ];

      expect(marks(messages, long)).toEqual([long, undefined, undefined, short]);
    });

    it("keeps the previous turn's opening message pinned when a new turn starts", () => {
      const messages: Message[] = [
        { role: "user", content: "fix it" },
        call("a"),
        result("a"),
        { role: "assistant", content: "Fixed." },
        { role: "user", content: "thanks, now test it" },
      ];

      expect(marks(messages, long)).toEqual([long, undefined, undefined, undefined, long]);
    });

    it("keeps a single breakpoint on the last message with a 5-min TTL", () => {
      const messages: Message[] = [{ role: "user", content: "fix it" }, call("a"), result("a")];

      expect(marks(messages, short)).toEqual([undefined, undefined, short]);
    });

    it("adds a 5-min breakpoint at a cache-anchor hint inside the run", () => {
      // A prune after the hint then re-sends only what follows it (live Haiku 5.5:
      // read 75.8K / wrote 18.3K after a prune, vs read 0 / wrote 94.1K without).
      const messages: Message[] = [
        { role: "user", content: "fix it" },
        call("a"),
        markCacheAnchor(result("a")),
        call("b"),
        result("b"),
      ];

      expect(marks(messages, short)).toEqual([undefined, undefined, short, undefined, short]);
      // With system and tools that is 4 breakpoints, the API cap.
      const { system, messages: wire } = toAnthropicMessages(
        [{ role: "system", content: "sys" }, ...messages],
        short,
      );
      const tools = toAnthropicTools(exampleTools, { cacheControl: short });
      const count = (value: unknown) => JSON.stringify(value).split('"cache_control"').length - 1;
      expect(count(system) + count(tools) + count(wire)).toBe(4);
    });

    it("ignores a cache-anchor hint on a 1-h route", () => {
      // The hint would displace the 1-h opening anchor and, as a 1-h breakpoint,
      // could not be built from the 5-min tail entries: a fresh 1-h write.
      const messages: Message[] = [
        { role: "user", content: "fix it" },
        call("a"),
        markCacheAnchor(result("a")),
        call("b"),
        result("b"),
      ];

      expect(marks(messages, long)).toEqual([long, undefined, undefined, undefined, short]);
      const blocking: Message[] = [
        ...messages,
        {
          role: "assistant",
          content: [{ type: "tool_call", id: "w", name: "wait_agent", args: {} }],
        },
        result("w"),
      ];
      expect(marks(blocking, long)).toEqual([
        long,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        long,
      ]);
    });

    it("ignores a cache-anchor hint from an earlier turn or at the tail", () => {
      const messages: Message[] = [
        { role: "user", content: "fix it" },
        call("a"),
        markCacheAnchor(result("a")),
        { role: "assistant", content: "done" },
        { role: "user", content: "now test it" },
        call("b"),
        result("b"),
      ];

      // Settling the earlier turn stripped its thinking: the hint is behind the edit.
      expect(marks(messages, short)).toEqual([
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        short,
      ]);
      // A turn-opening request has nothing inside its run to pin.
      expect(marks(messages.slice(0, 5), short)).toEqual([
        undefined,
        undefined,
        undefined,
        undefined,
        short,
      ]);
      // A hint on the tail is just the tail.
      expect(
        marks([{ role: "user", content: "go" }, call("a"), markCacheAnchor(result("a"))], short),
      ).toEqual([undefined, undefined, short]);
    });

    it("keeps a hint across a mid-run message that continues the turn", () => {
      const messages: Message[] = [
        { role: "user", content: "fix it" },
        call("a"),
        markCacheAnchor(result("a")),
        call("b"),
        result("b"),
        markContinuesTurn({ role: "user", content: "a worker finished" }),
      ];

      expect(marks(messages, short)).toEqual([
        undefined,
        undefined,
        short,
        undefined,
        undefined,
        short,
      ]);
    });
  });

  it("adds cache_control only to the last tool definition", () => {
    const tools = toAnthropicTools(exampleTools, {
      cacheControl: { type: "ephemeral" },
    }) as unknown as Array<Record<string, unknown>>;

    expect(tools).toHaveLength(2);
    expect(tools[0]?.cache_control).toBeUndefined();
    expect(tools[1]?.cache_control).toEqual({ type: "ephemeral" });
  });

  it("adds eager_input_streaming when fine-grained tool streaming is enabled", () => {
    const tools = toAnthropicTools(exampleTools, {
      cacheControl: { type: "ephemeral" },
      enableFineGrainedToolStreaming: true,
    }) as unknown as Array<Record<string, unknown>>;

    expect(tools.map((tool) => tool.eager_input_streaming)).toEqual([true, true]);
  });

  it("preserves empty text blocks that precede a thinking block (no position shift)", () => {
    // Anthropic rejects the request if a thinking block in the latest assistant
    // message moves position. Dropping the leading empty text block would shift
    // the signed thinking block from index 1 to 0 -> "thinking blocks ... cannot
    // be modified". The empty text block must be kept.
    const messages: Message[] = [
      { role: "user", content: "hi" },
      {
        role: "assistant",
        content: [
          { type: "text", text: "" },
          { type: "thinking", text: "reasoning", signature: "sig-abc" },
          { type: "tool_call", id: "toolu_1", name: "read_file", args: { filePath: "a.ts" } },
        ],
      },
    ];

    const { messages: out } = toAnthropicMessages(messages);
    const content = out[1]?.content as unknown as Array<Record<string, unknown>>;
    expect(content.map((b) => b.type)).toEqual(["text", "thinking", "tool_use"]);
    expect(content[1]).toEqual({ type: "thinking", thinking: "reasoning", signature: "sig-abc" });
  });

  it("keeps empty text before a signed block in settled history only when replaying it", () => {
    const messages: Message[] = [
      { role: "user", content: "one" },
      {
        role: "assistant",
        content: [
          { type: "text", text: "" },
          { type: "thinking", text: "reasoning", signature: "sig-abc" },
          { type: "text", text: "" },
          { type: "thinking", text: "unsigned" },
          { type: "text", text: "answer" },
        ],
      },
      { role: "user", content: "two" },
    ];
    const kept = toAnthropicMessages(messages, undefined, { preserveSignedHistory: true });
    expect(kept.messages[1]?.content).toEqual([
      { type: "text", text: "" },
      { type: "thinking", thinking: "reasoning", signature: "sig-abc" },
      { type: "text", text: "answer" },
    ]);
    expect(toAnthropicMessages(messages).messages[1]?.content).toEqual([
      { type: "text", text: "answer" },
    ]);
  });

  it("keeps an error tool_result text-only and moves its image after it", () => {
    const messages: Message[] = [
      { role: "user", content: "shot" },
      {
        role: "assistant",
        content: [{ type: "tool_call", id: "toolu_e", name: "screenshot", args: {} }],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool_result",
            toolCallId: "toolu_e",
            isError: true,
            content: [
              { type: "text", text: "page errored" },
              { type: "image", mediaType: "image/png", data: "AAAA" },
            ],
          },
        ],
      },
    ];

    const { messages: out } = toAnthropicMessages(messages);
    expect(out.at(-1)?.content).toEqual([
      {
        type: "tool_result",
        tool_use_id: "toolu_e",
        content: [{ type: "text", text: "page errored" }],
        is_error: true,
      },
      { type: "text", text: "Attachments from tool call toolu_e:" },
      { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } },
    ]);
  });

  it("keeps empty text before a redacted_thinking (raw) block", () => {
    const messages: Message[] = [
      {
        role: "assistant",
        content: [
          { type: "text", text: "" },
          { type: "raw", data: { type: "redacted_thinking", data: "encrypted" } },
          { type: "tool_call", id: "toolu_2", name: "read_file", args: { filePath: "b.ts" } },
        ],
      },
    ];

    const { messages: out } = toAnthropicMessages(messages);
    const content = out[0]?.content as unknown as Array<Record<string, unknown>>;
    expect(content.map((b) => b.type)).toEqual(["text", "redacted_thinking", "tool_use"]);
  });

  it("drops foreign raw blocks (e.g. Codex reasoning) Anthropic would reject", () => {
    const messages: Message[] = [
      {
        role: "assistant",
        content: [
          {
            type: "raw",
            data: { type: "reasoning", id: "rs_1", encrypted_content: "abc", summary: [] },
          },
          { type: "text", text: "answer" },
          { type: "tool_call", id: "toolu_3", name: "read_file", args: { filePath: "c.ts" } },
        ],
      },
    ];

    const { messages: out } = toAnthropicMessages(messages);
    const content = out[0]?.content as unknown as Array<Record<string, unknown>>;
    expect(content.map((b) => b.type)).toEqual(["text", "tool_use"]);
  });

  it("still strips empty text blocks when no thinking block is present", () => {
    const messages: Message[] = [
      {
        role: "assistant",
        content: [
          { type: "text", text: "" },
          { type: "text", text: "real answer" },
        ],
      },
    ];

    const { messages: out } = toAnthropicMessages(messages);
    const content = out[0]?.content as unknown as Array<Record<string, unknown>>;
    expect(content).toEqual([{ type: "text", text: "real answer" }]);
  });

  it("strips empty text blocks that come after the last thinking block", () => {
    const messages: Message[] = [
      {
        role: "assistant",
        content: [
          { type: "thinking", text: "reasoning", signature: "sig-xyz" },
          { type: "text", text: "answer" },
          { type: "text", text: "" },
        ],
      },
    ];

    const { messages: out } = toAnthropicMessages(messages);
    const content = out[0]?.content as unknown as Array<Record<string, unknown>>;
    expect(content.map((b) => b.type)).toEqual(["thinking", "text"]);
  });

  it("converts unsigned thinking blocks to text instead of dropping them", () => {
    // Cross-provider (GLM/OpenAI) or aborted-stream thinking has no signature.
    // Anthropic rejects empty signatures, so preserve the reasoning as text
    // rather than discarding the content.
    const messages: Message[] = [
      {
        role: "assistant",
        content: [
          { type: "thinking", text: "unsigned reasoning" },
          { type: "text", text: "answer" },
        ],
      },
    ];

    const { messages: out } = toAnthropicMessages(messages);
    const content = out[0]?.content as unknown as Array<Record<string, unknown>>;
    expect(content).toEqual([
      { type: "text", text: "unsigned reasoning" },
      { type: "text", text: "answer" },
    ]);
  });

  it("drops unsigned thinking blocks that carry no text", () => {
    const messages: Message[] = [
      {
        role: "assistant",
        content: [
          { type: "thinking", text: "" },
          { type: "text", text: "answer" },
        ],
      },
    ];

    const { messages: out } = toAnthropicMessages(messages);
    const content = out[0]?.content as unknown as Array<Record<string, unknown>>;
    expect(content).toEqual([{ type: "text", text: "answer" }]);
  });

  it("does not treat unsigned thinking as position-sensitive (empty text still stripped)", () => {
    const messages: Message[] = [
      {
        role: "assistant",
        content: [
          { type: "text", text: "" },
          { type: "thinking", text: "unsigned" },
          { type: "text", text: "answer" },
        ],
      },
    ];

    const { messages: out } = toAnthropicMessages(messages);
    const content = out[0]?.content as unknown as Array<Record<string, unknown>>;
    // Leading empty text is dropped because the following thinking block is
    // unsigned (becomes text) and imposes no positional constraint.
    expect(content).toEqual([
      { type: "text", text: "unsigned" },
      { type: "text", text: "answer" },
    ]);
  });

  it("preserves signed thinking across every assistant turn in the active trajectory", () => {
    // A multi-step tool loop has no user message between steps, so every
    // assistant turn from the last user message forward is part of the same
    // active trajectory and must keep its signed thinking (cookbook rule).
    const messages: Message[] = [
      { role: "user", content: "go" },
      {
        role: "assistant",
        content: [
          { type: "thinking", text: "step one reasoning", signature: "sig-1" },
          { type: "tool_call", id: "call_1", name: "read_file", args: { filePath: "a.ts" } },
        ],
      },
      { role: "tool", content: [{ type: "tool_result", toolCallId: "call_1", content: "ok" }] },
      {
        role: "assistant",
        content: [
          { type: "thinking", text: "step two reasoning", signature: "sig-2" },
          { type: "tool_call", id: "call_2", name: "read_file", args: { filePath: "b.ts" } },
        ],
      },
      { role: "tool", content: [{ type: "tool_result", toolCallId: "call_2", content: "ok" }] },
      {
        role: "assistant",
        content: [
          { type: "thinking", text: "final reasoning", signature: "sig-3" },
          { type: "text", text: "done" },
        ],
      },
    ];

    const { messages: out } = toAnthropicMessages(messages);
    const assistants = out.filter((m) => m.role === "assistant");
    const [first, second, third] = assistants.map(
      (m) => m.content as unknown as Array<Record<string, unknown>>,
    );

    expect(first).toEqual([
      { type: "thinking", thinking: "step one reasoning", signature: "sig-1" },
      {
        type: "tool_use",
        id: "call_1",
        name: "read_file",
        input: { filePath: "a.ts" },
      },
    ]);
    expect(second?.[0]).toEqual({
      type: "thinking",
      thinking: "step two reasoning",
      signature: "sig-2",
    });
    expect(third).toEqual([
      { type: "thinking", thinking: "final reasoning", signature: "sig-3" },
      { type: "text", text: "done" },
    ]);
  });

  it("strips thinking from settled turns but preserves the post-user trajectory", () => {
    // Two trajectories separated by a real user message. The pre-user assistant
    // turns are settled history (thinking stripped, tool_use survives); the
    // post-user trajectory keeps signed thinking on every turn.
    const messages: Message[] = [
      { role: "user", content: "first" },
      {
        role: "assistant",
        content: [
          { type: "thinking", text: "settled reasoning", signature: "sig-old" },
          { type: "tool_call", id: "call_a", name: "read_file", args: { filePath: "a.ts" } },
        ],
      },
      { role: "tool", content: [{ type: "tool_result", toolCallId: "call_a", content: "ok" }] },
      {
        role: "assistant",
        content: [{ type: "thinking", text: "settled answer", signature: "sig-old2" }],
      },
      { role: "user", content: "second" },
      {
        role: "assistant",
        content: [
          { type: "thinking", text: "active reasoning", signature: "sig-new" },
          { type: "tool_call", id: "call_b", name: "read_file", args: { filePath: "b.ts" } },
        ],
      },
      { role: "tool", content: [{ type: "tool_result", toolCallId: "call_b", content: "ok" }] },
      {
        role: "assistant",
        content: [
          { type: "thinking", text: "active answer", signature: "sig-new2" },
          { type: "text", text: "done" },
        ],
      },
    ];

    const { messages: out } = toAnthropicMessages(messages);
    const assistants = out.filter((m) => m.role === "assistant");
    const contents = assistants.map((m) => m.content as unknown as Array<Record<string, unknown>>);

    // Settled trajectory: thinking stripped (tool_use survives on the first;
    // the second is thinking-only so it is dropped entirely).
    expect(contents[0]?.map((b) => b.type)).toEqual(["tool_use"]);
    // The thinking-only settled turn collapses to nothing and is skipped, so the
    // next assistant content is the active trajectory's first turn.
    expect(contents[1]).toEqual([
      { type: "thinking", thinking: "active reasoning", signature: "sig-new" },
      {
        type: "tool_use",
        id: "call_b",
        name: "read_file",
        input: { filePath: "b.ts" },
      },
    ]);
    expect(contents[2]).toEqual([
      { type: "thinking", thinking: "active answer", signature: "sig-new2" },
      { type: "text", text: "done" },
    ]);
  });

  it("keeps the run's thinking across a runtime notice so the cached prefix holds", () => {
    // goals-vs-coder bench: notices ("a worker finished", diagnostics) are
    // user-role messages. Counting them as a new turn stripped every earlier
    // thinking block in the run, changing the wire prefix: 7 of 427 calls
    // re-wrote their cached history, all right after a notice.
    const turn = (notice: Message): Message[] => [
      { role: "user", content: "build it" },
      {
        role: "assistant",
        content: [
          { type: "thinking", text: "plan", signature: "sig-1" },
          { type: "tool_call", id: "call_a", name: "bash", args: { command: "ls" } },
        ],
      },
      { role: "tool", content: [{ type: "tool_result", toolCallId: "call_a", content: "ok" }] },
      notice,
    ];
    const firstAssistant = (messages: Message[]) =>
      toAnthropicMessages(messages).messages.find((m) => m.role === "assistant")?.content;

    const notice = markContinuesTurn<Message>({ role: "user", content: "worker done" });
    expect(firstAssistant(turn(notice))).toEqual([
      { type: "thinking", thinking: "plan", signature: "sig-1" },
      { type: "tool_use", id: "call_a", name: "bash", input: { command: "ls" } },
    ]);
    // A real user message still settles the turn.
    expect(firstAssistant(turn({ role: "user", content: "now test it" }))).toEqual([
      { type: "tool_use", id: "call_a", name: "bash", input: { command: "ls" } },
    ]);
  });

  it("strips redacted_thinking (raw) from settled assistant turns", () => {
    const messages: Message[] = [
      { role: "user", content: "go" },
      {
        role: "assistant",
        content: [
          { type: "raw", data: { type: "redacted_thinking", data: "encrypted" } },
          { type: "tool_call", id: "c1", name: "read_file", args: { filePath: "a" } },
        ],
      },
      { role: "tool", content: [{ type: "tool_result", toolCallId: "c1", content: "ok" }] },
      { role: "user", content: "again" },
      { role: "assistant", content: [{ type: "text", text: "done" }] },
    ];

    const { messages: out } = toAnthropicMessages(messages);
    const first = out.filter((m) => m.role === "assistant")[0]?.content as unknown as Array<
      Record<string, unknown>
    >;
    expect(first.map((b) => b.type)).toEqual(["tool_use"]);
  });

  it("downgrades a whitespace-only signature to a text block (interrupted-stream guard)", () => {
    // A signature_delta that never fully arrived can leave a blank/whitespace
    // signature. Sending it as a real thinking block triggers Anthropic's
    // "cannot be modified" rejection, so it must become plain text.
    const messages: Message[] = [
      {
        role: "assistant",
        content: [
          { type: "thinking", text: "partial reasoning", signature: "   " },
          { type: "text", text: "answer" },
        ],
      },
    ];

    const { messages: out } = toAnthropicMessages(messages);
    const content = out[0]?.content as unknown as Array<Record<string, unknown>>;
    expect(content).toEqual([
      { type: "text", text: "partial reasoning" },
      { type: "text", text: "answer" },
    ]);
  });

  // Baseline #20 (empty-parts): Anthropic rejects empty text blocks with a 400
  // ("text content blocks must be non-empty"). The serializer must never emit one.
  it("drops a user message whose string content is empty (case A)", () => {
    const messages: Message[] = [
      { role: "user", content: "hi" },
      { role: "assistant", content: [{ type: "text", text: "prev" }] },
      { role: "user", content: "" },
    ];
    const { messages: out } = toAnthropicMessages(messages);
    // The empty user turn is gone; the real ones survive.
    expect(out.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(out[0]?.content).toBe("hi");
  });

  it("filters empty text parts from a user content array (case B)", () => {
    const messages: Message[] = [
      {
        role: "user",
        content: [
          { type: "text", text: "" },
          { type: "text", text: "real" },
        ],
      },
    ];
    const { messages: out } = toAnthropicMessages(messages);
    const content = out[0]?.content as unknown as Array<Record<string, unknown>>;
    expect(content).toEqual([{ type: "text", text: "real" }]);
  });

  it("drops a user message whose only text part is empty", () => {
    const messages: Message[] = [
      { role: "user", content: "first" },
      { role: "assistant", content: [{ type: "text", text: "ack" }] },
      { role: "user", content: [{ type: "text", text: "" }] },
    ];
    const { messages: out } = toAnthropicMessages(messages);
    expect(out.map((m) => m.role)).toEqual(["user", "assistant"]);
  });

  it("drops a settled assistant message with empty string content (case D)", () => {
    const messages: Message[] = [
      { role: "user", content: "hi" },
      { role: "assistant", content: "" },
      { role: "user", content: "next" },
    ];
    const { messages: out } = toAnthropicMessages(messages);
    // The empty assistant turn is dropped; both user turns remain.
    expect(out.map((m) => m.role)).toEqual(["user", "user"]);
    expect(out.map((m) => m.content)).toEqual(["hi", "next"]);
  });

  it("keeps whitespace-only user text intact (API accepts non-empty text)", () => {
    const messages: Message[] = [{ role: "user", content: [{ type: "text", text: "  \n " }] }];
    const { messages: out } = toAnthropicMessages(messages);
    const content = out[0]?.content as unknown as Array<Record<string, unknown>>;
    expect(content).toEqual([{ type: "text", text: "  \n " }]);
  });

  it("keeps a non-text user part (image) even with no text", () => {
    const messages: Message[] = [
      {
        role: "user",
        content: [
          { type: "text", text: "" },
          { type: "image", mediaType: "image/png", data: "abc" },
        ],
      },
    ];
    const { messages: out } = toAnthropicMessages(messages);
    const content = out[0]?.content as unknown as Array<Record<string, unknown>>;
    expect(content.map((b) => b.type)).toEqual(["image"]);
  });
});

describe("OpenAI transform", () => {
  it("keeps the whole system prompt literal, including the uncached marker", () => {
    const content = "Stable prompt\n\n<!-- uncached -->\nToday's date: 17 May 2026";
    const messages: Message[] = [
      { role: "system", content },
      { role: "user", content: "Hello" },
    ];

    expect(toOpenAIMessages(messages)).toEqual([
      { role: "system", content },
      { role: "user", content: "Hello" },
    ]);
  });

  // Baseline #5: `toolu_*` -> OpenAI must strip the FULL `toolu_` prefix. The old
  // `slice(5)` left the trailing underscore, producing `call__<id>` (double
  // underscore; lossy). Pairing must survive: the tool_result references the
  // same remapped id.
  it("remaps a toolu_ id to a single-underscore call_ id and preserves pairing", () => {
    const messages: Message[] = [
      {
        role: "assistant",
        content: [{ type: "tool_call", id: "toolu_01ABC", name: "bash", args: { cmd: "ls" } }],
      },
      {
        role: "tool",
        content: [{ type: "tool_result", toolCallId: "toolu_01ABC", content: "ok" }],
      },
    ];
    const out = toOpenAIMessages(messages) as unknown as Array<Record<string, unknown>>;
    const assistant = out.find((m) => m.role === "assistant") as {
      tool_calls: Array<{ id: string }>;
    };
    const toolMsg = out.find((m) => m.role === "tool") as { tool_call_id: string };
    expect(assistant.tool_calls[0]?.id).toBe("call_01ABC");
    expect(assistant.tool_calls[0]?.id).not.toContain("call__");
    // Pairing intact: the result points at the identical remapped id.
    expect(toolMsg.tool_call_id).toBe("call_01ABC");
  });

  it("passes through non-anthropic tool ids unchanged", () => {
    const messages: Message[] = [
      {
        role: "assistant",
        content: [{ type: "tool_call", id: "call_xyz", name: "bash", args: {} }],
      },
    ];
    const out = toOpenAIMessages(messages) as Array<{ tool_calls?: Array<{ id: string }> }>;
    expect(out[0]?.tool_calls?.[0]?.id).toBe("call_xyz");
  });
});

describe("toAnthropicThinking", () => {
  it("sends MiniMax M3.1 Flash adaptive thinking with its effort, never Anthropic's display", () => {
    for (const level of ["low", "medium", "high", "xhigh", "max"] as const) {
      expect(toAnthropicThinking(level, MAX_TOKENS, "MiniMax-M3.1-Flash")).toEqual({
        thinking: { type: "adaptive" },
        maxTokens: MAX_TOKENS,
        outputConfig: { effort: level },
      });
    }
  });

  // Opus 4.8 is no longer in ggcoder's model picker, but gg-ai is a standalone
  // library and Anthropic still serves that ID — keep the wire format correct.
  it("passes Anthropic adaptive effort levels through for Opus 5.6 / 5 (and legacy 4.8)", () => {
    for (const model of ["claude-opus-5-6", "claude-opus-5", "claude-opus-4-8"]) {
      for (const level of ["low", "medium", "high", "xhigh", "max"] as const) {
        const result = toAnthropicThinking(level, MAX_TOKENS, model);
        expect(result.outputConfig).toEqual({ effort: level });
        expect(result.thinking).toEqual({ type: "adaptive", display: "omitted" });
      }
    }
  });

  // Reasoning text is never rendered, and "summarized" slows output on
  // Haiku 5.5 (bench/h2h: 151 → 191 tok/s per request with "omitted").
  it.each([
    "claude-haiku-5-5",
    "claude-sonnet-5-6",
    "claude-sonnet-5",
    "claude-opus-5-6",
    "claude-fable-5-2",
    "claude-fable-5-1",
    "claude-mythos-5",
  ])("asks %s to omit thinking text", (model) => {
    expect(toAnthropicThinking("low", MAX_TOKENS, model).thinking).toEqual({
      type: "adaptive",
      display: "omitted",
    });
  });

  it.each([
    "claude-sonnet-5-6",
    "claude-sonnet-5.5",
    "claude-sonnet-5.6",
    "claude-haiku-5-5",
    "claude-haiku-5.5",
    // Fable/Mythos 5.x accept xhigh (platform.claude.com effort docs); it used
    // to be clamped to high.
    "claude-fable-5-2",
    "claude-fable-5-1",
    "claude-mythos-5-2",
    "claude-mythos-5-1",
  ])("passes every adaptive effort through for %s", (model) => {
    for (const level of ["low", "medium", "high", "xhigh", "max"] as const) {
      expect(toAnthropicThinking(level, MAX_TOKENS, model)).toEqual({
        thinking: { type: "adaptive", display: "omitted" },
        maxTokens: MAX_TOKENS,
        outputConfig: { effort: level },
      });
    }
  });

  it("clamps xhigh to high on adaptive Anthropic models that do not support xhigh", () => {
    expect(toAnthropicThinking("xhigh", MAX_TOKENS, "claude-sonnet-5").outputConfig).toEqual({
      effort: "high",
    });
    expect(toAnthropicThinking("max", MAX_TOKENS, "claude-sonnet-5").outputConfig).toEqual({
      effort: "max",
    });
  });

  it("treats the Fable and Mythos line as adaptive thinking models with xhigh and max", () => {
    // Anthropic's effort docs list xhigh and max on Fable 5 / 5.1 / 5.2 and Mythos 5.
    for (const model of [
      "claude-fable-5-2",
      "claude-fable-5-1",
      "claude-fable-5",
      "claude-mythos-5",
    ]) {
      const result = toAnthropicThinking("max", MAX_TOKENS, model);
      expect(result.outputConfig).toEqual({ effort: "max" });
      expect((result.thinking as { type: string }).type).toBe("adaptive");
      expect(toAnthropicThinking("xhigh", MAX_TOKENS, model).outputConfig).toEqual({
        effort: "xhigh",
      });
    }
  });

  it("keeps budget-based max_tokens within the model ceiling (no doubling)", () => {
    // An older, non-adaptive id takes the legacy budget path. max_tokens is the total response
    // envelope and must stay ≤ the ceiling (64K here); budget_tokens must be
    // strictly less than max_tokens. Previously this returned maxTokens +
    // budget (128K), which exceeds the provider's output-token cap.
    const CEILING = 64_000;
    for (const level of ["low", "medium", "high", "xhigh", "max", "ultra"] as const) {
      const result = toAnthropicThinking(level, CEILING, "claude-retired-model");
      expect(result.maxTokens).toBeLessThanOrEqual(CEILING);
      const budget = (result.thinking as { budget_tokens?: number }).budget_tokens!;
      expect(budget).toBeGreaterThan(0);
      expect(budget).toBeLessThan(result.maxTokens);
      // Visible output floor always reserved.
      expect(result.maxTokens - budget).toBeGreaterThanOrEqual(1024);
    }
  });
});

describe("toCodexReasoningEffort", () => {
  it.each(["gpt-6.3-astra", "gpt-6.2-sol"])("resolves %s Ultra without changing Max", (model) => {
    expect(toCodexReasoningEffort("ultra", model)).toBe("xhigh");
    expect(toCodexReasoningEffort("max", model)).toBe("max");
    expect(toCodexReasoningEffort("low", model)).toBe("low");
  });

  it("keeps the max fallback for catalogs without a multi-agent effort override", () => {
    expect(toCodexReasoningEffort("ultra", "gpt-6-sol")).toBe("max");
    expect(toCodexReasoningEffort("ultra", "gpt-5.6-sol")).toBe("max");
  });
});

describe("toOpenAIReasoningEffort", () => {
  it("clamps client-only max and ultra levels to OpenAI's xhigh effort", () => {
    expect(toOpenAIReasoningEffort("max", "gpt-5.5")).toBe("xhigh");
    expect(toOpenAIReasoningEffort("ultra", "gpt-6.2-sol")).toBe("xhigh");
  });
});

describe("effortForRequest", () => {
  it("clamps as before when the endpoint declared no ladder", () => {
    expect(effortForRequest("max", "deepseek-flash")).toBe("xhigh");
    expect(effortForRequest("high", "deepseek-flash", [])).toBe("high");
  });

  it("sends a declared rung unchanged, so max stays max", () => {
    const ladder = ["low", "high", "xhigh", "max"] as const;
    expect(effortForRequest("max", "deepseek-flash", ladder)).toBe("max");
    expect(effortForRequest("xhigh", "deepseek-flash", ladder)).toBe("xhigh");
    expect(effortForRequest("ultra", "deepseek-flash", ladder)).toBe("max");
  });

  it("falls to the nearest declared rung for one the endpoint doesn't list", () => {
    // Plan mode caps at medium; this endpoint has no medium.
    expect(effortForRequest("medium", "m", ["low", "high", "max"])).toBe("low");
    expect(effortForRequest("low", "m", ["high", "max"])).toBe("high");
  });
});

describe("toGlmReasoningEffort", () => {
  it("keeps max as max — GLM spells its top rung `max`, not xhigh", () => {
    expect(toGlmReasoningEffort("max")).toBe("max");
    // Only `ultra` has no GLM counterpart; everything else is server-declared
    // (`none, minimal, low, medium, high, xhigh, max`) and passes through.
    expect(toGlmReasoningEffort("ultra")).toBe("max");
    expect(toGlmReasoningEffort("xhigh")).toBe("xhigh");
    expect(toGlmReasoningEffort("low")).toBe("low");
  });
});

describe("video content transforms", () => {
  const videoMessage: Message[] = [
    {
      role: "user",
      content: [
        { type: "text", text: "What happens here?" },
        { type: "video", mediaType: "video/mp4", data: "AAAA" },
      ],
    },
  ];

  it("emits an Anthropic-style base64 video block (MiniMax M3)", () => {
    const result = toAnthropicMessages(videoMessage);
    expect(result.messages[0]!.content).toEqual([
      { type: "text", text: "What happens here?" },
      { type: "video", source: { type: "base64", media_type: "video/mp4", data: "AAAA" } },
    ]);
  });

  it("emits an OpenAI video_url content part (Moonshot/Kimi)", () => {
    const result = toOpenAIMessages(videoMessage);
    expect(result[0]!.content).toEqual([
      { type: "text", text: "What happens here?" },
      { type: "video_url", video_url: { url: "data:video/mp4;base64,AAAA" } },
    ]);
  });

  it("downgrades video to a text placeholder when the model lacks video support", () => {
    const downgraded = downgradeUnsupportedVideos(videoMessage, false);
    expect(downgraded[0]!.content).toEqual([
      { type: "text", text: "What happens here?" },
      { type: "text", text: "(video omitted: model does not support video)" },
    ]);
    // After downgrade, the Anthropic transform never sees a video block.
    const result = toAnthropicMessages(downgraded);
    expect(result.messages[0]!.content).toEqual([
      { type: "text", text: "What happens here?" },
      { type: "text", text: "(video omitted: model does not support video)" },
    ]);
  });

  it("keeps video untouched when the model supports it", () => {
    expect(downgradeUnsupportedVideos(videoMessage, true)).toEqual(videoMessage);
  });
});

describe("toOpenAITools strict sampling", () => {
  it("marks strictifiable tools strict and rewrites their parameters", () => {
    const tools: Tool[] = [
      {
        name: "read_file",
        description: "Read a file.",
        parameters: z.object({ filePath: z.string(), offset: z.number().optional() }),
      },
    ];
    const [first] = toOpenAITools(tools, { strict: true });
    if (first?.type !== "function") throw new Error("Expected a function tool");
    const wire = first.function;
    expect(wire.strict).toBe(true);
    const params = wire.parameters;
    expect(params).toHaveProperty("required", ["filePath", "offset"]);
    expect(params).toHaveProperty("additionalProperties", false);
    expect(params).toHaveProperty("properties.offset", {
      anyOf: [{ type: "number" }, { type: "null" }],
    });
  });

  it("silently falls back to the unmodified schema when strict is impossible", () => {
    const raw = {
      type: "object",
      properties: { mode: { oneOf: [{ type: "string" }, { type: "number" }] } },
      required: ["mode"],
    };
    const tools: Tool[] = [
      {
        name: "mcp_tool",
        description: "From an MCP server.",
        parameters: z.record(z.string(), z.unknown()),
        rawInputSchema: raw,
      },
    ];
    const [first] = toOpenAITools(tools, { strict: true });
    const wire = (first as { function: { strict?: boolean; parameters: Record<string, unknown> } })
      .function;
    expect(wire.strict).toBeUndefined();
    expect(wire.parameters).toEqual(raw);
  });

  it("leaves the wire format untouched when strict is not requested", () => {
    const [first] = toOpenAITools(exampleTools);
    const wire = (first as { function: { parameters: Record<string, unknown> } }).function;
    expect(wire).not.toHaveProperty("strict");
    expect(wire.parameters).toEqual(expect.objectContaining({ type: "object" }));
  });
});

describe("supportsStrictToolSampling", () => {
  it("enables strict tools only for the provider that documents them", () => {
    expect(supportsStrictToolSampling("openai")).toBe(true);
    expect(supportsStrictToolSampling("deepseek")).toBe(false);
    expect(supportsStrictToolSampling("glm")).toBe(false);
    expect(supportsStrictToolSampling("moonshot")).toBe(false);
  });
});

describe("toLocalReasoningEffort", () => {
  it("maps every above-high level onto the only top rung local servers know", () => {
    // Verified against Ollama 0.32: "xhigh" is rejected outright, "max" is not.
    expect(toLocalReasoningEffort("max")).toBe("max");
    expect(toLocalReasoningEffort("ultra")).toBe("max");
    expect(toLocalReasoningEffort("xhigh")).toBe("max");
  });

  it("passes the three universal levels through untouched", () => {
    expect(toLocalReasoningEffort("low")).toBe("low");
    expect(toLocalReasoningEffort("medium")).toBe("medium");
    expect(toLocalReasoningEffort("high")).toBe("high");
  });

  it("never emits xhigh, which no local server accepts", () => {
    const levels = ["low", "medium", "high", "xhigh", "max", "ultra"] as const;
    expect(levels.map((l) => toLocalReasoningEffort(l))).not.toContain("xhigh");
  });
});
