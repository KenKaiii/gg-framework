// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useMenuAnchorX } from "./textarea-caret";

describe("useMenuAnchorX", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("keeps the menu's x while it closes, so the exit doesn't jump left", () => {
    const box = document.createElement("div");
    const field = document.createElement("textarea");
    field.setAttribute("data-composer-input", "");
    field.value = "run /re";
    box.appendChild(field);
    document.body.appendChild(box);
    const ref = { current: box };
    const { rerender } = renderHook(
      ({ anchor }: { anchor: number | null }) => useMenuAnchorX(ref, anchor, field.value),
      { initialProps: { anchor: 4 as number | null } },
    );
    expect(box.style.getPropertyValue("--menu-x")).toMatch(/^\d+px$/);
    box.style.setProperty("--menu-x", "40px");
    rerender({ anchor: null });
    expect(box.style.getPropertyValue("--menu-x")).toBe("40px");
  });
});
