import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  stream,
  StreamResult,
  type Message,
  type StopReason,
  type StreamEvent,
  type StreamResponse,
} from "@kenkaiiii/gg-ai";
import { parseCommitMessage, writeCommitMessage } from "./commit-message.js";

vi.mock("@kenkaiiii/gg-ai", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  stream: vi.fn(),
}));

function respond(content: string, stopReason: StopReason = "end_turn"): void {
  vi.mocked(stream).mockReturnValue(
    new StreamResult(
      (async function* (): AsyncGenerator<StreamEvent, StreamResponse> {
        yield { type: "text_delta", text: content };
        return {
          message: { role: "assistant", content },
          stopReason,
          usage: { inputTokens: 1, outputTokens: 1 },
        };
      })(),
    ),
  );
}

const call = (diff = "diff --git a/a b/a") =>
  writeCommitMessage({ provider: "anthropic", model: "m", maxTokens: 1000, diff });

beforeEach(() => vi.mocked(stream).mockReset());

describe("parseCommitMessage", () => {
  it("splits subject and body", () => {
    expect(
      parseCommitMessage("Fix login redirect\n\nSend users back to the page they came from."),
    ).toEqual({
      subject: "Fix login redirect",
      body: "Send users back to the page they came from.",
    });
  });

  it("strips fences, preambles, labels, quotes and a trailing period", () => {
    expect(
      parseCommitMessage(
        'Here\'s the message:\n```\nSubject: "Add CSV export."\n\n- id and total\n```',
      ),
    ).toEqual({
      subject: "Add CSV export",
      body: "- id and total",
    });
  });
});

describe("writeCommitMessage", () => {
  it("sends the diff as data under the commit-message system prompt", async () => {
    respond("Add b.txt");
    await expect(call("+hello")).resolves.toEqual({ subject: "Add b.txt", body: "" });
    const messages = vi.mocked(stream).mock.calls[0]?.[0].messages as Message[];
    expect(messages[0]?.role).toBe("system");
    expect(messages[1]).toEqual({ role: "user", content: "<diff>\n+hello\n</diff>" });
  });

  it("uses the injected completion when given", async () => {
    const complete = vi.fn(() =>
      Promise.resolve<StreamResponse>({
        message: { role: "assistant", content: [{ type: "text", text: "Update docs" }] },
        stopReason: "end_turn",
        usage: { inputTokens: 1, outputTokens: 1 },
      }),
    );
    await expect(
      writeCommitMessage({ provider: "anthropic", model: "m", maxTokens: 10, diff: "x", complete }),
    ).resolves.toEqual({ subject: "Update docs", body: "" });
    expect(stream).not.toHaveBeenCalled();
  });

  it("rejects an empty or cut-short reply", async () => {
    respond("   ");
    await expect(call()).rejects.toThrow("no commit message");
    respond("Add", "max_tokens");
    await expect(call()).rejects.toThrow("cut short");
  });
});
