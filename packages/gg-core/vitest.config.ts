import { defineConfig } from "vitest/config";

// Workspace packages resolve to their src/, so tests need no build. Vite's
// default conditions are listed too because setting the option replaces them.
const conditions = ["@kenkaiiii/source", "module", "node", "development|production"];

export default defineConfig({
  resolve: { conditions },
  ssr: { resolve: { conditions } },
  test: {
    globals: true,
  },
});
