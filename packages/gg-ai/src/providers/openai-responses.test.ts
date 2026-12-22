import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { streamOpenAIResponses } from "./openai-responses.js";
import { stream } from "../stream.js";

function createSseResponse(events: Record<string, unknown>[]): Response {
  const body = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

describe("streamOpenAIResponses", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(["invalid_encrypted_content", undefined])(
    "recovers rejected reasoning (%s) without changing history",
    async (code) => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              error: {
                code,
                message:
                  "The encrypted content for item rs_old could not be verified. Reason: Encrypted content could not be decrypted or parsed.",
              },
            }),
            { status: 400 },
          ),
        )
        .mockResolvedValueOnce(createSseResponse([{ type: "response.completed", response: {} }]));
      vi.stubGlobal("fetch", fetchMock);
      const messages = [
        {
          role: "assistant" as const,
          content: [
            {
              type: "raw" as const,
              data: { type: "reasoning", id: "rs_old", encrypted_content: "ENC_OLD", summary: [] },
            },
            { type: "text" as const, text: "Keep this answer" },
            { type: "tool_call" as const, id: "call_1|fc_1", name: "read", args: {} },
          ],
        },
        {
          role: "tool" as const,
          content: [
            {
              type: "tool_result" as const,
              toolCallId: "call_1|fc_1",
              content: "Keep this result",
            },
          ],
        },
        { role: "user" as const, content: "Continue" },
      ];
      const original = structuredClone(messages);
      const result = streamOpenAIResponses({
        provider: "openai",
        model: "gpt-6.3-astra",
        apiKey: "test",
        messages,
      });
      await expect(result.response).resolves.toBeDefined();
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const first = JSON.parse(fetchMock.mock.calls[0][1].body);
      const second = JSON.parse(fetchMock.mock.calls[1][1].body);
      expect(first.input[0].type).toBe("reasoning");
      expect(second).toEqual({ ...first, input: first.input.slice(1) });
      expect(messages).toEqual(original);
    },
  );

  it.each([
    { status: 400, code: "invalid_encrypted_content", reasoning: true, attempts: 2 },
    { status: 400, code: "invalid_encrypted_content", reasoning: false, attempts: 1 },
    { status: 401, code: "invalid_encrypted_content", reasoning: true, attempts: 1 },
    { status: 400, code: "invalid_request_error", reasoning: true, attempts: 1 },
  ])(
    "bounds reasoning recovery: $status $code reasoning=$reasoning",
    async ({ status, code, reasoning, attempts }) => {
      const fetchMock = vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code, message: "Rejected" } }), { status }),
      );
      vi.stubGlobal("fetch", fetchMock);
      const result = streamOpenAIResponses({
        provider: "openai",
        model: "gpt-6.3-astra",
        apiKey: "test",
        messages: [
          ...(reasoning
            ? [
                {
                  role: "assistant" as const,
                  content: [
                    {
                      type: "raw" as const,
                      data: { type: "reasoning", id: "rs_old", encrypted_content: "ENC" },
                    },
                  ],
                },
              ]
            : []),
          { role: "user", content: "Continue" },
        ],
      });
      await expect(result.response).rejects.toMatchObject({
        statusCode: status,
        message: "Rejected",
      });
      expect(fetchMock).toHaveBeenCalledTimes(attempts);
    },
  );

  it.each([
    { model: "gpt-6-luna-fast", tier: "priority" },
    { model: "gpt-6.2-sol-fast", tier: "priority" },
    { model: "gpt-6.1-terra-fast", tier: "priority" },
    { model: "gpt-6-luna", tier: undefined },
  ])("sends Codex Fast mode as service_tier priority: $model", async ({ model, tier }) => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      createSseResponse([{ type: "response.completed", response: {} }]),
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = stream({
      provider: "openai",
      model,
      apiKey: "test",
      accountId: "acct",
      messages: [{ role: "user", content: "hi" }],
    });
    await result.response;
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1].body));
    expect(body.model).toBe(model.replace(/-fast$/, ""));
    expect(body.service_tier).toBe(tier);
  });

  it("preserves streamed function call arguments", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.output_item.added",
            item: { type: "function_call", call_id: "call_1", id: "item_1", name: "bash" },
          },
          {
            type: "response.function_call_arguments.delta",
            item_id: "item_1",
            delta: '{"command":"echo ok"}',
          },
          {
            type: "response.output_item.done",
            item: { type: "function_call", call_id: "call_1", id: "item_1" },
          },
          {
            type: "response.completed",
            response: { usage: { input_tokens: 10, output_tokens: 5 } },
          },
        ]),
      ),
    );

    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
    });

    const events = [];
    for await (const event of result) events.push(event);

    await expect(result.response).resolves.toMatchObject({
      message: {
        content: [
          {
            type: "tool_call",
            id: "call_1|item_1",
            name: "bash",
            args: { command: "echo ok" },
          },
        ],
      },
      stopReason: "tool_use",
    });
    expect(events).toContainEqual({
      type: "toolcall_done",
      id: "call_1|item_1",
      name: "bash",
      args: { command: "echo ok" },
    });
  });

  it("sanitizes continued-session tool call IDs for Codex input", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.completed",
            response: { usage: { input_tokens: 10, output_tokens: 5 } },
          },
        ]),
      ),
    );

    const fetchMock = vi.mocked(fetch);
    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [
        {
          role: "assistant",
          content: [{ type: "tool_call", id: "fc_tasks:153", name: "tasks", args: {} }],
        },
        {
          role: "tool",
          content: [{ type: "tool_result", toolCallId: "fc_tasks:153", content: "done" }],
        },
      ],
      apiKey: "token",
      accountId: "acct",
    });

    for await (const _event of result) {
      /* consume */
    }

    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as { input: unknown[] };
    expect(body.input).toContainEqual(
      expect.objectContaining({
        type: "function_call",
        id: "fc_tasks_153",
        call_id: "fc_tasks_153",
      }),
    );
    expect(body.input).toContainEqual(
      expect.objectContaining({ type: "function_call_output", call_id: "fc_tasks_153" }),
    );
  });

  it.each([undefined, "acct"])(
    "keeps colliding call and item IDs stable on retry (account %s)",
    async (accountId) => {
      const ids = ["toolu_a:b", "fc_a_b_2", "a.b", "fc_a_b", "fc_a_b_3", "call|fc_call"];
      const expected = ["fc_a_b", "fc_a_b_2", "fc_a_b_3", "fc_a_b_4", "fc_a_b_3_2", "fc_call_2"];
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: { code: "invalid_encrypted_content" } }), {
            status: 400,
          }),
        )
        .mockResolvedValueOnce(createSseResponse([{ type: "response.completed", response: {} }]));
      vi.stubGlobal("fetch", fetchMock);
      await streamOpenAIResponses({
        provider: "openai",
        model: "gpt-5.4",
        apiKey: "test",
        accountId,
        messages: [
          {
            role: "assistant",
            content: [
              {
                type: "raw",
                data: {
                  type: "reasoning",
                  id: "rs_1",
                  encrypted_content: "encrypted",
                  summary: [],
                },
              },
              ...ids.map((id) => ({ type: "tool_call" as const, id, name: "read", args: {} })),
            ],
          },
          {
            role: "tool",
            content: ids.map((toolCallId) => ({
              type: "tool_result" as const,
              toolCallId,
              content: "ok",
            })),
          },
        ],
      }).response;
      const first = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(first.input.shift().type).toBe("reasoning");
      for (const [i, call_id] of expected.entries()) {
        expect(first.input[i]).toMatchObject({
          id: i === ids.length - 1 ? "fc_call" : call_id,
          call_id,
        });
        expect(first.input[i + ids.length]).toMatchObject({
          type: "function_call_output",
          call_id,
        });
      }
      expect(fetchMock.mock.calls[1][1].body).toBe(JSON.stringify(first));
    },
  );

  it("does not send an output token cap because the ChatGPT Codex backend rejects it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.completed",
            response: { usage: { input_tokens: 10, output_tokens: 5 } },
          },
        ]),
      ),
    );

    const fetchMock = vi.mocked(fetch);
    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
      maxTokens: 16384,
    });

    for await (const _event of result) {
      // consume stream
    }

    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as Record<
      string,
      unknown
    >;
    expect(body.max_output_tokens).toBeUndefined();
    expect(body.max_completion_tokens).toBeUndefined();
    expect(body.max_tokens).toBeUndefined();
    await expect(result.response).resolves.toMatchObject({
      usage: { inputTokens: 10, outputTokens: 5 },
    });
  });

  it.each([
    ["gpt-5.5", "medium", "medium"],
    ["gpt-5.5", "high", "high"],
    ["gpt-5.5", "xhigh", "xhigh"],
    ["gpt-6-sol", "ultra", "max"],
    ["gpt-6.3-astra", "ultra", "xhigh"],
    ["gpt-6.2-sol", "ultra", "xhigh"],
    ["gpt-6.1-terra", "ultra", "xhigh"],
    ["gpt-6.3-astra", "max", "max"],
    ["gpt-6.2-sol", "max", "max"],
  ] as const)(
    "maps %s %s to %s reasoning effort through Codex transport",
    async (model, thinking, effort) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          createSseResponse([
            {
              type: "response.completed",
              response: { usage: { input_tokens: 1, output_tokens: 1 } },
            },
          ]),
        ),
      );

      const fetchMock = vi.mocked(fetch);
      const result = streamOpenAIResponses({
        provider: "openai",
        model,
        messages: [{ role: "user", content: "hi" }],
        apiKey: "token",
        accountId: "acct",
        thinking,
      });

      for await (const _event of result) {
        /* consume */
      }

      const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as Record<
        string,
        { effort?: string }
      >;
      expect(body.reasoning).toMatchObject({ effort });
    },
  );

  it("keeps hosted search outside the plan namespace and ranks citations ahead of other sources", async () => {
    const filters = { allowed_domains: ["example.com"] };
    const search = {
      type: "web_search_call",
      id: "ws_1",
      status: "completed",
      action: {
        type: "search",
        sources: [{ url: "https://example.com/extra" }, { url: "https://example.com/docs" }],
      },
    };
    const message = {
      type: "message",
      id: "msg_1",
      content: [
        {
          type: "output_text",
          annotations: [{ type: "url_citation", url: "https://example.com/docs", title: "Docs" }],
        },
      ],
    };
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      createSseResponse([
        { type: "response.output_item.done", item: search },
        { type: "response.completed", response: { output: [search, message] } },
      ]),
    );
    const response = await streamOpenAIResponses({
      provider: "openai",
      model: "gpt-6.3-astra",
      apiKey: "token",
      accountId: "acct",
      messages: [{ role: "user", content: "find the docs" }],
      serverTools: [{ type: "web_search", name: "web_search", filters }],
      toolChoice: "required",
      fetch,
    }).response;
    const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
    expect(body.tools).toEqual([{ type: "web_search", filters }]);
    expect(body.tool_choice).toBe("required");
    expect(body.include).toContain("web_search_call.action.sources");
    expect(response.webSearchSources).toEqual([
      { title: "Docs", url: "https://example.com/docs" },
      { title: "https://example.com/extra", url: "https://example.com/extra" },
    ]);
    expect(response.usage.serverToolUse).toEqual({ webSearchRequests: 1 });
  });

  it.each(["plan", "key"])("does not attach hosted search to ordinary %s turns", async (route) => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      createSseResponse([{ type: "response.completed", response: {} }]),
    );
    await streamOpenAIResponses({
      provider: "openai",
      model: "gpt-6.3-astra",
      apiKey: "token",
      accountId: route === "plan" ? "acct" : undefined,
      messages: [{ role: "user", content: "hello" }],
      webSearch: true,
      fetch,
    }).response;
    const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
    expect(body.tools).toBeUndefined();
    expect(body.include).not.toContain("web_search_call.action.sources");
  });

  it("sends the ChatGPT plan request to the public Responses API with GG Coder's own identity", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.completed",
            response: { usage: { input_tokens: 1, output_tokens: 1 } },
          },
        ]),
      ),
    );

    const fetchMock = vi.mocked(fetch);
    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [
        { role: "system", content: "You are GG Coder." },
        { role: "user", content: "hi" },
        {
          role: "assistant",
          content: [{ type: "tool_call", id: "call_1|fc_1", name: "read", args: {} }],
        },
        {
          role: "tool",
          content: [{ type: "tool_result", toolCallId: "call_1|fc_1", content: "ok" }],
        },
      ],
      apiKey: "token",
      accountId: "acct",
      transportSessionId: "transport 1",
      maxTokens: 999,
      temperature: 0.2,
      promptCacheKey: "cache family 1",
      cacheRetention: "long",
      tools: [
        { name: "read", description: "Read a file", parameters: z.object({ path: z.string() }) },
      ],
    });

    for await (const _event of result) {
      /* consume */
    }

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(headers).toMatchObject({ Authorization: "Bearer token" });
    expect(headers["User-Agent"]).toMatch(/^ggcoder/);
    for (const codexHeader of [
      "originator",
      "version",
      "chatgpt-account-id",
      "session_id",
      "x-client-request-id",
      "OpenAI-Beta",
      "Content-Encoding",
      "X-OpenAI-Internal-Codex-Responses-Lite",
    ]) {
      expect(headers, codexHeader).not.toHaveProperty(codexHeader);
    }
    // Plan requests only reuse the prompt cache with a stable session header.
    expect(headers["session-id"]).toBe("transport 1");
    expect(body).toMatchObject({
      model: "gpt-5.5",
      store: false,
      stream: true,
      include: ["reasoning.encrypted_content"],
      prompt_cache_key: "cache family 1",
      parallel_tool_calls: true,
    });
    // Fields the plan route rejects.
    for (const field of [
      "temperature",
      "max_output_tokens",
      "max_tokens",
      "prompt_cache_retention",
      "previous_response_id",
      "metadata",
      "user",
    ]) {
      expect(body, field).not.toHaveProperty(field);
    }
    // Function tools go in a namespace, and replayed calls name it.
    expect(body.tools).toEqual([
      expect.objectContaining({
        type: "namespace",
        name: "gg",
        tools: [expect.objectContaining({ type: "function", name: "read" })],
      }),
    ]);
    const input = body.input as Array<Record<string, unknown>>;
    expect(input.find((item) => item.type === "function_call")).toMatchObject({
      name: "read",
      namespace: "gg",
    });
    expect(input.some((item) => item.role === "system")).toBe(false);
    // The system prompt leads the input as a developer message so it is cached.
    expect(body).not.toHaveProperty("instructions");
    expect(input[0]).toEqual({
      role: "developer",
      content: [{ type: "input_text", text: "You are GG Coder." }],
    });
  });

  it("sends an API-key request with top-level tools and the caller's temperature", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.completed",
            response: { usage: { input_tokens: 1, output_tokens: 1 } },
          },
        ]),
      ),
    );
    const fetchMock = vi.mocked(fetch);
    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "sk-key",
      temperature: 0.2,
      tools: [
        { name: "read", description: "Read a file", parameters: z.object({ path: z.string() }) },
      ],
    });
    for await (const _event of result) {
      /* consume */
    }
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(body.temperature).toBe(0.2);
    expect(body.tools).toEqual([expect.objectContaining({ type: "function", name: "read" })]);
  });

  it("sends large request bodies as plain JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.completed",
            response: { usage: { input_tokens: 1, output_tokens: 1 } },
          },
        ]),
      ),
    );
    const longMessage = "const plainRequestPayload = true;\n".repeat(4_000);
    const fetchMock = vi.mocked(fetch);
    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-6.2-sol",
      messages: [{ role: "user", content: longMessage }],
      apiKey: "test-credential",
      accountId: "acct",
    });
    for await (const _event of result) {
      /* consume */
    }
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(typeof init.body).toBe("string");
    const body = JSON.parse(init.body as string) as {
      input: Array<{ content: Array<{ text: string }> }>;
    };
    expect(body.input[0]?.content[0]?.text).toBe(longMessage);
  });

  it.each(["auto", "none", "required"] as const)(
    "forwards the %s Codex tool choice",
    async (toolChoice) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          createSseResponse([
            {
              type: "response.completed",
              response: { usage: { input_tokens: 1, output_tokens: 1 } },
            },
          ]),
        ),
      );
      const fetchMock = vi.mocked(fetch);
      const result = streamOpenAIResponses({
        provider: "openai",
        model: "gpt-5.5",
        messages: [{ role: "user", content: "hi" }],
        apiKey: "token",
        accountId: "acct",
        toolChoice,
        ...(toolChoice === "required"
          ? {
              tools: [
                {
                  name: "read",
                  description: "read",
                  parameters: z.object({}),
                },
              ],
            }
          : {}),
      });
      for await (const _event of result) {
        /* consume */
      }
      const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as Record<
        string,
        unknown
      >;
      expect(body.tool_choice).toBe(toolChoice);
      if (toolChoice !== "required") expect(body.tools).toBeUndefined();
    },
  );

  it("defaults to auto when no tools or tool choice are configured", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.completed",
            response: { usage: { input_tokens: 1, output_tokens: 1 } },
          },
        ]),
      ),
    );
    const fetchMock = vi.mocked(fetch);
    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
    });
    for await (const _event of result) {
      /* consume */
    }
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as Record<
      string,
      unknown
    >;
    expect(body.tool_choice).toBe("auto");
    expect(body.tools).toBeUndefined();
  });

  it("rejects named Codex tool selection locally", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
      toolChoice: { name: "read" },
    });
    await expect(result.response).rejects.toThrow("does not support selecting the named tool");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects required tool choice locally when no tools exist", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
      toolChoice: "required",
    });
    await expect(result.response).rejects.toThrow("when no tools are configured");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    {
      details: { cached_tokens: 0, cache_write_tokens: 0 },
      expected: { cacheRead: 0, cacheWrite: 0 },
    },
    { details: { cache_write_tokens: 4 }, expected: { cacheWrite: 4 } },
    { details: { cached_tokens: null }, expected: {} },
    { details: undefined, expected: {} },
  ])(
    "preserves reported OpenAI zeros but not missing counters: $details",
    async ({ details, expected }) => {
      const usage = { input_tokens: 20, output_tokens: 2, input_tokens_details: details };
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => createSseResponse([{ type: "response.completed", response: { usage } }])),
      );
      const result = streamOpenAIResponses({
        provider: "openai",
        model: "gpt-5.4",
        apiKey: "test",
        messages: [{ role: "user", content: "hi" }],
      });
      expect((await result.response).usage).toStrictEqual({
        inputTokens: 20 - (details?.cache_write_tokens ?? 0),
        outputTokens: 2,
        ...expected,
      });
    },
  );

  it("reports GPT-5.6 cache reads and writes separately from uncached input", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.completed",
            response: {
              usage: {
                input_tokens: 4096,
                output_tokens: 8,
                input_tokens_details: { cached_tokens: 2048, cache_write_tokens: 1024 },
              },
            },
          },
        ]),
      ),
    );

    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-6-luna",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
    });

    for await (const _event of result) {
      /* consume */
    }

    await expect(result.response).resolves.toMatchObject({
      usage: { inputTokens: 1024, outputTokens: 8, cacheRead: 2048, cacheWrite: 1024 },
    });
  });

  it.each([
    ["gpt-5.5", "none"],
    ["gpt-6-luna", "low"],
    ["gpt-6.2-sol", "low"],
    ["gpt-6.3-astra", "low"],
    ["gpt-5.6-terra", "low"],
  ])("uses a supported default effort for %s without explicit thinking", async (model, effort) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.completed",
            response: { usage: { input_tokens: 1, output_tokens: 1 } },
          },
        ]),
      ),
    );
    const result = streamOpenAIResponses({
      provider: "openai",
      model,
      messages: [{ role: "user", content: "Rewrite this prompt" }],
      apiKey: "test-key",
      accountId: "acct",
    });
    await result;
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0]?.[1]?.body as string);
    expect(body.reasoning.effort).toBe(effort);
  });

  it("sends the GPT-6 request shape: parallel tool calls, low verbosity, no Codex extras", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.completed",
            response: { usage: { input_tokens: 1, output_tokens: 1 } },
          },
        ]),
      ),
    );

    const fetchMock = vi.mocked(fetch);
    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-6-luna",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
      thinking: "low",
    });

    for await (const _event of result) {
      /* consume */
    }

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(init.headers).not.toHaveProperty("X-OpenAI-Internal-Codex-Responses-Lite");
    expect(body).toMatchObject({
      model: "gpt-6-luna",
      parallel_tool_calls: true,
      reasoning: { effort: "low", summary: "auto" },
      text: { verbosity: "low" },
    });
    expect(body.reasoning).not.toHaveProperty("context");
  });

  it("sends tools without strict schemas when strictTools is false", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.completed",
            response: { usage: { input_tokens: 1, output_tokens: 1 } },
          },
        ]),
      ),
    );
    const tools = [
      {
        name: "read",
        description: "Read a file",
        parameters: z.object({ file_path: z.string(), limit: z.number().optional() }),
      },
    ];
    const send = async (strictTools: boolean | undefined): Promise<Record<string, unknown>> => {
      const result = streamOpenAIResponses({
        provider: "openai",
        model: "gpt-6.3-astra",
        messages: [{ role: "user", content: "hi" }],
        apiKey: "token",
        tools,
        ...(strictTools === undefined ? {} : { strictTools }),
      });
      for await (const _event of result) {
        /* consume */
      }
      const [, init] = vi.mocked(fetch).mock.calls.at(-1) as [string, RequestInit];
      return (JSON.parse(init.body as string) as { tools: Record<string, unknown>[] }).tools[0]!;
    };

    const strict = await send(undefined);
    const loose = await send(false);

    expect(strict.strict).toBe(true);
    expect((strict.parameters as { required: string[] }).required).toEqual(["file_path", "limit"]);
    // Non-strict keeps optional fields optional, so calls omit them instead of
    // spelling each one out as null.
    expect(loose.strict).toBe(false);
    expect((loose.parameters as { required: string[] }).required).toEqual(["file_path"]);
  });

  it("passes a plain 400 through without plan guidance", async () => {
    const message =
      "Unsupported value: 'none' is not supported with the 'gpt-6-astra' model. Supported values are: 'low', 'medium', 'high', 'xhigh', and 'max'.";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: { message } }), { status: 400 })),
    );
    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-6.3-astra",
      messages: [{ role: "user", content: "Review this work" }],
      apiKey: "test-key",
      accountId: "acct",
    });
    await expect(result.response).rejects.toMatchObject({
      message,
      hint: undefined,
      statusCode: 400,
    });
  });

  it("surfaces JSON detail fields from Codex HTTP errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ detail: "Unsupported parameter: max_output_tokens" }), {
            status: 400,
            headers: { "content-type": "application/json", "x-oai-request-id": "req_123" },
          }),
      ),
    );

    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
    });

    await expect(result.response).rejects.toMatchObject({
      message: "Unsupported parameter: max_output_tokens",
      statusCode: 400,
      requestId: "req_123",
    });
  });

  it("replaces an HTML Codex HTTP error with a clean provider message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            '<html><head><meta name="viewport" content="width=device-width"></head></html>',
            {
              status: 500,
              headers: { "content-type": "text/html", "x-request-id": "req_html" },
            },
          ),
      ),
    );

    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-6.2-sol",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
    });

    await expect(result.response).rejects.toMatchObject({
      message: "The provider returned an HTML error page (HTTP 500) instead of an API response.",
      statusCode: 500,
      requestId: "req_html",
    });
  });
  it.each([
    ["subscription_sharing_usage_limit_exceeded", 429, /chatgpt\.com\/settings\/usage/],
    ["subscription_sharing_usage_unavailable", 503, /couldn't check/],
  ] as const)("maps the plan's %s error to a usage-limit stop", async (code, status, hint) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code, message: "Plan usage." } }), {
            status,
            headers: { "content-type": "application/json", "x-request-id": "req_usage" },
          }),
      ),
    );
    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
    });
    const err = await result.response.catch((e: unknown) => e);
    expect(err).toMatchObject({
      provider: "openai",
      statusCode: status,
      message: "ChatGPT usage limit reached",
      requestId: "req_usage",
    });
    expect((err as { hint: string }).hint).toMatch(hint);
    // OpenAI says not to infer a reset time from this code.
    expect((err as { resetsAt?: number }).resetsAt).toBeUndefined();
  });

  it("maps a plan usage limit that arrives mid-stream", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.failed",
            response: {
              error: { code: "subscription_sharing_usage_limit_exceeded", message: "Limit." },
            },
          },
        ]),
      ),
    );
    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
    });
    await expect(result.response).rejects.toMatchObject({ message: "ChatGPT usage limit reached" });
  });

  it("explains a ChatGPT account that isn't eligible for plan use", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: { code: "subscription_sharing_user_not_eligible", message: "Not eligible." },
            }),
            { status: 403 },
          ),
      ),
    );
    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
    });
    await expect(result.response).rejects.toMatchObject({
      statusCode: 403,
      message: "ChatGPT plan use isn't available for this account or workspace.",
      hint: expect.stringMatching(/OpenAI API key/),
    });
  });

  it("leaves a bare transient 429 (no reset info) as a retriable error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { message: "Too Many Requests" } }), {
            status: 429,
            headers: { "content-type": "application/json" },
          }),
      ),
    );

    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
    });

    await expect(result.response).rejects.toMatchObject({
      message: "Too Many Requests",
      statusCode: 429,
    });
  });

  it("requests no reasoning and suppresses reasoning events when thinking is off", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.output_item.added",
            item: { type: "reasoning", id: "rs_1" },
          },
          {
            type: "response.output_text.delta",
            item_id: "rs_1",
            delta: "private reasoning",
          },
          {
            type: "response.output_item.added",
            item: { type: "message", id: "msg_1" },
          },
          {
            type: "response.output_text.delta",
            item_id: "msg_1",
            delta: "visible answer",
          },
          {
            type: "response.completed",
            response: { usage: { input_tokens: 10, output_tokens: 5 } },
          },
        ]),
      ),
    );

    const fetchMock = vi.mocked(fetch);
    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
    });

    const events = [];
    for await (const event of result) events.push(event);

    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as Record<
      string,
      unknown
    >;
    expect(body.reasoning).toEqual({ effort: "none", summary: "auto" });
    expect(events).not.toContainEqual({ type: "thinking_delta", text: "" });
    expect(events).not.toContainEqual({ type: "thinking_delta", text: "private reasoning" });
    expect(events).not.toContainEqual({ type: "text_delta", text: "private reasoning" });
    expect(events).toContainEqual({ type: "text_delta", text: "visible answer" });
    await expect(result.response).resolves.toMatchObject({
      message: { content: [{ type: "text", text: "visible answer" }] },
    });
  });

  it("suppresses reasoning item output text when thinking is on", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.output_item.added",
            item: { type: "reasoning", id: "rs_1" },
          },
          {
            type: "response.output_text.delta",
            item_id: "rs_1",
            delta: "private reasoning delta",
          },
          {
            type: "response.output_text.done",
            item_id: "rs_1",
            text: "private reasoning delta plus done",
          },
          {
            type: "response.output_item.added",
            item: { type: "message", id: "msg_1" },
          },
          {
            type: "response.output_text.delta",
            item_id: "msg_1",
            delta: "visible answer",
          },
          {
            type: "response.completed",
            response: { usage: { input_tokens: 10, output_tokens: 5 } },
          },
        ]),
      ),
    );

    const fetchMock = vi.mocked(fetch);
    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
      thinking: "high",
    });

    const events = [];
    for await (const event of result) events.push(event);

    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as Record<
      string,
      unknown
    >;
    expect(body.reasoning).toEqual({ effort: "high", summary: "auto" });
    expect(events).toContainEqual({ type: "thinking_delta", text: "" });
    expect(events).not.toContainEqual({ type: "thinking_delta", text: "private reasoning delta" });
    expect(events).not.toContainEqual({ type: "thinking_delta", text: " plus done" });
    expect(events).not.toContainEqual({ type: "text_delta", text: "private reasoning delta" });
    expect(events).not.toContainEqual({ type: "text_delta", text: " plus done" });
    expect(events).toContainEqual({ type: "text_delta", text: "visible answer" });
    await expect(result.response).resolves.toMatchObject({
      message: { content: [{ type: "text", text: "visible answer" }] },
    });
  });

  it("buffers output text until Codex identifies whether the item is visible", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.output_text.delta",
            item_id: "rs_1",
            delta: "private reasoning before item metadata",
          },
          {
            type: "response.output_item.added",
            item: { type: "reasoning", id: "rs_1" },
          },
          {
            type: "response.output_text.delta",
            item_id: "msg_1",
            delta: "visible before item metadata",
          },
          {
            type: "response.output_item.added",
            item: { type: "message", id: "msg_1" },
          },
          {
            type: "response.output_text.delta",
            item_id: "msg_1",
            delta: " plus visible after metadata",
          },
          {
            type: "response.completed",
            response: { usage: { input_tokens: 10, output_tokens: 5 } },
          },
        ]),
      ),
    );

    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
      thinking: "high",
    });

    const events = [];
    for await (const event of result) events.push(event);

    expect(events).not.toContainEqual({
      type: "thinking_delta",
      text: "private reasoning before item metadata",
    });
    expect(events).not.toContainEqual({
      type: "text_delta",
      text: "private reasoning before item metadata",
    });
    expect(events).toContainEqual({ type: "text_delta", text: "visible before item metadata" });
    expect(events).toContainEqual({ type: "text_delta", text: " plus visible after metadata" });
    await expect(result.response).resolves.toMatchObject({
      message: {
        content: [
          { type: "text", text: "visible before item metadata plus visible after metadata" },
        ],
      },
    });
  });

  it("handles alternate reasoning delta event variants", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          { type: "response.reasoning_text.delta", delta: "a" },
          { type: "response.reasoning.delta", delta: "b" },
          { type: "response.reasoning_summary.delta", delta: "c" },
          {
            type: "response.completed",
            response: { usage: { input_tokens: 10, output_tokens: 5 } },
          },
        ]),
      ),
    );

    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
      thinking: "high",
    });

    const events = [];
    for await (const event of result) events.push(event);

    expect(events).toContainEqual({ type: "thinking_delta", text: "a" });
    expect(events).toContainEqual({ type: "thinking_delta", text: "b" });
    expect(events).toContainEqual({ type: "thinking_delta", text: "c" });
  });

  it("separates reasoning summary sections with a blank line", async () => {
    // Real gpt-6-luna stream shape: one bold headline per summary part, across
    // two reasoning items. Glued together they render as "**A****B**".
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          { type: "response.output_item.added", item: { id: "rs_1", type: "reasoning" } },
          { type: "response.reasoning_summary_part.added", item_id: "rs_1", summary_index: 0 },
          { type: "response.reasoning_summary_text.delta", delta: "**Comparing plans**" },
          { type: "response.reasoning_summary_part.added", item_id: "rs_1", summary_index: 1 },
          { type: "response.reasoning_summary_text.delta", delta: "**Checking costs**" },
          { type: "response.output_item.added", item: { id: "rs_2", type: "reasoning" } },
          { type: "response.reasoning_summary_part.added", item_id: "rs_2", summary_index: 0 },
          { type: "response.reasoning_summary_text.delta", delta: "**Verifying**" },
          {
            type: "response.completed",
            response: { usage: { input_tokens: 10, output_tokens: 5 } },
          },
        ]),
      ),
    );

    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-6-luna",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
      thinking: "high",
    });

    let thinking = "";
    for await (const event of result) {
      if (event.type === "thinking_delta") thinking += event.text;
    }

    expect(thinking).toBe("**Comparing plans**\n\n**Checking costs**\n\n**Verifying**");
  });

  it("emits only missing final text from output_text.done", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.output_item.added",
            item: { type: "message", id: "msg_1" },
          },
          {
            type: "response.output_text.delta",
            item_id: "msg_1",
            content_index: 0,
            delta: "hello",
          },
          {
            type: "response.output_text.done",
            item_id: "msg_1",
            content_index: 0,
            text: "hello world",
          },
          {
            type: "response.completed",
            response: { usage: { input_tokens: 10, output_tokens: 5 } },
          },
        ]),
      ),
    );

    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
    });

    const events = [];
    for await (const event of result) events.push(event);

    expect(events).toContainEqual({ type: "text_delta", text: "hello" });
    expect(events).toContainEqual({ type: "text_delta", text: " world" });
    await expect(result.response).resolves.toMatchObject({
      message: { content: [{ type: "text", text: "hello world" }] },
    });
  });

  it("keeps reasoning output_text.done hidden with late reasoning metadata", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.output_text.done",
            item_id: "rs_late",
            content_index: 0,
            text: "private done-only reasoning",
          },
          {
            type: "response.output_item.added",
            item: { type: "reasoning", id: "rs_late" },
          },
          {
            type: "response.output_text.done",
            item_id: "msg_late",
            content_index: 0,
            text: "visible done-only answer",
          },
          {
            type: "response.output_item.added",
            item: { type: "message", id: "msg_late" },
          },
          {
            type: "response.completed",
            response: { usage: { input_tokens: 10, output_tokens: 5 } },
          },
        ]),
      ),
    );

    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
      thinking: "high",
    });

    const events = [];
    for await (const event of result) events.push(event);

    expect(events).not.toContainEqual({ type: "text_delta", text: "private done-only reasoning" });
    expect(events).not.toContainEqual({
      type: "thinking_delta",
      text: "private done-only reasoning",
    });
    expect(events).toContainEqual({ type: "text_delta", text: "visible done-only answer" });
    await expect(result.response).resolves.toMatchObject({
      message: { content: [{ type: "text", text: "visible done-only answer" }] },
    });
  });

  it("keeps output_text hidden forever when item metadata never arrives", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.output_text.delta",
            item_id: "unknown_1",
            content_index: 0,
            delta: "unclassified text",
          },
          {
            type: "response.output_text.done",
            item_id: "unknown_1",
            content_index: 0,
            text: "unclassified text plus done",
          },
          {
            type: "response.completed",
            response: { usage: { input_tokens: 10, output_tokens: 5 } },
          },
        ]),
      ),
    );

    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
      thinking: "high",
    });

    const events = [];
    for await (const event of result) events.push(event);

    expect(events).not.toContainEqual({ type: "text_delta", text: "unclassified text" });
    expect(events).not.toContainEqual({ type: "text_delta", text: " plus done" });
    expect(events).not.toContainEqual({ type: "thinking_delta", text: "unclassified text" });
    expect(events).not.toContainEqual({ type: "thinking_delta", text: " plus done" });
    await expect(result.response).resolves.toMatchObject({
      message: { content: "" },
    });
  });

  it("captures encrypted reasoning and round-trips it before the function_call", async () => {
    // First request: the stream returns an encrypted reasoning item followed by
    // a tool call. The reasoning item must be captured on the assistant message.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.output_item.done",
            item: {
              type: "reasoning",
              id: "rs_1",
              encrypted_content: "ENC_ABC",
              summary: [],
            },
          },
          {
            type: "response.output_item.added",
            item: { type: "function_call", call_id: "call_1", id: "item_1", name: "bash" },
          },
          {
            type: "response.function_call_arguments.done",
            item_id: "item_1",
            arguments: '{"command":"echo ok"}',
          },
          {
            type: "response.output_item.done",
            item: { type: "function_call", call_id: "call_1", id: "item_1" },
          },
          {
            type: "response.completed",
            response: { usage: { input_tokens: 10, output_tokens: 5 } },
          },
        ]),
      ),
    );

    const first = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
      thinking: "medium",
    });
    for await (const _event of first) {
      // consume
    }
    const firstResponse = await first.response;
    const assistantContent = firstResponse.message.content as unknown as Array<
      Record<string, unknown>
    >;
    expect(assistantContent[0]).toEqual({
      type: "raw",
      data: { type: "reasoning", id: "rs_1", encrypted_content: "ENC_ABC", summary: [] },
    });

    // Second request: feed the assistant turn (with captured reasoning) back in
    // and assert the request body re-emits the reasoning item before the
    // function_call in `input`.
    let capturedBody: Record<string, unknown> | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        capturedBody = JSON.parse(init.body as string) as Record<string, unknown>;
        return createSseResponse([
          {
            type: "response.completed",
            response: { usage: { input_tokens: 1, output_tokens: 1 } },
          },
        ]);
      }),
    );

    const second = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [
        { role: "user", content: "hi" },
        firstResponse.message,
        {
          role: "tool",
          content: [{ type: "tool_result", toolCallId: "call_1|item_1", content: "ok" }],
        },
      ],
      apiKey: "token",
      accountId: "acct",
      thinking: "medium",
    });
    for await (const _event of second) {
      // consume
    }

    const input = capturedBody?.input as Array<Record<string, unknown>>;
    const reasoningIdx = input.findIndex((i) => i.type === "reasoning");
    const callIdx = input.findIndex((i) => i.type === "function_call");
    expect(reasoningIdx).toBeGreaterThanOrEqual(0);
    expect(callIdx).toBeGreaterThan(reasoningIdx);
    expect(input[reasoningIdx]).toEqual({
      type: "reasoning",
      id: "rs_1",
      encrypted_content: "ENC_ABC",
      summary: [],
    });
  });

  it("preserves per-call reasoning order for interleaved parallel tool calls", async () => {
    // reasoning A → call A → reasoning B → call B. Each reasoning item must keep
    // its position immediately before the function_call it reasoned about.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.output_item.done",
            item: { type: "reasoning", id: "rs_a", encrypted_content: "ENC_A", summary: [] },
          },
          {
            type: "response.output_item.added",
            item: { type: "function_call", call_id: "call_a", id: "item_a", name: "bash" },
          },
          {
            type: "response.function_call_arguments.done",
            item_id: "item_a",
            arguments: '{"command":"a"}',
          },
          {
            type: "response.output_item.done",
            item: { type: "function_call", call_id: "call_a", id: "item_a" },
          },
          {
            type: "response.output_item.done",
            item: { type: "reasoning", id: "rs_b", encrypted_content: "ENC_B", summary: [] },
          },
          {
            type: "response.output_item.added",
            item: { type: "function_call", call_id: "call_b", id: "item_b", name: "bash" },
          },
          {
            type: "response.function_call_arguments.done",
            item_id: "item_b",
            arguments: '{"command":"b"}',
          },
          {
            type: "response.output_item.done",
            item: { type: "function_call", call_id: "call_b", id: "item_b" },
          },
          {
            type: "response.completed",
            response: { usage: { input_tokens: 10, output_tokens: 5 } },
          },
        ]),
      ),
    );

    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
      thinking: "medium",
    });
    for await (const _event of result) {
      // consume
    }
    const response = await result.response;
    const content = response.message.content as unknown as Array<Record<string, unknown>>;
    expect(
      content.map((p) => (p.type === "raw" ? `r:${(p.data as { id: string }).id}` : `t:${p.id}`)),
    ).toEqual(["r:rs_a", "t:call_a|item_a", "r:rs_b", "t:call_b|item_b"]);
  });

  it("unwraps double-encoded function call arguments", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.output_item.added",
            item: { type: "function_call", call_id: "call_1", id: "item_1", name: "bash" },
          },
          {
            type: "response.function_call_arguments.done",
            item_id: "item_1",
            arguments: JSON.stringify('{"command":"echo ok"}'),
          },
          {
            type: "response.completed",
            response: { usage: { input_tokens: 10, output_tokens: 5 } },
          },
        ]),
      ),
    );

    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
    });

    for await (const _event of result) {
      // consume stream
    }

    await expect(result.response).resolves.toMatchObject({
      message: {
        content: [
          {
            type: "tool_call",
            id: "call_1|item_1",
            name: "bash",
            args: { command: "echo ok" },
          },
        ],
      },
    });
  });
});

