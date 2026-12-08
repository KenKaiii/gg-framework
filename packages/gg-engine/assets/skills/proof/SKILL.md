---
name: proof
description: "Show, not tell, a change a user can see: screenshots, variants, before/after, captioned recordings and Proofs for web, phone and desktop apps, when the user is away or before a PR. Do NOT use for backend-only changes."
metadata:
  version: "2026.12.08"
---

# Proof

Show, don't tell. A user who sees the screen trusts it; a user who reads "done" has to check.

## Pick the capture

| Capability | When | Why | How |
|---|---|---|---|
| Screenshot | After any change you can see, before saying done | See what the user will see | `browser` `screenshot()` / `device` `screenshot()` |
| Variants | Layout, responsiveness or theme changed; the user mentions mobile or dark mode | One capture, every state | `variants({widths: [1280, 390], schemes: ["light", "dark"]})` → one grid image |
| Before/after | Fixing a visual bug or restyling: capture **before** editing | Proves the delta | `screenshot({as: "before"})`, edit, then `compare()` |
| Skip-if-same | Polling a page while a build runs | No duplicate images or tokens | `screenshot({if_changed: true})` |
| Recording | A flow, interaction, animation or state over time; every Proof run | Static shots can't show behaviour | `record({title, steps})` … `note("Testing login")` … `stop({verdict})` |
| Proof | The user is away, before a PR, or asked; only for user-visible behaviour | One reviewable verdict | `proof({stage: "plan"})` first, then `proof({stage: verdict, steps, evidence})` |
| Live view | Never your choice: it streams whenever your browser or device is active and someone watches | They can watch or take over | Nothing to do; if the user takes over, wait |
| Test skill | After the first passing Proof in a project with no `test-this-app` skill, or when setup was hard | The next run starts fast | Ask with `ask_user`, then write `.gg/skills/test-this-app/SKILL.md` |
| Nothing | Backend-only change with no UI; a trivial edit while the user watches | Cost and noise | — |

"Away" reaches you as an environment note ("The user is away (…)"). While the user watches, screenshots are enough; no Proof unless asked or before a PR.

## Targets

- **Web page**: `browser`. Open the dev server URL (start it in the background first).
- **Phone app**: `device` on the booted iOS Simulator or Android emulator. Start the app first. `tree()` shows labelled elements; `tap("Sign in")` finds them by label.
- **Desktop app**: `device` → `devices()` lists windows → `use("App name")`. macOS needs Screen Recording and Accessibility for GG Coder; if blocked, say so plainly and fall back to describing what you checked.

## Recordings

- One recording per flow, 10–60 seconds. Start right before the first action; stop right after the result shows.
- `note()` before each meaningful step, in the user's words ("Adding a todo", not "click e12"). Notes become captions and hold the frame for a second.
- Clicks and taps draw a cursor, ripple and zoom on their own; idle stretches are cut to 0.6 s, so don't add waits for the video's sake.
- `stop({verdict: "pass" | "fail" | "partial", title, lines})` adds the end slide. A failure recording is evidence too: keep it.

## Proof workflow

1. `proof({stage: "plan", title, target, plan: [...]})` — 2–6 checks a user would care about, written before testing.
2. Run them: record the flow, `note()` each check, screenshot key states (variants when layout matters).
3. `proof({stage: "pass" | "fail" | "partial", steps: [{title, status, detail, evidence}], summary, evidence})`.
   - `pass` only when every step passed and evidence is attached. Anything else is `fail` or `partial`, said plainly.
   - Evidence is the paths the tools printed (`Saved …`, `Videos → …`).
   - `detail` says what you saw ("Dashboard shows 3 todos"), not what you did.
4. Mention the verdict in one line of your reply; the app, phone, Telegram and the PR show the rest.

Never stage a pass: don't edit test data, hide errors or skip a failing check to get one. A fail with a clear recording is more useful than a pass nobody believes.

## Test skill

After the first passing Proof (the tool says when), offer once with `ask_user` to save `.gg/skills/test-this-app/SKILL.md`. Include only what the next run needs: how to start the app (command, port, env), test accounts or how to sign in, seed data, the target (`browser` URL, simulator and bundle id, or window name) and the flows worth checking. Never write secrets into it; name where they live instead.
