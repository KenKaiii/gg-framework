// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkingLineSlot } from "./WorkingLine";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const steps = Array.from({ length: 19 }, (_, i) => `Action ${i + 1}`);
const base = { active: true, startedAt: 100_000, activity: "Running checks…" };

describe("live progress", () => {
  it("shows three rows after 30 seconds, expands the full plan and rolls with markers", () => {
    vi.useFakeTimers();
    vi.setSystemTime(129_000);
    const updates = [
      {
        at: 128_000,
        done: "Fixed navigation",
        now: "Testing cursor",
        next: "Check speech",
        planDone: 11,
      },
    ];
    const props = { ...base, updates, plan: { done: 11, total: 19, steps } };
    const { container, rerender } = render(<WorkingLineSlot {...props} />);
    expect(container.querySelector(".work-summary")).toBeNull();
    act(() => vi.advanceTimersByTime(1000));
    expect(container.querySelectorAll(".work-row")).toHaveLength(3);
    const marks = container.querySelectorAll(".work-mark");
    expect(marks).toHaveLength(4);
    expect(marks[0]?.querySelector('[data-icon="checked"]')).toBeTruthy();
    expect(marks[1]?.querySelector("[data-ring]")).toBeTruthy();
    expect(marks[2]?.querySelector('[data-icon="circle"]')).toBeTruthy();
    expect(marks[3]?.querySelector('[data-icon="chevr"]')).toBeTruthy();
    expect(screen.getByText("Testing cursor")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    const toggle = screen.getByRole("button", { name: /step 12 of 19/ });
    fireEvent.click(toggle);
    const list = screen.getByRole("list", { name: "Plan steps" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(19);
    expect(list.querySelectorAll('[data-phase="Done"]')).toHaveLength(11);
    expect(list.querySelectorAll("li > .work-mark")).toHaveLength(19);
    expect(list.querySelector('[aria-current="step"]')?.textContent).toContain("Action 12");
    rerender(<WorkingLineSlot {...props} plan={{ done: 12, total: 19, steps }} />);
    expect(screen.getByRole("status").textContent).toContain("NowAction 13");
    expect(screen.getByRole("status").textContent).not.toContain("Testing cursor");
    expect(list.querySelector('[aria-current="step"]')?.textContent).toContain("Action 13");
    fireEvent.click(toggle);
    expect(screen.queryByRole("list")).toBeNull();
    rerender(<WorkingLineSlot {...props} state="waiting" />);
    expect(screen.getByText("Waiting for you")).toBeTruthy();
    rerender(<WorkingLineSlot {...props} active={false} />);
    expect(container.querySelector(".work-progress")).toBeNull();
  });

  it("passes wheel gestures to the transcript only at the edge of the details", () => {
    const wheel = vi.fn();
    render(
      <div onWheel={wheel}>
        <WorkingLineSlot {...base} plan={{ done: 1, total: 19, steps }} />
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: /step 2 of 19/ }));
    const details = screen.getByRole("region", { name: "Work progress" });
    Object.defineProperties(details, {
      scrollHeight: { value: 500 },
      clientHeight: { value: 200 },
    });
    details.scrollTop = 100;
    fireEvent.wheel(details, { deltaY: -30 });
    fireEvent.wheel(details, { deltaY: 30 });
    expect(wheel).not.toHaveBeenCalled();
    details.scrollTop = 0;
    fireEvent.wheel(details, { deltaY: -30 });
    details.scrollTop = 300;
    fireEvent.wheel(details, { deltaY: 30 });
    expect(wheel).toHaveBeenCalledTimes(2);
  });

  it("uses real activity until a report arrives and keeps the last result without inventing a next step", () => {
    vi.useFakeTimers();
    vi.setSystemTime(161_000);
    const { rerender } = render(<WorkingLineSlot {...base} />);
    expect(screen.getByText("Running checks…")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("NowRunning checks…");
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<WorkingLineSlot {...base} updates={[{ at: 122_000, now: "Tracing" }]} />);
    expect(screen.getByRole("status").textContent).toBe("NowTracing");
    rerender(
      <WorkingLineSlot
        {...base}
        updates={[
          { at: 125_000, done: "Found cause", now: "Editing" },
          { at: 156_000, now: "Checking" },
        ]}
      />,
    );
    expect(screen.getByText("Found cause")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("DoneFound causeNowChecking");
    fireEvent.click(screen.getByRole("button", { name: /2 updates/ }));
    expect(screen.getByText("25s")).toBeTruthy();
    expect(screen.getByText("56s")).toBeTruthy();
    rerender(<WorkingLineSlot {...base} active={false} folded />);
    expect(screen.queryByRole("region")).toBeNull();
  });
});
