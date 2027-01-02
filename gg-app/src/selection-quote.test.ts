import { describe, expect, it } from "vitest";
import { barPosition, toQuote } from "./selection-quote";
import { textAttachment } from "./attachments";

describe("toQuote", () => {
  it("quotes each line and leaves a blank line to write under", () => {
    expect(toQuote("first line\r\n\r\nsecond\n")).toBe("> first line\n>\n> second\n\n");
  });

  it("drops leading blank lines and trailing space", () => {
    expect(toQuote("\n\nhello   \n")).toBe("> hello\n\n");
  });
});

describe("barPosition", () => {
  const viewport = { width: 800, height: 600 };
  const bar = { width: 120, height: 32 };

  it("sits under the selection's end, centred on it", () => {
    expect(barPosition({ left: 100, right: 300, top: 100, bottom: 120 }, bar, viewport)).toEqual({
      left: 240,
      top: 126,
    });
  });

  it("flips above near the bottom and stays on screen at the edges", () => {
    const pos = barPosition({ left: 700, right: 795, top: 580, bottom: 598 }, bar, viewport);
    expect(pos).toEqual({ left: 672, top: 542 });
  });
});

describe("textAttachment", () => {
  it("encodes the text as UTF-8 Markdown", () => {
    const a = textAttachment("selection.md", "héllo ✓");
    expect(a).toMatchObject({ kind: "file", name: "selection.md", mediaType: "text/markdown" });
    const bytes = Uint8Array.from(atob(a.data), (c) => c.charCodeAt(0));
    expect(new TextDecoder().decode(bytes)).toBe("héllo ✓");
  });
});
