// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ToolActivity, TOOL_OUTPUT_PREVIEW_LINES } from "./ToolActivity";
import type { ToolRow, ToolsItem } from "./transcript-item";

let seq = 0;
const row = (
  name: string,
  args: Record<string, unknown>,
  extra: Partial<ToolRow> = {},
): ToolRow => ({
  toolCallId: `call-${++seq}`,
  name,
  args,
  status: "done",
  ...extra,
});
afterEach(cleanup);

const block = (tools: ToolRow[], extra: Partial<ToolsItem> = {}): ToolsItem => ({
  kind: "tools",
  id: ++seq,
  tools,
  ...extra,
});

describe("ToolActivity", () => {
  it("is open while live, with a row per call", () => {
    render(
      <ToolActivity
        item={block([
          row("bash", { command: "pnpm test" }),
          row("read", { file_path: "src/a.ts" }, { status: "running" }),
        ])}
      />,
    );
    const head = screen.getByRole("button", { name: /Ran 1 command · read 1 file/ });
    expect(head.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("pnpm test")).toBeTruthy();
    expect(screen.getByText("src/a.ts")).toBeTruthy();
  });

  it("folds when done, reads the turn's time, and remembers a reopen", () => {
    const item = block([row("bash", { command: "ls" }), row("edit", { file_path: "w.ts" })], {
      endedAt: 2,
      turnMs: 12_000,
    });
    const { unmount } = render(<ToolActivity item={item} />);
    const head = screen.getByRole("button", {
      name: "Worked for 12s · ran 1 command · edited 1 file",
    });
    expect(head.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("w.ts")).toBeNull();
    fireEvent.click(head);
    expect(screen.getByText("w.ts")).toBeTruthy();
    unmount();
    // Remounted (scrolled out and back): the reopened block stays open.
    render(<ToolActivity item={item} />);
    expect(screen.getByText("w.ts")).toBeTruthy();
  });

  it("opens a row to its call and capped output", () => {
    const output = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join("\n");
    render(
      <ToolActivity
        item={block([row("bash", { command: "seq 30" }, { result: output, isError: true })])}
      />,
    );
    expect(screen.getByRole("button", { name: /Ran 1 command · 1 failed/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /seq 30/ }));
    expect(screen.getByText("$ seq 30")).toBeTruthy();
    expect(screen.queryByText(/line 30/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show all 30 lines" }));
    expect(screen.getByText(/line 30/)).toBeTruthy();
    expect(TOOL_OUTPUT_PREVIEW_LINES).toBeLessThan(30);
  });
});
