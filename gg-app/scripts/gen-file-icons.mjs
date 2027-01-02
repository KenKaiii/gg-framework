#!/usr/bin/env node
// Regenerates src/file-icons-data.ts from Symbols by Miguel Solorio (MIT) at a pinned commit.
// Usage: node scripts/gen-file-icons.mjs [path/to/vscode-symbols checkout]
// Without a path it downloads the GitHub tarball into a temp dir (nothing is installed).
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const COMMIT = "296ef1b62287fb2315cb5651e552e09e8c8e1de8";

/** VS Code language id → the extensions it covers. Upstream maps common types only by language id. */
const LANGUAGE_EXTENSIONS = {
  typescript: ["ts", "mts", "cts"],
  typescriptreact: ["tsx"],
  javascript: ["js", "mjs", "cjs"],
  javascriptreact: ["jsx"],
  json: ["json", "jsonc", "json5"],
  css: ["css"],
  less: ["less"],
  scss: ["scss"],
  sass: ["sass"],
  postcss: ["pcss", "postcss"],
  styl: ["styl"],
  html: ["html", "htm", "xhtml"],
  markdown: ["md", "markdown"],
  mdx: ["mdx"],
  python: ["py", "pyi", "pyw"],
  rust: ["rs"],
  go: ["go"],
  c: ["c", "h"],
  cpp: ["cpp", "cc", "cxx", "hpp", "hh", "hxx"],
  "objective-c": ["m"],
  "objective-cpp": ["mm"],
  csharp: ["cs", "csx"],
  fsharp: ["fs", "fsi", "fsx"],
  vb: ["vb"],
  php: ["php"],
  shellscript: ["bash", "zsh", "fish", "ksh"],
  powershell: ["ps1", "psm1", "psd1"],
  bat: ["bat", "cmd"],
  awk: ["awk"],
  sql: ["sql"],
  swift: ["swift"],
  dart: ["dart"],
  lua: ["lua"],
  perl: ["pl", "pm"],
  r: ["r"],
  scala: ["scala", "sc"],
  elixir: ["ex", "exs"],
  erlang: ["erl", "hrl"],
  haskell: ["hs", "lhs"],
  clojure: ["clj", "cljs", "cljc", "edn"],
  coffeescript: ["coffee"],
  graphql: ["graphql", "gql"],
  vue: ["vue"],
  svelte: ["svelte"],
  plaintext: ["txt", "text"],
  csv: ["csv"],
  tsv: ["tsv"],
  jupyter: ["ipynb"],
  tex: ["tex", "sty", "cls"],
  terraform: ["tf", "tfvars"],
  julia: ["jl"],
  nix: ["nix"],
  crystal: ["cr"],
  pug: ["pug", "jade"],
  handlebars: ["hbs", "handlebars"],
  twig: ["twig"],
  haml: ["haml"],
  razor: ["cshtml", "razor"],
  properties: ["properties", "ini", "cfg", "conf"],
  java: ["java"],
  ruby: ["rb"],
  xml: ["xml"],
  svg: ["svg"],
  pdf: ["pdf"],
  gherkin: ["feature"],
  jinja: ["jinja", "j2"],
  nunjucks: ["njk"],
  hlsl: ["hlsl"],
  slint: ["slint"],
  rescript: ["res"],
  "rescript-interface": ["resi"],
  gdscript: ["gd"],
  gdshader: ["gdshader"],
  gdscene: ["tscn"],
  gdresource: ["tres"],
};

/**
 * Upstream's Tailwind colours → [token, light, dark]. Upstream draws for light editors, but many of its
 * 400/500s are under 3:1 on our light surfaces, so light takes the first darker shade that reaches 3:1
 * on --surface-2; dark lifts 600/500 to 400 and red/pink 400 to 300 so dark copies stay as legible.
 */
