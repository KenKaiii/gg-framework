// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AppBrand, BrandMark, FACE_MASK } from "./AppBrand";
import { FACE } from "./boot-face";

afterEach(cleanup);

describe("AppBrand", () => {
  it("shows the mode name without a duplicate sidebar icon in the header", () => {
    const { container } = render(<AppBrand name="GG Coder" />);
    expect(screen.getByText("GG Coder").closest(".app-brand")).toBeTruthy();
    expect(container.querySelector(".app-brand-mark")).toBeNull();
  });

  it("keeps the animated face on the sidebar's Home button", () => {
    render(<BrandMark />);
    const mark = document.querySelector<HTMLElement>(".app-brand-mark");
    expect(mark?.getAttribute("aria-hidden")).toBe("true");
    expect(mark?.style.getPropertyValue("--brand-mask")).toBe(FACE_MASK);
  });

  it("draws one round bead per bead of the splash's face", () => {
    const svg = decodeURIComponent(FACE_MASK);
    const beads = FACE.join("").split("#").length - 1;
    expect(svg.match(/<circle /g)).toHaveLength(beads);
    expect(svg).toContain(`viewBox="0 0 ${FACE[0].length} ${FACE.length}"`);
  });

  it("holds the widest of the names it may show, hidden, so what follows it never moves", () => {
    render(<AppBrand name="GG Chat" reserve={["GG Coder", "GG Chat", "GG Motion"]} />);
    const held = [...document.querySelectorAll(".app-brand-hold")];
    expect(held.map((el) => el.textContent)).toEqual(["GG Coder", "GG Motion"]);
    for (const el of held) expect(el.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getAllByText("GG Chat")).toHaveLength(1);
  });
});
