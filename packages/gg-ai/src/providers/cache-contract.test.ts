import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { stream } from "../stream.js";
import { providerRegistry } from "../provider-registry.js";
import type { Message, Provider, StreamOptions } from "../types.js";
import { PROVIDER_CACHE_CONTRACTS, providerCacheContract } from "./cache-contract.js";

interface WireRequest {
  url: string;
  headers: Headers;
  body: Record<string, unknown>;
}

const sse = (frames: unknown[], named = false): Response =>
  new Response(
    frames
      .map((frame) => {
        const data = typeof frame === "string" ? frame : JSON.stringify(frame);
        const event = named ? `event: ${(frame as { type: string }).type}\n` : "";
        return `${event}data: ${data}\n\n`;
      })
      .join(""),
    { status: 200, headers: { "content-type": "text/event-stream" } },
  );

/** A minimal successful reply in each wire format, chosen by the request URL. */
function reply(url: string): Response {
  const { pathname } = new URL(url);
  if (pathname.endsWith("/messages")) {
    return sse(
      [
        {
          type: "message_start",
          message: {
            id: "msg_1",
            type: "message",
            role: "assistant",
            model: "m",
            content: [],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 1, output_tokens: 0 },
          },
        },
        {
          type: "message_delta",
          delta: { stop_reason: "end_turn", stop_sequence: null },
          usage: { output_tokens: 1 },
        },
        { type: "message_stop" },
      ],
      true,
    );
  }
  if (pathname.endsWith("/chat/completions")) {
    return sse([
      {
        id: "c1",
        object: "chat.completion.chunk",
        created: 1,
        model: "m",
        choices: [{ index: 0, delta: { content: "ok" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      },
      "[DONE]",
    ]);
  }
  if (pathname.endsWith("/responses")) {
    return sse([
      {
        type: "response.completed",
        response: {
          id: "r1",
          status: "completed",
          output: [],
          usage: { input_tokens: 1, output_tokens: 1 },
        },
      },
    ]);
  }
  if (pathname.endsWith(":streamGenerateContent")) {
    return sse([
      {
        candidates: [{ content: { role: "model", parts: [{ text: "ok" }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
      },
    ]);
  }
  throw new Error(`cache-contract test has no fake reply for ${url}`);
}

function fakeWire(): WireRequest[] {
  const requests: WireRequest[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      requests.push({
        url,
        headers: new Headers(init?.headers),
        body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
      });
      return reply(url);
    }),
  );
  return requests;
}

const readTool = {
  name: "read",
  description: "Read a file",
  parameters: z.object({ path: z.string() }),
};

/** One step of a tool loop: the model reads a file and gets its text back. */
const toolStep = (n: number): Message[] => [
  {
    role: "assistant",
    content: [{ type: "tool_call", id: `call_${n}`, name: "read", args: { path: `${n}.txt` } }],
  },
  {
    role: "tool",
    content: [{ type: "tool_result", toolCallId: `call_${n}`, content: `file ${n}` }],
  },
];

const opening: Message[] = [
  { role: "system", content: "You are GG Coder." },
  { role: "user", content: "Read 1.txt and 2.txt, then summarize them." },
];

/** The request each turn of a growing tool loop sends: same history plus the last step. */
const LOOP: Message[][] = [
  opening,
  [...opening, ...toolStep(1)],
  [...opening, ...toolStep(1), ...toolStep(2)],
];

type Route = { label: string } & Pick<StreamOptions, "provider" | "model"> & Partial<StreamOptions>;

const MODELS: Partial<Record<Provider, string>> = {
  anthropic: "claude-sonnet-5-6",
  openai: "gpt-6.3-astra",
  xai: "grok-4.7",
  gemini: "gemini-3-flash-preview",
  moonshot: "kimi-k3",
};

const caching = Object.entries(PROVIDER_CACHE_CONTRACTS).filter(
  ([, contract]) => contract.caching !== "none",
);

const ROUTES: Route[] = [
  ...caching
    .filter(([provider]) => provider !== "openai")
    .map(([provider]) => ({
      label: provider,
      provider: provider as Provider,
      model: MODELS[provider as Provider] ?? "test-model",
    })),
  {
    label: "openai Responses (plan)",
    provider: "openai",
    model: "gpt-6.3-astra",
    accountId: "acct",
  },
  { label: "openai Responses (API key)", provider: "openai", model: "gpt-6.3-astra" },
  {
    label: "openai Chat Completions",
    provider: "openai",
    model: "gpt-6.3-astra",
    baseUrl: "https://openai-compatible.test/v1",
  },
];

/** Send every request of the loop on one route, the way AgentSession does. */
async function runLoop(route: Route): Promise<WireRequest[]> {
  const requests = fakeWire();
  const { label: _label, ...options } = route;
  for (const messages of LOOP) {
    await stream({
      apiKey: "test-key",
      transportSessionId: "session-1",
      promptCacheKey: "ggcoder:session-1",
      cacheRetention: "short",
      tools: [readTool],
      ...options,
      messages,
    }).response;
  }
  return requests;
}

/** Drop breakpoint markers and spell a plain-string message as its single text block. */
function withoutBreakpoints(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutBreakpoints);
  if (value === null || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (key === "cache_control") continue;
    out[key] = withoutBreakpoints(item);
  }
  if (typeof out.role === "string" && typeof out.content === "string") {
    out.content = [{ type: "text", text: out.content }];
  }
  return out;
}

/**
 * The cached prefix in wire order, one serialized entry per block. Anthropic
 * breakpoints move forward each request by design, so they're compared without
 * their markers (the markers themselves are checked below).
 */
function prefix(request: WireRequest): string[] {
  const { pathname } = new URL(request.url);
  const b = request.body;
  const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  if (pathname.endsWith("/messages")) {
    return [b.tools, b.system, ...list(b.messages)].map((part) =>
      JSON.stringify(withoutBreakpoints(part)),
    );
  }
  if (pathname.includes(":")) {
    return [b.systemInstruction, b.tools, ...list(b.contents)].map((part) => JSON.stringify(part));
  }
  if (pathname.endsWith("/responses")) {
    return [b.tools, ...list(b.input)].map((part) => JSON.stringify(part));
  }
  return [b.tools, ...list(b.messages)].map((part) => JSON.stringify(part));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("provider cache contracts", () => {
  it("declare how every registered provider caches, with no stale entries", () => {
    expect(Object.keys(PROVIDER_CACHE_CONTRACTS).sort()).toEqual(providerRegistry.list().sort());
    expect(providerCacheContract("palsu")).toBeUndefined();
    expect(providerCacheContract("toString")).toBeUndefined();
    for (const contract of Object.values(PROVIDER_CACHE_CONTRACTS)) {
      expect(contract.requires.trim()).not.toBe("");
      if (contract.caching === "none") expect(contract.liveCheck).toBe(false);
    }
  });

  it.each(ROUTES.map((route) => [route.label, route] as const))(
    "%s keeps the cached prefix append-only across a tool loop",
    async (_label, route) => {
      const requests = await runLoop(route);
      expect(requests).toHaveLength(LOOP.length);
      for (let i = 1; i < requests.length; i++) {
        const before = prefix(requests[i - 1]!);
        const after = prefix(requests[i]!);
        expect(after.length).toBeGreaterThan(before.length);
        expect(after.slice(0, before.length)).toEqual(before);
      }
    },
  );
});

describe("cache-critical request fields", () => {
  it("anthropic marks the system prefix, the last tool and the last message", async () => {
    const requests = await runLoop({
      label: "anthropic",
      provider: "anthropic",
      model: "claude-sonnet-5-6",
    });
    for (const { body } of requests) {
      const system = body.system as Array<Record<string, unknown>>;
      const tools = body.tools as Array<Record<string, unknown>>;
      const messages = body.messages as Array<{ content: Array<Record<string, unknown>> }>;
      expect(system[0]?.cache_control).toBeDefined();
      expect(tools.at(-1)?.cache_control).toBeDefined();
      expect(messages.at(-1)?.content.at(-1)?.cache_control).toBeDefined();
    }
  });

  it.each([
    ["plan", { accountId: "acct" }],
    ["API key", {}],
  ] as const)(
    "openai Responses (%s) sends session-id, prompt_cache_key and the system prompt first in input",
    async (_label, extra) => {
      const requests = await runLoop({
        label: "openai",
        provider: "openai",
        model: "gpt-6.3-astra",
        ...extra,
      });
      for (const { headers, body } of requests) {
        expect(headers.get("session-id")).toBe("session-1");
        expect(body.prompt_cache_key).toBe("ggcoder:session-1");
        expect(body).not.toHaveProperty("instructions");
        expect((body.input as unknown[])[0]).toEqual({
          role: "developer",
          content: [{ type: "input_text", text: "You are GG Coder." }],
        });
      }
    },
  );

  it("openai Chat Completions on GPT-5.6+ sends prompt_cache_key and prompt_cache_options", async () => {
    const requests = await runLoop({
      label: "openai chat",
      provider: "openai",
      model: "gpt-6.3-astra",
      baseUrl: "https://openai-compatible.test/v1",
    });
    for (const { body } of requests) {
      expect(body.prompt_cache_key).toBe("ggcoder:session-1");
      expect(body.prompt_cache_options).toEqual({ mode: "implicit", ttl: "30m" });
    }
  });

  it("xai sends prompt_cache_key and the x-grok-conv-id header", async () => {
    const requests = await runLoop({ label: "xai", provider: "xai", model: "grok-4.7" });
    for (const { headers, body } of requests) {
      expect(body.prompt_cache_key).toBe("ggcoder:session-1");
      expect(headers.get("x-grok-conv-id")).toBe("ggcoder:session-1");
    }
  });
});
