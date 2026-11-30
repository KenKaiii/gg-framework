import { stripVTControlCharacters } from "node:util";
import { describe, expect, it } from "vitest";
import { formatUserError } from "./error-handler.js";

// Chalk's colour level differs between local terminals and CI, so compare plain text.
function format(err: unknown): string {
  return stripVTControlCharacters(formatUserError(err));
}

function apiError(message: string, fields: Record<string, unknown> = {}): Error {
  return Object.assign(new Error(message), fields);
}

describe("formatUserError", () => {
  it("reports an aborted request as interrupted", () => {
    const err = new Error("The operation was aborted");
    err.name = "AbortError";
    expect(format(err)).toBe("Interrupted.");
  });

  describe("auth", () => {
    it("tells the user to log in when no credentials exist", () => {
      expect(format(new Error("Not logged in to anthropic"))).toBe(
        'Not logged in. Run "ggcoder login" to authenticate.',
      );
      expect(format(new Error("Missing API key"))).toBe(
        'Not logged in. Run "ggcoder login" to authenticate.',
      );
    });

    it("tells the user to re-authenticate on a 401", () => {
      expect(format(apiError("Request failed", { statusCode: 401 }))).toBe(
        'Session expired or invalid. Run "ggcoder login" to re-authenticate.',
      );
      expect(format(new Error("token refresh failed: invalid_grant"))).toBe(
        'Session expired or invalid. Run "ggcoder login" to re-authenticate.',
      );
    });
  });

  it("names the provider on billing or quota errors, even when sent as a 429", () => {
    expect(
      format(
        apiError("Insufficient balance or no resource package", { status: 429, provider: "glm" }),
      ),
    ).toBe(
      "Z.AI (GLM) reports a billing or quota issue. Check your account balance or resource package.",
    );
  });

  it("reports rate limiting with the provider name", () => {
    expect(format(apiError("Too many requests", { statusCode: 429, provider: "anthropic" }))).toBe(
      "Rate limited by Anthropic. Wait a moment and try again.",
    );
    expect(format(new Error("rate limit reached"))).toBe(
      "Rate limited by The provider. Wait a moment and try again.",
    );
  });

  it("reports 5xx responses as server errors with the status code", () => {
    expect(format(apiError("Overloaded", { status: 503, provider: "moonshot" }))).toBe(
      "Moonshot server error (503). Try again shortly.",
    );
    expect(format(apiError("Internal", { statusCode: 500, provider: "openai" }))).toBe(
      "OpenAI server error (500). Try again shortly.",
    );
  });

  it("reports network failures as unreachable", () => {
    expect(format(apiError("fetch failed", { provider: "openai" }))).toBe(
      "Cannot reach OpenAI API. Check your internet connection.",
    );
    expect(format(new Error("connect ECONNREFUSED 127.0.0.1:443"))).toBe(
      "Cannot reach The provider API. Check your internet connection.",
    );
  });

  it("includes the model name in the 404 hint when the message has one", () => {
    expect(
      format(apiError("model: claude-x-9 not found", { statusCode: 404, provider: "anthropic" })),
    ).toBe(
      "Anthropic does not recognize the requested model (claude-x-9). It may not exist or your account may not have access. Check the model name and your account permissions.",
    );
    expect(format(apiError("Not found", { statusCode: 404 }))).toBe(
      "The provider does not recognize the requested model. It may not exist or your account may not have access. Check the model name and your account permissions.",
    );
  });

  it("shows only the first line of a 400 message", () => {
    expect(
      format(
        apiError("messages.0: content is empty\n{ raw: body }", {
          statusCode: 400,
          provider: "glm",
        }),
      ),
    ).toBe("Request error (Z.AI (GLM)): messages.0: content is empty");
  });

  describe("file system", () => {
    it("extracts the path from ENOENT errors", () => {
      expect(format(new Error("ENOENT: no such file or directory, open '/tmp/missing.txt'"))).toBe(
        "File not found: /tmp/missing.txt",
      );
      expect(format(new Error("ENOENT"))).toBe("File not found.");
    });

    it("extracts the path from EACCES errors", () => {
      expect(format(new Error('EACCES: permission denied, open "/etc/secret"'))).toBe(
        "Permission denied: /etc/secret",
      );
      expect(format(new Error("EACCES"))).toBe("Permission denied.");
    });
  });

  it("keeps the full stack for internal JS errors", () => {
    const err = new TypeError("foo is not a function");
    const out = format(err);
    expect(out).toBe(err.stack);
    expect(out).toContain("TypeError: foo is not a function");
    expect(out).toContain("\n    at ");
  });

  it("shows only the first line of a generic error", () => {
    expect(format(new Error("Something broke\nwith details\nand more"))).toBe(
      "Error: Something broke",
    );
  });

  it("handles non-Error values", () => {
    expect(format("plain string failure")).toBe("Error: plain string failure");
    expect(format(null)).toBe("Error: null");
    expect(format("")).toBe("An unexpected error occurred.");
  });
});
