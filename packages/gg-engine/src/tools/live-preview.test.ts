import { describe, expect, it, vi } from "vitest";
import { createLivePreviewTool } from "./live-preview.js";

const run = (
  tool: ReturnType<typeof createLivePreviewTool>,
  args: { url?: string; serve?: string[] },
) => tool.execute(args, {} as never);

describe("live_preview tool", () => {
  it("starts the preview and opens it in the browser", async () => {
    const start = vi.fn(async () => ({
      running: true,
      url: "http://localhost:4100/",
      target: "http://localhost:5173/",
    }));
    const open = vi.fn();
    const tool = createLivePreviewTool(start, open);
    const out = await run(tool, { url: " localhost:5173 " });
    expect(start).toHaveBeenCalledWith({ url: "localhost:5173" });
    expect(open).toHaveBeenCalledWith("http://localhost:4100/");
    expect(out).toContain("http://localhost:4100/");
  });

  it("opens no browser when the window shows the preview in its own panel", async () => {
    const open = vi.fn();
    const tool = createLivePreviewTool(
      async () => ({
        running: true,
        url: "http://localhost:4100/",
        target: "http://localhost:5173/",
        inApp: true,
      }),
      open,
    );
    expect(await run(tool, {})).toContain("preview panel");
    expect(open).not.toHaveBeenCalled();
  });

  it("says how to recover when no dev server runs, and passes errors on", async () => {
    const open = vi.fn();
    const none = createLivePreviewTool(
      async () => ({ running: false, url: null, target: null, needsUrl: true }),
      open,
    );
    expect(await run(none, {})).toContain("run_in_background");
    const https = createLivePreviewTool(
      async () => ({ running: false, url: null, target: null, error: "https isn't supported" }),
      open,
    );
    expect(await run(https, {})).toBe("Error: https isn't supported");
    expect(open).not.toHaveBeenCalled();
  });
});

describe("live_preview tool: serving folders", () => {
  it("passes the folders, trimmed, and says it keeps itself current", async () => {
    const start = vi.fn(async () => ({
      running: true,
      url: "http://localhost:4100/",
      target: "http://localhost:4100/",
      inApp: true,
    }));
    const tool = createLivePreviewTool(start, vi.fn());
    const out = await run(tool, { serve: [" public ", "", "dist"] });
    expect(start).toHaveBeenCalledWith({ serve: ["public", "dist"] });
    expect(out).toContain("on its own");
    expect(tool.description).toContain("serve");
    expect(tool.description).not.toContain("Python");
  });
});

describe("live_preview tool: apps that aren't web pages", () => {
  it("passes device, rebuild and run on and says GG keeps them current", async () => {
    const start = vi.fn(async () => ({
      running: true,
      url: "http://localhost:4100/",
      target: "http://127.0.0.1:5000/",
      inApp: true,
    }));
    const tool = createLivePreviewTool(start, vi.fn());
    const device = await tool.execute({ device: true, rebuild: " xcodebuild " }, {} as never);
    expect(start).toHaveBeenLastCalledWith({ device: true, rebuild: "xcodebuild" });
    expect(device).toContain("simulator or emulator");
    expect(device).toContain("you don't need to");
    const cli = await tool.execute({ run: "cargo run" }, {} as never);
    expect(start).toHaveBeenLastCalledWith({ run: "cargo run" });
    expect(cli).toContain("re-runs it");
  });
});
