# App motion

## Purpose

Preserve GG Coder's existing dense workspace and visual language. Motion should explain a change without competing with reading, scrolling, or the next interaction. These rules concern app interaction motion, not GG Motion video choreography.

- One action has one geometry owner. Keep existing duration/easing tokens in `src/App.css`; JavaScript equivalents are checked by `scripts/motion-tokens.test.mjs`.
- Existing conversation content does not enter again on Checklist return. New visible messages and streamed words use opacity, not blurred or vertically moving text.
- A reversal starts from the currently displayed geometry. Cancel the previous animation before measuring its replacement's natural destination.
- Use layout CSS pixels for keyframes. Convert viewport snapshots under CSS zoom; never mix scaled DOMRects with unscaled layout sizes.
- Reduced motion and missing animation APIs must leave the correct final geometry and working controls without a waiting interval.
- Exiting content is noninteractive immediately. Visual retention must not retain keyboard or accessibility access.
- Own and release animations, observers, and timers. No persistent animation frame loop, unbounded message-ID cache, or stale geometry snapshot.

## Motion roles and reuse map

| Role                           | Owner                                                                             | Usage and boundaries                                                                                                                                                                                                                                                                                       |
| ------------------------------ | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One-time message entrance      | `transcript-motion.ts`: `createEntranceLifetime`, `enterTranscriptRow`; `App.tsx` | Session-local high-water mark consumes eligibility before playback. Hidden arrivals settle on return. Paging and explicit question jumps retain their separate contracts.                                                                                                                                  |
| Streamed word feedback         | `useSmoothText.ts`, `StreamingMarkdown.tsx`, `Markdown.tsx`                       | Hidden/deactivated content returns fully revealed. Fresh visible growth may fade in; reading text is not blurred or scaled.                                                                                                                                                                                |
| Send/tool layout transaction   | `chat-layout-motion.ts`: `createChatLayoutMotion`; `App.tsx`                      | Capture before the update, commit final layout and scroll before paint, then translate visible rows back from their prior positions. The dock's height joins that commit; a glide in flight is retargeted, not restarted (rules below). Bounded to 80 visible rows; one expiry frame, no frame loop.       |
| Scroll intent                  | `transcript-pin.ts`; transcript effects in `App.tsx`                              | These remain the authority. Explicit sends repin; an upward user scroll releases following during replies. Unpinned layout changes preserve row/offset. Do not separately animate `scrollTop`. A follow reads scroll geometry through `chatLayout.still`, which leaves a glide running.                    |
| Composer sizing                | `composer-autosize.ts`                                                            | Empty-on-send commits the final textarea size immediately. Do not restore an independent shrink animation that competes with the chat transaction. Preserve scheduled `keepInput` and newly typed drafts.                                                                                                  |
| In-flow expansion              | `animated-height.ts`: `useAnimatedHeight`                                         | Capture displayed height before a toggle. Cancel before measuring natural height; own one reversible WAAPI animation. Pass content changes for retargeting. Used by Markdown code/output, error Details, and the queue list.                                                                               |
| Retained disclosure/list exits | `usePresenceList.ts`; `ChatErrorNotice.tsx`, `QueuedBar.tsx`                      | Stable measured shell, padding inside that shell, distinct opacity entry/exit, immediate expanded-state updates. Retained exits are inert and hidden from accessibility navigation. Do not introduce guessed maximum heights.                                                                              |
| Floating exit snapshots        | `FloatingSurface.tsx`, `view-transition.ts`, `Dropdown.tsx`                       | Keep the boundary mounted while its child becomes absent. Retain inert content only until local snapshot capture, not an arbitrary delay. Selection callbacks run once without waiting for animation. Local exits exclude the root conversation snapshot; nested updates share an existing transition.     |
| Equivalent dialog dismissal    | `Modal.tsx`, `modal-embed.tsx`: `ModalDismissButton`                              | Footer Close/Cancel shares the dismissal path with ×/Escape. Preserve focus origin/restoration, nested-dialog semantics, and embedded-page hiding. Async elicitation cancellation sends immediately and animates actual removal when it settles. Save/Confirm/navigation handoffs remain distinct actions. |
| Zoom-aware settings navigation | `SettingsTabBar.tsx`, `motion-geometry.ts`: `viewportScale`                       | Pill snapshots and label deltas use one coordinate system. Retarget/cancel pill and labels together; resize, zoom, fonts-ready placement, and cleanup remain owned. The helper measures fractional border-box width rather than relying on rounded layout width.                                           |

### Chat glide rules

The dock floats over the transcript, which reserves its height as `--dock-h`. These keep one action to one motion:

