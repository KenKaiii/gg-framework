# @kenkaiiii/ggcoder

## 9.1.1

### Patch Changes

- Load long conversations in complete pages of turns, preserve Goal worker counts across pages, and report the last run's outcome when a session reconnects.
  - @kenkaiiii/gg-ai@9.1.1
  - @kenkaiiii/gg-agent@9.1.1
  - @kenkaiiii/gg-core@9.1.1
  - @kenkaiiii/gg-engine@9.1.1
  - @kenkaiiii/gg-protocol@9.1.1

## 9.1.0

### Minor Changes

- Add optional reply previews for session notifications, keep recordings alive across tool calls, and reduce resource use from idle browser tabs and repeated session maintenance.

### Patch Changes

- @kenkaiiii/gg-ai@9.1.0
- @kenkaiiii/gg-agent@9.1.0
- @kenkaiiii/gg-core@9.1.0
- @kenkaiiii/gg-engine@9.1.0
- @kenkaiiii/gg-protocol@9.1.0

## 9.0.1

### Patch Changes

- Update the bundled GG Coder guide to explain how Home resumes work, how new sessions start, and how to move or hide live preview chat.
  - @kenkaiiii/gg-ai@9.0.1
  - @kenkaiiii/gg-agent@9.0.1
  - @kenkaiiii/gg-core@9.0.1
  - @kenkaiiii/gg-engine@9.0.1
  - @kenkaiiii/gg-protocol@9.0.1

## 9.0.0

### Major Changes

- Retire Compare proofs and the `/workspace-runs` sidecar route. Clients using `@kenkaiiii/gg-protocol` should remove imports of `WorkspaceRun`, `WorkspaceRunStart`, `WorkspaceRunRequest`, `WorkspaceRunResponse`, `WorkspaceRunSide` and `WorkspaceEvidence`. Add provider tool status and Claude Code installation, automatic fixes during `/commit`, targeted test suggestions after shell edits, and separate question wait times in session history.

### Patch Changes

- @kenkaiiii/gg-ai@9.0.0
- @kenkaiiii/gg-agent@9.0.0
- @kenkaiiii/gg-core@9.0.0
- @kenkaiiii/gg-engine@9.0.0
- @kenkaiiii/gg-protocol@9.0.0

## 8.9.0

### Minor Changes

- Let Commit use staged edits when present or all working changes otherwise, and verify the snapshot and destination before shipping.

### Patch Changes

- @kenkaiiii/gg-ai@8.9.0
- @kenkaiiii/gg-agent@8.9.0
- @kenkaiiii/gg-core@8.9.0
- @kenkaiiii/gg-engine@8.9.0
- @kenkaiiii/gg-protocol@8.9.0

## 8.8.0

### Minor Changes

- Add per-turn Git review, selected staged commits, merge impact checks, model comparisons and queued follow-ups. Attach saved conversation turns, annotate live previews and investigate GitHub issues in read-only sessions. Fix GLM-5.4 requests when thinking is off.

### Patch Changes

- @kenkaiiii/gg-ai@8.8.0
- @kenkaiiii/gg-agent@8.8.0
- @kenkaiiii/gg-core@8.8.0
- @kenkaiiii/gg-engine@8.8.0
- @kenkaiiii/gg-protocol@8.8.0

## 8.7.12

### Patch Changes

- Keep queued pull request answers attached to the right message when a session reopens, and distinguish standalone Git actions from the agent's replies.
  - @kenkaiiii/gg-ai@8.7.12
  - @kenkaiiii/gg-agent@8.7.12
  - @kenkaiiii/gg-core@8.7.12
  - @kenkaiiii/gg-engine@8.7.12
  - @kenkaiiii/gg-protocol@8.7.12

## 8.7.11

### Patch Changes

- Keep live preview edits in sync when apps have their own WebSockets, and retry interrupted OpenAI replies without losing the text already received.
  - @kenkaiiii/gg-ai@8.7.11
  - @kenkaiiii/gg-agent@8.7.11
  - @kenkaiiii/gg-core@8.7.11
  - @kenkaiiii/gg-engine@8.7.11
  - @kenkaiiii/gg-protocol@8.7.11

## 8.7.10

### Patch Changes

- Retry repeated connection failures on a fresh connection for the affected chat without interrupting other sessions, and log the underlying network error code when available.
  - @kenkaiiii/gg-ai@8.7.10
  - @kenkaiiii/gg-agent@8.7.10
  - @kenkaiiii/gg-core@8.7.10
  - @kenkaiiii/gg-engine@8.7.10
  - @kenkaiiii/gg-protocol@8.7.10

## 8.7.9

### Patch Changes

- Update the bundled GG Coder guide to explain Back and Forward, returning to your reading position, jumping to earlier prompts and opening the side panel.
  - @kenkaiiii/gg-ai@8.7.9
  - @kenkaiiii/gg-agent@8.7.9
  - @kenkaiiii/gg-core@8.7.9
  - @kenkaiiii/gg-engine@8.7.9
  - @kenkaiiii/gg-protocol@8.7.9

## 8.7.8

### Patch Changes

- Fix saved session titles across reopens and compaction, use Ollama's actual context size before a run, and retry replies that spent their entire output limit on reasoning.
  - @kenkaiiii/gg-ai@8.7.8
  - @kenkaiiii/gg-agent@8.7.8
  - @kenkaiiii/gg-core@8.7.8
  - @kenkaiiii/gg-engine@8.7.8
  - @kenkaiiii/gg-protocol@8.7.8

## 8.7.7

### Patch Changes

- Fix session titles showing hidden notes, and reopened sessions losing or misreporting running commands, images and sub-agents
  - @kenkaiiii/gg-ai@8.7.7
  - @kenkaiiii/gg-agent@8.7.7
  - @kenkaiiii/gg-core@8.7.7
  - @kenkaiiii/gg-engine@8.7.7
  - @kenkaiiii/gg-protocol@8.7.7

## 8.7.6

### Patch Changes

- TLDR mode keeps its rules after compaction, on reopened chats and through long runs, and caps replies at 80 words. On a Claude subscription, hidden progress reminders and setting notes no longer trigger a second reply that repeats the first.
  - @kenkaiiii/gg-ai@8.7.6
  - @kenkaiiii/gg-agent@8.7.6
  - @kenkaiiii/gg-core@8.7.6
  - @kenkaiiii/gg-engine@8.7.6
  - @kenkaiiii/gg-protocol@8.7.6

## 8.7.5

### Patch Changes

- Fix compactions that fail never reporting that they ended, which left hosts showing them as still running, and stop the Telegram and agent-home modes announcing a skipped or failed compaction as done.
  - @kenkaiiii/gg-ai@8.7.5
  - @kenkaiiii/gg-agent@8.7.5
  - @kenkaiiii/gg-core@8.7.5
  - @kenkaiiii/gg-engine@8.7.5
  - @kenkaiiii/gg-protocol@8.7.5

## 8.7.4

### Patch Changes

- Plan mode allows many more safe read-only commands and blocks ones that could write. Repeat type checks on clean files answer quickly, long command output keeps its errors, Claude web search is faster, and questions wait 30 minutes for an answer.
  - @kenkaiiii/gg-ai@8.7.4
  - @kenkaiiii/gg-agent@8.7.4
  - @kenkaiiii/gg-core@8.7.4
  - @kenkaiiii/gg-engine@8.7.4
  - @kenkaiiii/gg-protocol@8.7.4

## 8.7.3

### Patch Changes

- Honor risky-step approvals that arrive after the deadline and tell the captain how the step went, and end Claude Code runs that take in more than 64 messages
  - @kenkaiiii/gg-ai@8.7.3
  - @kenkaiiii/gg-agent@8.7.3
  - @kenkaiiii/gg-core@8.7.3
  - @kenkaiiii/gg-engine@8.7.3
  - @kenkaiiii/gg-protocol@8.7.3

## 8.7.2

### Patch Changes

- Clearer messages when a branch can't be switched because other windows share the folder, and updated in-app guide pages for Branches, Brain and Added folders.
  - @kenkaiiii/gg-ai@8.7.2
  - @kenkaiiii/gg-agent@8.7.2
  - @kenkaiiii/gg-core@8.7.2
  - @kenkaiiii/gg-engine@8.7.2
  - @kenkaiiii/gg-protocol@8.7.2

## 8.7.1

### Patch Changes

- Play approvals now read saved scripts, package scripts and make or just targets before a coder runs them, cover upgrades, and stop helper agents from taking risky steps. Files changed by shell commands get the same diagnostics and review tracking as edits. Strip unreadable citation codes from OpenAI replies, and tighten the agent prompts and bundled skills.
  - @kenkaiiii/gg-ai@8.7.1
  - @kenkaiiii/gg-agent@8.7.1
  - @kenkaiiii/gg-core@8.7.1
  - @kenkaiiii/gg-engine@8.7.1
  - @kenkaiiii/gg-protocol@8.7.1

## 8.7.0

### Minor Changes

- Add Claude Opus 5.6 and Sonnet 5.6 with adaptive thinking, and offer a safe return to the default branch after a pull request merges without losing your conversation or draft.

### Patch Changes

- @kenkaiiii/gg-ai@8.7.0
- @kenkaiiii/gg-agent@8.7.0
- @kenkaiiii/gg-core@8.7.0
- @kenkaiiii/gg-engine@8.7.0
- @kenkaiiii/gg-protocol@8.7.0

## 8.6.4

### Patch Changes

- Check shared or copied code for the same bug, investigate unexpected results even when tests pass, and ground project advice in the code.
  - @kenkaiiii/gg-ai@8.6.4
  - @kenkaiiii/gg-agent@8.6.4
  - @kenkaiiii/gg-core@8.6.4
  - @kenkaiiii/gg-engine@8.6.4
  - @kenkaiiii/gg-protocol@8.6.4

## 8.6.3

### Patch Changes

- Let large tool calls finish when providers stream more than 20,000 small chunks. If input is too large or repeatedly empty, ask for smaller steps on retry and never execute the discarded call.
  - @kenkaiiii/gg-ai@8.6.3
  - @kenkaiiii/gg-agent@8.6.3
  - @kenkaiiii/gg-core@8.6.3
  - @kenkaiiii/gg-engine@8.6.3
  - @kenkaiiii/gg-protocol@8.6.3

## 8.6.2

### Patch Changes

- Preserve bold text, lists, headings and inline code around completed plan steps in live and reopened conversations.
  - @kenkaiiii/gg-ai@8.6.2
  - @kenkaiiii/gg-agent@8.6.2
  - @kenkaiiii/gg-core@8.6.2
  - @kenkaiiii/gg-engine@8.6.2
  - @kenkaiiii/gg-protocol@8.6.2

## 8.6.1

### Patch Changes

- Fix session-switch flicker by including the saved model, reasoning level and active branch’s context usage in session listings and live activity in history previews.
  - @kenkaiiii/gg-ai@8.6.1
  - @kenkaiiii/gg-agent@8.6.1
  - @kenkaiiii/gg-core@8.6.1
  - @kenkaiiii/gg-engine@8.6.1
  - @kenkaiiii/gg-protocol@8.6.1

## 8.6.0

### Minor Changes

- Remember the model and reasoning level for each Code session, start new sessions with the project's last model pick, and show live task progress as soon as a conversation opens.

### Patch Changes

- @kenkaiiii/gg-ai@8.6.0
- @kenkaiiii/gg-agent@8.6.0
- @kenkaiiii/gg-core@8.6.0
- @kenkaiiii/gg-engine@8.6.0
- @kenkaiiii/gg-protocol@8.6.0

## 8.5.0

### Minor Changes

- Add live Done, Now and Next updates for longer Code tasks, with progress history that survives reconnects and Autopilot corrections without filling the chat.

### Patch Changes

- @kenkaiiii/gg-ai@8.5.0
- @kenkaiiii/gg-agent@8.5.0
- @kenkaiiii/gg-core@8.5.0
- @kenkaiiii/gg-engine@8.5.0
- @kenkaiiii/gg-protocol@8.5.0

## 8.4.2

### Patch Changes

- Restore MCP tools in open sessions when a server reconnects, clarify connection errors, and improve follow-through on unfinished tasks.
  - @kenkaiiii/gg-ai@8.4.2
  - @kenkaiiii/gg-agent@8.4.2
  - @kenkaiiii/gg-core@8.4.2
  - @kenkaiiii/gg-engine@8.4.2
  - @kenkaiiii/gg-protocol@8.4.2

## 8.4.1

### Patch Changes

- Update the bundled guide to explain how chat displays equations, invalid TeX and file type icons.
  - @kenkaiiii/gg-ai@8.4.1
  - @kenkaiiii/gg-agent@8.4.1
  - @kenkaiiii/gg-core@8.4.1
  - @kenkaiiii/gg-engine@8.4.1
  - @kenkaiiii/gg-protocol@8.4.1

## 8.4.0

### Minor Changes

- Add native web search with clickable citations on ChatGPT plans, fall back to built-in search when unavailable, and reuse identical lookups within a session.

### Patch Changes

- @kenkaiiii/gg-ai@8.4.0
- @kenkaiiii/gg-agent@8.4.0
- @kenkaiiii/gg-core@8.4.0
- @kenkaiiii/gg-engine@8.4.0
- @kenkaiiii/gg-protocol@8.4.0

## 8.3.2

### Patch Changes

- Fix resuming the same Chat conversation after an agent handoff or compaction, including when switching between desktop and phone.
  - @kenkaiiii/gg-ai@8.3.2
  - @kenkaiiii/gg-agent@8.3.2
  - @kenkaiiii/gg-core@8.3.2
  - @kenkaiiii/gg-engine@8.3.2
  - @kenkaiiii/gg-protocol@8.3.2

## 8.3.1

### Patch Changes

- Prevent duplicate imports by showing only saved GG Coder conversations in project history, search and resume suggestions. Previously imported Claude Code and Codex conversations remain available.
  - @kenkaiiii/gg-ai@8.3.1
  - @kenkaiiii/gg-agent@8.3.1
  - @kenkaiiii/gg-core@8.3.1
  - @kenkaiiii/gg-engine@8.3.1
  - @kenkaiiii/gg-protocol@8.3.1

## 8.3.0

### Minor Changes

- Add audio and video analysis for GPT-6.3 Astra and Astra Fast with an OpenAI API key, restore original queued attachments on Stop, and preserve conversation history across reconnects and compaction.

### Patch Changes

- @kenkaiiii/gg-ai@8.3.0
- @kenkaiiii/gg-agent@8.3.0
- @kenkaiiii/gg-core@8.3.0
- @kenkaiiii/gg-engine@8.3.0
- @kenkaiiii/gg-protocol@8.3.0

## 8.2.0

### Minor Changes

- Keep OpenAI GPT chats in the prompt cache for their whole length, so long sessions cost less and reply faster; show a warning in the chat when a provider's prompt cache keeps missing; add provider cache contracts and `pnpm cache:check`, a live prompt-cache check per signed-in provider

### Patch Changes

- @kenkaiiii/gg-ai@8.2.0
- @kenkaiiii/gg-agent@8.2.0
- @kenkaiiii/gg-core@8.2.0
- @kenkaiiii/gg-engine@8.2.0
- @kenkaiiii/gg-protocol@8.2.0

## 8.1.7

### Patch Changes

- Fix long sessions' `/history` reply being cut into `[TRUNCATED]` rows, which crashed the desktop app's tool blocks; update the gg-guide for the tray's new mode items and the removed Remote toggle
  - @kenkaiiii/gg-ai@8.1.7
  - @kenkaiiii/gg-agent@8.1.7
  - @kenkaiiii/gg-core@8.1.7
  - @kenkaiiii/gg-engine@8.1.7
  - @kenkaiiii/gg-protocol@8.1.7

## 8.1.6

### Patch Changes

- Update the gg-guide skill's Sound setting for the new drag-to-reorder sounds.
  - @kenkaiiii/gg-ai@8.1.6
  - @kenkaiiii/gg-agent@8.1.6
  - @kenkaiiii/gg-core@8.1.6
  - @kenkaiiii/gg-engine@8.1.6
  - @kenkaiiii/gg-protocol@8.1.6

## 8.1.5

### Patch Changes

- Update the gg-guide skill for the rail's What's new key, drag-to-reorder sidebar sections and projects, Home's list staying beside opened sessions, and the tray's Quit GG Coder item.
  - @kenkaiiii/gg-ai@8.1.5
  - @kenkaiiii/gg-agent@8.1.5
  - @kenkaiiii/gg-core@8.1.5
  - @kenkaiiii/gg-engine@8.1.5
  - @kenkaiiii/gg-protocol@8.1.5

## 8.1.4

### Patch Changes

- Update the gg-guide skill for GG Home's per-mode sidebar and instant session deletes
  - @kenkaiiii/gg-ai@8.1.4
  - @kenkaiiii/gg-agent@8.1.4
  - @kenkaiiii/gg-core@8.1.4
  - @kenkaiiii/gg-engine@8.1.4
  - @kenkaiiii/gg-protocol@8.1.4

## 8.1.3

### Patch Changes

- Fix OpenAI cache reporting and custom-endpoint cache health, make background task alerts reliable after exits and stops, and trim system and tool prompts.
  - @kenkaiiii/gg-ai@8.1.3
  - @kenkaiiii/gg-agent@8.1.3
  - @kenkaiiii/gg-core@8.1.3
  - @kenkaiiii/gg-engine@8.1.3
  - @kenkaiiii/gg-protocol@8.1.3

## 8.1.2

### Patch Changes

- Updated dependencies
  - @kenkaiiii/gg-engine@8.1.2
  - @kenkaiiii/gg-ai@8.1.2
  - @kenkaiiii/gg-agent@8.1.2
  - @kenkaiiii/gg-core@8.1.2
  - @kenkaiiii/gg-protocol@8.1.2

## 8.1.1

### Patch Changes

- Limit automatic Proof reports for visible changes to requests from paired phones. Other sessions can still request a Proof explicitly.
  - @kenkaiiii/gg-ai@8.1.1
  - @kenkaiiii/gg-agent@8.1.1
  - @kenkaiiii/gg-core@8.1.1
  - @kenkaiiii/gg-engine@8.1.1
  - @kenkaiiii/gg-protocol@8.1.1

## 8.1.0

### Minor Changes

- Keep conversation history across compaction and resume, let the Play captain stop individual jobs without dropping queued messages, and add native macOS window recording.

### Patch Changes

- @kenkaiiii/gg-ai@8.1.0
- @kenkaiiii/gg-agent@8.1.0
- @kenkaiiii/gg-core@8.1.0
- @kenkaiiii/gg-engine@8.1.0
- @kenkaiiii/gg-protocol@8.1.0

## 8.0.0

### Major Changes

- Remove the `/steroids` command and `steroids` tool, and retire XP, Scorecard and trophies. Drop references to the progress and trophy types in `@kenkaiiii/gg-protocol` and the `progressFile`, `progressBackupFile` and `trophiesFile` fields returned by `getAppPaths()`. Session listings now include an optional `createdMs` for sorting by start time.

### Patch Changes

- @kenkaiiii/gg-ai@8.0.0
- @kenkaiiii/gg-agent@8.0.0
- @kenkaiiii/gg-core@8.0.0
- @kenkaiiii/gg-engine@8.0.0
- @kenkaiiii/gg-protocol@8.0.0

## 7.16.1

### Patch Changes

- Fix Claude Code sign-in when Claude Code prints a short authorize link, and update the gg-guide skill for the Tools popover, Double-check and the Background tasks panel.
  - @kenkaiiii/gg-ai@7.16.1
  - @kenkaiiii/gg-agent@7.16.1
  - @kenkaiiii/gg-core@7.16.1
  - @kenkaiiii/gg-engine@7.16.1
  - @kenkaiiii/gg-protocol@7.16.1

## 7.16.0

### Minor Changes

- Add GPT-6.3 Astra, queued-message steer/send-now controls, model-switch markers, and app support for the waiting strip, reasoning slider and selection quoting

### Patch Changes

- @kenkaiiii/gg-ai@7.16.0
- @kenkaiiii/gg-agent@7.16.0
- @kenkaiiii/gg-core@7.16.0
- @kenkaiiii/gg-engine@7.16.0
- @kenkaiiii/gg-protocol@7.16.0

## 7.15.0

### Minor Changes

- Add TLDR mode for short Code replies, side-panel Git pane sidecar support (worktree branch on sessions), and steering polls that defer context-only notes at turn end

### Patch Changes

- @kenkaiiii/gg-ai@7.15.0
- @kenkaiiii/gg-agent@7.15.0
- @kenkaiiii/gg-core@7.15.0
- @kenkaiiii/gg-engine@7.15.0
- @kenkaiiii/gg-protocol@7.15.0

## 7.14.3

### Patch Changes

- Find opensrc in the packed Windows sidecar runtime, push phone notifications only for Play sessions, and stream proof recordings to the phone in parts.
  - @kenkaiiii/gg-ai@7.14.3
  - @kenkaiiii/gg-agent@7.14.3
  - @kenkaiiii/gg-core@7.14.3
  - @kenkaiiii/gg-engine@7.14.3
  - @kenkaiiii/gg-protocol@7.14.3

## 7.14.2

### Patch Changes

- Remove Telegram voice-note transcription and its heavy onnxruntime/transformers dependencies, shrinking installs and the desktop sidecar.
  - @kenkaiiii/gg-ai@7.14.2
  - @kenkaiiii/gg-agent@7.14.2
  - @kenkaiiii/gg-core@7.14.2
  - @kenkaiiii/gg-engine@7.14.2
  - @kenkaiiii/gg-protocol@7.14.2

## 7.14.1

### Patch Changes

- Keep Play coders listed while they still run or ask after their job ends, and push a phone notification for every finished run
  - @kenkaiiii/gg-ai@7.14.1
  - @kenkaiiii/gg-agent@7.14.1
  - @kenkaiiii/gg-core@7.14.1
  - @kenkaiiii/gg-engine@7.14.1
  - @kenkaiiii/gg-protocol@7.14.1

## 7.14.0

### Minor Changes

- Add encrypted push notifications for paired phones (per-phone push key and prefs in the phone bridge) and the new dot-face CLI banner

### Patch Changes

- @kenkaiiii/gg-ai@7.14.0
- @kenkaiiii/gg-agent@7.14.0
- @kenkaiiii/gg-core@7.14.0
- @kenkaiiii/gg-engine@7.14.0
- @kenkaiiii/gg-protocol@7.14.0

## 7.13.3

### Patch Changes

- Update the gg-guide sidebar docs: Now keeps sessions for 2 hours after they were last worked in, and the open session moves there as soon as you send it something.
  - @kenkaiiii/gg-ai@7.13.3
  - @kenkaiiii/gg-agent@7.13.3
  - @kenkaiiii/gg-core@7.13.3
  - @kenkaiiii/gg-engine@7.13.3
  - @kenkaiiii/gg-protocol@7.13.3

## 7.13.2

### Patch Changes

- Let a paired phone start a New session and list or delete a Play captain's memory entries.
  - @kenkaiiii/gg-ai@7.13.2
  - @kenkaiiii/gg-agent@7.13.2
  - @kenkaiiii/gg-core@7.13.2
  - @kenkaiiii/gg-engine@7.13.2
  - @kenkaiiii/gg-protocol@7.13.2

## 7.13.1

### Patch Changes

- Show messages sent from a paired phone live in the desktop window: the phone bridge marks them as the phone's, and the sidecar announces them with a `phone_prompt` event.
  - @kenkaiiii/gg-ai@7.13.1
  - @kenkaiiii/gg-agent@7.13.1
  - @kenkaiiii/gg-core@7.13.1
  - @kenkaiiii/gg-engine@7.13.1
  - @kenkaiiii/gg-protocol@7.13.1

## 7.13.0

### Minor Changes

- Play captains now keep a per-channel memory plus shared facts about you and a work log, channels get per-kind approval switches and "This job" approvals for risky steps, and two GG Coders on one computer no longer drop each other's paired phones.

### Patch Changes

- @kenkaiiii/gg-ai@7.13.0
- @kenkaiiii/gg-agent@7.13.0
- @kenkaiiii/gg-core@7.13.0
- @kenkaiiii/gg-engine@7.13.0
- @kenkaiiii/gg-protocol@7.13.0

## 7.12.0

### Patch Changes

- Play: a captain or coder row now updates to Thinking or Idle the moment its turn starts or ends, so the app's sidebar status stays live.
- Updated dependencies [4aea059]
- Updated dependencies [b6d2b90]
  - @kenkaiiii/gg-engine@7.12.0
  - @kenkaiiii/gg-ai@7.12.0
  - @kenkaiiii/gg-agent@7.12.0
  - @kenkaiiii/gg-core@7.12.0
  - @kenkaiiii/gg-protocol@7.12.0

## 7.11.0

### Minor Changes

- Add the app sidecar's phone bridge: pair GG Coder Mobile by QR code over an end-to-end encrypted relay, list paired phones with live connection status, and drive sessions from the phone. GG now defaults to CLAUDE.md for project instructions (feature map rules, Initialize Git and /init), falling back to an existing AGENTS.md.

### Patch Changes

- @kenkaiiii/gg-ai@7.11.0
- @kenkaiiii/gg-agent@7.11.0
- @kenkaiiii/gg-core@7.11.0
- @kenkaiiii/gg-engine@7.11.0
- @kenkaiiii/gg-protocol@7.11.0

## 7.10.0

### Minor Changes

- Add Proofs (screenshots, recordings and verdicts for visible changes), the device tool for phones and desktop windows, MCP import from other apps, and a per-project switch to leave project knowledge out of prompts.

### Patch Changes

- @kenkaiiii/gg-ai@7.10.0
- @kenkaiiii/gg-agent@7.10.0
- @kenkaiiii/gg-core@7.10.0
- @kenkaiiii/gg-engine@7.10.0
- @kenkaiiii/gg-protocol@7.10.0

## 7.9.1

### Patch Changes

- Code sessions now get the rich reply formatting guide (tables, mermaid, charts, html, math)
  - @kenkaiiii/gg-ai@7.9.1
  - @kenkaiiii/gg-agent@7.9.1
  - @kenkaiiii/gg-core@7.9.1
  - @kenkaiiii/gg-engine@7.9.1
  - @kenkaiiii/gg-protocol@7.9.1

## 7.9.0

### Minor Changes

- Add Play channels (captains, per-project coders, CI/PR watchers and approval-gated risky steps), a `/skills` route for the `$` skill picker, restored tool blocks in history, and Gemini 4 model updates; remove Project Health.

### Patch Changes

- @kenkaiiii/gg-ai@7.9.0
- @kenkaiiii/gg-agent@7.9.0
- @kenkaiiii/gg-core@7.9.0
- @kenkaiiii/gg-engine@7.9.0
- @kenkaiiii/gg-protocol@7.9.0

## 7.8.1

### Patch Changes

