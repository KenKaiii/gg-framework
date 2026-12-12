---
name: proof
description: "Use for requested screenshots, comparisons or recordings. Prove visible UI changes when the user is away or before a PR. Do NOT use for backend-only changes, even before a PR, or trivial edits while watched."
metadata:
  version: "2026.12.08"
---

# Proof

Only for user-visible behaviour. A formal Proof is for an away user (environment note), a PR or an explicit Proof request. Otherwise show the requested capture; a screenshot usually suffices, and a trivial watched edit needs none.

## Capture

- Web: start the dev server in the background and open it with `browser`. Phone: launch the app on the booted simulator or emulator and use `device` (`tree()`, `tap("Sign in")`). Desktop: `device` → `devices()` → `use("App name")`. Report permission gaps; macOS needs Screen Recording and Accessibility. Pause if the user takes over.
- Visual fix or restyle: `screenshot({as: "before"})` before edits, then `compare()`. For layout or theme use `variants({widths: [1280, 390], schemes: ["light", "dark"]})`. Reuse existing captures; `screenshot({if_changed: true})` skips duplicates.
- For interactions, animation and every formal Proof, record each flow from first action to result (10–60 s): `record({title, steps})`, `note()` before each meaningful step in the user's words, `stop({verdict, title, lines})`. No artificial waits. Keep failure recordings.

## Formal Proof

1. Before testing: `proof({stage: "plan", title, target, plan})` with 2–6 user outcomes.
2. Run the checks above, record the flow and capture key states. Never stage a pass, change test data to hide a failure or skip a failing check.
3. `proof({stage: "pass" | "fail" | "partial", steps, summary, evidence})`. Set the final `stage` to `fail` for an observed failure, `partial` for missing checks or evidence, `pass` only when every check passed with evidence. Each step needs `title`, `status`, what you observed in `detail` and applicable evidence paths printed by the tools. State the verdict in one line.
4. When prompted after the first pass, offer once via `ask_user` to save `.gg/skills/test-this-app/SKILL.md`. With approval, include startup, sign-in, test data, targets and key flows. Name where secrets live, never their values.
