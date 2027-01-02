// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./agent", () => ({
  openProjectPath: vi.fn(),
  openUrl: vi.fn(),
  readChatImage: vi.fn(),
  sendPrompt: vi.fn(),
}));

const { Markdown } = await import("./Markdown");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("math in replies", () => {
  it("renders inline math with KaTeX once it loads, showing the source meanwhile", async () => {
    const { container } = render(<Markdown>{"Energy: $E = mc^2$, and $a_1$ or $b_1$."}</Markdown>);
    await waitFor(() => expect(container.querySelectorAll(".math .katex")).toHaveLength(3));
    // Markdown never saw the underscores, so nothing turned italic.
    expect(container.querySelector("em")).toBeNull();
    expect(container.querySelector(".math annotation")?.textContent).toBe("E = mc^2");
  });

  it("renders display math and ```math blocks on their own lines", async () => {
    const { container } = render(
      <Markdown>{"Then\n\n$$\n\\nabla \\cdot E = 0\n$$\n\n```math\n\\frac{a}{b}\n```"}</Markdown>,
    );
    await waitFor(() =>
      expect(container.querySelectorAll(".math-block .katex-display")).toHaveLength(2),
    );
    expect(container.textContent).toContain("∇");
  });

  it("keeps powers and fractions positioned when the desktop CSP blocks HTML styles", async () => {
    // jsdom doesn't enforce CSP, so discard style attributes parsed from HTML strings.
    const setHtml = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML")!.set!;
    vi.spyOn(Element.prototype, "innerHTML", "set").mockImplementation(function (
      this: Element,
      html,
    ) {
      setHtml.call(this, html);
      this.querySelectorAll("[style]").forEach((node) => node.removeAttribute("style"));
    });
    const { container } = render(
      <Markdown>{"$t^2$\n\n$$\nf(t)=\\frac{1-(1+8t)e^{-8t}}{1-9e^{-8}}\n$$"}</Markdown>,
    );
    await waitFor(() => expect(container.querySelectorAll(".katex")).toHaveLength(2));
    for (const selector of [".math .msupsub", ".math-block .mfrac"]) {
      const row = container.querySelector<HTMLElement>(`${selector} .vlist > span`);
      expect(row?.style.top).toMatch(/em$/);
    }
  });

  it("keeps the vector arrow's width without setting a blocked SVG style attribute", async () => {
    const setAttribute = vi.spyOn(SVGElement.prototype, "setAttribute");
    const { container } = render(<Markdown>{"$\\vec{v}$"}</Markdown>);
    const arrow = await waitFor(() => {
      const svg = container.querySelector<SVGSVGElement>(".math .katex-html svg");
      expect(svg?.style.width).toMatch(/em$/);
      return svg!;
    });
    expect(arrow.style.width).toBe(arrow.getAttribute("width"));
    expect(setAttribute).not.toHaveBeenCalledWith("style", expect.anything());
  });

  it("falls back to code when the TeX is invalid", async () => {
    const { container } = render(
      <Markdown>{"Broken: $\\frac{a$ here\n\n```math\n\\begin{x\n```"}</Markdown>,
    );
    await waitFor(() => expect(container.querySelector("code")?.textContent).toBe("$\\frac{a$"));
    expect(screen.getByRole("region", { name: "LaTeX code" }).textContent).toContain("\\begin{x");
  });

  it("leaves dollar amounts and code alone", () => {
    const { container } = render(<Markdown>{"It costs $5 and $10. Run `echo $A$B`."}</Markdown>);
    expect(container.textContent).toContain("It costs $5 and $10.");
    expect(container.querySelector("code")?.textContent).toBe("echo $A$B");
  });
});