describe("streamOpenAIResponses cut-off replies", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function run(events: Record<string, unknown>[]) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => createSseResponse(events)),
    );
    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
    });
    const seen: Array<{ type: string }> = [];
    try {
      for await (const event of result) seen.push(event);
    } catch {
      // the response promise carries the failure
    }
    return { result, seen };
  }

  const cutOffCall = [
    {
      type: "response.output_item.added",
      item: { type: "function_call", call_id: "call_1", id: "item_1", name: "bash" },
    },
    {
      type: "response.function_call_arguments.delta",
      item_id: "item_1",
      delta: '{"command":"rm -rf build && npm run bui',
    },
  ];

  it("fails a stream that stops before the reply finishes instead of running a cut-off tool call", async () => {
    const { result, seen } = await run(cutOffCall);

    await expect(result.response).rejects.toMatchObject({
      statusCode: 504,
      message: expect.stringContaining("ended before completion"),
    });
    expect(seen.some((event) => event.type === "toolcall_done")).toBe(false);
  });

  it("refuses a completed reply that still holds an unfinished tool call", async () => {
    const { result } = await run([
      ...cutOffCall,
      { type: "response.completed", response: { usage: { input_tokens: 10, output_tokens: 5 } } },
    ]);

    await expect(result.response).rejects.toMatchObject({
      statusCode: 502,
      message: expect.stringContaining("unfinished tool call: bash"),
    });
  });

  it("reports a reply cut off at the output limit as max_tokens, keeping its text", async () => {
    const { result } = await run([
      { type: "response.output_item.added", item: { type: "message", id: "msg_1" } },
      {
        type: "response.output_text.delta",
        item_id: "msg_1",
        content_index: 0,
        delta: "The fix is to change the",
      },
      {
        type: "response.incomplete",
        response: {
          status: "incomplete",
          incomplete_details: { reason: "max_output_tokens" },
          usage: { input_tokens: 10, output_tokens: 5 },
        },
      },
    ]);

    await expect(result.response).resolves.toMatchObject({
      message: { content: [{ type: "text", text: "The fix is to change the" }] },
      stopReason: "max_tokens",
      usage: { inputTokens: 10, outputTokens: 5 },
    });
  });

  it("reports a reply stopped by the content filter as a refusal", async () => {
    const { result } = await run([
      {
        type: "response.incomplete",
        response: { status: "incomplete", incomplete_details: { reason: "content_filter" } },
      },
    ]);

    await expect(result.response).resolves.toMatchObject({ stopReason: "refusal" });
  });

  it("keeps finished tool calls and drops the cut-off one when the reply hits the output limit", async () => {
    const { result } = await run([
      {
        type: "response.output_item.added",
        item: { type: "function_call", call_id: "call_0", id: "item_0", name: "read" },
      },
      {
        type: "response.function_call_arguments.delta",
        item_id: "item_0",
        delta: '{"file_path":"a.ts"}',
      },
      {
        type: "response.output_item.done",
        item: { type: "function_call", call_id: "call_0", id: "item_0" },
      },
      ...cutOffCall,
      {
        type: "response.incomplete",
        response: { status: "incomplete", incomplete_details: { reason: "max_output_tokens" } },
      },
    ]);

    const response = await result.response;
    expect(response.stopReason).toBe("max_tokens");
    expect(response.message.content).toEqual([
      { type: "tool_call", id: "call_0|item_0", name: "read", args: { file_path: "a.ts" } },
    ]);
  });

  // Encrypted reasoning round-trips into the next request, where the server
  // expects an item after each reasoning item. The reasoning that led into the
  // dropped call would otherwise be left dangling at the end of the message.
  it("drops reasoning that only led into the cut-off tool call", async () => {
    const reasoning = (id: string) => ({
      type: "response.output_item.done",
      item: { type: "reasoning", id, encrypted_content: `ENC_${id}`, summary: [] },
    });
    const { result } = await run([
      reasoning("rs_1"),
      {
        type: "response.output_item.added",
        item: { type: "function_call", call_id: "call_0", id: "item_0", name: "read" },
      },
      {
        type: "response.function_call_arguments.delta",
        item_id: "item_0",
        delta: '{"file_path":"a.ts"}',
      },
      {
        type: "response.output_item.done",
        item: { type: "function_call", call_id: "call_0", id: "item_0" },
      },
      reasoning("rs_2"),
      ...cutOffCall,
      {
        type: "response.incomplete",
        response: { status: "incomplete", incomplete_details: { reason: "max_output_tokens" } },
      },
    ]);

    const response = await result.response;
    expect(response.stopReason).toBe("max_tokens");
    expect(response.message.content).toEqual([
      {
        type: "raw",
        data: { type: "reasoning", id: "rs_1", encrypted_content: "ENC_rs_1", summary: [] },
      },
      { type: "tool_call", id: "call_0|item_0", name: "read", args: { file_path: "a.ts" } },
    ]);
  });
});

