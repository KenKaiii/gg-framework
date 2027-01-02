// From the repo root: node_modules/.bin/tsx gg-app/scripts/build-yaa.mjs, then build-icons.mjs.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { softieMaterial, tintMaterial } from "../src/softie.ts";
import { poses } from "../src/yaa-poses.ts";

const require = createRequire(new URL("../../packages/gg-engine/package.json", import.meta.url));
const sharp = require("sharp");
const output = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));
const ink = "#10102d";
const blue = "94,180,255";
const side = 824;
const cell = 320;

function shell(parts, rgb = blue, tint = "sky") {
  const data = new Uint8ClampedArray(side * side * 4);
  tintMaterial(softieMaterial(side, parts), tint, rgb, data);
  return sharp(data, { raw: { width: side, height: side, channels: 4 } })
    .png()
    .toBuffer();
}

const body = await shell([
  [0, 8, 73, 61, 3.05, 0, 0.035, 10],
  ...[-1, 1].flatMap((s) => [
    [s * 45, -47, 22, 36, 2.24, s * 0.29, 0.47, 35],
    [s * 35, 62, 22, 18, 2.28, -s * 0.25, 0, 15],
  ]),
]);
const paws = await Promise.all(
  [0, 1].map((up) =>
    shell([
      [-68, 32, 13, 22, 2.3, 0.41, -0.14, 10],
      [up ? 65 : 76, up ? -11 : -7, 14, 29, 2.3, up ? 0.19 : -0.48, -0.14, 10],
    ]),
  ),
);
const hands = await shell([-1, 1].map((s) => [s * 67, 33, 13, 21, 2.25, -s * 0.47, -0.12, 10]));

const oval = (x, y, rx, ry, fill, opacity = 1) =>
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" opacity="${opacity}"/>`;
const dot = (x, y, r, opacity) => oval(x, y, r, r, "white", opacity);
const path = (d, fill) => `<path d="${d}" fill="${fill}"/>`;
const line = (d, w = 4, fill = ink) =>
  `<path d="${d}" stroke="${fill}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
const group = (transform, inner) => `<g transform="${transform}">${inner}</g>`;
const both = (fn) => [-1, 1].map(fn).join("");
const grad = (id, a, b) =>
  `<linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