- Faster project and session listing, hand-edited mcp.json and new skills reach open sessions, compaction keeps the last reply, and closing a session stops MCP servers still connecting
  - @kenkaiiii/gg-ai@7.8.1
  - @kenkaiiii/gg-agent@7.8.1
  - @kenkaiiii/gg-core@7.8.1
  - @kenkaiiii/gg-engine@7.8.1
  - @kenkaiiii/gg-protocol@7.8.1

## 7.8.0

### Minor Changes

- Add the ui-design skill (color, contrast and slop-lint scripts) and a history-preview route that lets the app show a saved session instantly, including any interrupted-run notice

### Patch Changes

- @kenkaiiii/gg-ai@7.8.0
- @kenkaiiii/gg-agent@7.8.0
- @kenkaiiii/gg-core@7.8.0
- @kenkaiiii/gg-engine@7.8.0
- @kenkaiiii/gg-protocol@7.8.0

## 7.7.6

### Patch Changes

- Session lists now include each session's last-active time (`lastActiveMs`), so the desktop sidebar can group recent work, and the in-app guide covers the new sidebar layout.
  - @kenkaiiii/gg-ai@7.7.6
  - @kenkaiiii/gg-agent@7.7.6
  - @kenkaiiii/gg-core@7.7.6
  - @kenkaiiii/gg-engine@7.7.6
  - @kenkaiiii/gg-protocol@7.7.6

## 7.7.5

### Patch Changes

- Document the desktop app's close guard and hold-⌘Q-to-quit in the gg-guide skill
  - @kenkaiiii/gg-ai@7.7.5
  - @kenkaiiii/gg-agent@7.7.5
  - @kenkaiiii/gg-core@7.7.5
  - @kenkaiiii/gg-engine@7.7.5
  - @kenkaiiii/gg-protocol@7.7.5

## 7.7.4

### Patch Changes

- Update the in-app guide for the redesigned sidebar: the mode name beside the sidebar toggle and an always-open session search.
  - @kenkaiiii/gg-ai@7.7.4
  - @kenkaiiii/gg-agent@7.7.4
  - @kenkaiiii/gg-core@7.7.4
  - @kenkaiiii/gg-engine@7.7.4
  - @kenkaiiii/gg-protocol@7.7.4

## 7.7.3

### Patch Changes

- Update the GG Coder guide for the + new-item button on the icon rail and sidebar-only session search.
  - @kenkaiiii/gg-ai@7.7.3
  - @kenkaiiii/gg-agent@7.7.3
  - @kenkaiiii/gg-core@7.7.3
  - @kenkaiiii/gg-engine@7.7.3
  - @kenkaiiii/gg-protocol@7.7.3

## 7.7.2

### Patch Changes

- Background commands left running after a crash or force quit are now recorded and cleaned up. The daemon and subagent workers start lighter: the TypeScript compiler and the Claude agent SDK load on first use. A stopped run now records how it was stopped, and a session's run state is restored when it is reopened.
  - @kenkaiiii/gg-ai@7.7.2
  - @kenkaiiii/gg-agent@7.7.2
  - @kenkaiiii/gg-core@7.7.2
  - @kenkaiiii/gg-engine@7.7.2
  - @kenkaiiii/gg-protocol@7.7.2

## 7.7.1

### Patch Changes

- Republish 7.7.0's changes: the registry held 7.7.0 back, so it never went live.
  - @kenkaiiii/gg-ai@7.7.1
  - @kenkaiiii/gg-agent@7.7.1
  - @kenkaiiii/gg-core@7.7.1
  - @kenkaiiii/gg-engine@7.7.1
  - @kenkaiiii/gg-protocol@7.7.1

## 7.7.0

### Minor Changes

- Open saved sessions about twice as fast (parallel git reads, a skipped git probe outside repos, a cached `/history` preview and a kept-alive Feature map), keep archived sessions archived when opened, stop re-archiving from corrupting stored images, and start each app mode straight into work.

### Patch Changes

- @kenkaiiii/gg-ai@7.7.0
- @kenkaiiii/gg-agent@7.7.0
- @kenkaiiii/gg-core@7.7.0
- @kenkaiiii/gg-engine@7.7.0
- @kenkaiiii/gg-protocol@7.7.0

## 7.6.0

### Minor Changes

- Chat messages record when they were sent, and old conversations and uploads move to a 7-day trash instead of being deleted. Fix all keeps a fix the map still flags with a note instead of retrying it blindly, counts tests named after a file, stops flagging config files and entry points as untested, accepts a `:focus-visible` ring on any matching class, and runs a subproject's own checks when the root's checks don't reach it.

### Patch Changes

- @kenkaiiii/gg-ai@7.6.0
- @kenkaiiii/gg-agent@7.6.0
- @kenkaiiii/gg-core@7.6.0
- @kenkaiiii/gg-engine@7.6.0
- @kenkaiiii/gg-protocol@7.6.0

## 7.5.0

### Minor Changes

- Live preview keeps itself current: web pages reload or hot-reload on their own, project folders are served directly with no file server, phone apps show from the iOS Simulator or Android emulator, native apps rebuild after each change and command-line apps re-run with their output shown. Fix all can be hidden while it starts and folds a failing check's output away.

### Patch Changes

- @kenkaiiii/gg-ai@7.5.0
- @kenkaiiii/gg-agent@7.5.0
- @kenkaiiii/gg-core@7.5.0
- @kenkaiiii/gg-engine@7.5.0
- @kenkaiiii/gg-protocol@7.5.0

## 7.4.1

### Patch Changes

- A resumed Fix all run no longer shows as interrupted after it finishes: its journal writes now land in order, so a slow save (a retried rename on Windows) can't put back a stale "running" copy after the run removed it.
  - @kenkaiiii/gg-ai@7.4.1
  - @kenkaiiii/gg-agent@7.4.1
  - @kenkaiiii/gg-core@7.4.1
  - @kenkaiiii/gg-engine@7.4.1
  - @kenkaiiii/gg-protocol@7.4.1

## 7.4.0

### Minor Changes

- Run Fix all on a new branch in its own worktree and background session, so the project's folder and branch are never touched and every session of the repository can keep working, see the run and control it (#182). A session's activity bar also keeps its elapsed time, tokens and current step when you switch back to it.

### Patch Changes

- @kenkaiiii/gg-ai@7.4.0
- @kenkaiiii/gg-agent@7.4.0
- @kenkaiiii/gg-core@7.4.0
- @kenkaiiii/gg-engine@7.4.0
- @kenkaiiii/gg-protocol@7.4.0

## 7.3.1

### Patch Changes

