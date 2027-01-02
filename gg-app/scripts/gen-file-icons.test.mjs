import { expect, it } from "vitest";
import { convertIcon } from "./gen-file-icons.mjs";

it("keeps packed SVG coordinates separate when rounding decimals and negative zero", () => {
  const svg = '<svg viewBox="0 0 24 24"><path d="M3.011.711c.01.374.034.733-.003.004"/></svg>';
  const { body } = convertIcon("example", svg, new Set(), []);
  expect(body).toContain('d="M3.01 0.71c.01 0.37 0.03 0.73-0 0"');
});