const PALETTE = {
  "#64748B": ["slate-500", "#64748B", "#94A3B8"],
  "#475569": ["slate-600", "#475569", "#94A3B8"],
  "#94A3B8": ["slate-400", "#64748B", "#94A3B8"],
  "#334155": ["slate-700", "#334155", "#334155"],
  "#71717A": ["zinc-500", "#71717A", "#A1A1AA"],
  "#52525B": ["zinc-600", "#52525B", "#A1A1AA"],
  "#A1A1AA": ["zinc-400", "#71717A", "#A1A1AA"],
  "#3F3F46": ["zinc-700", "#3F3F46", "#3F3F46"],
  "#D4D4D8": ["zinc-300", "#D4D4D8", "#D4D4D8"],
  "#E4E4E7": ["zinc-200", "#E4E4E7", "#E4E4E7"],
  "#18181B": ["zinc-900", "#18181B", "#18181B"],
  "#FAFAFA": ["neutral-50", "#FAFAFA", "#FAFAFA"],
  "#2563EB": ["blue-600", "#2563EB", "#60A5FA"],
  "#60A5FA": ["blue-400", "#3B82F6", "#60A5FA"],
  "#93C5FD": ["blue-300", "#93C5FD", "#93C5FD"],
  "#BFDBFE": ["blue-200", "#BFDBFE", "#BFDBFE"],
  "#1D4ED8": ["blue-700", "#1D4ED8", "#1D4ED8"],
  "#4F46E5": ["indigo-600", "#4F46E5", "#818CF8"],
  "#A5B4FC": ["indigo-300", "#A5B4FC", "#A5B4FC"],
  "#0EA5E9": ["sky-500", "#0284C7", "#38BDF8"],
  "#38BDF8": ["sky-400", "#0284C7", "#38BDF8"],
  "#075985": ["sky-800", "#075985", "#075985"],
  "#0891B2": ["cyan-600", "#0891B2", "#22D3EE"],
  "#22D3EE": ["cyan-400", "#0891B2", "#22D3EE"],
  "#14B8A6": ["teal-500", "#0D9488", "#2DD4BF"],
  "#0D9488": ["teal-600", "#0D9488", "#2DD4BF"],
  "#2DD4BF": ["teal-400", "#0D9488", "#2DD4BF"],
  "#0F766E": ["teal-700", "#0F766E", "#0F766E"],
  "#CCFBF1": ["teal-100", "#CCFBF1", "#CCFBF1"],
  "#22C55E": ["green-500", "#16A34A", "#4ADE80"],
  "#16A34A": ["green-600", "#16A34A", "#4ADE80"],
  "#4ADE80": ["green-400", "#16A34A", "#4ADE80"],
  "#F59E0B": ["amber-500", "#B45309", "#FBBF24"],
  "#FBBF24": ["amber-400", "#B45309", "#FBBF24"],
  "#FEF3C7": ["amber-100", "#FEF3C7", "#FEF3C7"],
  "#EAB308": ["yellow-500", "#A16207", "#FACC15"],
  "#FACC15": ["yellow-400", "#A16207", "#FACC15"],
  "#FDE047": ["yellow-300", "#FDE047", "#FDE047"],
  "#FEF08A": ["yellow-200", "#FEF08A", "#FEF08A"],
  "#854D0E": ["yellow-800", "#854D0E", "#854D0E"],
  "#713F12": ["yellow-900", "#713F12", "#713F12"],
  "#EA580C": ["orange-600", "#EA580C", "#FB923C"],
  "#FB923C": ["orange-400", "#EA580C", "#FB923C"],
  "#FED7AA": ["orange-200", "#FED7AA", "#FED7AA"],
  "#EF4444": ["red-500", "#EF4444", "#F87171"],
  "#F87171": ["red-400", "#EF4444", "#FCA5A5"],
  "#FECACA": ["red-200", "#FECACA", "#FECACA"],
  "#7F1D1D": ["red-900", "#7F1D1D", "#7F1D1D"],
  "#DB2777": ["pink-600", "#DB2777", "#F472B6"],
  "#F472B6": ["pink-400", "#EC4899", "#F9A8D4"],
  "#F9A8D4": ["pink-300", "#F9A8D4", "#F9A8D4"],
  "#8B5CF6": ["violet-500", "#8B5CF6", "#A78BFA"],
  "#A78BFA": ["violet-400", "#8B5CF6", "#A78BFA"],
  "#9333EA": ["purple-600", "#9333EA", "#C084FC"],
  "#A855F7": ["purple-500", "#A855F7", "#C084FC"],
  "#C084FC": ["purple-400", "#A855F7", "#C084FC"],
  "#7E22CE": ["purple-700", "#7E22CE", "#7E22CE"],
  "#6B21A8": ["purple-800", "#6B21A8", "#6B21A8"],
};

