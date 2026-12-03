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
