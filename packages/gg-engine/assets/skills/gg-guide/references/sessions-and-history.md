# Sessions, history and the transcript

## Contents

- Starting a new session
- Resuming an earlier session
- Claude Code and Codex conversations
- Hiding and deleting
- Undo, checkpoints and rewind
- Exporting a chat
- The title row
- The More panel
- Context usage and compaction
- The transcript
- Images in the transcript
- Answering GG's questions
- MCP server input requests
- Error notices
- Toasts and confirmations
- Moving around the transcript
- Common questions

A session is one conversation with GG in one window. This page covers starting, resuming and saving sessions, how much context they use, and everything that shows up in the transcript. For the composer, `!` commands and `/` commands see `code-mode.md`. For Chat, Motion and Goals windows see `chat-motion-goals.md`. For where saved sessions live on disk see `troubleshooting-and-data.md`.

## Starting a new session

- Click a mode on the icon rail (**Code**, **Chat**, **Goal** or **Motion**). For Code, click the + next to a project in the sidebar, or open a new folder with **Open a project**. **Chat** and **Motion** open a fresh session straight away, and **Goal** opens the **New goal** page.
- The square-and-pencil button sits in the left rail, or in the title row when the rail is hidden. Its name follows the mode: **New session**, **New chat**, **New goal**, **New video** or **New channel**.
- In the sidebar, point at a project and click its + (**New session here**) to start a fresh session in it right away.
- Inside a window, that button (or Cmd/Ctrl+N) starts a fresh session in the same window and project. If GG is still working, that run carries on in the background.
- A new session starts with an empty context. Skills and MCP tools added since the last session are picked up.

## Resuming an earlier session

- The sidebar lists each project's recent sessions under **Projects**. Click one to reopen it. Each row starts with its status mark (see `getting-started.md`).
- For the full list, right-click the project in the sidebar and choose **All sessions**. Its earlier sessions are listed, with a search box and **+ New session**.
- Clicking a project's row in the sidebar folds its sessions away, or shows them again. A chevron shows which way it is, and the choice is remembered on this computer. A search shows every match, even in folded projects.
- A session that is open in a window is listed once, under its project, with "Open here" or "Open in another window" in its tooltip.
- A session that's working or waiting on you says so in words on its row, beside its mark: "Working", "Needs you", "Plan ready" or "Hit a limit". Other rows show how long ago they were active.
- A session that works in its own GG-made worktree (from the branch picker or Fix all) shows its branch on the row, so it reads apart from the project's own sessions.
- With a session row focused, F2 renames it and Delete deletes it (asking first), the same as **Rename** and **Delete…** in its right-click menu. A session that's still working can't be deleted.
- Each row shows a preview of the conversation, when it was last active, and how many messages it has (for example "42 msgs").
- Click a row to reopen it. If the session is already open in another window, that window comes to the front instead. Otherwise it opens here, even while this window is working: the session you leave keeps working in the background, with a turning ring on its row, and clicking it again picks it back up. The transcript comes back as the real back-and-forth, including files you referenced.
- If the project has none yet, the list says **No previous sessions yet.** If the list fails to load, click **Try again**.
- Press Cmd/Ctrl+K, then type part of a session title or project name in the **Search** field at the top of the sidebar.
- To go back to the project's sessions from an open code window, right-click the project in the sidebar and choose **All sessions**. Chats, videos and goals are listed in the sidebar.

## Claude Code and Codex conversations

- GG Coder can find projects you've worked on in Claude Code or Codex. Their original conversations don't appear in the sidebar, **All sessions** or search.
- Copies you already imported are saved GG Coder sessions. Click one to resume it without importing another copy.

## Hiding and deleting

- A project can be taken off the sidebar with **Remove from list** in its right-click menu.
- The session list has no delete button. Saved sessions are files under `~/.gg/sessions`. Deleting files there removes that history; do it with GG Coder closed. See `troubleshooting-and-data.md`.
- Old sessions are pruned at startup based on a retention setting. Chat agents' conversations and sub-agent transcripts keep 30 days. A goal's conversations are never pruned while the goal exists.
- Pruned conversations, and files you attached (`<project>/.gg/uploads`) unused for 30 days, go to `~/.gg/trash/<date>/` first, under their original path, and are deleted for good after 7 days. To bring one back, move it from there to the same place under `~/.gg`.
- GG-made worktrees (`~/.gg/worktrees`) untouched for 14 days are removed at launch when they have no uncommitted changes, no commits outside a branch, no open window and no Fix all run in them. Their branch stays, so the worktree can be made again.

