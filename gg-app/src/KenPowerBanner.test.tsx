// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const motion = vi.hoisted(() => ({ allowed: true }));
vi.mock("./studio-ticker", () => ({ studioMotionAllowed: () => motion.allowed }));

import { AsciiNotice, KenPowerBanner, noticeTimeline } from "./KenPowerBanner";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  motion.allowed = true;
});

describe("KenPowerBanner", () => {
  it("says it in ASCII lettering, with no card or mark around it", () => {
    motion.allowed = false;
    const { container } = render(<KenPowerBanner mode="on" onDone={() => undefined} />);
    const words = container.querySelector("pre.ascii.ken-power-words");
    expect(words?.textContent).toMatch(/[░▒▓█]/);
    expect(container.querySelector(".ken-power-banner, canvas")).toBeNull();
  });

  it("goes by itself once the words have crumbled away", () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    render(<KenPowerBanner mode="off" onDone={onDone} />);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(onDone).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("says TLDR IS OFF in the same lettering, at the same pace", () => {
    motion.allowed = false;
    const { container } = render(<AsciiNotice label="TLDR IS OFF" onDone={() => undefined} />);
    expect(container.querySelector("pre.ascii.ken-power-words")?.textContent).toMatch(/[░▒▓█]/);
    const tldr = noticeTimeline("TLDR IS OFF");
    expect(tldr.start).toBeLessThan(tldr.rest);
    expect(tldr.rest).toBeLessThan(tldr.end);
  });

  it("holds the words on screen between gathering in and crumbling out", () => {
    const { start, rest, end } = noticeTimeline("KEN IS OFF");
    expect(start).toBeLessThan(rest);
    expect(rest).toBeLessThan(end);
  });
});
