// The project's pages, for the app's preview strip: read from the file-based
// routes of its web framework (or plain .html files), never by crawling the app.
// Dynamic routes are skipped: they have no one address to show.
import type { Dirent } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

export interface ProjectPage {
  /** The page's path on the dev server, e.g. `/checkout/payment`. */
  route: string;
  /** A short name for the thumbnail, e.g. `Payment`. */
  name: string;
  /** What it sits with: the framework's route group, else the first path segment ("" for `/`). */
  group: string;
  /** The file that renders it, relative to the project, with `/` separators. */
  file: string;
}

export type MobileFramework = "Expo" | "React Native" | "Flutter" | "iOS" | "Android";

/**
 * How the project shows its UI, so the app can say how GG will start it: a web
 * dev server, plain pages GG can serve, a desktop app whose windows are web
 * pages (Electron, Electrobun, Tauri...), a phone app shown from its simulator
 * or emulator, a native desktop app with its own window, or a command-line app.
 */
export type PreviewStack =
  | { kind: "web" }
  | { kind: "site" }
  | { kind: "desktop"; shell: string }
  | {
      kind: "mobile";
      framework: MobileFramework;
      /** Which simulators can show here; added by the pages route. */
      tools?: { ios: boolean; android: boolean; idb: boolean };
    }
  | { kind: "native"; toolkit: string }
  | { kind: "cli"; language: string };

export interface ProjectPages {
  pages: ProjectPage[];
  stack: PreviewStack;
  /** False when the project has no dev script and no web entry point: nothing to preview. */
  hasWebApp: boolean;
  /** How the project's dev server is started, e.g. `pnpm dev`; null when there's no script. */
  devCommand: string | null;
  /** Where the web app lives, relative to the project ("" for the project itself). */
  appDir: string;
}

export const MAX_PAGES = 40;
/** Folders tried as a plain site's served root, so a deep tree can't flood its server. */
export const MAX_ROOT_PROBES = 12;
/** Pages asked for per candidate folder: any folder has an index.html, so one isn't proof. */
const SAMPLES_PER_ROOT = 3;

/** Whether the running dev server serves this path (2xx). */
export type PathAnswers = (urlPath: string) => Promise<boolean>;
const MAX_DEPTH = 8;
// Walking stops here, so a huge folder can't stall the panel.
const MAX_ENTRIES = 4000;
const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage",
  "vendor",
  "target",
  ".git",
  ".next",
  ".nuxt",
  ".output",
  ".svelte-kit",
  ".astro",
  ".vercel",
]);

type Framework = "next" | "sveltekit" | "astro" | "nuxt" | "remix" | "html";

// A plain site's harness, test and sample pages aren't its pages.
const NOT_PAGES = new Set([
  "dev",
  "test",
  "tests",
  "__tests__",
  "e2e",
  "fixtures",
  "__fixtures__",
  "examples",
  "mockups",
  "docs",
  "storybook-static",
]);

const WEB_DEPS: ReadonlyArray<[string, Framework | null]> = [
  ["next", "next"],
  ["@sveltejs/kit", "sveltekit"],
  ["astro", "astro"],
  ["nuxt", "nuxt"],
  ["@remix-run/dev", "remix"],
  ["@remix-run/react", "remix"],
  ["@react-router/dev", "remix"],
  ["vite", null],
  ["react-router-dom", null],
  ["react-router", null],
  ["vue-router", null],
  ["@tanstack/react-router", null],
  ["wouter", null],
  ["react-scripts", null],
  ["@angular/core", null],
  ["vue", null],
  ["svelte", null],
  ["solid-js", null],
  ["preact", null],
  ["parcel", null],
  ["@11ty/eleventy", null],
  ["gatsby", null],
];

