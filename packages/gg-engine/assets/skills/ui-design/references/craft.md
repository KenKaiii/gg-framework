# Craft

Measured details that separate a finished interface from a generated one. Project tokens and components always win over these starting values.

## Contents

1. Controls and line height
2. Focus: pointer versus keyboard
3. Icons and insets
4. One shared rhythm
5. Motion
6. Type
7. Copy
8. Starting measurements

## 1. Controls and line height

Buttons, inputs, selects, chips, badges, tabs and table cells set `line-height` explicitly, between 1.2 and 1.35. Inheriting body 1.5 makes labels sit low; `1` removes descender space so text rides high and clips. If a fixed-height control needs a tighter value, carry the correction in split padding (bottom about 1px more than top) and comment why. Check with a label containing `gjpqy`, not by reading padding values. Flex centring cannot fix this: it centres the line box, which is what is wrong.

## 2. Focus: pointer versus keyboard

- Style `:focus-visible`, not `:focus`, so a mouse click leaves no ring behind while keyboard focus is shown at once (no transition on the ring).
- Container highlights use `:has(:focus-visible)` rather than `:focus-within`.
- Removing `outline` requires a visible replacement in the same state.
- Focus indicators meet 3:1 against adjacent colours and are not hidden by sticky headers or overlays.

## 3. Icons and insets

- One icon family per product, matched stroke and size. No emoji as icons.
- Icon-only buttons get an accessible name and a 44×44 CSS px hit area where layout permits (24×24 is the WCAG minimum).
- Select and combobox chevrons sit at a deliberate inline-end inset with text padding reserved for icon plus gap. Use logical properties so RTL works.

## 4. One shared rhythm

- Header, nav, main, footer and every full-width band share one max-width and one inline gutter token. Never retype the number.
- Stacked bands share one vertical step for top and bottom padding.
- Full-bleed backgrounds may differ; their inner content edges still align.
- Before adding a section, read what the neighbouring bands use and reuse it.

## 5. Motion

- Name transition properties; never `transition: all` or a bare duration.
- Feedback is colour, border, underline, icon fill, opacity or a restrained shadow. Cards and buttons do not lift or scale on hover.
- Durations: 70–110 ms press and toggle; 140–200 ms colour and small disclosure; 180–240 ms panels entering; 120–180 ms exits.
- Ease out on entry; no overshoot on UI state.
- One orchestrated moment beats an entrance on every section.
- `prefers-reduced-motion: reduce` removes travel, parallax and scale and keeps state changes as instant colour or opacity.

## 6. Type

- One family, or two clearly different ones. A third needs a named role.
- Weight contrast beats size contrast: 300 against 700 reads chosen, 400 against 600 reads default.
- One scale ratio (1.2, 1.25 or 1.333) across the product.
- Body measure under 75ch; display line-height 1.0–1.15, body 1.5–1.65 (serif body slightly more).
- Load only the weights used, with `font-display: swap`, and check fallback layout shift. Self-host when privacy, offline or CSP rules forbid a font CDN.

## 7. Copy

- Write from the user's side: name things by what they do, not by how the system works.
- A button says what happens ("Save changes"), and the same word follows through the flow ("Saved").
- Errors say what happened and how to fix it; empty states say what to do next.
- No em dashes in generated UI copy unless the brand already uses them.
- No invented testimonials, logos, ratings or metrics. Label sample data as sample.

## 8. Starting measurements

| Token | Value |
|---|---|
| Spacing | 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 · 96 |
| Radius | one or two steps, chosen for the subject; rails and tables usually square |
| Border | 1px hairline at the rule token; 2px only for focus and selection |
| Elevation | light: two soft shadows at 6–10% alpha; dark: lighter surface instead |
| Hit target | 44px on touch |
