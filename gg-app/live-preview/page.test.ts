// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { createEmbeddedPicker, findPicked, isAppMessage, pickedFrom, selectorFor } from "./page";
import type { PageToApp } from "./protocol";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("live preview picker", () => {
  it("builds a short selector that stops at an id", () => {
    document.body.innerHTML = `<main id="app"><ul class="menu list extra"><li>A</li><li>B</li></ul></main>`;
    const b = document.querySelectorAll("li")[1];
    expect(selectorFor(b)).toBe("main#app > ul.menu.list > li:nth-of-type(2)");
    expect(document.querySelector(selectorFor(b))).toBe(b);
  });

  it("finds the picked element again after a hot update moved it", () => {
    document.body.innerHTML = `<ul><li class="item">Latte</li><li class="item">Mocha</li></ul>`;
    const picked = pickedFrom(document.querySelectorAll("li")[1], "/");
    // A new item above shifts it: same content wins over the old position.
    document.body.innerHTML = `<ul><li class="item">New</li><li class="item">Latte</li><li class="item">Mocha</li></ul>`;
    expect(findPicked(picked, document, "/")?.textContent).toBe("Mocha");
  });

  it("falls back to position when the content itself changed, and not on another route", () => {
    document.body.innerHTML = `<h1 class="t">Hello</h1>`;
    const picked = pickedFrom(document.querySelector("h1")!, "/");
    document.body.innerHTML = `<h1 class="t">Hello there</h1>`;
    expect(findPicked(picked, document, "/")?.textContent).toBe("Hello there");
    expect(findPicked(picked, document, "/other")).toBeNull();
    document.body.innerHTML = `<p>gone</p>`;
    expect(findPicked(picked, document, "/")).toBeNull();
  });
});

describe("embedded picker (the app's preview panel)", () => {
  it("only answers GG Coder's own window framing the page", () => {
    const parent = {} as Window;
    expect(isAppMessage(parent, "tauri://localhost", parent)).toBe(true);
    expect(isAppMessage(parent, "http://tauri.localhost", parent)).toBe(true);
    expect(isAppMessage(parent, "https://evil.example", parent)).toBe(false);
    expect(isAppMessage({} as Window, "tauri://localhost", parent)).toBe(false);
    expect(isAppMessage(null, "tauri://localhost", parent)).toBe(false);
  });

  it("says where it is, and picks on click without the page seeing it, staying in pick mode", () => {
    document.body.innerHTML = `<main><button class="pay">Pay $48</button></main>`;
    const sent: PageToApp[] = [];
    const picker = createEmbeddedPicker((m) => sent.push(m));
    picker.receive({ type: "gg-embed:hello" });
    expect(sent[0]).toMatchObject({ type: "gg-embed:url", url: location.href });

    const button = document.querySelector("button")!;
    let pageClicks = 0;
    button.addEventListener("click", () => pageClicks++);
    picker.receive({ type: "gg-embed:picking", on: true });
    expect(document.documentElement.classList.contains("gg-live-picking")).toBe(true);
    button.click();
    expect(pageClicks).toBe(0);
    expect(sent.some((m) => m.type === "gg-embed:picking" && !m.on)).toBe(false);
    expect(sent[sent.length - 1]).toMatchObject({
      type: "gg-embed:picked",
      url: location.href,
      element: { tag: "button", text: "Pay $48", selector: "main > button.pay" },
    });
    // Still picking: the next click picks again instead of reaching the page.
    expect(document.documentElement.classList.contains("gg-live-picking")).toBe(true);
    button.click();
    expect(pageClicks).toBe(0);
    picker.receive({ type: "gg-embed:picking", on: false });
    button.click();
    expect(pageClicks).toBe(1);
  });

  it("leaves pick mode on Escape and tells the app", () => {
    const sent: PageToApp[] = [];
    const picker = createEmbeddedPicker((m) => sent.push(m));
    picker.receive({ type: "gg-embed:picking", on: true });
    expect(sent).toEqual([]);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(sent).toEqual([{ type: "gg-embed:picking", on: false }]);
  });
});

describe("embedded zoom", () => {
  it("hands pinch and ⌘/Ctrl+scroll to the app once connected; a plain scroll stays the page's", () => {
    const sent: PageToApp[] = [];
    const picker = createEmbeddedPicker((m) => sent.push(m));
    const wheel = (init: WheelEventInit) => {
      const e = new WheelEvent("wheel", { cancelable: true, clientX: 40, clientY: 30, ...init });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    // Not connected: nothing goes to an app.
    wheel({ deltaY: -10, ctrlKey: true });
    expect(sent).toEqual([]);
    picker.receive({ type: "gg-embed:hello" });
    sent.length = 0;
    expect(wheel({ deltaY: 10 })).toBe(false);
    expect(sent).toEqual([]);
    expect(wheel({ deltaY: -10, ctrlKey: true })).toBe(true);
    expect(sent).toEqual([{ type: "gg-embed:zoom", factor: Math.exp(0.1), x: 40, y: 30 }]);
  });
});
