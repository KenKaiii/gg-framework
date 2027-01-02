// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@tauri-apps/api/app", () => ({ getVersion: vi.fn(async () => "0.2.0") }));
vi.mock("./agent", () => ({ openUrl: vi.fn(), openWhatsNewWindow: vi.fn(async () => {}) }));
vi.mock("./changelog", () => ({
  CHANGELOG: [
    { version: "0.3.0", date: "2026-06-17", items: ["Ken got a `Workers` view. It is good."] },
    { version: "0.2.0", date: "2026-06-16", items: ["Faster lists for everyone. Truly."] },
    { version: "0.1.0", date: "2026-06-15", items: ["The first release ever shipped. Yes."] },
  ],
}));

import { openUrl, openWhatsNewWindow } from "./agent";
import { AboutPage, KenQuote } from "./AboutPage";
import { SKOOL_URL, SOURCE_URL, YOUTUBE_URL } from "./about-content";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function renderPage(): Promise<void> {
  render(<AboutPage />);
  await act(async () => {
    await Promise.resolve();
  });
}

function dayButton(label: RegExp): HTMLElement {
  return screen.getByRole("button", { name: label });
}

describe("AboutPage", () => {
  it("opens Ken's Skool and YouTube in the browser", async () => {
    await renderPage();

    fireEvent.click(screen.getByRole("button", { name: /Open Skool/ }));
    expect(openUrl).toHaveBeenCalledWith(SKOOL_URL);
    fireEvent.click(screen.getByRole("button", { name: /Watch/ }));
    expect(openUrl).toHaveBeenCalledWith(YOUTUBE_URL);
  });

  it("states the AGPL license and opens the source code in the browser", async () => {
    await renderPage();

    expect(
      screen.getByText(/free software under the GNU AGPL-3\.0, with no warranty/),
    ).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Source code/ }));
    expect(openUrl).toHaveBeenCalledWith(SOURCE_URL);
  });

  it("expands the bundled artwork credits with attribution, edits and separate licence links", async () => {
    await renderPage();
    const button = screen.getByRole("button", { name: "Background credits" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    const region = screen.getByRole("region", { name: "Background credits" });
    expect(region.textContent).toContain("cropped and resized");
    expect(region.textContent).toContain("Richard Wilson");
    const by = screen.getByRole("link", { name: /CC BY 4.0/ });
    const cc0 = screen.getByRole("link", { name: /CC0 1.0/ });
    expect(by.getAttribute("href")).toBe("https://creativecommons.org/licenses/by/4.0/");
    expect(cc0.getAttribute("href")).toBe("https://creativecommons.org/publicdomain/zero/1.0/");
    const sources = screen.getAllByRole("link", { name: /BudgetPixel AI/ });
    expect(sources).toHaveLength(13);
    expect(
      screen.getByRole("link", { name: /Handsher .* ASCII Wallpapers/ }).getAttribute("href"),
    ).toBe("https://github.com/Handsher/ascii-wallpapers");
    for (const link of sources) {
      expect(link.getAttribute("href")).toMatch(/^https:\/\/budgetpixel\.com\/images\//);
      expect(by.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(cc0.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    }
    fireEvent.click(screen.getByRole("link", { name: /Anime Rolling Grassland Hills/ }));
    expect(openUrl).toHaveBeenCalledWith(
      "https://budgetpixel.com/images/anime-rolling-grassland-hills-0b3e0041",
    );
    fireEvent.click(button);
    expect(region.isConnected).toBe(false);
  });

  it("dates GG Coder from the CLI and the calendar from the desktop app", async () => {
    await renderPage();

    const figures = document.querySelector(".about-stats")?.textContent ?? "";
    expect(figures).toContain("Your versionv0.2.0");
    expect(figures).toContain("Releases3");
    expect(figures).toContain("CLI since4 Mar 2026");
    expect(figures).toContain("App since15 Jun 2026");
  });

  it("is built from Settings rows in one column, with no pixel art or display type", async () => {
    await renderPage();

    expect(document.querySelectorAll(".cs-sec").length).toBeGreaterThan(0);
    expect(document.querySelector("canvas")).toBeNull();
    expect(document.querySelector(".btn")).toBeNull();
  });

  it("opens on the day your version shipped and reads out what landed", async () => {
    await renderPage();

    const yours = dayButton(/Tue 16 Jun: 1 release, your version/);
    expect(yours.getAttribute("aria-current")).toBe("true");
    expect(yours.tabIndex).toBe(0);
    expect(screen.getByText("Faster lists for everyone.")).not.toBeNull();
    expect(document.querySelector(".about-readout-meta")?.textContent).toContain("Your version");
  });

  it("shades each day by how many releases shipped", async () => {
    await renderPage();

    expect(dayButton(/Tue 16 Jun/).getAttribute("data-level")).toBe("1");
    expect(dayButton(/Thu 18 Jun/).getAttribute("data-level")).toBe("0");
  });

  it("shows the day under the pointer, and walks days and weeks with the arrows", async () => {
    await renderPage();

    fireEvent.mouseEnter(dayButton(/Wed 17 Jun/));
    expect(screen.getByText("Workers")).not.toBeNull();

    const wed = dayButton(/Wed 17 Jun/);
    fireEvent.keyDown(wed, { key: "ArrowUp" });
    expect(document.activeElement).toBe(dayButton(/Tue 16 Jun/));
    fireEvent.keyDown(dayButton(/Tue 16 Jun/), { key: "Home" });
    expect(document.activeElement).toBe(dayButton(/Mon 15 Jun/));
    expect(screen.getByText("The first release ever shipped.")).not.toBeNull();
    // There's no week before the first day, so ArrowLeft stays put.
    fireEvent.keyDown(dayButton(/Mon 15 Jun/), { key: "ArrowLeft" });
    expect(document.activeElement).toBe(dayButton(/Mon 15 Jun/));
  });

  it("opens the full release history", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Read every release" }));
    expect(openWhatsNewWindow).toHaveBeenCalledWith("calm");
  });
});

describe("KenQuote", () => {
  const LINES = [
    { face: "happy", text: "Hi there." },
    { face: "wink", text: "Bye now." },
  ] as const;

  function quote(): HTMLElement {
    return screen.getByRole("button", { name: /^Ken, / });
  }

  it("types his line, then moves through his lines on click", () => {
    vi.useFakeTimers();
    render(<KenQuote lines={LINES} start />);

    // Clicking mid-line shows the rest at once.
    fireEvent.click(quote());
    expect(document.querySelector(".cs-quote .said")?.textContent).toBe("Hi there.");
    expect(quote().getAttribute("aria-label")).toBe("Ken, 1 of 2: Hi there. Next");

    fireEvent.click(quote());
    // One character every 30ms, each scheduled after the last one lands.
    for (let i = 0; i < "Bye now.".length; i++) {
      act(() => {
        vi.advanceTimersByTime(30);
      });
    }
    expect(document.querySelector(".cs-quote .said")?.textContent).toBe("Bye now.");
    expect(quote().getAttribute("aria-label")).toBe("Ken, 2 of 2: Bye now. Start over");

    fireEvent.click(quote());
    expect(quote().getAttribute("aria-label")).toContain("1 of 2: Hi there.");
  });

  it("waits to type until the page shows", () => {
    vi.useFakeTimers();
    render(<KenQuote lines={LINES} start={false} />);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(document.querySelector(".cs-quote .said")?.textContent).toBe("");
    expect(quote().getAttribute("data-line")).toBe(LINES[0].text);
  });
});
