import { describe, expect, it } from "vitest";
import { stream } from "./stream.js";
import type { Message, StreamOptions, ThinkingLevel } from "./types.js";

/** Capture real SDK serialization without credentials or outbound requests. */
async function captureRequest(options: Omit<StreamOptions, "apiKey" | "fetch">) {
  let body: Record<string, unknown> | undefined;
  const result = stream({
    ...options,
    apiKey: "offline-test-key",
    streaming: false,
    fetch: async (_url, init) => {
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (options.provider === "anthropic") {
        return Response.json({
          id: "msg_alignment",
          type: "message",
          role: "assistant",
          model: options.model,
          content: [{ type: "text", text: "ok" }],
          stop_reason: "end_turn",
          usage: { input_tokens: 1, output_tokens: 1 },
        });
      }
      return new Response(
        JSON.stringify({
          id: "alignment-test",
          object: "chat.completion",
          created: 0,
          model: options.model,
          choices: [
            { index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" },
          ],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
        { headers: { "Content-Type": "application/json" } },
      );
    },
  });
  for await (const _event of result) {
    /* Drain the actual provider path. */
  }
  await result.response;
  expect(body).toBeDefined();
  return body!;
}

const messages: Message[] = [{ role: "user", content: "hello" }];

describe("model settings on the wire", () => {
  it.each(["claude-opus-5-6", "claude-sonnet-5-6"])(
    "sends the 5.6 contract for %s",
    async (model) => {
      const body = await captureRequest({
        provider: "anthropic",
        model,
        thinking: "xhigh",
        maxTokens: 128_000,
        temperature: 0.3,
        messages: [
          ...messages,
          {
            role: "assistant",
            content: [
              { type: "thinking", text: "", signature: "signed-block" },
              { type: "text", text: "ready" },
            ],
          },
          { role: "user", content: "continue" },
        ],
      });
      expect(body).toMatchObject({
        model,
        max_tokens: 128_000,
        output_config: { effort: "xhigh" },
        thinking: {
          type: "adaptive",
          display: "omitted",
          block_binding: { prefix_mismatch_behavior: "drop_block" },
        },
      });
      expect(body.messages).toContainEqual({
        role: "assistant",
        content: [
          { type: "thinking", thinking: "", signature: "signed-block" },
          { type: "text", text: "ready" },
        ],
      });
      expect(body).not.toHaveProperty("speed");
      expect(body).not.toHaveProperty("temperature");
      expect(body.thinking).not.toHaveProperty("budget_tokens");
    },
  );

  it.each([
    { provider: "glm" as const, model: "glm-5.3" },
    { provider: "moonshot" as const, model: "kimi-k3" },
    { provider: "moonshot" as const, model: "kimi-k3", baseUrl: "https://api.kimi.com/coding/v1" },
  ])("sends the documented output cap to $provider at $baseUrl", async (route) => {
    const body = await captureRequest({ ...route, messages, maxTokens: 1234 });
    expect(body.max_tokens).toBe(1234);
    expect(body).not.toHaveProperty("max_completion_tokens");
  });

  it.each(["deepseek-v4-pro", "deepseek-flash"])(
    "disables DeepSeek thinking explicitly and sends its documented output cap: %s",
    async (model) => {
      const body = await captureRequest({ provider: "deepseek", model, messages, maxTokens: 1234 });
      expect(body.thinking).toEqual({ type: "disabled" });
      expect(body.max_tokens).toBe(1234);
      expect(body).not.toHaveProperty("max_completion_tokens");
      expect(body).not.toHaveProperty("reasoning_effort");
    },
  );

  it.each<[ThinkingLevel, string]>([
    ["low", "low"],
    ["medium", "high"],
    ["high", "high"],
    ["xhigh", "max"],
    ["max", "max"],
    ["ultra", "max"],
  ])("maps DeepSeek %s to %s (including saved legacy levels)", async (thinking, effort) => {
    const body = await captureRequest({
      provider: "deepseek",
      model: "deepseek-v4-pro",
      messages,
      thinking,
    });
    expect(body.thinking).toEqual({ type: "enabled" });
    expect(body.reasoning_effort).toBe(effort);
  });

  it("round-trips DeepSeek reasoning on assistant tool calls", async () => {
    const body = await captureRequest({
      provider: "deepseek",
      model: "deepseek-v4-pro",
      thinking: "max",
      messages: [
        ...messages,
        {
          role: "assistant",
          content: [
            { type: "thinking", text: "inspect the file" },
            { type: "tool_call", id: "call_1", name: "read", args: { file_path: "test.ts" } },
          ],
        },
        {
          role: "tool",
          content: [{ type: "tool_result", toolCallId: "call_1", content: "file contents" }],
        },
      ],
    });
    expect(body.messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: "assistant", reasoning_content: "inspect the file" }),
      ]),
    );
  });

  it.each(["max", "ultra"] as const)("preserves Fugu Ultra max for %s", async (thinking) => {
    const body = await captureRequest({
      provider: "sakana",
      model: "fugu-ultra",
      messages,
      thinking,
    });
    expect(body.reasoning_effort).toBe("max");
  });

  it.each(["fugu", "fugu-max"])("keeps %s at xhigh for saved max settings", async (model) => {
    const body = await captureRequest({
      provider: "sakana",
      model,
      messages,
      thinking: "max",
    });
    expect(body.reasoning_effort).toBe("xhigh");
  });

  it("sends K2.8 Preview on the Kimi Code endpoint with K3's nested effort shape", async () => {
    const body = await captureRequest({
      provider: "moonshot",
      model: "kimi-for-coding",
      baseUrl: "https://api.kimi.com/coding/v1",
      messages,
      thinking: "max",
    });
    expect(body.model).toBe("kimi-for-coding");
    expect(body.thinking).toEqual({ type: "enabled", effort: "max", keep: "all" });
    expect(body).not.toHaveProperty("reasoning_effort");
  });

  it.each([false, true])("sends Qwen inline images/video from tools=%s", async (toolResult) => {
    const media = [
      { type: "image" as const, mediaType: "image/png" as const, data: "aW1hZ2U=" },
      {
        type: "video" as const,
        mediaType: "video/mp4" as const,
        data: "dmlkZW8=",
        fileId: "old-moonshot-file",
      },
    ];
    const body = await captureRequest({
      provider: "openrouter",
      model: "qwen/qwen3.8-max-0902",
      supportsImages: true,
      supportsVideo: true,
      messages: toolResult
        ? [
            ...messages,
            {
              role: "assistant",
              content: [{ type: "tool_call", id: "call_1", name: "read", args: {} }],
            },
            {
              role: "tool",
              content: [{ type: "tool_result", toolCallId: "call_1", content: media }],
            },
          ]
        : [{ role: "user", content: media }],
    });
    expect(body.messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: "user",
          content: expect.arrayContaining([
            { type: "image_url", image_url: { url: "data:image/png;base64,aW1hZ2U=" } },
            { type: "video_url", video_url: { url: "data:video/mp4;base64,dmlkZW8=" } },
          ]),
        }),
      ]),
    );
  });
});
