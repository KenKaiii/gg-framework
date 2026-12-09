// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { markFor, ProviderMark } from "./ProviderMark";

afterEach(cleanup);

describe("ProviderMark", () => {
  it("names each provider by its own mark, and a local model by its server", () => {
    expect(markFor("anthropic")).toBe("claude");
    expect(markFor("moonshot")).toBe("kimi");
    expect(markFor("local", "Ollama")).toBe("ollama");
    expect(markFor("local", "LM Studio")).toBe("lmstudio");
    expect(markFor("local", "my-box")).toBeNull();
    expect(markFor("someone-new")).toBeNull();
  });

  it("gives every copy of a gradient mark its own ids", () => {
    const { container } = render(
      <>
        <ProviderMark provider="gemini" />
        <ProviderMark provider="gemini" />
      </>,
    );
    const ids = [...container.querySelectorAll("[id]")].map((el) => el.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("draws plain in the text's colour, and in the brand's own when asked", () => {
    const { container } = render(
      <>
        <ProviderMark provider="anthropic" tone="plain" />
        <ProviderMark provider="anthropic" />
      </>,
    );
    const [plain, colored] = [...container.querySelectorAll(".pmark")];
    expect(plain?.getAttribute("data-tone")).toBe("plain");
    expect(plain?.innerHTML).not.toContain("#D97757");
    expect(colored?.getAttribute("data-tone")).toBe("color");
    expect(colored?.innerHTML).toContain("#D97757");
  });

  it("falls back to a server glyph for a provider with no mark", () => {
    const { container } = render(<ProviderMark provider="local" />);
    expect(container.querySelector('[data-icon="server"]')).toBeTruthy();
  });
});
