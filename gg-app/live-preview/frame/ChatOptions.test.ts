// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ChatOptions } from "./ChatOptions";

afterEach(cleanup);

it("keeps Escape working when the browser doesn't focus clicked buttons", () => {
  const view = render(createElement(ChatOptions, { place: vi.fn(), hide: vi.fn() }));
  const trigger = view.getByRole("button", { name: "Chat options" });
  fireEvent.click(trigger);
  expect(document.activeElement).toBe(view.getByRole("button", { name: "Top left" }));
  expect(view.getByRole("dialog").classList.contains("pop-panel")).toBe(true);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(trigger);
});
