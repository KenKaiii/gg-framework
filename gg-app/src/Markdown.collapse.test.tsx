// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CODE_MOUNT_LINES, ROW_COLLAPSE_CHARS } from "./collapse";

vi.mock("./agent", () => ({
  openProjectPath: vi.fn(),
  openUrl: vi.fn(),
  sendPrompt: vi.fn(),
}));

const { Markdown } = await import("./Markdown");

const fence = (lineCount: number): string =>
  ["```ts", ...Array.from({ length: lineCount }, (_, i) => `const v${i} = ${i};`), "```"].join(
    "\n",
  );

describe("oversized output folding", () => {
  it("renders an ordinary block in full, with no expand control", () => {
    render(<Markdown>{fence(40)}</Markdown>);
    // Syntax highlighting splits each line across spans, so assert on the
    // block's combined text rather than any single element.
    expect(document.body.textContent).toContain("const v0 = 0;");
    expect(document.body.textContent).toContain("const v39 = 39;");
    expect(screen.queryByRole("button", { name: /Show all/ })).toBeNull();
  });

  it("mounts only the head of a dump and withholds the rest from the DOM", () => {
    const { container } = render(<Markdown>{fence(1000)}</Markdown>);
    const text = document.body.textContent ?? "";
    expect(text).toContain("const v0 = 0;");
    // The rest is genuinely absent, not merely hidden with CSS. That is the
    // memory win: 600 lines of highlighted markup never get mounted.
    expect(text).toContain(`const v${CODE_MOUNT_LINES - 1} =`);
    expect(text).not.toContain(`const v${CODE_MOUNT_LINES} =`);
    expect(container.querySelectorAll(".code-line")).toHaveLength(CODE_MOUNT_LINES);
  });

  it("names the full length so the cut is not a mystery, and shows it all on demand", () => {
    render(<Markdown>{fence(1000)}</Markdown>);
    fireEvent.click(screen.getByRole("button", { name: "Show all 1000 lines" }));
    expect(document.body.textContent).toContain("const v999 = 999;");
    expect(screen.queryByRole("button", { name: /Show all/ })).toBeNull();
  });

  it("copies the whole block, even the part not mounted", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    render(<Markdown>{fence(1000)}</Markdown>);
    fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
    expect(writeText).toHaveBeenCalledWith(
      Array.from({ length: 1000 }, (_, i) => `const v${i} = ${i};`).join("\n"),
    );
    await screen.findByRole("button", { name: "Copied" });
  });

  it("folds a row made of many ordinary blocks, not just one huge block", () => {
    const paragraphs = Array.from(
      { length: 400 },
      (_, i) => `Paragraph ${i} ${"word ".repeat(20)}`,
    );
    render(<Markdown>{paragraphs.join("\n\n")}</Markdown>);
    const text = document.body.textContent ?? "";
    expect(text).toContain("Paragraph 0");
    expect(text).not.toContain("Paragraph 399");
    expect(screen.getByRole("button", { name: /Show full output/ })).toBeTruthy();
  });

  it("shows a large HTML preview inline as soon as its fence closes and keeps it mounted", () => {
    const source = `<p>${"x".repeat(ROW_COLLAPSE_CHARS)}</p>`;
    const reply = ["Here it is.", "", "```html", source, "```"].join("\n");
    const { rerender } = render(<Markdown animate>{reply}</Markdown>);
    const frame = screen.getByTitle("HTML preview");
    expect(frame.getAttribute("srcdoc")).toContain(source);
    rerender(<Markdown>{`${reply}\n\nAfter the preview.`}</Markdown>);
    expect(screen.getByTitle("HTML preview")).toBe(frame);
    expect(screen.getByText("After the preview.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Show full output/ })).toBeNull();
  });

  it("keeps every HTML preview visible even after unrelated folded output", () => {
    const reply = [
      "Intro",
      "hidden dump " + "x".repeat(ROW_COLLAPSE_CHARS),
      "```html page.html\n<p>One</p>\n```",
      "~~~htm\n<p>Two</p>\n~~~",
    ].join("\n\n");
    render(<Markdown>{reply}</Markdown>);
    const previews = screen.getAllByTitle("HTML preview");
    expect(previews).toHaveLength(2);
    expect(document.body.textContent).not.toContain("hidden dump");
    fireEvent.click(screen.getByRole("button", { name: /Show full output/ }));
    expect(document.body.textContent).toContain("hidden dump");
    expect(screen.getAllByTitle("HTML preview")[0]).toBe(previews[0]);
    expect(screen.getAllByTitle("HTML preview")[1]).toBe(previews[1]);
  });

  it("leaves an ordinary reply completely untouched", () => {
    render(<Markdown>{"Here is the fix.\n\nIt works now."}</Markdown>);
    expect(document.body.textContent).toContain("It works now.");
    expect(screen.queryByRole("button", { name: /Show full output/ })).toBeNull();
  });
});

describe("code block header and lines", () => {
  it("shows the filename from the fence, the language, and Wrap on by default", () => {
    const { container } = render(<Markdown>{"```ts src/a.ts\nconst a = 1;\n```"}</Markdown>);
    expect(container.querySelector(".code-file")?.textContent).toBe("src/a.ts");
    expect(container.querySelector(".code-lang")?.textContent).toBe("TypeScript");
    const block = screen.getByRole("region", { name: "src/a.ts, TypeScript" });
    expect(block.hasAttribute("data-wrap")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Wrap lines" }));
    expect(block.hasAttribute("data-wrap")).toBe(false);
    expect(screen.getByRole("button", { name: "Wrap lines" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
  });

  it("labels a fence with no language as Text, with no filename", () => {
    const { container } = render(<Markdown>{"```\nplain\n```"}</Markdown>);
    expect(container.querySelector(".code-lang")?.textContent).toBe("Text");
    expect(container.querySelector(".code-file")).toBeNull();
  });

  it("puts each line, highlighted, in its own span and keeps the text intact", () => {
    const source = "const a = `x\ny`;\n\nlet b = 2;";
    const { container } = render(<Markdown>{"```ts\n" + source + "\n```"}</Markdown>);
    const lines = [...container.querySelectorAll(".code-line")];
    expect(lines.map((line) => line.textContent)).toEqual([
      "const a = `x\n",
      "y`;\n",
      "\n",
      "let b = 2;\n",
    ]);
    // The template string spans two lines: its highlight is re-opened on the second.
    expect(lines[1]!.querySelector(".hljs-string")?.textContent).toBe("y`");
    expect(container.querySelector("pre")?.textContent).toBe(`${source}\n`);
  });
});
