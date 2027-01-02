// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-log", () => ({ error: vi.fn(), info: vi.fn() }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({
    label: "main",
    listen: vi.fn(() => Promise.resolve(() => {})),
  }),
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ label: "main", listen: vi.fn(() => Promise.resolve(() => {})) }),
}));

import { createLiveTextStore, LiveTextContext } from "./live-text";
import { TranscriptRow } from "./TranscriptRow";

type RowProps = Parameters<typeof TranscriptRow>[0];
const row = (item: object, extra: object = {}): RowProps =>
  ({
    item,
    view: { visible: true },
    consumeEntrance: () => false,
    ...extra,
  }) as unknown as RowProps;

const AT = new Date(2026, 11, 3, 9, 41).getTime();

afterEach(cleanup);

describe("message times", () => {
  it("uses the timestamp rules for model changes and keeps both names when narrow", () => {
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
    try {
      const props = row({ id: 1, kind: "model_switch", from: "Astra", to: "Sol" });
      const view = render(<TranscriptRow {...props} />);
      const divider = view.getByRole("separator", { name: "Switched from Astra to Sol" });
      const rules = divider.querySelectorAll(".time-rule");
      expect(rules).toHaveLength(2);
      expect(rules[0].textContent).toMatch(/^╶─+ {2}$/);
      expect(rules[1].textContent).toMatch(/^ {2}─+╴$/);
      expect(divider.querySelector(".lbl")?.textContent).toBe("Switched from Astra to Sol");
      width.mockReturnValue(180);
      view.rerender(
        <TranscriptRow {...row({ id: 1, kind: "model_switch", from: "Astra", to: "Opus" })} />,
      );
      expect(divider.querySelector(".lbl")?.textContent).toBe("Astra → Opus");
      expect(divider.getAttribute("aria-label")).toBe("Switched from Astra to Opus");
    } finally {
      width.mockRestore();
    }
  });

  it("put the marker inside the user row, above the bubble and its time", () => {
    const label = { long: "Started 9:41 AM", short: "9:41 AM" };
    const { container } = render(
      <TranscriptRow
        {...row(
          { id: 1, kind: "user", text: "hi", at: AT },
          { timeMarkerLong: label.long, timeMarkerShort: label.short },
        )}
      />,
    );
    const turn = container.querySelector(".user-turn");
    expect(turn?.firstElementChild?.getAttribute("role")).toBe("separator");
    expect(turn?.firstElementChild?.getAttribute("aria-label")).toBe("Started 9:41 AM");
    const line = turn?.querySelector(".user-line");
    expect(line?.querySelector("time.msg-time")?.getAttribute("dateTime")).toBe(
      new Date(AT).toISOString(),
    );
    expect(line?.querySelector(".user-msg")?.textContent).toBe("hi");
  });

  it("give a command chip its marker too", () => {
    const label = { long: "3 hours later · 9:41 AM", short: "9:41 AM" };
    const { container } = render(
      <TranscriptRow
        {...row(
          { id: 2, kind: "user", text: "/plan", command: true, at: AT },
          { timeMarkerLong: label.long, timeMarkerShort: label.short },
        )}
      />,
    );
    expect(container.querySelector("[role='separator']")).toBeTruthy();
    expect(container.querySelector(".user-msg.command")?.textContent).toBe("/plan");
  });

  it("show a turn's last reply's time under its text", () => {
    const { container } = render(
      <TranscriptRow
        {...row({ id: 3, kind: "assistant", text: "Done.", at: AT }, { replyTime: true })}
      />,
    );
    expect(container.querySelector(".assistant-text time.msg-time")).toBeTruthy();
  });

  it("keep a mid-turn reply untimed", () => {
    const { container } = render(
      <TranscriptRow {...row({ id: 3, kind: "assistant", text: "Reading…", at: AT })} />,
    );
    expect(container.querySelector("time")).toBeNull();
  });

  it("leave an untimed row exactly as before", () => {
    const { container } = render(<TranscriptRow {...row({ id: 4, kind: "user", text: "hi" })} />);
    expect(container.querySelector(".user-turn, time")).toBeNull();
  });
});

