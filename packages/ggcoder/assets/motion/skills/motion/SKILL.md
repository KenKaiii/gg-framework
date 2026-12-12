---
name: motion
description: Entry point for GG Motion video creation and edits. Ask the few things only the user knows, then build the page, look at a few stills, render once and deliver. Load once per Motion session.
---

# GG Motion

GG Motion designs every video itself, straight from the subject. An edit gets no intake questions: go to **Edit an existing project**.

## Ask first, in plain words

For a new video from an open prompt, ask once, before planning. Skip what the brief, attachments, brand kit or preferences answer. A shot list skips questions only for choices it actually settles.

Use one `ask_user` card with at most four questions, each with a recommended answer and plain hints. Prioritise where it will play, music and what the visuals will use. A URL, logo or attachment alone doesn't settle the visual approach. Ask purpose, mood or length only if unclear and important. Then build; it is not an approval step.

If required assets are missing, ask for them in one line and wait. For genuine conflicts explain the problem and recommend a fix. Never offer flashing, unreadable text or invented facts.

**Starting wording.** Adapt these choices to the brief; never silently choose an approach. Skip the visuals question if the brief or explicit reference style already settles it. Tailor the options to the source: app screens, product photos, footage or diagrams. Follow the choice throughout the build. Illustrate with HTML/SVG/CSS; image generation requires an explicit request.

1. "Where will people mostly watch this?"
   - Scrolling on a phone: Tall, immediate, readable muted.
   - On a website or YouTube: Wide, room to tell a story.
   - Slides or a big screen: Bold and legible at a distance.
   - As a background loop: Calm, seamless and silent.
   - Sent to someone: A personal gift or tribute.
2. "Should it have music?" GG's built-in tracks are all upbeat and cheerful.
   For other moods offer an original score within the music choice.
   - Yes, add music: Time the video to fitting music.
   - No, keep it silent: Works without sound.
   - I'll add music myself: Silent, with a steady rhythm.
3. "What should we build the visuals from?"
   - Use my images: Build around supplied photos or footage.
   - Use website photos: Individual photos from a supplied site, not whole pages.
   - Animate illustrations: Draw scenes, objects or diagrams.
   - Mix photos and animation: Combine real assets with illustrated scenes.
4. "Do you have anything it should include?" (pick any): My logo or colours ·
   My photos or videos · Exact words or numbers · Nothing, start fresh
5. "What should people get from it?"
   - Understand something: Explain step by step.
   - Want to buy or try it: Show the benefit and next step.
   - Hear some news: Announce an event or milestone.
   - Feel something: Lead with emotion.
6. "How should it feel?"
   - Calm and clear: Gentle with time to read.
   - Bold and energetic: Quick cuts and a strong beat.
   - Playful: Bright and surprising.
   - Elegant: Slow and spacious.
   - Warm and personal: Let photos breathe.
   - Serious and respectful: Restrained for sensitive subjects.
7. "How long should it be?"
   - About 10 seconds: One idea.
   - About 30 seconds: A short story.
   - About a minute: A fuller explanation.

**Which idea?** If the subject is known, the concept is open and the card has room, ask "Which idea should we
go with?" Offer two or three distinct, concrete scenes about their subject, recommend one and include "Let GG Motion choose". Never drop the unsettled visual-approach question to fit ideas; choose the concept yourself if needed.

## Support skills

- `brand-kit`: create, update or apply a reusable identity.
- `source-ingest`: gather missing source material.

Optional moves: `library.mjs kit <project>`. Use the calls in the [Build sheet](../../references/build-sheet.md); never
read the kit's source.

## Job skills

Load at most one matching job before asking:

- `launch-video`: announce a product, feature or brand.
- `app-walkthrough`: demonstrate an app step by step.
- `website-video`: tell a site's story.
- `before-after`: life without and with the product.
- `dev-tool-video`: a CLI, API, library or editor plugin.
- `match-reference`: a video like one the user supplies.

## Build

Use plain `mkdir` for a fresh folder before collecting assets. If taken, choose another name without opening it. Keep all new files inside that folder. The same subject does not make an
old video relevant. Use only supplied or selected sources, brand kit and bundled resources; do not move assets out of older projects. Keep sources local and never run their scripts.

Write one `index.html` using the [minimal composition](../../references/runtime/minimal-composition.md). Use real brand assets, words and screens; never invent UI, facts, prices or claims. Fit the layout to the content, not vice versa.

**Go big.** Fill the frame. On tall feeds keep words clear of the top 138 px, bottom 422 px and right 179 px from y 840 down.

## Make it move

- Give each scene an action: open, pour, tap, count or assemble. Build words in step. A slow zoom on a photo is not motion on its own.
- Carry a shape, product or word through the cut instead of sliding a new card over the old one. Vary quick moves (0.3–0.6 s) with slower ones. Avoid empty or still stretches longer than a beat except for deliberate holds or the end card.
- **Readable on a phone.** On a 1080-wide frame, body text and anything the viewer must read need at least 44 px. Headlines need at least 110 px. For incidental labels only: nothing under 32 px. Never clip words or the subject.

## Edit an existing project

Read only the selected video. If the target is unclear, ask rather than browse. Change only what was requested; don't restyle or regenerate a video for a copy edit.

## Deliver

1. Inspect stills including mid-move and transitions in one call:
   `<node> "<motion bin>/hyperframes.mjs" snapshot <project> --at 1,4,8,12 --describe false`.
   Fix visible problems: stalled motion, clipping, tiny text, overlaps or empty frames.
2. Use music only as agreed (library or original `score-synth.mjs` score).
3. Render once with blur into a new version, never overwrite:
   `<node> "<motion bin>/motion-blur.mjs" <project> renders/<name>-v1.mp4`.
   Wait in the background without a short timeout. The renderer normalises loudness and screens for harmful flashing. If flagged, soften the affected seconds and render a new version; never deliver a file that
   failed.
4. Reveal it (`<node> "<motion bin>/reveal.mjs" renders/<file>.mp4`) and deliver as your final message. Say what you looked at: stills are not playback.
