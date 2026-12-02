// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { IconRail } from "./IconRail";

afterEach(cleanup);

const noop = () => {};
const base = { current: null, onNewSession: noop, onSearch: noop, onMode: noop, onSettings: noop };

describe("IconRail usage ring", () => {
  it("fills to the usage and keeps the full readout in its tooltip", () => {
    render(
      <IconRail
        {...base}
        usage={{ label: "Weekly usage", percent: 57.6, title: "Claude Weekly usage: 58% used" }}
      />,
    );
    const ring = screen.getByRole("meter", { name: "Weekly usage" });
    expect(ring.getAttribute("aria-valuenow")).toBe("58");
    expect(ring.getAttribute("title")).toBe("Claude Weekly usage: 58% used");
    expect(ring.hasAttribute("data-hot")).toBe(false);
    expect(ring.querySelector(".rusage-arc")?.getAttribute("stroke-dasharray")).toBe("58 100");
  });

  it("reads hot when nearly full, and isn't there without usage", () => {
    const { rerender } = render(
      <IconRail {...base} usage={{ label: "5-hour usage", percent: 92, title: "t" }} />,
    );
    expect(screen.getByRole("meter").hasAttribute("data-hot")).toBe(true);
    rerender(<IconRail {...base} usage={null} />);
    expect(screen.queryByRole("meter")).toBeNull();
  });
});
