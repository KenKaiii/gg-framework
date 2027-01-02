// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { droppedBrand, modelDisplayName, shortModelName } from "./model-name";
import { ModelSelect } from "./ModelSelect";
import type { ModelOption } from "./agent";

// ModelSelect only imports ModelOption from ./agent as a type (erased), so the
// module's Tauri side-effects never load. Guard anyway in case that changes.
vi.mock("./agent", () => ({}));

const MODELS: ModelOption[] = [
  { id: "gemini-3.1-flash-lite", name: "Gemini 3.1 Flash Lite", provider: "gemini" },
  { id: "gemini-3-flash", name: "Gemini 3.5 Flash", provider: "gemini" },
];

beforeEach(() => document.documentElement.classList.add("platform-macos"));
afterEach(() => {
  cleanup();
  document.documentElement.className = "";
});

describe("shortModelName (beside the provider's logo)", () => {
  it("drops a brand that leads a family name, and keeps it when nothing would be left", () => {
    expect(shortModelName("Claude Opus 5.6")).toBe("Opus 5.6");
    expect(shortModelName("Claude Fable 5.2 Fast")).toBe("Fable 5.2 Fast");
    expect(droppedBrand("Claude Sonnet 6")).toBe("Claude");
    expect(shortModelName("Gemini 4 Argon")).toBe("Gemini 4 Argon");
    expect(shortModelName("Grok 4.7")).toBe("Grok 4.7");
    expect(shortModelName("GPT-6 Luna")).toBe("GPT-6 Luna");
    expect(droppedBrand("Kimi K3")).toBe("");
  });
});

describe("modelDisplayName (footer label)", () => {
  it("maps the gemini-3-flash wire id to the friendly 'Gemini 3.5 Flash'", () => {
    expect(modelDisplayName(MODELS, "gemini-3-flash")).toBe("Gemini 3.5 Flash");
  });

  it("falls back to the raw id when the model isn't in the list", () => {
    expect(modelDisplayName(MODELS, "unknown-model")).toBe("unknown-model");
  });

  it("shows an ellipsis when there is no id yet", () => {
    expect(modelDisplayName(MODELS, undefined)).toBe("\u2026");
    expect(modelDisplayName(MODELS, null)).toBe("\u2026");
  });
});

describe("ModelSelect (native dropdown)", () => {
  it("renders friendly names, not raw wire ids", () => {
    render(
      <ModelSelect
        models={MODELS}
        currentModel="gemini-3-flash"
        onSelect={() => {}}
        title="Switch model"
      />,
    );
    // The closed control shows the friendly name as plain text (it also
    // appears once more as the <option> inside the hidden select)…
    expect(screen.getAllByText("Gemini 3.5 Flash").length).toBeGreaterThan(0);
    // …and the raw wire id is never shown as visible text.
    expect(screen.queryByText("gemini-3-flash")).toBeNull();
  });

  it("shows the follow choice as selected when Ken follows GG Coder", () => {
    render(
      <ModelSelect
        models={MODELS}
        currentModel="gemini-3-flash"
        onSelect={() => {}}
        title="Ken's model"
        onSelectFollow={() => {}}
        followActive
      />,
    );
    const select = screen.getByLabelText("Ken's model") as HTMLSelectElement;
    expect(select.value).toBe("__follow__");
    expect(screen.getByText("Follow GG Coder (Gemini 3.5 Flash)")).toBeDefined();
  });
});

describe("ModelSelect (Windows/Linux fallback)", () => {
  it("commits a model selection from the in-webview menu", () => {
    document.documentElement.className = "platform-windows";
    const onSelect = vi.fn();
    render(
      <ModelSelect
        models={MODELS}
        currentModel="gemini-3-flash"
        onSelect={onSelect}
        title="Switch model"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Gemini 3.5 Flash" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Gemini 3.1 Flash Lite" }));

    expect(onSelect).toHaveBeenCalledWith("gemini-3.1-flash-lite");
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
