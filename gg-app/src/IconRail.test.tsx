// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IconRail } from "./IconRail";

vi.mock("./sounds", () => ({ playSound: vi.fn() }));

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
});

const noop = () => {};
const base = { current: null, onHome: noop, onNewSession: noop, onMode: noop, onSettings: noop };

describe("IconRail keys", () => {
  it("offers New, Home, Play first, the four modes and Settings, but no search or usage meter", () => {
    render(<IconRail {...base} />);
    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual([
      "New session",
      "GG Home",
      "Play",
      "Code",
      "Chat",
      "Goal",
      "Motion",
      "Backgrounds and themes",
      "Settings",
    ]);
    expect(screen.queryByRole("meter")).toBeNull();
  });

  it("omits the divider when New is hidden", () => {
    render(<IconRail {...base} showNew={false} />);
    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual([
      "GG Home",
      "Play",
      "Code",
      "Chat",
      "Goal",
      "Motion",
      "Backgrounds and themes",
      "Settings",
    ]);
    expect(document.querySelectorAll(".rail-island .rsep")).toHaveLength(0);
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

describe("rail order", () => {
  const order = () => screen.getAllByRole("button").map((el) => el.getAttribute("aria-label"));
  it("drags only modes, using the project lift and settle, without opening one", () => {
    vi.useFakeTimers();
    const visit = vi.fn();
    const { unmount } = render(<IconRail {...base} onMode={visit} current="code" />);
    const modes = [...document.querySelectorAll<HTMLElement>("[data-pin-key]")];
    expect(modes).toHaveLength(5);
    modes.forEach((el, i) => {
      el.style.margin = "4px 0";
      el.getBoundingClientRect = () => ({ top: i * 44, height: 36 }) as DOMRect;
    });
    const code = modes[1]!;
    fireEvent.pointerDown(code, { button: 0, clientY: 60, pointerId: 1 });
    fireEvent.pointerMove(code, { clientY: 400, pointerId: 1 });
    expect(code.hasAttribute("data-dragging")).toBe(true);
    expect(modes[2]?.style.transform).toBe("translateY(-44px)");
    fireEvent.pointerUp(code, { clientY: 400, pointerId: 1 });
    fireEvent.click(code);
    expect(visit).not.toHaveBeenCalled();
    expect(code.hasAttribute("data-settling")).toBe(true);
    act(() => vi.advanceTimersByTime(200));
    expect(order()).toEqual([
      "New session",
      "GG Home",
      "Play",
      "Chat",
      "Goal",
      "Motion",
      "Code",
      "Backgrounds and themes",
      "Settings",
    ]);
    expect(screen.getByRole("button", { current: true })).toBe(code);
    unmount();
    render(<IconRail {...base} showNew={false} />);
    expect(order()).toEqual([
      "GG Home",
      "Play",
      "Chat",
      "Goal",
      "Motion",
      "Code",
      "Backgrounds and themes",
      "Settings",
    ]);
  });

  it("moves by keyboard without crossing Home or mixing with Home's section order", () => {
    render(<IconRail {...base} showNew={false} />);
    const code = screen.getByRole("button", { name: "Code" });
    fireEvent.keyDown(code, { altKey: true, key: "ArrowUp" });
    fireEvent.keyDown(code, { altKey: true, key: "ArrowUp" });
    expect(order().slice(0, 3)).toEqual(["GG Home", "Code", "Play"]);
    expect(localStorage.getItem("gg.sidebar.order.home")).toBeNull();
  });
});
