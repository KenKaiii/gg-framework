import type * as GgAi from "@kenkaiiii/gg-ai";
import { afterEach, describe, expect, it, vi } from "vitest";

const streamMock = vi.fn();
vi.mock("@kenkaiiii/gg-ai", async (importOriginal) => ({
  ...(await importOriginal<typeof GgAi>()),
  stream: (...args: unknown[]) => streamMock(...args),
}));

const { runChatGPTWebSearch, runSideWebSearch, runSideWebSearchViaClaudeCode, SIDE_SEARCH_MODEL } =
  await import("./side-web-search.js");
const { createWebSearchTool } = await import("./web-search.js");

const usage = {
  inputTokens: 900,
  outputTokens: 120,
  cacheRead: 0,
  cacheWrite: 0,
  serverToolUse: { webSearchRequests: 1 },
};
const searchResult = (content: unknown) => ({
  type: "server_tool_result",
  toolUseId: "srvtoolu_1",
  resultType: "web_search_tool_result",
  data: { type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content },
});
const respond = (parts: unknown[]) =>
  streamMock.mockReturnValue({
    response: Promise.resolve({
      message: { role: "assistant", content: parts },
      stopReason: "end_turn",
      usage,
    }),
  });
const request = (extra: Record<string, unknown> = {}) => ({
  query: "anthropic inline tools",
  maxResults: 2,
  includeDomains: [],
  excludeDomains: [],
  signal: new AbortController().signal,
  ...extra,
});

afterEach(() => {
  streamMock.mockReset();
  vi.unstubAllGlobals();
});

describe("runSideWebSearch", () => {
  it("returns titles, URLs and a short summary, never the result pages", async () => {
    respond([
      { type: "server_tool_call", id: "srvtoolu_1", name: "web_search", input: { query: "x" } },
      searchResult([
        {
          type: "web_search_result",
          title: "Mid-conversation system messages",
          url: "https://a.example/docs",
          page_age: "2 weeks ago",
          encrypted_content: "E".repeat(20_000),
        },
        {
          type: "web_search_result",
          title: "Tool use",
          url: "https://b.example/tools",
          encrypted_content: "E".repeat(20_000),
        },
        { type: "web_search_result", title: "Third", url: "https://c.example/" },
      ]),
      {
        type: "text",
        text: "Inline tools need the inline-tools-2026-09-15 beta (Mid-conversation system messages).",
      },
    ]);

    const result = await runSideWebSearch(request(), { apiKey: "sk-ant-oat-test" });

    expect(result.text).toContain(
      "1. [Mid-conversation system messages](https://a.example/docs) · 2 weeks ago",
    );
    expect(result.text).toContain("2. [Tool use](https://b.example/tools)");
    expect(result.text).not.toContain("c.example");
    expect(result.text).toContain("inline-tools-2026-09-15 beta");
    expect(result.text).not.toContain("EEEE");
    expect(result.text.length).toBeLessThan(1_000);
    expect(result.usage).toEqual(usage);
    expect(result.model).toBe(SIDE_SEARCH_MODEL);
  });

  it("asks a small model for one search and passes domain filters to the server tool", async () => {
    respond([searchResult([]), { type: "text", text: "Nothing found." }]);

    await runSideWebSearch(
      request({ includeDomains: ["platform.claude.com"], timeRange: "month" }),
      { apiKey: "k" },
    );

    const options = streamMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(options.provider).toBe("anthropic");
    expect(options.model).toBe(SIDE_SEARCH_MODEL);
    expect(options.serverTools).toEqual([
      {
        type: "web_search_20250305",
        name: "web_search",
        max_uses: 1,
        allowed_domains: ["platform.claude.com"],
      },
    ]);
    expect(JSON.stringify(options.messages)).toContain("past month");
  });

  it("throws on a server search error so the tool can fall back", async () => {
    respond([
      searchResult({ type: "web_search_tool_result_error", error_code: "too_many_requests" }),
    ]);

    await expect(runSideWebSearch(request(), { apiKey: "k" })).rejects.toThrow("too_many_requests");
  });
});

