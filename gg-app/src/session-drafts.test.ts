// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { continueSession } from "./session-continuations";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  DRAFTS_KEY,
  MAX_DRAFTS,
  draftKey,
  readDrafts,
  useSessionDrafts,
  withDraft,
} from "./session-drafts";

function useComposer(initialKey: string | null) {
  const [key, setKey] = useState(initialKey);
  const [input, setInput] = useState("");
  const draft = useSessionDrafts(key, input, setInput, localStorage);
  return { input, setInput, setKey, ...draft };
}

afterEach(() => localStorage.clear());

describe("useSessionDrafts", () => {
  it("restores a Ken reply only with its own draft, including a late failed send", () => {
    const source = { conversationId: "a", runId: "run" };
    const { result } = renderHook(() => useComposer("a"));
    act(() => {
      result.current.setInput("@Ken Why?");
      result.current.setSource(source);
    });
    act(() => result.current.setKey("b"));
    expect(result.current.source).toBeUndefined();
    act(() => result.current.setKey("a"));
    expect(result.current).toMatchObject({ input: "@Ken Why?", source });
    const retry = result.current.restore;
    act(() => result.current.setInput(""));
    expect(result.current.source).toBeUndefined();
    act(() => result.current.setKey("b"));
    act(() => retry("@Ken Why?", source));
    expect(result.current.source).toBeUndefined();
    act(() => result.current.setKey("a"));
    expect(result.current).toMatchObject({ input: "@Ken Why?", source });
  });

  // Regression: text typed in one session stayed in the box after switching to another.
  it("keeps each session's text with that session across switches", () => {
    const { result } = renderHook(() => useComposer("/s/a.jsonl"));
    act(() => result.current.setInput("draft for A"));
    act(() => result.current.setKey(null));
    act(() => result.current.setKey("/s/b.jsonl"));
    expect(result.current.input).toBe("");
    act(() => result.current.setInput("draft for B"));
    act(() => result.current.setKey(null));
    act(() => result.current.setKey("/s/a.jsonl"));
    expect(result.current.input).toBe("draft for A");
    act(() => result.current.setKey("/s/b.jsonl"));
    expect(result.current.input).toBe("draft for B");
  });

  it("puts a stopped queue back alongside the original draft after a switch", () => {
    const { result } = renderHook(() => useComposer("/s/one.jsonl"));
    const restore = result.current.restore;
    act(() => result.current.setInput("draft"));
    act(() => result.current.setKey("/s/two.jsonl"));
    act(() => restore("queued"));
    expect(result.current.input).toBe("");
    act(() => result.current.setKey("/s/one.jsonl"));
    expect(result.current.input).toBe("draft\n\nqueued");
  });

  it("keeps the text when a new session gets its file on its first message", () => {
    const { result } = renderHook(() => useComposer("new:main:code:/p"));
    act(() => result.current.setInput("follow-up"));
    act(() => result.current.setKey("/s/new.jsonl"));
    expect(result.current.input).toBe("follow-up");
    expect(readDrafts(localStorage)["new:main:code:/p"]).toBeUndefined();
  });

  it("moves a pending edit through checkpoints before the delayed save", () => {
    localStorage.setItem(DRAFTS_KEY, JSON.stringify({ old: "previous", other: "untouched" }));
    const { result } = renderHook(() => useComposer("old"));
    act(() => result.current.setInput("still typing"));
    continueSession("old", "middle");
    continueSession("middle", "latest");
    act(() => result.current.setKey("latest"));
    expect(result.current.input).toBe("still typing");
    expect(readDrafts(localStorage)).toEqual({ latest: "still typing", other: "untouched" });
  });

  it("swaps when leaving a new session for a saved one", () => {
    const { result } = renderHook(() => useComposer("new:main:code:/p"));
    act(() => result.current.setInput("unsent idea"));
    act(() => result.current.setKey(null));
    act(() => result.current.setKey("/s/a.jsonl"));
    expect(result.current.input).toBe("");
    act(() => result.current.setKey(null));
    act(() => result.current.setKey("new:main:code:/p"));
    expect(result.current.input).toBe("unsent idea");
  });

  it("brings a saved draft back when the window opens its session", () => {
    localStorage.setItem(DRAFTS_KEY, JSON.stringify({ "/s/a.jsonl": "from last time" }));
    const { result } = renderHook(() => useComposer("/s/a.jsonl"));
    expect(result.current.input).toBe("from last time");
  });
});

describe("draft helpers", () => {
  it("keys a saved session by its file and a new one by window, mode and folder", () => {
    expect(draftKey({ sessionPath: "/s/a.jsonl.gz", cwd: "/p", mode: "code" }, "main")).toBe(
      "/s/a.jsonl",
    );
    expect(draftKey({ sessionPath: "", cwd: "/p", mode: "chat" }, "project-2")).toBe(
      "new:project-2:chat:/p",
    );
    expect(draftKey(null, "main")).toBeNull();
  });

  it("drops empty drafts and keeps only the newest", () => {
    expect(withDraft({ a: "x" }, "a", "  ")).toEqual({});
    let drafts: ReturnType<typeof readDrafts> = {};
    for (let i = 0; i <= MAX_DRAFTS; i++) drafts = withDraft(drafts, `k${i}`, "t");
    expect(Object.keys(drafts)).toHaveLength(MAX_DRAFTS);
    expect(drafts.k0).toBeUndefined();
  });
});
