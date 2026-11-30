import { describe, expect, it } from "vitest";
import { previewStart } from "./preview-start";

describe("previewStart", () => {
  it("asks for a web app's dev server, and still covers a desktop app's pages", () => {
    const start = previewStart(null);
    expect(start.label).toBe("Start dev server");
    expect(previewStart({ kind: "web" })).toEqual(start);
    expect(start.prompt).toContain("live_preview");
    expect(start.prompt).toContain("desktop app's windows");
  });

  // Regression: an Electrobun app got "no UI a browser can show" and nothing started.
  it("previews a desktop app's windows as pages instead of launching it", () => {
    const start = previewStart({ kind: "desktop", shell: "Electrobun" });
    expect(start.label).toBe("Preview its UI");
    expect(start.request).toBe("Preview the Electrobun app's UI");
    expect(start.prompt).toContain("Electrobun desktop app");
    expect(start.prompt).toContain("static file server");
    expect(start.prompt).not.toContain("instead of starting anything");
    expect(start.note).toContain("Electrobun");
  });

  it("serves a plain site's pages", () => {
    const start = previewStart({ kind: "site" });
    expect(start.label).toBe("Serve its pages");
    expect(start.prompt).toContain("static file server");
  });
});
