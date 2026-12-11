// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { IconRail } from "./IconRail";

afterEach(cleanup);

const noop = () => {};
const base = { current: null, onNewSession: noop, onMode: noop, onSettings: noop };

describe("IconRail usage ring", () => {
  it("fills to the usage and keeps the full readout in its tooltip", () => {
    render(
      <IconRail
        {...base}
        usage={{ label: "Weekly usage", percent: 57.6, title: "Claude Weekly usage: 58% used" }}
      />,
    );
    const ring = screen.getByRole("meter", { name: "Weekly usage" });
    expect(ring.getAttribute("aria-valuenow")).toBe("58");
    expect(ring.getAttribute("title")).toBe("Claude Weekly usage: 58% used");
    expect(ring.hasAttribute("data-hot")).toBe(false);
    expect(ring.textContent).toBe("58%");
    const bar = ring.querySelector<HTMLElement>(".rusage-bar");
    expect(bar?.style.getPropertyValue("--p")).toBe("58");
  });

  it("reads hot when nearly full, and isn't there without usage", () => {
    const { rerender } = render(
      <IconRail {...base} usage={{ label: "5-hour usage", percent: 92, title: "t" }} />,
    );
    expect(screen.getByRole("meter").hasAttribute("data-hot")).toBe(true);
    rerender(<IconRail {...base} usage={null} />);
    expect(screen.queryByRole("meter")).toBeNull();
  });
});

describe("IconRail keys", () => {
  it("offers New, Play first, the four modes and Settings, but no search", () => {
    render(<IconRail {...base} />);
    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual(["New session", "Play", "Code", "Chat", "Goal", "Motion", "Settings"]);
  });

  it("marks Play as the current place while the room is open", () => {
    render(<IconRail {...base} current="play" newLabel="Hire a teammate" />);
    expect(screen.getByRole("button", { name: "Play" }).getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("button", { name: "Hire a teammate" })).toBeTruthy();
  });
});

describe("IconRail unread marks", () => {
  it("dots a mode with a session that finished unseen, and only that one", () => {
    render(<IconRail {...base} unread={new Set(["chat"] as const)} />);
    const chat = screen.getByRole("button", { name: "Chat" });
    expect(chat.hasAttribute("data-unread")).toBe(true);
    expect(chat.querySelector(".rbtn-dot")).toBeTruthy();
    expect(chat.getAttribute("title")).toBe("Chat · something finished");
    const code = screen.getByRole("button", { name: "Code" });
    expect(code.hasAttribute("data-unread")).toBe(false);
    expect(code.querySelector(".rbtn-dot")).toBeNull();
  });
});

describe("IconRail phone app key", () => {
  it("sits above Settings, wears a dot while new, and opens", () => {
    let opened = 0;
    const { rerender } = render(
      <IconRail {...base} phoneAppNew onPhoneApp={() => (opened += 1)} />,
    );
    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(names.slice(-2)).toEqual(["GG Coder for iPhone", "Settings"]);
    const key = screen.getByRole("button", { name: "GG Coder for iPhone" });
    expect(key.querySelector(".rbtn-dot")).toBeTruthy();
    expect(key.getAttribute("title")).toBe("GG Coder for iPhone · new");
    key.click();
    expect(opened).toBe(1);
    rerender(<IconRail {...base} phoneAppNew={false} onPhoneApp={() => {}} />);
    expect(
      screen.getByRole("button", { name: "GG Coder for iPhone" }).querySelector(".rbtn-dot"),
    ).toBeNull();
  });
});
