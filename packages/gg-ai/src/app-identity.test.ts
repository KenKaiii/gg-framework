import { afterEach, describe, expect, it } from "vitest";
import { configureAppIdentity, getAppIdentity, resetAppIdentity } from "./app-identity.js";
import { formatChatError } from "./chat-error.js";
import { GGAIError, ProviderError, formatError } from "./errors.js";

afterEach(() => resetAppIdentity());

describe("app identity", () => {
  it("defaults to GG Coder", () => {
    expect(getAppIdentity()).toEqual({
      name: "GG Coder",
      userAgent: "ggcoder (+https://github.com/KenKaiii/gg-coder)",
    });
    expect(formatError(new Error("boom")).headline).toBe("GG Coder hit an unexpected error.");
  });

  it("puts a configured name in error messages", () => {
    configureAppIdentity({ name: "Acme" });
    expect(getAppIdentity().userAgent).toMatch(/^ggcoder/);

    const bug = formatError(new GGAIError("boom"));
    expect(bug.source).toBe("app");
    expect(bug.headline).toBe("Acme hit an unexpected error.");
    expect(bug.guidance).toContain("Acme bug");

    const provider = formatError(new ProviderError("openai", "overloaded", { statusCode: 529 }));
    expect(provider.guidance).toContain("not a Acme issue");
    expect(JSON.stringify(provider)).not.toContain("GG Coder");

    const chat = formatChatError(new ProviderError("openai", "requires a newer version of codex"));
    expect(chat.headline).toBe("Acme needs an update");
  });
});
