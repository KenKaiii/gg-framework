---
name: ui-design
description: "Use when creating, restyling or reviewing how a web or mobile UI looks, including small visual edits like a colour, font, badge or component state. Do NOT use for behaviour wiring, layout bug fixes, copy changes or CLI output."
metadata:
  version: "2026.12.05"
license: Apache-2.0. Design guidance and lint scripts, not an accessibility certification. Sources in references/spent.md.
compatibility: Scripts need Node 18+ and no packages. Screenshots need the browser tool or another renderer; report them as unverified when none is available.
---

# UI design

Stop shipping the look every model ships. Every model has the same habits: Tailwind blue on cool grey, cream with terracotta, near-black with one neon, eyebrows, glass, hover lift. This skill makes the choices come from the subject instead, and checks the result with scripts rather than by eye.

Run scripts from the skill root directory: `node <skill root>/scripts/<name>.mjs`.

## 1. Pick the path

**Edit inside an existing UI** (a colour, font, badge, state, component or section in a product that already has a look):

1. Read the neighbouring components and the token file. Reuse their tokens, variants, spacing and states. Introduce no new look, even if the existing one is a spent default; mention it instead.
2. Make the change.
3. Run `slop-lint.mjs` and `contrast.mjs --scan` on the touched files plus the stylesheet that holds the tokens. Fix new FAILs. Findings that were already there before your edit are reported, not yours to fix.

**New screen, new product or redesign:** follow sections 2 to 5 in order.

**Review only:** section 6.

## 2. The floor

Never waived, on any path:

- Every colour and font goes through a token. No literal colours outside the token block.
- Text contrast measured: 4.5:1 normal, 3:1 large and non-text. Every rule that sets a background also sets its text colour.
- `:focus-visible` styles on every interactive element; never remove an outline without a replacement.
- Every animation has a `prefers-reduced-motion` fallback.
- No invented facts: no made-up testimonials, logos, ratings, customer counts or metrics. Sample data is labelled.
- No horizontal scroll at 390 px wide.
- Semantic controls: links navigate, buttons act, inputs have labels.
- WCAG 2.2 AA across the whole flow. Never claim conformance from a scanner pass. Details: `references/accessibility.md`.

## 3. Spent defaults

These are allowed only when the brief or the brand asks for them by name. Exact values and sources: `references/spent.md`. The linter flags each one as REFLEX.

- **Colour:** Tailwind blue, indigo, violet or sky as the accent; purple-to-blue gradients; cream canvas with a terracotta accent; cool-grey page with white cards and a blue accent; near-black with one neon; pure `#fff` or `#000` surfaces; pale same-hue badge fills. Also any hue picked because of the category (fintech blue, wellness green).
- **Type and labels:** Inter, Roboto, Arial, Helvetica, Poppins, Montserrat, Space Grotesk or the system stack as the chosen face; uppercase tracked eyebrows; one italic or coloured word in a headline; `A · B · C` meta strings; `→` glued to link text; gradient text; emoji as icons.
- **Surfaces and motion:** frosted glass; hover lift or scale; `transition: all`; fade-and-slide on every section; identical rounded cards with the same grey shadow.

## 4. New-work method

Write steps 1 to 5 down in your working notes before any code. Keep each short.

1. **Subject.** Name five concrete things from the subject's world with their real colours: materials, places, tools, printed matter, light. Write each as `<object>, <hex>`; an object you could photograph counts, "trust" and "modern" do not.
2. **The default.** Write one line describing the page you would make without thinking. That is the default, and it does not ship.
3. **Colour amount.** Working tools (dashboards, editors, admin, daily forms) use colour for state and action only. Marketing, editorial and consumer screens may let colour own whole surfaces. Say which this is.
4. **Token plan.**
   - 4 to 6 named colours, each tied to one item from step 1, with an `-ink` partner for any colour that text sits on. Neutrals lean toward a palette hue.
   - A type pairing: one family or two clearly different ones, each with a role. Not a spent face.
   - One signature element drawn from the subject (a texture, a measurement, a shape, a way of numbering) and only one.
   Build in OKLCH; `references/color.md` covers construction, dark mode, status and data colours.
5. **Mirror test.** Ask: would a similar prompt for a different product land on this same plan? If any part would, replace that part and say what changed. Then check the plan against section 3.
6. **Build.** Real content, tokens first, every state the flow needs (loading, empty, error, success, disabled, focus, hover, pressed). Craft details: `references/craft.md`.
7. **Look at it.** Capture desktop (1440 wide) and 390 px screenshots with the `browser` tool when available. Fix what looks broken. Then remove one decorative element.

## 5. Verify

Run both scripts on every file you wrote or touched, including the token stylesheet:

```sh
node <skill root>/scripts/slop-lint.mjs <files or folders>
node <skill root>/scripts/contrast.mjs --scan <files>
```

- Fix every FAIL.
- Each REFLEX finding gets a fix, or a keep comment in that file with a real reason from the brief or brand:
  `/* ui-design: keep spent-accent — brand blue #2563eb from the client's style guide */`
  "Looks clean" or "modern" is not a reason.
- Fix every contrast pair below 4.5:1 (3:1 if it is only large text or a non-text shape). Check unresolved pairs by hand.
- Re-run until clean, then report the linter's summary line and the contrast summary line verbatim, for example `slop-lint: 0 fail · 2 reflex (2 kept) · 4 files`.
- If screenshots could not be taken, say so.

Single pair check: `node <skill root>/scripts/contrast.mjs "<fg>" "<bg>"`. Hex, OKLCH and gamut for a colour: `node <skill root>/scripts/color.mjs "<colour>"`.

## 6. Review mode

1. Run `slop-lint.mjs` on the UI folders and `contrast.mjs --scan` on the stylesheets.
2. Capture desktop and 390 px screenshots when a renderer is available.
3. Report by tier, most severe first:
   - **Floor:** FAIL findings, contrast failures, keyboard, focus, reflow and invented-content problems.
   - **Reflex:** spent defaults, each with the file and line.
   - **Finish:** craft details from `references/craft.md` (rhythm, line height, icon insets, motion timing).
4. Cite file:line or screenshot for each finding and propose one direction, not a menu. Don't edit unless asked.

## Reference map

- `references/spent.md`: the dated list of spent defaults with values and sources.
- `references/color.md`: OKLCH construction, paired ink, colour amount by surface, status, dark mode, data colours.
- `references/craft.md`: control line height, focus behaviour, icons, shared rhythm, motion timings, type, copy.
- `references/accessibility.md`: the WCAG 2.2 AA floor and the no-claims rule.
