#!/usr/bin/env node
// Colour maths for the ui-design scripts. No dependencies.
// Parses hex, rgb(), hsl(), hwb(), oklch(), oklab(), color(srgb …) and named colours;
// converts to OKLab/OKLCH; WCAG 2.2 contrast; sRGB gamut check.
import { pathToFileURL } from "node:url";

// prettier-ignore
const NAMED = {
  aliceblue:"f0f8ff",antiquewhite:"faebd7",aqua:"00ffff",aquamarine:"7fffd4",azure:"f0ffff",beige:"f5f5dc",
  bisque:"ffe4c4",black:"000000",blanchedalmond:"ffebcd",blue:"0000ff",blueviolet:"8a2be2",brown:"a52a2a",
  burlywood:"deb887",cadetblue:"5f9ea0",chartreuse:"7fff00",chocolate:"d2691e",coral:"ff7f50",
  cornflowerblue:"6495ed",cornsilk:"fff8dc",crimson:"dc143c",cyan:"00ffff",darkblue:"00008b",darkcyan:"008b8b",
  darkgoldenrod:"b8860b",darkgray:"a9a9a9",darkgreen:"006400",darkgrey:"a9a9a9",darkkhaki:"bdb76b",
  darkmagenta:"8b008b",darkolivegreen:"556b2f",darkorange:"ff8c00",darkorchid:"9932cc",darkred:"8b0000",
  darksalmon:"e9967a",darkseagreen:"8fbc8f",darkslateblue:"483d8b",darkslategray:"2f4f4f",
  darkslategrey:"2f4f4f",darkturquoise:"00ced1",darkviolet:"9400d3",deeppink:"ff1493",deepskyblue:"00bfff",
  dimgray:"696969",dimgrey:"696969",dodgerblue:"1e90ff",firebrick:"b22222",floralwhite:"fffaf0",
  forestgreen:"228b22",fuchsia:"ff00ff",gainsboro:"dcdcdc",ghostwhite:"f8f8ff",gold:"ffd700",
  goldenrod:"daa520",gray:"808080",green:"008000",greenyellow:"adff2f",grey:"808080",honeydew:"f0fff0",
  hotpink:"ff69b4",indianred:"cd5c5c",indigo:"4b0082",ivory:"fffff0",khaki:"f0e68c",lavender:"e6e6fa",
  lavenderblush:"fff0f5",lawngreen:"7cfc00",lemonchiffon:"fffacd",lightblue:"add8e6",lightcoral:"f08080",
  lightcyan:"e0ffff",lightgoldenrodyellow:"fafad2",lightgray:"d3d3d3",lightgreen:"90ee90",lightgrey:"d3d3d3",
  lightpink:"ffb6c1",lightsalmon:"ffa07a",lightseagreen:"20b2aa",lightskyblue:"87cefa",lightslategray:"778899",
  lightslategrey:"778899",lightsteelblue:"b0c4de",lightyellow:"ffffe0",lime:"00ff00",limegreen:"32cd32",
  linen:"faf0e6",magenta:"ff00ff",maroon:"800000",mediumaquamarine:"66cdaa",mediumblue:"0000cd",
  mediumorchid:"ba55d3",mediumpurple:"9370db",mediumseagreen:"3cb371",mediumslateblue:"7b68ee",
  mediumspringgreen:"00fa9a",mediumturquoise:"48d1cc",mediumvioletred:"c71585",midnightblue:"191970",
  mintcream:"f5fffa",mistyrose:"ffe4e1",moccasin:"ffe4b5",navajowhite:"ffdead",navy:"000080",
  oldlace:"fdf5e6",olive:"808000",olivedrab:"6b8e23",orange:"ffa500",orangered:"ff4500",orchid:"da70d6",
  palegoldenrod:"eee8aa",palegreen:"98fb98",paleturquoise:"afeeee",palevioletred:"db7093",papayawhip:"ffefd5",
  peachpuff:"ffdab9",peru:"cd853f",pink:"ffc0cb",plum:"dda0dd",powderblue:"b0e0e6",purple:"800080",
  rebeccapurple:"663399",red:"ff0000",rosybrown:"bc8f8f",royalblue:"4169e1",saddlebrown:"8b4513",
  salmon:"fa8072",sandybrown:"f4a460",seagreen:"2e8b57",seashell:"fff5ee",sienna:"a0522d",silver:"c0c0c0",
  skyblue:"87ceeb",slateblue:"6a5acd",slategray:"708090",slategrey:"708090",snow:"fffafa",springgreen:"00ff7f",
  steelblue:"4682b4",tan:"d2b48c",teal:"008080",thistle:"d8bfd8",tomato:"ff6347",turquoise:"40e0d0",
  violet:"ee82ee",wheat:"f5deb3",white:"ffffff",whitesmoke:"f5f5f5",yellow:"ffff00",yellowgreen:"9acd32",
};
export const NAMED_COLORS = new Set(Object.keys(NAMED));

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