interface PackageJson {
  name?: string;
  bin?: string | Record<string, string>;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

async function readPackage(dir: string): Promise<PackageJson | null> {
  try {
    return JSON.parse(await fs.readFile(path.join(dir, "package.json"), "utf8")) as PackageJson;
  } catch {
    return null;
  }
}

const exists = (p: string): Promise<boolean> =>
  fs.access(p).then(
    () => true,
    () => false,
  );

async function isDir(p: string): Promise<boolean> {
  try {
    return (await fs.stat(p)).isDirectory();
  } catch {
    return false;
  }
}

// Desktop shells whose windows are web pages, by package and by config file.
const SHELL_DEPS: readonly (readonly [string, string])[] = [
  ["electrobun", "Electrobun"],
  ["electron", "Electron"],
  ["@tauri-apps/cli", "Tauri"],
  ["@tauri-apps/api", "Tauri"],
  ["@neutralinojs/lib", "Neutralino"],
  ["@wailsio/runtime", "Wails"],
];
const SHELL_FILES: readonly (readonly [string, string])[] = [
  ["electrobun.config.ts", "Electrobun"],
  ["electrobun.config.js", "Electrobun"],
  ["src-tauri/tauri.conf.json", "Tauri"],
  ["src-tauri/tauri.conf.json5", "Tauri"],
  ["src-tauri/Tauri.toml", "Tauri"],
  ["wails.json", "Wails"],
  ["neutralino.config.json", "Neutralino"],
  ["forge.config.js", "Electron"],
  ["forge.config.ts", "Electron"],
  ["electron-builder.yml", "Electron"],
  ["electron-builder.json", "Electron"],
];
// Folders searched for a desktop shell, so a huge project can't stall the panel.
const MAX_SHELL_DIRS = 200;

/** The desktop shell the project (or a folder up to two down) is built with, if any. */
async function desktopShell(cwd: string, pkg: PackageJson | null): Promise<string | null> {
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  for (const [name, shell] of SHELL_DEPS) if (name in deps) return shell;
  const dirs = [""];
  const subdirs = async (dir: string): Promise<string[]> =>
    (await fs.readdir(path.join(cwd, dir), { withFileTypes: true }).catch(() => []))
      .filter((e) => e.isDirectory() && !SKIP_DIRS.has(e.name) && !e.name.startsWith("."))
      .map((e) => (dir ? `${dir}/${e.name}` : e.name))
      .sort();
  for (const top of await subdirs("")) {
    dirs.push(top);
    dirs.push(...(await subdirs(top)));
    if (dirs.length >= MAX_SHELL_DIRS) break;
  }
  for (const dir of dirs.slice(0, MAX_SHELL_DIRS)) {
    for (const [file, shell] of SHELL_FILES) {
      if (await exists(path.join(cwd, dir, file))) return shell;
    }
    if (dir) {
      const sub = await readPackage(path.join(cwd, dir));
      const subDeps = { ...sub?.dependencies, ...sub?.devDependencies };
      for (const [name, shell] of SHELL_DEPS) if (name in subDeps) return shell;
    }
  }
  return null;
}

const readText = (p: string): Promise<string | null> => fs.readFile(p, "utf8").catch(() => null);

// Native desktop toolkits and command-line libraries, by what the project depends on.
const RUST_GUI = [
  "eframe",
  "egui",
  "iced",
  "slint",
  "gtk4",
  "gtk",
  "druid",
  "fltk",
  "bevy",
  "winit",
];
const RUST_WEB = ["axum", "actix-web", "rocket", "warp", "poem", "tide", "leptos", "yew", "dioxus"];
const PY_GUI = [
  "pyqt5",
  "pyqt6",
  "pyside2",
  "pyside6",
  "kivy",
  "wxpython",
  "customtkinter",
  "flet",
];
const PY_WEB = ["flask", "django", "fastapi", "streamlit", "gradio", "starlette", "aiohttp"];
// Folders searched for a phone or native project, so a huge project can't stall the panel.
const MAX_APP_DIRS = 40;

/** A dependency named in a manifest's text (Cargo.toml, pyproject, requirements). */
const mentions = (text: string, name: string): boolean =>
  new RegExp(
    `(^|[\\s"'\\[,])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*(=|[<>=~!]|\\[|$|,|")`,
    "im",
  ).test(text);

async function xcodeTargets(dir: string): Promise<{ ios: boolean; mac: boolean }> {
  const out = { ios: false, mac: false };
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [] as Dirent[]);
  for (const e of entries) {
    if (!e.name.endsWith(".xcodeproj")) continue;
    const pbx = (await readText(path.join(dir, e.name, "project.pbxproj"))) ?? "";
    if (/SDKROOT = iphoneos/.test(pbx)) out.ios = true;
    if (/SDKROOT = macosx/.test(pbx)) out.mac = true;
  }
  return out;
}

