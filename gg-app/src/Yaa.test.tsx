// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { expect, it } from "vitest";
import { isHomeBackgroundEnabled, setHomeBackgroundEnabled } from "./home-background";
import { HomeYaa } from "./Yaa";

it("keeps a face through refreshes and cycles through all ten on separate Home visits", () => {
  const frames = new Set<string>();
  for (let i = 0; i < 10; i++) {
    const { container, rerender, unmount } = render(<HomeYaa />);
    const face = () => container.querySelector<HTMLElement>(".yaa")!.style.backgroundPositionX;
    const first = face();
    rerender(<HomeYaa />);
    expect(face()).toBe(first);
    frames.add(first);
    unmount();
  }
  expect(frames.size).toBe(10);
});

it("switches Yaa's motion off without swapping the pose or remounting it", () => {
  const initial = isHomeBackgroundEnabled();
  const { container, unmount } = render(<HomeYaa />);
  const face = container.querySelector<HTMLElement>(".yaa")!;
  const pose = face.dataset.pose;
  try {
    act(() => setHomeBackgroundEnabled(true));
    expect(face.dataset.animate).toBe("true");
    act(() => setHomeBackgroundEnabled(false));
    expect(face.hasAttribute("data-animate")).toBe(false);
    expect(container.querySelector(".yaa")).toBe(face);
    expect(face.dataset.pose).toBe(pose);
  } finally {
    unmount();
    setHomeBackgroundEnabled(initial);
  }
});
