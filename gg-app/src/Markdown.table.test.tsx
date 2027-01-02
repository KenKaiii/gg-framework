// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./agent", () => ({
  openProjectPath: vi.fn(),
  openUrl: vi.fn(),
  sendPrompt: vi.fn(),
}));

import { Markdown } from "./Markdown";

afterEach(cleanup);

const TABLE = [
  "| File | Risk | Notes |",
  "|---|:---:|---|",
  "| `src/a.ts` | Low | A stuck refresh no longer holds the auth lock |",
].join("\n");

describe("markdown tables", () => {
  it("wraps each table in a keyboard-scrollable frame and keeps real table markup", () => {
    render(<Markdown>{TABLE}</Markdown>);
    const frame = screen.getByRole("region", { name: "Table" });
    expect(frame.className).toBe("md-table-scroll");
    expect(frame.tabIndex).toBe(0);
    expect(frame.querySelector(":scope > table > tbody > tr > td")).not.toBeNull();
    expect(screen.getAllByRole("columnheader")).toHaveLength(3);
  });

  it("gives sentence cells a readable width and leaves short labels natural", () => {
    render(<Markdown>{TABLE}</Markdown>);
    const notes = screen.getByRole("cell", { name: /stuck refresh/ });
    const risk = screen.getByRole("cell", { name: "Low" });
    expect(notes.className).toBe("md-cell-prose");
    expect(risk.className).toBe("");
  });

  it("keeps GFM column alignment", () => {
    render(<Markdown>{TABLE}</Markdown>);
    expect(screen.getByRole("cell", { name: "Low" }).style.textAlign).toBe("center");
  });
});

describe("table copy and comparison tables", () => {
  const writeText = vi.fn(() => Promise.resolve());
  Object.assign(navigator, { clipboard: { writeText } });

  it("copies a top-level table as Markdown and CSV", async () => {
    render(
      <Markdown>
        {["| Name | Note |", "|:---|---:|", '| `a\\|b` | say "hi", **now** |'].join("\n")}
      </Markdown>,
    );
    const footer = screen.getByRole("region", { name: "Table" }).nextElementSibling;
    expect(footer?.classList.contains("code-foot")).toBe(true);
    const markdown = screen.getByRole("button", { name: "Copy Markdown" });
    expect(footer?.contains(markdown)).toBe(true);
    expect(footer?.contains(screen.getByRole("button", { name: "Copy CSV" }))).toBe(true);
    fireEvent.click(markdown);
    expect(writeText).toHaveBeenLastCalledWith(
      '| Name | Note |\n| :--- | ---: |\n| `a\\|b` | say "hi", **now** |',
    );
    await screen.findByRole("button", { name: "Copied" });
    expect(markdown.textContent).toBe("Markdown");
    fireEvent.click(screen.getByRole("button", { name: "Copy CSV" }));
    expect(writeText).toHaveBeenLastCalledWith('Name,Note\na|b,"say ""hi"", now"');
    await waitFor(() => expect(screen.queryByRole("button", { name: "Copy CSV" })).toBeNull());
  });

  it("leaves tables inside lists and quotes plain", () => {
    render(<Markdown>{"> | a | b |\n> |---|---|\n> | 1 | 2 |"}</Markdown>);
    expect(screen.getByRole("region", { name: "Table" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy CSV" })).toBeNull();
  });

  it("marks a ✓/— table with 3+ columns as a comparison, without copy buttons", () => {
    const { container } = render(
      <Markdown>
        {[
          "| Feature | Free | Pro |",
          "|---|---|---|",
          "| Sync | — | ✓ |",
          "| Export | ✓ | ✓ |",
        ].join("\n")}
      </Markdown>,
    );
    const frame = screen.getByRole("region", { name: "Comparison table" });
    expect(frame.hasAttribute("data-comparison")).toBe(true);
    expect(container.querySelectorAll("td.md-yes")).toHaveLength(3);
    expect(container.querySelectorAll("td.md-no")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Copy CSV" })).toBeNull();
  });

  it("is not a comparison with two columns or other values", () => {
    render(<Markdown>{"| Feature | Free | Pro |\n|---|---|---|\n| Sync | — | Yes |"}</Markdown>);
    expect(screen.getByRole("region", { name: "Table" }).hasAttribute("data-comparison")).toBe(
      false,
    );
  });
});
