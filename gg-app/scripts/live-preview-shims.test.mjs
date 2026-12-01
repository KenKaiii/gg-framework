import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { TAURI_SHIMS } from "../vite.live-preview.config.ts";

const src = fileURLToPath(new URL("../src/", import.meta.url));

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

describe("live preview Tauri shims", () => {
  // The frame bundles gg-app's own components. A Tauri module left unshimmed
  // pulls in the real package, which imports names the core shim lacks and
  // fails the sidecar bundle (plugin-notification did, on every OS).
  it("cover every Tauri module the app imports", () => {
    const modules = new Set();
    for (const file of sourceFiles(src)) {
      for (const m of readFileSync(file, "utf8").matchAll(/from "(@tauri-apps\/[^"]+)"/g)) {
        modules.add(m[1]);
      }
    }
    expect(modules.size).toBeGreaterThan(0);
    const unshimmed = [...modules].filter((m) => !TAURI_SHIMS.some((s) => s.find.test(m)));
    expect(unshimmed).toEqual([]);
  });
});