describe("Responses tool strict sampling", () => {
  it("marks strictifiable tools strict:true and falls back to strict:false for MCP object unions and oneOf", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        createSseResponse([
          {
            type: "response.completed",
            response: { usage: { input_tokens: 1, output_tokens: 1 } },
          },
        ]),
      ),
    );
    const raw = {
      type: "object",
      properties: {
        object_ids: {
          type: "array",
          items: { type: ["string", "integer", "object"] },
        },
      },
    };
    const oneOf = {
      type: "object",
      properties: { mode: { oneOf: [{ type: "string" }, { type: "number" }] } },
      required: ["mode"],
    };
    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-5.5",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "k",
      tools: [
        {
          name: "read",
          description: "read",
          parameters: z.object({ path: z.string(), offset: z.number().optional() }),
        },
        {
          name: "mcp_tool",
          description: "mcp",
          parameters: z.record(z.string(), z.unknown()),
          rawInputSchema: raw,
        },
        {
          name: "mcp_one_of",
          description: "mcp",
          parameters: z.record(z.string(), z.unknown()),
          rawInputSchema: oneOf,
        },
      ],
    });
    for await (const _event of result) {
      /* consume */
    }
    const body = JSON.parse(vi.mocked(fetch).mock.calls[0]?.[1]?.body as string) as {
      tools: Array<Record<string, unknown>>;
    };
    expect(body.tools[0]).toMatchObject({ name: "read", strict: true });
    expect(body.tools[0].parameters).toMatchObject({
      required: ["path", "offset"],
      additionalProperties: false,
    });
    expect(body.tools[1]).toMatchObject({ name: "mcp_tool", strict: false });
    expect(body.tools[1].parameters).toEqual(raw);
    expect(body.tools[2]).toMatchObject({ name: "mcp_one_of", strict: false });
    expect(body.tools[2].parameters).toEqual(oneOf);
  });
});