- The commit writes the dock's new height to `--dock-h` itself. Left to the dock's observer it lands a frame late: the transaction measures no movement, animates nothing, and the observer then moves every row in one frame.
- A follow never ends a glide. Strips grow and fold inside the dock over many frames, and each frame re-pins the chat; `still` only ends a glide whose row is displaced past the transcript's bottom padding, where it would stretch the scroll height.
- A second commit inside a glide's first ~100ms rescales the running animation to the new destination on the same clock (a send, then the queue strip or run start a few frames later). Restarting it stalls the rows mid-move. Later than that, a fresh ease starts.
- Every change to the rows is captured: App's `setItems` wraps the capture, so a reply's first text, a notice, a Ken or shell row, a cancelled or answered question all glide the rows they move.
- A dock step nobody captured (a Deck panel taking the message box's place, a draft wrapping onto its own row or being deleted) is caught in the dock's observer: the rows have not moved yet there, so it captures and commits instead of following. Changes under 24px are one frame of something easing and are followed as they go.
- A capture waits up to two frames for its render (a sidecar event or a timer renders in a later task). The commit starts each row from where it is displayed now, not where the capture saw it, so a waiting capture never pulls rows backwards.
- While rows are in flight the transcript carries `data-gliding`, which turns `overflow-anchor` off. Browser scroll anchoring takes a displaced row for a layout shift and scrolls to undo it after the glide; in WebKit that moved a pinned chat up by as much as 330px and unpinned it.
- The Deck itself still takes a panel's height in one frame, and the composer still snaps to one line when emptied. Both are deliberate (see `Deck.tsx`, `composer-autosize.ts`); only the chat glides.
- Dock surfaces are compared by their bottom edge. A composer that only grows upward has not moved, and translating it would bob its own content.

## The Studio (window, palette and ASCII art)

The app's look since the single-window redesign; `mockups/single-window/ascii.html` is the visual source of truth.

- Read: a desktop tool for people running several agents at once. Its one job is to show what's working, what needs you and what's done, everywhere, at a glance. Every screen is a panel in one window shape: icon rail, session sidebar, title row, panel (`AppShell.tsx`).
- Thesis: one quiet grey palette with no hard borders, where the brightest ink is kept for live work. Status is one monospace column (`StatusGlyph.tsx`: a turning dashed ring, `?`, `×`, `✓`, blank), shared by the sidebar, the title row and the deck's status line. The memorable device is ASCII text art: Home's icosahedron and dissolving phrase (vendored ascii.rest pieces in `src/vendor/ascii-rest/`), the ░▒▓ dust that fills keys on hover (`dust.ts`) and that streamed words resolve out of and the lane of ASCII ground sub-agents walk on (`AsciiLane.tsx`).
- Tokens (App.css, "Studio palette", both themes): `--glass` (window), `--panel` and `--panel-solid` (panels, and the frosts tinting toward them), `--field` / `--field-solid` (the message box; solid, so the chat never shows through), `--wash` / `--wash-strong` (faint fills), `--hairline`, `--bright` / `--on-bright` (live ink, and ink on a bright fill), plus the older surface, key and accent tokens retuned to the same greys. `--ascii` is Cascadia Code (bundled), `--sans` the system face. Studio.css holds the shell, ASCII and restyled screens; `scripts/design-tokens-css.test.mjs` guards it like the other sheets.
- Heat (`--heat`, coral; darker in light): the one hue. Fresh ink lands in it and cools to grey within a second: streamed words (`ink-cool`), the dense cells of a dust sweep, the head of the working ring, a sub-agent's beam and the critter inside it (`walkerHeat`). The only mark that keeps it is the `?` of a session that needs you. Nothing at rest is coloured, and reduced motion shows no heat. ASCII pieces get it through `ascii-heat.ts` (cells that grow denser burn coral and cool): Home's phrase and the plan-mode banner. Send is coral while there's something to send.
- Fix all's boxes (`fix-all.ts`, `FixAllDialog.tsx`, `FixesPanel.tsx`) are the Feature map's boxes: a 50-cell grid in `--ascii`, drawn in the map's inks (rule, dim, text, bright, heat). Everything the Fixes panel says lives in its box. Its **needs a look** section opens with a `├─ needs a look ─┤` divider: a row per set-aside fix (`×`) and per kept fix the map still flags (`✓`, dim), titled with its file when the title doesn't name it, over a dim reason fitted to one line. Each row is a `<button aria-expanded>` drawn as box lines that unfolds the reason to two lines at most, word-wrapped inside the rules and cut at a word with `…` (screen readers get it all); the newest 4 show, then `show all N`. The rows draw the box's sides, so a long section scrolls inside the box with its rules intact (no scroll bar, which would take cells). Hover and keyboard focus use the map node's wash inside the rules (focus adds an inset `--bright` line), never an outline across them; reduced motion drops the transition.
- The plan-mode line is PLAN MODE in the hero's lettering (`PlanModeLogo`), condensing in on a live row and dissolving into APPROVED, REVISED or SHELVED once the plan is decided (`plan-outcome.ts`); rows from history show the word settled.
- The plan-mode banner starts on the chat's left edge like every other row (`dissolve({ align: "start" })`); Home's hero and the Ken banner stay centred.
- Time markers (`TimeMarker.tsx`, `time-marker.ts`; `mockups/time-divider` "Decode"): Codex's restraint, so no time on every message. A marker sits above the first message (`Started 9:41 AM`) and above one sent 2 hours or more after the previous timed row, or on a new day (`3 hours later · 11:18 AM`); just the time when the column is narrow. It is a separator named by its words, drawn as a thin `─` rule in `--text-dim` with the words in `--text-muted`, inside the user row (`.user-turn`) so the entrance, glide and scroll anchoring move it with the row. A fresh row decodes it once with heat (`paintLevels`); history, hidden windows and reduced motion draw it settled. A row without a recorded time never gets a marker. Each message's own time (`.msg-time`, styled like the session list's `.when`) shows on hover or keyboard focus, beside your bubble and under the last of GG's replies in each turn (not every streamed segment between tool calls).
- The plan review's floor is the plan (`PlanCrew`): a numbered stake per step, a critter keeping pace with the scroll, coral footprints, the crew facing Accept or huddling at Reject, a coral `?` after a long wait, and a payoff for the decision (stakes rise and the crew beams out; or they crumble and it scatters) that plays before the review dissolves, on a timer so a hidden window never holds the decision.
- Geometry (Codex's): a 52px rail with 36px buttons under the traffic lights, a 50px title strip, a 248px session list, 12px-radius panels on an 8px inset. The conversation and the message box share one column (`--column`, 760px) and one left edge down the deck.
- Layouts (`useShell.ts`): open (rail and list), rail (list hidden by the user, or under 1000px), solo (under 640px: tiled windows). Changing layout keeps one React tree (only what surrounds the panel changes), so a resize across a breakpoint never rebuilds the chat. Breakpoints are matchMedia bands, so a drag re-renders only when one is crossed.
- macOS windows are real glass: transparent, with the system's under-window blur (`apply_mac_glass` in `windows.rs`); `--glass` is a thin tint over it. Elsewhere the glass is opaque.
- Critters are flat 9×9 silhouettes (`critter-silhouette.ts`, from the sprites' part grids by the mockup's 2×2 rule, trimmed to their bounds) drawn in the theme's ink on canvas (`CritterMark.tsx`). A project's critter walks only while one of its sessions works.
- Cross-window status comes from Rust (`window_sessions.rs`): each window reports its mode, folder, title and status; every window gets the `window-sessions` list. A sidebar click focuses the window holding a session, opens it here when this window is idle, or in a new window when it's working, so a running agent is never replaced.

### Motion

- One clock for the small canvases (`studio-ticker.ts`, ~11fps), running only while something animates, the window is in front and reduced motion is off. The exception is `PlanCrew`, which answers the pointer and the scroll directly: it runs its own rAF, only while the review is open and the window is in front. The hero's pieces run at their own rate under the same rules (`usePiece`), and Settings › Effects › Animation holds them still.
- Mid-resize (`resize-quiet.ts`, `<html data-resizing>`) loops hold still and transitions don't run, so each frame is only the new layout; nothing visible is switched off. The conversation keeps its reading place across a resize by its own scroll anchoring (`scroll-anchor.ts`), since WebKit has none, and the reading size is fixed rather than tied to the window width.
- Text resolves letter by letter: a soft-edged wipe runs left to right across each streamed word and the status label (`--dur-ink`). It only changes paint, never layout. Reduced motion shows the words at once.
- The lane opens (grid rows 0fr → 1fr), its ground rises bottom row first, each critter beams in a column of shaded blocks and starts pacing (CSS, `--loop-play-state`), and leaves the same way in reverse. Reduced motion: critters just appear and go.

## Extending an interaction

1. Identify its existing geometry owner before adding animation.
2. Capture the visible starting state before the state update; measure the natural destination only after cancelling an old override.
3. Keep callbacks, focus, and accessibility state independent of visual completion.
4. Cover reversal, content change, hidden/reactivated views, unmount, reduced motion, and missing APIs in the existing tests.
5. Verify intermediate rendered geometry, not only final DOM state or screenshots.

Do not replace genuine in-flow expansion with scaled text merely to avoid animating height. Unrelated decorative effects and established paging/jump effects are not implicitly removed by these rules.

## Verification and evidence

`scripts/check-motion-continuity.mjs` bundles the real App and isolated production components once, with production CSS and a fictional local Tauri bridge. Unknown consequential bridge calls fail visibly. It needs the existing Playwright Chromium and WebKit installations; no provider or terminal task is required.

Run the acceptance check without `--record`:

```sh
pnpm --filter gg-app exec node scripts/check-motion-continuity.mjs
```

The runner samples intermediate geometry, uses controlled animation times for reversals, and saves normal-playback recordings and screenshots. Coverage includes 1280px/640px, Checklist states and hidden streaming, send/pinning, disclosures, tool-panel changes, menu/dialog dismissal, fallback modes, and CSS zoom at 50%, 95%, 100%, 125%, 150%, and 200%. `--record` only records a baseline; it is not acceptance.

Dated evidence and finding status live in the ignored `.gg/reports/app-motion-review-2026-10-07.md` and its adjacent artifact directory. Automated passes do not override an unresolved screenshot anomaly. Browser Chromium/WebKit is not native Tauri verification: native macOS smoke, Windows WebView2, and blocking cross-platform CI remain separate release gates.
