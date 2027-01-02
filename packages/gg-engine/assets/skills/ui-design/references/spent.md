# Spent defaults

Looks every current model already ships. Each is fine when the brief or the brand asks for it by name; otherwise it is the default, not a choice. `[V date]` marks the day the source was last read. The linter (`scripts/slop-lint.mjs`) carries the rule id in brackets.

## Colour

| Look | Typical values | Rule id | Source |
|---|---|---|---|
| Tailwind blue, indigo, violet or sky as the accent | `#3b82f6` `#2563eb` `#1d4ed8`, `#6366f1` `#4f46e5`, `#8b5cf6` `#7c3aed`, `#0ea5e9` `#0284c7` (and their v4 OKLCH twins) | `spent-accent` (OKLab ΔE ≤ 0.06) | Our evals: blue accent in 14/23 old-skill runs and 12/14 no-skill runs [V 2026-11] |
| Purple-to-blue (or indigo-to-violet) gradient | `#7c3aed → #2563eb`, `from-indigo-500 to-purple-500` | `purple-blue-gradient` | Impeccable anti-patterns [V 2026-12-05] |
| Warm cream canvas with a terracotta or clay accent and a serif display | canvas near `#f4f1ea` / `#f9f4ee`, accent near `#d97757` / `#a84811` / `#c2410c` | `cream-terracotta` | Anthropic `frontend-design`, trait 1 [V 2026-12-05]; also the worked example in the retired evidence-led-ui skill |
| Cool-grey page, white cards, blue accent (the SaaS-card kit) | `#f9fafb` / `#f3f4f6` page, `#fff` cards, `#2563eb` accent, `rgba(0,0,0,.1)` shadow | `grey-white-blue` | Anthropic trait 4 [V 2026-12-05]; our evals |
| Near-black with one acid accent | `#0b0b0b` / `#111` / `#0a0a0a` with acid green `#a3e635`, cyan `#22d3ee` or vermilion | `dark-neon` | Anthropic trait 2 [V 2026-12-05]; Impeccable "cyan-on-dark" [V 2026-12-05] |
| Pure white or pure black surfaces | `#fff`, `#000` as page or card fill | `pure-surface` | evidence-led-ui token recipes (carried over) |
| Pale same-hue badge fill under saturated text | `bg-green-100 text-green-700`, `rgba(37,99,235,.1)` + `#2563eb` | `tint-on-tint` | evidence-led-ui status rulings (carried over) |

Picking a hue because of the category (fintech blue, wellness green, eco green, luxury black and gold) is the same reflex one level up. Derive the hue from the subject's own world instead.

## Type and labels

| Look | Rule id | Source |
|---|---|---|
| Inter, Roboto, Arial, Helvetica, Open Sans, Poppins, Montserrat, Lato, Space Grotesk, or the bare system stack as the chosen face | `default-font` | Anthropic `frontend-design` ("not the default families") [V 2026-12-05] |
| Tracked-out ALL-CAPS eyebrow above headings | `eyebrow` | Anthropic trait 5; Hallmark README [V 2026-12-05] |
| One word in a headline set in italic, bold or another colour | `italic-heading` (catches italic only) | Anthropic; Hallmark ("one coloured word") [V 2026-12-05] |
| Meta strings joined with middle dots (`A · B · C`) | `middot-join` | Anthropic trait 5 [V 2026-12-05] |
| `→` appended to link and button text | `arrow-link` | Anthropic trait 5 [V 2026-12-05] |
| Gradient-filled headline text | `gradient-text` | Impeccable [V 2026-12-05] |
| Emoji as icons, bullets or status marks | `emoji-icon` | evidence-led-ui craft rulings (carried over) |
| Numbered markers (01 / 02 / 03) on content that is not a sequence | not linted | Anthropic [V 2026-12-05] |
| `WORD — fragment` labels with a spaced em dash | not linted | Anthropic trait 5 [V 2026-12-05] |

## Surfaces and motion

| Look | Rule id | Source |
|---|---|---|
| Frosted glass (`backdrop-filter: blur`) as decoration | `glass-blur` | Impeccable [V 2026-12-05] |
| Hover that lifts or scales cards and buttons | `hover-lift` | Anthropic ("hover transitions on every card") [V 2026-12-05] |
| `transition: all` (or a bare duration, which means all) | `transition-all` | evidence-led-ui craft rulings |
| Fade-and-slide-up on every section | not linted | Anthropic [V 2026-12-05] |
| Identical rounded cards, one radius on everything, same soft grey shadow | partly `grey-white-blue` | Anthropic trait 4 [V 2026-12-05] |
| Big number, small label, gradient accent as the hero | not linted | Anthropic [V 2026-12-05] |

## Sources

- Anthropic, `frontend-design` skill, github.com/anthropics/skills (calibration list of five traits; 4–6 colour plan; the "similar prompt" review). Read 5 December 2026.
- Together AI, Hallmark, github.com/nutlope/hallmark (Floor, Reflex and Finish tiers; tells such as eyebrows, tracked capitals, one coloured word). Read 5 December 2026.
- Paul Bakaus, Impeccable, github.com/pbakaus/impeccable (anti-patterns: purple-to-blue gradients, cyan-on-dark, gradient text, glassmorphism by default; a deterministic detector). Read 5 December 2026.
- GG Coder UI evals, `~/.gg/evals/evidence-led-ui` (accent hue counts per run). November 2026.

Ideas only; no wording or code is copied from these projects. Re-check this list every few months: the defaults move as models change.
