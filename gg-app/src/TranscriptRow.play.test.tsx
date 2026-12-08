// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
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
import { PlaySkinContext, playRunIds, type PlaySkin } from "./play-skin";

const SKIN: PlaySkin = {
  tint: "sage",
  agent: { name: "site", critter: { body: "tall", ears: "antenna", eyes: "close", tint: "grey" } },
  faces: { Kapitan: { body: "round", ears: "cat", eyes: "big", tint: "sky" } },
  channel: false,
};

const CHANNEL_SKIN: PlaySkin = {
  tint: "sky",
  agent: { name: "Kapitan", critter: { body: "round", ears: "cat", eyes: "big", tint: "sky" } },
  faces: SKIN.faces,
  channel: true,
};

type RowProps = Parameters<typeof TranscriptRow>[0];
const row = (item: object): RowProps =>
  ({ item, view: { visible: true }, consumeEntrance: () => false }) as unknown as RowProps;

afterEach(cleanup);

describe("Play skin", () => {
  it("draws your bubble in the tint of the agent you're talking to", () => {
    const { container } = render(
      <PlaySkinContext.Provider value={SKIN}>
        <TranscriptRow {...row({ id: 1, kind: "user", text: "Ship it" })} />
      </PlaySkinContext.Provider>,
    );
    const bubble = container.querySelector<HTMLElement>(".user-msg");
    expect(bubble?.classList.contains("play-bubble")).toBe(true);
    expect(bubble?.style.getPropertyValue("--play-tint")).toBe("var(--play-sage)");
  });

  it("leaves bubbles alone outside Play", () => {
    const { container } = render(<TranscriptRow {...row({ id: 1, kind: "user", text: "hi" })} />);
    const bubble = container.querySelector<HTMLElement>(".user-msg");
    expect(bubble?.classList.contains("play-bubble")).toBe(false);
    expect(bubble?.getAttribute("style")).toBeNull();
  });

  it("draws the thread's own agent as a plain bubble, its time under it", () => {
    const { container } = render(
      <PlaySkinContext.Provider value={SKIN}>
        <TranscriptRow
          {...({
            ...row({ id: 1, kind: "assistant", text: "Done", at: 1 }),
            replyTime: true,
          } as RowProps)}
        />
      </PlaySkinContext.Provider>,
    );
    const own = container.querySelector(".play-own");
    expect(own?.querySelector(".assistant-text")?.textContent).toContain("Done");
    expect(own?.querySelector(".play-msg-name, canvas")).toBeNull();
    expect(own?.querySelector(".assistant-text .msg-time")).toBeNull();
    expect(own?.querySelector(".play-msg-foot .msg-time")).toBeTruthy();
  });

  it('shows the captain\'s job under a "Message from" mark, closed until its toggle opens it', () => {
    const { container } = render(
      <PlaySkinContext.Provider value={SKIN}>
        <TranscriptRow
          {...row({
            id: 1,
            kind: "user",
            text: "Fix the login",
            at: 1,
            play: { kind: "message", from: "Kapitan" },
          })}
        />
      </PlaySkinContext.Provider>,
    );
    expect(container.querySelector(".play-from-mark")?.textContent).toContain("Message from");
    expect(container.querySelector(".play-from-mark b")?.textContent).toBe("Kapitan");
    // Closed by default: only the mark shows until its toggle is clicked.
    const toggle = container.querySelector(".play-from-mark button") as HTMLElement;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector(".play-from .play-msg")).toBeNull();
    fireEvent.click(toggle);
    // Open: the sender's own row, its face and name, then the bubble.
    expect(container.querySelector(".play-from-quote")).toBeNull();
    expect(container.querySelector(".play-from .play-msg-name .trunc")?.textContent).toBe(
      "Kapitan",
    );
    expect(container.querySelector(".play-from .play-msg-body")?.textContent).toContain(
      "Fix the login",
    );
    fireEvent.click(container.querySelector(".play-from-mark button") as HTMLElement);
    expect(container.querySelector(".play-from .play-msg")).toBeNull();
    fireEvent.click(container.querySelector(".play-from-mark button") as HTMLElement);
    expect(container.querySelector(".play-from .play-msg-body")).toBeTruthy();
  });

  it("keeps a message open or closed when its row remounts", () => {
    const view = (): React.ReactElement => (
      <PlaySkinContext.Provider value={SKIN}>
        <TranscriptRow
          {...row({
            id: 1,
            kind: "user",
            text: "Rename the settings page",
            at: 1,
            play: { kind: "message", from: "Kapitan" },
          })}
        />
      </PlaySkinContext.Provider>
    );
    const first = render(view());
    fireEvent.click(first.container.querySelector(".play-from-mark button") as HTMLElement);
    first.unmount();
    const second = render(view());
    expect(second.container.querySelector(".play-from .play-msg-body")).toBeTruthy();
    fireEvent.click(second.container.querySelector(".play-from-mark button") as HTMLElement);
    second.unmount();
    const third = render(view());
    expect(third.container.querySelector(".play-from .play-msg")).toBeNull();
  });

  it("shows a job's short title, not the whole job", () => {
    const { container } = render(
      <PlaySkinContext.Provider value={SKIN}>
        <TranscriptRow
          {...row({
            id: 1,
            kind: "user",
            text: "The login redirect loops after sign-in. Find why, fix it, add a test.",
            at: 1,
            play: { kind: "message", from: "Kapitan", title: "Fix the login loop" },
          })}
        />
      </PlaySkinContext.Provider>,
    );
    fireEvent.click(container.querySelector(".play-from-mark button") as HTMLElement);
    const body = container.querySelector(".play-from .play-msg-body")?.textContent ?? "";
    expect(body).toContain("Fix the login loop");
    expect(body).not.toContain("redirect loops");
  });

  it("shows a coder's reply under a Reply from mark, with an Open work link", () => {
    const onOpenCoder = vi.fn();
    const delivered = {
      id: 2,
      kind: "user",
      text: "Reply from app:\n\nFixed the login.",
      at: 5,
      play: { kind: "reply", from: "app", project: "/w/app", sessionPath: "/s/a.jsonl" },
    };
    const { container, getByRole, rerender } = render(
      <PlaySkinContext.Provider value={{ ...CHANNEL_SKIN, onOpenCoder }}>
        <TranscriptRow {...row(delivered)} />
      </PlaySkinContext.Provider>,
    );
    expect(container.querySelector(".play-from-mark")?.textContent).toContain("Reply from");
    expect(container.querySelector(".play-from .play-msg")).toBeNull();
    fireEvent.click(container.querySelector(".play-from-mark button") as HTMLElement);
    expect(container.querySelector(".play-msg-name .trunc")?.textContent).toBe("app");
    expect(container.querySelector(".user-msg")).toBeNull();
    // The prompt's "Reply from app:" line is the mark's job now.
    const body = container.querySelector(".play-msg-body .assistant-text")?.textContent ?? "";
    expect(body).toContain("Fixed the login.");
    expect(body).not.toContain("Reply from app:");
    fireEvent.click(getByRole("button", { name: "Open work" }));
    expect(onOpenCoder).toHaveBeenCalledWith("/w/app", "/s/a.jsonl");
    // An older reply with no session has no link.
    rerender(
      <PlaySkinContext.Provider value={{ ...CHANNEL_SKIN, onOpenCoder }}>
        <TranscriptRow {...row({ ...delivered, play: { kind: "reply", from: "app" } })} />
      </PlaySkinContext.Provider>,
    );
    expect(container.querySelector(".play-work-link")).toBeNull();
  });

  it("gives the captain its face and name in a channel, where many speak", () => {
    const { container } = render(
      <PlaySkinContext.Provider value={CHANNEL_SKIN}>
        <TranscriptRow {...row({ id: 1, kind: "assistant", text: "Sending it round", at: 1 })} />
      </PlaySkinContext.Provider>,
    );
    expect(container.querySelector(".play-own")).toBeNull();
    expect(container.querySelector(".play-msg-name .trunc")?.textContent).toBe("Kapitan");
    expect(container.querySelector(".play-msg-body")?.textContent).toContain("Sending it round");
  });

  it("groups rows by the same author with nothing between them", () => {
    const runs = playRunIds([
      { id: 1, kind: "user", text: "go" },
      { id: 2, kind: "assistant", text: "a" },
      { id: 3, kind: "assistant", text: "b" },
      { id: 4, kind: "user", text: "r1", play: { kind: "reply", from: "app" } },
      { id: 5, kind: "user", text: "r2", play: { kind: "reply", from: "app" } },
      { id: 6, kind: "user", text: "r3", play: { kind: "reply", from: "site" } },
    ] as never);
    // Delivered messages carry their own mark, so they never continue a run.
    expect([...runs]).toEqual([3]);
  });
});
