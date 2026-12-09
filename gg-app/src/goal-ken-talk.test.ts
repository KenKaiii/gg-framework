import { describe, expect, it } from "vitest";
import { KEN_LINE_MAX, hidePartialKenLine, splitKenLine, stripKenLine } from "./goal-ken-talk";

describe("splitKenLine", () => {
  it("takes Ken's spoken line off the end of a message, with its face", () => {
    const text =
      "## Results\n\n| Page | Before | After |\n|---|---|---|\n| Home | 1.4s | 0.9s |\n\n[ken:proud] 0.9 seconds on mobile. We beat the target.";
    const { body, line: said } = splitKenLine(text);
    expect(said).toEqual({ face: "proud", text: "0.9 seconds on mobile. We beat the target." });
    expect(body).toBe(
      "## Results\n\n| Page | Before | After |\n|---|---|---|\n| Home | 1.4s | 0.9s |",
    );
  });

  it("falls back to the neutral face for one it doesn't know, and cleans Markdown out", () => {
    expect(splitKenLine("Done.\n`[ken:Smug]` Shipped **all** of [it](https://x.y).").line).toEqual({
      face: "neutral",
      text: "Shipped all of it.",
    });
  });

  it("clips a long line at a word", () => {
    const said = splitKenLine(`[ken:happy] ${"word ".repeat(60)}`).line;
    expect(said?.text.length).toBeLessThanOrEqual(KEN_LINE_MAX);
    expect(said?.text.endsWith("…")).toBe(true);
  });

  it("leaves a message without a line alone", () => {
    expect(splitKenLine("Just text.")).toEqual({ body: "Just text.", line: null });
  });

  it("never shows a stray marker elsewhere in the chat, keeping its words", () => {
    // Live run: a message opened with a marker as well as ending with one.
    expect(
      splitKenLine("[ken:worried] Deploy is blocked.\n\nDetails.\n\n[ken:worried] Waiting on you."),
    ).toEqual({
      body: "Deploy is blocked.\n\nDetails.",
      line: { face: "worried", text: "Waiting on you." },
    });
    expect(splitKenLine("[ken:happy] early\n\nThen the real answer.").body).toBe(
      "early\n\nThen the real answer.",
    );
  });

  it("speaks a line that opens the message when none ends it", () => {
    // Live run: GG Goals led its final summary with the line, and the farm's
    // box stayed silent for the turn.
    const text =
      "[ken:happy] All three reports are written. Each is over 1,000 words.\n\nAll three are in reports/:\n\n- **solar.md**\n- **wind.md**";
    expect(splitKenLine(text)).toEqual({
      body: "All three reports are written. Each is over 1,000 words.\n\nAll three are in reports/:\n\n- **solar.md**\n- **wind.md**",
      line: { face: "happy", text: "All three reports are written. Each is over 1,000 words." },
    });
  });
});

describe("chat display", () => {
  it("never shows the marker, finished or half-streamed", () => {
    expect(stripKenLine("All set.\n[ken:happy] Done!")).toBe("All set.");
    expect(hidePartialKenLine("All set.\n[ke")).toBe("All set.");
    expect(hidePartialKenLine("All set.\n[ken:hap")).toBe("All set.");
    expect(hidePartialKenLine("All set.\n[ken:happy] Do")).toBe("All set.");
    expect(hidePartialKenLine("A list: [kept]")).toBe("A list: [kept]");
  });
});