describe("a reply with plan step rows", () => {
  it.each(["streaming", "restored"])("keeps the %s summary bold after the step", (mode) => {
    const text = "**[DONE:2] Advanced input is implemented.** The 14 targeted tests passed.";
    const live = createLiveTextStore();
    if (mode === "streaming") live.begin(2, text);
    const { container } = render(
      <LiveTextContext.Provider value={live}>
        <TranscriptRow
          {...row({ id: 2, kind: "assistant", text: mode === "restored" ? text : "" })}
        />
      </LiveTextContext.Provider>,
    );
    expect(container.querySelector(".plan-step-label")?.textContent).toBe("Step 2 completed");
    expect(container.querySelector("strong")?.textContent).toBe("Advanced input is implemented.");
    expect(container.querySelector(".assistant-text")?.textContent).toBe(
      "Advanced input is implemented. The 14 targeted tests passed.",
    );
  });

  it.each([
    ["##", "h2"],
    ["-", "ul li"],
    ["1.", "ol li"],
    [">", "blockquote"],
  ])("keeps the %s block around a step summary", (prefix, tag) => {
    const text = `${prefix} **[DONE:3] Screen tools passed 28 tests.**`;
    const { container } = render(<TranscriptRow {...row({ id: 3, kind: "assistant", text })} />);
    expect(container.querySelector(".plan-step-label")?.textContent).toBe("Step 3 completed");
    expect(container.querySelector(`${tag} strong`)?.textContent).toBe(
      "Screen tools passed 28 tests.",
    );
  });

  // Regression: `…text [DONE:6] [DONE:8]` put the time under the text and the
  // step rows after it, so the steps read as work done after the reply.
  it("keeps its time last, after the step rows", () => {
    const { container } = render(
      <TranscriptRow
        {...row(
          { id: 4, kind: "assistant", text: "Status report.\n\n[DONE:6] [DONE:8]", at: AT },
          { replyTime: true },
        )}
      />,
    );
    const order = [...container.querySelectorAll(".plan-step-label, time.msg-time")].map(
      (el) => el.textContent,
    );
    expect(order).toHaveLength(3);
    expect(order.slice(0, 2)).toEqual(["Step 6 completed", "Step 8 completed"]);
    expect(container.querySelectorAll("time.msg-time")).toHaveLength(1);
    // All of it is one block, so hovering any part shows the time.
    expect(container.querySelectorAll(".assistant-msg")).toHaveLength(1);
  });

  it("leaves step rows between paragraphs where they are", () => {
    const { container } = render(
      <TranscriptRow
        {...row(
          { id: 5, kind: "assistant", text: "Did one. [DONE:1] Now two.", at: AT },
          { replyTime: true },
        )}
      />,
    );
    const parts = [...container.querySelectorAll(".assistant-msg, .plan-step-done")].map(
      (el) => el.className.split(" ")[0],
    );
    expect(parts).toEqual(["assistant-msg", "plan-step-done", "assistant-msg"]);
  });
});

describe("a turn that ends in a tool block", () => {
  const tools = { id: 6, kind: "tools", tools: [], endedAt: AT, turnMs: 2_000 };

  it("keeps a direct scroll anchor after the animated block is restored from history", () => {
    const { container, rerender } = render(<TranscriptRow {...row(tools, { animateIn: true })} />);
    const id = container.firstElementChild?.getAttribute("data-row-id");
    expect(id).toBe(String(tools.id));
    rerender(<TranscriptRow key="restored" {...row(tools)} />);
    expect(container.firstElementChild?.getAttribute("data-row-id")).toBe(id);
  });

  it("shows the turn's time after the block", () => {
    const { container } = render(
      <TranscriptRow {...row(tools, { replyTime: true, replyAt: AT })} />,
    );
    const block = container.querySelector(".tool-block");
    expect(block?.lastElementChild?.matches("time.msg-time")).toBe(true);
  });

  it("leaves a mid-turn block untimed", () => {
    const { container } = render(<TranscriptRow {...row(tools)} />);
    expect(container.querySelector("time")).toBeNull();
  });
});