async function swiftImports(dir: string, names: readonly string[]): Promise<boolean> {
  const files = await walk(dir, (r) => r.endsWith(".swift")).catch(() => [] as string[]);
  for (const rel of files.slice(0, 60)) {
    const text = (await readText(path.join(dir, rel))) ?? "";
    if (names.some((n) => new RegExp(`^\\s*import\\s+${n}\\b`, "m").test(text))) return true;
  }
  return false;
}

/**
 * A phone app, native desktop app or command-line app in the project (or a
 * folder one down), or null for none of those.
 */
async function appStack(
  cwd: string,
  pkg: PackageJson | null,
): Promise<Exclude<PreviewStack, { kind: "web" | "site" | "desktop" }> | null> {
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  if ("expo" in deps) return { kind: "mobile", framework: "Expo" };
  if ("react-native" in deps) return { kind: "mobile", framework: "React Native" };
  const subdirs = (await fs.readdir(cwd, { withFileTypes: true }).catch(() => [] as Dirent[]))
    .filter((e) => e.isDirectory() && !SKIP_DIRS.has(e.name) && !e.name.startsWith("."))
    .map((e) => e.name)
    .sort()
    .slice(0, MAX_APP_DIRS);
  const dirs = ["", ...subdirs];
  const at = (dir: string, file: string) => path.join(cwd, dir, file);

  if (/^flutter\s*:/m.test((await readText(at("", "pubspec.yaml"))) ?? ""))
    return { kind: "mobile", framework: "Flutter" };
  let mac = false;
  for (const dir of dirs) {
    const xcode = await xcodeTargets(path.join(cwd, dir));
    if (xcode.ios) return { kind: "mobile", framework: "iOS" };
    mac ||= xcode.mac;
  }
  for (const gradle of [
    "app/build.gradle",
    "app/build.gradle.kts",
    "build.gradle",
    "build.gradle.kts",
  ]) {
    if (/com\.android\.application/.test((await readText(at("", gradle))) ?? ""))
      return { kind: "mobile", framework: "Android" };
  }
  const swiftPkg = await readText(at("", "Package.swift"));
  if (swiftPkg !== null) {
    if (/\.iOS\(/.test(swiftPkg) && !/\.macOS\(/.test(swiftPkg))
      return { kind: "mobile", framework: "iOS" };
    if (await swiftImports(at("", "Sources"), ["SwiftUI", "AppKit"]))
      return { kind: "native", toolkit: "SwiftUI" };
    if (/executableTarget/.test(swiftPkg)) return { kind: "cli", language: "Swift" };
  }
  if (mac) return { kind: "native", toolkit: "macOS" };

  for (const file of ["CMakeLists.txt", "meson.build"]) {
    const text = (await readText(at("", file))) ?? "";
    if (/Qt[56]?\b/.test(text) && /find_package|dependency\(/.test(text))
      return { kind: "native", toolkit: "Qt" };
    if (/gtk[34]?\b|gtk4|gtkmm/i.test(text)) return { kind: "native", toolkit: "GTK" };
  }
  const rootFiles = await fs.readdir(cwd).catch(() => [] as string[]);
  if (rootFiles.some((f) => f.endsWith(".pro"))) return { kind: "native", toolkit: "Qt" };
  for (const f of rootFiles.filter((n) => n.endsWith(".csproj"))) {
    const text = (await readText(at("", f))) ?? "";
    if (/UseWPF|UseWindowsForms|Avalonia|Microsoft\.Maui/i.test(text))
      return { kind: "native", toolkit: ".NET" };
  }

  const cargo = await readText(at("", "Cargo.toml"));
  if (cargo !== null) {
    const gui = RUST_GUI.find((n) => mentions(cargo, n));
    if (gui) return { kind: "native", toolkit: `Rust (${gui})` };
    const web = RUST_WEB.some((n) => mentions(cargo, n));
    if (!web && (/\[\[bin\]\]/.test(cargo) || (await exists(at("", "src/main.rs")))))
      return { kind: "cli", language: "Rust" };
  }
  const py = [
    (await readText(at("", "pyproject.toml"))) ?? "",
    (await readText(at("", "requirements.txt"))) ?? "",
  ].join("\n");
  if (py.trim()) {
    const lower = py.toLowerCase();
    if (PY_GUI.some((n) => mentions(lower, n))) return { kind: "native", toolkit: "Python" };
    if (
      !PY_WEB.some((n) => mentions(lower, n)) &&
      /\[project\.scripts\]|\[tool\.poetry\.scripts\]/.test(py)
    )
      return { kind: "cli", language: "Python" };
  }
  const gomod = await readText(at("", "go.mod"));
  if (gomod !== null) {
    if (/fyne\.io\/fyne|gioui\.org/.test(gomod)) return { kind: "native", toolkit: "Go" };
    if (/spf13\/cobra|urfave\/cli|charmbracelet\/|alecthomas\/kong/.test(gomod))
      return { kind: "cli", language: "Go" };
  }
  if (pkg?.bin) return { kind: "cli", language: "Node" };
  return null;
}

/** The web framework a package uses: a file-routed one, `null` for another web stack, undefined for none. */
function frameworkOf(pkg: PackageJson | null): Framework | null | undefined {
  if (!pkg) return undefined;
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  let web: Framework | null | undefined;
  for (const [name, fw] of WEB_DEPS) {
    if (!(name in deps)) continue;
    if (fw) return fw;
    web = null;
  }
  return web;
}

const DEV_SCRIPTS = ["dev", "start", "serve"] as const;

async function devCommandFor(
  cwd: string,
  appDir: string,
  pkg: PackageJson | null,
): Promise<string | null> {
  const script = DEV_SCRIPTS.find((s) => typeof pkg?.scripts?.[s] === "string");
  if (!script) return null;
  const roots = appDir ? [path.join(cwd, appDir), cwd] : [cwd];
  let pm = "npm";
  for (const root of roots) {
    if (await exists(path.join(root, "pnpm-lock.yaml"))) pm = "pnpm";
    else if (await exists(path.join(root, "yarn.lock"))) pm = "yarn";
    else if (
      (await exists(path.join(root, "bun.lockb"))) ||
      (await exists(path.join(root, "bun.lock")))
    )
      pm = "bun";
    else continue;
    break;
  }
  if (pm === "npm") return script === "start" ? "npm start" : `npm run ${script}`;
  return pm === "bun" ? `bun run ${script}` : `${pm} ${script}`;
}

/** Files under `root`, as `/`-separated paths relative to it. */
async function walk(root: string, keep: (rel: string) => boolean): Promise<string[]> {
  const out: string[] = [];
  let seen = 0;
  const visit = async (dir: string, rel: string, depth: number): Promise<void> => {
    if (depth > MAX_DEPTH || seen > MAX_ENTRIES) return;
    let entries: Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      if (++seen > MAX_ENTRIES) return;
      const childRel = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name) || e.name.startsWith(".")) continue;
        await visit(path.join(dir, e.name), childRel, depth + 1);
      } else if (e.isFile() && keep(childRel)) out.push(childRel);
    }
  };
  await visit(root, "", 0);
  return out;
}

