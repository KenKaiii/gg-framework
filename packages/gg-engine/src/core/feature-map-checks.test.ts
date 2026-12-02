import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { FeatureMapSnapshot } from "@kenkaiiii/gg-protocol";
import {
  buildFeatureMapSnapshot,
  createDepSizer,
  emptyFeatureMapSnapshot,
} from "./feature-map-checks.js";
import { parseFeatureMapManifest, type FeatureMapManifest } from "./feature-map-manifest.js";
import { createFeatureMapScanner, type ProjectModel } from "./feature-map-scan.js";

let root: string;
beforeEach(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "gg-fm-checks-")));
  git("init", "-q");
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

async function put(rel: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await fs.writeFile(path.join(root, rel), content);
}
function git(...args: string[]): void {
  execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...args], {
    cwd: root,
  });
}
async function commit(message: string, edits: Record<string, string>): Promise<void> {
  for (const [rel, text] of Object.entries(edits)) await put(rel, text);
  git("add", ".");
  git("commit", "-qm", message);
}
function manifest(value: unknown): FeatureMapManifest {
  const result = parseFeatureMapManifest(JSON.stringify(value));
  if (!result.ok) throw new Error(result.error);
  return result.value;
}
async function model(): Promise<ProjectModel> {
  const result = await createFeatureMapScanner().scan(root);
  if (!result.ok) throw new Error(result.reason);
  return result.model;
}
async function snapshot(
  m: FeatureMapManifest,
  evidenceSince?: (id: string) => number,
): Promise<FeatureMapSnapshot> {
  return buildFeatureMapSnapshot({
    model: await model(),
    manifest: m,
    now: new Date(),
    evidenceSince,
    explain: ({ name }) => `Explain ${name}`,
    buildPrompt: "build",
  });
}
const kinds = (s: FeatureMapSnapshot, id: string): string[] =>
  s.features.find((f) => f.id === id)?.actions.map((a) => a.kind) ?? [];

const BIG = Array.from({ length: 620 }, (_, i) => `export const v${i} = ${i};`).join("\n");
const COPY = Array.from(
  { length: 16 },
  (_, i) => `  total += compute(item${i}, "a fairly long literal ${i}");`,
).join("\n");

const MAP = {
  features: [
    {
      id: "panel",
      name: "Panel",
      area: "Work",
      say: "The panel",
      files: ["src/panel/"],
      links: ["store"],
    },
    { id: "store", name: "Store", area: "Data", files: ["src/store/"] },
  ],
  hubs: ["src/App.tsx"],
};

