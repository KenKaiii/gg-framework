# Colour

How to build a palette once the hues are chosen. This file never suggests a hue: the hue comes from the subject (see SKILL.md, "New screens and redesigns").

## Contents

1. Build in OKLCH
2. The token set
3. Paired ink on every fill
4. How much colour a screen gets
5. Status treatments
6. Dark mode
7. Data colours
8. Checks

## 1. Build in OKLCH

OKLCH lightness steps mean the same thing across hues; HSL and hex do not, which is why hand-built palettes drift. Write tokens as `oklch(L C H)`.

- High chroma at mid lightness leaves the sRGB gamut. Browsers clamp it silently, so the rendered colour and its real contrast differ from the spec. `node <skill root>/scripts/color.mjs <colour>` prints the clamped hex and warns.
- Neutrals carry a trace of a palette hue (chroma 0.005–0.02) so warm accents never sit beside cold grey text. Which hue they lean toward is a choice, not a rule.
- Base surfaces are never pure `#fff` or `#000`.

## 2. The token set

Name tokens by role, never by hue (`--signal`, not `--orange`):

- canvas, raised surface, sunken surface;
- ink, muted ink, rule (hairline);
- one to three source colours from the subject, each with an `-ink` partner for text on it;
- focus;
- status: danger, warning, success, info (only those the product uses).

Each source colour in the plan names where it came from ("clay of the studio floor", "safety-vest orange from the site photos"). A colour with no source is a default.

## 3. Paired ink on every fill

Every rule that sets a background sets its text colour in the same rule, measured against that fill, not the page. Inherited ink on a switched surface is the most common shipped contrast bug. `contrast.mjs --scan` lists rules that style text and set a fill but no colour; a fill on a wrapper with no text styles is yours to check.

## 4. How much colour a screen gets

Decide by surface type, not by a fixed percentage:

- **Working tools** (dashboards, editors, admin, forms used daily): colour marks state and action only. Surfaces stay near-neutral so status colour reads instantly.
- **Marketing, editorial, consumer and brand screens:** colour may own whole surfaces: a full-bleed band, a coloured canvas, a duotone image. Saturated surfaces still need measured ink.
- **Mixed products:** the app shell follows the working-tool rule; its landing page may not.

## 5. Status treatments

Avoid the pale same-hue fill under saturated text (`tint-on-tint`). Pick one treatment for the whole product:

- **Ink and mark:** neutral surface, ink text, a small solid mark (dot, square, 2px rule) carries the hue. Best for dense data.
- **Bordered:** no fill, 1px status-hued border, ink text.
- **Solid:** full status fill with a measured `-ink` token. Reserve for the one state that must interrupt.
- **Typographic:** no container; weight or a symbol carries the state.

Colour is never the only signal: pair it with a word, shape or position. Never combine capsule, border, glow, dot and uppercase on one badge; two at most.

## 6. Dark mode

Not an inversion. Keep each hue, move lightness and chroma:

- canvas around L 0.14–0.2 with a trace of chroma; raised surfaces get lighter (about 0.03 L per level) instead of casting shadows;
- source colours lose 0.02–0.05 chroma and gain 0.05–0.1 lightness so they don't vibrate;
- body text around L 0.9, not pure white; consider one weight step lighter;
- re-measure every pair in the dark theme; `contrast.mjs --scan` checks each theme block separately.

## 7. Data colours

- Categorical series: hues spaced at least 40° apart with similar lightness, five at most before grouping into "other".
- Sequential: one hue, lightness ramp, light = low.
- Diverging: two hues meeting at a neutral midpoint.
- Never encode meaning by red versus green alone; add labels or markers. Check series against the canvas at 3:1.

## 8. Checks

- `node <skill root>/scripts/contrast.mjs <fg> <bg>`: one pair, with normal, large and non-text verdicts.
- `node <skill root>/scripts/contrast.mjs --scan <files>`: every text-on-fill rule, per theme (files, not folders).
- `node <skill root>/scripts/color.mjs <colour>`: hex, OKLCH, gamut warning.
- 4.5:1 normal text, 3:1 large text (24px, or 18.66px bold) and non-text UI. 4.499 fails.
