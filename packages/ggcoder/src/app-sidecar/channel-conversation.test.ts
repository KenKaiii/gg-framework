import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { createChannelConversation } from "./channel-conversation.js";

describe("a Play channel's conversation", () => {
  it("records a new conversation and announces it once", async () => {
    const record = vi.fn(async () => {});
    const onChange = vi.fn();
    const note = createChannelConversation({ recorded: "/s/old.jsonl", record, onChange });
    await note("/s/old.jsonl");
    await note(undefined);
    await note("");
    expect(record).not.toHaveBeenCalled();
    await note("/s/new.jsonl");
    await note("/s/new.jsonl");
    expect(record.mock.calls).toEqual([["/s/new.jsonl"]]);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  // New session in a channel kept the old conversation on record, so going back
  // to Play reopened it instead of the new one.
  it("follows every fresh conversation the sidecar starts", async () => {
    const sidecar = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../app-sidecar.ts");
    const source = await fs.readFile(sidecar, "utf8");
    const start = source.indexOf("function broadcast(type: string, data: unknown): void {");
    expect(start, "broadcast not found").toBeGreaterThan(-1);
    const body = source.slice(start, source.indexOf("\n  }\n", start));
    expect(body).toMatch(/type === "session_reset"/);
    expect(body).toMatch(/noteChannelConversation\(/);
  });
});