/** Off-by-one exports of a palette colour (Docker's variants), mapped to the colour they round from. */
const NEAR = {
  "#F471B4": "#F472B6",
  "#21C55D": "#22C55E",
  "#E95A0C": "#EA580C",
  "#895BF6": "#8B5CF6",
  "#F87272": "#F87171",
  "#FDE049": "#FDE047",
};

/** Brand marks that keep their own colours, as drawn. Anything else off the palette fails the run. */
/** Upstream entries that point at an icon it never defines; dropped, so the language-id mapping applies. */
const DANGLING = new Set(["less"]);

const BRAND = new Set([
  "babel",
  "biome",
  "bruno",
  "bun",
  "claude",
  "coffeescript",
  "crystal",
  "csv",
  "docker-green",
  "docker-orange",
  "docker-pink",
  "docker-purple",
  "docker-red",
  "docker-yellow",
  "docusaurus",
  "earthfile",
  "expressive-code",
  "firebase",
  "folder-aws",
  "folder-azure",
  "folder-bruno",
  "folder-claude",
  "folder-cypress",
  "folder-firebase",
  "folder-gitlab",
  "folder-maven",
  "folder-mongo",
  "folder-redis",
  "folder-supabase",
  "folder-vscode",
  "gitlab",
  "gleam",
  "java",
  "jenkins",
  "kubb",
  "lunaria",
  "maven",
  "orval",
  "rsbuild",
  "rslib",
  "rspack",
  "ruby",
  "statamic-antlers",
  "supabase",
  "svelte",
  "svelte-service",
  "svelte-ts",
  "swc",
  "taskfile",
  "turborepo",
  "v",
  "vanilla-extract",
  "xml",
  "yummacss",
]);

function loadUpstream(path) {
  if (path) return { root: path, done: () => {} };
  const dir = mkdtempSync(join(tmpdir(), "symbols-icons-"));
  const done = () => rmSync(dir, { recursive: true, force: true });
  try {
    const tgz = join(dir, "symbols.tgz");
    execFileSync("curl", [
      "-fsSL",
      "-o",
      tgz,
      `https://codeload.github.com/miguelsolorio/vscode-symbols/tar.gz/${COMMIT}`,
    ]);
    const out = join(dir, "x");
    execFileSync("mkdir", [out]);
    execFileSync("tar", ["xzf", tgz, "-C", out]);
    const [top] = readdirSync(out);
    return { root: join(out, top), done };
  } catch (e) {
    done();
    throw e;
  }
}

const attrsOf = (s) =>
  Object.fromEntries([...s.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map((m) => [m[1], m[2]]));
const ROOT_IGNORED = /^(width|height|viewBox|version|id|xmlns(:.*)?|sodipodi:.*|inkscape:.*)$/;

/** Moves simple `.class { decls }` rules from a `<style>` onto their elements, so nothing leaks into the page. */
function inlineStyles(key, body) {
  const rules = [];
  body = body.replace(/<style[^>]*>([\s\S]*?)<\/style>/g, (_, css) => {
    const rule = /\s*\.([\w-]+)\s*\{([^}]*)\}\s*/g;
    if (css.replace(rule, "").trim()) throw new Error(`${key}: <style> isn't plain class rules`);
    rules.push(...css.matchAll(rule));
    return "";
  });
  for (const [, cls, decls] of rules) {
    const style = decls.trim().replace(/;?$/, ";");
    body = body.replace(new RegExp(`\\sclass="${cls}"`, "g"), ` style="${style}"`);
  }
  return body;
}

/** Rounds long decimals in geometry: invisible at icon size, a large share of the bytes. */
const roundNumbers = (v) =>
  v
    // Separate packed coordinates like 3.011.711 before rounding .711 to 0.71.
    .replace(/(\.\d+)(?=\.)/g, "$1 ")
    .replace(/-?\d*\.\d{3,}(e-?\d+)?/gi, (n, exp) => {
      if (exp) return n;
      const rounded = Math.round(Number(n) * 100) / 100;
      // The minus sign can be the only separator between two coordinates.
      return Object.is(rounded, -0) ? "-0" : String(rounded);
    });

