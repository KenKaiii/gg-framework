import { describe, expect, it, vi } from "vitest";
import {
  createDetachedSessions,
  reattachConversation,
  type DetachableSession,
} from "./detached-sessions.js";

function setup() {
  const live = new Map<
    string,
    DetachableSession & { busy: boolean; apps: boolean; plan: boolean; waiting: boolean }
  >();
  const add = (id: string, file: string, busy: boolean, mode: "code" | "chat" = "code") => {
    const s = {
      id,
      cwd: "/p",
      mode,
      chatAgent: "general" as const,
      busy,
      apps: false,
      plan: false,
      waiting: false,
      sessionPath: () => file,
      isBusy: () => s.busy,
      hasLiveProcesses: () => s.apps,
      holdsState: () => s.plan,
      awaitsUser: () => s.waiting,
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
        status: "run",
      },
    ]);
    expect(announce).toHaveBeenLastCalledWith(reg.list());
  });

  // Regression: a Play session left working showed in Code's sidebar.
  it("keeps a Play session alive without listing it", () => {
    const { add, reg } = setup();
    const lead = add("lead", "/s/lead.jsonl", true);
    Object.assign(lead, { play: () => true });
    expect(reg.detach("lead")).toBe(true);
    expect(reg.list()).toEqual([]);
    expect(reg.size).toBe(1);
  });

  // A Fix all run works in a worktree: the sidebar lists it under the project it names.
  it("names the project of a session working in one of its worktrees", () => {
    const { add, reg } = setup();
    const a = add("a", "/s/a.jsonl", true);
    reg.detach("a");
    expect(reg.list()[0]).not.toHaveProperty("ggWorktreeOf");
    Object.assign(a, { ggWorktreeOf: () => "/repo" });
    expect(reg.list()[0]?.ggWorktreeOf).toBe("/repo");
  });

  // Regression: a left session waiting on a plan decision listed nothing, so its row showed done.
  it("lists a session waiting on the user as waiting, and drops it once answered", () => {
    const { add, reg, close, announce } = setup();
    const a = add("a", "/s/a.jsonl", true);
    reg.detach("a");
    a.busy = false;
    a.waiting = true;
    reg.sweep();
    expect(close).not.toHaveBeenCalled();
    expect(reg.list()).toMatchObject([{ sessionPath: "/s/a.jsonl", status: "ask" }]);
    expect(announce).toHaveBeenLastCalledWith(reg.list());

    // A question mid-run blocks the run on the user: still waiting.
    a.busy = true;
    expect(reg.list()).toMatchObject([{ status: "ask" }]);

    a.busy = false;
    a.waiting = false;
    reg.sweep();
    expect(close).toHaveBeenCalledWith("a");
  });

  it("lists a session with a plan to review as plan, and a question over it as ask", () => {
    const { add, reg, announce } = setup();
    const a = add("a", "/s/a.jsonl", true);
    reg.detach("a");
    let planReady = true;
    Object.assign(a, { planReady: () => planReady });
    a.busy = false;
    a.waiting = true;
    reg.sweep();
    expect(reg.list()).toMatchObject([{ sessionPath: "/s/a.jsonl", status: "plan" }]);
    expect(announce).toHaveBeenLastCalledWith(reg.list());

    planReady = false;
    reg.sweep();
    expect(reg.list()).toMatchObject([{ status: "ask" }]);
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

  it("keeps a session whose app is still running, unlisted, so reopening it shows the app", () => {
    const { add, reg, close, announce } = setup();
    const a = add("a", "/s/a.jsonl", true);
    a.apps = true;
    reg.detach("a");
    // The run ends but the dev server it started keeps going: no longer working, still kept.
    a.busy = false;
    reg.sweep();
    expect(close).not.toHaveBeenCalled();
    expect(reg.list()).toEqual([]);
    expect(announce).toHaveBeenLastCalledWith([]);
    expect(reg.reattach("/s/a.jsonl", "code", "general")).toBe("a");
  });

  it("keeps an idle session with a running app instead of closing it, and closes it once the app exits", () => {
    const { add, reg, close, announce } = setup();
    const a = add("a", "/s/a.jsonl", false);
    a.apps = true;
    expect(reg.detach("a")).toBe(true);
    expect(reg.list()).toEqual([]);
    announce.mockClear();
    a.apps = false;
    reg.sweep();
    expect(close).toHaveBeenCalledWith("a");
    expect(reg.size).toBe(0);
    // Nothing the sidebar lists changed.
    expect(announce).not.toHaveBeenCalled();
  });

  // Regression: a session switched away from mid-plan finished in the
  // background with its plan pending, was closed as idle, and the plan (held
  // only in memory) was lost, so reopening it never showed the review box.
  it("keeps a session holding state (a plan awaiting review) after its run ends, unlisted, until it clears", () => {
    const { add, reg, close, announce } = setup();
    const a = add("a", "/s/a.jsonl", true);
    reg.detach("a");
    a.busy = false;
    a.plan = true;
    reg.sweep();
    expect(close).not.toHaveBeenCalled();
    expect(reg.list()).toEqual([]);
    expect(announce).toHaveBeenLastCalledWith([]);
    expect(reg.reattach("/s/a.jsonl", "code", "general")).toBe("a");

    // Switched away again from the open review box, then the plan is decided.
    expect(reg.detach("a")).toBe(true);
    a.plan = false;
    reg.sweep();
    expect(close).toHaveBeenCalledWith("a");
    expect(reg.size).toBe(0);
  });
});

