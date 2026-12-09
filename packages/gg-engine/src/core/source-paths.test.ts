import { describe, expect, it } from "vitest";
import { isGeneratedPath, isTestPath } from "./source-paths.js";

describe("source paths", () => {
  it.each([
    ["src/a.test.ts", true],
    ["tests/helpers.py", true],
    ["pkg/handler_test.go", true],
    ["src/contest.ts", false],
    ["scripts/check-auth.mjs", true],
    ["tools/smoke.ts", true],
    ["apps/web/e2e/login.ts", true],
    ["scripts/build.mjs", false],
    ["src/checkout.ts", false],
  ])("%s test: %s", (rel, expected) => {
    expect(isTestPath(rel)).toBe(expected);
  });

  it.each([
    ["dist/index.js", true],
    ["src/vendor/lib.ts", true],
    ["src/api.generated.ts", true],
    ["types/index.d.ts", true],
    ["src/index.ts", false],
  ])("%s generated: %s", (rel, expected) => {
    expect(isGeneratedPath(rel)).toBe(expected);
  });
});
