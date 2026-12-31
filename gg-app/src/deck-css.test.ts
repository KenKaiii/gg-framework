import { describe, expect, it } from "vitest";
import deckCss from "./Deck.css?raw";

function ruleBody(css: string, selector: string): string | undefined {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, "m").exec(css)?.[1];
}

describe("Deck tool panels", () => {
  it("keeps the Arrange choices in the More scroll area even with only two rows above", () => {
    expect(ruleBody(deckCss, ".tools-list .winlayout-menu")).toContain("position: relative");
    expect(ruleBody(deckCss, ".tools-list .winlayout")).toContain("flex-direction: column");
  });

  it("bounds Notes to the tool body so only the textarea scrolls on short windows", () => {
    expect(ruleBody(deckCss, ".tool-body > .notes-modal")).toContain("height: 100%");
  });

  it("fit dialogs with a fixed width to the panel, so text wraps inside it", () => {
    for (const dialog of [".notes-modal", ".goal-modal"]) {
      expect(ruleBody(deckCss, `.tool-body > ${dialog}`)).toMatch(/width:\s*auto/);
    }
  });
});

describe("Send key", () => {
  it("lets Stop keep the arrow hidden during and after the rise animation", () => {
    expect(ruleBody(deckCss, ".send-key.icon-circle-stop .sk-arrow")).toMatch(/opacity: 0;/);
    expect(ruleBody(deckCss, ".sk-arrow[data-rise]")).toMatch(/animation: sk-rise .* backwards;/);
    const rise = /@keyframes sk-rise \{([\s\S]*?)\n\}/.exec(deckCss)?.[1];
    expect(rise).toMatch(/from \{[^}]*opacity: 0;/);
    expect(rise).not.toMatch(/to \{|100%/);
  });
});

describe("Deck model key", () => {
  it("makes room for the prompt picker without squeezing the model icon", () => {
    expect(ruleBody(deckCss, ".prompt-slot:empty")).toContain("display: none");
    expect(ruleBody(deckCss, ".deck-rail:has(.prompt-picker) .branch-key")).toContain(
      "flex-shrink: 1",
    );
    expect(deckCss).toMatch(
      /\.deck-rail:has\(\.prompt-picker\) \.model-key \{\s*min-width: min-content;/,
    );
  });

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

describe("Ship selection", () => {
  it("keeps long staged paths and verbatim patches readable in the popover", () => {
    expect(ruleBody(deckCss, ".ship-menu[data-commit]")).toContain("var(--pop-room");
    expect(ruleBody(deckCss, ".ship-file")).toContain("overflow-wrap: anywhere");
    const patch = ruleBody(deckCss, ".ship-patch pre");
    expect(patch).toContain("white-space: pre-wrap");
    expect(patch).toContain("overflow-wrap: anywhere");
    expect(patch).toContain("user-select: text");
    expect(deckCss).toMatch(
      /@media \(max-width: 620px\)\s*\{\s*\.ship-selection\s*\{\s*grid-template-columns: minmax\(0, 1fr\)/,
    );
  });
});
