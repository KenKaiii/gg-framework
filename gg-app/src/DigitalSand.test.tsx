// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { DigitalSand } from "./DigitalSand";

afterEach(cleanup);

it("keeps the animation aligned and out of accessible and selectable chat text", () => {
  const { container, rerender } = render(<DigitalSand identity="alpha" />);
  const field = container.querySelector<HTMLElement>(".digital-sand")!;
  const original = field.dataset.grains;
  expect(original).toBeTruthy();
  expect(field.getAttribute("aria-hidden")).toBe("true");
  expect(field.textContent).toBe("");
  rerender(<DigitalSand identity="beta" />);
  expect(field.dataset.grains).not.toBe(original);
  expect(field.querySelector("span")?.dataset.grains).toBe(field.dataset.grains);
  rerender(<DigitalSand identity="alpha" />);
  expect(field.dataset.grains).toBe(original);
});