function svg(content, size = side, view = "-103 -103 206 206") {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${view}"><defs>
    ${grad("eye", "#080921", "#191546")}${grad("cheek", "#ff7198", "#ff5579")}
    ${grad("gold", "#fff39b", "#ee952a")}${grad("hood", "#575882", "#171939")}
    ${grad("drop", "#edffff", "#27ddff")}${grad("tongue", "#ff5585", "#ff94ae")}
    <radialGradient id="blush"><stop stop-color="#ff5c97"/><stop offset="1" stop-color="#fd6cb1" stop-opacity="0"/></radialGradient>
    </defs>${content}</svg>`);
}

function eye(x, y = 4, width = 10.5, height = 16) {
  return (
    oval(x, y + 1, width + 1, height + 1, "white", 0.52) +
    oval(x, y, width, height, "url(#eye)") +
    dot(x - width * 0.31, y - height * 0.46, width * 0.3) +
    dot(x + width * 0.4, y + height * 0.46, width * 0.14, 0.76)
  );
}
const cheek = (x, y) =>
  group(
    `translate(${x} ${y})`,
    oval(0, 0, 18, 14, "url(#blush)", 0.92) +
      oval(0, 0, 11.8, 7.6, "url(#cheek)", 0.85) +
      dot(-5, 0, 1.85) +
      dot(0, -4.6, 1.85) +
      dot(5, 0, 1.85) +
      dot(0, 4.6, 1.85),
  );
const gloss = (x, y) =>
  group(
    `translate(${x} ${y}) rotate(-24)`,
    oval(0, 0, 7.2, 3.5, "white", 0.89) + dot(12, 0, 2.45, 0.94),
  );
const arc = (x, happy) => line(`M${x - 10} 7 q10 ${happy ? -18 : 14} 20 0`, 5.6);
const smile = line("M-10 23 Q0 34 10 23", 4.5);
const grin =
  path("M-18 21 C-18 17 -11 20 0 20 S18 17 18 21 C17 44 -15 45 -18 21", ink) +
  path("M-11 20 Q0 21 11 20 L10 24 Q0 26 -10 24Z", "white") +
  path("M-10 34 Q0 26 10 34 Q0 42 -10 34", "url(#tongue)");
const sparkle = (x, y, r) =>
  group(
    `translate(${x} ${y}) scale(${r})`,
    path("M0 -1 Q.12 -.12 .84 0 Q.12 .12 0 1 Q-.12 .12 -.84 0 Q-.12 -.12 0 -1", "#ffdd74"),
  );

function portrait(pose, alt) {
  const calm = pose === "monk" || pose === "kalm";
  const glasses = pose === "nerd" || pose === "soyjak";
  const hood = pose === "monk" || pose === "doomer";
  const closed = calm ? !alt : alt;
  let face = gloss(-30, -32) + both((s) => cheek(45 * s, 22));
  face += both((s) => {
    const x = 26 * s;
    if (pose === "wave") return s < 0 ? eye(x) : arc(x, true);
    if (closed) return arc(x, calm);
    if (pose === "smug" || pose === "chad")
      return line(`M${x - 9} 1 h18`, 4.8) + oval(x + 2, 4, 5, 6, ink) + dot(x, 3, 1.5);
    if (pose === "derp" || pose === "panik")
      return oval(x, 4, 13, 16, "white") + eye(x - (pose === "derp" ? 5 * s : 0), 5, 6, 9);
    if (pose === "doomer")
      return eye(x, 5, 7, 7) + line(`M${x - 10} 1 h20`, 5) + line(`M${x - 6} 16 h11`, 2, "#6055bc");
    return eye(x, 4, glasses ? 8 : 10.5, glasses ? 12 : 16);
  });
  if (pose === "wave") face += grin;
  if (pose === "panik")
    face +=
      oval(0, 28, 9, 12, ink) +
      line("M-40 -18 l14 -7 M40 -18 l-14 -7") +
      path("M60 -35 C55 -25 43 -13 53 -6 C62 1 76 -8 60 -35", "url(#drop)") +
      dot(55, -14, 2.4);
  if (pose === "derp")
    face +=
      group("translate(0 -2) scale(1.2)", grin) +
      path("M-2 35 Q3 28 13 31 Q16 47 5 48 Q-3 48 -2 35", "url(#tongue)");
  if (pose === "smug")
    face +=
      line("M-11 26 Q2 30 13 20 M-39 -16 L-21 -14 M18 -16 L34 -21") +
      path("M-10 51 L0 55 L10 51 L5 60 L9 67 Q0 71 -9 67 L-5 60Z", "url(#hood)");
  if (pose === "kalm" || pose === "monk") face += smile;
  if (pose === "chad")
    face +=
      path(
        "M-62 24 Q-40 41 -18 34 Q0 29 20 34 Q45 41 62 22 Q61 67 0 70 Q-57 67 -62 24",
        "url(#gold)",
      ) +
      path(
        "M-62 -23 Q-54 -61 -2 -58 Q57 -60 63 -25 Q24 -22 8 -36 Q0 -20 -26 -21 L-18 -33 Q-44 -21 -62 -23",
        "url(#gold)",
      ) +
      line("M-10 27 Q7 29 14 20 M-39 -12 L-18 -9 M18 -9 L37 -15", 5);
  if (glasses) {
    face +=
      line("M-7 2 Q0 -2 7 2 M-45 0 L-67 -7 M45 0 L67 -7", 4.2) +
      both(
        (s) =>
          `<circle cx="${s * 26}" cy="4" r="19" fill="#ecffff" fill-opacity=".16" stroke="${ink}" stroke-width="4.5"/>`,
      );
    if (pose === "nerd")
      face +=
        oval(0, 31, 12, 15, ink) +
        oval(0, 40, 7, 4, "#ff89a1") +
        both((s) => line(`M${s * 30} 26 q${s * 3} 13 ${s * 4} 25`, 5, "#a4f2ff")) +
        line("M-35 -29 L-17 -21 M35 -29 L17 -21");
    else
      face += group("translate(0 3) scale(1.35)", grin) + line("M-35 -22 L-19 -29 M35 -22 L19 -29");
  }
  if (hood) {
    face += `<rect x="-68" y="-50" width="136" height="116" rx="46" fill="none" stroke="url(#hood)" stroke-width="15"/>`;
    if (pose === "doomer")
      face +=
        path("M-72 -9 Q-66 -61 0 -58 Q68 -61 72 -9 Z", "url(#hood)") +
        line("M-68 -8 Q0 -16 68 -8", 14, "#272847") +
        line("M-10 29 q10 -3 20 0");
    else face += line("M-20 61 l-2 9 M20 61 l2 9", 3, "white");
  }
  if (pose === "wave") face += sparkle(78, -59, 11) + sparkle(93, -46, 5);
  return face;
}

const frames = [];
for (const row of [0, 1]) {
  for (const [col, pose] of poses.entries()) {
    const layer = pose === "wave" ? paws[row] : hands;
    const layers = [{ input: svg(portrait(pose, row)) }, { input: layer }];
    if (pose === "wave") {
      const beans =
        oval(0, 3, 6, 5, "#b7efff") + dot(-6, -5, 2.2) + dot(0, -7, 2.2) + dot(6, -5, 2.2);
      layers.push({
        input: svg(
          group(row ? "translate(63 -22) rotate(-11)" : "translate(82 -18) rotate(28)", beans),
        ),
      });
    }
    const art = await sharp(body).composite(layers).png().toBuffer();
    const input = await sharp(art).resize(cell).png().toBuffer();
    frames.push({ input, left: col * cell, top: row * cell });
  }
}
await sharp({
  create: { width: cell * poses.length, height: 2 * cell, channels: 4, background: "transparent" },
})
  .composite(frames)
  .webp({ quality: 95, alphaQuality: 100, effort: 6 })
  .toFile(output("src/assets/yaa.webp"));

// The launcher is a close-up of Yaa's open-eyed smile. The OS supplies the final mask.
const tile =
  `<defs>
  ${grad("sky", "#6acbff", "#414bea")}
  <radialGradient id="edge" cx="50%" cy="45%" r="65%">
    <stop stop-color="#469dff"/><stop offset=".58" stop-color="#57abff" stop-opacity=".2"/>
    <stop offset=".84" stop-color="#2e48cd" stop-opacity=".4"/><stop offset="1" stop-color="#5be6ff"/>
  </radialGradient>
  <radialGradient id="light"><stop stop-color="white" stop-opacity=".9"/><stop offset="1" stop-color="#aaf7ff" stop-opacity="0"/></radialGradient>
  <radialGradient id="bounce"><stop stop-color="#62efff"/><stop offset="1" stop-color="#5893fa" stop-opacity="0"/></radialGradient>
</defs>
<rect x="-70" y="-70" width="140" height="140" fill="url(#sky)"/>
<rect x="-70" y="-70" width="140" height="140" fill="url(#edge)"/>` +
  group("rotate(-18 -39 -58)", oval(-39, -58, 75, 38, "url(#light)")) +
  oval(-21, 75, 96, 30, "url(#bounce)") +
  oval(71, 3, 19, 78, "url(#bounce)", 0.83) +
  oval(-69, 0, 10, 70, "url(#light)", 0.55) +
  oval(0, -69, 74, 9, "url(#light)", 0.7) +
  oval(0, 69, 74, 8, "url(#bounce)", 0.85) +
  gloss(-43, -48) +
  both((s) => eye(25 * s, -5, 10.9, 17) + cheek(44 * s, 17)) +
  group("translate(0 -7)", smile);
await sharp(svg(tile, 1024, "-68 -68 136 136"))
  .removeAlpha()
  .png()
  .toFile(output("icon-art.png"));