describe("runSideWebSearchViaClaudeCode", () => {
  const search = (toolOutput: unknown) => {
    const seen: { maxTurns?: number } = {};
    const query = ({ options }: { options: { maxTurns?: number } }) => {
      seen.maxTurns = options.maxTurns;
      const replies = (async function* () {
        yield {
          type: "assistant",
          parent_tool_use_id: null,
          message: { content: [{ type: "text", text: "Let me look that up." }] },
        };
        yield { type: "user", tool_use_result: toolOutput };
        yield {
          type: "result",
          subtype: "error_max_turns",
          errors: [],
          usage: { input_tokens: 5, output_tokens: 7 },
        };
      })();
      return Object.assign(replies, { close: () => {} });
    };
    const result = runSideWebSearchViaClaudeCode(
      {
        query: "node lts",
        maxResults: 5,
        includeDomains: [],
        excludeDomains: [],
        signal: new AbortController().signal,
      },
      { executable: "/bin/claude", cwd: "/tmp", env: {}, query: query as never },
    );
    return { result, seen };
  };

  it("uses the summary the search already wrote instead of paying for a second turn", async () => {
    const { result, seen } = search({
      results: [
        { content: [{ title: "Node 24", url: "https://nodejs.org/24" }] },
        "Node 24 became LTS in October 2025.",
      ],
    });
    const { text, usage: used } = await result;
    expect(seen.maxTurns).toBe(1);
    expect(text).toContain("1. [Node 24](https://nodejs.org/24)");
    expect(text).toContain("Summary of the results:\nNode 24 became LTS in October 2025.");
    expect(text).not.toContain("Let me look that up");
    expect(used).toMatchObject({ inputTokens: 5, outputTokens: 7 });
  });

  it("throws when the search came back empty, so the tool can fall back", async () => {
    await expect(search("Error: search unavailable").result).rejects.toThrow("no results");
  });
});