describe("ChatGPT plan: what the plan doesn't include", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function planRequest(model: string) {
    return streamOpenAIResponses({
      provider: "openai",
      model,
      messages: [{ role: "user", content: "hi" }],
      apiKey: "token",
      accountId: "acct",
    });
  }

  it("says a model isn't in the user's plan instead of echoing OpenAI's Codex wording", async () => {
    // The live answer for gpt-6.1-sol on a plan that serves only Luna (2026-11-07).
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: {
                code: "model_not_found",
                message:
                  "The 'gpt-6.1-sol' model is not supported when using Codex with a ChatGPT account.",
              },
            }),
            { status: 400 },
          ),
      ),
    );
    await expect(planRequest("gpt-6.1-sol").response).rejects.toMatchObject({
      statusCode: 400,
      message: "gpt-6.1-sol isn't included in your ChatGPT plan.",
      hint: expect.stringMatching(/model your plan includes/),
    });
  });

  it("says Fast mode isn't in the plan when the service tier is refused", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: {
                code: "subscription_sharing_unsupported_capability",
                param: "service_tier",
                message: "Unsupported.",
              },
            }),
            { status: 400 },
          ),
      ),
    );
    await expect(planRequest("gpt-6-luna-fast").response).rejects.toMatchObject({
      message: "Fast mode isn't included in your ChatGPT plan.",
    });
  });

  it("leaves model_not_found alone on an API key", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "model_not_found", message: "Nope." } }), {
            status: 404,
          }),
      ),
    );
    const result = streamOpenAIResponses({
      provider: "openai",
      model: "gpt-x",
      messages: [{ role: "user", content: "hi" }],
      apiKey: "sk",
    });
    await expect(result.response).rejects.toMatchObject({ message: "Nope." });
  });
});

