// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./agent", () => ({
  openProjectPath: vi.fn(),
  openUrl: vi.fn(),
  readChatImage: vi.fn(),
  sendPrompt: vi.fn(),
}));

const { Markdown } = await import("./Markdown");
const { PlaySkinContext } = await import("./play-skin");

afterEach(cleanup);

const SKIN = {
  tint: "sky" as const,
  agent: { name: "Captain", critter: { body: "wide", ears: "cat", eyes: "normal", tint: "grey" } },
  faces: {
    Taichō: { body: "wide", ears: "cat", eyes: "normal", tint: "sage" },
    "Code Bee": { body: "round", ears: "bunny", eyes: "normal", tint: "butter" },
  },
  channel: false,
} as never;

function inPlay(text: string) {
  return render(
    <PlaySkinContext.Provider value={SKIN}>
      <Markdown>{text}</Markdown>
    </PlaySkinContext.Provider>,
  );
}

describe("@ agent chips", () => {
  it("turns a known face into a chip with its name, ignoring case and spacing", () => {
    const { container } = inPlay("Ask @captain, then @CodeBee and @taichō.");
    const chips = [...container.querySelectorAll(".md-mention")];
    expect(chips.map((chip) => chip.querySelector(".md-mention-name")?.textContent)).toEqual([
      "Captain",
      "Code Bee",
      "Taichō",
    ]);
    expect(chips[0]!.querySelector("canvas")).toBeTruthy();
    expect(container.textContent).toContain("Agent Captain, then Agent Code Bee and Agent Taichō.");
  });

  it("leaves unknown names, emails, packages and code as text", () => {
    const { container } = inPlay(
      "Ping @nobody at a@captain.com, install @captain/pkg, run `@captain`.",
    );
    expect(container.querySelector(".md-mention")).toBeNull();
    expect(container.textContent).toBe(
      "Ping @nobody at a@captain.com, install @captain/pkg, run @captain.",
    );
  });

  it("stays plain text outside Play", () => {
    render(<Markdown>{"Ask @captain."}</Markdown>);
    expect(screen.getByText("Ask @captain.")).toBeTruthy();
    expect(document.querySelector(".md-mention")).toBeNull();
  });
});