/** Numbers, percentages and angles inside a colour function, split on spaces, commas and "/". */
function args(text) {
  const inner = text.slice(text.indexOf("(") + 1, text.lastIndexOf(")"));
  const slash = inner.split("/");
  const parts = slash[0].split(/[\s,]+/).filter(Boolean);
  let alpha = slash[1]?.trim();
  if (alpha === undefined && parts.length === 4) alpha = parts.pop();
  return { parts, alpha };
}

function num(token, percentScale = 1) {
  if (token === undefined || token === "none") return 0;
  const n = parseFloat(token);
  if (Number.isNaN(n)) throw new Error(`bad number: ${token}`);
  return token.endsWith("%") ? (n / 100) * percentScale : n;
}

function angle(token) {
  const n = parseFloat(token);
  if (token.endsWith("turn")) return n * 360;
  if (token.endsWith("grad")) return n * 0.9;
  if (token.endsWith("rad")) return (n * 180) / Math.PI;
  return n;
}

const alphaOf = (token) => (token === undefined ? 1 : clamp(num(token)));

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

function oklabToLinear(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function hslToRgb(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map((n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)));
}

/**
 * Parse a CSS colour. Returns { r, g, b, alpha, inGamut } with gamma-encoded sRGB
 * channels in 0..1 (clamped), or null when the text is not a colour this parser knows.
 */
