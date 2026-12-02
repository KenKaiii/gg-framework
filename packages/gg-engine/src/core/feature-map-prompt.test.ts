import { describe, expect, it } from "vitest";
import { featureMapBuildPrompt, featureMapExplainPrompt } from "./feature-map-prompt.js";
import { detectProjectRules } from "./feature-map-rules.js";

describe("featureMapBuildPrompt", () => {
  it("asks for the file early and area by area", () => {
    const p = featureMapBuildPrompt({});
    expect(p).toMatch(/write `\.gg-feature-map\.json`/);
    expect(p).toMatch(/area by area/);
    expect(p).not.toMatch(/`commands`/);
    expect(p).not.toMatch(/`logs`/);
  });

  it("asks for commands and log names only when the project's rules use them", () => {
    const rules = detectProjectRules(
      "- a typed wrapper that awaits `waitForReady()`\n- App logs are in `~/.gg/app.log`.\n",
    );
    const p = featureMapBuildPrompt({ rules, update: true });
    expect(p).toMatch(/^Update this project's feature map/);
    expect(p).toMatch(/`commands`/);
    expect(p).toMatch(/`logs`.*~\/\.gg\/app\.log/);
  });
});

describe("featureMapExplainPrompt", () => {
  it("words the request by kind of box and caps the file list", () => {
    const paths = Array.from({ length: 15 }, (_, i) => `src/f${i}.ts`);
    expect(featureMapExplainPrompt({ name: "Checkout", role: "feature", paths })).toMatch(
      /^Walk me through how Checkout works.*and 3 more/,
    );
    expect(
      featureMapExplainPrompt({ name: "App.tsx", role: "hub", paths: ["src/App.tsx"] }),
    ).toMatch(/^Explain what `src\/App\.tsx` does/);
    expect(featureMapExplainPrompt({ name: "Uncharted", role: "uncharted", paths })).toMatch(
      /aren't part of any feature/,
    );
  });
});
