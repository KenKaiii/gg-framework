import { describe, expect, it, vi } from "vitest";
import { createDetachedSessions, type DetachableSession } from "./detached-sessions.js";

function setup() {
  const live = new Map<string, DetachableSession & { busy: boolean }>();
  const add = (id: string, file: string, busy: boolean, mode: "code" | "chat" = "code") => {
    const s = {
      id,
      cwd: "/p",
      mode,
      chatAgent: "general" as const,
      busy,
      sessionPath: () => file,
      isBusy: () => s.busy,
    };
    live.set(id, s);
    return s;
  };
  const close = vi.fn((id: string) => live.delete(id));
  const announce = vi.fn();
  const reg = createDetachedSessions({ get: (id) => live.get(id), close, announce });
  return { add, close, announce, reg };
}

describe("detached sessions", () => {
  it("keeps a working session alive when its window switches away, and lists it", () => {
    const { add, reg, announce } = setup();
    add("a", "/s/a.jsonl", true);
    expect(reg.detach("a")).toBe(true);
    expect(reg.list()).toEqual([
      {
        sessionId: "a",
        sessionPath: "/s/a.jsonl",
        cwd: "/p",
        mode: "code",
        chatAgent: "general",
        title: null,
      },
    ]);
    expect(announce).toHaveBeenLastCalledWith(reg.list());
  });

  it("lets an idle session close as before", () => {
    const { add, reg } = setup();
    add("a", "/s/a.jsonl", false);
    expect(reg.detach("a")).toBe(false);
    expect(reg.size).toBe(0);
  });

  it("hands the live session back when its conversation is opened again", () => {
    const { add, reg } = setup();
    add("a", "/s/a.jsonl", true);
    reg.detach("a");
    expect(reg.reattach("/s/b.jsonl", "code", "general")).toBeNull();
    expect(reg.reattach("/s/a.jsonl", "chat", "general")).toBeNull();
    expect(reg.reattach("/s/./a.jsonl", "code", "general")).toBe("a");
    expect(reg.size).toBe(0);
  });

  it("closes a detached session once it finishes, and says so", () => {
    const { add, reg, close, announce } = setup();
    const a = add("a", "/s/a.jsonl", true);
    reg.detach("a");
    reg.sweep();
    expect(close).not.toHaveBeenCalled();
    a.busy = false;
    reg.sweep();
    expect(close).toHaveBeenCalledWith("a");
    expect(reg.list()).toEqual([]);
    expect(announce).toHaveBeenLastCalledWith([]);
  });

  it("lists a working session with its first prompt as its title", () => {
    const { add, reg } = setup();
    Object.assign(add("a", "/s/a.jsonl", true), { title: () => "  Fix the sidebar\n" });
    reg.detach("a");
    expect(reg.list()[0]?.title).toBe("Fix the sidebar");
  });
});
