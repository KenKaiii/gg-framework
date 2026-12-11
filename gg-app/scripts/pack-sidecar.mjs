// Pack the bundled sidecar (src-tauri/sidecar) into two tars for Windows
// installers. An unsigned NSIS install writing ~8,700 loose files is scanned
// file by file by antivirus and can freeze the PC; three files are not. The app
// unpacks them on first launch (src-tauri/src/sidecar_runtime.rs).
//
//   deps.tar  node_modules (rarely changes, so it is re-extracted rarely)
//   app.tar   app-sidecar.mjs, skills/, motion/, live-preview/
//   manifest.json  { deps: { file, key }, app: { file, key } }
//
// Each key hashes the files themselves, never the tar bytes, so it only
// changes when the contents do.
//
// Usage: node gg-app/scripts/pack-sidecar.mjs [sidecarDir] [outDir]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const DEFAULT_SIDECAR = join(here, "..", "src-tauri", "sidecar");
const DEFAULT_OUT = join(here, "..", "src-tauri", "sidecar-packed");

export const DEPS_ENTRIES = ["node_modules"];
export const APP_ENTRIES = ["app-sidecar.mjs", "skills", "motion", "live-preview"];

/** Every file under `root`/`entries`, as sorted POSIX paths relative to `root`. */
function listFiles(root, entries) {
  const files = [];
  const visit = (rel) => {
    const abs = join(root, ...rel.split("/"));
    const stat = lstatSync(abs);
    if (stat.isDirectory()) {
      for (const child of readdirSync(abs)) visit(`${rel}/${child}`);
    } else if (stat.isFile()) {
      files.push(rel);
    }
  };
  for (const entry of entries) visit(entry);
  return files.sort();
}

/** First 16 hex chars of a sha256 over the sorted (relative path, bytes) pairs. */
export function contentKey(root, entries = readdirSync(root)) {
  const hash = createHash("sha256");
  for (const rel of listFiles(root, entries)) {
    const bytes = readFileSync(join(root, ...rel.split("/")));
    hash.update(`${rel}\0${bytes.length}\0`);
    hash.update(bytes);
  }
  return hash.digest("hex").slice(0, 16);
}

// Git for Windows' GNU tar reads `C:\...` as a remote host; Windows' own bsdtar doesn't.
function tarBinary() {
  if (process.platform !== "win32") return "tar";
  const system = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
  return existsSync(system) ? system : "tar";
}

function makeTar(root, entries, outFile) {
  execFileSync(tarBinary(), ["-cf", outFile, ...entries], {
    cwd: root,
    stdio: ["ignore", "ignore", "inherit"],
    // Keeps macOS bsdtar from adding `._*` metadata files during local checks.
    env: { ...process.env, COPYFILE_DISABLE: "1" },
  });
}

export function packSidecar(sidecarDir = DEFAULT_SIDECAR, outDir = DEFAULT_OUT) {
  for (const entry of [...DEPS_ENTRIES, ...APP_ENTRIES]) {
    if (!existsSync(join(sidecarDir, entry))) {
      throw new Error(`sidecar bundle missing ${entry}: ${sidecarDir} (run bundle:sidecar first)`);
    }
  }
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const manifest = {
    deps: { file: "deps.tar", key: contentKey(sidecarDir, DEPS_ENTRIES) },
    app: { file: "app.tar", key: contentKey(sidecarDir, APP_ENTRIES) },
  };
  makeTar(sidecarDir, DEPS_ENTRIES, join(outDir, manifest.deps.file));
  makeTar(sidecarDir, APP_ENTRIES, join(outDir, manifest.app.file));
  writeFileSync(join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`packed sidecar → ${outDir} (deps ${manifest.deps.key}, app ${manifest.app.key})`);
  return manifest;
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (invokedPath === import.meta.url) {
  try {
    packSidecar(
      process.argv[2] ? resolve(process.argv[2]) : undefined,
      process.argv[3] ? resolve(process.argv[3]) : undefined,
    );
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
}