describe("inline ChatGPT web search", () => {
  const tools = ["read", "web_search", "edit"].map((name) => ({
    name,
    description: name,
    parameters: z.object({}),
  }));
  const options = {
    provider: "openai" as const,
    model: "gpt-6.2-sol",
    apiKey: "test",
    accountId: "plan",
    tools,
    webSearch: true,
    messages: [],
  };

  it("replaces only the live search schema and re-evaluates the route on each request", async () => {
    const fetch = vi.fn(async (_url: unknown, _init?: RequestInit) =>
      createSseResponse([{ type: "response.completed", response: {} }]),
    );
    for (const change of [
      {},
      { accountId: undefined },
      { baseUrl: "https://gateway.example/v1" },
      { prewarm: true },
      { webSearch: false },
      { toolChoice: "none" as const },
      { tools: [tools[0]!], deferredTools: tools },
    ]) {
      await streamOpenAIResponses({ ...options, ...change, fetch }).response;
    }
    const [plan, ...others] = fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    expect(plan.tool_choice).toBe("auto");
    expect(plan.tools).toMatchObject([
      { type: "namespace", name: "gg", tools: [{ name: "read" }, { name: "edit" }] },
      { type: "web_search" },
    ]);
    expect(plan.include).toContain("web_search_call.action.sources");
    for (const body of others)
      expect(body.tools).not.toContainEqual(expect.objectContaining({ type: "web_search" }));
    expect(others[0].tools.map((t: { name: string }) => t.name)).toEqual([
      "read",
      "web_search",
      "edit",
    ]);
    expect(tools.map((t) => t.name)).toEqual(["read", "web_search", "edit"]);
  });
});

