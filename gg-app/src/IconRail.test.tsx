// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { IconRail } from "./IconRail";

afterEach(cleanup);

const noop = () => {};
const base = { current: null, onHome: noop, onNewSession: noop, onMode: noop, onSettings: noop };

describe("IconRail keys", () => {
  it("offers Home, New, Play first, the four modes and Settings, but no search or usage meter", () => {
    render(<IconRail {...base} />);
    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual([
      "GG Home",
      "New session",
      "Play",
      "Code",
      "Chat",
      "Goal",
      "Motion",
      "Settings",
    ]);
    expect(screen.queryByRole("meter")).toBeNull();
  });

  it("leaves New to the session list beside it", () => {
    render(<IconRail {...base} showNew={false} />);
    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual(["GG Home", "Play", "Code", "Chat", "Goal", "Motion", "Settings"]);
    expect(document.querySelector(".rsep")).toBeNull();
  });

  it("keeps Home distinct from New and the session modes", () => {
    let visits = 0;
    render(<IconRail {...base} current="home" onHome={() => visits++} />);
    const key = screen.getByRole("button", { name: "GG Home", current: true });
    expect(key.title).toBe("GG Home");
    expect(key.querySelector(".app-brand-mark")).toBeTruthy();
    expect(screen.getAllByRole("button", { current: true })).toEqual([key]);
    key.click();
    expect(visits).toBe(1);
  });

  it("puts What's new just above Settings", () => {
    let opened = 0;
    render(<IconRail {...base} onPhoneApp={noop} onWhatsNew={() => opened++} />);
    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(names.slice(-3)).toEqual(["GG Coder for iPhone", "What's new", "Settings"]);
    screen.getByRole("button", { name: "What's new" }).click();
    expect(opened).toBe(1);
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
