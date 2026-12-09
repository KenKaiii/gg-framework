// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./agent", () => ({
  openProjectPath: vi.fn(),
  openUrl: vi.fn(),
  readChatImage: vi.fn(),
  sendPrompt: vi.fn(),
}));

const { Markdown } = await import("./Markdown");

afterEach(cleanup);

describe("math in replies", () => {
  it("renders inline math with KaTeX once it loads, showing the source meanwhile", async () => {
    const { container } = render(<Markdown>{"Energy: $E = mc^2$, and $a_1$ or $b_1$."}</Markdown>);
    await vi.waitFor(() => expect(container.querySelectorAll(".math .katex")).toHaveLength(3));
    // Markdown never saw the underscores, so nothing turned italic.
    expect(container.querySelector("em")).toBeNull();
    expect(container.querySelector(".math annotation")?.textContent).toBe("E = mc^2");
  });

  it("renders display math and ```math blocks on their own lines", async () => {
    const { container } = render(
      <Markdown>{"Then\n\n$$\n\\nabla \\cdot E = 0\n$$\n\n```math\n\\frac{a}{b}\n```"}</Markdown>,
    );
    await vi.waitFor(() =>
      expect(container.querySelectorAll(".math-block .katex-display")).toHaveLength(2),
    );
    expect(container.textContent).toContain("∇");
  });

  it("falls back to code when the TeX is invalid", async () => {
    const { container } = render(
      <Markdown>{"Broken: $\\frac{a$ here\n\n```math\n\\begin{x\n```"}</Markdown>,
    );
    await vi.waitFor(() => expect(container.querySelector("code")?.textContent).toBe("$\\frac{a$"));
    expect(screen.getByRole("region", { name: "LaTeX code" }).textContent).toContain("\\begin{x");
  });

  it("leaves dollar amounts and code alone", () => {
    const { container } = render(<Markdown>{"It costs $5 and $10. Run `echo $A$B`."}</Markdown>);
    expect(container.textContent).toContain("It costs $5 and $10.");
    expect(container.querySelector("code")?.textContent).toBe("echo $A$B");
  });
});
