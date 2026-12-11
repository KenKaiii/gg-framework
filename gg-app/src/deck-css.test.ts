import { describe, expect, it } from "vitest";
import deckCss from "./Deck.css?raw";

function ruleBody(css: string, selector: string): string | undefined {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, "m").exec(css)?.[1];
}

describe("Deck tool panels", () => {
  it("fit dialogs with a fixed width to the panel, so text wraps inside it", () => {
    for (const dialog of [".notes-modal", ".goal-modal"]) {
      expect(ruleBody(deckCss, `.tool-body > ${dialog}`)).toMatch(/width:\s*auto/);
    }
  });
});

describe("Deck model key", () => {
  it("folds by width: the level's word goes first, then the model's name", () => {
    const narrow =
      /@container deck \(max-width: 560px\) \{[\s\S]*?\.model-key \.model-effort \{\s*display: none;/;
    const tiny =
      /@container deck \(max-width: 420px\) \{[\s\S]*?\.model-key \.well \{\s*display: none;/;
    expect(deckCss).toMatch(narrow);
    expect(deckCss).toMatch(tiny);
  });
});

describe("Reasoning slider", () => {
  it("can't be selected or dragged out, so it never reads as a file drop", () => {
    const body = ruleBody(deckCss, ".rslider") ?? "";
    expect(body).toMatch(/(?:^|[^-])user-select:\s*none/);
    expect(body).toMatch(/-webkit-user-drag:\s*none/);
  });
});
