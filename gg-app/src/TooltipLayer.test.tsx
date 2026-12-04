// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { placeTooltip, TooltipLayer } from "./TooltipLayer";

describe("placeTooltip", () => {
  const viewport = { width: 800, height: 600 };
  const tip = { width: 100, height: 30 };

  it.each([
    {
      name: "centres above an anchor with room",
      anchor: { left: 350, top: 300, width: 100, height: 20 },
      want: { left: 350, top: 264, side: "top" },
    },
    {
      name: "flips below an anchor hugging the top edge",
      anchor: { left: 350, top: 10, width: 100, height: 20 },
      want: { left: 350, top: 36, side: "bottom" },
    },
    {
      name: "clamps inside the left edge",
      anchor: { left: 0, top: 300, width: 20, height: 20 },
      want: { left: 8, top: 264, side: "top" },
    },
    {
      name: "clamps inside the right edge",
      anchor: { left: 780, top: 300, width: 20, height: 20 },
      want: { left: 692, top: 264, side: "top" },
    },
  ])("$name", ({ anchor, want }) => {
    expect(placeTooltip(anchor, tip, viewport)).toEqual(want);
  });
  it("sits beside a sidebar row, centred on it, so it never covers the rows around it", () => {
    const row = { left: 60, top: 300, width: 230, height: 30 };
    expect(placeTooltip(row, tip, viewport, "right")).toEqual({
      left: 296,
      top: 300,
      side: "right",
    });
  });

  it("falls back to above when there's no room on the right", () => {
    const row = { left: 650, top: 300, width: 100, height: 30 };
    expect(placeTooltip(row, tip, viewport, "right").side).toBe("top");
  });
});

