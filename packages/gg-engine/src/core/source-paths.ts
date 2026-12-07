// Path classification shared by the Feature map's scan and checks.

// prettier-ignore
const GENERATED_DIRS = new Set([
  ".next", ".nuxt", ".venv", "Pods", "__fixtures__", "__generated__", "__snapshots__", "build",
  "coverage", "dist", "fixtures", "generated", "node_modules", "out", "target", "testdata",
  "third-party", "third_party", "vendor", "venv",
]);
const GENERATED_NAME =
  /\.min\.[a-z]+$|\.bundle\.js$|\.generated\.|\.d\.[cm]?ts$|\.pb\.go$|_pb2\.py$|\.g\.dart$|\.freezed\.dart$/;
const TEST_DIR = /(?:^|\/)(?:__tests__|tests?|spec|e2e|cypress|playwright)\//;
// Script-style suites: `scripts/check-auth.mjs`, `tools/smoke.ts`, run from a
// package script or CI rather than a test runner.
const CHECK_SCRIPT =
  /(?:^|\/)(?:scripts|tools)\/(?:.+\/)?(?:check|smoke|e2e|verify)(?:[-_.][^/]*)?$/;
const TEST_NAME =
  /\.(?:test|spec)\.[^.]+$|^test_.+\.py$|_test\.(?:go|py|rb|exs?)$|Tests?\.(?:java|kt|cs|swift)$/;

function basename(rel: string): string {
  return rel.slice(rel.lastIndexOf("/") + 1);
}
export function isGeneratedPath(rel: string): boolean {
  const parts = rel.split("/");
  parts.pop();
  return parts.some((part) => GENERATED_DIRS.has(part)) || GENERATED_NAME.test(basename(rel));
}
export function isTestPath(rel: string): boolean {
  return TEST_DIR.test(rel) || TEST_NAME.test(basename(rel)) || CHECK_SCRIPT.test(rel);
}
