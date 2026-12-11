// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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

import { TranscriptRow, type QueueActions } from "./TranscriptRow";

type RowProps = Parameters<typeof TranscriptRow>[0];
const actions = (): QueueActions => ({
  cancel: vi.fn(),
  setMode: vi.fn(),
  sendNow: vi.fn(),
  edit: vi.fn(),
});
const queuedRow = (item: object, extra: object): RowProps =>
  ({
    item: { id: 1, kind: "user", text: "check the logs", queued: true, ...item },
    view: { visible: true },
    consumeEntrance: () => false,
    ...extra,
  }) as unknown as RowProps;

afterEach(cleanup);

describe("queued message buttons", () => {
  it("sends now, holds for the next turn, edits and cancels", () => {
    const a = actions();
    render(<TranscriptRow {...queuedRow({}, { queueId: "q1", queueActions: a })} />);
    expect(screen.getByText("queued")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send now" }));
    fireEvent.click(screen.getByRole("button", { name: "Send next" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel queued message" }));
    expect(a.sendNow).toHaveBeenCalledWith("q1");
    expect(a.setMode).toHaveBeenCalledWith("q1", "next");
    expect(a.edit).toHaveBeenCalledWith("q1", "check the logs");
    expect(a.cancel).toHaveBeenCalledWith("q1");
  });

  it("offers Steer for a held message and labels it next turn", () => {
    const a = actions();
    render(
      <TranscriptRow {...queuedRow({}, { queueId: "q1", queueNext: true, queueActions: a })} />,
    );
    expect(screen.getByText("next turn")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send next" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Steer" }));
    expect(a.setMode).toHaveBeenCalledWith("q1", "steer");
  });

  it("hides Edit when the message carries files the draft can't hold", () => {
    render(
      <TranscriptRow
        {...queuedRow(
          { attachments: [{ name: "a.pdf" }] },
          { queueId: "q1", queueActions: actions() },
        )}
      />,
    );
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.getByRole("button", { name: "Send now" })).toBeTruthy();
  });

  it("shows no buttons once the agent is already taking it", () => {
    render(<TranscriptRow {...queuedRow({}, { queueActions: actions() })} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
