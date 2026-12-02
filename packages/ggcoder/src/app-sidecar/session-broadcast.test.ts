import { describe, expect, it } from "vitest";
import { createRunProgress } from "./run-progress.js";
import { createSessionBroadcast } from "./session-broadcast.js";

describe("session broadcast", () => {
  it("blanks secrets before the frames and before the run's kept step", () => {
    const secret = "ghp_abcdefghijklmnopqrstuvwxyz0123";
    const frames: string[] = [];
    const progress = createRunProgress(() => 1);
    const broadcast = createSessionBroadcast({
      clients: [{ res: { write: (s: string) => frames.push(s) } }],
      onEvent: (type, data) => progress.note(type, data),
      env: { GITHUB_TOKEN: secret, HOME: "/home/me" },
    });
    broadcast("run_start", {});
    broadcast("tool_call_start", {
      name: "bash",
      args: { command: `curl -H "x-token: ${secret}" https://api.example.com` },
    });
    expect(frames.join("")).not.toContain(secret);
    const step = progress.snapshot()?.step;
    expect(step).toMatchObject({ kind: "tool", name: "bash" });
    expect(JSON.stringify(step)).not.toContain(secret);
    expect(JSON.stringify(step)).toContain("[REDACTED]");
  });

  it("sends each event to every window, in order", () => {
    const a: string[] = [];
    const b: string[] = [];
    const broadcast = createSessionBroadcast({
      clients: [
        { res: { write: (s: string) => a.push(s) } },
        { res: { write: (s: string) => b.push(s) } },
      ],
      env: {},
    });
    broadcast("text_delta", { text: "hi" });
    broadcast("run_end", {});
    expect(a).toEqual([
      'data: {"type":"text_delta","data":{"text":"hi"}}\n\n',
      'data: {"type":"run_end","data":{}}\n\n',
    ]);
    expect(b).toEqual(a);
  });
});
