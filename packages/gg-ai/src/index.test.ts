import { afterEach, describe, expect, it } from "vitest";
import * as ai from "./index.js";

afterEach(() => ai.resetAppIdentity());

describe("package entry", () => {
  it("never sends the stored no-key marker to a local endpoint", () => {
    expect(ai.localBearerKey(ai.LOCAL_NO_API_KEY)).toBeUndefined();
    expect(ai.localBearerKey(undefined)).toBeUndefined();
    expect(ai.localBearerKey("")).toBeUndefined();
    expect(ai.localBearerKey("sk-real")).toBe("sk-real");
  });

  it("serves the Responses-Lite family check from the Responses provider", () => {
    for (const model of ["gpt-5.6-terra", "gpt-6-mini", "gpt-6.1-terra"]) {
      expect(ai.usesResponsesLite(model)).toBe(true);
    }
    for (const model of ["gpt-5.5", "gpt-6", "claude-sonnet-5"]) {
      expect(ai.usesResponsesLite(model)).toBe(false);
    }
  });

  it("lets an app set its own identity and restore the default", () => {
    const fallback = ai.getAppIdentity();
    ai.configureAppIdentity({ name: "Acme" });
    expect(ai.getAppIdentity().name).toBe("Acme");
    ai.resetAppIdentity();
    expect(ai.getAppIdentity()).toEqual(fallback);
  });

  it("no longer exports the retired Claude CLI and Codex look-alike identity", () => {
    const exported = Object.keys(ai);
    for (const retired of [
      "CLAUDE_CODE_FALLBACK_VERSION",
      "getClaudeCodeVersion",
      "getClaudeCliUserAgent",
      "pendingClaudeCodeVersionRefresh",
      "CODEX_CLIENT_VERSION",
      "GG_CODER_USER_AGENT",
    ]) {
      expect(exported).not.toContain(retired);
    }
  });
});
