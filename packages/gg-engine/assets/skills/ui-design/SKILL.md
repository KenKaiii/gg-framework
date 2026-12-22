---
name: ui-design
description: "Use when creating, restyling or reviewing how a web or mobile UI looks, including small visual edits like a colour, font, badge or component state. Do NOT use for behaviour wiring, layout bug fixes, copy changes or CLI output."
metadata:
  version: "2026.12.05"
license: Apache-2.0. Design guidance and lint scripts, not an accessibility certification. Sources in references/spent.md.
compatibility: Scripts need Node 18+ and no packages. Screenshots need the browser tool or another renderer; report them as unverified when none is available.
---

# UI design

**Existing UI:** read neighbouring components and tokens. Match their variants, spacing, states and brand, even when they differ from new-design advice. Change only what was requested. Check the affected states; don't fix unrelated issues. Respect the requested output format, including code-only replies.

**Review only:** don't edit. Run the checks on the requested area. Lead with usability, accessibility and inaccurate content, then repeated design defaults and craft issues. Cite a file:line or screenshot and one concrete fix per finding.

## New screens and redesigns

- Design from the actual subject and brief. Pick colours, type and a distinctive detail from real materials, imagery or tools. If another product could use the design unchanged, reconsider it. Don't invent a brand when one exists.
- Define tokens first: a small OKLCH palette with paired ink colours and a clear role for each typeface. In working tools, reserve colour for actions and state; editorial and marketing pages can use larger fields. See `references/color.md` for OKLCH, dark mode and data colours.
- Avoid generic defaults like blue-on-grey cards, cream and terracotta, glass panels or hover lifts unless the brief or brand supports them. `references/spent.md` lists the patterns and exceptions.
- Build the states the flow needs, including loading, empty, error, success, disabled and interaction states. See `references/craft.md` for spacing, type, icons and motion.

## Shared checks

- Use tokens for every colour and font. In CSS use `var(--role)`; no literal colours outside token definitions. Each rule that sets a background must set its text colour too, including hover states. Measure contrast: 4.5:1 normal text, 3:1 large text and non-text. Check unresolved pairs manually.
- Use links for navigation, buttons for actions and labelled inputs. Check keyboard access, `:focus-visible` on every control, `prefers-reduced-motion` fallbacks and reflow without horizontal scrolling at 390 px. WCAG 2.2 AA is the minimum across the flow; a scanner pass is not certification. See `references/accessibility.md`.
- Never fabricate facts, endorsements, logos or metrics. Label sample data.
- Run both scripts on touched UI files and their token stylesheet (on review, the scoped UI folders and stylesheets):

```sh
node <skill root>/scripts/slop-lint.mjs <files or folders>
node <skill root>/scripts/contrast.mjs --scan <files, not folders>
```

In implementation work, fix new FAILs. `FAIL normal` alone is fine for large text (24px, or 18.66px bold). For each new REFLEX, fix it or document a specific brand or brief reason in that file, e.g. `/* ui-design: keep spent-accent — client's brand blue */`. Recheck after fixes.

For new screens, redesigns and reviews, inspect desktop (1440 px) and mobile (390 px) screenshots when possible. Reuse matching captures from a Proof. When reporting, distinguish existing issues from regressions and say what went unverified.
