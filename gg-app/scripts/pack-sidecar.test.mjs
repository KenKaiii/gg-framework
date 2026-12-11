// The packed sidecar's keys decide when the app re-extracts thousands of files
// on a user's PC, so they must follow the contents, not the tar bytes.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { APP_ENTRIES, contentKey, packSidecar } from "./pack-sidecar.mjs";

const tempDirs = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), "pack-sidecar-test-"));
  tempDirs.push(dir);
  return dir;
}

function write(root, rel, text) {
  const path = join(root, ...rel.split("/"));
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
}

function fakeSidecar() {
  const root = tempDir();
  write(root, "app-sidecar.mjs", "console.log('hi')");
  write(root, "skills/a/SKILL.md", "skill");
  write(root, "motion/plugin.json", "{}");
  write(root, "live-preview/page.js", "page");
  write(root, "node_modules/dep/index.js", "dep");
  write(root, "node_modules/dep/package.json", "{}");
  return root;
}

describe("contentKey", () => {
  it("is the same for the same files, however they were written", () => {
    const a = fakeSidecar();
    const b = fakeSidecar();
    expect(contentKey(a, ["node_modules"])).toBe(contentKey(b, ["node_modules"]));
    expect(contentKey(a, APP_ENTRIES)).toBe(contentKey(b, APP_ENTRIES));
    expect(contentKey(a, APP_ENTRIES)).toMatch(/^[0-9a-f]{16}$/);
  });

  it("changes when a file's bytes, name or presence change", () => {
    const root = fakeSidecar();
    const keys = new Set([contentKey(root, ["node_modules"])]);
    write(root, "node_modules/dep/index.js", "dep2");
    keys.add(contentKey(root, ["node_modules"]));
    write(root, "node_modules/dep/extra.js", "");
    keys.add(contentKey(root, ["node_modules"]));
    rmSync(join(root, "node_modules", "dep", "extra.js"));
    write(root, "node_modules/dep/other.js", "");
    keys.add(contentKey(root, ["node_modules"]));
    expect(keys.size).toBe(4);
  });

  it("keeps the deps key when only the app changes", () => {
    const root = fakeSidecar();
    const deps = contentKey(root, ["node_modules"]);
    const app = contentKey(root, APP_ENTRIES);
    write(root, "app-sidecar.mjs", "console.log('new')");
    expect(contentKey(root, ["node_modules"])).toBe(deps);
    expect(contentKey(root, APP_ENTRIES)).not.toBe(app);
  });
});

describe("packSidecar", () => {
  it("writes two tars and a manifest whose keys match the contents", () => {
    const root = fakeSidecar();
    const out = join(tempDir(), "packed");
    const manifest = packSidecar(root, out);
    expect(JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"))).toEqual(manifest);
    expect(manifest.deps).toEqual({ file: "deps.tar", key: contentKey(root, ["node_modules"]) });

    const listed = execFileSync("tar", ["-tf", manifest.app.file], {
      cwd: out,
      encoding: "utf8",
    });
    expect(listed).toContain("app-sidecar.mjs");
    expect(listed).toContain("skills/a/SKILL.md");
    expect(listed).not.toContain("node_modules");
  });

  it("refuses an incomplete bundle", () => {
    const root = fakeSidecar();
    rmSync(join(root, "motion"), { recursive: true });
    expect(() => packSidecar(root, join(tempDir(), "packed"))).toThrow("missing motion");
  });
});