- Stop forcing more turns once the model answers the pre-stop gates without acting: a run whose helper agent never settled could keep replying "verified, no further changes" indefinitely (#180).
  - @kenkaiiii/gg-ai@7.3.1
  - @kenkaiiii/gg-agent@7.3.1
  - @kenkaiiii/gg-core@7.3.1
  - @kenkaiiii/gg-engine@7.3.1
  - @kenkaiiii/gg-protocol@7.3.1

## 7.3.0

### Minor Changes

- Add the Feature map: the engine maps a project's features, measures each one (oversized files, complex functions, untested hotspots, copy-paste, dead code, accessibility and more) and keeps the findings live as the agent edits, served to the app through new sidecar routes.

### Patch Changes

- @kenkaiiii/gg-ai@7.3.0
- @kenkaiiii/gg-agent@7.3.0
- @kenkaiiii/gg-core@7.3.0
- @kenkaiiii/gg-engine@7.3.0
- @kenkaiiii/gg-protocol@7.3.0

## 7.2.0

### Minor Changes

- Add session paging and search for the app sidebar and project picker

### Patch Changes

- @kenkaiiii/gg-ai@7.2.0
- @kenkaiiii/gg-agent@7.2.0
- @kenkaiiii/gg-core@7.2.0
- @kenkaiiii/gg-engine@7.2.0
- @kenkaiiii/gg-protocol@7.2.0

## 7.1.0

### Minor Changes

- The app sidecar detects every GitHub pull request a session opens (`gh pr create`, including one that already exists, `gh api` POSTs to `/pulls`, GitHub MCP tools, sub-agents, background workers and the Git panel) and persists a PR card for each, with its branch names. OpenAI-compatible models that write tool calls as text (Qwen, Hermes-style local models) now have those calls run instead of shown as XML.

### Patch Changes

- Updated dependencies [6462c39]
  - @kenkaiiii/gg-engine@7.1.0
  - @kenkaiiii/gg-ai@7.1.0
  - @kenkaiiii/gg-agent@7.1.0
  - @kenkaiiii/gg-core@7.1.0
  - @kenkaiiii/gg-protocol@7.1.0

## 7.0.0

### Major Changes

- c703808: The framework packages can now be reused by other apps. The engine moves out of `ggcoder` into the new `@kenkaiiii/gg-engine`, the desktop app's HTTP contract gets its own type-only package `@kenkaiiii/gg-protocol`, and gg-ai and gg-core no longer hard-code GG Coder's name or data folder. GG Coder itself behaves the same.

  New packages:

  - `@kenkaiiii/gg-engine`: `AgentSession`, the built-in tools, sessions, compaction, skills, extensions, MCP, the system prompt and the bundled skills. Its public API is `@kenkaiiii/gg-engine`. `@kenkaiiii/gg-engine/internal/*` exists for `ggcoder` only and can change in any release.
  - `@kenkaiiii/gg-protocol`: types for the HTTP contract between the desktop app and its sidecar (progress, trophies, checklist, Git and CI, sessions, goals, MCP rows, slash commands and more). Types only, no JavaScript.

  gg-ai:

  - New `configureAppIdentity({ name, userAgent })`, `getAppIdentity()`, `resetAppIdentity()` and the `AppIdentity` type. They default to "GG Coder" and GG Coder's User-Agent. Error headlines, guidance and ChatGPT hints use the configured name.
  - Removed `GG_CODER_USER_AGENT`. Use `getAppIdentity().userAgent`.
  - `ErrorSource` value `"ggcoder"` is now `"app"`. That covers `GGAIError`'s default `source`, `formatError()` results for unexpected errors and `formatChatError()`.

  gg-core:

  - New `configureAppDataDir(dir)`. `getAppPaths()` returns paths under that folder, defaulting to `~/.gg`.
  - The ChatGPT sign-in registers, and its pages and errors name, the app set with gg-ai's `configureAppIdentity`.
  - Removed `CHATGPT_PLAN_NOT_ENABLED_MESSAGE`. Use `new ChatGPTPlanNotEnabledError().message`.
  - Removed the Telegram bot (`TelegramBot`, `TelegramConfig`, `TelegramUpdate`, `TelegramMessage`, `TelegramVoiceMessage`, `InlineButton`), voice transcription (`transcribeVoice`, `isModelLoaded`, `setProgressCallback`, `resample`, `downmixToMono`, `decodeOggOpus`, `ProgressCallback`) and the self-updater (`createAutoUpdater`, `AutoUpdateConfig`, `AutoUpdater`). They now live in gg-engine as GG Coder internals, with no public replacement. gg-core no longer has the optional dependencies `@huggingface/transformers` and `ogg-opus-decoder`.

  ggcoder:

  - The package root now exports only the CLI's entry points, `runPrintMode` and `renderApp`. Import everything else it used to export from `@kenkaiiii/gg-engine`, under the same names: `createTools`, `createReadTool`, `createWriteTool`, `createEditTool`, `createBashTool`, `createFindTool`, `createGrepTool`, `createLsTool`, `createSourcePathTool`, `buildSystemPrompt`, `createSession`, `loadSession`, `listSessions`, `getMostRecentSession`, `persistMessage`, `EventBus`, `AgentSession`, `SessionManager`, `SettingsManager`, `AuthStorage`, `SlashCommandRegistry`, `ExtensionLoader`, `MODELS`, `getModel`, `getModelsForProvider`, `getDefaultModel`, `getContextWindow`, `usesOpenAICodexTransport`, `getMaxThinkingLevel`, `getDefaultThinkingLevel`, `getNextThinkingLevel`, `getSupportedThinkingLevels`, `isThinkingLevelSupported`, `shouldCompact`, `compact`, `discoverSkills`, `estimateTokens`, `estimateConversationTokens`, `APP_NAME`, `VERSION`, `getAppPaths`, `ensureAppDirs`, `discoverProjects`, `listRecentSessions`, and the types `DiscoveredProject`, `ProjectSource`, `RecentSession`, `CliConfig`, `LegacySessionHeader`, `SessionMessageEntry`, `LegacySessionEntry`, `LegacySessionInfo`, `AgentSessionOptions`, `AgentSessionState`, `BusEventMap`, `ContextWindowOptions`, `ModelInfo`, `Settings`, `SlashCommand`, `SlashCommandContext`, `Skill`, `Extension`, `ExtensionContext`, `CompactionResult`, `SessionEntry`, `SessionInfo` and `SessionHeader`.
  - Removed subpath exports:
    - `@kenkaiiii/ggcoder/mcp` and `@kenkaiiii/ggcoder/web`: use `@kenkaiiii/gg-engine`, which exports the same names.
    - `@kenkaiiii/ggcoder/models`: use `@kenkaiiii/gg-core` or `@kenkaiiii/gg-core/models`.
    - `@kenkaiiii/ggcoder/auth`: use `@kenkaiiii/gg-core` (`loginChatGPT`, `refreshChatGPTToken`, `revokeChatGPTSignIn`, `AuthStorage`, `NotLoggedInError`, `OAuthCredentials`, `OAuthLoginCallbacks`).
    - `@kenkaiiii/ggcoder/utils/open-browser`: use `openBrowser` from `@kenkaiiii/gg-engine`.
    - `@kenkaiiii/ggcoder/ui`, `/ui/theme`, `/ui/theme/detect`, `/ui/hooks/terminal-size`, `/ui/hooks/agent-loop`, `/ui/hooks/double-press`, `/ui/hooks/transcript-history`, `/ui/transcript/spacing`, `/ui/transcript/frame`, `/ui/transcript/tool-presentation`, `/ui/terminal-history`, `/ui/terminal-history-format`, `/ui/tool-group-summary` and `/ui/login`: removed with no replacement. The terminal UI is the CLI's own.
  - `SessionManager.getDisplayItems()` now returns gg-engine's `DisplayItem` (`kind` and `id` checked). Pass your own item type as its type parameter.
  - `loadMotionSkills()` takes `{ skillsDir }`. `findMotionBundle()` and `MotionBundle` moved into ggcoder's Motion mode.

### Patch Changes

- Updated dependencies [c703808]
  - @kenkaiiii/gg-ai@7.0.0
  - @kenkaiiii/gg-agent@7.0.0
  - @kenkaiiii/gg-core@7.0.0
  - @kenkaiiii/gg-engine@7.0.0
  - @kenkaiiii/gg-protocol@7.0.0

## 6.4.0

### Minor Changes

- Keep app sessions alive while they hold a pending plan, plan mode, an accepted plan, open asks or unsent `!` output; live preview now finds the served folder, detects the project's stack and desktop shells (Tauri, Electrobun, Electron), and checks routes against the running server.

### Patch Changes

- @kenkaiiii/gg-ai@6.4.0
- @kenkaiiii/gg-agent@6.4.0
- @kenkaiiii/gg-core@6.4.0

## 6.3.0

### Minor Changes

- Serve the desktop app's in-app live preview: list a project's pages from its routes, start a preview for the app's panel without opening a browser or a spare session, report whether the dev server still answers, and let framed pages load by dropping X-Frame-Options.

### Patch Changes

- @kenkaiiii/gg-ai@6.3.0
- @kenkaiiii/gg-agent@6.3.0
- @kenkaiiii/gg-core@6.3.0

## 6.2.2

### Patch Changes

- Keep a session alive in the background when it still has a running app (like a dev server) after its window switches away, without listing it as working
  - @kenkaiiii/gg-ai@6.2.2
  - @kenkaiiii/gg-agent@6.2.2
  - @kenkaiiii/gg-core@6.2.2

## 6.2.1

### Patch Changes

- Prune stale Claude Code transcripts, session folders and subagent records on a daily retention pass, and stop listing OS temp folders as projects.
  - @kenkaiiii/gg-ai@6.2.1
  - @kenkaiiii/gg-agent@6.2.1
  - @kenkaiiii/gg-core@6.2.1

## 6.2.0

### Minor Changes

- fb704ef: ACP clients can now list and run a project's tasks natively. GG Coder advertises `agentCapabilities._meta.gg.tasks: 1`, answers `_gg/tasks` with the project's task list, and runs a task when a prompt carries `_meta.gg.taskRun: { id }`: it resets the context, marks the task in progress, emits `_gg/session_reset` with `task: { id, title }`, runs the task's prompt without Autopilot, then prunes done tasks. Goal sessions, and tasks that are missing, running or done, are refused with InvalidParams.
- App sidecar support for the gg-app Studio shell: sessions keep running in the background when a window switches away (detached sessions), new session file routes rename, archive and move sessions to `~/.gg/trash/sessions`, project discovery and goals feed the session sidebar, and the weekly poll routes are removed. The bundled `gg-guide` skill now documents the Studio layout.

### Patch Changes

- @kenkaiiii/gg-ai@6.2.0
- @kenkaiiii/gg-agent@6.2.0
- @kenkaiiii/gg-core@6.2.0

## 6.1.0

### Minor Changes

- Live preview: every browser tab gets its own chat session, pasted and dropped files reach the agent with image thumbnails in the chat, and music-fit rejects an out-of-range `--land` before beat analysis.

### Patch Changes

- @kenkaiiii/gg-ai@6.1.0
- @kenkaiiii/gg-agent@6.1.0
- @kenkaiiii/gg-core@6.1.0

## 6.0.2

### Patch Changes

- Sharper security audits: the bulletproof skill now checks webhooks, money and race bugs, cached private pages, account linking and derived data copies, separates "needs validation" items from findings, and carries a 27 Nov 2026 fact refresh. Claude Code tool-call deltas now report GG tool names without the mcp__gg__ prefix.
  - @kenkaiiii/gg-ai@6.0.2
  - @kenkaiiii/gg-agent@6.0.2
  - @kenkaiiii/gg-core@6.0.2

## 6.0.1

### Patch Changes

- Stream tool-call argument deltas through the event bus, stop question cards and plan mode while the user is still asking or discussing, and add a `thinkingDisplay` option so hosts can request summarized Claude Code thinking.
  - @kenkaiiii/gg-ai@6.0.1
  - @kenkaiiii/gg-agent@6.0.1
  - @kenkaiiii/gg-core@6.0.1

## 6.0.0

### Major Changes

- Requires Node.js 24 or newer (all spine packages now declare `engines.node >=24`). This lets GG ship `unpdf` 2 (better PDF text and image extraction, CJK text without embedded mappings) and `typescript-language-server` 6. Also: after compaction or an `ask_user` answer, the agent re-grounds on the user's own decisions only (Autopilot answers and dismissals are no longer recorded as scope), and the desktop app's requests to the engine are bounded so a wedged engine can no longer leave an endless spinner.

### Patch Changes

- c1e0cd6: Stop three prompt-cache rewrites in long sessions. A message sent while the agent is still working (your own steering, or the agent's completion-gate, re-grounding, stream-recovery and review nudges) now continues the run instead of starting a new turn, so the run's reasoning is kept and its cached history is reused instead of re-sent. Cache prewarm now applies the stale tool-output prune the next request would make, and skips warming when that request (or a post-turn compaction) is going to compact anyway, so it no longer writes a whole history that is discarded on the very next request. On 5-minute cache routes, pruning old tool output now leaves a cache breakpoint at the point the prune made stable (new `Message.cacheAnchor` hint in gg-ai), so the next prune re-sends only what follows it instead of the whole conversation; 1-hour routes keep their existing breakpoints.
- 6981bec: Each window can now be on its own branch. The Git panel (the branch key by the message box) has a Branches tab: filter, create or pick a branch. When no other window uses the folder, picking switches it in place; when other windows do, this window alone re-opens in its own git worktree for that branch (under `~/.gg/worktrees`, with ignored `.env` files or `.worktreeinclude` entries copied) and keeps its conversation, while the other windows stay where they are. When other windows share the folder you choose: its own worktree for this window (the default), or switch the folder for everyone. A new worktree runs the project's setup once as a visible background task (`setup` in `.gg/worktree.json`, otherwise the install command for its lockfile), and Home lists a project's worktrees with their branch and status, opens them, and removes GG-made ones (asking first when they have uncommitted changes or detached commits no branch has, and waiting for a running setup; the branch stays). Each conversation remembers its branch, so reopening it, from Home or after a restart, comes back where that branch is checked out; reopening never creates a worktree or runs a setup, and if the branch is checked out nowhere the chat says so and points to the Branches tab. Nothing assumes a branch named `main`. Agents can no longer switch the branch of a checkout another window, or their parent agent, also uses (`git switch`, `git checkout <branch>`, `gh pr checkout`); they are pointed to a worktree instead. Every window follows its branch live, including switches made in a terminal, and its agent is told when it changed.
- Updated dependencies [c1e0cd6]
  - @kenkaiiii/gg-ai@6.0.0
  - @kenkaiiii/gg-agent@6.0.0
  - @kenkaiiii/gg-core@6.0.0

## 5.109.0

### Minor Changes

- ce3827c: **GLM-5.4 is here, with a GLM Coding Plan key route.** Z.AI now takes two kinds of key: a GLM Coding Plan key (Coding Plan endpoint, `api.z.ai/api/coding/paas/v4`, stored as `glm-coding`) and the existing pay-per-token Z.AI API key. Each endpoint now serves a different flagship: GLM-5.4 runs on the Coding Plan key only (the standard endpoint refuses it), and GLM-5.3 on the pay-per-token key only (the Coding Plan endpoint stopped serving it when 5.4 landed). GLM-5.3-Flash runs on either, plan key first. GLM-5.4 is the new GLM default; the model picker greys out whichever flagship your key can't run.

  GLM-5.4 reads images natively (verified live), so its image attachments go inline instead of through the zai_vision MCP server, which GLM-5.3 still uses. It has a 1M context, all five thinking levels (low to max) and a max default. The Z.AI MCP servers (vision, web search, web reader, zread) now start only for GLM models that can't read images (GLM-5.3); GLM-5.4 and 5.3-Flash use GG Coder's own web_search, web_fetch and Steroids tools. Switching between those models reconnects the servers. When they do start, they use whichever GLM key is connected, Coding Plan first.

  **GLM-5.3 thinking follows Z.AI's narrower ladder.** The endpoint now accepts only `low`, `high` and `max` for 5.3, and refuses to turn its thinking off. The picker offers those three; a saved `medium` or `xhigh` drops to the rung below; and "thinking off" no longer sends the rejected `disabled` toggle, matching Kimi K2.7.

### Patch Changes

- The browser tool no longer fails after a Playwright upgrade: when the pinned Chromium build is missing, it downloads it on first use (`chromium-headless-shell`, keeping older builds other projects may use) instead of erroring.
- Updated dependencies [ce3827c]
  - @kenkaiiii/gg-ai@5.109.0
  - @kenkaiiii/gg-core@5.109.0
  - @kenkaiiii/gg-agent@5.109.0

## 5.108.0

### Minor Changes

- 814af6c: Skills follow the Agent Skills standard more closely. GG Coder now also loads skills from the shared `~/.agents/skills` and project `.agents/skills` folders that other coding agents use (GG's own `.gg/skills` folders win a name clash). A skill marked `disable-model-invocation: true` no longer loads on its own; ask for it by name. The built-in skills carry a version and have refreshed facts as of 22 November 2026. After `/init`, the app now points at the real **New session** key.

### Patch Changes

- 9c09aff: Removed the "This chat's cache may have expired" strip above the chat input. Its **Compact first** button couldn't save the full-price re-read (compacting re-reads the whole chat itself), and it also appeared after every restart or model switch, whatever the cache's real age. GG still prunes old tool output harder on its own when the cache is cold, and auto-compaction is unchanged.
  - @kenkaiiii/gg-ai@5.108.0
  - @kenkaiiii/gg-agent@5.108.0
  - @kenkaiiii/gg-core@5.108.0

## 5.107.0

### Minor Changes

- 1d64d55: Continue with ChatGPT now works with more than one ChatGPT account or workspace. Choosing "Use a different account or workspace" (or option 2 in `ggcoder login`) sets GG Coder up for another one instead of failing with "This app is only available to members of its workspace".

### Patch Changes

- 621d402: Speed-up tasks finish sooner: GG Coder now proves the faster code gives identical output on many small inputs and times the slow original only once, instead of re-running it on huge inputs for minutes.
- Updated dependencies [1d64d55]
- Updated dependencies [1d64d55]
  - @kenkaiiii/gg-core@5.107.0
  - @kenkaiiii/gg-ai@5.107.0
  - @kenkaiiii/gg-agent@5.107.0

## 5.106.1

### Patch Changes

- Subagents now run at the parent's thinking level on every provider, the /commit reviewer must read the whole diff before CLEAR counts, and a question card never replaces a full answer.
  - @kenkaiiii/gg-ai@5.106.1
  - @kenkaiiii/gg-agent@5.106.1
  - @kenkaiiii/gg-core@5.106.1

## 5.106.0

### Minor Changes

- Add a script-driven `browser` tool that tests web apps in a real browser (open, click, fill, check, screenshot) in one call, with console and network errors reported; it replaces the `screenshot` tool.

### Patch Changes

- @kenkaiiii/gg-ai@5.106.0
- @kenkaiiii/gg-agent@5.106.0
- @kenkaiiii/gg-core@5.106.0

## 5.105.0

### Minor Changes

- cecf292: Add Gemini 4 Hydrogen (`gemini-4-hydrogen`), Argon (`gemini-4-argon`) and Carbon (`gemini-4-carbon`), each with a 1M window, 64K output and image and video input, and Gemini 3.6 Flash (`gemini-3.6-flash`), which replaced 3.5 Flash. Gemini 3.1 Flash Lite stays the Gemini default. Gemini 4 and later get a thinking level instead of a token budget, the way Gemini 3 does (a budget 400s there).
- cecf292: Export the MCP client as `@kenkaiiii/ggcoder/mcp`, and keep each MCP tool's annotations (`readOnlyHint`, `destructiveHint`) on the agent tool.

### Patch Changes

- Updated dependencies [cecf292]
  - @kenkaiiii/gg-ai@5.105.0
  - @kenkaiiii/gg-core@5.105.0
  - @kenkaiiii/gg-agent@5.105.0

## 5.104.0

### Minor Changes

- 7c90836: Replace GPT-6 Astra with GPT-6.2 Astra (`gpt-6.2-astra`) and GPT-6.1 Sol with GPT-6.2 Sol (`gpt-6.2-sol`), plus their Fast variants. Both have 1.05M context on the public Responses API (922K max input), 128K output and text+image input. Astra costs $8/$40 per MTok (cached input $0.40) and Sol $2/$10 (cached input $0.10). The 272K ChatGPT-plan window, the `low` default effort and the full ladder up to `ultra` carry over from the models they replace.

  GPT-6.2 Sol is the new OpenAI default (registry, CLI, benchmarks). The login hub, footer names, READMEs, Fast mode, Ultra delegation and subagent policy now use the 6.2 ids. `gpt-6-astra` and `gpt-6.1-sol` are retired, so a saved session still on one falls back to the provider default on next start.

### Patch Changes

- 7c90836: When OpenAI stops ChatGPT plan requests with `subscription_sharing_usage_limit_exceeded`, the desktop error now says the limit can be the plan's or the one ChatGPT sets for GG Coder, and offers a Manage usage button that opens chatgpt.com/settings/usage. It used to say "Wait for the reset, or use another provider", which left users thinking GG Coder was broken. A `subscription_sharing_usage_unavailable` reply (OpenAI couldn't check usage) no longer shows as "usage limit reached".
- Updated dependencies [7c90836]
- Updated dependencies [7c90836]
  - @kenkaiiii/gg-ai@5.104.0
  - @kenkaiiii/gg-core@5.104.0
  - @kenkaiiii/gg-agent@5.104.0

## 5.103.0

### Minor Changes

- Add Live Preview: open a project's running dev server in the browser with GG's chat on the page and point-and-ask element picking; `review` on a command that can't carry one now runs the command with a skip note instead of rejecting it.

### Patch Changes

- @kenkaiiii/gg-ai@5.103.0
- @kenkaiiii/gg-agent@5.103.0
- @kenkaiiii/gg-core@5.103.0

## 5.102.0

### Patch Changes

- Updated dependencies [188a0ca]
  - @kenkaiiii/gg-core@5.102.0
  - @kenkaiiii/gg-ai@5.102.0
  - @kenkaiiii/gg-agent@5.102.0

## 5.101.0

### Minor Changes

- Autopilot Ken now answers ask_user cards in your place (or leaves them to you with a reason), /init writes much leaner context files, and CI tracks the cached system-prompt prefix size.

### Patch Changes

- @kenkaiiii/gg-ai@5.101.0
- @kenkaiiii/gg-agent@5.101.0
- @kenkaiiii/gg-core@5.101.0

## 5.100.3

### Patch Changes

- Fix Claude Code going missing: a missing pinned binary is now re-downloaded instead of asking you to sign in again, and installing one version no longer deletes newer versions that other apps on gg-core pinned.
  - @kenkaiiii/gg-ai@5.100.3
  - @kenkaiiii/gg-agent@5.100.3
  - @kenkaiiii/gg-core@5.100.3

## 5.100.2

### Patch Changes

- Refresh dependencies and the Claude Code manifest (claude-agent-sdk 0.3.321), and update the GG Coder guide for the new critter name tags, Home crew and Goals farm visitors.
  - @kenkaiiii/gg-ai@5.100.2
  - @kenkaiiii/gg-agent@5.100.2
  - @kenkaiiii/gg-core@5.100.2

## 5.100.1

### Patch Changes

- Update the gg-guide skill: queued messages are cancelled from the x on each queued bubble, not a strip above the input
  - @kenkaiiii/gg-ai@5.100.1
  - @kenkaiiii/gg-agent@5.100.1
  - @kenkaiiii/gg-core@5.100.1

## 5.100.0

### Minor Changes

- 4175416: Add a light `@kenkaiiii/ggcoder/web` entry point (web_search, web_fetch and the side search, with no UI code) and an optional `guardUrl` hook on `createWebFetchTool` that checks the first URL and every redirect hop.

### Patch Changes

- @kenkaiiii/gg-ai@5.100.0
- @kenkaiiii/gg-agent@5.100.0
- @kenkaiiii/gg-core@5.100.0

## 5.99.0

### Minor Changes

- Add `!claude mcp …` / `!ggcoder mcp …` server management in the app with live MCP loading in open windows, any pasted Claude Code `mcp add` line, the bundled gg-guide skill, Add/Remove folder sidecar routes, and a short answer before every ask_user card.

### Patch Changes

- @kenkaiiii/gg-ai@5.99.0
- @kenkaiiii/gg-agent@5.99.0
- @kenkaiiii/gg-core@5.99.0

## 5.98.2

### Patch Changes

- Fix "Continue with ChatGPT" sign-in failing with `invalid_grant`: when OpenAI refuses the one-time code after a first registration, sign-in now retries once with the app ID it just issued, reports refusals as a typed `ChatGPTSignInError`, and frees the callback port immediately when cancelled. Also removes dead code and the unused `@bokuweb/zstd-wasm` dependency.
  - @kenkaiiii/gg-ai@5.98.2
  - @kenkaiiii/gg-agent@5.98.2
  - @kenkaiiii/gg-core@5.98.2

## 5.98.1

### Patch Changes

- Fix the run-all task sweep letting a prompt or new session start between two tasks: the sweep now holds the run claim from first task to last, and `/tasks/run` and `/new-session` refuse while a run is starting or Autopilot is active.
  - @kenkaiiii/gg-ai@5.98.1
  - @kenkaiiii/gg-agent@5.98.1
  - @kenkaiiii/gg-core@5.98.1

## 5.98.0

### Minor Changes

- ec684b8: Add OpenCode as two providers: **OpenCode Go** (the subscription) and **OpenCode** (pay-as-you-go), each connected with an OpenCode Console API key (#142). Every request carries GG Coder's own User-Agent and a stable `x-opencode-session` per conversation, which Go requires; calls made outside a conversation (summaries, the prompt enhancer) share one fallback id. Models are listed as `opencode-go/<id>` and `opencode/<id>` and run over the gateway's Chat Completions API, so only the models OpenCode serves on that API are offered (19 of Go's 30 today); models whose own API is Responses, Anthropic Messages or Gemini are left out for now. Requests cap output with `max_tokens` and return earlier thinking as `reasoning_content`, which the gateway's backends require. The desktop app reads each connected plan's public model list (context, output cap, image input, effort levels) and refreshes it every six hours; pay-as-you-go leaves out the free tier, which only runs inside OpenCode. Kimi K3, GLM-5.3 and GLM-5.3-Flash are built in for the CLI and offline starts.

  - gg-ai: new `opencode` and `opencode-go` providers.
  - gg-core: `parseOpenCodeCatalog`, `OPENCODE_CATALOG_URLS`, `OPENCODE_PROVIDERS`, `formatOpenCodeModelId`.

### Patch Changes

- Updated dependencies [ec684b8]
  - @kenkaiiii/gg-ai@5.98.0
  - @kenkaiiii/gg-core@5.98.0
  - @kenkaiiii/gg-agent@5.98.0

## 5.97.1

### Patch Changes

- Fix the Claude subscription route failing a resume whose Claude Code transcript is gone: the session now seeds a fresh one from its own history, holds the transcript it would resume against the retention pass, and reloads the on-demand tools a restored conversation already used (the prompt now says to run `tool_search` first on that route). A Claude Code summary that keeps streaming is no longer dropped at the attempt timeout, a caller's access token is refreshed before reuse, and an unfinished run owned by another live process is left open instead of being treated as a crash.

  Prune tool results less often on a warm cache (warm floor 0.2 → 0.35 of active tokens, flat floor near the compaction trigger), halve the `ask_user` interactive deadline to 5 min and the `task_output` wait cap to 300s, keep three rotated `debug.log` generations, and stop repeating unchanged log lines (local-model scan, autopilot disabled, unknown agent tools). The Claude Code route now logs `cache_health` and `retry` like the public-API route.

- Updated dependencies
  - @kenkaiiii/gg-core@5.97.1
  - @kenkaiiii/gg-ai@5.97.1
  - @kenkaiiii/gg-agent@5.97.1

## 5.97.0

### Minor Changes

- 4900c19: Add Claude Fable 5.2 (`claude-fable-5-2`, released 2026-11-09) to the model registry — 1M context, 128k output, image input, always-on adaptive thinking, now $8/$40 MTok (down from $10/$50) with cache reads at $0.20/MTok. It replaces Fable 5.1, which is retired from the registry, model picker and login copy — a session still pinned to it falls back to the provider default on next start. The API surface matches 5.1 (no forced tool use, no prefill, no sampling params), so no call path changes.

  Add Claude Fable 5.2 Fast (`claude-fable-5-2-fast`): the same model in fast mode at up to 2.5x output speed, billed to Claude usage credits at $16/$80 MTok, with the same paid-model confirmation as Opus 5.5 Fast. The thinking picker now offers `xhigh` on the Fable line, which Anthropic supports on all five effort levels. Fast-mode refusals now point back to "the same model without Fast" instead of always naming Opus 5.5.

### Patch Changes

- Updated dependencies [4900c19]
  - @kenkaiiii/gg-ai@5.97.0
  - @kenkaiiii/gg-core@5.97.0
  - @kenkaiiii/gg-agent@5.97.0

## 5.96.2

### Patch Changes

- Claude subscription sessions (via Claude Code) now use GG's own auto-compaction before and after each run, so long chats compact at the same limit as every other route instead of growing until Claude Code's near-full fallback.
  - @kenkaiiii/gg-ai@5.96.2
  - @kenkaiiii/gg-agent@5.96.2
  - @kenkaiiii/gg-core@5.96.2

## 5.96.1

### Patch Changes

- Fix filler "[Awaiting the user's next message.]" replies: a typed answer to a question card now hands its attachments to the agent along with the text.
  - @kenkaiiii/gg-ai@5.96.1
  - @kenkaiiii/gg-agent@5.96.1
  - @kenkaiiii/gg-core@5.96.1

## 5.96.0

### Minor Changes

- Give Code, Chat and Motion their own skills: Chat and Motion load only skills from their own `.gg/skills` folder, each agent's prompt says where new skills go, and chats now live in a `GG Chat` folder inside the projects root.

### Patch Changes

- @kenkaiiii/gg-ai@5.96.0
- @kenkaiiii/gg-agent@5.96.0
- @kenkaiiii/gg-core@5.96.0

## 5.95.4

### Patch Changes

- Claude Code chats: a message typed instead of answering `ask_user` now goes into the question's result, so the model acts on it instead of saying it will wait; a run keeps going until Claude Code has answered every message sent to it (tracked by the uuids each result reports, since `queued_turn_count` reads 0), so a reply to a message sent mid-answer is no longer lost; and a message sent while a tool runs (e.g. a long `task_output` wait) cuts that tool short, as on the native loop. The sign-in dialog no longer shows CLI `ggcoder login` advice, and failed sign-ins are logged.
  - @kenkaiiii/gg-ai@5.95.4
  - @kenkaiiii/gg-agent@5.95.4
  - @kenkaiiii/gg-core@5.95.4

## 5.95.3

### Patch Changes

- Claude Code chats keep one live Claude Code process across messages (closed after 15 idle minutes, restarted when wedged) instead of spawning a fresh one per run, and messages queued mid-run are delivered into the running turn. The approved-plan prompt now asks for `[DONE:n]` markers in reply text, so progress no longer stays at 0 when a model echoes them from a tool call.
- a17ea1e: The app daemon serves Home's weekly feature poll: `GET /poll` reads the open poll and its counts, and `POST /poll/vote` votes or moves a vote under a salted SHA-256 of the OS machine id (so deleting `~/.gg` or reinstalling doesn't add a vote), falling back to a random id in `~/.gg/poll.json`.
- a17ea1e: GG World is retired. The app no longer has the World game, its online save or its live multiplayer link, and the app daemon no longer serves the `/world/*` routes.
  - @kenkaiiii/gg-ai@5.95.3
  - @kenkaiiii/gg-agent@5.95.3
  - @kenkaiiii/gg-core@5.95.3

## 5.95.2

### Patch Changes

- 538741d: On a Claude subscription, a message you send while the agent is working no longer stays labelled "Queued" after Claude has already picked it up. GG Coder handed the message to Claude Code before reporting it as queued, so the app never saw it pending and never cleared the label; the message is now taken a moment later, after the app has been told.
  - @kenkaiiii/gg-ai@5.95.2
  - @kenkaiiii/gg-agent@5.95.2
  - @kenkaiiii/gg-core@5.95.2

## 5.95.1

### Patch Changes

- 488d9b2: On a Claude subscription, a tool loaded with `tool_search` (such as `web_search`, `web_fetch`, `screenshot` or `subagent`) now works on its first call. GG Coder used to answer `tool_search` before Claude Code had re-read the tool list, so the next call failed with "No such tool available" and had to be retried; it now waits (up to 3 seconds) for Claude Code to pick up the new tool first.
  - @kenkaiiii/gg-ai@5.95.1
  - @kenkaiiii/gg-agent@5.95.1
  - @kenkaiiii/gg-core@5.95.1

## 5.95.0

### Minor Changes

- f5d115b: Every provider now connects only in a way its owner allows, and GG Coder no longer poses as Codex CLI, Kimi Code CLI, Grok CLI or Gemini CLI anywhere (#139).

  - **OpenAI:** "Continue with ChatGPT" uses OpenAI's official Sign in with ChatGPT for open-source apps: GG Coder registers itself once per ChatGPT account, checks the ID token against OpenAI's keys, needs the "Use your ChatGPT plan" permission, and revokes the session on sign-out. Requests go to the public Responses API (`api.openai.com/v1/responses`) with GG Coder's own User-Agent. An OpenAI API key is new and rides the same Responses transport, so GPT-6 models can call tools on a key; it takes over while the plan's usage is out. The ChatGPT usage meter is replaced by a "Using ChatGPT plan · Manage usage" link, and plan usage-limit errors point to chatgpt.com/settings/usage.
  - **Models your plan or keys can't run** are greyed out in the app's model picker with the reason ("Not in your ChatGPT plan", read from the account's own model list; "Needs a Kimi Code plan key"; "Needs an API Credits key"). Requests that still hit those limits say so: "gpt-6.1-sol isn't included in your ChatGPT plan", "Fast mode isn't included in your ChatGPT plan".
  - **Kimi:** the Kimi sign-in is gone. Paste a Kimi Code plan key (from the Kimi Code Console; `api.kimi.com` or `api.kimi.ai` is detected) or a Moonshot API key. K2.8 Preview needs the plan key.
  - **xAI:** API key only (xAI offers SuperGrok and X Premium usage only in apps it partners with).
  - **Gemini:** the Google sign-in and Code Assist route are gone; Gemini is back in the provider list with a Google AI Studio key.
  - **GLM:** keys use Z.AI's standard pay-per-token endpoint, because the GLM Coding Plan is limited to the tools Z.AI lists.
  - **MiniMax and Xiaomi:** each key type now says what it bills (plan or pay-per-token).
  - Old sign-ins (Codex, Kimi, Grok, Google) are never used and never read as API keys. The app and CLI ask once to reconnect, and connecting again or dismissing removes them.
  - gg-agent: the per-turn credential refresh now drops the ChatGPT account when the credential switches to an API key, so a key never rides the plan route.
  - `generate_image` moves to OpenAI's public Image API (GPT Image 2.6) and needs an OpenAI API key; with only the ChatGPT plan it explains that.
  - gg-core: `loginOpenAI`/`refreshOpenAIToken` become `loginChatGPT`/`refreshChatGPTToken`/`revokeChatGPTSignIn`; `loginKimi`, `loginXai`, `loginGemini` and their helpers are removed; new `KIMI_CODE_KEY`, `OPENAI_CHATGPT_KEY`, `RETIRED_SIGN_INS`, `AuthStorage.legacySignIns()`/`takeLegacySignIn()`/`hasApiKey()`/`resolveApiKey()` and `detectKimiCodeBaseUrl`. gg-ai: `streamOpenAICodex` becomes `streamOpenAIResponses`, `CODEX_CLIENT_VERSION` and the `responsesLite`/`projectId` stream options are removed, and `GG_CODER_USER_AGENT` is exported. The `codexResponsesLite` setting is removed.

### Patch Changes

- Updated dependencies [f5d115b]
  - @kenkaiiii/gg-ai@5.95.0
  - @kenkaiiii/gg-agent@5.95.0
  - @kenkaiiii/gg-core@5.95.0

## 5.94.0

### Minor Changes

- 5092ebc: Updated Claude sign-in. Claude Pro/Max plans now connect through Anthropic's official sign-in, and an Anthropic API key is also an option. If you were signed in to Claude before, sign in once more (`ggcoder login`, or AI Providers in the desktop app) to keep using Claude models. Removed `loginAnthropic`, `refreshAnthropicToken` and `getClaudeCliUserAgent`.
- 5092ebc: Add GPT-6.1 Terra (`gpt-6.1-terra`, released 2026-10-26) and its Fast mode (`gpt-6.1-terra-fast`, 1.5x speed). It has a 1.05M context window on the public Responses API, 500K on the ChatGPT OAuth/Codex route, 128K output and text+image input, and costs $1/$5 per MTok (cached input $0.05). It starts at `low` effort and runs the full ladder up to `ultra`, which maps to xhigh plus the async-subagent orchestration prompt, the same as Sol and Astra. GPT-6.1 Sol stays the OpenAI default.

### Patch Changes

- Updated dependencies [5092ebc]
- Updated dependencies [5092ebc]
  - @kenkaiiii/gg-ai@5.94.0
  - @kenkaiiii/gg-agent@5.94.0
  - @kenkaiiii/gg-core@5.94.0

## 5.93.0

### Minor Changes

- Plan mode is now always available and only used for work that needs research: it names the research tools a session can reach, asks before guessing, and can run read-only helper agents. Removed unused internal modules and the source-map dependency.

### Patch Changes

- @kenkaiiii/gg-ai@5.93.0
- @kenkaiiii/gg-agent@5.93.0
- @kenkaiiii/gg-core@5.93.0

## 5.92.0

### Minor Changes

- `generate_image` makes animated GIFs (native GPT Image 2.6 output, or a sprite sheet stitched locally when a ChatGPT login has native GIF off), with animated, size-capped previews. Image previews are no longer cut off by redaction, the Codex client identity is now 0.166.0, and a Windows file-lock race (pending-delete EPERM) is fixed.

### Patch Changes

- @kenkaiiii/gg-ai@5.92.0
- @kenkaiiii/gg-agent@5.92.0
- @kenkaiiii/gg-core@5.92.0

## 5.91.2

### Patch Changes

- Fix chat attachments: `/prompt` accepts up to 100 MB of attachments, refused prompts return a readable error, the `read` tool extracts text from PDF and EPUB files, files that could not be saved are reported to the model, and restored sessions keep file and video attachment names.
  - @kenkaiiii/gg-ai@5.91.2
  - @kenkaiiii/gg-agent@5.91.2
  - @kenkaiiii/gg-core@5.91.2

## 5.91.1

### Patch Changes

- 8627ee6: Radio no longer keeps playing after the app crashes or is force-quit: the next start stops the leftover player, but only when it is still playing that station, so an unrelated process that reused the ID is never touched. On Windows, stopping a station now stops the real player behind a launcher too. Custom local endpoints can pin a context length (a new field in Local models), and llama.cpp-style servers that report `meta.n_ctx` get their real window. OpenRouter keys can point at a compatible gateway with an optional base URL, changeable without pasting the key again, and "Sync models" replaces the built-in OpenRouter list with what that endpoint actually serves (tool-capable models only, with their context, output cap, image support and effort levels). A model that lists its own effort levels gets exactly those in the picker, and the chosen one is sent as-is, so `max` is no longer sent as `xhigh`.
- Updated dependencies
- Updated dependencies [8627ee6]
  - @kenkaiiii/gg-core@5.91.1
  - @kenkaiiii/gg-ai@5.91.1
  - @kenkaiiii/gg-agent@5.91.1

## 5.91.0

### Minor Changes

- Add MiniMax M3.1 Flash (now the MiniMax default) with a real effort ladder, route MiniMax and Xiaomi Token Plan keys to the region that issued them, name the real provider in Anthropic-compatible errors, update the Anthropic SDK to 1.4, and fix goals not starting on local models.

### Patch Changes

- @kenkaiiii/gg-ai@5.91.0
- @kenkaiiii/gg-agent@5.91.0
- @kenkaiiii/gg-core@5.91.0

## 5.90.0

### Minor Changes

- Local models: keyless endpoints send no auth header, Ollama's real served context is learned, custom endpoints read their context size, and a saved local model is restored at startup. Web search on Anthropic runs as a side request, web_fetch reads pages in windows (offset, #section) with a length cap, bash inlines less output, and language style packs are removed.

### Patch Changes

- @kenkaiiii/gg-ai@5.90.0
- @kenkaiiii/gg-agent@5.90.0
- @kenkaiiii/gg-core@5.90.0

## 5.89.0

### Minor Changes

- Add the app sidecar's `!` command runner: user-confirmed shell commands in the project folder with streamed output, Stop, per-project trust, run history and project suggestions, with the output handed to the agent on the user's next message.

### Patch Changes

- @kenkaiiii/gg-ai@5.89.0
- @kenkaiiii/gg-agent@5.89.0
- @kenkaiiii/gg-core@5.89.0

## 5.88.1

### Patch Changes

- Fix restored Anthropic sessions whose history used native web search failing with HTTP 400 ("server_tool_use block references web_search"), drop the duplicate sub-agent completion notice after wait_agent collects a result, and prune old checkpoint folders at desktop app startup.
  - @kenkaiiii/gg-ai@5.88.1
  - @kenkaiiii/gg-agent@5.88.1
  - @kenkaiiii/gg-core@5.88.1

## 5.88.0

### Minor Changes

- Speed and cost pass: cache-safe tool loading on Anthropic and Codex, 1h cache tail anchor, earlier default compaction (400k) with overflow-safe summaries, leaner sub-agent and tool output, OpenAI SDK retries removed, 30s keep-alive and connection pre-open, faster find/read and session resume, log volume cut and retention for diagnostics, checkpoints and sub-agent files, plus new compactAtTokens and bashPath settings.

### Patch Changes

- @kenkaiiii/gg-ai@5.88.0
- @kenkaiiii/gg-agent@5.88.0
- @kenkaiiii/gg-core@5.88.0

## 5.87.3

### Patch Changes

- Updated dependencies
  - @kenkaiiii/gg-ai@5.87.3
  - @kenkaiiii/gg-agent@5.87.3
  - @kenkaiiii/gg-core@5.87.3

## 5.87.2

### Patch Changes

- Fix the stall watchdog killing long silent Anthropic thinking: SSE pings now count as stream activity, and the streaming thinking cap is raised to 30 minutes
  - @kenkaiiii/gg-ai@5.87.2
  - @kenkaiiii/gg-agent@5.87.2
  - @kenkaiiii/gg-core@5.87.2

## 5.87.1

### Patch Changes

- Retire the seeded find-skills skill and the /setup-skills command (untouched seeded copies are cleaned from ~/.gg/skills), add a light-comments rule to the system prompt, and sharpen the bulletproof, compliance-guard, durable and lean skill descriptions so they load only for the work they cover.
  - @kenkaiiii/gg-ai@5.87.1
  - @kenkaiiii/gg-agent@5.87.1
  - @kenkaiiii/gg-core@5.87.1

## 5.87.0

### Minor Changes

- World mode replaces GG Royale (live multiplayer hangout, online save). Skills trimmed to the two that change results (compliance-guard, durable); bulletproof and lean stay for Checklist audits only; the rest are removed. OpenAI models get a skill-loading rule; the skill tool now requires a skill name. Removed the unused code_search and code_nav tools.

### Patch Changes

- @kenkaiiii/gg-ai@5.87.0
- @kenkaiiii/gg-agent@5.87.0
- @kenkaiiii/gg-core@5.87.0

## 5.86.3

### Patch Changes

- Fix the threat feed cache serving a stale feed when a rewrite keeps the same file mtime (coarse Windows timestamps).
  - @kenkaiiii/gg-ai@5.86.3
  - @kenkaiiii/gg-agent@5.86.3
  - @kenkaiiii/gg-core@5.86.3

## 5.86.2

### Patch Changes

- ba10f31: Faster code changes: when a POSIX `bash` is available, the prompt now asks for each change in one command that writes only what's new (heredoc for a small file, an asserted replace for a few lines of a bigger one, appended tests) and ends with the test command. It replaces the "prefer edit over write" line and the scripted-edit rule; without bash, or under the cmd.exe fallback, those stay. The Environment section also lists the project's files once per session (shallowest 60, from `git ls-files`), so the first call reads the right files instead of listing them. On Claude Haiku 5.5 this ran the benchmark suite about 21% faster on about 19% less usage, with no whole-file rewrites of a one-line fix in a 700-line file.
  - @kenkaiiii/gg-ai@5.86.2
  - @kenkaiiii/gg-agent@5.86.2
  - @kenkaiiii/gg-core@5.86.2

## 5.86.1

### Patch Changes

- 1c91814: Remove Gemini from login lists, model pickers and startup. Google is suspending accounts that use their Gemini subscription through third-party harnesses (any of them, not just GG Coder), so GG Coder no longer supports signing in to Gemini. Existing stored credentials are left untouched but are no longer used.
- 1c91814: Trim routine boilerplate from small bash output: `git log` headers fold to one line per commit, `git status` drops its `(use "git …")` hints, `ls -l` states a shared owner/group once, and all-green vitest/jest runs list a count instead of every passing file. Failing runs, file lists and anything that doesn't match these shapes pass through unchanged.
- Updated dependencies [1c91814]
- Updated dependencies [1c91814]
  - @kenkaiiii/gg-core@5.86.1
  - @kenkaiiii/gg-ai@5.86.1
  - @kenkaiiii/gg-agent@5.86.1

## 5.86.0

### Minor Changes

- Hedge a late first stream event with one duplicate request when the prompt prefix is provably warm, so a hung provider request no longer costs ~2 minutes of retrying; add the GG Royale sidecar endpoints (linking, bug-fixed and deploy signals); refresh the bundled skills.

### Patch Changes

- Updated dependencies
  - @kenkaiiii/gg-agent@5.86.0
  - @kenkaiiii/gg-ai@5.86.0
  - @kenkaiiii/gg-core@5.86.0

## 5.85.0

### Minor Changes

- Add Trophies: 144 achievements earned by using GG Coder, from a first slash command to a 365-day streak. The app sidecar records them in `~/.gg/trophies.json` (counting only what happens from now on), serves `GET /trophies`, and broadcasts a `trophies` event when one is earned. `getAppPaths()` gains `trophiesFile`.

### Patch Changes

- Updated dependencies
  - @kenkaiiii/gg-core@5.85.0
  - @kenkaiiii/gg-ai@5.85.0
  - @kenkaiiii/gg-agent@5.85.0

## 5.84.3

### Patch Changes

- Updated dependencies [dd2c2e6]
- Updated dependencies [dd2c2e6]
  - @kenkaiiii/gg-core@5.84.3
  - @kenkaiiii/gg-ai@5.84.3
  - @kenkaiiii/gg-agent@5.84.3

## 5.84.2

### Patch Changes

- Fix Anthropic 400 "web_search tool use … without a corresponding web_search_tool_result" that bricked sessions after a deferred web search, and keep a run's post-compaction messages when the run fails.
  - @kenkaiiii/gg-ai@5.84.2
  - @kenkaiiii/gg-agent@5.84.2
  - @kenkaiiii/gg-core@5.84.2

## 5.84.1

### Patch Changes

- Installs of a package version with HIGH or CRITICAL known security flaws are now moved to the newest fixed release in the same major version (for example `axios@0.21.1` → `0.34.0`), with no prompt. Versions with no fix yet, or only fixed in a new major, are left alone, and clean installs make no extra requests.
  - @kenkaiiii/gg-ai@5.84.1
  - @kenkaiiii/gg-agent@5.84.1
  - @kenkaiiii/gg-core@5.84.1

## 5.84.0

### Minor Changes

- Add a security layer that blocks infected packages, malicious skills, poisoned MCP tools and prompt-injection actions without ever asking the user. Installs skip versions under 2 days old (the window every recent hijack lived in) and are checked against the public OSV malware list live and through a daily background feed; projects are re-checked for packages flagged after install. Skills with malware patterns are not loaded, poisoned or quietly changed MCP tools are hidden, and harmful actions (sending secrets out, DNS leaks, switching on auto-run in other tools, launching AI CLIs with safety off) are blocked. Each block leaves a chat row, and blocked packages are recorded in the project's CLAUDE.md or AGENTS.md so later sessions avoid them.

### Patch Changes

- @kenkaiiii/gg-ai@5.84.0
- @kenkaiiii/gg-agent@5.84.0
- @kenkaiiii/gg-core@5.84.0

## 5.83.5

### Patch Changes

- a69cc27: The titlebar no longer shows a project as "not a git repo, 0 changed files" when git is just slow to answer. On a busy machine, git could miss GG's 2-second limit when a window opened, and that timeout was reported as "not a repo" with nothing to correct it until the next run. GG now treats a timeout as unknown, and re-reads the git state in the background with more time.
- Leaner, faster requests. On Anthropic, the built-in web search tool (about 2,500 tokens on every request) is now attached only when a session needs the web, either when the prompt asks for it or when the model looks it up. `tool_search` now loads only the best match instead of up to five loosely related tools. Grep output lists each file path once instead of on every matching line. Oversized bash output is held to its 50 KB cap even when it is made of a few huge lines, such as minified bundles. The Claude Code version lookup no longer blocks the first message. On Claude Haiku 5.5 across 270 benchmark runs, input tokens fell 24% with more tasks passing.
  - @kenkaiiii/gg-ai@5.83.5
  - @kenkaiiii/gg-agent@5.83.5
  - @kenkaiiii/gg-core@5.83.5

## 5.83.4

### Patch Changes

- 420b1ad: The bash tool no longer appends a "Verification evidence rejected" note to checks whose exit status can't prove success (e.g. `npm test | grep x; git diff`). The model almost always re-ran the suite after it, and the output it already had was correct. Such checks still don't count as verification: run status reports the turn as incomplete, as before. On Claude Haiku 5.5 this cut model requests about 7% and input tokens about 9%, with no change in pass rate.
- 420b1ad: Shorter replies and a cleaner system prompt. After changing code, the agent's summary now aims for under ~100 words: a bold headline, then a few flat bullets with what changed, the check result, and any caveat or change made beyond the request. Answers and reviews keep the length they need. Progress messages between steps are one sentence. On Claude Haiku 5.5 this cut task time about 15% and cost about 15%, with no change in pass rate or test reporting. The prompt also drops a few contradictions. Language style packs no longer override a project's own conventions or push it to install a schema library. The agent runs one check after its edits instead of deferring checks to /commit. Detailed hardening rules now live only in the bulletproof skill.
- 420b1ad: Turns no longer show as unverified when the agent's tests actually passed. Agents often run tests inside a longer command (`npm test 2>&1 | tail; node -e '…'`), and that command's exit status comes from its last part, so the tests never counted. When a turn would end unverified that way, GG now runs that test command once more on its own and records its real result. It never runs checks the agent skipped. If nothing was edited since, a pass counts as verification. A failed re-run leaves the turn unverified without marking it failed.
- Updated dependencies [420b1ad]
  - @kenkaiiii/gg-ai@5.83.4
  - @kenkaiiii/gg-agent@5.83.4
  - @kenkaiiii/gg-core@5.83.4

## 5.83.3

### Patch Changes

- Fix provider requests dying at Node's 300s fetch cap (all providers now run on a transport with a 30-minute backstop), ask the model to split oversized tool calls after a stall, report exhausted stalls as `ResponseStalledError` instead of a network failure, keep hidden reasoning on always-reasoning models from tripping the stall watchdog, and move Grok to xAI's Responses API with encrypted reasoning replayed across turns.
  - @kenkaiiii/gg-ai@5.83.3
  - @kenkaiiii/gg-agent@5.83.3
  - @kenkaiiii/gg-core@5.83.3

## 5.83.2

### Patch Changes

- `generate_image` now reports the size it actually delivered. The ChatGPT image backend can return a smaller image than requested (2048x2048 came back as 1254x1254), so the result states the real dimensions and warns plainly on a mismatch instead of reading as a clean success. The file is still saved exactly as OpenAI sent it, with no resizing and no repeat request. Image requests also follow the Codex CLI's retry policy: up to 4 retries with backoff (or the server's `Retry-After`) on server errors and dropped connections, and never on a usage limit or other client error, so no extra quota is spent.
  - @kenkaiiii/gg-ai@5.83.2
  - @kenkaiiii/gg-agent@5.83.2
  - @kenkaiiii/gg-core@5.83.2

## 5.83.1

### Patch Changes

- Fix `generate_image`, which failed for every ChatGPT login because it drove image generation through the retired `gpt-5.5` chat model. It now calls Codex's own image endpoints (`codex/images/generations` and `codex/images/edits`) with the same request shape and client headers as the Codex CLI, supports transparent backgrounds and up to five edit references, and explains a refused account (free ChatGPT plans get a 403) or a used-up image quota instead of passing through a bare HTTP error.
  - @kenkaiiii/gg-ai@5.83.1
  - @kenkaiiii/gg-agent@5.83.1
  - @kenkaiiii/gg-core@5.83.1

## 5.83.0

### Minor Changes

- Gemini API key login for accounts Code Assist no longer serves, per-provider compaction triggers from sourced evidence (MiMo, DeepSeek, Kimi and Qwen use their full windows; price-line caps for Grok, GPT-6, Gemini 3.1 Pro and MiniMax), the agent wakes on background failures instead of waiting for exit or a timeout, MiMo UltraSpeed needs paid-model confirmation, Grok sends x-grok-conv-id for prompt-cache hits, and Fable xhigh, Kimi K2.7 output caps and Gemini licence errors are fixed.

### Patch Changes

- @kenkaiiii/gg-ai@5.83.0
- @kenkaiiii/gg-agent@5.83.0
- @kenkaiiii/gg-core@5.83.0

## 5.82.0

### Minor Changes

- Add fast-mode models over subscription logins: Claude Opus 5.5 Fast (`speed: "fast"`, billed to Claude usage credits) and GPT-6 Astra/6.1 Sol/Luna Fast (Codex `service_tier: "priority"`), with a clear error when Claude usage credits are off.

### Patch Changes

- @kenkaiiii/gg-ai@5.82.0
- @kenkaiiii/gg-agent@5.82.0
- @kenkaiiii/gg-core@5.82.0

## 5.81.0

### Minor Changes

- Add a `/git/overview` sidecar route (changed files with line counts plus open GitHub issues and PRs), let `POST /thinking` set a specific level or turn thinking off, and mark live goal runs across processes so the app and `ggcoder acp` never resume a goal the other is running.

### Patch Changes

- @kenkaiiii/gg-ai@5.81.0
- @kenkaiiii/gg-agent@5.81.0
- @kenkaiiii/gg-core@5.81.0

## 5.80.1

### Patch Changes

- Load custom slash commands from every workspace root, so a goal's attached repos and folders added with `/add-dir` bring their own `.gg/commands`.
  - @kenkaiiii/gg-ai@5.80.1
  - @kenkaiiii/gg-agent@5.80.1
  - @kenkaiiii/gg-core@5.80.1

## 5.80.0

### Minor Changes

- Add GG Goals, Autopilot Ken and the desktop's session extras to `ggcoder acp`. ACP clients can now list, create, update, pause and delete goals and follow their workers (`_gg/goals/*`, `_gg/goal/*`, `_gg/goal_state`). They can also turn autopilot on and follow its review cycle (`_gg/autopilot/set`, `_gg/autopilot_state`, `_gg/autopilot_event`), steer a run mid-turn through a prompt queue (`_gg/queue`), read the checklist, answer the agent's questions (`_gg/ask_user`) and follow plan review (`_gg/plan_state`). Goal list rows now come from one summary shared with the desktop sidecar. The in-process grep now scans large trees on worker threads, rejects files with a byte prefilter, skips gitignored directories during the walk instead of after it, and raises its file cap from 10k to 100k, so it no longer hides matches beyond the first 10k files.

### Patch Changes

- @kenkaiiii/gg-ai@5.80.0
- @kenkaiiii/gg-agent@5.80.0
- @kenkaiiii/gg-core@5.80.0

## 5.79.4

### Patch Changes

- Updated dependencies
  - @kenkaiiii/gg-core@5.79.4
  - @kenkaiiii/gg-ai@5.79.4
  - @kenkaiiii/gg-agent@5.79.4

## 5.79.3

### Patch Changes

- Report the Steroids corpus size on disk, and give GG Goals' builder and checker workers the `steroids` tool with guidance to use it
  - @kenkaiiii/gg-ai@5.79.3
  - @kenkaiiii/gg-agent@5.79.3
  - @kenkaiiii/gg-core@5.79.3

## 5.79.2

### Patch Changes

- 6325d41: Fix three problems found in a long GG Goals run. A worker resumed with `followup_task` now gets folders attached to the goal after it started, so its write tool can reach them instead of the worker editing through the shell. Adding or removing a folder mid-conversation no longer rewrites the cached system prompt (which re-sent ~75k tokens uncached); the model is told through the environment-change note instead. Stale tool output is now pruned only once the context reaches half the compaction limit, since below that each prune re-sent far more uncached tokens than it freed.
- Updated dependencies
  - @kenkaiiii/gg-ai@5.79.2
  - @kenkaiiii/gg-agent@5.79.2
  - @kenkaiiii/gg-core@5.79.2

## 5.79.1

### Patch Changes

- Give the agent style packs for languages detected mid-session through an appended update message (keeping the cached prompt intact), give code-writing sub-agents the same language guidance, make local endpoint saves lock-guarded and atomic so other gg-app.json settings are never lost, point Goal windows' git state at their attached project folder, and move auth provider metadata into `@kenkaiiii/gg-core` (re-exported from ggcoder).
  - @kenkaiiii/gg-ai@5.79.1
  - @kenkaiiii/gg-agent@5.79.1
  - @kenkaiiii/gg-core@5.79.1

## 5.79.0

### Minor Changes

- Add GG Goals (beta): a goal orchestrator that briefs with you, then drives the work itself or with a team of builder, scout, researcher and checker workers, with goal storage, sidecar goal routes, and questions that survive reload. The write tool now overwrites instead of refusing, listing and backing up unseen lines it removes, and sed/head line views count as reads.

### Patch Changes

- @kenkaiiii/gg-ai@5.79.0
- @kenkaiiii/gg-agent@5.79.0
- @kenkaiiii/gg-core@5.79.0

## 5.78.0

### Minor Changes

- Add a built-in `/commit` that runs the project's checks and tests, reviews, commits and pushes, and make it the verification point so plain replies no longer show unchecked edits as Unverified. Give Claude models a flat edit tool schema, cache Anthropic tool-loop turns at 5 minutes (1 hour kept on user messages), keep the working directory out of the cached system prompt, count checks with read-only commands around them as verification, and retry Cloudflare 520-524 provider errors.

### Patch Changes

- @kenkaiiii/gg-ai@5.78.0
- @kenkaiiii/gg-agent@5.78.0
- @kenkaiiii/gg-core@5.78.0

## 5.77.0

### Patch Changes

- Updated dependencies [60a2495]
  - @kenkaiiii/gg-ai@5.77.0
  - @kenkaiiii/gg-agent@5.77.0
  - @kenkaiiii/gg-core@5.77.0

## 5.76.0

### Minor Changes

- Add a Project Health scan and 0–100 score (file size, repo hygiene, safety net, debt markers) served to the app, let checklist records carry owner-accepted findings that no longer block a pass, and remove dead TUI code.

### Patch Changes

- @kenkaiiii/gg-ai@5.76.0
- @kenkaiiii/gg-agent@5.76.0
- @kenkaiiii/gg-core@5.76.0

## 5.75.1

### Patch Changes

- Share git/GitHub repo pollers across app windows on the same repo, recover Haiku 5.5's split `edits`/`new_text` edit arguments, and request "omitted" Anthropic adaptive thinking for faster Haiku 5.5 output.
  - @kenkaiiii/gg-ai@5.75.1
  - @kenkaiiii/gg-agent@5.75.1
  - @kenkaiiii/gg-core@5.75.1

## 5.75.0

### Minor Changes

- Add Claude Haiku 5.5 (1M context, 128K output, full low→max thinking) in place of Haiku 4.5, Kimi K2.7 Code HighSpeed on Moonshot, and Kimi K2.7 Code plus DeepSeek V4.1 Flash on Hugging Face (replacing Qwen3 Coder 480B). Anthropic thinking now streams as readable summaries instead of empty blocks, and Codex reasoning sections are separated. The system prompt shrank from ~31.5K to ~9.2K characters: rarely used tools are deferred and load automatically the first time the model calls them, and follow-up tools (`wait_agent`, `task_output`) are promoted as soon as their trigger runs. Checklist findings are flagged when the code has changed since they were recorded.

### Patch Changes

- 4f763ed: Add a "Don't embarrass me" checklist item. It reviews the project the way an experienced developer taking it over would. It flags rookie and unreviewed-AI tells such as committed junk, leftover AI notes and comments, duplicated libraries, silenced type checks and hard-coded values. Findings are ranked by how quickly a reviewer would spot them.
- 4f763ed: Packages now declare Node.js 22 or newer as their supported runtime, matching what CI tests. `ggcoder` no longer ships its internal benchmark scripts in the npm tarball, and `gg-core` now has a README covering the model registry, auth storage and local-model discovery.
- Updated dependencies [4f763ed]
  - @kenkaiiii/gg-ai@5.75.0
  - @kenkaiiii/gg-agent@5.75.0
  - @kenkaiiii/gg-core@5.75.0

## 5.74.3

### Patch Changes

- Fix plans getting stuck awaiting approval: the desktop review box now opens once a submitted plan is genuinely waiting on the user (including after autopilot hands it back, errors, or is skipped, and on reconnect), a run that stops mid-plan is reminded to submit, plan revisions run in read-only plan mode, and accepting a plan waits for background compaction.
  - @kenkaiiii/gg-ai@5.74.3
  - @kenkaiiii/gg-agent@5.74.3
  - @kenkaiiii/gg-core@5.74.3

## 5.74.2

### Patch Changes

- Skip verification feedback on exploration commands, accept harmless stderr redirects and `python -m ruff/mypy/pyright` as checks, defer `steroids`/`subagent` tools to cut the per-request prefix, and run only user-named checks
  - @kenkaiiii/gg-ai@5.74.2
  - @kenkaiiii/gg-agent@5.74.2
  - @kenkaiiii/gg-core@5.74.2

## 5.74.1

### Patch Changes

- Align OpenAI Ultra with Codex: Astra/Sol send `xhigh` effort for Ultra, OpenAI sub-agents inherit the parent's thinking level (capped to the child model's ladder), and the live system prompt's delegation policy refreshes when effort or model changes.
  - @kenkaiiii/gg-ai@5.74.1
  - @kenkaiiii/gg-agent@5.74.1
  - @kenkaiiii/gg-core@5.74.1

## 5.74.0

### Minor Changes

- Add a persistent project health checklist, clearer chat errors and recovery guidance, reliable plan-review handoffs, fail-fast verification feedback, and reference lookup for configless JavaScript projects.

### Patch Changes

- @kenkaiiii/gg-ai@5.74.0
- @kenkaiiii/gg-agent@5.74.0
- @kenkaiiii/gg-core@5.74.0

## 5.73.0

### Minor Changes

- Add a multi-file `files` form to the `edit` tool and tighten agent prompts (edit batching, bug fixes with a small regression test, preloaded instruction files, leaner skill loading) to cut model round trips; GG now edges out Codex on gpt-6-astra.

### Patch Changes

- @kenkaiiii/gg-ai@5.73.0
- @kenkaiiii/gg-agent@5.73.0
- @kenkaiiii/gg-core@5.73.0

## 5.72.0

### Minor Changes

- OpenAI requests (ChatGPT login and API key) now default to the faster request shape: gpt-5.6/gpt-6 models on the Codex route drop the Responses-Lite shape, so a response can carry several tool calls instead of one, and tools are sent without strict schemas, so calls no longer spell out every optional argument as null. Two new settings, `codexResponsesLite` and `codexStrictTools` (`auto`/`on`/`off`), restore the previous behaviour. Gemini no longer rejects every request whose tools use exclusive numeric bounds (zod `.positive()`/`.lt()`); they are rewritten to inclusive ones. In the desktop app, the `subagent` tool no longer crashes with "Unknown option '--thinking'": the sidecar's JSON mode now accepts the flag, and the flag-parity test covers it. `web_search` moves to the on-demand tool catalog, the `subagent` description points at `spawn_agent`'s agent roster instead of repeating it, and the system prompt, tool hints, Motion prompt and Motion skills are tightened.

### Patch Changes

- @kenkaiiii/gg-ai@5.72.0
- @kenkaiiii/gg-agent@5.72.0
- @kenkaiiii/gg-core@5.72.0

## 5.71.0

### Minor Changes

- Motion mode gains a shared animation kit (`library/kit/moves.js`) and new tools. The cue export (`bin/cues.mjs`) loads a composition in HyperFrames' Chrome and writes the sounds it marked with `kit.cue(tl, at, sfx)` to `cues.json` in root-timeline time, with the camera's speed curve, so retiming the animation moves every sound with its event. `bin/motion-blur.mjs` renders real motion blur, `bin/music-fit.mjs` cuts a music track to the picture's length on whole bars, and `bin/reference-study.mjs` measures a reference video's pace and cuts. The library adds 10 pieces (camera rig, chain knock, gather to logo, morph carry, one-shape journey, open from subject, request to result, scale dive, screen replica steps, zoom into card), and the Motion references and skills are expanded. The automatic Ideal review, the verification gate and the Motion check tool are removed, which makes turns shorter and cheaper; the `idealReviewEnabled` setting keeps its name and now switches only the loop-break and re-grounding nudges. A full-file `cat` in `bash` now counts as reading the file, so `edit`/`write` no longer ask for a redundant `read`. Images returned by MCP tools now show as previews, and restored sessions keep tool images clickable. OAuth token requests time out after 30 seconds instead of holding the auth lock forever, and the Telegram bot no longer hangs on a dead connection or spins on API errors. The bundled skills are refreshed.

### Patch Changes

- @kenkaiiii/gg-ai@5.71.0
- @kenkaiiii/gg-agent@5.71.0
- @kenkaiiii/gg-core@5.71.0

## 5.70.0

### Minor Changes

- Add a Node `debug` tool (breakpoints, stepping, evaluate), parent-set acceptance checks for helper agents, test-impact hints after edits, and repair hints for malformed tool calls. Long foreground commands now move to the background instead of being killed, sub-agents and compaction fall back to the active model when the chosen one is unavailable, and background commands are stopped before any slow teardown when the app quits.

### Patch Changes

- @kenkaiiii/gg-ai@5.70.0
- @kenkaiiii/gg-agent@5.70.0
- @kenkaiiii/gg-core@5.70.0

## 5.69.0

### Minor Changes

- Add cold prompt-cache detection, engine-generated receipts for helper agent reports, prompt-injection warnings on untrusted tool output, idle shutdown and progress-aware timeouts for MCP servers, instant interrupt of running tools on steering, smarter truncation notes, a hardened persistent shell, and a catastrophic-command guard that also catches Windows backslash paths.

### Patch Changes

- @kenkaiiii/gg-ai@5.69.0
- @kenkaiiii/gg-agent@5.69.0
- @kenkaiiii/gg-core@5.69.0

## 5.68.1

### Patch Changes

- Improve prompt-cache reuse in image-heavy conversations by pruning older images in batches, add content-free cache diagnostics, and speed up Motion source checks with bounded parallel browser pages.
  - @kenkaiiii/gg-ai@5.68.1
  - @kenkaiiii/gg-agent@5.68.1
  - @kenkaiiii/gg-core@5.68.1

## 5.68.0

### Minor Changes

- Add keep-awake while the agent works, user/project stream rules, soft ask_user deadlines with late answers, shell/package/destructive-git threat guards, and plan-step compaction policy

### Patch Changes

- @kenkaiiii/gg-ai@5.68.0
- @kenkaiiii/gg-agent@5.68.0
- @kenkaiiii/gg-core@5.68.0

## 5.67.1

### Patch Changes

- Fix Autopilot review: list the files changed this turn, keep the corpus warning on the verdict line, frame reviews as machine reviews, and stop unrecognized read-only checks from leaving verified work stuck Unverified.
  - @kenkaiiii/gg-ai@5.67.1
  - @kenkaiiii/gg-agent@5.67.1
  - @kenkaiiii/gg-core@5.67.1

## 5.67.0

### Minor Changes

- GG Motion now screens every render for harmful flashing (WCAG 2.3.1, more than three flashes a second), reports audio loudness and true peak instead of a bare pass/fail, and asks a few plain-language questions before starting a new video from an open prompt.

### Patch Changes

- @kenkaiiii/gg-ai@5.67.0
- @kenkaiiii/gg-agent@5.67.0
- @kenkaiiii/gg-core@5.67.0

## 5.66.4

### Patch Changes

- Project discovery no longer lists folders the user never worked in. A hidden folder, or a folder inside one, is never inferred as a projects root, so tool folders like `<repo>/.gg` stop filling the picker with their `uploads`, `plans`, `skills` and PR worktrees; roots configured in settings are still always scanned. A GG Coder session store only counts once one of its sessions records a message (the rule `listRecentSessions` already used), so sessions that were started but never used no longer add projects or refresh a project's last-active time. The sub-agent worker now finishes writing its durable turn record before announcing the turn as done, so an adopting parent never sees a finished turn with no record behind it.
  - @kenkaiiii/gg-ai@5.66.4
  - @kenkaiiii/gg-agent@5.66.4
  - @kenkaiiii/gg-core@5.66.4

## 5.66.3

### Patch Changes

- 946c459: Close six gaps found in the ecosystem scan. Secret redaction now hides the whole password in URLs with no username (`redis://:pw@host`) or an `@` inside the password, both of which previously leaked. ChatGPT-login replies cut off at the output limit now report `max_tokens` (so the agent continues them) instead of passing as finished, a stream that ends early is retried instead of running a tool call with cut-off arguments, and reasoning that only led into a dropped call is no longer replayed. `write` now refuses to overwrite a file the model has only partly read (offset/limit or the 2000-line cap) and names the unread lines, and clearing, rewinding, branching or resuming a conversation makes the model re-read files before changing them. `bash` no longer runs a command whose Stop arrived during sandbox setup, and no longer hangs until the timeout when a command leaves a process running with `&`. Invisible characters are stripped from AGENTS.md/CLAUDE.md, skills, agent files and custom commands before they reach the model. The OS sandbox library is updated to 0.0.78, which fixes a Linux race that could leave a protected file unprotected.
- Updated dependencies [946c459]
  - @kenkaiiii/gg-ai@5.66.3
  - @kenkaiiii/gg-agent@5.66.3
  - @kenkaiiii/gg-core@5.66.3

## 5.66.2

### Patch Changes

- Sub-agents that reach their time limit now answer from what they gathered instead of coming back empty. The independent Ideal reviewer gets its own 2-minute turn limit followed by the tool-free recovery turn, rather than being killed by the parent's wait with no verdict, and the recovery turn is capped at the plan-mode effort ceiling, since at full effort it could spend its 60 seconds thinking and return nothing. `motion_check` adds a `spot: true` mode that runs the layout audit on only the rendered frames inside the given windows (at most 240) and never counts as delivery verification, reuses a passing source audit while the project source is unchanged, lists every distinct error that fits the report instead of only the first 15, and names stale holds alongside the freezes it detected so a hold plan is fixed in one step.
  - @kenkaiiii/gg-ai@5.66.2
  - @kenkaiiii/gg-agent@5.66.2
  - @kenkaiiii/gg-core@5.66.2

## 5.66.1

### Patch Changes

- Updated dependencies [7dd643f]
  - @kenkaiiii/gg-ai@5.66.1
  - @kenkaiiii/gg-agent@5.66.1
  - @kenkaiiii/gg-core@5.66.1

## 5.66.0

### Minor Changes

- Add GG Motion, the desktop app's video workspace: it plans, designs and renders MP4 videos from a prompt, using bundled fonts, music, sound effects, a style library and 3D, and designs every video from a shared motion-language guide rather than fixed templates. Motion is still a work in progress; `max` thinking gives the best results. Replace Claude Sonnet 5 with Claude Sonnet 5.5 (same 1M context and 128K output, now with `xhigh`) as the Anthropic default and compaction model. Sub-agent turns that stop on a loop error now fail instead of passing the child's mid-task narration off as its answer, and the `read` tool's error explains that `offset` takes one line number, not a range.
- 331e868: Replace GPT-6 Sol with GPT-6.1 Sol (`gpt-6.1-sol`, released 2026-09-29). It keeps Sol's shape — 1.05M context on the public Responses API, 272K on the ChatGPT OAuth/Codex route, 128K output, text+image input, $2/$10 per MTok (cached input $0.10) — but now starts at `low` effort, matching OpenAI's Codex catalog. It runs the full ladder up to `ultra`, where it gets the proactive async-subagent orchestration prompt.

  GPT-6.1 Sol is the new OpenAI default (registry, CLI, benchmarks), and GPT-6 Luna stays the fast subagent model. The login hub, footer names, README, and the "not in catalog" error hint now say GPT-6.1 Sol. `gpt-6-sol` is retired: a saved session still on it falls back to the provider default on next start. GPT-6 ids with a point release (`gpt-6.1-*`) now get the Codex responses-lite transport and the six-rung effort ladder; a bare `gpt-6-` prefix check would have missed them.

### Patch Changes

- Updated dependencies
- Updated dependencies [331e868]
  - @kenkaiiii/gg-ai@5.66.0
  - @kenkaiiii/gg-core@5.66.0
  - @kenkaiiii/gg-agent@5.66.0

## 5.65.1

### Patch Changes

- Expose in-flight LSP call counts on the language-server pool and speed up the ACP and background-process test suites.
  - @kenkaiiii/gg-ai@5.65.1
  - @kenkaiiii/gg-agent@5.65.1
  - @kenkaiiii/gg-core@5.65.1

## 5.65.0

### Minor Changes

- Add Kimi K2.8 Preview (Kimi sign-in), DeepSeek V4.1 Flash with image input, Sakana Fugu Max, and Qwen3.8 Max as the OpenRouter default; retire DeepSeek V4 Flash ids; refresh expired OAuth credentials reached through model storage keys; stop `git status` preludes from re-arming the verification gate.

### Patch Changes

- @kenkaiiii/gg-ai@5.65.0
- @kenkaiiii/gg-agent@5.65.0
- @kenkaiiii/gg-core@5.65.0

## 5.64.3

### Patch Changes

- Stop the stream stall watchdog from killing large tool-call edits and long silent thinking: 5min idle budget inside an open tool call, 10min/15min silent-thinking idle/hard caps, thinking-aware non-streaming fallback cap, and visible retries after a long failed attempt.
  - @kenkaiiii/gg-ai@5.64.3
  - @kenkaiiii/gg-agent@5.64.3
  - @kenkaiiii/gg-core@5.64.3

## 5.64.2

### Patch Changes

- Fix redaction marking objects shared by siblings as `[CIRCULAR]`, which corrupted `ask_user` frames with several yes/no questions and blanked the desktop app.
  - @kenkaiiii/gg-ai@5.64.2
  - @kenkaiiii/gg-agent@5.64.2
  - @kenkaiiii/gg-core@5.64.2

## 5.64.1

### Patch Changes

- Stop web requests when network access is revoked, prevent duplicate tool calls, and report shell launch failures accurately.
  - @kenkaiiii/gg-ai@5.64.1
  - @kenkaiiii/gg-agent@5.64.1
  - @kenkaiiii/gg-core@5.64.1

## 5.64.0

### Minor Changes

- 4800b0f: Add GPT-6 Sol (`gpt-6-sol`) and GPT-6 Luna (`gpt-6-luna`), released 2026-09-22, and retire the GPT-5.6 family (Sol, Terra, Luna). There is no GPT-6 Terra — OpenAI's Codex catalog upgrades 5.6 Terra to 6 Sol. Both new models get 1.05M context on the public Responses API and 272K on the ChatGPT OAuth/Codex route, 128K output, text+image input, and the responses-lite transport. Sol costs $2/$10 per MTok, defaults to `medium` effort, and runs the full ladder up to `ultra`, where it gets the proactive async-subagent orchestration prompt. Luna costs $0.10/$0.50 per MTok, defaults to `medium`, and tops out at `max`.

  GPT-6 Sol is now the OpenAI default (registry, CLI, benchmarks), and GPT-6 Luna is the fast model for subagents. The login hub, footer names, README, and the "not in catalog" error hint list GPT-6 Astra, Sol, and Luna. A saved session still on a GPT-5.6 id falls back to the provider default on next start.

### Patch Changes

- Updated dependencies [4800b0f]
  - @kenkaiiii/gg-ai@5.64.0
  - @kenkaiiii/gg-core@5.64.0
  - @kenkaiiii/gg-agent@5.64.0

## 5.63.0

### Minor Changes

- Add Claude Opus 5.5 (`claude-opus-5-5`) and retire the Opus 5 entry. Fable-5.1-class output at $4/$20 per MTok with 1M context and the full adaptive effort ladder; provider pages, CLI defaults, and footers now name Opus 5.5. Fast mode (gated `speed: "fast"` research preview) is documented but not wired up.

### Patch Changes

- @kenkaiiii/gg-ai@5.63.0
- @kenkaiiii/gg-agent@5.63.0
- @kenkaiiii/gg-core@5.63.0

## 5.62.0

### Minor Changes

- Add the newly released Grok 4.7 and Xiaomi MiMo-V2.6 family to the model registry. xAI defaults to Grok 4.7 (500K context, image input, reasoning up to xhigh) and retires the superseded Grok 4.6/4.5. Xiaomi ships the full-modal MiMo-V2.6-Pro (new default), low-cost MiMo-V2.6-Flash (now the fast/scout model), and API-Credits-only MiMo-V2.6-Pro-UltraSpeed, retiring the V2.5 ids ahead of their 2026-10-21 platform deprecation. Login provider descriptions and the video-support guidance are updated to match.

### Patch Changes

- @kenkaiiii/gg-ai@5.62.0
- @kenkaiiii/gg-agent@5.62.0
- @kenkaiiii/gg-core@5.62.0

## 5.61.1

### Patch Changes

- Fix slow agent turns on large contexts: latency-capped compaction triggers (evidence-based per provider), prompt-scaled first-event stream timeout, and per-turn prompt-cache health observability.
  - @kenkaiiii/gg-ai@5.61.1
  - @kenkaiiii/gg-agent@5.61.1
  - @kenkaiiii/gg-core@5.61.1

## 5.61.0

### Minor Changes

- Add real UI library integration: `ui_registry` discovers and inspects public Bklit/Kokonut components, supporting shadcn source, and Motion animation APIs; `ui_adopt` plans and adopts registry source into React projects with TypeScript import relocation, prerequisite/conflict checks, attribution, and never overwrites user files. Bundled `evidence-led-ui` skill now routes relevant React UI work to these tools.

### Patch Changes

- @kenkaiiii/gg-ai@5.61.0
- @kenkaiiii/gg-agent@5.61.0
- @kenkaiiii/gg-core@5.61.0

## 5.60.9

### Patch Changes

- Tighten UI skill guidance for shared focus indicators, dropdown interaction checks, and concise supporting copy that preserves essential instructions.
  - @kenkaiiii/gg-ai@5.60.9
  - @kenkaiiii/gg-agent@5.60.9
  - @kenkaiiii/gg-core@5.60.9

## 5.60.8

### Patch Changes

- Fix temporary-file access across macOS, Linux, and Windows, including Git Bash /tmp paths, while preserving workspace write protections.
  - @kenkaiiii/gg-ai@5.60.8
  - @kenkaiiii/gg-agent@5.60.8
  - @kenkaiiii/gg-core@5.60.8

## 5.60.7

### Patch Changes

- Fix missing tool images in ACP clients during live updates and when restoring saved conversations.
  - @kenkaiiii/gg-ai@5.60.7
  - @kenkaiiii/gg-agent@5.60.7
  - @kenkaiiii/gg-core@5.60.7

## 5.60.6

### Patch Changes

- Keep verification results scoped to the current request and prevent blocked checks from advertising a pending review handoff.
  - @kenkaiiii/gg-ai@5.60.6
  - @kenkaiiii/gg-agent@5.60.6
  - @kenkaiiii/gg-core@5.60.6

## 5.60.5

### Patch Changes

- Fix slash-command argument precedence and preserve user intent in Ken reviews. Report verification, retry, cancellation, and review outcomes from observed lifecycle events, keeping interrupted responses and pending work distinct from passing checks.
  - @kenkaiiii/gg-ai@5.60.5
  - @kenkaiiii/gg-agent@5.60.5
  - @kenkaiiii/gg-core@5.60.5

## 5.60.4

### Patch Changes

- Fix runaway deep-reasoning burn: new sessions on Codex flagship models start at the vendor-declared default thinking level instead of the ceiling, plan mode caps reasoning effort at `medium`, and responses-lite models send low verbosity for catalog parity. Also compact in the background after the final response so the next prompt doesn't pay the summarizer latency.
  - @kenkaiiii/gg-ai@5.60.4
  - @kenkaiiii/gg-agent@5.60.4
  - @kenkaiiii/gg-core@5.60.4

## 5.60.3

### Patch Changes

- Make replies easier to scan with message-aware takeaways and natural explanations, and fix queued-message cancellation races and duplicate message removal in GG App.
  - @kenkaiiii/gg-ai@5.60.3
  - @kenkaiiii/gg-agent@5.60.3
  - @kenkaiiii/gg-core@5.60.3

## 5.60.2

### Patch Changes

- Update AI provider, local transcription, and sandbox dependencies while preserving the framework APIs and keeping the CLI and desktop engine aligned.
  - @kenkaiiii/gg-ai@5.60.2
  - @kenkaiiii/gg-agent@5.60.2
  - @kenkaiiii/gg-core@5.60.2

## 5.60.1

### Patch Changes

- Recover from rejected OpenAI Codex encrypted reasoning with one automatic retry that preserves visible conversation and tool history without changing saved sessions.
  - @kenkaiiii/gg-ai@5.60.1
  - @kenkaiiii/gg-agent@5.60.1
  - @kenkaiiii/gg-core@5.60.1

## 5.60.0

### Minor Changes

- Add built-in refactoring guidance for existing projects, optional focus text for /compact, and opt-in internal session diagnostics.

### Patch Changes

- @kenkaiiii/gg-ai@5.60.0
- @kenkaiiii/gg-agent@5.60.0
- @kenkaiiii/gg-core@5.60.0

## 5.59.4

### Patch Changes

- Compaction summaries now carry failing test names forward deterministically: test failures parsed from tool results are appended to the summary in a tracked block, survive re-compaction, and are reversed when a later run passes.
  - @kenkaiiii/gg-ai@5.59.4
  - @kenkaiiii/gg-agent@5.59.4
  - @kenkaiiii/gg-core@5.59.4

## 5.59.3

### Patch Changes

- Fix replace_all re-editing replaced text (duplicate properties, skipped occurrences), reject unsafe global elision matches, and stop empty/invisible search strings from hanging or mismatching blank lines.
  - @kenkaiiii/gg-ai@5.59.3
  - @kenkaiiii/gg-agent@5.59.3
  - @kenkaiiii/gg-core@5.59.3

## 5.59.2

### Patch Changes

- Clarify agent completion status and required next actions, reject unsupported transparent image requests without repeated backend failures, and preserve prior verification after successful mixed check commands that leave source unchanged.
  - @kenkaiiii/gg-ai@5.59.2
  - @kenkaiiii/gg-agent@5.59.2
  - @kenkaiiii/gg-core@5.59.2

## 5.59.1

### Patch Changes

- Reduce repeated verification hooks by separating edit diagnostics from completion checks, sharing background-check results with Autopilot, and preserving verification after builds that leave source unchanged.
  - @kenkaiiii/gg-ai@5.59.1
  - @kenkaiiii/gg-agent@5.59.1
  - @kenkaiiii/gg-core@5.59.1

## 5.59.0

### Minor Changes

- Add GPT Image 2.5 Flare and Sunburst image generation with transparent backgrounds. Preserve intent and detailed requirements in prompt enhancement, respect the selected model's settings, and keep drafts intact on incomplete responses. Keep coding moving with background edit diagnostics, responsive dev-server readiness waits, leaner agent instructions, and clearer completion guidance after verification.

### Patch Changes

- @kenkaiiii/gg-ai@5.59.0
- @kenkaiiii/gg-agent@5.59.0
- @kenkaiiii/gg-core@5.59.0

## 5.58.1

### Patch Changes

- Fix stale login credentials when another session replaces the shared auth file with the same size and timestamp.
  - @kenkaiiii/gg-ai@5.58.1
  - @kenkaiiii/gg-agent@5.58.1
  - @kenkaiiii/gg-core@5.58.1

## 5.58.0

### Minor Changes

- Add independent read-only reviews for substantial coding tasks and model-assisted detection of unproductive retries. Keep stale loop judgments and unfinished verification from interrupting later question-only turns, and explain why a check does not count as verification.

### Patch Changes

- @kenkaiiii/gg-ai@5.58.0
- @kenkaiiii/gg-agent@5.58.0
- @kenkaiiii/gg-core@5.58.0

## 5.57.2

### Patch Changes

- Fix verification-gate false alarms: bash shells now run with pipefail so piped checks report the failing stage's exit code, `check | tail` pipelines count as verification evidence, stale failed checks are superseded by green runs at newer revisions, and verified sessions stay verified across resume.
  - @kenkaiiii/gg-ai@5.57.2
  - @kenkaiiii/gg-agent@5.57.2
  - @kenkaiiii/gg-core@5.57.2

## 5.57.1

### Patch Changes

- OpenAI tool calls now use strict (structured outputs) sampling so malformed arguments are guaranteed away at the provider, with a null-argument fallback re-parse for schemas strict mode rewrites.
  - @kenkaiiii/gg-ai@5.57.1
  - @kenkaiiii/gg-agent@5.57.1
  - @kenkaiiii/gg-core@5.57.1

## 5.57.0

### Minor Changes

- Add current-commit GitHub Actions progress to the desktop title bar, with live job counts, brief success feedback, and dismissible failures. Recognize successful checks after a git status prelude and show incomplete verification as Unverified instead of an unexpected crash.

### Patch Changes

- @kenkaiiii/gg-ai@5.57.0
- @kenkaiiii/gg-agent@5.57.0
- @kenkaiiii/gg-core@5.57.0

## 5.56.1

### Patch Changes

- Block completion and Autopilot approval when verification is missing, failed, stale, or running; preserve unresolved checks across resumed sessions, bound post-edit rechecks, and retain structured corpus-review warnings.
  - @kenkaiiii/gg-ai@5.56.1
  - @kenkaiiii/gg-agent@5.56.1
  - @kenkaiiii/gg-core@5.56.1

## 5.56.0

### Minor Changes

- Add opt-in Gemini 3.8 Flash, Gemini 3.5 Flash Lite, and experimental DeepSeek V4 Flash Vision; enable Qwen image/video input, align provider reasoning and output limits, and respect loaded local context and summary output budgets.

### Patch Changes

- @kenkaiiii/gg-ai@5.56.0
- @kenkaiiii/gg-agent@5.56.0
- @kenkaiiii/gg-core@5.56.0

## 5.55.1

### Patch Changes

- Fix Codex requests for GPT-5.6/GPT-6 models: default reasoning effort to `low` on the Responses-Lite route (these models reject `none`), which unbreaks prompt enhancement and Autopilot; only show the ChatGPT entitlement hint for OpenAI's actual "not supported with a ChatGPT account" error instead of any 400.
  - @kenkaiiii/gg-ai@5.55.1
  - @kenkaiiii/gg-agent@5.55.1
  - @kenkaiiii/gg-core@5.55.1

## 5.55.0

### Minor Changes

- 7ade77f: Fix GPT-6 Astra on the ChatGPT OAuth route. OpenAI gates Astra on the Codex client version (`minimal_client_version: 0.153.0`) and rejected our `0.144.1` header with "requires a newer version of Codex"; we now advertise `0.153.4`, the current openai/codex release. When a future model is gated the same way, the error guidance says plainly that GG Coder needs updating and to switch model meanwhile, instead of echoing OpenAI's "upgrade the app or CLI" as if it were the user's problem.

  Remove GPT-5.5 from the model registry, footers, login hub, README, and CLI defaults (OpenAI now defaults to GPT-5.6 Sol everywhere, matching the registry). Sync the desktop login hub descriptions with the registry for every provider (Claude Fable 5.1, GPT-6 Astra, GLM-5.3-Flash, OpenRouter Qwen3.6-Plus). Drop the last slash-command reference from a generic error hint so guidance reads correctly in the app.

### Patch Changes

- Updated dependencies [7ade77f]
  - @kenkaiiii/gg-ai@5.55.0
  - @kenkaiiii/gg-core@5.55.0
  - @kenkaiiii/gg-agent@5.55.0

## 5.54.1

### Patch Changes

- 5aa507b: Fix a Windows race in the cross-process compaction lock. When one session released the lock while another was acquiring it, Windows reported the mid-delete lock directory as `EPERM` rather than `EEXIST`, and the acquiring side threw instead of waiting. `EPERM`/`EBUSY`/`EACCES` on the lock `mkdir` are now treated as contention and retried on the normal poll, so simultaneous compactions coordinate cleanly on Windows too.
  - @kenkaiiii/gg-ai@5.54.1
  - @kenkaiiii/gg-agent@5.54.1
  - @kenkaiiii/gg-core@5.54.1

## 5.54.0

### Minor Changes

- 7ad7339: Add GPT-6 Astra (`gpt-6-astra`, released 2026-09-03) to the model registry — 1.05M context on the public Responses API, 272K on the ChatGPT OAuth/Codex route, 128k output, text+image input, $10/$50 MTok with cache reads at $1/MTok. It takes the full six-rung Codex effort ladder (low → medium → high → xhigh → max → ultra) and uses the same responses-lite transport and `prompt_cache_options` cache shape as the GPT-5.6 family; at `ultra` it receives the proactive async-subagent orchestration prompt, matching its `multi_agent v2` catalog entry.

  Astra is still rolling out (`visibility: hide` in OpenAI's Codex catalog), so accounts without access get the existing "not in the current Codex catalog" hint, which now names Astra among the alternatives. Through a plain OpenAI API key, OpenAI requires the Responses API for tool calling on Astra, so the Chat Completions path stays text-only — the OAuth Codex route is the supported way to run it as an agent.

### Patch Changes

- Updated dependencies [7ad7339]
  - @kenkaiiii/gg-ai@5.54.0
  - @kenkaiiii/gg-core@5.54.0
  - @kenkaiiii/gg-agent@5.54.0

## 5.53.3

### Patch Changes

- Fix a crash where a background command whose binary cannot be spawned emitted an unhandled `error` event and took the whole CLI down; the failure is now reported as a normal non-zero exit.
  - @kenkaiiii/gg-ai@5.53.3
  - @kenkaiiii/gg-agent@5.53.3
  - @kenkaiiii/gg-core@5.53.3

## 5.53.2

### Patch Changes

- Wait on background processes instead of guessing: `task_output` takes `wait_ms` and returns the moment the process exits, and a long bare `sleep` while something runs in the background is now refused and redirected there.
  - @kenkaiiii/gg-ai@5.53.2
  - @kenkaiiii/gg-agent@5.53.2
  - @kenkaiiii/gg-core@5.53.2

## 5.53.1

### Patch Changes

- Make Agent Steroids the proactive source of truth: the agent now searches the real-code corpus before planning or writing nontrivial code, fills a corpus gap via discover → ask → add (indexing allowed in plan mode), and nudges once to install Steroids when the CLI is missing.
  - @kenkaiiii/gg-ai@5.53.1
  - @kenkaiiii/gg-agent@5.53.1
  - @kenkaiiii/gg-core@5.53.1

## 5.53.0

### Minor Changes

- Add the native `steroids` tool (Agent Steroids local code corpus: search, define, show, files, repos, discover, recent, add) and the `/steroids` command that profiles the project, discovers matching repos and indexes the ones you pick. Replaces the kencode-search MCP default. Removes the Error Mom error reporter.

### Patch Changes

- @kenkaiiii/gg-ai@5.53.0
- @kenkaiiii/gg-agent@5.53.0
- @kenkaiiii/gg-core@5.53.0

## 5.52.0

### Minor Changes

- 17ca096: Add Claude Fable 5.1 (`claude-fable-5-1`, released 2026-09-01) to the model registry — 1M context, 128k output, image input, always-on adaptive thinking on the low→max ladder (no xhigh), $10/$50 MTok with cache reads at $0.25/MTok. It replaces Fable 5, which is retired from the registry and the model picker — a session still pinned to it falls back to the provider default on next start. Fable 5.1 rejects forced tool use (`tool_choice` `any`/`tool`) with a 400; gg-coder only ever sends `auto`/`none`, so no call path changes.

  The login screen now derives its provider rows from `AUTH_PROVIDERS` instead of keeping a second hardcoded copy, and a new test pins every provider description to the model registry — which caught two stale ones: Z.AI now lists GLM-5.3-Flash alongside GLM-5.3, and OpenRouter names Qwen3.6-Plus rather than just "multi-provider gateway".

### Patch Changes

- Updated dependencies [17ca096]
  - @kenkaiiii/gg-ai@5.52.0
  - @kenkaiiii/gg-core@5.52.0
  - @kenkaiiii/gg-agent@5.52.0

## 5.51.4

### Patch Changes

- Block symlink escapes from the workspace write guard, and tell custom-prompt sessions when a root is added
  - @kenkaiiii/gg-ai@5.51.4
  - @kenkaiiii/gg-agent@5.51.4
  - @kenkaiiii/gg-core@5.51.4

## 5.51.3

### Patch Changes

- Fix a duplicate final response when the Ideal review's coverage gate re-injects: the pre-coverage draft now stays held until the reviewed answer lands, and repeated injections announce themselves without stacking identical notices.
  - @kenkaiiii/gg-ai@5.51.3
  - @kenkaiiii/gg-agent@5.51.3
  - @kenkaiiii/gg-core@5.51.3

## 5.51.2

### Patch Changes

- Release a parked `ask_user` question when the user sends their own prompt instead of picking an option, so the turn resumes immediately rather than waiting out the ten-minute timeout.
  - @kenkaiiii/gg-ai@5.51.2
  - @kenkaiiii/gg-agent@5.51.2
  - @kenkaiiii/gg-core@5.51.2

## 5.51.1

### Patch Changes

- Route every end-of-reply question through the `ask_user` tool when it is registered, instead of writing it as a markdown blockquote the user has to type an answer to.
  - @kenkaiiii/gg-ai@5.51.1
  - @kenkaiiii/gg-agent@5.51.1
  - @kenkaiiii/gg-core@5.51.1

## 5.51.0

### Minor Changes

- Add the `ask_user` tool so the agent can ask a structured question mid-run and block on the answer, with the request parked until the user replies or it times out

### Patch Changes

- @kenkaiiii/gg-ai@5.51.0
- @kenkaiiii/gg-agent@5.51.0
- @kenkaiiii/gg-core@5.51.0

## 5.50.0

### Patch Changes

- Updated dependencies [10138dd]
  - @kenkaiiii/gg-core@5.50.0
  - @kenkaiiii/gg-ai@5.50.0
  - @kenkaiiii/gg-agent@5.50.0

## 5.49.11

### Patch Changes

- Cap file reads at 20 MiB and refuse symlinks and fifos at open, report interrupted tool calls as indeterminate rather than cancelled, repair crash-torn session lines, and correct a stale environment without breaking the prompt cache
  - @kenkaiiii/gg-ai@5.49.11
  - @kenkaiiii/gg-agent@5.49.11
  - @kenkaiiii/gg-core@5.49.11

## 5.49.10

### Patch Changes

- Harden the verification gate: an edited check now discloses the tamper instead of passing as proof, and a golden snapshot of the cached system-prompt prefix blocks unreviewed tool or prompt edits.
  - @kenkaiiii/gg-ai@5.49.10
  - @kenkaiiii/gg-agent@5.49.10
  - @kenkaiiii/gg-core@5.49.10

## 5.49.9

### Patch Changes

- Fix image and video attachments on Windows: write temp files to `os.tmpdir()` instead of a hardcoded `/tmp`, which does not exist on Windows and silently dropped the attachment.
  - @kenkaiiii/gg-ai@5.49.9
  - @kenkaiiii/gg-agent@5.49.9
  - @kenkaiiii/gg-core@5.49.9

## 5.49.8

### Patch Changes

- Fix GLM image attachments: route them to the real `mcp__zai_vision__analyze_image` MCP tool (with its `tool_search` unlock path) instead of a phantom tool name, gate the hint to the GLM provider only so other providers keep inline images, and raise the `zai_vision` tool-call timeout from 60s to 180s so long GLM-4.6V analyses stop getting killed mid-flight.
  - @kenkaiiii/gg-ai@5.49.8
  - @kenkaiiii/gg-agent@5.49.8
  - @kenkaiiii/gg-core@5.49.8

## 5.49.7

### Patch Changes

- Fix Hugging Face model downloads picking unpullable files and flickering progress: search now filters to real GGUF repos, repo trees are read recursively so quants in subfolders are found, split shards / vision projectors / imatrix blobs / speculative-decoding drafts are never chosen as the model, pull phase no longer jumps backwards, and failures explain rate limits instead of dumping raw terminal output.
  - @kenkaiiii/gg-ai@5.49.7
  - @kenkaiiii/gg-agent@5.49.7
  - @kenkaiiii/gg-core@5.49.7

## 5.49.6

### Patch Changes

- Shrink the published CLI bundle by 3.4MB by excluding the test suite from the build output
  - @kenkaiiii/gg-ai@5.49.6
  - @kenkaiiii/gg-agent@5.49.6
  - @kenkaiiii/gg-core@5.49.6

## 5.49.5

### Patch Changes

- Harden the sandbox against unix-socket and degraded-isolation escapes, strip invisible Unicode from MCP and web-fetch output, and attribute new diagnostics to the edit that caused them
  - @kenkaiiii/gg-ai@5.49.5
  - @kenkaiiii/gg-agent@5.49.5
  - @kenkaiiii/gg-core@5.49.5

## 5.49.4

### Patch Changes

- Tighten reply length with one total word budget nothing is exempt from, and give Ken's plan review a design bar that catches unnecessary steps, misplaced boundaries, and uncovered paths before code is written.
  - @kenkaiiii/gg-ai@5.49.4
  - @kenkaiiii/gg-agent@5.49.4
  - @kenkaiiii/gg-core@5.49.4

## 5.49.3

### Patch Changes

- Fix a crash that disabled autopilot entirely, and lock Ken's model plus the reasoning level while a run is in flight
  - @kenkaiiii/gg-ai@5.49.3
  - @kenkaiiii/gg-agent@5.49.3
  - @kenkaiiii/gg-core@5.49.3

## 5.49.2

### Patch Changes

- Verification gate now recognizes compound commands like `cd pkg && npm test`, demands verification at most once per run, and announces itself so it no longer surfaces as a second unexplained final answer.
  - @kenkaiiii/gg-ai@5.49.2
  - @kenkaiiii/gg-agent@5.49.2
  - @kenkaiiii/gg-core@5.49.2

## 5.49.1

### Patch Changes

- Close a sandbox write-root symlink escape, translate Git-Bash paths on Windows, and add a low-token outline mode to web_fetch
  - @kenkaiiii/gg-ai@5.49.1
  - @kenkaiiii/gg-agent@5.49.1
  - @kenkaiiii/gg-core@5.49.1

## 5.49.0

### Minor Changes

- 05685fe: Add Gemini 3.7 Flash (`gemini-3.7-flash`, released 2026-08-13) and retarget `deepseek-v4-pro` to DeepSeek-V4-Pro-0813 under the same API id. 3.7 Flash is Google's most capable Flash for coding and agents — 1M context, 64K output, thinking low/medium/high, video input (20 MB inline cap) — listed as a selectable option for Gemini but kept non-default because it ships on our Code Assist transport ahead of gemini-cli (issue #28802 tracks upstream); free/personal accounts get the existing account-gated 404 guidance while entitled Code Assist Standard/Enterprise accounts can use it. DeepSeek's `deepseek-v4-pro` alias now serves the first stable V4 Pro (0813, supersedes the April preview, calling name unchanged): max output corrected to 393,216 and costTier dropped to `medium` to match the ~$0.43/$0.87 per-MTok pricing; saved sessions keep working since the id is unchanged.
- 05685fe: Add Grok 4.6 (`grok-4.6`, released 2026-08-12) to the model registry and make it the xAI default — 500K context, image input, $2/$6 MTok (under 200K prompt tokens), and a `reasoning_effort` ladder that adds a new `xhigh` top rung (`low`/`medium`/`high` default/`xhigh`), which `XAI_THINKING_LEVELS` now exposes; thinking starts at `xhigh`. Grok 4.5 stays registered as a legacy option, still capped at `high` since it rejects `xhigh`. The OpenAI-compatible transport needs no changes — `xhigh` passes through `toOpenAIReasoningEffort` unchanged — so both the public API and the Grok CLI OAuth proxy serve the new model; CLI/app login defaults point at `grok-4.6`.
- 05685fe: Add "Add from Hugging Face" to the desktop app: search the Hub and pull models with Ollama, in one modal. From Connect AI Providers, the Hugging Face tile offers "Search Hugging Face and download with Ollama" next to its hosted-token login, and the Local models modal gains an "Add from Hugging Face" button. The modal debounces typed queries into a live dropdown of GGUF repos (downloads/likes inline, full keyboard navigation), and clicking a model starts `ollama pull hf.co/<repo>:<quant>` immediately — the sidecar picks the quant from the repo's real file list (Q4_K_M preferred), streams `hf_pull` progress events into a cancellable progress bar, re-scans local endpoints on success so the model appears in the picker without a restart, and maps known failures to fixes (the Ollama 0.32 hf.co pull bug → upgrade; 401 → connect an HF token, which is also passed to pulls for gated repos). Pull state lives in the sidecar, so closing the modal mid-download never cancels it — reopening reattaches. One pull at a time; client sends only validated `org/repo` ids, and the child is spawned with argv (never a shell string).
- 05685fe: Add a first-class `huggingface` provider backed by Hugging Face's Inference Providers router (`https://router.huggingface.co/v1`, OpenAI-compatible Chat Completions, one HF token with "Make calls to Inference Providers" permission). Model ids are Hub repo paths: `Qwen/Qwen3-Coder-480B-A35B-Instruct` (default; 262K context, tool-native, non-thinking Coder line) and `openai/gpt-oss-120b` (low-tier sibling for summaries and scout sub-agents; reasoning effort low/medium/high). Auth is a static API key wired through the existing apikey login flow in both TUI and desktop app, with label/logo/order entries everywhere providers are enumerated (`config`/`settings-manager`/`app-sidecar`/`auth-providers`/`ModelSelector`/`login`/`provider-labels`/`provider-logos`). Local-weight users keep the existing routes: Ollama `hf.co/...` pulls and any self-hosted OpenAI-compatible server via local endpoints.

### Patch Changes

- Updated dependencies [05685fe]
- Updated dependencies [05685fe]
- Updated dependencies [05685fe]
- Updated dependencies [05685fe]
  - @kenkaiiii/gg-ai@5.49.0
  - @kenkaiiii/gg-core@5.49.0
  - @kenkaiiii/gg-agent@5.49.0

## 5.48.0

### Minor Changes

- Add /setup-ci command: dual-mode CI setup for any stack (generate hardened CI from scratch, or audit + harden existing workflows) with Dependabot, branch-protection rulesets, and AGENTS.md

### Patch Changes

- @kenkaiiii/gg-ai@5.48.0
- @kenkaiiii/gg-agent@5.48.0
- @kenkaiiii/gg-core@5.48.0

## 5.47.0

### Minor Changes

- 8d8a93b: Add five bundled workflow skills that ship by default and route themselves: `clarify` (frontier-based requirements interview — facts self-served, only decisions reach the user), `tdd` (red-green loop with pre-agreed seams and independent expected values), `root-cause` (gated diagnosis: red repro command → ranked falsifiable hypotheses → regression test before fix), `shared-language` (CONTEXT.md glossary + ADR discipline), and `code-review` (spec and standards axes kept separate; security defers to `bulletproof`). Plus two system-prompt lines: facts-vs-decisions sorting and batched questions with recommended answers.

### Patch Changes

- @kenkaiiii/gg-ai@5.47.0
- @kenkaiiii/gg-agent@5.47.0
- @kenkaiiii/gg-core@5.47.0

## 5.46.2

### Patch Changes

- System prompt guardrails (git safety, anti-fake-green verification, reproduce-before-fix, retry circuit-breaker, question-vs-fix), bash tool safety lines (git only when asked, no shell backgrounding, PID-specific kills), and an explicit kencode-search staple in Research. Bench A/B'd with zero regressions.
  - @kenkaiiii/gg-ai@5.46.2
  - @kenkaiiii/gg-agent@5.46.2
  - @kenkaiiii/gg-core@5.46.2

## 5.46.1

### Patch Changes

- Guard the `lean` skill against killing its own host daemon: the process-cleanup reference now leads with a hard rule to trace PPID ancestry before any kill, treat memory-heavy processes as findings rather than kill targets, and leave orphan cleanup to the host startup sweep. Fixes lean sessions dying mid-run after SIGTERM-ing the app-sidecar they run inside.
  - @kenkaiiii/gg-ai@5.46.1
  - @kenkaiiii/gg-agent@5.46.1
  - @kenkaiiii/gg-core@5.46.1

## 5.46.0

### Minor Changes

- 7a4a613: Add a bundled `durable` skill for data durability — user data must survive bad migrations, crashed writes, retried webhooks, and dead servers. Two modes like its siblings: binding defaults while building (migration tooling from the first table, guards on destructive operations, constraints in the store, transactions around multi-write invariants, idempotency keys on retried writes, batched resumable backfills, backups the moment real data exists, connection/session hygiene, SQLite runtime rules) and a full pass for existing projects (backups & recovery, destructive paths, migration health, transactions & idempotency, schema integrity, runtime data safety — ranked by survivability, verified with restore/guard/migration drills). References cover the expand-contract pattern with concrete lock behavior, ORM migration traps, backup tiers with 2026 managed-provider baselines, the restore drill, outbox/idempotency patterns, and transaction-pooling session-state pitfalls.
- 7a4a613: Add a bundled `lean` skill for performance and resource efficiency — two modes like its siblings: binding defaults while building (teardown ships with the feature, bounded accumulation, lazy loading, right-sized media, streamed I/O, timeout everything) and a full-pass workflow for existing projects (baseline, sweep six areas — loading/startup, runtime responsiveness, memory, processes & lifecycle, payload & dead weight, styling consistency — rank by user impact, fix, re-verify with numbers, leave a CI guard). Covers every stack (web, backend, Electron, Tauri, mobile, native, Python, data) via per-stack playbooks, plus a memory-leak catalog and zombie/orphan process lifecycle playbook (process-tree kills, graceful shutdown, startup sweeps, container PID 1).

### Patch Changes

- @kenkaiiii/gg-ai@5.46.0
- @kenkaiiii/gg-agent@5.46.0
- @kenkaiiii/gg-core@5.46.0

## 5.45.0

### Minor Changes

- Add background-task wake rules (bash `wake` pattern/silence conditions that notify the agent instead of task_output polling), a pre-stop verification gate (a run that edited code cannot finish until a test/typecheck/lint/build command ran after the last edit), and a flag-aware read-only bash classifier for plan mode (blocks `git branch -D`, `find -delete`, `date -s`, clustered flags like `sort -ro`, and sed exec/write scripting).

### Patch Changes

- @kenkaiiii/gg-ai@5.45.0
- @kenkaiiii/gg-agent@5.45.0
- @kenkaiiii/gg-core@5.45.0

## 5.44.3

### Patch Changes

- Updated dependencies
  - @kenkaiiii/gg-ai@5.44.3
  - @kenkaiiii/gg-agent@5.44.3
  - @kenkaiiii/gg-core@5.44.3

## 5.44.2

### Patch Changes

- Fix silent agent stop when the provider returns empty responses: after retries exhaust, the loop now emits an `empty_response` truncated event, keeps the contentless assistant message out of session history so later requests aren't poisoned, and hosts (TUI + desktop sidecar) surface a clear warning instead of ending silently. Also refreshed the bulletproof skill references.
  - @kenkaiiii/gg-ai@5.44.2
  - @kenkaiiii/gg-agent@5.44.2
  - @kenkaiiii/gg-core@5.44.2

## 5.44.1

### Patch Changes

- Tell the model what went wrong when `edit` receives `edits` as a JSON-encoded string, and log the consecutive schema-rejection count so retry loops are visible.
  - @kenkaiiii/gg-ai@5.44.1
  - @kenkaiiii/gg-agent@5.44.1
  - @kenkaiiii/gg-core@5.44.1

## 5.44.0

### Minor Changes

- bc99e74: **GLM-5.3 is now the only GLM model.** Z.AI's new coding-first flagship (released 2026-08-14) replaces GLM-5.2, and GLM-5.1 / GLM-4.7 / GLM-4.7 Flash are retired from the registry — they routed to strictly worse coding for the same plan quota, and the coding endpoint already answers `glm-5.2` requests as glm-5.3. Sessions saved on any retired id fall back to the provider default.

  Same GLM-5 base as 5.2 with every gain from post-training: Z.AI reports ~50% better coding and open-source SOTA on Terminal-Bench 3.0 and Agent's Last Exam. Context window (1M) and max output (131K) are unchanged, so compaction budgeting is untouched.

  **GLM thinking is now a real effort ladder, not an on/off toggle.** ggcoder previously sent only `thinking: { type: "enabled" }`, which silently ran Z.AI's `max` default at every setting. The endpoint in fact declares `none, minimal, low, medium, high, xhigh, max` (an unknown value 400s with that list), so `low / medium / high / xhigh / max` are now selectable and sent as `reasoning_effort` alongside the toggle. Measured end-to-end on one hard reasoning prompt: `low` → 0.8K reasoning chars in 15s, `high` → 3.2K in 28s, `max` → 24.9K in 129s. The default stays `max`, matching what the server was already doing, so existing behaviour is unchanged — but dialing effort _down_ is now possible for the first time.

  Note `max` is kept as `max` on the wire for GLM rather than remapped to `xhigh` the way OpenAI-compatible efforts are: GLM spells its own top rung `max`.

  With no low-cost GLM sibling left, compaction-summary and scout sub-agent routing keep GLM-5.3 instead of downshifting — the existing graceful fallback, no crash and no cross-provider jump.

### Patch Changes

- Updated dependencies [bc99e74]
  - @kenkaiiii/gg-ai@5.44.0
  - @kenkaiiii/gg-core@5.44.0
  - @kenkaiiii/gg-agent@5.44.0

## 5.43.0

### Minor Changes

- Add an explicit code-minimization ladder to the Code Quality prompt section, and a `hook_armed` event so clients can hold a candidate final answer back until the Ideal review decides.

  The ladder is ordered and stop-at-first-hit (YAGNI, reuse what the repo already has, standard library, native platform feature, installed dependency, one line, then the minimum code that works). Benchmarked A/B against the previous prose-only section — 5 iterations per cell, every artifact executed against functional tests — it holds correctness (100% exec pass, no new dependencies, no turn-cap hits) while producing 50-76% less code and 21-38% fewer output tokens. Safety is explicitly exempt: input validation at trust boundaries, error handling that prevents data loss, security, accessibility, and anything explicitly requested are never minimized away.

  `hook_armed` fires on both edges as soon as a run crosses the Ideal-review gate, before the candidate final answer streams, so a client renders hook then reviewed answer instead of flashing a draft it deletes.

### Patch Changes

- @kenkaiiii/gg-ai@5.43.0
- @kenkaiiii/gg-agent@5.43.0
- @kenkaiiii/gg-core@5.43.0

## 5.42.0

### Minor Changes

- Add per-repo MCP trust: adding a project-scope MCP server now auto-trusts that repo so its `.gg/mcp.json` servers connect on next load without enabling the global `trustProjectMcpServers` toggle.

### Patch Changes

- @kenkaiiii/gg-ai@5.42.0
- @kenkaiiii/gg-agent@5.42.0
- @kenkaiiii/gg-core@5.42.0

## 5.41.1

### Patch Changes

- Security hardening: authenticate the app sidecar daemon with a per-launch bearer token, drop open CORS, gate repo-controlled `.gg/mcp.json` servers behind a trust setting, and bump vulnerable dependencies.
  - @kenkaiiii/gg-ai@5.41.1
  - @kenkaiiii/gg-agent@5.41.1
  - @kenkaiiii/gg-core@5.41.1

## 5.41.0

### Minor Changes

- 5f49c4a: Add a bundled `bulletproof` skill that hardens what you are shipping against a real attacker, on any target — web, API, CLI, desktop, mobile, embedded, smart contract, ML pipeline, or game. It profiles the attack surface from the code, ranks by what actually breaches small teams (exposed secrets, missing authorization at the data layer, supply-chain and install-time execution) rather than by what is most interesting, builds the control instead of describing it, and leaves a regression test and CI gate behind. It never certifies software as secure and never produces exploit code.

  Its references cover the 2026 threat landscape — AI-orchestrated intrusion, self-propagating registry worms, slopsquatted packages, CI cache poisoning — plus per-platform playbooks, agent/LLM/MCP surfaces, and the secure defaults to write the first time. Every dated claim carries a verified/snapshot/uncertain marker so stale advisories are not asserted as current.

  **The `/bullet-proof` slash command is removed** — it is now the `bulletproof` skill. The skill routes itself, so security review no longer depends on remembering a command, and it also fires inline while you build instead of only after. One source of truth instead of a command prompt that drifts from it.

  Security defaults are also always on: the system prompt now tells the agent to write the safe version during normal feature work — treat external input as hostile, parameterize queries, authorize at the data layer, never commit or log a secret, confirm a dependency exists before adding it, and never silently weaken a security control.

### Patch Changes

- @kenkaiiii/gg-ai@5.41.0
- @kenkaiiii/gg-agent@5.41.0
- @kenkaiiii/gg-core@5.41.0

## 5.40.1

### Patch Changes

- 356db7d: Make replies answerable at a glance: the "How to Talk" section now reserves markdown blockquotes for the one thing only the user can decide (`> **<the ask>?** <what happens next>`) and forbids them everywhere else, so a `>` in a reply always means "you're up". Adds a compression rule (reasoning, findings, and history earn a clause only when they change the next move) and a plain-language rule: keep the exact term or identifier, but say what it does or risks in the same sentence the first time it appears, so a reply is answerable without knowing the codebase. Overlapping progress/scannability lines were folded together to pay for part of the added length.

  The rules are also reconciled so they can't pull the model in two directions: the ask defers to How to Work's single stop list instead of publishing a second one, the sentence cap says what it counts (prose — not a step list or the ask), and mid-turn speech is gated on "the plan changes" so a bare finding can't both trigger a message and be cut for not changing the next move. A new test locks all four in place.
  - @kenkaiiii/gg-ai@5.40.1
  - @kenkaiiii/gg-agent@5.40.1
  - @kenkaiiii/gg-core@5.40.1

## 5.40.0

### Minor Changes

- f56f240: Add a bundled `compliance-guard` skill that reviews what you are shipping for legal, privacy, and regulatory exposure — profiling the product from its own code, mapping observable facts to the obligations they trigger, flagging the litigation patterns that actually hit small teams, and saying plainly when a feature cannot lawfully ship as described. It never certifies compliance and routes genuinely legal questions to a lawyer.

  Skill routing now also damps unnecessary invocation: match the work rather than the topic, skip routine or narrow changes, and never re-invoke a skill already loaded in the conversation.

### Patch Changes

- @kenkaiiii/gg-ai@5.40.0
- @kenkaiiii/gg-agent@5.40.0
- @kenkaiiii/gg-core@5.40.0

## 5.39.4

### Patch Changes

- Keep long runs alive across cross-process OAuth token rotation, stop the debug log from wedging just under its size cap, retry provider timeouts that carry no error code, render the full MCP content-block union including images, theme the TUI banner and tool output instead of hardcoding dark hexes, and offer the OAuth paste route immediately on headless hosts.
  - @kenkaiiii/gg-ai@5.39.4
  - @kenkaiiii/gg-agent@5.39.4
  - @kenkaiiii/gg-core@5.39.4

## 5.39.3

### Patch Changes

- Add 14 deep ambient, space ambient, and synthwave stations to the radio picker, including SomaFM's The Dark Zone, Echoes of Bluemars Cryosleep, Ambient Sleeping Pill, and Nightride FM.
  - @kenkaiiii/gg-ai@5.39.3
  - @kenkaiiii/gg-agent@5.39.3
  - @kenkaiiii/gg-core@5.39.3

## 5.39.2

### Patch Changes

- Surface gateway error frames delivered inside HTTP 200 streams instead of swallowing them, and stop treating tokens-per-minute rate limits as context overflow.
  - @kenkaiiii/gg-ai@5.39.2
  - @kenkaiiii/gg-agent@5.39.2
  - @kenkaiiii/gg-core@5.39.2

## 5.39.1

### Patch Changes

- Fix the `code_nav` file outline: list symbols in document order instead of the language server's name-grouped order, and drop locals declared inside function bodies so real declarations are no longer buried or truncated away. `definition`, `references` and `hover` now also resolve from a symbol name alone, with no line number required.
  - @kenkaiiii/gg-ai@5.39.1
  - @kenkaiiii/gg-agent@5.39.1
  - @kenkaiiii/gg-core@5.39.1

## 5.39.0

### Minor Changes

- Add the `code_nav` language-server tool (definition, references, file outline, hover), tier rarely used built-in tool schemas behind `tool_search` to cut per-request tokens, widen `code_search` to Python, Go, Rust, Java and C#, and fix `grep` recall so dot-directories are searched and `.gitignore` is honoured.

### Patch Changes

- @kenkaiiii/gg-ai@5.39.0
- @kenkaiiii/gg-agent@5.39.0
- @kenkaiiii/gg-core@5.39.0

## 5.38.0

### Minor Changes

- 1e8efde: Make sub-agent delegation reliable: ship six bundled agents (bee, owl, researcher, worker, auditor, skeptic) on every install instead of seeding two into `~/.gg/agents`, compose a child's prompt from its agent body PLUS the Tools, project context, return contract and Environment sections rather than replacing everything, resolve a child's model from explicit `model:` frontmatter (`inherit` by default) instead of silently downgrading read-only agents to the cheap tier, expose the agent roster in `spawn_agent`'s schema, validate `tools:` names, and align wait/output budgets with the child's real timeout.

### Patch Changes

- @kenkaiiii/gg-ai@5.38.0
- @kenkaiiii/gg-agent@5.38.0
- @kenkaiiii/gg-core@5.38.0

## 5.37.0

### Minor Changes

- Add Grok subscription OAuth (SuperGrok / X Premium) with OAuth-first credential resolution and automatic API-key fallback, plus a session-archive file-descriptor leak fix

### Patch Changes

- @kenkaiiii/gg-ai@5.37.0
- @kenkaiiii/gg-agent@5.37.0
- @kenkaiiii/gg-core@5.37.0

## 5.36.0

### Minor Changes

- Extend the rank ladder from 50 to 1000 levels with 145 named ranks across 29 tiers. Levels 1-50 keep their exact names, tiers, and XP costs, so existing progress is never re-ranked; past level 50 the XP curve switches from the exponential to a steady ramp that starts at the level-50 step and grows to ~3.6k per level.

### Patch Changes

- @kenkaiiii/gg-ai@5.36.0
- @kenkaiiii/gg-agent@5.36.0
- @kenkaiiii/gg-core@5.36.0

## 5.35.1

### Patch Changes

- 8e124fd: Fix "no low surrogate in string" / Bad Request errors from Anthropic and OpenAI.

  An unpaired UTF-16 surrogate anywhere in the conversation (a model streaming a
  split emoji inside tool-call arguments, or a character-indexed truncation that
  cut an astral character in half) made the JSON request body unparseable for
  every provider — and it persisted in history, so retries and model switches
  failed identically.

  `stream()` now scrubs lone surrogates from all messages at the single provider
  boundary, and the tool-result/shell/web-fetch/grep truncation paths cut on
  character boundaries instead of splitting surrogate pairs.

- Updated dependencies [8e124fd]
  - @kenkaiiii/gg-ai@5.35.1
  - @kenkaiiii/gg-agent@5.35.1
  - @kenkaiiii/gg-core@5.35.1

## 5.35.0

### Minor Changes

- 3b9705d: Share MCP connections and language servers across sessions instead of spawning a set per session.

  A daemon runs many sessions at once — one per window, plus Ken chat and Ken autopilot within each — and each used to spawn its own child process for every MCP server and every language server. Measured on a four-window daemon: 34 processes and 3.3 GB, most of it identical work duplicated.
  - **MCP connections are now pooled per process** and reference counted, so one stdio child serves every session and exits when the last releases it. Sharing is the default for stdio servers; `shared: false` opts out a server that keeps per-caller state, and HTTP servers are never pooled because their auth and session id are per-connection. Elicitation is routed to the session whose tool call is in flight, and cancelled rather than guessed when that is ambiguous. A pooled server that exits on its own is retired from the pool, so the next session reconnects instead of inheriting a dead connection.
  - **Language servers are now pooled per (server, project root)**, so two windows open on one repo share a single tsserver stack instead of running two. Servers left unused for five minutes are reclaimed, which also releases roots that no window has open.
  - **tsserver runs two processes per root instead of four**, by disabling the syntax server and automatic typing acquisition — both exist for an interactive editor and are unused here — and caps its heap at the VS Code default.

### Patch Changes

- @kenkaiiii/gg-ai@5.35.0
- @kenkaiiii/gg-agent@5.35.0
- @kenkaiiii/gg-core@5.35.0

## 5.34.3

### Patch Changes

- Rework auto-compaction summaries: lead with the next step, cut redundant user-message transcripts and read-file lists, and supersede prior summaries instead of concatenating them
  - @kenkaiiii/gg-ai@5.34.3
  - @kenkaiiii/gg-agent@5.34.3
  - @kenkaiiii/gg-core@5.34.3

## 5.34.2

### Patch Changes

- Prevent macOS temp folders from flooding and blanking the desktop project picker.
  - @kenkaiiii/gg-ai@5.34.2
  - @kenkaiiii/gg-agent@5.34.2
  - @kenkaiiii/gg-core@5.34.2

## 5.34.1

### Patch Changes

- List project folders on disk in project discovery, add hidden-project support, and never prune skill output from context
  - @kenkaiiii/gg-ai@5.34.1
  - @kenkaiiii/gg-agent@5.34.1
  - @kenkaiiii/gg-core@5.34.1

## 5.34.0

### Minor Changes

- Add ACP file diffs and tool locations, publish plan progress as `plan` updates, and implement session/resume, session/close, session/delete, session_info_update, and message ids

### Patch Changes

- @kenkaiiii/gg-ai@5.34.0
- @kenkaiiii/gg-agent@5.34.0
- @kenkaiiii/gg-core@5.34.0

## 5.33.0

### Minor Changes

- Emit ACP `usage_update` session notifications so clients can show context-window usage, including the post-compaction drop and usage on session/new and session/load

### Patch Changes

- @kenkaiiii/gg-ai@5.33.0
- @kenkaiiii/gg-agent@5.33.0
- @kenkaiiii/gg-core@5.33.0

## 5.32.0

### Minor Changes

- Count Gemini reasoning tokens toward billed output usage, gate verification claims behind a fail-closed command classifier, select context by relevance when compacting, and add portable Agent Plugin bundles. Also ships an opt-in OS command sandbox.

### Patch Changes

- @kenkaiiii/gg-ai@5.32.0
- @kenkaiiii/gg-agent@5.32.0
- @kenkaiiii/gg-core@5.32.0

## 5.31.0

### Minor Changes

- Advertise built-in and project slash commands to ACP clients when sessions open or load.

### Patch Changes

- @kenkaiiii/gg-ai@5.31.0
- @kenkaiiii/gg-agent@5.31.0
- @kenkaiiii/gg-core@5.31.0

## 5.30.3

### Patch Changes

- Restore complete compacted-session history in ACP clients without duplicate retained messages or internal replay noise.
  - @kenkaiiii/gg-ai@5.30.3
  - @kenkaiiii/gg-agent@5.30.3
  - @kenkaiiii/gg-core@5.30.3

## 5.30.2

### Patch Changes

- Recover useful subagent findings after timeouts and prevent nested delegation from exhausting child turn budgets.
  - @kenkaiiii/gg-ai@5.30.2
  - @kenkaiiii/gg-agent@5.30.2
  - @kenkaiiii/gg-core@5.30.2

## 5.30.1

### Patch Changes

- Keep long autonomous tool runs lean by pruning stale outputs and oversized completed tool arguments.
  - @kenkaiiii/gg-ai@5.30.1
  - @kenkaiiii/gg-agent@5.30.1
  - @kenkaiiii/gg-core@5.30.1

## 5.30.0

### Minor Changes

- Add ACP session controls and make conversation compaction durable across resumes and concurrent processes.

### Patch Changes

- @kenkaiiii/gg-ai@5.30.0
- @kenkaiiii/gg-agent@5.30.0
- @kenkaiiii/gg-core@5.30.0

## 5.29.1

### Patch Changes

- Fix sub-agents hanging until their timeout instead of exiting when finished, and stop the Ideal review coverage gate from looping forever on deleted or unreadable files
  - @kenkaiiii/gg-ai@5.29.1
  - @kenkaiiii/gg-agent@5.29.1
  - @kenkaiiii/gg-core@5.29.1

## 5.29.0

### Minor Changes

- Add step-boundary transcript checkpoints and a run journal so crashes preserve completed work, MCP HTTP session recovery with single reconnect-and-replay, server-initiated elicitation support, a visual token budget for image downscaling, and capped backoff for background-process notifications.

### Patch Changes

- @kenkaiiii/gg-ai@5.29.0
- @kenkaiiii/gg-agent@5.29.0
- @kenkaiiii/gg-core@5.29.0

## 5.28.0

### Minor Changes

- List Claude Code and Codex sessions alongside GG Coder's own for a project, tagged with their source and resumable on open, replacing the `/import` slash command

### Patch Changes

- @kenkaiiii/gg-ai@5.28.0
- @kenkaiiii/gg-agent@5.28.0
- @kenkaiiii/gg-core@5.28.0

## 5.27.0

### Minor Changes

- Add `/import` for resuming Claude Code, Codex and Cursor transcripts, gate turn completion on unread background processes, and migrate MCP to SDK v2 with an on-disk tool catalog cache

### Patch Changes

- @kenkaiiii/gg-ai@5.27.0
- @kenkaiiii/gg-agent@5.27.0
- @kenkaiiii/gg-core@5.27.0

## 5.26.3

### Patch Changes

- Fix session transcript restore: rebase marker anchors when compaction rewrites a session, heal stale anchors in existing session files, skip duplicate autopilot-injected user bubbles, and restore slash commands from the persisted invocation instead of matching drifted templates
  - @kenkaiiii/gg-ai@5.26.3
  - @kenkaiiii/gg-agent@5.26.3
  - @kenkaiiii/gg-core@5.26.3

## 5.26.2

### Patch Changes

- Fix concurrent prompts starting two runs on the same session, and announce queue depth the moment the agent consumes queued steering.
  - @kenkaiiii/gg-ai@5.26.2
  - @kenkaiiii/gg-agent@5.26.2
  - @kenkaiiii/gg-core@5.26.2

## 5.26.1

### Patch Changes

- Remove the project memory journal: it duplicated what the repo already tells the agent and suppressed real verification.
  - @kenkaiiii/gg-ai@5.26.1
  - @kenkaiiii/gg-agent@5.26.1
  - @kenkaiiii/gg-core@5.26.1

## 5.26.0

### Minor Changes

- Keep long tasks running and carry project history across sessions: the agent loop can now extend an exhausted turn budget when it is still making progress, finished sub-agents and background processes announce themselves instead of needing to be polled, mid-session model switches are recorded as durable replayable state, and compaction writes past-tense project history to `.gg/memory.md` (on by default, `/memory-off` to disable).

### Patch Changes

- @kenkaiiii/gg-ai@5.26.0
- @kenkaiiii/gg-agent@5.26.0
- @kenkaiiii/gg-core@5.26.0

## 5.25.0

### Minor Changes

- Add local model support (Ollama, LM Studio, llama.cpp, vLLM) with runtime discovery, capability-gated tool/thinking support, and per-endpoint auth; add `/remove-dir` workspace command; keep the subscription usage meter from blanking on transient provider rate limits.

### Patch Changes

- @kenkaiiii/gg-ai@5.25.0
- @kenkaiiii/gg-agent@5.25.0
- @kenkaiiii/gg-core@5.25.0

## 5.24.0

### Minor Changes

- Add Markdown chat transcript export, network egress allowlist, multi-root `/add-dir`, and OpenAI-compatible reasoning-field detection

### Patch Changes

- @kenkaiiii/gg-ai@5.24.0
- @kenkaiiii/gg-agent@5.24.0
- @kenkaiiii/gg-core@5.24.0

## 5.23.3

### Patch Changes

- 1be7250: Fix Windows compatibility across project discovery, shell execution, MCP and LSP.
  - **Projects and sessions were invisible on Windows.** Every cwd extractor in
    project discovery gated on `cwd.startsWith("/")`, so a `C:\…` session header
    was rejected, discovery fell back to the lossy directory-name decode, and the
    project silently vanished from the picker. Absolute-path detection is now
    platform-agnostic (`C:\…`, `\\server\share\…`, `/…`), and both fallback
    decoders reconstruct real Windows paths.
  - **Extended-length paths no longer duplicate a project.** A cwd recorded as
    `\\?\C:\proj` (what Rust's `canonicalize()` produces) is normalized to its
    plain form on read, matching what `encodeCwd` already did on write.
  - **`persist` bash mode was completely broken on Windows.** It spawned a bare
    `bash`, but Git for Windows puts `cmd\` on PATH and `bash.exe` in `bin\`, so
    the spawn was always ENOENT. It now reuses the resolved shell, and no longer
    detaches on Windows (which only orphaned the shell past a crash).
  - **MCP stdio servers configured with `npx` never connected.** The MCP SDK
    spawns with `shell: false` and Windows' `CreateProcess` ignores `PATHEXT`, so
    the near-universal `{"command": "npx"}` config failed with an opaque
    "Connection closed". The command is now resolved across PATH × PATHEXT.
  - **LSP inline diagnostics never appeared on Windows.** Diagnostics are cached
    by `file://` URI; ours kept the drive letter's case while servers emit the
    lowercase form, so every lookup missed and LSP degraded silently.
  - **Background processes survived cancellation.** `killProcessTree` used a
    POSIX-only negative pid, leaving a timed-out command's whole descendant tree
    running. It now uses `taskkill /T /F`, resolved from `SystemRoot` rather than
    PATH.
  - `find`/`grep` glob patterns containing backslashes now match (backslash is
    picomatch's escape character, never a separator).
  - **Session persistence was broken on Windows.** `syncFile` opened the file
    read-only (`"r"`) and then called `fsync`, but Windows implements fsync as
    `FlushFileBuffers`, which requires a handle with WRITE access and fails with
    `EPERM` on a read-only one. Every durable session write funnels through that
    helper, so saving sessions, archiving cold sessions and writing redirects all
    threw. It now opens `"r+"`, and a failed flush is non-fatal (network shares
    and container overlays can reject fsync outright — losing durability there is
    acceptable, refusing to save the user's session is not).
  - @kenkaiiii/gg-ai@5.23.3
  - @kenkaiiii/gg-agent@5.23.3
  - @kenkaiiii/gg-core@5.23.3

## 5.23.2

### Patch Changes

- Fix named sub-agents receiving no MCP tools: a session with a `tools:` allow-list skipped MCP entirely unless an MCP whitelist was also set, so an agent listing `mcp__kencode-search__searchCode` silently fell back to training data. The whitelist is now derived from the agent definition and forwarded through every spawn path. Also removes the v5.22.6 seeded `auditor.md`/`skeptic.md` that shadowed the richer bundled agents, with hash-gated cleanup that leaves user-edited files untouched.
  - @kenkaiiii/gg-ai@5.23.2
  - @kenkaiiii/gg-agent@5.23.2
  - @kenkaiiii/gg-core@5.23.2

## 5.23.1

### Patch Changes

- fb85e4f: Fix Claude Opus 5's thinking-level cycle and retire Claude Opus 4.8. `thinking-level.ts` kept its own hardcoded Anthropic regexes, so Opus 5 was not recognised as adaptive and collapsed to a single non-cycling `max` level; it now exposes the full low → medium → high → xhigh → max ladder. Opus 4.8 is removed from the model registry, footers, provider descriptions, and the hardcoded JSON/RPC/sidecar/CLI defaults (all now `claude-opus-5`); gg-ai keeps wire-format support for the `claude-opus-4-8` ID since Anthropic still serves it. Also gave the Sol/Terra policy tests real timeouts so they stop flaking at vitest's 5s default.
  - @kenkaiiii/gg-ai@5.23.1
  - @kenkaiiii/gg-agent@5.23.1
  - @kenkaiiii/gg-core@5.23.1

## 5.23.0

### Minor Changes

- a6a78c2: Add Claude Opus 5 (`claude-opus-5`, released 2026-07-24) to the model registry — 1M context, 128k output, image input, adaptive thinking with the full effort ladder (low→max, xhigh included), $5/$25 MTok (same price as Opus 4.8). gg-ai treats it as an adaptive-thinking model (no interleaved-thinking beta, xhigh passes through), footers short-name it "Opus" (Opus 4.8 becomes "Opus 4.8"), login/provider descriptions mention it, and gg-boss's default boss model moves from `claude-opus-4-8` to `claude-opus-5`. Opus 4.8 stays registered as a legacy option.

### Patch Changes

- Updated dependencies [a6a78c2]
  - @kenkaiiii/gg-ai@5.23.0
  - @kenkaiiii/gg-core@5.23.0
  - @kenkaiiii/gg-agent@5.23.0

## 5.22.6

### Patch Changes

- Remove the retired /setup command and its auto-run/hint UI, fix /bullet-proof refusals with authorized-defensive-review framing plus seeded auditor/skeptic agents and batched skeptic verification, dedupe kencode/source_path guidance out of the Research section, gate the native-web-search claim to Anthropic, and slim the system prompt.
  - @kenkaiiii/gg-ai@5.22.6
  - @kenkaiiii/gg-agent@5.22.6
  - @kenkaiiii/gg-core@5.22.6

## 5.22.5

### Patch Changes

- Proactive OAuth token refresh at a lifetime-scaled threshold. Short-lived tokens (e.g. Kimi's 15-minute access token) now refresh at their halfway point instead of riding to the expiry cliff, eliminating the recurring 401s and the misleading "API Key appears invalid" run failures caused by concurrent-session refresh races. Ported from MoonshotAI/kimi-code's OAuthManager: refresh when within max(300s, lifetime × 0.5) of expiry.
  - @kenkaiiii/gg-ai@5.22.5
  - @kenkaiiii/gg-agent@5.22.5
  - @kenkaiiii/gg-core@5.22.5

## 5.22.4

### Patch Changes

- Fix memory tools killing the turn when the model sends content over the 600-character limit (over-limit input is now an ordinary, actionable tool error instead of a fatal "repeatedly issued invalid arguments" failure), make chat agents save durable memories proactively without being asked, fix false stream stalls for silent OpenAI reasoning, and anchor transcript error markers to persisted messages so resumed errors render at the bottom.
  - @kenkaiiii/gg-ai@5.22.4
  - @kenkaiiii/gg-agent@5.22.4
  - @kenkaiiii/gg-core@5.22.4

## 5.22.3

### Patch Changes

- Automatically recover from runaway tool-call streams and restore bundled TypeScript diagnostics and source inspection in the desktop sidecar.
  - @kenkaiiii/gg-ai@5.22.3
  - @kenkaiiii/gg-agent@5.22.3
  - @kenkaiiii/gg-core@5.22.3

## 5.22.2

### Patch Changes

- Keep live sessions responsive while multiple subagents stream in parallel.
  - @kenkaiiii/gg-ai@5.22.2
  - @kenkaiiii/gg-agent@5.22.2
  - @kenkaiiii/gg-core@5.22.2

## 5.22.1

### Patch Changes

- Reliability fixes from the baseline harness (bench/baseline):
  - **Truncated-stream guard (gg-ai):** a clean stream close with no terminal event (no `message_stop` / `finish_reason`) now throws a retryable `ProviderError(504)` instead of silently returning partial text as a phantom-complete `end_turn`. Applies to both the Anthropic and OpenAI-compatible providers.
  - **Sidecar bounds (ggcoder):** inbound HTTP bodies capped at 10 MB (413) via `readCappedBody`; the `~/.gg` progress `fs.watch` handle is now closed on shutdown; the project-file glob search streams and bails after 50k entries. Closes three unbounded-memory/leak paths.
  - **Cap-divergence marker (gg-agent):** `capToolResults`/`capTurnToolResults` now stamp `ToolResult.capped = { originalChars, keptChars, scope }` when they trim, so the event-transcript vs model-input divergence is programmatically visible. Internal metadata only — never serialized to the provider.
  - **Empty-part serializer fix (gg-ai):** `toAnthropicMessages` no longer emits empty text parts (user `""`, user `{text:""}`, settled assistant `""`), eliminating live Anthropic 400 "text content blocks must be non-empty" failures.
  - **Tool-id remap fix (gg-ai):** `remapToolCallId` now strips the full `toolu_` prefix (`slice(6)`), mapping `toolu_01ABC` → clean `call_01ABC` instead of the lossy double-underscore `call__01ABC`.

- Updated dependencies
  - @kenkaiiii/gg-ai@5.22.1
  - @kenkaiiii/gg-agent@5.22.1
  - @kenkaiiii/gg-core@5.22.1

## 5.22.0

### Minor Changes

- Add Kimi (Moonshot) subscription usage tracking — the usage meter now reports Kimi For Coding plan quota (weekly + rate windows) alongside Anthropic and OpenAI.

### Patch Changes

- @kenkaiiii/gg-ai@5.22.0
- @kenkaiiii/gg-agent@5.22.0
- @kenkaiiii/gg-core@5.22.0

## 5.21.0

### Minor Changes

- Kimi K3 gains its full low/high/max thinking ladder with an endpoint-aware default (high on the Kimi For Coding OAuth endpoint, matching the official CLI's plan-usage profile; max on the public API), thinking can now be fully disabled via the nested toggle, and context compaction no longer blows past the model's window on oversized turns.

### Patch Changes

- @kenkaiiii/gg-ai@5.21.0
- @kenkaiiii/gg-agent@5.21.0
- @kenkaiiii/gg-core@5.21.0

## 5.20.5

### Patch Changes

- Require generated UIs to meet WCAG 2.2 Level AA and follow ADA-aligned accessibility practices.
  - @kenkaiiii/gg-ai@5.20.5
  - @kenkaiiii/gg-agent@5.20.5
  - @kenkaiiii/gg-core@5.20.5

## 5.20.4

### Patch Changes

- Teach the bundled UI skill to avoid generic soft semantic tint-on-tint treatments.
  - @kenkaiiii/gg-ai@5.20.4
  - @kenkaiiii/gg-agent@5.20.4
  - @kenkaiiii/gg-core@5.20.4

## 5.20.3

### Patch Changes

- Strengthen the bundled UI skill with consistent content rails, control spacing, and pointer focus guidance.
  - @kenkaiiii/gg-ai@5.20.3
  - @kenkaiiii/gg-agent@5.20.3
  - @kenkaiiii/gg-core@5.20.3

## 5.20.2

### Patch Changes

- 5fb6b62: Automatically enforce session retention across desktop, CLI, and chat-agent stores, compress inactive transcripts after seven days, and cap persisted tool output at 40,000 characters. Media is migrated to deduplicated adjacent assets with backward-compatible hydration and archived sessions remain discoverable and resumable through stale saved paths.
- Updated dependencies [f4b8ec7]
  - @kenkaiiii/gg-core@5.20.2
  - @kenkaiiii/gg-ai@5.20.2
  - @kenkaiiii/gg-agent@5.20.2

## 5.20.1

### Patch Changes

- Show up to 30 recent chat sessions while keeping coding history capped at 5.
  - @kenkaiiii/gg-ai@5.20.1
  - @kenkaiiii/gg-agent@5.20.1
  - @kenkaiiii/gg-core@5.20.1

## 5.20.0

### Minor Changes

- Harden agent completion, loop recovery, workspace writes, project instructions, and subagent concurrency.

### Patch Changes

- @kenkaiiii/gg-ai@5.20.0
- @kenkaiiii/gg-agent@5.20.0
- @kenkaiiii/gg-core@5.20.0

## 5.19.6

### Patch Changes

- Filter expected usage polling, cancellation, and tool validation failures from desktop error reports.
  - @kenkaiiii/gg-ai@5.19.6
  - @kenkaiiii/gg-agent@5.19.6
  - @kenkaiiii/gg-core@5.19.6

## 5.19.5

### Patch Changes

- Report sidecar, provider, tool, and subagent failures through the desktop Error Mom integration.
  - @kenkaiiii/gg-ai@5.19.5
  - @kenkaiiii/gg-agent@5.19.5
  - @kenkaiiii/gg-core@5.19.5

## 5.19.4

### Patch Changes

- Prevent Anthropic many-image requests from failing by resizing new and restored images to provider-safe dimensions.
  - @kenkaiiii/gg-ai@5.19.4
  - @kenkaiiii/gg-agent@5.19.4
  - @kenkaiiii/gg-core@5.19.4

## 5.19.3

### Patch Changes

- Updated dependencies [b6e7562]
  - @kenkaiiii/gg-ai@5.19.3
  - @kenkaiiii/gg-agent@5.19.3
  - @kenkaiiii/gg-core@5.19.3

## 5.19.2

### Patch Changes

- Reduce long-session token usage with calibrated context estimates and preserve full oversized command output for targeted recovery.
  - @kenkaiiii/gg-ai@5.19.2
  - @kenkaiiii/gg-agent@5.19.2
  - @kenkaiiii/gg-core@5.19.2

## 5.19.1

### Patch Changes

- Cut OpenAI token burn: percentage-only compaction thresholds on authoritative provider usage, a per-turn aggregate tool-result budget that trims parallel fan-out context bombs, cheap stale tool-output pruning (superseded reads and old outputs stubbed before compaction), and autopilot now suppresses the redundant Ideal self-review while Ken owns verification.
  - @kenkaiiii/gg-ai@5.19.1
  - @kenkaiiii/gg-agent@5.19.1
  - @kenkaiiii/gg-core@5.19.1

## 5.19.0

### Minor Changes

- Add Grok 4.5 support and make Kimi prefer OAuth with automatic API-key fallback when plan usage is exhausted.

### Patch Changes

- @kenkaiiii/gg-ai@5.19.0
- @kenkaiiii/gg-agent@5.19.0
- @kenkaiiii/gg-core@5.19.0

## 5.18.0

### Minor Changes

- e00de5b: Add Kimi K3 as Moonshot's default model with its 1M-token multimodal registry metadata and endpoint-specific max-effort request handling for both the public API and Kimi Code OAuth. Keep Kimi K2.7 Code available as the dedicated coding alternative.

### Patch Changes

- Updated dependencies [e00de5b]
  - @kenkaiiii/gg-ai@5.18.0
  - @kenkaiiii/gg-core@5.18.0
  - @kenkaiiii/gg-agent@5.18.0

## 5.17.0

### Minor Changes

- a3916ff: Harden provider error handling, cancellation settlement, review evidence, LSP confidence, route-aware context limits, turn metrics, and durable child-agent recovery.

### Patch Changes

- Updated dependencies [a3916ff]
  - @kenkaiiii/gg-ai@5.17.0
  - @kenkaiiii/gg-agent@5.17.0
  - @kenkaiiii/gg-core@5.17.0

## 5.16.0

### Minor Changes

- Add persistent Jiwa behavior instructions for GG Chat, with dedicated curation tools and safer loop detection that avoids interrupting healthy progress.

### Patch Changes

- 25601bd: Bundle the evidence-led UI skill for every GG Coder installation, require models to invoke matching skills before acting, honor explicit exclusions and precedence, and align GG Coder and Ken's UI guidance around evidence-led implementation.
  - @kenkaiiii/gg-ai@5.16.0
  - @kenkaiiii/gg-agent@5.16.0
  - @kenkaiiii/gg-core@5.16.0

## 5.15.1

### Patch Changes

- Restore previous coding sessions in the desktop project picker after switching from Chat.
  - @kenkaiiii/gg-ai@5.15.1
  - @kenkaiiii/gg-agent@5.15.1
  - @kenkaiiii/gg-core@5.15.1

## 5.15.0

### Minor Changes

- Make chat-agent delegation switch the active agent in place while preserving conversation history and restoring handoffs across resumed sessions.

### Patch Changes

- @kenkaiiii/gg-ai@5.15.0
- @kenkaiiii/gg-agent@5.15.0
- @kenkaiiii/gg-core@5.15.0

## 5.14.0

### Minor Changes

- Add specialist chat agents, safer multi-window sessions, hardened web tools, and live provider usage tracking.

### Patch Changes

- @kenkaiiii/gg-ai@5.14.0
- @kenkaiiii/gg-agent@5.14.0
- @kenkaiiii/gg-core@5.14.0

## 5.13.3

### Patch Changes

- Align OpenAI prompt caching with Codex and improve cache-safe sub-agent routing.
  - @kenkaiiii/gg-ai@5.13.3
  - @kenkaiiii/gg-agent@5.13.3
  - @kenkaiiii/gg-core@5.13.3

## 5.13.2

### Patch Changes

- c0553e1: Bound historical tool-call arguments during compaction and stop retrying timed-out summary requests.
  - @kenkaiiii/gg-ai@5.13.2
  - @kenkaiiii/gg-agent@5.13.2
  - @kenkaiiii/gg-core@5.13.2

## 5.13.1

### Patch Changes

- Keep internet radio playback continuous while changing volume.
  - @kenkaiiii/gg-ai@5.13.1
  - @kenkaiiii/gg-agent@5.13.1
  - @kenkaiiii/gg-core@5.13.1

## 5.13.0

### Minor Changes

- Add parallel specialist orchestration and reliable app-exit radio cleanup.

### Patch Changes

- @kenkaiiii/gg-ai@5.13.0
- @kenkaiiii/gg-agent@5.13.0
- @kenkaiiii/gg-core@5.13.0

## 5.12.0

### Minor Changes

- Add concurrent async subagent orchestration with steering, follow-up, interruption, lifecycle tracking, and shared-workspace safeguards.

### Patch Changes

- @kenkaiiii/gg-ai@5.12.0
- @kenkaiiii/gg-agent@5.12.0
- @kenkaiiii/gg-core@5.12.0

## 5.11.0

### Minor Changes

- Add GPT-5.6 Ultra orchestration with proactive parallel subagent delegation.

### Patch Changes

- @kenkaiiii/gg-ai@5.11.0
- @kenkaiiii/gg-agent@5.11.0
- @kenkaiiii/gg-core@5.11.0

## 5.10.1

### Patch Changes

- Fix GPT-5.6 Sol, Terra, and Luna access through the ChatGPT Codex transport.
  - @kenkaiiii/gg-ai@5.10.1
  - @kenkaiiii/gg-agent@5.10.1
  - @kenkaiiii/gg-core@5.10.1

## 5.10.0

### Minor Changes

- Add OAuth subscription usage snapshots for Anthropic and OpenAI Codex.

### Patch Changes

- @kenkaiiii/gg-ai@5.10.0
- @kenkaiiii/gg-agent@5.10.0
- @kenkaiiii/gg-core@5.10.0

## 5.9.7

### Patch Changes

- Updated dependencies
  - @kenkaiiii/gg-core@5.9.7
  - @kenkaiiii/gg-ai@5.9.7
  - @kenkaiiii/gg-agent@5.9.7

## 5.9.6

### Patch Changes

- Retry read-only sub-agents on the active parent model when the cheaper model is unavailable.
  - @kenkaiiii/gg-ai@5.9.6
  - @kenkaiiii/gg-agent@5.9.6
  - @kenkaiiii/gg-core@5.9.6

## 5.9.5

### Patch Changes

- Add GPT-5.6 Sol, Terra, and Luna models to the registry; remove GPT-5.4, GPT-5.4 Mini, and GPT-5.3 Codex. Fix provider error hints to reference the model selector instead of CLI-only slash commands so they work in both the desktop app and the CLI.
  - @kenkaiiii/gg-ai@5.9.5
  - @kenkaiiii/gg-agent@5.9.5
  - @kenkaiiii/gg-core@5.9.5

## 5.9.4

### Patch Changes

- Auto-recover from context-overflow errors in the desktop app (request_too_large / 413) by wiring force-compaction + retry into AgentSession, add explicit 413 guidance, and rebrand user-facing error text to "GG Coder".
  - @kenkaiiii/gg-ai@5.9.4
  - @kenkaiiii/gg-agent@5.9.4
  - @kenkaiiii/gg-core@5.9.4

## 5.9.3

### Patch Changes

- Fix Gemini models over Code Assist OAuth: use the GA IDs from gemini-cli (`gemini-3.1-flash-lite`, wire name `gemini-3-flash` for Gemini 3.5 Flash), add Gemini 3.1 Pro (Preview) to the registry, and surface account-gated 404s as a clear entitlement message with actionable guidance instead of a raw provider error body.
  - @kenkaiiii/gg-ai@5.9.3
  - @kenkaiiii/gg-agent@5.9.3
  - @kenkaiiii/gg-core@5.9.3

## 5.9.2

### Patch Changes

- Fix retroactive XP seeding so heavy prior users spread across levels 15-25 instead of all clamping onto level 15. Full credit up to level 15, then diminishing returns beyond, hard-capped at level 25.
  - @kenkaiiii/gg-ai@5.9.2
  - @kenkaiiii/gg-agent@5.9.2
  - @kenkaiiii/gg-core@5.9.2

## 5.9.1

### Patch Changes

- Updated dependencies
  - @kenkaiiii/gg-ai@5.9.1
  - @kenkaiiii/gg-agent@5.9.1
  - @kenkaiiii/gg-core@5.9.1

## 5.9.0

### Minor Changes

- Hash-anchored span edits and opt-in persistent bash session. The edit tool gains a `{ span, lines }` form: pin a line range by its line+hash anchors from a `read` with `anchors:true` and supply only the replacement lines — no retyping existing code, stale files rejected before any write. Benchmarked on Sonnet 5 at −19% output tokens overall and −76% on repetitive code, with equal correctness. The bash tool gains `persist: true`: commands run in a long-lived session shell where cd, env vars, and shell state survive across calls (~0.3ms vs ~6.4ms per-call overhead).

### Patch Changes

- @kenkaiiii/gg-ai@5.9.0
- @kenkaiiii/gg-agent@5.9.0
- @kenkaiiii/gg-core@5.9.0

## 5.8.8

### Patch Changes

- Fix transient Ken sessions leaking to the session store (compact() and newSession() now respect the transient flag), harden autopilot verdict parsing to recover a buried line-start PROMPT keyword, and tighten Ken's autopilot contract so reasoning prose never precedes the verdict.
  - @kenkaiiii/gg-ai@5.8.8
  - @kenkaiiii/gg-agent@5.8.8
  - @kenkaiiii/gg-core@5.8.8

## 5.8.7

### Patch Changes

- Cut MCP server memory: resolve stdio servers to their real bin (via the npx on-demand cache and sole-bin matching) instead of falling back to the ~90 MB npx wrapper per connection. Covers non-bundled defaults like zai and any user-added MCP.
  - @kenkaiiii/gg-ai@5.8.7
  - @kenkaiiii/gg-agent@5.8.7
  - @kenkaiiii/gg-core@5.8.7

## 5.8.6

### Patch Changes

- Fix autopilot leaking the raw HUMAN verdict reason and teach Ken GG Coder's own capabilities so his guidance is grounded in what the tool can actually do.
  - @kenkaiiii/gg-ai@5.8.6
  - @kenkaiiii/gg-agent@5.8.6
  - @kenkaiiii/gg-core@5.8.6

## 5.8.5

### Patch Changes

- Autopilot now tells GG Coder when no human is watching: injected review prompts carry a situational-awareness preamble so the agent self-verifies its work and stops asking permission for safe, already-implied steps, while the transcript and resumed sessions still show Ken's clean instruction.
  - @kenkaiiii/gg-ai@5.8.5
  - @kenkaiiii/gg-agent@5.8.5
  - @kenkaiiii/gg-core@5.8.5

## 5.8.4

### Patch Changes

- Route read-only scout sub-agents (recon/research) to each provider's fast/cheap model via `costTier`, cutting sub-agent latency and spend with no quality risk. Writers and default sub-agents keep the parent model.
  - @kenkaiiii/gg-ai@5.8.4
  - @kenkaiiii/gg-agent@5.8.4
  - @kenkaiiii/gg-core@5.8.4

## 5.8.3

### Patch Changes

- Fix Anthropic empty-args tool calls and underscore-path project discovery. Truncated tool-input JSON now surfaces as a retryable parse error instead of emitting a phantom `args:{}` call, and eager/fine-grained tool streaming is gated behind a default-off flag. Project discovery reads the real cwd from ggcoder session headers, so projects whose path contains an underscore no longer vanish from the picker.
  - @kenkaiiii/gg-ai@5.8.3
  - @kenkaiiii/gg-agent@5.8.3
  - @kenkaiiii/gg-core@5.8.3

## 5.8.2

### Patch Changes

- Ship deferred MCP tools, leaner prompts, and smoother retry recovery for faster coding-agent turns.
  - @kenkaiiii/gg-ai@5.8.2
  - @kenkaiiii/gg-agent@5.8.2
  - @kenkaiiii/gg-core@5.8.2

## 5.8.1

### Patch Changes

- Session resume now renders 1:1 with the live transcript: stale autopilot all-clear markers are deduped and range-clamped (no more duplicate Ken bubbles bunching at the bottom of reopened sessions), queued steering prompts resume as clean bubbles without the internal wrapper, Ken "Send to GG Coder" labels, enhancer highlights, plan-mode banners, task headers, error rows, and compaction counts all persist and restore, and all-clear wording is deterministic across reopens.
  - @kenkaiiii/gg-ai@5.8.1
  - @kenkaiiii/gg-agent@5.8.1
  - @kenkaiiii/gg-core@5.8.1

## 5.8.0

### Minor Changes

- Autopilot now reviews submitted plans itself, auto-approves sound plans, requests revisions when needed, and starts implementation without a human blocker.

### Patch Changes

- @kenkaiiii/gg-ai@5.8.0
- @kenkaiiii/gg-agent@5.8.0
- @kenkaiiii/gg-core@5.8.0

## 5.7.0

### Minor Changes

- Add XP progression system: rank engine, git-based XP, persistent progress store, and sidecar progress endpoints powering the gg-app rank badge, scorecard, and level-up celebrations.

### Patch Changes

- @kenkaiiii/gg-ai@5.7.0
- @kenkaiiii/gg-agent@5.7.0
- @kenkaiiii/gg-core@5.7.0

## 5.6.3

### Patch Changes

- Fix duplicate session files created on every resume — resuming now appends to the original session file instead of forking a byte-identical copy each time.
  - @kenkaiiii/gg-ai@5.6.3
  - @kenkaiiii/gg-agent@5.6.3
  - @kenkaiiii/gg-core@5.6.3

## 5.6.2

### Patch Changes

- Optimize Ken mentor/autopilot prompt caching: fold static project context (CLAUDE.md/AGENTS.md) into the cached system prompt instead of resending it uncached every turn, and force long cache retention on Ken sessions independent of the user's global speed profile.
  - @kenkaiiii/gg-ai@5.6.2
  - @kenkaiiii/gg-agent@5.6.2
  - @kenkaiiii/gg-core@5.6.2

## 5.6.1

### Patch Changes

- Fix Ken autopilot gating, stranded prompt handling, and Ken model selection in the app sidecar.
  - @kenkaiiii/gg-ai@5.6.1
  - @kenkaiiii/gg-agent@5.6.1
  - @kenkaiiii/gg-core@5.6.1

## 5.6.0

### Minor Changes

- Autopilot Ken now has an IGNORE verdict for turns that were never real work (small talk, answered questions, mechanical git ops like commit/push), so trivial turns no longer produce a pointless "all clear" in the transcript.

### Patch Changes

- @kenkaiiii/gg-ai@5.6.0
- @kenkaiiii/gg-agent@5.6.0
- @kenkaiiii/gg-core@5.6.0

## 5.5.1

### Patch Changes

- Fix subagent tool allow-list crashing in the desktop app: the JSON-mode arg parser in `app-sidecar.ts` was missing the `--tools` flag, so any named agent with a `tools:` allow-list (bee, owl, researcher, worker) failed to spawn with "Unknown option '--tools'".
  - @kenkaiiii/gg-ai@5.5.1
  - @kenkaiiii/gg-agent@5.5.1
  - @kenkaiiii/gg-core@5.5.1

## 5.5.0

### Minor Changes

- Add autopilot Ken auto-review loop: after each turn a separate read-only Ken reviewer judges the work and either sends GG Coder back in with a fresh prompt, calls it all-clear, or flags for a human. Also auto-prune completed tasks from the sidecar task list.

### Patch Changes

- @kenkaiiii/gg-ai@5.5.0
- @kenkaiiii/gg-agent@5.5.0
- @kenkaiiii/gg-core@5.5.0

## 5.4.3

### Patch Changes

- Enforce subagent `tools:` frontmatter as an allowlist, raise the subagent turn cap to 50 with a clear cut-off signal when it's hit, and phrase `/init` and task-handoff notices for the gg-app UI instead of CLI keybinds.
  - @kenkaiiii/gg-ai@5.4.3
  - @kenkaiiii/gg-agent@5.4.3
  - @kenkaiiii/gg-core@5.4.3

## 5.4.2

### Patch Changes

- Auto-continue once when a tool call fails 3x with completely empty arguments (a provider stream glitch, not a model schema mistake), and correctly attribute the resulting error to the provider instead of mislabeling it a ggcoder bug.
  - @kenkaiiii/gg-ai@5.4.2
  - @kenkaiiii/gg-agent@5.4.2
  - @kenkaiiii/gg-core@5.4.2

## 5.4.1

### Patch Changes

- Fix gg-app auto-compaction not reserving headroom for a model's real output budget (e.g. GPT-5.5 over Codex OAuth: 272K window, up to 128K output), which let context grow until the provider rejected the turn with "exceeds the context window"; also fix the app's context-window footer to use the correct transport-specific window (Codex OAuth vs public API).
  - @kenkaiiii/gg-ai@5.4.1
  - @kenkaiiii/gg-agent@5.4.1
  - @kenkaiiii/gg-core@5.4.1

## 5.4.0

### Minor Changes

- Re-enable Claude Fable 5 in the model selector, and show clean, provider-attributed error messages (headline + guidance + reset time for usage limits) instead of raw JSON error blobs from providers like Xiaomi MiMo.

### Patch Changes

- @kenkaiiii/gg-ai@5.4.0
- @kenkaiiii/gg-agent@5.4.0
- @kenkaiiii/gg-core@5.4.0

## 5.3.0

### Minor Changes

- Add Xiaomi MiMo-V2.5-Pro-UltraSpeed, served over a separate API Credits endpoint. Xiaomi auth now supports both the existing Token Plan key and a new API Credits key — `mimo-v2.5-pro`/`mimo-v2.5` prefer the Token Plan and fall back to API Credits when that's all that's configured, while UltraSpeed requires API Credits. `ggcoder login` and the desktop login modal both let you choose which endpoint to authenticate with.

### Patch Changes

- @kenkaiiii/gg-ai@5.3.0
- @kenkaiiii/gg-agent@5.3.0
- @kenkaiiii/gg-core@5.3.0

## 5.2.0

### Minor Changes

- Add Claude Sonnet 5 (`claude-sonnet-5`, 1M context, 128k output, adaptive thinking) replacing Sonnet 4.6, and fix the Anthropic non-streaming fallback so it no longer trips the SDK's "Streaming is required for operations that may take longer than 10 minutes" pre-flight throw on large max_tokens.

### Patch Changes

- @kenkaiiii/gg-ai@5.2.0
- @kenkaiiii/gg-agent@5.2.0
- @kenkaiiii/gg-core@5.2.0

## 5.1.2

### Patch Changes

- Add a tool-steering clause that nudges the model to batch independent read-only calls (read, grep, ls, find) into one turn, cutting round-trips since tool execution is already parallel.
  - @kenkaiiii/gg-ai@5.1.2
  - @kenkaiiii/gg-agent@5.1.2
  - @kenkaiiii/gg-core@5.1.2

## 5.1.1

### Patch Changes

- Fix the gg-app Ken mentor sidecar so it follows model switches after it has been created.
  - @kenkaiiii/gg-ai@5.1.1
  - @kenkaiiii/gg-agent@5.1.1
  - @kenkaiiii/gg-core@5.1.1

## 5.1.0

### Minor Changes

- Add Ken Kai, a read-only mentor agent: a second AgentSession scoped by an `allowedTools` allow-list plus an `allowedMcpServers` whitelist (kencode-search) so it can research real code but never mutate the repo, with its advisory turns persisted alongside the build session as non-LLM custom entries that survive resume and compaction.

### Patch Changes

- @kenkaiiii/gg-ai@5.1.0
- @kenkaiiii/gg-agent@5.1.0
- @kenkaiiii/gg-core@5.1.0

## 5.0.0

### Major Changes

- Remove the `ggcoder pixel` error-tracking command and all gg-pixel SDK packages (breaking CLI change), and add test-drift detection to the ideal-review hook so editing a source file whose sibling test was left untouched now prompts the agent to update the stale test.

### Patch Changes

- @kenkaiiii/gg-ai@5.0.0
- @kenkaiiii/gg-agent@5.0.0
- @kenkaiiii/gg-core@5.0.0

## 4.15.0

### Minor Changes

- Add `code_search` AST-aware tool (TS/JS symbol chunking + BM25 ranking) and opt-in hashline anchors for read/edit (stale-edit rejection via line+hash guard).

### Patch Changes

- @kenkaiiii/gg-ai@4.15.0
- @kenkaiiii/gg-agent@4.15.0
- @kenkaiiii/gg-core@4.15.0

## 4.14.3

### Patch Changes

- Fix queued messages overriding the original task: mid-run steering prompts are now framed as concurrent instructions so the agent folds them into the current work instead of abandoning the original objective.
  - @kenkaiiii/gg-ai@4.14.3
  - @kenkaiiii/gg-agent@4.14.3
  - @kenkaiiii/gg-core@4.14.3

## 4.14.2

### Patch Changes

- Add prompt-enhancer sidecar capability with project-stack-aware terminology, and harden image attachments — malformed/unsupported images (e.g. a bad .ico) now degrade to a file note instead of failing the whole turn.
  - @kenkaiiii/gg-ai@4.14.2
  - @kenkaiiii/gg-agent@4.14.2
  - @kenkaiiii/gg-core@4.14.2

## 4.14.1

### Patch Changes

- Fix Anthropic 1h prompt-cache TTL by sending the extended-cache-ttl beta header on the streaming and prewarm paths, so `cacheRetention: "long"` no longer silently falls back to the 5-minute default.
  - @kenkaiiii/gg-ai@4.14.1
  - @kenkaiiii/gg-agent@4.14.1
  - @kenkaiiii/gg-core@4.14.1

## 4.14.0

### Minor Changes

- Add Sakana Fugu provider (Fugu, Fugu Ultra) with API-key login, high/xhigh reasoning, and a silent-reasoning stream-timeout extension.

### Patch Changes

- @kenkaiiii/gg-ai@4.14.0
- @kenkaiiii/gg-agent@4.14.0
- @kenkaiiii/gg-core@4.14.0

## 4.13.3

### Patch Changes

- Fix orphaned queued messages after an abort — drain the post-abort queue even when the run was interrupted, so a reprompt during async teardown isn't stranded.
  - @kenkaiiii/gg-ai@4.13.3
  - @kenkaiiii/gg-agent@4.13.3
  - @kenkaiiii/gg-core@4.13.3

## 4.13.2

### Patch Changes

- Add tool-call and error logging to the gg-app sidecar event bridge so fatal "invalid tool arguments" aborts leave a forensic trail in `~/.gg/gg-app-sidecar.log` (tool name, isError, result preview, and agent error events) instead of failing silently.
  - @kenkaiiii/gg-ai@4.13.2
  - @kenkaiiii/gg-agent@4.13.2
  - @kenkaiiii/gg-core@4.13.2

## 4.13.1

### Patch Changes

- Spawn dependency-backed stdio MCP servers (e.g. the default kencode-search)
  directly via `node <binScript>` instead of `npx -y <pkg>`, removing the ~100 MB
  `npm exec` wrapper process per MCP connection. Non-dependency / non-npx servers
  pass through unchanged.

  Also ships content-aware compression for bash/task_output truncation (preserves
  errors over blind tail slices) and the gg-app shared-daemon backend refactor.
  - @kenkaiiii/gg-ai@4.13.1
  - @kenkaiiii/gg-agent@4.13.1
  - @kenkaiiii/gg-core@4.13.1

## 4.13.0

### Minor Changes

- Update system prompt talk section for ADHD-readable responses

  Rewrite `renderTalkSection()` so every reply leads with the outcome word
  (Fixed/Done/Broken/Failed), enforces bottom-line-first scanning, one idea
  per line, pick-don't-menu, concrete metrics, no unresolved it-depends, and
  affirmative phrasing. Designed for fast scanning and low working memory.

### Patch Changes

- Updated dependencies
  - @kenkaiiii/gg-ai@4.13.0
  - @kenkaiiii/gg-agent@4.13.0
  - @kenkaiiii/gg-core@4.13.0

## 4.12.2

### Patch Changes

- Fix Windows sidecar crash: the session-folder name encoder (`encodeCwd`) now strips Windows extended-length path prefixes (`\\?\` and `\\?\UNC\`) and all reserved filename characters (`<>:"|?*`). Previously, Windows canonicalized cwds (`\\?\C:\Users\brams`) produced illegal folder names containing `?`, causing `mkdir` ENOENT and a fatal sidecar crash on startup — blocking OAuth/login for all Windows users.
- Updated dependencies
  - @kenkaiiii/gg-ai@4.12.2
  - @kenkaiiii/gg-agent@4.12.2
  - @kenkaiiii/gg-core@4.12.2

## 4.12.1

### Patch Changes

- Add performance benchmarks and optimize streaming, tool execution, and rendering pipeline
  - edit-diff: lazy normalization cache for fuzzy matching (5-7× faster on large files)
  - ls: parallel stat() via Promise.all (3.7-5.5× faster on large dirs)
  - StreamResult: backpressure with high/low-water marks to bound memory (10× reduction)
  - agent-loop: mixed-mode tool execution batches consecutive parallel-safe tools (2-10× faster)
  - agent-loop: per-tool timeout isolation via AbortSignal.any (prevents indefinite hangs)
  - agent-loop: gate diagnostic char-counting behind \_diagFn (eliminates per-turn overhead)
  - Markdown.tsx: block-level memoization via marked.lexer (only active block re-parses)
  - App.tsx: requestAnimationFrame-throttled appendAssistant (5-10× fewer re-renders)
  - benchmarks: full harness with before/after comparison tables (pnpm bench)

- Updated dependencies
  - @kenkaiiii/gg-ai@4.12.1
  - @kenkaiiii/gg-agent@4.12.1
  - @kenkaiiii/gg-core@4.12.1

## 4.12.0

### Minor Changes

- Add generate_image tool: generate and edit images via OpenAI gpt-image-2 through the Codex backend. Conditionally registered when OpenAI is connected. Includes inline image preview in transcript, shimmering skeleton placeholder during generation, 1:1 history reconstruction for tool-produced images and sub-agent groups on session resume, and image path exposure for multi-turn editing.

### Patch Changes

- Updated dependencies
  - @kenkaiiii/gg-ai@4.12.0
  - @kenkaiiii/gg-agent@4.12.0
  - @kenkaiiii/gg-core@4.12.0

## 4.11.3

### Patch Changes

- 1c37b11: Persist model + thinking selection per-project (per window) across app restarts.

  Previously every window's sidecar wrote its model choice to a single shared
  `defaultModel`/`defaultProvider` slot in `~/.gg/settings.json`, so switching a
  model in one window clobbered the selection for all others — and on restart
  every window defaulted to the last-written model (or fell back to the provider
  default when that provider wasn't logged in). Model + thinking preferences are
  now stored keyed by project cwd in `~/.gg/gg-app.json` and read first on boot;
  the global slot is kept only as a fallback for never-opened projects.
  - @kenkaiiii/gg-ai@4.11.3
  - @kenkaiiii/gg-agent@4.11.3
  - @kenkaiiii/gg-core@4.11.3

## 4.11.2

### Patch Changes

- a2da1f8: Fix app subagents to inherit the active model at spawn time and render completed plan-step markers cleanly.
  - @kenkaiiii/gg-ai@4.11.2
  - @kenkaiiii/gg-agent@4.11.2
  - @kenkaiiii/gg-core@4.11.2

## 4.11.1

### Patch Changes

- Fix sub-agents hanging until timeout when spawned from a host whose `argv[1]`
  isn't the CLI entry (e.g. the desktop app's sidecar). The subagent tool now
  resolves `dist/cli.js` relative to its own module instead of trusting
  `process.argv[1]`, so sub-agents run and stream NDJSON correctly in every host.
  - @kenkaiiii/gg-ai@4.11.1
  - @kenkaiiii/gg-agent@4.11.1
  - @kenkaiiii/gg-core@4.11.1

## 4.11.0

### Patch Changes

- Updated dependencies
  - @kenkaiiii/gg-core@4.11.0
  - @kenkaiiii/gg-ai@4.11.0
  - @kenkaiiii/gg-agent@4.11.0

## 4.10.2

### Patch Changes

- Fix duplicated transcript text and random whitespace in the terminal UI. The
  bottom-pinned shrink-backfill repaint reconstructed the on-screen transcript by
  re-serializing history (markdown re-render + wrapAnsi); when a row's visual
  width diverged from the terminal (wide emoji, bold/italic markdown, CJK) the
  rebuilt row count disagreed with ink's frame math, causing the repaint to
  overlap still-present rows (duplicate lines) or pad short with blank rows
  (injected whitespace). It fired on nearly every turn. The repaint is now
  disabled by default — ink falls back to a cursor-up pad-consume that never
  repaints content — eliminating both failure modes. Opt back in with
  `GG_SHRINK_BACKFILL=1`. Also adds `[scrollback]` debug logging across every
  native-scrollback write path.
  - @kenkaiiii/gg-ai@4.10.2
  - @kenkaiiii/gg-agent@4.10.2
  - @kenkaiiii/gg-core@4.10.2

## 4.10.1

### Patch Changes

- Fix `ggcoder continue` resuming the newest-created session instead of the one you last spoke in (now sorts by last-message activity), and fix inline-image scrollback corruption (base64 spew, duplicated lines, and misaligned images) by bailing the shrink-backfill text repaint when the transcript contains an image.
  - @kenkaiiii/gg-ai@4.10.1
  - @kenkaiiii/gg-agent@4.10.1
  - @kenkaiiii/gg-core@4.10.1

## 4.10.0

### Minor Changes

- Update Kimi to K2.7 (`kimi-k2.7-code`) as the Moonshot default model, replacing Kimi K2.6 across the registry, CLI, login UI, and docs.

  Harden Kimi OAuth token refresh so it no longer silently falls back to a paid Moonshot API key: refresh reuses the existing refresh token when the server doesn't rotate it, tokens are renewed proactively before expiry (60s skew), `baseUrl` is preserved across refreshes, and a genuinely-dead OAuth credential now logs a warning instead of switching billing silently.

### Patch Changes

- Updated dependencies
  - @kenkaiiii/gg-ai@4.10.0
  - @kenkaiiii/gg-agent@4.10.0
  - @kenkaiiii/gg-core@4.10.0

## 4.9.1

### Patch Changes

- Fix blank rows being reserved above short live content during streaming. The
  live-area height estimate over-counted non-text rows (slash-command info lines,
  tool/step markers), which falsely clamped the live area to its full budget and
  bottom-anchored the content — leaving a block of empty rows above it until the
  rows flushed to history. The estimate is now biased low; Ink's
  clipFrameToTerminalHeight remains the authoritative overflow backstop.
  - @kenkaiiii/gg-ai@4.9.1
  - @kenkaiiii/gg-agent@4.9.1
  - @kenkaiiii/gg-core@4.9.1

## 4.9.0

### Minor Changes

- Add LSP inline diagnostics to the edit/write tools. Successful edits now append
  compiler-grade error diagnostics (`Diagnostics in src/a.ts (informational …):
L42:7 Type 'string' is not assignable …`) so the model self-corrects type errors
  in the same turn. `typescript-language-server` + `typescript` ship bundled, so
  TS/JS diagnostics work for every user with zero setup; Python/Go/Rust/C servers
  are auto-detected from the project or PATH when present. Servers spawn lazily,
  are time-budgeted, and degrade silently — output is byte-identical when no server
  is available. Opt out with `"lspDiagnostics": false` in `~/.gg/settings.json`.

### Patch Changes

- @kenkaiiii/gg-ai@4.9.0
- @kenkaiiii/gg-agent@4.9.0
- @kenkaiiii/gg-core@4.9.0

## 4.8.7

### Patch Changes

- Fix the intermittent blank-row block appearing right before the agent's final response: the patched ink's bottom-anchor pad debt left over from a run-end frame shrink is now reclaimed when the anchor deactivates (ink fork 6.8.0-gg.2). Also: oversized flushed assistant prefixes leave live state immediately, and null-rendering items no longer inflate the live-area clamp estimate.
  - @kenkaiiii/gg-ai@4.8.7
  - @kenkaiiii/gg-agent@4.8.7
  - @kenkaiiii/gg-core@4.8.7

## 4.8.6

### Patch Changes

- Fix message vanish on slash-command submit: queueFlush now mirrors flushed rows into sessionStore.history synchronously so the patched ink's bottom-pinned repaint (menu close, resize) redraws from a current transcript. Also track /theme switches live so closure-level repaint serializers always use the active theme, not the startup theme.
  - @kenkaiiii/gg-ai@4.8.6
  - @kenkaiiii/gg-agent@4.8.6
  - @kenkaiiii/gg-core@4.8.6

## 4.8.5

### Patch Changes

- Ship the patched Ink rendering engine to npm installs. The TUI's footer-anchor and scrollback fixes live in a patched ink build that pnpm's patchedDependencies only applied inside the workspace — npm users silently got vanilla ink. ggcoder's ink dependency is now an npm alias to the published @kenkaiiii/ink fork, so every install (npm, pnpm, yarn, bun) gets the fixed renderer with no install scripts.
  - @kenkaiiii/gg-ai@4.8.5
  - @kenkaiiii/gg-agent@4.8.5
  - @kenkaiiii/gg-core@4.8.5

## 4.8.4

### Patch Changes

- Fix footer jumps and scrollback whitespace/duplication in the scrollback-mode TUI. The patched Ink now folds transcript flushes atomically into frame writes (insertBeforeFrame), anchors the frame bottom with reclaimable pad debt while the agent runs, clips frames to terminal height, and repaints in place (cursor home + eraseDown) for bottom-pinned idle height changes like the slash-command menu — so the footer stays pinned, responses have no phantom gaps, and scrollback receives no duplicate banner/prompt copies.
  - @kenkaiiii/gg-ai@4.8.4
  - @kenkaiiii/gg-agent@4.8.4
  - @kenkaiiii/gg-core@4.8.4

## 4.8.3

### Patch Changes

- Fix oversized pinned assistant items being cut off in the live area: flush tall finalized items (cumulative over the pinned set) to scrollback, and keep the height-clamp slice from starting on a blank line so the ⏺ prefix stays aligned.
  - @kenkaiiii/gg-ai@4.8.3
  - @kenkaiiii/gg-agent@4.8.3
  - @kenkaiiii/gg-core@4.8.3

## 4.8.2

### Patch Changes

- Fix TUI scrollback corruption from streaming markdown tables and inline images: table-aware live-region row estimation, pending-table height clamping and partial-row hold-back in the markdown renderer, and fixed-height inline image blocks so Ink's live-frame erase math stays in sync (no more orphaned ⏺ rows).
  - @kenkaiiii/gg-ai@4.8.2
  - @kenkaiiii/gg-agent@4.8.2
  - @kenkaiiii/gg-core@4.8.2

## 4.8.1

### Patch Changes

- Fix ENOSPC crash when session transcript writes fail (disk full) — persistence now fails soft with a one-time warning instead of killing the live session. Add automatic session transcript pruning via new `sessionRetentionDays` setting (default 30 days, 0 disables).
  - @kenkaiiii/gg-ai@4.8.1
  - @kenkaiiii/gg-agent@4.8.1
  - @kenkaiiii/gg-core@4.8.1

## 4.8.0

### Patch Changes

- Updated dependencies
  - @kenkaiiii/gg-ai@4.8.0
  - @kenkaiiii/gg-core@4.8.0
  - @kenkaiiii/gg-agent@4.8.0

## 4.7.0

### Minor Changes

- Add `task_send` tool for interactive control of background processes. Background processes started with `run_in_background` now spawn with a stdin pipe, and the agent can answer prompts, drive REPLs, and feed scaffolders via `task_send` (with optional Enter/EOF), pairing with the existing `task_output`/`task_stop` tools.

### Patch Changes

- @kenkaiiii/gg-ai@4.7.0
- @kenkaiiii/gg-agent@4.7.0
- @kenkaiiii/gg-core@4.7.0

## 4.6.3

### Patch Changes

- Updated dependencies
  - @kenkaiiii/gg-ai@4.6.3
  - @kenkaiiii/gg-agent@4.6.3
  - @kenkaiiii/gg-core@4.6.3

## 4.6.2

### Patch Changes

- Fix OpenAI OAuth account switching by adding prompt=login to authorize URL. Previously, re-running `ggcoder login` with OpenAI would silently re-approve the cached browser session, preventing users from switching accounts.
- Updated dependencies
  - @kenkaiiii/gg-core@4.6.2
  - @kenkaiiii/gg-ai@4.6.2
  - @kenkaiiii/gg-agent@4.6.2

## 4.6.1

### Patch Changes

- Updated dependencies
  - @kenkaiiii/gg-ai@4.6.1
  - @kenkaiiii/gg-agent@4.6.1
  - @kenkaiiii/gg-core@4.6.1

## 4.6.0

### Minor Changes

- Add Xiaomi MiMo-V2.5 models with native video analysis. The text-only
  `mimo-v2.5-pro` is now the Xiaomi default, and the omnimodal `mimo-v2.5`
  supports native image and video understanding. Video read through the read
  tool is now delivered to MiMo (and other non-Moonshot OpenAI-compatible video
  models) in a follow-up user message as inline base64 `video_url`, the shape
  the API accepts — fixing the fallback where the model resorted to ffmpeg frame
  extraction. The read tool is also rebuilt on model switch so its video
  capability tracks the active model.

### Patch Changes

- Updated dependencies
  - @kenkaiiii/gg-ai@4.6.0
  - @kenkaiiii/gg-agent@4.6.0
  - @kenkaiiii/gg-core@4.6.0

## 4.5.0

### Minor Changes

- Add native video analysis for Kimi K2.6, Gemini, and MiniMax. Attached and read videos are sent to the model in its required format (Kimi file-service upload, Gemini inlineData, MiniMax base64), with per-model size caps and automatic ffmpeg compression for oversized clips. Non-video models now show a clean "this model can't analyze video" message instead of an opaque provider error, and Kimi OAuth login was fixed to pass the coding-endpoint client identity.

### Patch Changes

- @kenkaiiii/gg-ai@4.5.0
- @kenkaiiii/gg-agent@4.5.0
- @kenkaiiii/gg-core@4.5.0

## 4.4.0

### Patch Changes

- Updated dependencies [9e381ad]
  - @kenkaiiii/gg-core@4.4.0
  - @kenkaiiii/gg-ai@4.4.0
  - @kenkaiiii/gg-agent@4.4.0
