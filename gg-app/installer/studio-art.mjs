import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const src = join(dirname(fileURLToPath(import.meta.url)), "..", "src");

export const APP_CSS = join(src, "App.css");

/** Tokens each palette must define as a literal colour. */
export const DARK_TOKENS = ["glass"];
export const LIGHT_TOKENS = ["surface-3", "dot-grid"];

const DARK_SELECTOR = /^:root(\s*,\s*:root\[data-theme="dark"\])?$|^:root\[data-theme="dark"\]$/;
const LIGHT_SELECTOR = /^:root\[data-theme="light"\]$/;
const COLOUR = /^(#[0-9a-f]{3,8}|rgba?\([^)]*\))$/i;

/** Every top-level rule's declarations, merged per selector group (later wins). */
function declarations(css, selector) {
  const out = {};
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selector.test(m[1].trim())) continue;
    for (const d of m[2].matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) out[d[1]] = d[2].trim();
  }
  return out;
}

function pick(all, tokens, theme) {
  const out = {};
  for (const t of tokens) {
    const v = all[t];
    if (!v || !COLOUR.test(v))
      throw new Error(`App.css ${theme} palette: --${t} missing or not a colour (${v})`);
    out[t] = v;
  }
  return out;
}

/** The dark and light Studio palettes, from App.css text. */
export function studioPalette(css = readFileSync(APP_CSS, "utf8")) {
  const dark = declarations(css, DARK_SELECTOR);
  const light = { ...dark, ...declarations(css, LIGHT_SELECTOR) };
  return { dark: pick(dark, DARK_TOKENS, "dark"), light: pick(light, LIGHT_TOKENS, "light") };
}

export function installerImages() {
  return {
    wave: `data:image/webp;base64,${readFileSync(join(src, "assets/yaa.webp"), "base64")}`,
    face: `data:image/png;base64,${readFileSync(join(src, "../icon-art.png"), "base64")}`,
  };
}