const HEX = /#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})(?![\w-])/gi;
const NAMED = /\b(fill|stroke|stop-color|flood-color|color)(="|\s*:\s*)([a-z]+)\b(?!\()/gi;

function hex6(h) {
  const u = h.toUpperCase();
  return u.length === 4 ? `#${u[1]}${u[1]}${u[2]}${u[2]}${u[3]}${u[3]}` : u;
}

/** Palette hexes → var(--fi-*) outside masks (a mask's colours are luminance, not paint). */
function recolour(key, body, used, problems) {
  return body
    .split(/(<mask\b[\s\S]*?<\/mask>)/)
    .map((part, i) => {
      if (i % 2) return part;
      for (const [, , , name] of part.matchAll(NAMED))
        if (
          !["none", "currentcolor", "white", "transparent"].includes(name.toLowerCase()) &&
          !BRAND.has(key)
        )
          problems.push(`${key}: named colour ${name}`);
      if (/rgba?\(/.test(part) && !BRAND.has(key)) problems.push(`${key}: rgb() colour`);
      return part.replace(HEX, (h) => {
        const six = hex6(h);
        const pal = PALETTE[NEAR[six] ?? six];
        if (pal && six.length === 7) {
          used.add(pal[0]);
          return `var(--fi-${pal[0]})`;
        }
        if (!BRAND.has(key)) problems.push(`${key}: colour ${h} is off the palette`);
        return h;
      });
    })
    .join("");
}

/** Pure: one upstream SVG → { viewBox, body } with ids namespaced as `fiid-N` (made unique per render). */
export function convertIcon(key, svg, used, problems) {
  svg = svg.replace(/<\?xml[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>/g, "");
  const m = /<svg\b([^>]*)>([\s\S]*)<\/svg>\s*$/.exec(svg.trim());
  if (!m) throw new Error(`${key}: no <svg> root`);
  const root = attrsOf(m[1]);
  const viewBox =
    root.viewBox?.trim().replace(/\s+/g, " ") ??
    (root.width && root.height ? `0 0 ${parseFloat(root.width)} ${parseFloat(root.height)}` : null);
  if (!viewBox || !/^-?[\d.]+ -?[\d.]+ [\d.]+ [\d.]+$/.test(viewBox))
    throw new Error(`${key}: no usable viewBox`);
  const extra = Object.entries(root).filter(([k]) => !ROOT_IGNORED.test(k));
  // FileIcon's <svg> sets fill="none", as nearly every upstream root does; anything else is kept on a wrapper.
  const wrap = extra.filter(([k, v]) => !(k === "fill" && v === "none"));
  let body = m[2]
    .replace(/<(sodipodi|inkscape):[^>]*?\/>|<(sodipodi|inkscape):[\s\S]*?<\/\1:[^>]*>/g, "")
    .replace(/\s(sodipodi|inkscape|xmlns)(:[\w-]+)?="[^"]*"/g, "")
    .replace(/\sxlink:href=/g, " href=");
  body = inlineStyles(key, body);
  if (/\sclass="/.test(body)) problems.push(`${key}: class attribute left without a rule`);
  const ids = [...body.matchAll(/\sid="([^"]+)"/g)].map((x) => x[1]);
  ids.forEach((id, n) => {
    const esc = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    body = body
      .replace(new RegExp(`\\sid="${esc}"`, "g"), ` id="fiid-${n}"`)
      .replace(new RegExp(`url\\(\\s*['"]?#${esc}['"]?\\s*\\)`, "g"), `url(#fiid-${n})`)
      .replace(new RegExp(`href="#${esc}"`, "g"), `href="#fiid-${n}"`);
  });
  if (/url\(#(?!fiid-)|href="#(?!fiid-)/.test(body))
    problems.push(`${key}: reference to a missing id`);
  body = recolour(key, body, used, problems);
  // SVG's default paint is black; added after the colour check, as the roots without a fill paint every shape themselves.
  if (!root.fill) wrap.push(["fill", "black"]);
  if (wrap.length) body = `<g ${wrap.map(([k, v]) => `${k}="${v}"`).join(" ")}>${body}</g>`;
  body = body
    .replace(/\s(d|points|transform)="([^"]*)"/g, (_, a, v) => ` ${a}="${roundNumbers(v)}"`)
    .replace(/>\s+</g, "><")
    .replace(/\s+\/>/g, "/>")
    .replace(/\s{2,}/g, " ")
    .trim();
  return { viewBox, body };
}

function build(root) {
  const themePath = join(root, "src", "symbol-icon-theme.json");
  const theme = JSON.parse(readFileSync(themePath, "utf8"));
  const problems = [];
  const lower = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.toLowerCase(), v]));
  const extensions = {};
  for (const [lang, exts] of Object.entries(LANGUAGE_EXTENSIONS)) {
    const key = theme.languageIds[lang];
    if (!key) problems.push(`language id "${lang}" is not in the theme's languageIds`);
    else for (const ext of exts) extensions[ext] = key;
  }
  for (const [ext, key] of Object.entries(lower(theme.fileExtensions)))
    if (!DANGLING.has(key)) extensions[ext] = key;
  const names = lower(theme.fileNames);
  const folders = lower(theme.folderNames);
  const keys = new Set([
    theme.file,
    theme.folder,
    ...Object.values(extensions),
    ...Object.values(names),
    ...Object.values(folders),
  ]);
  const used = new Set();
  const icons = {};
  const viewBoxes = {};
  for (const key of [...keys].sort()) {
    const def = theme.iconDefinitions[key];
    const file = def && join(root, "src", def.iconPath);
    if (!file || !existsSync(file)) {
      problems.push(`${key}: missing svg ${def?.iconPath ?? "(no definition)"}`);
      continue;
    }
    try {
      const { viewBox, body } = convertIcon(key, readFileSync(file, "utf8"), used, problems);
      icons[key] = body;
      if (viewBox !== "0 0 24 24") viewBoxes[key] = viewBox;
    } catch (e) {
      problems.push(e.message);
    }
  }
  for (const k of DANGLING)
    if (theme.iconDefinitions[k])
      problems.push(`DANGLING lists "${k}", which upstream now defines`);
  const stale = [...BRAND].filter((k) => !keys.has(k) && !theme.iconDefinitions[k]);
  for (const k of stale) problems.push(`BRAND lists "${k}", which upstream no longer has`);
  return { theme, icons, viewBoxes, extensions, names, folders, used, problems };
}

async function main() {
  const { root, done } = loadUpstream(process.argv[2]);
  let out;
  try {
    out = build(root);
  } finally {
    done();
  }
  const { theme, icons, viewBoxes, extensions, names, folders, used, problems } = out;
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
  const json = (o) => JSON.stringify(sorted(o), null, 2);
  const src = [
    `// Generated by scripts/gen-file-icons.mjs from Symbols by Miguel Solorio, MIT (see NOTICE), at ${COMMIT}.`,
    "// Palette colours are var(--fi-*) tokens (FileIcon.css); `fiid-` ids are made unique per render. Edit the script, not this file.",
    `export const FILE = ${JSON.stringify(theme.file)};`,
    `export const FOLDER = ${JSON.stringify(theme.folder)};`,
    `export const ICONS: Readonly<Record<string, string>> = ${json(icons)};`,
    "/** Icons not drawn on the 24×24 grid. */",
    `export const VIEWBOXES: Readonly<Record<string, string>> = ${json(viewBoxes)};`,
    `export const EXTENSIONS: Readonly<Record<string, string>> = ${json(extensions)};`,
    `export const NAMES: Readonly<Record<string, string>> = ${json(names)};`,
    `export const FOLDERS: Readonly<Record<string, string>> = ${json(folders)};`,
    "",
  ].join("\n");
  const file = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "file-icons-data.ts");
  const prettier = await import("prettier");
  const options = (await prettier.resolveConfig(file)) ?? {};
  writeFileSync(file, await prettier.format(src, { ...options, filepath: file }));
  const tokens = Object.values(PALETTE).filter(([t]) => used.has(t));
  console.log(`wrote ${Object.keys(icons).length} icons to ${file}`);
  console.log("tokens used (FileIcon.css must define each, light then dark):");
  for (const [t, light, dark] of tokens) console.log(`  --fi-${t}: ${light} / ${dark}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
