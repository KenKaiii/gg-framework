import { describe, expect, it } from "vitest";
import { parseMode, pixelText, shortDate, splitItem } from "./whatsnew-content";

describe("splitItem", () => {
  it.each([
    [
      "Plans never get stuck in limbo again. Whether Autopilot approves, it shows.",
      "Plans never get stuck in limbo again.",
      "Whether Autopilot approves, it shows.",
    ],
    [
      "Meet `GPT-5.6`, now the default. It is fast.",
      "Meet `GPT-5.6`, now the default.",
      "It is fast.",
    ],
    ["Big win. Planning got sharper today.", "Big win. Planning got sharper today.", ""],
    ["One sentence with no break", "One sentence with no break", ""],
  ])("%s", (text, headline, body) => {
    expect(splitItem(text)).toEqual({ headline, body });
  });
});

describe("parseMode", () => {
  it("only opens hype when asked for exactly", () => {
    expect(parseMode("hype")).toBe("hype");
    expect(parseMode("HYPE")).toBe("calm");
    expect(parseMode(null)).toBe("calm");
  });
});

describe("display helpers", () => {
  it("formats release dates without timezone drift", () => {
    expect(shortDate("2026-10-07")).toBe("Oct 7");
    expect(shortDate("not a date")).toBe("not a date");
  });

  it("lays out the pixel version as five equal rows", () => {
    const rows = pixelText("v0.8");
    expect(rows).toHaveLength(5);
    expect(new Set(rows.map((r) => r.length)).size).toBe(1);
    expect(rows[0]).toBe("....###...###");
  });
});
