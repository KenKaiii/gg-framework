// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { usePreviewNotes, noteText, noteMeta } from "./preview-notes";

it("keeps drafts and sent marks scoped, rechecks recalled targets and never exposes notes to the page", () => {
  const { result, rerender } = renderHook(
    ({ owner }: { owner: string | null }) => usePreviewNotes(owner, !owner),
    { initialProps: { owner: "a" as string | null } },
  );
  const url = "http://localhost/";
  const el = { selector: "h1", tag: "h1", text: "Hello", html: "<h1>Hello</h1>" };
  const box = { x: 1, y: 2, width: 0, height: 0 };
  const add = () => result.current.add(url, el, { box, anchor: box });
  act(() => {
    add();
    add();
  });
  act(() => {
    result.current.edit(2, "private");
    result.current.remove(1);
  });
  expect(result.current.blocked).toBe(true);
  act(() => result.current.check([{ id: 2, moved: false }], url));
  expect(result.current.blocked).toBe(false);
  expect(JSON.stringify(result.current.view(url, true))).not.toContain("private");
  expect(noteText("", result.current.draft)).toBe("#2: private");
  expect(noteMeta(result.current.draft, (u) => u).marks).toHaveLength(1);
  act(() => result.current.sent());
  rerender({ owner: "b" });
  expect(result.current.recall).toBeNull();
  rerender({ owner: "a" });
  act(() => result.current.recall?.());
  expect(result.current.blocked).toBe(true);
  expect(result.current.draft[0].note).toBe("private");
});
