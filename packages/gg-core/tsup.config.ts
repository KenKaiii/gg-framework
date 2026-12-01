import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/model-registry.ts", "src/paths.ts"],
  format: ["esm", "cjs"],
  // tsup's declaration build sets `baseUrl`, which TypeScript 6 deprecates.
  // Silence that for the dts step only, not the whole repo.
  // It also resolves other workspace packages through their dist, not their src.
  dts: { compilerOptions: { ignoreDeprecations: "6.0", customConditions: [] } },
  clean: true,
  sourcemap: true,
});
