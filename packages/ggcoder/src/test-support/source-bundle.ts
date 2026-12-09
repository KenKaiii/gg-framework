import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, type Plugin } from "esbuild";

/**
 * Keep `import.meta.url` pointing at each ORIGINAL source file inside the
 * bundle. Several modules locate files relative to themselves (bundled skills,
 * LSP binaries, MCP launchers); without this they would resolve relative to the
 * bundle's temp directory and quietly change what the fixture sees.
 */
const preserveModuleUrls: Plugin = {
  name: "preserve-module-urls",
  setup(pluginBuild) {
    pluginBuild.onLoad({ filter: /[\\/]src[\\/].*\.(ts|mjs)$/ }, async (args) => {
      const source = await fs.readFile(args.path, "utf8");
      return {
        contents: source.replaceAll(
          "import.meta.url",
          JSON.stringify(pathToFileURL(args.path).href),
        ),
        loader: args.path.endsWith(".ts") ? "ts" : "js",
        resolveDir: path.dirname(args.path),
      };
    });
  },
};

const SKIP_RESOLVE = Symbol("skip");

/**
 * Bundle the workspace packages from their src/ (no build needed) and keep
 * every other package external, imported by its resolved path: the bundle can't
 * see each workspace package's own node_modules.
 */
const externalThirdParty: Plugin = {
  name: "external-third-party",
  setup(pluginBuild) {
    pluginBuild.onResolve({ filter: /^[^./]/ }, async (args) => {
      // A Windows absolute path ("D:\\...") also starts with a letter; it is never a package.
      if (args.kind === "entry-point" || path.isAbsolute(args.path)) return undefined;
      if (args.pluginData === SKIP_RESOLVE || /^@kenkaiiii\/gg-/.test(args.path)) return undefined;
      const resolved = await pluginBuild.resolve(args.path, {
        kind: args.kind,
        importer: args.importer,
        resolveDir: args.resolveDir,
        pluginData: SKIP_RESOLVE,
      });
      if (resolved.errors.length > 0 || resolved.external)
        return { path: args.path, external: true };
      const target =
        args.kind === "require-call" ? resolved.path : pathToFileURL(resolved.path).href;
      return { path: target, external: true };
    });
  },
};

/** ggcoder's root: bundles go in its node_modules/.cache. */
const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/**
 * Bundle `entry` and the workspace packages it imports from their src/, so a
 * child process runs today's source with no build. Returns the bundle's path;
 * remove `path.dirname(result)` when done.
 */
export async function bundleFromSource(entry: string): Promise<string> {
  const cacheDir = path.join(PACKAGE_ROOT, "node_modules", ".cache");
  await fs.mkdir(cacheDir, { recursive: true });
  const dir = await fs.mkdtemp(path.join(cacheDir, `${path.parse(entry).name}-`));
  const outfile = path.join(dir, `${path.parse(entry).name}.mjs`);
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    conditions: ["@kenkaiiii/source"],
    plugins: [externalThirdParty, preserveModuleUrls],
    logLevel: "error",
  });
  return outfile;
}