export function parseColor(input) {
  const text = String(input).trim().toLowerCase();
  if (!text) return null;
  const fromLinearRgb = (lin, alpha) => {
    const inGamut = lin.every((c) => c >= -0.0005 && c <= 1.0005);
    const [r, g, b] = lin.map((c) => clamp(fromLinear(clamp(c))));
    return { r, g, b, alpha, inGamut };
  };
  try {
    if (text.startsWith("#")) {
      let hex = text.slice(1);
      if (!/^[0-9a-f]+$/.test(hex) || ![3, 4, 6, 8].includes(hex.length)) return null;
      if (hex.length <= 4) hex = [...hex].map((c) => c + c).join("");
      const v = hex.match(/../g).map((p) => parseInt(p, 16) / 255);
      return { r: v[0], g: v[1], b: v[2], alpha: v[3] ?? 1, inGamut: true };
    }
    if (NAMED[text]) return parseColor(`#${NAMED[text]}`);
    const fn = text.match(/^([a-z-]+)\(/)?.[1];
    if (!fn || !text.endsWith(")")) return null;
    const { parts, alpha } = args(text);
    if (fn === "rgb" || fn === "rgba") {
      const ch = parts.slice(0, 3).map((p) => (p.endsWith("%") ? num(p) : num(p) / 255));
      if (ch.length < 3) return null;
      const [r, g, b] = ch.map((c) => clamp(c));
      return { r, g, b, alpha: alphaOf(alpha), inGamut: true };
    }
    if (fn === "hsl" || fn === "hsla") {
      if (parts.length < 3) return null;
      const h = ((angle(parts[0]) % 360) + 360) % 360;
      const s = clamp(parts[1].endsWith("%") ? num(parts[1]) : num(parts[1]) / 100);
      const l = clamp(parts[2].endsWith("%") ? num(parts[2]) : num(parts[2]) / 100);
      const [r, g, b] = hslToRgb(h, s, l);
      return { r, g, b, alpha: alphaOf(alpha), inGamut: true };
    }
    if (fn === "hwb") {
      if (parts.length < 3) return null;
      const h = ((angle(parts[0]) % 360) + 360) % 360;
      let w = clamp(parts[1].endsWith("%") ? num(parts[1]) : num(parts[1]) / 100);
      let bl = clamp(parts[2].endsWith("%") ? num(parts[2]) : num(parts[2]) / 100);
      if (w + bl > 1) [w, bl] = [w / (w + bl), bl / (w + bl)];
      const [r, g, b] = hslToRgb(h, 1, 0.5).map((c) => c * (1 - w - bl) + w);
      return { r, g, b, alpha: alphaOf(alpha), inGamut: true };
    }
    if (fn === "oklch" || fn === "oklab") {
      if (parts.length < 3) return null;
      const L = num(parts[0]);
      let a, b;
      if (fn === "oklch") {
        const C = num(parts[1], 0.4);
        const h = (angle(parts[2]) * Math.PI) / 180;
        a = C * Math.cos(h);
        b = C * Math.sin(h);
      } else {
        a = num(parts[1], 0.4);
        b = num(parts[2], 0.4);
      }
      return fromLinearRgb(oklabToLinear(L, a, b), alphaOf(alpha));
    }
    if (fn === "color" && (parts[0] === "srgb" || parts[0] === "srgb-linear")) {
      const ch = parts.slice(1, 4).map((p) => num(p));
      if (ch.length < 3) return null;
      if (parts[0] === "srgb-linear") return fromLinearRgb(ch, alphaOf(alpha));
      const [r, g, b] = ch.map((c) => clamp(c));
      return { r, g, b, alpha: alphaOf(alpha), inGamut: ch.every((c) => c >= 0 && c <= 1) };
    }
  } catch {
    return null;
  }
  return null;
}

const asColor = (c) => (typeof c === "string" ? parseColor(c) : c);

export function toOklab(color) {
  const c = asColor(color);
  if (!c) return null;
  const [r, g, b] = [c.r, c.g, c.b].map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

export function toOklch(color) {
  const lab = toOklab(color);
  if (!lab) return null;
  const C = Math.hypot(lab.a, lab.b);
  const h = C < 1e-4 ? 0 : ((Math.atan2(lab.b, lab.a) * 180) / Math.PI + 360) % 360;
  return { L: lab.L, C, h };
}

/** Euclidean distance in OKLab (0.02 is about one just-noticeable step). */
export function deltaE(x, y) {
  const p = toOklab(x);
  const q = toOklab(y);
  if (!p || !q) return Infinity;
  return Math.hypot(p.L - q.L, p.a - q.a, p.b - q.b);
}

/** Shortest distance between two hue angles, in degrees. */
export const hueDistance = (h1, h2) => {
  const d = Math.abs(h1 - h2) % 360;
  return d > 180 ? 360 - d : d;
};

/** Composite a translucent colour over an opaque one, in gamma-encoded sRGB as browsers do. */
export function over(top, bottom) {
  const t = asColor(top);
  const u = asColor(bottom);
  if (!t || !u) return null;
  const a = t.alpha;
  const mix = (x, y) => x * a + y * (1 - a);
  return { r: mix(t.r, u.r), g: mix(t.g, u.g), b: mix(t.b, u.b), alpha: 1, inGamut: true };
}

export function luminance(color) {
  const c = asColor(color);
  const [r, g, b] = [c.r, c.g, c.b].map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.2 contrast ratio. A translucent foreground is composited over the background first. */
export function contrastRatio(fg, bg) {
  let f = asColor(fg);
  const b = asColor(bg);
  if (!f || !b) return null;
  if (f.alpha < 1) f = over(f, b);
  const [hi, lo] = [luminance(f), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Two decimals; rounds down only where rounding would print a failing ratio as a pass (4.499). */
export function formatRatio(ratio) {
  const fixed = ratio.toFixed(2);
  const hides = [3, 4.5, 7].some((t) => ratio < t && Number(fixed) >= t);
  return `${hides ? (Math.floor(ratio * 100) / 100).toFixed(2) : fixed}:1`;
}

export function toHex(color) {
  const c = asColor(color);
  if (!c) return null;
  return `#${[c.r, c.g, c.b]
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** Colour literals in a CSS value: hex and colour functions (named colours are left to the caller). */
export const COLOR_FN =
  /#[0-9a-fA-F]{3,8}(?![0-9a-zA-Z_-])|\b(?:rgba?|hsla?|hwb|oklch|oklab|color)\([^()]*\)/g;

function describe(text) {
  const c = parseColor(text);
  if (!c) return `${text}: not a colour this script understands`;
  const { L, C, h } = toOklch(c);
  const gamut = c.inGamut ? "" : "  (outside sRGB: browsers clamp it)";
  return `${text}  ${toHex(c)}  oklch(${(L * 100).toFixed(1)}% ${C.toFixed(3)} ${h.toFixed(1)})${
    c.alpha < 1 ? ` alpha ${c.alpha}` : ""
  }${gamut}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const inputs = process.argv.slice(2);
  if (!inputs.length) {
    console.log("usage: node color.mjs <colour> [colour …]   prints hex, OKLCH and gamut");
    process.exit(2);
  }
  for (const input of inputs) console.log(describe(input));
}
