import { describe, expect, it } from "vitest";
import { basename, safetyRuleReason } from "./tool-format";

describe("tool wording", () => {
  it("gives each safety rule plain words, and an unknown one still reads as a safety rule", () => {
    expect(safetyRuleReason("malicious-package")).toBe("known malware");
    expect(safetyRuleReason("dns-exfil")).toBe("would leak data");
    expect(safetyRuleReason("new-rule")).toBe("safety rule");
  });

  it("takes the file name from either separator", () => {
    expect(basename("C:\\repo\\src\\a.ts")).toBe("a.ts");
    expect(basename("/repo/src/b.ts")).toBe("b.ts");
  });
});
