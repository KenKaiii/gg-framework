import { z } from "zod";
import { describe, expect, it, vi } from "vitest";
import { stream } from "../stream.js";
import type { Message, StreamOptions } from "../types.js";

const audio = { type: "audio", mediaType: "audio/mpeg", data: "YXVkaW8=" } as const;
const video = {
  type: "video",
  mediaType: "video/mp4",
  data: "dmlkZW8=",
  fileId: "foreign",
} as const;
const messages: Message[] = [
  { role: "user", content: "Describe the clip" },
  {
    role: "assistant",
    content: [{ type: "tool_call", id: "call_1|fc_1", name: "read", args: {} }],
  },
  {
    role: "tool",
    content: [
      {
        type: "tool_result",
        toolCallId: "call_1|fc_1",
        content: [{ type: "text", text: "Read clip" }, audio, video],
      },
    ],
  },
];
const options: StreamOptions = {
  provider: "openai",
  model: "gpt-6.3-astra",
  apiKey: "offline",
  messages,
  supportsVideo: true,
  tools: [{ name: "read", description: "Read a file", parameters: z.object({}) }],
};

function response(...items: Record<string, unknown>[]) {
  const events = [
    ...items.map((item) => ({ type: "response.output_item.done", item })),
    { type: "response.completed", response: { status: "completed", output: items } },
  ];
  return new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  });
}

describe("OpenAI Responses media", () => {
  it("uploads a read-tool clip once, includes audio and preserves tools on Astra and Fast", async () => {
    const original = structuredClone(messages);
    const uploads: FormData[] = [];
    const bodies: Record<string, unknown>[] = [];
    const fetch: typeof globalThis.fetch = async (url, init) => {
      if (init?.body instanceof FormData) {
        expect(url).toBe("https://api.openai.com/v1/files");
        uploads.push(init.body);
        return Response.json({ id: `file-${uploads.length}` });
      }
      expect(url).toBe("https://api.openai.com/v1/responses");
      bodies.push(JSON.parse(String(init?.body)));
      return response(
        { type: "reasoning", id: "rs_1", encrypted_content: "before-video" },
        { type: "video_read_call", call_id: "read_1", execution: "server" },
        { type: "video_read_call_output", call_id: "read_1", output: { frames: [] } },
        { type: "function_call", id: "fc_2", call_id: "call_2", name: "read", arguments: "{}" },
      );
    };
    for (const model of ["gpt-6.3-astra", "gpt-6.3-astra-fast"]) {
      const answer = await stream({ ...options, model, fetch }).response;
      expect(answer.message.content).toEqual([
        { type: "tool_call", id: "call_2|fc_2", name: "read", args: {} },
      ]);
    }
    expect(uploads).toHaveLength(1);
    expect(uploads[0]!.get("purpose")).toBe("user_data");
    expect(uploads[0]!.get("expires_after[anchor]")).toBe("created_at");
    expect(uploads[0]!.get("expires_after[seconds]")).toBe("3600");
    expect(await (uploads[0]!.get("file") as File).text()).toBe("video");
    expect(bodies[1]!.service_tier).toBe("priority");
    for (const body of bodies) {
      expect(body.model).toBe("gpt-6.3-astra");
      expect(body.tools).toEqual([
        expect.objectContaining({ type: "function", name: "read" }),
        { type: "video_read", execution: "server" },
      ]);
      expect(body.input).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ type: "function_call_output", output: "Read clip" }),
          expect.objectContaining({
            role: "user",
            content: [
              expect.objectContaining({ type: "input_text" }),
              { type: "input_audio", audio_url: `data:audio/mpeg;base64,${audio.data}` },
              { type: "input_video_reference", execution: "server", file_id: "file-1" },
            ],
          }),
        ]),
      );
      expect(JSON.stringify(body)).not.toContain(video.data);
    }
    await stream({ ...options, apiKey: "different", fetch }).response;
    expect(uploads).toHaveLength(2);
    expect(messages).toEqual(original);
  });

  it("keeps standalone audio inline and leaves video tools out of audio-only turns", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response());
    await stream({ ...options, fetch, messages: [{ role: "user", content: [audio] }] }).response;
    expect(fetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetch.mock.calls[0]![1]!.body));
    expect(body.input).toEqual([
      {
        role: "user",
        content: [{ type: "input_audio", audio_url: `data:audio/mpeg;base64,${audio.data}` }],
      },
    ]);
    expect(body.tools).toHaveLength(1);
  });

  it.each([{ accountId: "plan" }, { model: "gpt-6.2-sol" }])(
    "never uploads or replays media on %o",
    async (route) => {
      const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response());
      await stream({
        ...options,
        ...route,
        fetch,
        messages: [{ role: "user", content: [video, audio] }, ...messages],
      }).response;
      expect(fetch).toHaveBeenCalledTimes(1);
      const [url, init] = fetch.mock.calls[0]!;
      expect(url).toBe("https://api.openai.com/v1/responses");
      const body = String(init!.body);
      expect(body).not.toMatch(/input_audio|input_video|input_image|video_read|base64|foreign/);
      expect(body).toContain("audio omitted");
      expect(body).toContain("video omitted");
    },
  );

  it("does not submit a broken reference after a refused upload", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(Response.json({ error: {} }, { status: 403 }));
    await expect(stream({ ...options, apiKey: "refused", fetch }).response).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
