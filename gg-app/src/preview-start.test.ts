import { describe, expect, it } from "vitest";
import { missingDeviceNote, previewStart } from "./preview-start";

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
    expect(start.prompt).toContain("`serve`");
    expect(start.prompt).toContain("watch mode");
    expect(start.prompt).toContain("Never copy");
    expect(start.prompt).not.toContain("static file server");
    expect(start.prompt).not.toContain("instead of starting anything");
    expect(start.note).toContain("Electrobun");
  });

  it("serves a plain site's pages", () => {
    const start = previewStart({ kind: "site" });
    expect(start.label).toBe("Serve its pages");
    expect(start.prompt).toContain("live_preview with `serve`");
    expect(start.prompt).toContain("Never copy");
    expect(start.prompt).not.toContain("file server,");
  });
});

describe("previewStart: apps that aren't web pages", () => {
  const all = { ios: true, android: true, idb: true };

  it("runs a Flutter app on the simulator and keeps flutter run going", () => {
    const start = previewStart({ kind: "mobile", framework: "Flutter", tools: all });
    expect(start.label).toBe("Run on simulator");
    expect(start.request).toBe("Run the Flutter app on the iOS Simulator");
    expect(start.prompt).toContain("flutter run");
    expect(start.prompt).toContain("`device: true`");
    expect(start.note).toContain("Tap it");
  });

  it("uses an Android emulator when there's no Xcode, and for Android apps", () => {
    const expo = previewStart({
      kind: "mobile",
      framework: "Expo",
      tools: { ios: false, android: true, idb: false },
    });
    expect(expo.prompt).toContain("--android");
    expect(expo.label).toBe("Run on emulator");
    const android = previewStart({ kind: "mobile", framework: "Android", tools: all });
    expect(android.prompt).toContain("`rebuild`");
    expect(android.prompt).toContain("installDebug");
  });

  it("asks a native iOS app for a rebuild command", () => {
    const start = previewStart({ kind: "mobile", framework: "iOS", tools: all });
    expect(start.prompt).toContain("`rebuild`");
    expect(start.prompt).toContain("simctl install");
  });

  it("says plainly what's missing", () => {
    expect(
      missingDeviceNote({
        kind: "mobile",
        framework: "Android",
        tools: { ...all, android: false },
      }),
    ).toContain("adb");
    expect(
      missingDeviceNote({ kind: "mobile", framework: "iOS", tools: { ...all, ios: false } }),
    ).toContain("Mac with Xcode");
    expect(
      missingDeviceNote({
        kind: "mobile",
        framework: "Flutter",
        tools: { ios: false, android: false, idb: false },
      }),
    ).toContain("Neither");
    const viewOnly = previewStart({
      kind: "mobile",
      framework: "Flutter",
      tools: { ios: true, android: false, idb: false },
    });
    expect(viewOnly.note).toContain("view only");
    expect(missingDeviceNote({ kind: "mobile", framework: "Flutter" })).toBeNull();
  });

  it("rebuilds a native desktop app and re-runs a command-line app", () => {
    const native = previewStart({ kind: "native", toolkit: "SwiftUI" });
    expect(native.label).toBe("Build and run");
    expect(native.prompt).toContain("`rebuild`");
    expect(native.prompt).toContain("own window");
    const cli = previewStart({ kind: "cli", language: "Rust" });
    expect(cli.label).toBe("Run it");
    expect(cli.prompt).toContain("`run`");
    expect(cli.note).toContain("Full-screen terminal apps");
  });
});
