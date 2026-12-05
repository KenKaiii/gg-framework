# Accessibility floor

WCAG 2.2 Level AA is the minimum for every web UI and complete flow: every applicable A and AA criterion, not a chosen subset. Native apps apply WCAG2ICT plus platform guidance. Stricter project, contract or legal rules win. Accessibility is never traded for looks, scope or speed.

## Contents

1. Semantics
2. Keyboard and focus
3. Perception
4. Forms and errors
5. Responsive and resilient
6. Claims

## 1. Semantics

- Native elements first: a link navigates, a button acts. Headings, landmarks, lists, tables and labels mean what they say.
- ARIA only where native semantics fall short; custom dialogs, menus, tabs and comboboxes follow the WAI-ARIA Authoring Practices pattern and keyboard model.
- Visual, DOM, focus and reading order agree; CSS reordering never changes the task sequence.
- Declare the page language; status changes are announced (`aria-live` or role status) without stealing focus.

## 2. Keyboard and focus

- Everything works by keyboard alone, with a visible `:focus-visible` indicator at 3:1.
- Dialogs: initial focus, containment, Escape to close, background inert, focus returns to the trigger. Prefer `<dialog>` and the Popover API where support allows.
- Focused controls are never hidden under sticky headers, cookie bars or drawers.
- Every drag has a single-pointer alternative.
- Targets at least 24×24 CSS px (WCAG 2.2); aim for 44×44 on touch.

## 3. Perception

- Contrast: 4.5:1 normal text, 3:1 large text, 3:1 for control boundaries, icons, focus and meaningful graphics. Measure with `scripts/contrast.mjs`; do not judge by eye.
- Colour, shape, position or sound is never the only cue.
- Text alternatives for meaningful images; decorative images get empty `alt`.
- Motion: honour `prefers-reduced-motion`; nothing flashes more than three times a second; anything that moves for over five seconds can be paused.
- Forced-colours mode keeps controls and focus visible.

## 4. Forms and errors

- Every control has a persistent programmatic label; placeholder is never the label.
- Correct `type`, `autocomplete` and `inputmode`; paste and password managers keep working.
- Errors name the field and the fix, keep the user's input, and link or move focus to the first problem on submit.
- Don't ask again for information already given in the same flow.
- Destructive or costly actions confirm with the object and consequence named, or offer undo.

## 5. Responsive and resilient

- No horizontal scroll at 390 CSS px, and content reflows at 320 CSS px.
- Text resizes to 200% without loss.
- Long words, translated strings, RTL and missing images don't break layout; no fixed heights on content.
- Safe areas, on-screen keyboards and coarse pointers are accounted for.

## 6. Claims

Never call a UI "ADA compliant", "WCAG conformant" or "accessible" because a scanner, Lighthouse or source review passed. Automated tools find defects; they do not prove conformance. A conformance claim needs a defined scope, per-criterion evidence, manual keyboard and screen-reader testing, and, for legal claims, review by a qualified person. Report what was checked and what was not.
