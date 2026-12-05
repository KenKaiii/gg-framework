import { describe, expect, it } from "vitest";
import { dockGlides, dockStepped, nextDockHeight } from "./dock-height";

/** A dock at `layout` CSS px whose viewport rect is scaled by the page zoom. */
function dock(
  layout: number,
  zoom = 1,
): { offsetHeight: number; getBoundingClientRect: () => { height: number } } {
  return { offsetHeight: layout, getBoundingClientRect: () => ({ height: layout * zoom }) };
}

describe("nextDockHeight", () => {
  it("writes a new height", () => {
    expect(nextDockHeight(dock(172), "160px")).toBe("172px");
  });

  it("leaves an unchanged height alone", () => {
    expect(nextDockHeight(dock(160), "160px")).toBeNull();
  });

  it("keeps the last height while the dock is hidden (measures 0)", () => {
    expect(nextDockHeight(dock(0), "160px")).toBeNull();
  });

  // Regression: the zoomed viewport rect was written back as a CSS length and
  // zoomed again, so zooming out left the transcript under the composer.
  it("uses layout pixels, not the zoomed viewport rect", () => {
    expect(nextDockHeight(dock(150, 0.8), "0px")).toBe("150px");
    expect(nextDockHeight(dock(150, 1.2), "150px")).toBeNull();
  });
});

describe("dockStepped", () => {
  // Regression: opening a Deck panel or deleting a draft moved every message
  // the whole way in one frame, because the observer only ever followed.
  it("calls a jump of a panel or a wrapped draft a step", () => {
    expect(dockStepped("133px", "188px")).toBe(true);
    expect(dockStepped("236px", "133px")).toBe(true);
  });

  it("follows the small frames of a strip easing open", () => {
    expect(dockStepped("133px", "141px")).toBe(false);
    expect(dockStepped("141px", "162px")).toBe(false);
  });

  it("does not glide in from the first measurement", () => {
    expect(dockStepped("", "133px")).toBe(false);
  });
});

describe("dockGlides", () => {
  const calm = { settling: false, capturing: false, resizing: false };
  it("glides a step once the session has opened", () => {
    expect(dockGlides("120px", "220px", calm)).toBe(true);
  });
  it("follows a step while a session is opening, so its chat never rises from below", () => {
    expect(dockGlides("120px", "220px", { ...calm, settling: true })).toBe(false);
  });
  it("never glides a small change, a capture in flight or a resize", () => {
    expect(dockGlides("120px", "130px", calm)).toBe(false);
    expect(dockGlides("120px", "220px", { ...calm, capturing: true })).toBe(false);
    expect(dockGlides("120px", "220px", { ...calm, resizing: true })).toBe(false);
  });
});
