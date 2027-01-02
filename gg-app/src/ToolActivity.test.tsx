// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  LatestToolsContext,
  latestToolsId,
  ToolActivity,
  TOOL_OUTPUT_PREVIEW_LINES,
} from "./ToolActivity";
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

const openBlock = () => fireEvent.click(screen.getByRole("button", { name: /^Ran \d/ }));

describe("ToolActivity", () => {
  it("stays one line while live, naming the current call, and opens to a row per call", () => {
    render(
      <ToolActivity
        item={block([
          row("bash", { command: "pnpm test" }),
          row("read", { file_path: "src/a.ts" }, { status: "running" }),
        ])}
      />,
    );
    const head = screen.getByRole("button", { name: /Ran 1 command · read 1 file/ });
    expect(head.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("list")).toBeNull();
    expect(head.querySelector(".tool-target")?.textContent).toBe("src/a.ts");
    fireEvent.click(head);
    expect(head.getAttribute("aria-expanded")).toBe("true");
    expect(head.querySelector(".tool-target")).toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("pnpm test")).toBeTruthy();
  });

  it("keeps the last call on the line between calls, so it never blinks out", () => {
    const first = row("bash", { command: "pnpm lint" }, { status: "running" });
    const second = row("bash", { command: "pnpm check" });
    const item = block([first, second]);
    const target = () => document.querySelector(".tool-target")?.textContent;
    const { rerender } = render(<ToolActivity item={item} />);
    expect(target()).toBe("pnpm lint");
    rerender(<ToolActivity item={{ ...item, tools: [{ ...first, status: "done" }, second] }} />);
    expect(target()).toBe("pnpm check");
    rerender(<ToolActivity item={{ ...item, endedAt: 2 }} />);
    expect(target()).toBeUndefined();
  });

  it("keeps the latest five calls and reveals earlier calls without losing row state", () => {
    const tools = Array.from({ length: 8 }, (_, i) =>
      row("bash", { command: `check ${i + 1}` }, { result: `output ${i + 1}`, isError: i === 0 }),
    );
    const item = block(tools);
    const view = (n: number) => <ToolActivity item={{ ...item, tools: tools.slice(0, n) }} />;
    const { rerender, unmount } = render(view(5));
    openBlock();
    expect(screen.queryByText(/earlier/)).toBeNull();
    fireEvent.click(screen.getByText("check 5"));
    const output = screen.getByText("output 5");
    rerender(view(6));
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    expect(screen.queryByText("check 1")).toBeNull();
    expect(screen.getByText("Ran 6 commands · 1 failed")).toBeTruthy();
    const earlier = screen.getByRole("button", { name: "Show 1 earlier" });
    expect(earlier.getAttribute("aria-expanded")).toBe("false");
    expect(earlier.getAttribute("aria-controls")).toBe(screen.getByRole("list").id);
    fireEvent.click(earlier);
    rerender(view(8));
    expect(screen.getAllByRole("listitem")).toHaveLength(8);
    expect(screen.getByText("check 1")).toBeTruthy();
    expect(screen.getByText("output 5")).toBe(output);
    expect(earlier.getAttribute("aria-expanded")).toBe("true");
    unmount();
    render(view(8));
    expect(screen.getAllByRole("listitem")).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: "Show latest 5" }));
    expect(screen.getByText("Show 3 earlier")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    expect(screen.queryByText("check 3")).toBeNull();
    expect(screen.getByText("check 4")).toBeTruthy();
    expect(screen.getByText("check 8")).toBeTruthy();
  });

  it("remembers full output when a sixth call hides the first and it is revealed again", () => {
    const result = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join("\n");
    const item = block([
      row("bash", { command: "seq 30" }, { result }),
      ...Array.from({ length: 4 }, (_, i) => row("read", { file_path: `${i}.ts` })),
    ]);
    const { rerender } = render(<ToolActivity item={item} />);
    openBlock();
    fireEvent.click(screen.getByText("seq 30"));
    fireEvent.click(screen.getByRole("button", { name: "Show all 30 lines" }));
    const tools = [...item.tools, row("bash", { command: "ls" })];
    rerender(<ToolActivity item={{ ...item, tools }} />);
    expect(screen.queryByText(/line 30/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show 1 earlier" }));
    expect(screen.getByText(/line 30/)).toBeTruthy();
    expect(screen.queryByText("Show all 30 lines")).toBeNull();
  });

  it("names the current call on the newest live block only", () => {
    const first = block([row("bash", { command: "ls first" })]);
    const second = block([row("bash", { command: "ls second" })]);
    const items = [first, { kind: "assistant", id: ++seq }, second];
    expect(latestToolsId(items)).toBe(second.id);
    render(
      <LatestToolsContext.Provider value={latestToolsId(items)}>
        <ToolActivity item={first} />
        <ToolActivity item={second} />
      </LatestToolsContext.Provider>,
    );
    expect(screen.queryByText("ls first")).toBeNull();
    expect(screen.getByText("ls second")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    // The user can still open an earlier one.
    fireEvent.click(screen.getAllByRole("button", { name: /Ran 1 command/ })[0]!);
    expect(screen.getByText("ls first")).toBeTruthy();
  });

  it("folds when done, reads the turn's time, and remembers a reopen", () => {
    const item = block([row("bash", { command: "ls" }), row("edit", { file_path: "w.ts" })], {
      endedAt: 2,
      turnMs: 12_000,
    });
    const { unmount } = render(<ToolActivity item={item} turnEnd />);
    const head = screen.getByRole("button", {
      name: "Worked for 12s · ran 1 command · edited 1 file",
    });
    expect(head.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("w.ts")).toBeNull();
    fireEvent.click(head);
    expect(screen.getByText("w.ts")).toBeTruthy();
    unmount();
    // Remounted (scrolled out and back): the reopened block stays open.
    render(<ToolActivity item={item} turnEnd />);
    expect(screen.getByText("w.ts")).toBeTruthy();
  });

  it('leaves "Worked for" to the final reply when one follows it', () => {
    const item = block([row("bash", { command: "ls" })], { endedAt: 2, turnMs: 12_000 });
    render(<ToolActivity item={item} />);
    expect(screen.getByRole("button", { name: "Ran 1 command" })).toBeTruthy();
  });

  it("opens a row to its call and capped output", () => {
    const output = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join("\n");
    render(
      <ToolActivity
        item={block([row("bash", { command: "seq 30" }, { result: output, isError: true })])}
      />,
    );
    expect(screen.getByRole("button", { name: /Ran 1 command · 1 failed/ })).toBeTruthy();
    openBlock();
    fireEvent.click(screen.getByRole("button", { name: /seq 30/ }));
    expect(screen.getByText("$ seq 30")).toBeTruthy();
    expect(screen.queryByText(/line 30/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show all 30 lines" }));
    expect(screen.getByText(/line 30/)).toBeTruthy();
    expect(TOOL_OUTPUT_PREVIEW_LINES).toBeLessThan(30);
  });
});