## Undo, checkpoints and rewind

- The app has no button to rewind a conversation or undo the agent's file edits.
- GG keeps per-chat checkpoint folders on disk (`~/.gg/checkpoints`), cleaned up after 30 days without use, but there is no on-screen control for restoring them.
- To undo file changes, use git (for example ask GG to revert a file, or run `!git restore <file>`), or start a **New session** to drop the conversation context.

## Exporting a chat

- Deck menu › **Export chat** saves the whole conversation as a Markdown file, wherever you choose.
- It reads **Exporting…** while it saves, and it is disabled when the chat is still empty.
- Goal windows don't offer it.

## The title row

The row at the top of the window names the project and session.

- Left: the session's status mark (a turning ring while working, a reply bubble when your answer is needed, a list for a plan, a warning for a limit, a circled check when done, a circled × if it failed, a square if stopped; nothing before anything has run).
- Then where the session lives: in a code project, the folder name. Hover it for the full context: folder, branch, uncommitted files, GitHub issues and pull requests, extra folders. Click it to open the folder. Chat windows show the agent's name (General, Research or Therapist), Motion and Goal windows say so.
- Then the session's title. Code, Chat and Motion show up to 60 characters of the first prompt, or fewer if the window is narrow.
- Right, in Code windows: the map, app preview, Git and a side panel toggle. **Initialize Git** sets up a new repository. In a repository the same key shows **Commit** with a file count, **Push**, **Pull** or the code brackets when clean. Click it to open **Changes**.
- Right, in a started Goal: one readout with a status mark, the working/done/failed counts that aren't zero, and the pause/play button.
- There's no back button in the title row. Use the sidebar or the rail.

## The More panel

The deck runs along the bottom of the window. Its **More** key (shown as ⋯) opens a popover above the key, leaving your draft in place. In Code, project actions come before session actions; in Chat, chat actions come before workspace controls. These groups sit side by side in wide windows and stack in narrow ones. Which actions appear depends on the window:

- **Tasks** (Code): the project's tasks, with a count of pending ones.
- **Checklist** (Code): the project health checklist.
- **Live preview** (Code): open your running app in the browser with GG's chat on it. See `code-mode.md`.
- **Add folder** / **Remove folder** (Code and Chat): let GG work in another folder too, or drop one. See `code-mode.md`.
- **Brain** (Chat): memories and Jiwa. See `chat-motion-goals.md`.
- **Goal settings** (Goals).
- **Notes**: your notes.
- **Export chat**: save the conversation as Markdown.
- **Radio**: internet radio.
- **Arrange**: tidy the open windows on screen.

In a Code window, the **Tools** key beside the ⋯ key opens the **Tools** popover: the **Autopilot**, **TLDR** and **Double-check** switches. See `code-mode.md`.

## Context usage and compaction

- The right end of the bar under the message box has a small ring for context use, after the model name. Hover it (or Tab to it) for a card with **Context**, the percentage, the tokens used out of the model's window and how many are left. It turns amber from 75% and red from 90%.
- Beside it, a second ring shows your plan's usage limits where the provider reports them. See `models-and-sign-in.md`.
- Compaction summarises older messages so the conversation fits again. It happens automatically when the context gets close to full. With a ChatGPT plan, the default is 90% before the next model request: 450,000 tokens for Sol and Terra, 244,800 for Astra and Luna (including Fast).
- To compact by hand, send `/compact`. Add a focus to say what the summary should keep, for example `/compact the database migration decisions`.
- While it works, a line led by a walking critter appears in the transcript (for example "A critter is munching on the context…"), then a done line saying how many messages became how many.
- Compaction shortens what the model reads, not the conversation you see. Reopen the same session under its original title and scroll up to see earlier messages. If an older session file is missing, only the available history is shown.

## The transcript

