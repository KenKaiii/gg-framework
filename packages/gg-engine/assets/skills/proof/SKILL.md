---
name: proof
description: "Use for requested screenshots, comparisons, recordings or Proofs, and visible changes when an environment note says the user messaged from their phone. Do NOT use for backend-only changes or routine local checks."
metadata:
  version: "2026.12.13"
---

# Proof

Make one formal Proof for visible changes only if the user explicitly asks for a Proof or the environment marks the message as sent from their paired phone. Working on a phone app, running unattended or opening a PR does not qualify. For a capture request alone, show only what was requested.

## Capture

- Web: start the dev server in the background and open it with `browser`. Phone: launch the app on the booted simulator or emulator and use `device` (`tree()`, `tap("Sign in")`). Desktop: `device` → `devices()` → `use("App name")`. Report permission gaps; macOS needs Screen Recording and Accessibility. Pause if the user takes over.
- Prefer screenshots. For a before/after comparison, take `screenshot({as: "before"})` before edits, then `compare()`. For layout or theme comparisons use `variants({widths: [1280, 390], schemes: ["light", "dark"]})`. Reuse existing captures; `screenshot({if_changed: true})` skips duplicates.
- Record video only when explicitly requested or when a phone Proof needs to show behaviour a screenshot cannot capture. Keep the clip to the relevant interaction (10–60 s): `record({title, steps})`, `note()` before each meaningful step in the user's words, `stop({verdict, title, lines})`. No artificial waits. Keep failure recordings.

## Formal Proof

1. Before testing: `proof({stage: "plan", title, target, plan})` with 2–6 user outcomes.
2. Run the checks and capture the relevant states. Screenshots alone can suffice. Never stage a pass, change test data to hide a failure or skip a failing check.
3. `proof({stage: "pass" | "fail" | "partial", steps, summary, evidence})`. Set the final `stage` to `fail` for an observed failure, `partial` for missing checks or evidence, `pass` only when every check passed with evidence. Each step needs `title`, `status`, what you observed in `detail` and applicable evidence paths printed by the tools. State the verdict in one line.
4. When prompted after the first pass, offer once via `ask_user` to save `.gg/skills/test-this-app/SKILL.md`. With approval, include startup, sign-in, test data, targets and key flows. Name where secrets live, never their values.