describe("buildFeatureMapSnapshot", () => {
  it("finds the general problems in each feature, with stable ids", async () => {
    await commit("init", {
      "package.json": "{}",
      "src/App.tsx": `import "./panel/Panel";\nexport function App() { return null; }\n`,
      "src/panel/Panel.tsx": `import "./Panel.css";\nimport { keep } from "../store/store.js";\nexport function Panel() { return <div className="panel-card"><button onClick={keep}><Icon /></button></div>; }\n`,
      "src/panel/Panel.css": `:root { --space-1: 2px; }\n.panel-card { color: #fff; padding: 3px; margin: 4px; gap: 5px; }\n:root[data-theme="light"] .other { color: #000; }\n`,
      "src/panel/big.ts": `${BIG}\n// TODO: split\n`,
      "src/panel/copy-a.ts": `export function a() {\n  let total = 0;\n${COPY}\n  return total;\n}\n`,
      "src/store/store.ts": `export function keep() {}\nexport function neverUsed() {}\n`,
      "src/store/tangled.ts": `import { keep } from "./store.js";\nkeep();\nfunction route(x: number) {\n${Array.from({ length: 16 }, (_, i) => `  if (x === ${i}) return ${i};`).join("\n")}\n  return -1;\n}\nroute(1);\n`,
      "src/store/copy-b.ts": `export function b() {\n  let total = 0;\n${COPY}\n  return total;\n}\n`,
      "src/loose.ts": `export const loose = 1;\n`,
    });
    const s = await snapshot(manifest(MAP));
    expect(s.state).toBe("ready");
    expect(s.features.map((f) => [f.id, f.role])).toEqual([
      ["panel", "feature"],
      ["store", "feature"],
      ["hub:src/App.tsx", "hub"],
      ["uncharted", "uncharted"],
    ]);
    const panel = s.features[0];
    expect(panel?.files).toBe(4);
    expect(panel?.links).toEqual(["store"]);
    expect(panel?.explain).toBe("Explain Panel");
    expect(kinds(s, "panel")).toEqual(
      expect.arrayContaining(["a11y", "lightmode", "split", "copied", "offtheme", "todo"]),
    );
    expect(kinds(s, "store")).toEqual(expect.arrayContaining(["unused", "copied", "complex"]));
    const store = s.features.find((f) => f.id === "store");
    expect(store?.actions.find((a) => a.kind === "complex")).toMatchObject({
      id: "complex:src/store/tangled.ts",
      label: "Simplify route()",
      why: "16 branches in one function",
    });
    // Long but simple: too big, not too complex.
    expect(panel?.actions.map((a) => a.kind)).not.toContain("complex");
    // Worst first.
    const weights = panel?.actions.map((a) => a.weight) ?? [];
    expect([...weights].sort((a, b) => b - a)).toEqual(weights);
    expect(panel?.actions.find((a) => a.kind === "split")?.id).toBe("split:src/panel/big.ts");
    expect(s.features.find((f) => f.id === "uncharted")?.paths).toEqual(["src/loose.ts"]);

    // Measured: once the file is fixed it's gone.
    await put("src/panel/big.ts", "export const small = 1;\n");
    expect(kinds(await snapshot(manifest(MAP)), "panel")).not.toContain("split");
  });

  it("finds fragile files and hidden links from history, and drops them after an addressed action until new evidence", async () => {
    await commit("init", {
      "src/panel/p.ts": "export const p = 0;\n",
      "src/store/s.ts": "export const s = 0;\n",
    });
    for (let i = 1; i <= 7; i++)
      await commit(`fix: panel bug ${i}`, {
        "src/panel/p.ts": `export const p = ${i};\n`,
        "src/store/s.ts": `export const s = ${i};\n`,
      });
    const s = await snapshot(manifest(MAP));
    const panel = s.features.find((f) => f.id === "panel");
    expect(kinds(s, "panel")).toEqual(expect.arrayContaining(["fragile", "coupled", "untested"]));
    expect(panel?.actions.find((a) => a.kind === "fragile")?.why).toBe(
      "7 of 8 recent changes were fixes",
    );

    // Addressed just now: the old fixes no longer count.
    const later = await snapshot(manifest(MAP), (id) =>
      id.startsWith("fragile:") || id.startsWith("coupled:") ? Date.now() : 0,
    );
    expect(kinds(later, "panel")).not.toContain("fragile");
    expect(kinds(later, "panel")).not.toContain("coupled");
  });

  it("needs 8 shared commits before calling two files linked", async () => {
    await commit("init", {
      "src/panel/p.ts": "export const p = 0;\n",
      "src/store/s.ts": "export const s = 0;\n",
    });
    for (let i = 1; i <= 6; i++)
      await commit(`change ${i}`, {
        "src/panel/p.ts": `export const p = ${i};\n`,
        "src/store/s.ts": `export const s = ${i};\n`,
      });
    expect(kinds(await snapshot(manifest(MAP)), "panel")).not.toContain("coupled");
  });

  it("keeps a package's published files and a framework's route files out of dead code", async () => {
    await commit("init", {
      "package.json": JSON.stringify({
        exports: { ".": "./dist/api.js", "./ui/*": "./dist/ui/*.js" },
      }),
      "src/api.ts": "export function publicApi() {}\n",
      "src/ui/button.ts": "export function Button() {}\n",
      "app/settings/page.tsx": "export function generateMetadata() {}\n",
      "src/private.ts": "export function forgotten() {}\n",
    });
    const s = await snapshot(
      manifest({ features: [{ id: "all", name: "All", files: ["src/", "app/"] }] }),
    );
    const unused = s.features[0]?.actions.find((a) => a.kind === "unused");
    expect(unused?.why).toBe("forgotten");
  });

  it("sizes a dependency by the code it loads, not its folder", async () => {
    const dep = path.join(root, "node_modules", "big");
    await fs.mkdir(path.join(dep, "lib"), { recursive: true });
    await fs.writeFile(path.join(dep, "package.json"), JSON.stringify({ main: "./lib/index.js" }));
    await fs.writeFile(
      path.join(dep, "lib/index.js"),
      `import "./part.js";\nconst lazy = () => import("./lazy.js");\n`,
    );
    await fs.writeFile(path.join(dep, "lib/part.js"), "x".repeat(1000));
    await fs.writeFile(path.join(dep, "lib/lazy.js"), "y".repeat(5000));
    await fs.writeFile(path.join(dep, "lib/index.d.ts"), "z".repeat(9000));
    await fs.writeFile(path.join(dep, "lib/index.js.map"), "z".repeat(9000));
    const loaded = await createDepSizer()(root, "|big");
    expect(loaded).toBe(
      Buffer.byteLength(`import "./part.js";\nconst lazy = () => import("./lazy.js");\n`) + 1000,
    );
  });

  it("lets a timer pause through an imported visibility hook", async () => {
    const timer = (from: string) =>
      `import { useMotionLevel } from "${from}";\nexport function Clock() { const m = useMotionLevel(); setInterval(tick, 1000); return <span>{m}</span>; }\n`;
    await commit("init", {
      "src/panel/motion.ts": `export function useMotionLevel() { document.addEventListener("visibilitychange", check); }\n`,
      "src/panel/Clock.tsx": timer("./motion"),
      "src/store/motion.ts": `export function useMotionLevel() { return "full"; }\n`,
      "src/store/Clock.tsx": timer("./motion"),
    });
    const s = await snapshot(manifest(MAP));
    expect(kinds(s, "panel")).not.toContain("atrest");
    expect(kinds(s, "store")).toContain("atrest");
  });

  it("has an empty snapshot for a project with no map", () => {
    const s = emptyFeatureMapSnapshot("unavailable", new Date(0), "build", "Not a repo");
    expect(s).toMatchObject({ state: "unavailable", reason: "Not a repo", features: [] });
  });
});