- Time markers: a thin line with the time sits above the first message ("Started 9:41 AM") and above any message sent 2 hours or more after the one before, or on a new day ("3 hours later · 11:18 AM"). Point at your message, or at the end of GG's answer, to see the time. Older conversations from before times were recorded show none.
- Your messages and GG's replies, rendered as Markdown. Replies stream in as they are written; new words resolve out of ░▒▓ dust.
- Code blocks have a **Copy** button (it shows **Copied** after clicking) and a key to wrap long lines. Long blocks scroll inside the reply.
- A ` ```chart ` block (or one named `line`, `area`, `bar` or `pie`) is drawn as a chart once it finishes. Below it, switch between **Preview** and **Code**, copy the source, or click **Expand preview** for a large view. A chart that can't be drawn says why above its code.
- An ` ```html ` block opens inline as soon as it finishes, even in a long reply. Below the preview, switch between **Preview** and **Code**, copy the HTML, or click **Expand preview** for a large view. The preview runs no scripts and loads nothing from the internet.
- Below a data table, **Markdown** and **CSV** each copy the table in that format. Comparison tables and tables in lists or quotes have no copy controls.
- Math in a reply (`$…$`, `$$…$$`, `\(…\)`, `\[…\]` or a ` ```math ` block) is shown as a typeset formula, including fractions, vector arrows, superscripts and subscripts. Invalid TeX is shown as code.
- Files you referenced with `@` appear with their file type icons alongside the message they were sent with.
- Images you attached appear above your message, on the right. GG's and tools' images show on their own, rounded, with the file name as a tooltip; hover one for its save button. Click any image in the chat (yours, GG's or a tool's), or a link GG gives to a picture file, to see it full size inside the app over a dimmed, blurred window; it grows out of its spot. Screen captures load at full quality in the chat when the original is available. Images open fitted to the window, no larger than their original size. Click outside it, press Escape or click the x (**Close image**) to shrink it back.
- Tool groups are one line that counts every call, including failed ones. While GG works, the newest group also names the current command or file. Click the line to open or close the group: it shows the latest five calls. Click "Show 7 earlier" (the number varies) to see the rest, or "Show latest 5" to fold them again. Click a call to see its output.
- Hook and review lines from Ken and Autopilot appear as short notes, such as "Plan looks solid. Approved it — implementation is underway."
- Shell commands you ran with `!` show their output with **Stop** while running and **Copy** after. **GG will see this with your next message** means the output is waiting to be sent; **Shared with GG** means GG has already received it.

## Images in the transcript

- Images GG shows you appear as cards. Click a card to open the picture; use **Save image** to save a full-size copy wherever you choose.
- Pinch on the trackpad, use ⌘/Ctrl+scroll or press + or − to zoom the open picture. Drag, scroll or use the arrow keys to pan. Click the percentage or press 0 to fit it again. Double-click a detail to zoom in; double-click again to fit.
- While GG generates an image, a card reads **Creating image** (or **Creating GIF**). You can play a small snake game on it with the arrow keys while you wait; Escape stops it.

## Answering GG's questions

When GG needs a decision, the question shows at the top of the message box under **Question**, with its options. Once answered, it leaves one line in the chat with your answer.

- Click an option, or press its number key. One option may be marked **Recommended**.
- For questions that accept free text, just start typing to answer in your own words. Text questions show **Type your answer** in the message box.
- Multi-choice questions let you pick several. When GG asks several questions at once, they come one at a time: use **Next** and **Back**, then **Submit** on the last.
- If the question is no longer needed, the chat says it was cancelled. If GG carried on without you, the question says it continued with its best guess and your answer will still be sent.
- With Autopilot on, Ken may answer for you: the chat shows **Ken:** and his answer, or the question says **Ken left this one for you** with his reason when it's your call. See `ken-and-autopilot.md`.
- To skip a question, click its × (**Close without answering**) or press Esc before you pick or type anything.

## MCP server input requests

- Sometimes an MCP server pauses a tool call to ask you something. A dialog titled with the server's name ("… needs your input") opens.
- Fill in the fields (lists start at **Select…**) and click **Send**.
- **Decline** refuses the request. **Cancel**, Escape or closing the dialog cancels it. The agent's turn waits until you choose.
- Requests from several servers queue one after another.

## Error notices

- When a run fails, a notice appears in the transcript with a headline (or **Something went wrong**) and a line of guidance.
- **Details** opens what was reported: the message, provider, HTTP status, request ID and time. If there's nothing more it says **No additional detail was supplied.**
- For plan limits, model access, missing capabilities or an outdated app, the notice includes a model picker so you can switch model right there and carry on.
- Errors from Ken or Autopilot are prefixed "Ken:" or "Autopilot:". Old errors from earlier attempts are marked as from a previous attempt.

## Toasts and confirmations

- Short messages pop up briefly for things like failed actions, then fade away on their own.
- Actions that can't be undone ask first in a dialog with **Confirm** and **Cancel** (or a specific label such as **Delete**).

## Moving around the transcript

- **Back** and **Forward** in the title row revisit saved conversations in this window. Reading partway up a conversation? GG keeps your place when you switch away. If you left at the bottom, you return to the latest reply.
- Long sessions open with the latest 20 turns. Scroll up to load earlier turns in batches, without changing the agent's context. In **Jump to a prompt**, choose **Load earlier prompts** to extend the list.
- With five or more prompts, use the marks at the right to preview and jump to earlier turns. In a narrow window use **Jump to a prompt** instead.
- **Scroll to bottom** appears at the lower right after you scroll up, just below **Jump to a prompt** when the list key is there.
- **You have new chats** jumps to new output below.

## Common questions

Q: How do I start a new session?
A: Click the square-and-pencil button or press Cmd/Ctrl+N, even with the sidebar hidden.

Q: Can I go back to an old conversation?
A: Yes. Click it in the sidebar under its project, or right-click the project and choose **All sessions**. It reopens with the full transcript.

Q: How do I find an old session?
A: Press Cmd/Ctrl+K and type part of its title or the project name in the **Search** field at the top of the sidebar.

Q: What happens to a working session when I open another one?
A: It keeps working in the background, with a turning ring on its row. Click the row to go back to it. If it was already open in another window, that window comes to the front instead.

Q: Can I continue a Claude Code or Codex conversation in GG Coder?
A: If you already imported it, open the saved copy under **All sessions**. Otherwise, open the original in Claude Code or Codex, or start a new GG Coder session in the same project.

Q: How do I delete a session?
A: Right-click it in the sidebar and choose **Delete…**. It asks you to confirm first.

Q: When did I send this message?
A: Point at it: its time shows beside your message, or under the end of GG's answer. Lines like "3 hours later · 11:18 AM" mark longer breaks.

Q: A conversation or attachment disappeared after a while. Can I get it back?
A: For 7 days, yes: it's in `~/.gg/trash/<date>/` under its original path. Move it back with GG Coder closed.

Q: Can I undo what the agent did or rewind the chat?
A: The app has no rewind or undo button. Use git to revert file changes, or start a **New session**.

Q: How do I save or share a conversation?
A: Deck menu › **Export chat** saves it as a Markdown file.

Q: How do I see how full the context is?
A: Look at the context ring at the right end of the bar under the message box. Hover it for the tokens used and left.

Q: How do I compact the conversation?
A: Send `/compact`, optionally with a focus such as `/compact keep the API decisions`. It also happens automatically when the context is nearly full.

Q: How do I answer GG's question?
A: Click an option or press its number, or start typing to answer in your own words. For multi-choice, pick several, then click **Submit**.

Q: Can I skip GG's question?
A: Yes. Click the × on the question (**Close without answering**) or press Esc. Or type your own answer, such as "use your best judgement".

Q: An MCP server is asking for input. What do I do?
A: Fill in the dialog and click **Send**, or click **Decline** or **Cancel**. GG waits until you choose.

Q: What does "Shared with GG" mean?
A: It's on output from a `!` command you ran: GG has already received it. **GG will see this with your next message** means it hasn't been sent yet.

Q: How do I see the full error?
A: Click **Details** on the error notice. For limit or access errors you can switch model from the notice itself.

Q: How do I copy code from a reply?
A: Click **Copy** on the code block.

Q: Where did the conversation go after I scrolled up?
A: Click **Scroll to bottom**, or **You have new chats** when new output arrived below.
