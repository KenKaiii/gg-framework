import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  cleanRepoPath,
  FEATURE_MAP_FILE,
  MAX_FEATURES,
  parseFeatureMapManifest,
  readFeatureMapManifest,
} from "./feature-map-manifest.js";

describe("parseFeatureMapManifest", () => {
  it("keeps valid features and drops bad entries instead of failing", () => {
    const result = parseFeatureMapManifest(
      JSON.stringify({
        features: [
          {
            id: "Sessions",
            name: "Sessions",
            area: "Work",
            say: "The sidebar",
            files: ["src/a.ts", "src/dir/"],
            links: ["plan", "ghost", "sessions"],
          },
          {
            id: "plan",
            name: "Plan mode",
            files: ["../escape.ts", "/abs.ts", "C:\\x.ts", "./src\\b.ts"],
          },
          { id: "plan", name: "Duplicate" },
          { id: "bad id!", name: "Nope" },
          { id: "uncharted", name: "Reserved" },
          { id: "nameless" },
          "not an object",
        ],
        hubs: ["src/App.tsx", "src/dir/", "../x"],
        ignore: ["mockups/", "/etc"],
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.features.map((f) => f.id)).toEqual(["sessions", "plan"]);
    expect(result.value.features[0]?.files).toEqual(["src/a.ts", "src/dir/"]);
    expect(result.value.features[0]?.links).toEqual(["plan"]);
    expect(result.value.features[1]?.files).toEqual(["src/b.ts"]);
    expect(result.value.features[1]?.area).toBe("Features");
    expect(result.value.hubs).toEqual(["src/App.tsx"]);
    expect(result.value.ignore).toEqual(["mockups/"]);
  });

  it("reports broken JSON (the agent may be mid-write)", () => {
    expect(parseFeatureMapManifest('{"features": [').ok).toBe(false);
    expect(parseFeatureMapManifest("[]").ok).toBe(false);
  });

  it("bounds the feature count", () => {
    const features = Array.from({ length: MAX_FEATURES + 5 }, (_, i) => ({
      id: `f${i}`,
      name: `F${i}`,
    }));
    const result = parseFeatureMapManifest(JSON.stringify({ features }));
    expect(result.ok && result.value.features.length).toBe(MAX_FEATURES);
  });
});

describe("cleanRepoPath", () => {
  it("normalizes to repo-relative POSIX paths", () => {
    expect(cleanRepoPath("a/./b/../c.ts")).toBe("a/c.ts");
    expect(cleanRepoPath("a\\b\\")).toBe("a/b/");
    expect(cleanRepoPath("..")).toBeNull();
    expect(cleanRepoPath("")).toBeNull();
    expect(cleanRepoPath(3)).toBeNull();
  });
});

describe("readFeatureMapManifest", () => {
  let root: string;
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "gg-fm-manifest-"));
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("is null without a file and parses one that exists", async () => {
    expect(await readFeatureMapManifest(root)).toBeNull();
    await fs.writeFile(
      path.join(root, FEATURE_MAP_FILE),
      JSON.stringify({ features: [{ id: "a", name: "A" }] }),
    );
    const result = await readFeatureMapManifest(root);
    expect(result?.ok && result.value.features[0]?.name).toBe("A");
  });
});
