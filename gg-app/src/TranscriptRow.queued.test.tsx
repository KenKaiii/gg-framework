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
  chooseModel: vi.fn(),
  update: vi.fn(),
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

  it("keeps queue controls on the images without adding an empty bubble during delivery", () => {
    const a = actions();
    const item = { text: "", at: 1000, images: ["data:image/png;base64,iVBORw0KGgo="] };
    const { container, rerender } = render(
      <TranscriptRow {...queuedRow(item, { queueId: "photo", queueActions: a })} />,
    );
    const image = screen.getByRole("button", { name: "Open attached image" });
    expect(screen.getByText("queued").closest(".user-img-row.queued")).toContain(image);
    expect(container.querySelector(".user-msg")).toBeNull();
    const time = container.querySelector(".user-line > time.msg-time");
    expect(time?.getAttribute("datetime")).toBe(new Date(item.at).toISOString());
    expect(time?.nextElementSibling).toContain(image);
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel queued message" }));
    expect(a.cancel).toHaveBeenCalledWith("photo");

    rerender(<TranscriptRow {...queuedRow({ ...item, queued: false, promoted: true }, {})} />);
    expect(container.querySelector(".user-img-row.promoted")).toContain(image);
    expect(container.querySelector(".queued-tag")?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector(".user-msg, .queued-cancel")).toBeNull();
    expect(container.querySelector(".user-line > time.msg-time")).toBe(time);
    expect(time?.nextElementSibling).toContain(image);

    rerender(<TranscriptRow {...queuedRow({ ...item, queued: false }, {})} />);
    expect(container.querySelector(".user-msg, .queued-tag")).toBeNull();
    expect(container.querySelector(".user-line > time.msg-time")).toBe(time);
    expect(time?.nextElementSibling).toContain(image);
  });

  it("puts one set of controls above the images, not over a caption", () => {
    const item = { images: ["data:image/png;base64,iVBORw0KGgo="] };
    const { container } = render(
      <TranscriptRow {...queuedRow(item, { queueId: "photo", queueActions: actions() })} />,
    );
    expect(screen.getByText("queued").closest(".user-img-row")).toBeTruthy();
    expect(container.querySelector(".user-msg.queued")?.textContent).toBe("check the logs");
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
