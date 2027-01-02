// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import type { PendingAttachment } from "./attachments";
import { continueSession } from "./session-continuations";
import { useSessionAttachments, useSessionSelection } from "./session-attachments";

const shot = { name: "shot.png" } as unknown as PendingAttachment;

function setup(store: Map<string, PendingAttachment[]>) {
  return renderHook(
    ({ sessionKey }: { sessionKey: string | null }) => {
      const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
      const restore = useSessionAttachments(sessionKey, attachments, setAttachments, store);
      return { attachments, setAttachments, restore };
    },
    { initialProps: { sessionKey: "a" as string | null } },
  );
}

describe("useSessionAttachments", () => {
  // Regression: switching conversation cleared staged attachments for good.
  it("keeps a session's unsent attachments across a switch and back", () => {
    const store = new Map<string, PendingAttachment[]>();
    const hook = setup(store);
    act(() => hook.result.current.setAttachments([shot]));
    // A switch: the key drops and the composer is cleared in the same render.
    act(() => {
      hook.result.current.setAttachments([]);
      hook.rerender({ sessionKey: null });
    });
    hook.rerender({ sessionKey: "b" });
    expect(hook.result.current.attachments).toEqual([]);
    act(() => hook.result.current.setAttachments([]));
    hook.rerender({ sessionKey: null });
    hook.rerender({ sessionKey: "a" });
    expect(hook.result.current.attachments).toEqual([shot]);
  });

  it("retains files pasted after a reset while a new session is getting its key", () => {
    const store = new Map<string, PendingAttachment[]>();
    const hook = setup(store);
    hook.rerender({ sessionKey: null });
    act(() => hook.result.current.setAttachments([shot]));
    hook.rerender({ sessionKey: "new:main:code:/other" });
    expect(hook.result.current.attachments).toEqual([shot]);
    expect(store.get("new:main:code:/other")).toEqual([shot]);
    expect(store.has("a")).toBe(false);
  });

  it("keeps mentions, skills and the selected page element with their draft", () => {
    const hook = renderHook(
      (key: string) => ({
        paths: useSessionSelection<string[]>(key, true, []),
        skills: useSessionSelection<string[]>(key, true, []),
        pick: useSessionSelection<{ url: string } | null>(key, true, null),
      }),
      { initialProps: "one" },
    );
    act(() => {
      hook.result.current.paths[1](["index.ts"]);
      hook.result.current.skills[1](["check"]);
      hook.result.current.pick[1]({ url: "http://localhost" });
    });
    hook.rerender("two");
    expect(hook.result.current.paths[0]).toEqual([]);
    expect(hook.result.current.skills[0]).toEqual([]);
    expect(hook.result.current.pick[0]).toBeNull();
    hook.rerender("one");
    expect(hook.result.current.paths[0]).toEqual(["index.ts"]);
    expect(hook.result.current.skills[0]).toEqual(["check"]);
    expect(hook.result.current.pick[0]).toEqual({ url: "http://localhost" });
  });

  it("returns a late Stop response only to the originating session", () => {
    const hook = setup(new Map());
    const restore = hook.result.current.restore;
    hook.rerender({ sessionKey: null });
    act(() => restore([shot]));
    hook.rerender({ sessionKey: "b" });
    expect(hook.result.current.attachments).toEqual([]);
    hook.rerender({ sessionKey: "a" });
    expect(hook.result.current.attachments).toEqual([shot]);
  });

  it("keeps attachments under the new path after a checkpoint", () => {
    const store = new Map<string, PendingAttachment[]>();
    const hook = setup(store);
    act(() => hook.result.current.setAttachments([shot]));
    continueSession("a", "compacted");
    hook.rerender({ sessionKey: "compacted" });
    expect(hook.result.current.attachments).toEqual([shot]);
    expect([...store]).toEqual([["compacted", [shot]]]);
  });

  it("brings nothing back on the window's first session", () => {
    const store = new Map<string, PendingAttachment[]>([["a", [shot]]]);
    const hook = setup(store);
    expect(hook.result.current.attachments).toEqual([]);
  });

  it("forgets them once sent", () => {
    const store = new Map<string, PendingAttachment[]>();
    const hook = setup(store);
    act(() => hook.result.current.setAttachments([shot]));
    act(() => hook.result.current.setAttachments([]));
    expect(store.has("a")).toBe(false);
  });

  it("carries a new session's attachments to its file once it has one", () => {
    const store = new Map<string, PendingAttachment[]>();
    const hook = setup(store);
    hook.rerender({ sessionKey: "new:main:code:/p" });
    act(() => hook.result.current.setAttachments([shot]));
    hook.rerender({ sessionKey: "/s/new.jsonl" });
    expect(store.get("/s/new.jsonl")).toEqual([shot]);
    expect(hook.result.current.attachments).toEqual([shot]);
  });

  it("drops a new session's entry once its first message took the attachments", () => {
    const store = new Map<string, PendingAttachment[]>();
    const hook = setup(store);
    hook.rerender({ sessionKey: "new:main:code:/p" });
    act(() => hook.result.current.setAttachments([shot]));
    act(() => {
      hook.result.current.setAttachments([]);
      hook.rerender({ sessionKey: "/s/new.jsonl" });
    });
    expect(store.size).toBe(0);
  });
});
