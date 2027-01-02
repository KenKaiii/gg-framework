// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { UPDATE_DOTS, UpdateDots } from "./UpdateDots";

afterEach(cleanup);

const dots = () => [...document.querySelectorAll(".update-dots i")];

describe("UpdateDots", () => {
  it("lights whole dots for the download so far, and pulses the next", () => {
    render(<UpdateDots percent={42} />);
    expect(dots()).toHaveLength(UPDATE_DOTS);
    expect(dots().filter((d) => d.hasAttribute("data-on"))).toHaveLength(4);
    expect(dots()[4]!.hasAttribute("data-next")).toBe(true);
  });

  it("is full at 100 with nothing left to pulse, and clamps out-of-range values", () => {
    render(<UpdateDots percent={140} />);
    expect(dots().every((d) => d.hasAttribute("data-on"))).toBe(true);
    expect(dots().some((d) => d.hasAttribute("data-next"))).toBe(false);
  });
});
