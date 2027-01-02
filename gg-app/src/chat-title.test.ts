import { describe, expect, it } from "vitest";
import {
  IMPLEMENT_PLAN_PROMPT,
  firstPromptTitle,
  firstUserPrompt,
  sessionTitleOf,
} from "./chat-title";
import type { Item } from "./transcript-item";

describe("sessionTitleOf", () => {
  it("gives Chat the same 60 characters as Code and Motion", () => {
    const title = "0123456789".repeat(6);
    for (const fallback of ["New chat", "New session"]) {
      expect(sessionTitleOf("  Plan my  \n  trip to Bali ", fallback)).toBe("Plan my trip to Bali");
      expect(sessionTitleOf(title, fallback)).toBe(title);
      expect(sessionTitleOf(`${title} more`, fallback)).toBe(`${title}\u2026`);
    }
  });

  it("never splits an emoji and keeps each mode's empty title", () => {
    const title = "\u{1F600}".repeat(60);
    expect(sessionTitleOf(`${title}!`)).toBe(`${title}\u2026`);
    expect(sessionTitleOf("", "New chat")).toBe("New chat");
    expect(sessionTitleOf(undefined, "New chat")).toBe("New chat");
    expect(sessionTitleOf(undefined)).toBe("New session");
  });
});

describe("firstUserPrompt", () => {
  it("skips Ken turns and returns the first prompt the user sent", () => {
    const items = [
      { kind: "user", id: 1, text: "Ask Ken", ken: true },
      { kind: "assistant", id: 2, text: "Hello" },
      { kind: "user", id: 3, text: "Plan my week" },
      { kind: "user", id: 4, text: "Later" },
    ] as Item[];
    expect(firstUserPrompt(items)).toBe("Plan my week");
    expect(firstUserPrompt([])).toBeNull();
  });
});

// Regression: a reopened plan build was titled by Accept's prompt, not its conversation.
describe("firstPromptTitle", () => {
  it("keeps a saved name without exposing hidden command prompts", () => {
    const user = { kind: "user", id: 1, text: "First message" } as const;
    expect(firstPromptTitle([user], "Release notes")).toBe("Release notes");
    expect(firstPromptTitle([user])).toBe(user.text);
    expect(firstPromptTitle([{ ...user, command: true, text: "/review" }], "Expanded prompt")).toBe(
      "/review",
    );
    expect(firstPromptTitle([{ ...user, label: "Checking Git" }], user.text)).toBe("Checking Git");
  });

  it("lets only an explicit rename override a command or checklist label", () => {
    const user = { kind: "user", id: 1, command: true } as const;
    for (const item of [
      { ...user, text: "/review" },
      { ...user, text: "Hidden instructions", label: "Checking Git" },
    ]) {
      expect(firstPromptTitle([item], "Hidden instructions", "My audit")).toBe("My audit");
      expect(firstPromptTitle([item], "Hidden instructions")).not.toContain("Hidden");
    }
  });

  it("doesn't title a session with the internal merge command", () => {
    const ship = {
      kind: "user",
      id: 1,
      text: "Ship it: merge acme/app#9.",
      prAnswer: { url: "https://github.com/acme/app/pull/9", answer: "ship" },
    } as const;
    expect(firstUserPrompt([ship])).toBeNull();
    expect(firstPromptTitle([ship], ship.text)).toBe("Ship it");
    expect(firstPromptTitle([ship], "Fix login")).toBe("Fix login");
  });

  it("skips Accept's implement prompt", () => {
    const items = [
      { kind: "user", id: 1, text: IMPLEMENT_PLAN_PROMPT },
      { kind: "user", id: 2, text: "next thing" },
    ] as Item[];
    expect(firstPromptTitle(items)).toBe("next thing");
    expect(firstPromptTitle(items, "Original plan")).toBe("Original plan");
    expect(firstPromptTitle(items.slice(0, 1))).toBeNull();
  });
});