describe("hosted search stream", () => {
  const plan = {
    provider: "openai" as const,
    model: "gpt-6.2-sol",
    apiKey: "test",
    accountId: "acct",
    messages: [],
    webSearch: true,
    tools: [{ name: "web_search", description: "Search", parameters: z.object({}) }],
  };
  const ref = { type: "url_citation", title: "Node docs", url: "https://nodejs.org/en/docs" };
  const action = {
    type: "web_search_call",
    id: "ws_1",
    status: "completed",
    action: { type: "search", queries: ["node docs"] },
  };
  const done = (item: unknown) => ({ type: "response.output_item.done", item });
  const completed = (...output: unknown[]) => ({
    type: "response.completed",
    response: { output },
  });
  const reasoning = (id: string) => ({
    type: "reasoning",
    id,
    encrypted_content: "encrypted",
    summary: [],
  });

  it.each([1, 3, 7, 200])(
    "drops OpenAI's raw citation codes from a reply split every %i characters",
    async (size) => {
      // Regression: an answer written after an earlier search showed "citeturn1view0" to the user.
      const code = "\uE200cite\uE202turn1view0\uE202turn1view8\uE201";
      const raw = `Slots.${code} RSVP.${code}\n| icon \uE200 stays | end`;
      const clean = "Slots. RSVP.\n| icon \uE200 stays | end";
      const deltas = Array.from({ length: Math.ceil(raw.length / size) }, (_, i) => ({
        type: "response.output_text.delta",
        item_id: "m",
        delta: raw.slice(i * size, (i + 1) * size),
      }));
      const message = { type: "message", id: "m", content: [{ type: "output_text", text: raw }] };
      const fetch = vi
        .fn()
        .mockResolvedValueOnce(
          createSseResponse([
            { type: "response.output_item.added", item: { type: "message", id: "m" } },
            ...deltas,
            { type: "response.output_text.done", item_id: "m", text: raw },
            done(message),
            completed(message),
          ]),
        );
      const stream = streamOpenAIResponses({ ...plan, fetch });
      const shown: string[] = [];
      for await (const event of stream) if (event.type === "text_delta") shown.push(event.text);
      expect(shown.join("")).toBe(clean);
      expect((await stream.response).message.content).toEqual([{ type: "text", text: clean }]);
    },
  );

  it("keeps streamed citations with empty terminal output, without replaying orphan reasoning", async () => {
    const message = {
      type: "message",
      id: "m",
      content: [{ type: "output_text", text: "Answer.", annotations: [ref] }],
    };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        createSseResponse([
          done(reasoning("rs_search")),
          done(action),
          done(reasoning("rs_answer")),
          { type: "response.output_item.added", item: { type: "message", id: "m" } },
          { type: "response.output_text.delta", item_id: "m", delta: "Answer" },
          { type: "response.output_text.annotation.added", item_id: "m", annotation: ref },
          done(message),
          completed(),
        ]),
      )
      .mockResolvedValueOnce(createSseResponse([completed()]));
    const stream = streamOpenAIResponses({ ...plan, fetch });
    const events = [];
    for await (const event of stream) events.push(event);
    const response = await stream.response;
    const text = `Answer. [Node docs](${ref.url})`;
    expect(
      events
        .filter((e) => e.type === "text_delta")
        .map((e) => e.text)
        .join(""),
    ).toBe(text);
    expect(events.filter((e) => e.type === "server_toolcall")).toEqual([
      { type: "server_toolcall", name: "web_search", id: "ws_1", input: { query: "node docs" } },
    ]);
    expect(response.message.content).toEqual([
      { type: "raw", data: reasoning("rs_answer") },
      { type: "text", text },
    ]);
    expect(response.stopReason).toBe("end_turn");
    expect(fetch).toHaveBeenCalledTimes(1);
    await streamOpenAIResponses({
      ...plan,
      fetch,
      messages: [response.message, { role: "user", content: "more" }],
    }).response;
    expect(JSON.parse(fetch.mock.calls[1][1].body).input).toEqual([
      reasoning("rs_answer"),
      expect.objectContaining({
        type: "message",
        content: [{ type: "output_text", text, annotations: [] }],
      }),
      expect.objectContaining({ role: "user" }),
    ]);
  });

  it("keeps citations on the right message across reasoning, searches and a client call", async () => {
    const first = {
      type: "message",
      id: "m1",
      content: [{ type: "output_text", text: "First.", annotations: [ref] }],
    };
    const other = { ...ref, title: "More", url: "https://example.org/more" };
    const second = {
      type: "message",
      id: "m2",
      content: [{ type: "output_text", text: "Second." }],
    };
    const call = { type: "function_call", id: "fc", call_id: "c", name: "read", arguments: "{}" };
    const items = [
      action,
      first,
      reasoning("rs_search"),
      { ...action, id: "ws_2" },
      second,
      reasoning("rs_read"),
      call,
    ];
    const stream = streamOpenAIResponses({
      ...plan,
      fetch: async () =>
        createSseResponse([
          { type: "response.output_text.annotation.added", item_id: "m2", annotation: other },
          ...items.map(done),
          completed(...items),
        ]),
    });
    let streamed = "";
    for await (const event of stream) if (event.type === "text_delta") streamed += event.text;
    const a = `First. [Node docs](${ref.url})`;
    const b = `Second. [More](${other.url})`;
    expect(streamed).toBe(a + b);
    expect((await stream.response).message.content).toEqual([
      { type: "text", text: a },
      { type: "text", text: b },
      { type: "raw", data: reasoning("rs_read") },
      expect.objectContaining({ type: "tool_call", name: "read" }),
    ]);
  });

  it.each(["message", "function_call"])(
    "pairs terminal-only search reasoning before a %s",
    async (type) => {
      const before = reasoning("rs_search");
      const after = reasoning("rs_next");
      const next =
        type === "message"
          ? { type, id: "m", content: [{ type: "output_text", text: "Answer" }] }
          : { type, id: "fc", call_id: "c", name: "read", arguments: "{}" };
      const response = await streamOpenAIResponses({
        ...plan,
        fetch: async () =>
          createSseResponse([
            done(before),
            done(after),
            done(next),
            completed(before, action, after, next),
          ]),
      }).response;
      expect(response.message.content).toEqual([
        { type: "raw", data: after },
        expect.objectContaining({ type: type === "message" ? "text" : "tool_call" }),
      ]);
    },
  );

  it("merges final-only text, opened pages, actions and safe annotations without duplicate links", async () => {
    const text = `See [Node docs](${ref.url})`;
    const opened = {
      ...action,
      id: "ws_2",
      action: { type: "open_page", url: "https://example.org/path" },
    };
    const bad = [
      "data:text/plain,bad",
      "https://user:pass@example.org/",
      "javascript:bad",
      "https://",
      "https://bad.example/\nx",
    ];
    const message = {
      id: "m",
      type: "message",
      content: [
        {
          type: "output_text",
          text,
          annotations: [
            ref,
            { ...ref, url: `${ref.url}?utm_source=chatgpt.com` },
            ...bad.map((url) => ({ ...ref, url })),
          ],
        },
      ],
    };
    const stream = streamOpenAIResponses({
      ...plan,
      fetch: async () =>
        createSseResponse([
          done(action),
          done(opened),
          completed(
            {
              ...action,
              action: {
                type: "search",
                sources: [{ url: ref.url }, { url: "javascript:alert(1)" }],
              },
            },
            opened,
            message,
          ),
        ]),
    });
    const events = [];
    for await (const e of stream) events.push(e);
    const response = await stream.response;
    expect(response.webSearchSources).toEqual([
      { title: "Node docs", url: ref.url },
      { title: opened.action.url, url: opened.action.url },
    ]);
    expect(events.filter((e) => e.type === "server_toolcall")).toHaveLength(2);
    expect(response.usage.serverToolUse).toEqual({ webSearchRequests: 2 });
    expect(response.message.content).toEqual([{ type: "text", text }]);
  });

  it("links annotation-only streams without inventing a billed search", async () => {
    const response = await streamOpenAIResponses({
      ...plan,
      fetch: async () =>
        createSseResponse([
          { type: "response.output_text.annotation.added", item_id: "m", annotation: ref },
          done({ type: "message", id: "m", content: [{ type: "output_text", text: "Answer" }] }),
          completed(),
        ]),
    }).response;
    expect(response.webSearchSources).toEqual([{ title: "Node docs", url: ref.url }]);
    expect(response.usage.serverToolUse).toBeUndefined();
    expect(response.message.content).toEqual([
      { type: "text", text: `Answer [Node docs](${ref.url})` },
    ]);
  });
});

