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

const IMG = "data:image/png;base64,iVBORw0KGgo=";
type RowProps = Parameters<typeof TranscriptRow>[0];
const row = (item: object): RowProps =>
  ({ item, view: { visible: true }, consumeEntrance: () => false }) as unknown as RowProps;

afterEach(cleanup);

describe("sent images", () => {
  it("sit above the bubble, outside it", () => {
    const { container } = render(
      <TranscriptRow {...row({ id: 1, kind: "user", text: "yo", images: [IMG] })} />,
    );
    const turn = container.querySelector(".user-turn");
    expect(turn?.firstElementChild?.className).toBe("user-img-row");
    expect(turn?.querySelector(".user-msg")?.textContent).toBe("yo");
    expect(turn?.querySelector(".user-msg .user-img")).toBeNull();
  });

  it("show no empty bubble when sent without words", () => {
    const { container } = render(
      <TranscriptRow {...row({ id: 2, kind: "user", text: "", images: [IMG] })} />,
    );
    expect(container.querySelectorAll(".user-img")).toHaveLength(1);
    expect(container.querySelector('[data-prompt-id="2"] .user-img')).not.toBeNull();
    expect(container.querySelector(".user-msg")).toBeNull();
  });

  it("leave a words-only message as a plain bubble", () => {
    const { container } = render(<TranscriptRow {...row({ id: 3, kind: "user", text: "hi" })} />);
    expect(container.querySelector(".user-turn")).toBeNull();
    expect(container.querySelector(".user-msg")?.textContent).toBe("hi");
  });
});