describe("detached sessions: how a run ended", () => {
  it("says how a listed session's run ended as it leaves the list", () => {
    const { add, reg, announce } = setup();
    let outcome: "completed" | "failed" | null = null;
    const a = Object.assign(add("a", "/s/a.jsonl", true), { lastRunOutcome: () => outcome });
    const b = Object.assign(add("b", "/s/b.jsonl", true), {
      lastRunOutcome: () => "completed" as const,
    });
    reg.detach("a");
    reg.detach("b");
    b.apps = true;
    a.busy = false;
    b.busy = false;
    outcome = "failed";
    reg.sweep();
    expect(announce).toHaveBeenLastCalledWith(
      [],
      [
        { sessionPath: "/s/a.jsonl", outcome: "failed" },
        { sessionPath: "/s/b.jsonl", outcome: "completed" },
      ],
    );
    // Said once: the next sweep has nothing new.
    announce.mockClear();
    reg.sweep();
    expect(announce).not.toHaveBeenCalled();
  });

  it("doesn't report an ending for a session handed back to a window", () => {
    const { add, reg, announce } = setup();
    Object.assign(add("a", "/s/a.jsonl", true), { lastRunOutcome: () => "completed" as const });
    reg.detach("a");
    reg.reattach("/s/a.jsonl", "code", "general");
    expect(announce).toHaveBeenLastCalledWith([]);
  });
});

describe("why a session stays without a window", () => {
  // Regression: an idle session kept only for its dev server was logged as
  // "working", which read as a live run after it had stopped.
  it("says working only while it works", () => {
    const { add, reg } = setup();
    const a = add("a", "/s/a.jsonl", true);
    expect(reg.reasonFor("a")).toBe("working");
    a.busy = false;
    a.apps = true;
    expect(reg.reasonFor("a")).toBe("background processes");
    a.apps = false;
    a.waiting = true;
    expect(reg.reasonFor("a")).toBe("waiting on the user");
    a.waiting = false;
    expect(reg.reasonFor("a")).toBeNull();
  });
});

describe("reattachConversation", () => {
  // Compaction moved the conversation to a new file while it worked in the
  // background; a window reopening it by the old path must get that session back.
  it("finds a detached session through the conversation's newest checkpoint", async () => {
    const { add, reg } = setup();
    add("a", "/s/compacted.jsonl", true);
    reg.detach("a");
    const newest = vi.fn(async () => "/s/compacted.jsonl");
    await expect(
      reattachConversation(reg, "/s/original.jsonl", "code", "general", newest),
    ).resolves.toBe("a");
    expect(reg.size).toBe(0);
  });

  it("skips the lookup when the path matches, and misses an unrelated conversation", async () => {
    const { add, reg } = setup();
    add("a", "/s/a.jsonl", true);
    reg.detach("a");
    const newest = vi.fn(async (p: string) => p);
    await expect(reattachConversation(reg, "/s/a.jsonl", "code", "general", newest)).resolves.toBe(
      "a",
    );
    expect(newest).not.toHaveBeenCalled();
    await expect(
      reattachConversation(reg, "/s/b.jsonl", "code", "general", newest),
    ).resolves.toBeNull();
  });
});