describe("hosted search rejection", () => {
  const rejected = {
    code: "subscription_sharing_unsupported_capability",
    param: "web_search",
    message: "web_search is not supported",
  };
  const options = {
    provider: "openai" as const,
    model: "gpt-6.2-sol",
    apiKey: "test",
    accountId: "acct",
    messages: [],
    webSearch: true,
    tools: [{ name: "web_search", description: "Search", parameters: z.object({}) }],
  };
  it.each(["http", "failed", "chunk"])(
    "recovers once before output (%s) and remembers only this route",
    async (mode) => {
      const transportSessionId = `rejected-${mode}`;
      const fetch = vi
        .fn()
        .mockResolvedValueOnce(
          mode === "http"
            ? new Response(JSON.stringify({ error: rejected }), { status: 400 })
            : createSseResponse([
                { type: "response.created" },
                mode === "failed"
                  ? { type: "response.failed", response: { error: rejected } }
                  : { type: "error", ...rejected },
              ]),
        )
        .mockImplementation(async () =>
          createSseResponse([{ type: "response.completed", response: {} }]),
        );
      const opts = { ...options, transportSessionId, fetch };
      for (const changes of [
        {},
        {},
        { accountId: "other" },
        { model: "gpt-6.3-astra" },
        { transportSessionId: transportSessionId + "2" },
      ]) {
        await streamOpenAIResponses({ ...opts, ...changes }).response;
      }
      expect(fetch.mock.calls.map(([, init]) => JSON.parse(init.body).tools[0].type)).toEqual([
        "web_search",
        "namespace",
        "namespace",
        "web_search",
        "web_search",
        "web_search",
      ]);
      const fallback = JSON.parse(fetch.mock.calls[1][1].body);
      expect(fallback.tools).toMatchObject([{ name: "gg", tools: [{ name: "web_search" }] }]);
      expect(fallback.include).toEqual(["reasoning.encrypted_content"]);
      await expect(
        streamOpenAIResponses({
          ...opts,
          tools: [],
          serverTools: [{ name: "web_search", type: "web_search" }],
          toolChoice: "required",
        }).response,
      ).rejects.toThrow(/unavailable/);
      expect(fetch).toHaveBeenCalledTimes(6);
    },
  );
  it.each([401, 403, 429, 500, 400])(
    "doesn't retry access, quota, server or unrelated failures (%i)",
    async (status) => {
      const error =
        status === 400
          ? { code: "subscription_sharing_unsupported_capability", param: "service_tier" }
          : rejected;
      const fetch = vi.fn(async () => new Response(JSON.stringify({ error }), { status }));
      await expect(streamOpenAIResponses({ ...options, fetch }).response).rejects.toThrow();
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );
  it.each(["partial", "aborted", "quota", "second rejection"])(
    "doesn't replay %s",
    async (reason) => {
      const ac = new AbortController();
      const fetch = vi.fn(async () => {
        if (reason === "aborted") ac.abort();
        return createSseResponse([
          ...(reason === "partial"
            ? [{ type: "response.output_text.delta", item_id: "m", delta: "partial" }]
            : []),
          {
            type: "error",
            error:
              reason === "quota"
                ? { ...rejected, code: "subscription_sharing_usage_limit_exceeded" }
                : rejected,
          },
        ]);
      });
      await expect(
        streamOpenAIResponses({ ...options, signal: ac.signal, fetch }).response,
      ).rejects.toThrow();
      expect(fetch).toHaveBeenCalledTimes(reason === "second rejection" ? 2 : 1);
    },
  );
});