describe("ChatGPT web search", () => {
  const model = "gpt-6.3-astra";
  const auth = () => ({
    resolveCredentials: vi.fn().mockResolvedValue({ accountId: "account", accessToken: "plan" }),
  });

  it("never submits search to an API key, a custom endpoint or a disallowed host", async () => {
    const storage = auth();
    storage.resolveCredentials.mockResolvedValueOnce({ accessToken: "key" });
    expect(await runChatGPTWebSearch(request(), model, storage)).toBeNull();
    expect(
      await runChatGPTWebSearch(request(), model, storage, "https://other.example"),
    ).toBeNull();
    const restricted = request({ getNetworkPolicy: () => ({ mode: "allowlist", allow: [] }) });
    expect(await runChatGPTWebSearch(restricted, model, storage)).toBeNull();
    expect(streamMock).not.toHaveBeenCalled();
  });

  it("enforces excluded domains on sources and drops a summary with excluded citations", async () => {
    streamMock.mockReturnValue({
      response: Promise.resolve({
        message: { content: "Summary from excluded.example" },
        stopReason: "end_turn",
        usage,
        webSearchSources: [
          { title: "Other", url: "https://a.excluded.example/docs" },
          { title: "Docs", url: "https://example.com/docs" },
        ],
      }),
    });
    const result = await runChatGPTWebSearch(
      request({ excludeDomains: ["excluded.example"] }),
      model,
      auth(),
    );
    expect(streamMock.mock.calls[0]?.[0].serverTools[0].filters).toEqual({
      blocked_domains: ["excluded.example"],
    });
    expect(result?.text).toContain("[Docs](https://example.com/docs)");
    expect(result?.text).not.toContain("excluded.example");
  });

  it.each([{ includeDomains: ["example.com"] }, { excludeDomains: ["excluded.example"] }])(
    "never includes unlisted summary links in a scoped search (%o)",
    async (filters) => {
      streamMock.mockReturnValue({
        response: Promise.resolve({
          message: { content: "See [unlisted](https://excluded.example/docs)" },
          stopReason: "end_turn",
          usage,
          webSearchSources: [{ title: "Docs", url: "https://example.com/docs" }],
        }),
      });
      const result = await runChatGPTWebSearch(request(filters), model, auth());
      expect(result?.text).toContain("[Docs](https://example.com/docs)");
      expect(result?.text).not.toContain("excluded.example");
    },
  );

  it.each(["unsupported", "no sources"])("uses the built-in fallback on %s", async (reason) => {
    if (reason === "unsupported")
      streamMock.mockImplementation(() => {
        throw new Error("unsupported tool");
      });
    else respond([{ type: "text", text: "Unsupported claim" }]);
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response('<a class="result__a" href="https://example.com/docs">Example Docs</a>'),
      ),
    );
    const tool = createWebSearchTool(undefined, (req) => runChatGPTWebSearch(req, model, auth()));
    const result = await tool.execute(
      { query: `example docs ${reason}` },
      { signal: request().signal, toolCallId: "t" },
    );
    expect(result).toContain("from DuckDuckGo");
    expect(result).not.toContain("Unsupported claim");
    expect(streamMock).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("does not start fallback traffic on cancellation", async () => {
    const controller = new AbortController();
    vi.stubGlobal("fetch", vi.fn());
    streamMock.mockImplementation(() => {
      controller.abort();
      throw new Error("cancelled");
    });
    const tool = createWebSearchTool(undefined, (req) => runChatGPTWebSearch(req, model, auth()));
    await expect(
      tool.execute({ query: "cancel me" }, { signal: controller.signal, toolCallId: "t" }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("web_search tool with a side search", () => {
  const context = () => ({ signal: new AbortController().signal, toolCallId: "t" });

  it("returns the side search result and reports its usage", async () => {
    const side = vi.fn(async () => ({
      text: 'Web search results for: "q"',
      usage,
      model: SIDE_SEARCH_MODEL,
    }));

    const result = await createWebSearchTool(undefined, side).execute({ query: "q" }, context());

    expect(result).toEqual({
      content: 'Web search results for: "q"',
      details: { engine: "anthropic", model: SIDE_SEARCH_MODEL, usage },
    });
    expect(side).toHaveBeenCalledWith(expect.objectContaining({ query: "q", maxResults: 5 }));
  });

  it("falls back to the engine search when the side search fails", async () => {
    const side = vi.fn(async () => {
      throw new Error("web search failed: unavailable");
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html></html>")),
    );

    const result = await createWebSearchTool(undefined, side).execute(
      { query: "zzqv nothing" },
      context(),
    );

    expect(side).toHaveBeenCalledTimes(1);
    expect(String(result)).toContain("No search results found");
  });
});

describe("session-local ChatGPT side lookups", () => {
  const model = "gpt-6.2-sol";
  const storage = { resolveCredentials: vi.fn() };
  const success = {
    message: { content: "Summary" },
    stopReason: "end_turn",
    usage,
    webSearchSources: [{ title: "Result", url: "https://example.com/docs" }],
  };
  const lookup = (
    transportSessionId: string,
    opts: Record<string, unknown> = {},
    selected = model,
  ) => runChatGPTWebSearch(request({ ...opts, transportSessionId }), selected, storage);
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it("re-resolves credentials, rechecks policy and separates sessions, accounts, models and search inputs", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1000);
    storage.resolveCredentials.mockResolvedValue({ accountId: "one", accessToken: "mock" });
    streamMock.mockImplementation(() => ({ response: Promise.resolve(success) }));
    expect((await lookup("a"))?.usage).toEqual(usage);
    expect((await lookup("a"))?.usage).toEqual({ inputTokens: 0, outputTokens: 0 });
    storage.resolveCredentials.mockResolvedValueOnce({ accessToken: "key" });
    expect(await lookup("a")).toBeNull();
    expect(
      await lookup("a", { getNetworkPolicy: () => ({ mode: "allowlist", allow: [] }) }),
    ).toBeNull();
    expect(streamMock).toHaveBeenCalledTimes(1);
    await lookup("b");
    await lookup("a", {}, "gpt-6.3-astra");
    for (const opts of [
      { query: "other" },
      { includeDomains: ["example.com"] },
      { excludeDomains: ["other.example"] },
      { timeRange: "week" },
      { maxResults: 5 },
    ])
      await lookup("a", opts);
    storage.resolveCredentials.mockResolvedValueOnce({ accountId: "two", accessToken: "mock" });
    await lookup("a");
    expect(streamMock).toHaveBeenCalledTimes(9);
    now.mockReturnValue(61_000);
    await lookup("a");
    expect(streamMock).toHaveBeenCalledTimes(10);
  });
  it("shares in flight and isolates aborts without caching abandoned or empty results", async () => {
    storage.resolveCredentials.mockResolvedValue({ accountId: "one", accessToken: "mock" });
    let finish!: (value: typeof success) => void;
    const response = new Promise<typeof success>((resolve) => {
      finish = resolve;
    });
    streamMock.mockReturnValueOnce({ response });
    const caller = new AbortController();
    const first = lookup("abort", { signal: caller.signal });
    const other = lookup("abort");
    await vi.waitFor(() => expect(streamMock).toHaveBeenCalledTimes(1));
    caller.abort();
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    expect(streamMock.mock.calls[0]?.[0].signal.aborted).toBe(false);
    finish(success);
    expect((await other)?.usage).toEqual(usage);
    const last = new AbortController();
    streamMock.mockReturnValueOnce({ response: new Promise(() => {}) });
    const abandoned = lookup("last", { signal: last.signal });
    await vi.waitFor(() => expect(streamMock).toHaveBeenCalledTimes(2));
    last.abort();
    await expect(abandoned).rejects.toMatchObject({ name: "AbortError" });
    expect(streamMock.mock.calls[1]?.[0].signal.aborted).toBe(true);
    streamMock
      .mockReturnValueOnce({ response: Promise.resolve({ ...success, webSearchSources: [] }) })
      .mockImplementationOnce(() => {
        throw new Error("unavailable");
      })
      .mockReturnValueOnce({ response: Promise.resolve(success) });
    expect(await lookup("last")).toBeNull();
    await expect(lookup("last")).rejects.toThrow("unavailable");
    expect((await lookup("last"))?.text).toContain("Result");
    expect(streamMock).toHaveBeenCalledTimes(5);
  });
});