describe("TooltipLayer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  function setup(): { icon: HTMLElement; labelled: HTMLElement } {
    render(
      <>
        <TooltipLayer />
        <button type="button" title="Export chat">
          <svg />
        </button>
        <button type="button" title="Installs and restarts">
          Update
        </button>
        <p>plain text</p>
      </>,
    );
    return {
      icon: screen.getByRole("button", { name: "Export chat" }),
      labelled: screen.getByRole("button", { name: "Update" }),
    };
  }

  /** A real hover: the pointer enters the control, then moves on it. */
  function hover(el: HTMLElement): void {
    fireEvent.pointerOver(el);
    fireEvent.pointerMove(el);
  }

  it("shows after a hover delay and suppresses the native title meanwhile", () => {
    const { labelled } = setup();

    hover(labelled);
    expect(labelled.hasAttribute("title")).toBe(false);
    expect(screen.queryByRole("tooltip")).toBeNull();

    act(() => {
      vi.advanceTimersByTime(450);
    });
    const tip = screen.getByRole("tooltip");
    expect(tip.textContent).toBe("Installs and restarts");
    expect(labelled.getAttribute("aria-describedby")).toBe(tip.id);
  });

  it("restores the title and its own attributes when the pointer moves away", () => {
    const { labelled } = setup();
    hover(labelled);
    act(() => {
      vi.advanceTimersByTime(450);
    });

    fireEvent.pointerOver(screen.getByText("plain text"));

    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(labelled.getAttribute("title")).toBe("Installs and restarts");
    expect(labelled.hasAttribute("aria-describedby")).toBe(false);
  });

  it("keeps an icon-only control named while its title is set aside", () => {
    const { icon } = setup();

    fireEvent.pointerOver(icon);

    expect(icon.hasAttribute("title")).toBe(false);
    expect(icon.getAttribute("aria-label")).toBe("Export chat");
    fireEvent.pointerOver(screen.getByText("plain text"));
    expect(icon.hasAttribute("aria-label")).toBe(false);
  });

  it("shows immediately when moving between titled controls (warm)", () => {
    const { icon, labelled } = setup();
    hover(icon);
    act(() => {
      vi.advanceTimersByTime(450);
    });

    fireEvent.pointerOver(labelled);

    expect(screen.getByRole("tooltip").textContent).toBe("Installs and restarts");
  });

  it("hides on click and stays hidden while the pointer remains on that control", () => {
    const { labelled } = setup();
    hover(labelled);
    act(() => {
      vi.advanceTimersByTime(450);
    });

    fireEvent.pointerDown(labelled);
    hover(labelled);
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("stays quiet when a control appears under a cursor that isn't moving", () => {
    const { labelled } = setup();

    // pointerover with no pointermove: the view changed under a resting cursor.
    fireEvent.pointerOver(labelled);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByRole("tooltip")).toBeNull();

    fireEvent.pointerMove(labelled);
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(screen.getByRole("tooltip").textContent).toBe("Installs and restarts");
  });

  it("shows at once on keyboard focus and Escape dismisses only the tooltip", () => {
    const { labelled } = setup();
    const outer = vi.fn();
    document.addEventListener("keydown", outer);

    fireEvent.keyDown(document, { key: "Tab" });
    act(() => {
      labelled.focus();
    });
    expect(screen.getByRole("tooltip").textContent).toBe("Installs and restarts");
    outer.mockClear();

    fireEvent.keyDown(labelled, { key: "Escape" });

    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(outer).not.toHaveBeenCalled();
    document.removeEventListener("keydown", outer);
  });

  it("does not show on pointer-initiated focus", () => {
    const { labelled } = setup();

    fireEvent.pointerDown(labelled);
    act(() => {
      labelled.focus();
    });

    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("fades out after the pointer leaves, then removes the hint", () => {
    const { labelled } = setup();
    hover(labelled);
    act(() => {
      vi.advanceTimersByTime(450);
    });

    fireEvent.pointerOver(screen.getByText("plain text"));

    // Still on screen for the exit, but no longer a tooltip to assistive tech.
    const fading = document.querySelector(".gg-tooltip");
    expect(fading?.hasAttribute("data-leaving")).toBe(true);
    expect(fading?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.queryByRole("tooltip")).toBeNull();

    act(() => {
      vi.advanceTimersByTime(120);
    });

    expect(document.querySelector(".gg-tooltip")).toBeNull();
  });

  it("shows the next hint in place of a fading one", () => {
    const { icon, labelled } = setup();
    hover(icon);
    act(() => {
      vi.advanceTimersByTime(450);
    });
    fireEvent.pointerOver(screen.getByText("plain text"));

    fireEvent.pointerOver(labelled);

    const tips = document.querySelectorAll(".gg-tooltip");
    expect(tips).toHaveLength(1);
    expect(tips[0]?.hasAttribute("data-leaving")).toBe(false);
    expect(screen.getByRole("tooltip").textContent).toBe("Installs and restarts");
    // The pending exit must not remove the hint that replaced it.
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.getByRole("tooltip").textContent).toBe("Installs and restarts");
  });

  it("splits a data-tip=split hint into a headline and a detail line", () => {
    render(
      <>
        <TooltipLayer />
        <div
          role="meter"
          aria-label="Weekly usage"
          data-tip="split"
          title={"Weekly usage · 79% used\nAnthropic · Resets in 4h"}
        />
      </>,
    );
    hover(screen.getByRole("meter"));
    act(() => {
      vi.advanceTimersByTime(450);
    });
    const tip = screen.getByRole("tooltip");
    expect(tip.querySelector(".gg-tooltip-head")?.textContent).toBe("Weekly usage · 79% used");
    expect(tip.querySelector(".gg-tooltip-detail")?.textContent).toBe("Anthropic · Resets in 4h");
  });

  it("keeps a one-line split hint plain", () => {
    render(
      <>
        <TooltipLayer />
        <button type="button" data-tip="split" title="Pricing table">
          Row
        </button>
      </>,
    );
    hover(screen.getByRole("button", { name: "Row" }));
    act(() => {
      vi.advanceTimersByTime(450);
    });
    const tip = screen.getByRole("tooltip");
    expect(tip.hasAttribute("data-split")).toBe(false);
    expect(tip.textContent).toBe("Pricing table");
  });
});