const DYNAMIC = /[[\]$]|^:|\*/;
const titleCase = (s: string): string => {
  const words = s.replace(/[-_.]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : s;
};

interface Found {
  segments: string[];
  file: string;
  /** A route group folder it sat in, e.g. `(shop)`. */
  group?: string;
}

/** Folders as route segments: `(group)` and `@slot` add no path, private `_x` folders hide the page. */
function folderRoute(dirs: string[]): { segments: string[]; group?: string } | null {
  const segments: string[] = [];
  let group: string | undefined;
  for (const d of dirs) {
    if (/^\(.+\)$/.test(d)) {
      group ??= d.slice(1, -1);
      continue;
    }
    if (d.startsWith("@") || d.startsWith("_")) return null;
    segments.push(d);
  }
  return { segments, ...(group ? { group } : {}) };
}

function nextApp(files: string[], base: string): Found[] {
  return files.flatMap((rel) => {
    const parts = rel.split("/");
    if (!/^page\.(tsx|ts|jsx|js|mdx|md)$/.test(parts[parts.length - 1])) return [];
    const r = folderRoute(parts.slice(0, -1));
    return r ? [{ ...r, file: `${base}/${rel}` }] : [];
  });
}

/** Next pages/, Astro src/pages and Nuxt pages/: the file is the route, `index` is its folder. */
function fileRouted(files: string[], base: string, exts: RegExp, skipApi: boolean): Found[] {
  return files.flatMap((rel) => {
    const parts = rel.split("/");
    if (skipApi && parts[0] === "api") return [];
    const leaf = parts[parts.length - 1];
    const m = exts.exec(leaf);
    if (!m) return [];
    const stem = leaf.slice(0, m.index);
    if (parts.some((p) => p.startsWith("_")) || stem.startsWith("_")) return [];
    const segments = [...parts.slice(0, -1), ...(stem === "index" ? [] : [stem])];
    return [{ segments, file: `${base}/${rel}` }];
  });
}

function svelteKit(files: string[], base: string): Found[] {
  return files.flatMap((rel) => {
    const parts = rel.split("/");
    if (!/^\+page\.(svelte|md|svx)$/.test(parts[parts.length - 1])) return [];
    const r = folderRoute(parts.slice(0, -1));
    return r ? [{ ...r, file: `${base}/${rel}` }] : [];
  });
}

/** Remix and React Router flat routes: `blog.posts.tsx`, `_index.tsx`, `about/route.tsx`. */
function remix(files: string[], base: string): Found[] {
  return files.flatMap((rel) => {
    const parts = rel.split("/");
    let name: string;
    if (parts.length === 1) {
      const m = /\.(tsx|ts|jsx|js|mdx|md)$/.exec(parts[0]);
      if (!m) return [];
      name = parts[0].slice(0, m.index);
    } else if (parts.length === 2 && /^route\.(tsx|ts|jsx|js|mdx|md)$/.test(parts[1])) {
      name = parts[0];
    } else return [];
    if (/\.(server|client)$/.test(name)) return [];
    const segments: string[] = [];
    let group: string | undefined;
    for (const seg of name.split(".")) {
      if (seg === "_index" || seg === "index") continue;
      // `_auth` is a pathless layout: it groups, it adds no path.
      if (seg.startsWith("_")) {
        group ??= seg.slice(1);
        continue;
      }
      if (/^\(.+\)$/.test(seg)) return [];
      segments.push(seg.endsWith("_") ? seg.slice(0, -1) : seg);
    }
    return [{ segments, file: `${base}/${rel}`, ...(group ? { group } : {}) }];
  });
}

function htmlPages(files: string[], base: string): Found[] {
  return files.flatMap((rel) => {
    if (!rel.endsWith(".html")) return [];
    const parts = rel.split("/");
    if (parts[0] === "public" || parts[0] === "static") parts.shift();
    const stem = parts[parts.length - 1].slice(0, -".html".length);
    const segments = [...parts.slice(0, -1), ...(stem === "index" ? [] : [`${stem}.html`])];
    return [{ segments, file: base ? `${base}/${rel}` : rel }];
  });
}

const SOURCE = /\.(tsx|ts|jsx|js|mjs|vue|svelte)$/;
const NOT_SOURCE =
  /(^|\/)(__tests__|__mocks__|tests?|e2e|stories)(\/|$)|\.(test|spec|stories|d)\.[a-z]+$/;
const ROUTER_LIB =
  /react-router|vue-router|@tanstack\/(react-|solid-)?router|wouter|@solidjs\/router|svelte-spa-router|preact-iso|preact-router/;
// Enough source to find a router's table without reading a whole monorepo.
const MAX_SOURCE_FILES = 600;
const MAX_SOURCE_BYTES = 256 * 1024;
const RESOLVE_EXTS = [".tsx", ".ts", ".jsx", ".js", ".vue", ".svelte"];
const PAGE_DIRS = ["pages", "views", "screens", "routes"];

/** A module specifier from `file` as a project file (relative, or `@/`/`~/` for src/), if it exists. */
async function resolveModule(
  appRoot: string,
  srcDir: string,
  file: string,
  spec: string,
): Promise<string | null> {
  let base: string;
  if (spec.startsWith(".")) base = path.posix.join(path.posix.dirname(file), spec);
  else if (/^[@~]\//.test(spec)) base = path.posix.join(srcDir, spec.slice(2));
  else return null;
  const tries = [
    base,
    ...RESOLVE_EXTS.map((e) => base + e),
    ...RESOLVE_EXTS.map((e) => `${base}/index${e}`),
  ];
  for (const t of tries) {
    try {
      if ((await fs.stat(path.join(appRoot, t))).isFile()) return t;
    } catch {
      /* next */
    }
  }
  return null;
}

/** Where a route's component lives: its import in the routes file, else a page file of that name. */
async function componentFile(
  appRoot: string,
  srcDir: string,
  file: string,
  text: string,
  name: string,
): Promise<string | null> {
  const n = name.replace(/[$]/g, "\\$&");
  const specs = [
    new RegExp(`import\\s+${n}\\s*(?:,\\s*\\{[^}]*\\})?\\s+from\\s+["'\`]([^"'\`]+)`),
    new RegExp(
      `import\\s*(?:\\w+\\s*,\\s*)?\\{[^}]*\\b${n}\\b[^}]*\\}\\s*from\\s+["'\`]([^"'\`]+)`,
    ),
    new RegExp(`\\b${n}\\s*=\\s*[\\w.]*\\(\\s*\\(\\)\\s*=>\\s*import\\(\\s*["'\`]([^"'\`]+)`),
  ];
  for (const re of specs) {
    const m = re.exec(text);
    if (m) {
      const found = await resolveModule(appRoot, srcDir, file, m[1]);
      if (found) return found;
    }
  }
  for (const dir of PAGE_DIRS) {
    const found = await resolveModule(appRoot, srcDir, file, `@/${dir}/${name}`);
    if (found) return found;
  }
  return null;
}

/**
 * Routes a bundler app defines in code: react-router's `<Route path>` and route
 * objects, vue-router, wouter and TanStack's `createFileRoute`. Only absolute
 * paths: a nested relative one has no address of its own here.
 */
async function codeRoutes(appRoot: string, appDir: string): Promise<Found[]> {
  const srcDir = (await isDir(path.join(appRoot, "src"))) ? "src" : null;
  if (!srcDir) return [];
  const files = (
    await walk(path.join(appRoot, srcDir), (r) => SOURCE.test(r) && !NOT_SOURCE.test(r))
  ).slice(0, MAX_SOURCE_FILES);
  const found: Found[] = [];
  for (const rel of files) {
    const file = `${srcDir}/${rel}`;
    let text: string;
    try {
      const full = path.join(appRoot, file);
      if ((await fs.stat(full)).size > MAX_SOURCE_BYTES) continue;
      text = await fs.readFile(full, "utf8");
    } catch {
      continue;
    }
    const tanstack = [...text.matchAll(/createFileRoute\(\s*(["'`])([^"'`]+)\1/g)];
    const router = ROUTER_LIB.test(text);
    if (!router && tanstack.length === 0) continue;
    const routes: Array<{ route: string; component: string | null }> = tanstack.map((m) => ({
      route: m[2],
      component: null,
    }));
    if (router) {
      // `<Route path="/x" element={<X />} />`: the tag runs to the next route, attributes in any order.
      for (const m of text.matchAll(
        /<Route\b([\s\S]{0,400}?)(?=<Route\b|<\/Route|<\/Routes|<\/Switch|$)/g,
      )) {
        const p = /\bpath\s*=\s*\{?\s*(["'`])([^"'`]*)\1/.exec(m[1]);
        if (!p) continue;
        const c = /\b(?:element\s*=\s*\{\s*<\s*|component\s*=\s*\{\s*)([A-Z][\w$]*)/.exec(m[1]);
        routes.push({ route: p[2], component: c?.[1] ?? null });
      }
      // `{ path: "/x", element: <X /> }` or `component: X`.
      for (const m of text.matchAll(
        /\bpath\s*:\s*(["'`])([^"'`]*)\1([\s\S]{0,300}?)(?=\bpath\s*:|$)/g,
      )) {
        const c = /\b(?:element\s*:\s*<\s*|component\s*:\s*)([A-Z][\w$]*)/.exec(m[3]);
        routes.push({ route: m[2], component: c?.[1] ?? null });
      }
    }
    for (const { route, component } of routes) {
      if (!route.startsWith("/")) continue;
      const segments = route.split("/").filter(Boolean);
      const target = component ? await componentFile(appRoot, srcDir, file, text, component) : null;
      const own = target ?? file;
      found.push({ segments, file: appDir ? `${appDir}/${own}` : own });
    }
  }
  return found;
}

/** A framework's route folders, first one present wins per kind. */
async function routesFor(
  appRoot: string,
  appDir: string,
  fw: Framework | null | undefined,
): Promise<Found[]> {
  const rel = (p: string): string => (appDir ? `${appDir}/${p}` : p);
  const under = async (dirs: string[]): Promise<string | null> => {
    for (const d of dirs) if (await isDir(path.join(appRoot, d))) return d;
    return null;
  };
  const files = (dir: string, keep: (r: string) => boolean = () => true): Promise<string[]> =>
    walk(path.join(appRoot, dir), keep);
  switch (fw) {
    case "next": {
      const found: Found[] = [];
      const app = await under(["app", "src/app"]);
      if (app) found.push(...nextApp(await files(app), rel(app)));
      const pages = await under(["pages", "src/pages"]);
      if (pages)
        found.push(
          ...fileRouted(await files(pages), rel(pages), /\.(tsx|ts|jsx|js|mdx|md)$/, true),
        );
      return found;
    }
    case "sveltekit": {
      const dir = await under(["src/routes"]);
      return dir ? svelteKit(await files(dir), rel(dir)) : [];
    }
    case "astro": {
      const dir = await under(["src/pages"]);
      return dir ? fileRouted(await files(dir), rel(dir), /\.(astro|md|mdx|html)$/, false) : [];
    }
    case "nuxt": {
      const dir = await under(["app/pages", "pages", "src/pages"]);
      return dir ? fileRouted(await files(dir), rel(dir), /\.vue$/, false) : [];
    }
    case "remix": {
      const dir = await under(["app/routes", "src/routes"]);
      if (!dir) return [];
      // Flat routes are one level deep (folders hold a route.tsx).
      return remix(await files(dir, (r) => r.split("/").length <= 2), rel(dir));
    }
    case null: {
      // A bundler app (Vite, CRA...) routes in code: its router's table, else its entry page.
      // Its other .html files are harnesses and tools, and loading a broken one makes the
      // dev server push its error overlay to every page it serves.
      const routed = await codeRoutes(appRoot, appDir);
      if (routed.length > 0) return routed;
      for (const entry of ["index.html", "public/index.html"]) {
        if (await exists(path.join(appRoot, entry))) return htmlPages([entry], appDir);
      }
      return [];
    }
    default:
      return htmlPages(
        await walk(
          appRoot,
          (r) => r.endsWith(".html") && !r.split("/").some((part) => NOT_PAGES.has(part)),
        ),
        appDir,
      );
  }
}

/** Where the web app is: the project itself, else the first package in it with a web stack. */
async function findAppRoot(
  cwd: string,
): Promise<{ dir: string; pkg: PackageJson | null; fw: Framework | null | undefined }> {
  const pkg = await readPackage(cwd);
  const fw = frameworkOf(pkg);
  if (fw !== undefined || !pkg) return { dir: "", pkg, fw };
  // A monorepo root: look one and two folders down (apps/web, packages/site, web/).
  const candidates: string[] = [];
  const top = await fs.readdir(cwd, { withFileTypes: true }).catch(() => []);
  for (const e of top) {
    if (!e.isDirectory() || SKIP_DIRS.has(e.name) || e.name.startsWith(".")) continue;
    candidates.push(e.name);
    const inner = await fs.readdir(path.join(cwd, e.name), { withFileTypes: true }).catch(() => []);
    for (const i of inner) {
      if (i.isDirectory() && !SKIP_DIRS.has(i.name) && !i.name.startsWith("."))
        candidates.push(`${e.name}/${i.name}`);
    }
  }
  let fallback: { dir: string; pkg: PackageJson; fw: null } | null = null;
  for (const dir of candidates.sort().slice(0, 200)) {
    const sub = await readPackage(path.join(cwd, dir));
    const subFw = frameworkOf(sub);
    if (subFw) return { dir, pkg: sub, fw: subFw };
    if (subFw === null && sub && !fallback) fallback = { dir, pkg: sub, fw: null };
  }
  return fallback ?? { dir: "", pkg, fw };
}

/** A plain page's path on a server rooted at the app: its file, minus a `public/` or `static/` folder. */
function servedPath(rel: string): string {
  const parts = rel.split("/");
  if (parts[0] === "public" || parts[0] === "static") parts.shift();
  return `/${parts.join("/")}`;
}

/**
 * A plain site is often served from one of its folders (`python -m http.server`
 * in `site/`), so its pages answer at `/page.html`, not `/site/page.html`. Find
 * the folder the running server serves by asking it for that folder's pages:
 * the app itself first, else the folder whose pages all answer, the most of
 * them winning. "" when it's the app, or nothing answers.
 */
async function servedFolder(rels: string[], answers: PathAnswers): Promise<string> {
  if (rels.length === 0) return "";
  const folders = new Set<string>();
  for (const rel of rels) {
    const parts = rel.split("/");
    for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join("/"));
  }
  const depth = (d: string): number => d.split("/").length;
  const candidates = [
    "",
    ...[...folders].sort((a, b) => depth(a) - depth(b) || a.localeCompare(b)),
  ].slice(0, MAX_ROOT_PROBES);
  const ask = (urlPath: string): Promise<boolean> => answers(urlPath).catch(() => false);
  // One folder at a time: a simple static server (Python's) resets a burst of connections.
  const scoreOf = async (dir: string): Promise<number> => {
    if (!dir) {
      // The app itself: its index, the page most likely to be there.
      return (await ask(servedPath(rels.find((r) => r === "index.html") ?? rels[0]))) ? 1 : 0;
    }
    const index = `${dir}/index.html`;
    const under = rels.filter((r) => r.startsWith(`${dir}/`));
    // Its other pages first: they tell one folder from another, an index doesn't.
    const samples = [...under.filter((r) => r !== index), ...under.filter((r) => r === index)]
      .slice(0, SAMPLES_PER_ROOT)
      .map((r) => `/${r.slice(dir.length + 1)}`);
    const hits = await Promise.all(samples.map(ask));
    return hits.every(Boolean) ? hits.length : 0;
  };
  const scores: number[] = [];
  for (const dir of candidates) {
    scores.push(await scoreOf(dir));
    if (scores[0] > 0) return "";
  }
  let best = 0;
  for (let i = 1; i < candidates.length; i++) if (scores[i] > scores[best]) best = i;
  return best > 0 ? candidates[best] : "";
}

/** The project's pages for the preview strip, its dev command, and whether it has a web app at all. */
export async function listProjectPages(
  cwd: string,
  opts: { answers?: PathAnswers } = {},
): Promise<ProjectPages> {
  const { dir: appDir, pkg, fw } = await findAppRoot(cwd);
  const appRoot = appDir ? path.join(cwd, appDir) : cwd;
  let found = await routesFor(appRoot, appDir, fw);
  // A plain site's routes are its file paths: re-root them where the running server serves.
  if (opts.answers && (fw === undefined || fw === "html")) {
    const rels = found.map((f) => (appDir ? f.file.slice(appDir.length + 1) : f.file));
    const served = await servedFolder(rels, opts.answers);
    if (served) {
      const base = appDir ? `${appDir}/${served}` : served;
      found = htmlPages(
        rels
          .filter((rel) => rel.startsWith(`${served}/`))
          .map((rel) => rel.slice(served.length + 1)),
        base,
      );
    }
  }
  const byRoute = new Map<string, ProjectPage>();
  for (const f of found) {
    if (f.segments.some((s) => DYNAMIC.test(s))) continue;
    const route = `/${f.segments.join("/")}`;
    if (byRoute.has(route)) continue;
    const last = f.segments[f.segments.length - 1];
    byRoute.set(route, {
      route,
      name: last ? titleCase(last.replace(/\.html$/, "")) : "Home",
      group: f.group ? titleCase(f.group) : f.segments.length > 0 ? titleCase(f.segments[0]) : "",
      file: f.file,
    });
  }
  const pages = [...byRoute.values()]
    .sort((a, b) => (a.route === "/" ? -1 : b.route === "/" ? 1 : a.route.localeCompare(b.route)))
    .slice(0, MAX_PAGES);
  const devCommand = await devCommandFor(cwd, appDir, pkg);
  const shell = await desktopShell(cwd, pkg);
  const app = shell ? null : await appStack(cwd, await readPackage(cwd));
  // A phone app wins over its web bits; a native or command-line app only when no web stack is in sight.
  const shown = app && (app.kind === "mobile" || fw === undefined) ? app : null;
  const stack: PreviewStack = shell
    ? { kind: "desktop", shell }
    : shown
      ? shown
      : devCommand === null && (fw === undefined || fw === "html") && pages.length > 0
        ? { kind: "site" }
        : { kind: "web" };
  const hasWebApp =
    shell !== null ||
    shown !== null ||
    pages.length > 0 ||
    fw !== undefined ||
    typeof pkg?.scripts?.dev === "string" ||
    (await exists(path.join(appRoot, "index.html")));
  return { pages, stack, hasWebApp, devCommand, appDir };
}
