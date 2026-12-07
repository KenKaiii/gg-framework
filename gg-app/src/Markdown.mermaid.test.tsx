// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./agent", () => ({ openProjectPath: vi.fn(), openUrl: vi.fn(), sendPrompt: vi.fn() }));
vi.mock("./toast", () => ({ toast: vi.fn() }));

import { Markdown } from "./Markdown";

const SOURCE = "flowchart TD\n  A[Press Send] --> B{Ready?}\n  B -->|yes| C[Stream reply]";
const FENCE = "```mermaid\n" + SOURCE + "\n```";

afterEach(cleanup);

describe("mermaid fences", () => {
  it("draws a flowchart instead of showing its source in a code block", () => {
    const { container } = render(<Markdown>{`Here it is:\n\n${FENCE}`}</Markdown>);
    expect(screen.getByRole("img", { name: "Flowchart, 3 steps" })).toBeTruthy();
    expect(container.querySelector(".code-block")).toBeNull();
    expect(container.querySelector(".mermaid-ink")?.textContent).toContain("│ Press Send │");
  });

  it("swaps to the source and back, and copies the source", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const { container } = render(<Markdown>{FENCE}</Markdown>);
    fireEvent.click(screen.getByRole("button", { name: "source" }));
    expect(container.querySelector(".mermaid-src")?.textContent).toBe(SOURCE);
    fireEvent.click(screen.getByRole("button", { name: "diagram" }));
    expect(screen.getByRole("img")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "copy" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "copied" })).toBeTruthy());
    expect(writeText).toHaveBeenCalledWith(SOURCE);
  });

  it("keeps the same drawing when the reply finishes streaming", () => {
    const { container, rerender } = render(<Markdown animate>{FENCE}</Markdown>);
    const figure = container.querySelector("figure.mermaid");
    expect(figure).not.toBeNull();
    rerender(<Markdown>{`${FENCE}\n\nThat's the loop.`}</Markdown>);
    // Remounting would rebuild the drawing and restart its draw-in.
    expect(container.querySelector("figure.mermaid")).toBe(figure);
  });

  it("waits for a fence still streaming in", () => {
    const { container } = render(
      <Markdown animate>{"```mermaid\nflowchart TD\n  A --> B"}</Markdown>,
    );
    expect(screen.getByRole("status").textContent).toContain("drawing diagram");
    expect(container.querySelector(".mermaid-ink")).toBeNull();
  });

  it("says why a broken diagram can't be drawn and shows its source", () => {
    const { container } = render(
      <Markdown>{"```mermaid\nflowchart TD\n  A[Open --> B\n```"}</Markdown>,
    );
    expect(container.querySelector(".mermaid-note")?.textContent).toContain("line 2: missing ]");
    expect(container.querySelector(".mermaid-src")?.textContent).toContain("A[Open --> B");
  });

  it("leaves kinds it doesn't draw as a code block", () => {
    const { container } = render(<Markdown>{'```mermaid\npie\n  "a": 1\n```'}</Markdown>);
    expect(container.querySelector(".code-block")).not.toBeNull();
    expect(container.querySelector(".mermaid")).toBeNull();
  });
});
