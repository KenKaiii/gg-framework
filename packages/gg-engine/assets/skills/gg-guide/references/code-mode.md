# Working in a Code-mode window

## Contents

- The composer
- Mentioning files with @
- Attaching images and files
- Sending while GG is busy
- Quoting or attaching text from the chat
- Background tasks
- Stopping a run
- Running your own commands with !
- Working across more than one folder
- Live preview
- Feature map
- Testing in a real browser
- Recordings and Proofs
- GG's view
- Slash commands
- Schedules
- Prompt enhancement
- Plan mode and plan review
- Tools
- Autopilot
- TLDR
- Double-check
- Tasks
- Notes
- Checklist
- Git in the title row
- CI indicator
- Working line and working beam
- Sub-agents
- Notices in the transcript
- Model switches in the chat
- Moving around the transcript
- Common questions

A Code-mode window is one session on one project folder. The composer starts in the middle below a short greeting, then moves to the bottom with your first message. GG works in the transcript above it, and the deck holds the tools. When you switch sessions, the draft, placeholder and footer follow the session you picked. The model and reasoning level can appear from the saved session before its transcript finishes loading. You can type while it opens. Reply actions appear with their saved replies and, like Send, Stop and the footer controls, wait until the session is ready.

## The composer

- Enter sends. Shift+Enter adds a new line. The message box grows to fit your draft and only scrolls once it runs out of room.
- In a new session, the project suggestions below the message box disappear when a long draft needs the space. Shorten or clear the draft to bring them back.
- The placeholder reads **Ask anything, @ to mention, / for commands**. Start a message with `!` to run a command yourself, or with `@Ken` for a second opinion.
- Up and Down in an empty composer bring back prompts you sent earlier. In a multi-line draft they move the cursor as usual.
- Esc stops the current run (or Ken) when no menu is open. With a menu open, Esc closes it and keeps your text.
- `/` opens the command menu, `@` opens the file picker, `$` opens the skill picker and `!` opens the command picker. Each menu works with Up/Down, Tab or Enter to pick, and Esc to close.

## Mentioning files with @

- In Code, type `@` and choose **Conversation…** to browse saved conversations in this project. Use **Earlier** or **Later** to preview one message, then **Attach turn**. Only that turn goes with your message. Use the chip’s × to remove it. If the turn changed, pick it again.

- Type `@` and part of a file name to open the file picker. With nothing typed after `@`, it shows recent files.
- Picking a file adds it as a chip above the input. GG gets the list under **Referenced files:** when you send. Remove a chip to drop that file.
- Skills work the same way: type `$` and part of a skill's name, pick it, and it becomes a chip beside the file chips. GG is told to use those skills when you send. `$` followed by a digit is a price, not a skill.

## Attaching images and files

- Click **Attach files** (the + at the left of the message box) to choose files. You can also drag files onto the composer or paste them from the clipboard.
- Attachments show above the input: images as square previews, other files as a named pill. Each has an x in its corner to remove it. In the chat, images appear without an added border. Click an image to see it full size inside the app.
- Images and videos are recognised by type. Anything else, such as a PDF or a text file, is sent as a file.
- All attachments in one message can add up to 100 MB. Above that you get "Attachments are too big to send" and nothing is sent.
- GPT-6.3 Astra and Astra Fast can listen to WAV, MP3, M4A, OGG and WEBA recordings and inspect video when using an OpenAI API key. Attach the file and ask about it. Keep audio clips under 36 MB and 20 minutes. GG sends audio inline and uploads video to OpenAI with a one-hour expiry. **Continue with ChatGPT** does not support these inputs, even on Astra. Attaching media does not switch billing to an API key.
- If the current model can't watch video, the transcript notes that GG can still pull frames or audio out of it, and suggests switching to a video-capable model.
- Send stays disabled while attachments are loading. Its tooltip reads **Loading attachments…**.

## Sending while GG is busy

- You can keep typing during a run. Enter queues the message instead of interrupting.
- On a held message, use **Choose model** or **Change model**, or **Use session model** to clear the choice. For a message with a model or attachments, **Edit** saves in place with queue order intact. If the model is unavailable, the queue pauses: **Retry**, change the model or cancel the message to continue.
- A queued message goes to GG at the next turn boundary, not after the whole run ends. It shows in the chat dimmed, with a **queued** label above it. For images, the label and controls sit above the previews, even without a caption.
- To cancel a queued message, click the x next to its label (**Cancel this queued message**). Each queued message has its own x. A message that is already being delivered can't be cancelled.
- Point at a queued message to see its buttons (on a touch screen they always show):
  - **Send now** stops the run and sends this message straight away as a new turn. The chat notes that you stopped the run to send it.
  - **Send next** holds it until GG finishes, then sends it as its own turn instead of steering the current one. Its label changes to **next turn**. **Steer** switches it back if no model is pinned.
  - For plain text with no model choice, **Edit** takes it off the queue and puts its text back in the message box. It isn't offered for a message with attachments.
- If you press Stop, queued messages, attachments and attached conversation turns go back into the message box alongside your draft. A paused queue stays with its conversation when you switch away. Messages already being delivered stay in the chat.

## Quoting or attaching text from the chat

- Select text in the chat and a small bar appears by it with **Quote** and **Attach**.
- **Quote** adds the text to your message as a Markdown quote (`> ` lines), with a blank line under it to write your reply.
- **Attach** adds it as a file named `selection.md`, which GG can open and read.
- The bar hides when you clear the selection, press Escape or click elsewhere. It doesn't appear for text in the message box or other inputs.

## Background tasks

- While GG has processes running in the background (a dev server, a watcher), a key under the message box shows how many. Click it to open the **Background tasks** list floating above the key. Click outside or press Esc to close it.
- Running ones come first, each with its tool's icon, its command and how long it has run. Ones that ended sit under them as **Finished**, **Stopped** (you stopped it) or "Exit N" (it failed with that code).
- **Stop** stops one. **Stop all** shows when more than one is running and stops them all. Stopping the last running one closes the list.
- The key goes away once nothing is running.

## Stopping a run

- During a run the round send button becomes **Stop the run**. Click it or press Esc to stop.
- That button stops GG's run and also stops an Autopilot review in progress.

## Running your own commands with !

- Start the input with `!` to run a shell command in the project folder, for example `!git status`. This doesn't start an agent turn, and it works even while GG is running. The send button reads **Run command**.
- Typing `!` opens a **commands** picker. It lists commands you've run here, most used first, then commands that fit the project.
- The first time you run a command, GG asks **Run this command?** and shows the folder it will run in. You can choose:
  - **Run once** (Enter): run it this time only.
  - **Always allow in this project**: future commands in this project run without asking.
  - **Cancel** (Esc): the transcript shows that it didn't run.
- Once a project is trusted, the picker footer says **Commands run here without asking.**. Click **Ask first instead** to turn confirmation back on.
- Output streams live, with errors in their own colour and an elapsed timer. Click **Stop** to end a running command. When it finishes you see the exit code and duration, and **Copy** copies the output. Successful commands show the last three lines. Expand long output to see the rest; Copy still takes all the output.
- GG doesn't see the output right away. The block reads **GG will see this with your next message**, and after you send it reads **Shared with GG**.

## Working across more than one folder

- Click **Add folder** in the **More** panel (the ⋯ key on the bottom bar) and pick a folder. GG can then read and edit it as well as the project, and it's told about the folder before its next step.
- It works in Code and Chat windows. In a code project, the folder name's tooltip in the title row lists them.
- You can add a folder while GG is working. A folder already inside the workspace can't be added twice, and the message says why.
- Commands in the added folder's `.gg/commands` show up in the `/` menu.
- To drop one again, click **Remove folder** (it appears right after **Add folder** once a folder is added). The **Added folders** panel lists each folder as a row, with the folder it sits in; click a row's bin key (**Remove**) to drop it.

## Live preview

- Click **Live preview** in the **More** panel (the ⋯ key on the bottom bar). GG finds this project's running dev server, whether GG started it or you ran it in your own terminal, opens the app in your normal browser and puts its chat at the bottom of the page. Nothing to install. The key says **On** while the preview runs.
- If no dev server is running for the project, click **Start dev server**: GG starts it in the background and opens the preview. **Other address** lets you type one instead, for example `localhost:3000`. https dev servers aren't supported yet.
- Each window previews only its own project, so several projects can each have a preview open at once. When a project runs more than one server, such as a site and its API, GG picks the one that serves a web page.
- In the browser chat, click Pick element, then click an element or drag over a region. Right-click also marks an element (Shift+right-click keeps the browser's menu). Esc leaves pick mode. Add notes or remove marks before sending.
- Drag the chat by its title bar or use its ⋯ menu to move it to a corner. The minus key minimises it to a button you can also drag. Click the button to reopen. Choose Hide until reload in ⋯ to hide both the chat and button. Press Alt+Shift+G (Option+Shift+G on Mac) to hide or bring it back without reloading.
- The preview has its own chat, separate from the window's conversation. The panel shows the link with **Open** and **Stop**. Closing the window stops it.
- You can also just ask GG to open the live preview.
- The preview runs on its own port, so sign-in redirects and saved browser data from your dev server's port don't carry over.

### Preview inside the window

- Click **Show side panel** at the right of the title row, then select **App**. Each session remembers its own side panel, selected tab, width and expanded view. A dot on the **App** icon shows when the preview is live, starting or stopped. The top row keeps **App**, **GG's view** and **Map** beside the available Git tabs. As the panel narrows, **Pull requests** reads **PRs** and **GG's view** reads GG, then just the icons remain. Hover over an icon for its name and full count. Switch tabs with the arrow keys. The diagonal arrows expand the panel or restore split view. The rightmost button hides the panel or reopens it on its last tab. When the panel covers the chat, its tabs share the title row with the sidebar controls. In very narrow windows they move to the next row.
- Under the tabs, a row shows the page's address on the left and the page's tools on the right.
- The open page shows on top, scaled to fit. Every page of the project shows underneath as a live thumbnail, read from your framework's page files (Next, SvelteKit, Astro, Nuxt, Remix, or plain `.html`). Pages with a variable in their address, like `/posts/[id]`, aren't listed. Click a thumbnail, or use the arrow keys, to open that page. Only thumbnails in or near view stay live. Hiding the strip stops them without resetting the open page. A project with a single page shows no thumbnails. For a site served from one of its folders, the pages are listed as that server serves them.
- The panel updates as GG saves. A thumbnail says **Editing** while GG changes its page, then **Updated**.
- Click the pointer key, then click an element on the page. It shows as a chip above the message box, like an attachment; type what to change and send, and GG gets the element with your message. Picking stays on while the panel is open, so you can pick again (a new pick replaces the chip). Click the pointer key again, press Esc on the page or hide the panel to return to normal clicks. There's no separate chat in the panel.
- The width keys show the page at desktop, tablet or phone width. Zoom with the − and + keys, a pinch, or ⌘/Ctrl+scroll over the page (⌘+, ⌘− and ⌘0 work too); the percentage key fits the page to the panel again. A plain scroll still scrolls your app. The globe key opens the page in your browser. The last key in the tools row (**Disconnect the preview**) disconnects it and hides the panel; your dev server keeps running, and clicking **Preview** in the title row reconnects. Drag the panel's left edge, or focus it and use the arrow keys, to resize it; every tab shares that width, and it's remembered per project.
- The page's tools sit in the row under the panel's tabs, whether or not the sidebar is hidden. In a narrow window the less-used ones step aside first; the width keys and the pointer key stay.
- You can move the window by dragging the panel's empty space around the page.
- If nothing is running, the panel shows the dev command it found and **Start dev server**, which asks GG in this chat to start it. The key follows the project: **Serve its pages** for plain HTML files, and **Preview its UI** for a desktop app built with Electron, Electrobun, Tauri, Wails or Neutralino. That shows the app's windows as web pages; anything that needs the desktop app itself won't work there. If the dev server stops, click **Restart**. A project with no web app says so.
- Opening the panel leaves the sidebar as you set it. If the panel won't fit beside the conversation without narrowing the text, it takes the place of the chat and its title row instead. Close the panel or press Esc to return to the chat.

## Feature map

- Click **Show side panel** in the title row, then select **Map**. The tab counts the boxes that need a look.
- The first time, click **Build map**. GG reads the project in this chat and writes the feature list to `.gg-feature-map.json` at the project's root; commit it so everyone shares the same map. Boxes appear as GG writes. Later, **Update map** asks GG to add new features and fix files that moved.
- Each box is a feature and says in plain words what needs fixing, drawn brighter the more it needs a look. Boxes down the middle are files many features share, and the lines show which features use them. Files no feature lists are placed by their imports, or in **Uncharted**.
- Click a box to see its findings. Each has a button that sends the exact fix to GG in this chat, and **Explain how it works** asks GG to walk you through the feature.
- The map stays live. While GG works, the boxes it's changing show a turning ring and the row under the tabs says **Updating as GG works**; each edit is re-checked, so a fixed finding disappears. Findings read from Git history (**Keeps breaking**, **Hidden link**) clear once their fix changed those files, and come back only with newer evidence.
- General checks run on any project: files that are too big, functions that are too complex, untested or copy-pasted code, dead code, heavy packages and accessibility problems. Checks for this project's own conventions run only when its CLAUDE.md (or AGENTS.md) states them, and each quotes that line.
- Drag to move the map, scroll to pan, and ⌘/Ctrl+scroll or pinch to zoom; the − and + keys zoom and the percentage key fits the map again. The map's keys sit in the row under the panel's tabs, like the preview's.
- A folder that isn't a Git repository says **Can't map this project**.
- **Fix all** (next to **Update map**) fixes every finding it can, one at a time, on a new branch named `gg/fix-all-…`, in a folder of its own (a worktree under `~/.gg/worktrees`). Your project folder and its branch stay exactly as they are, uncommitted work included, so you can keep working while it runs. The first checks there install dependencies and build from scratch, so they take longer. The dialog shows how many it will fix in each phase (dead code first, then tests, bugs, merging copies, and splitting big files last) and what it leaves for you (wording, older prompts, TODOs, light mode, heavy packages, and fixes in code none of your checks run on, such as Swift with no test command). It waits until your project's checks pass before the first fix. Checks in subfolders (say, an app's own `package.json` or `Cargo.toml`) run too, for fixes inside them; one that already fails is left out, and the dialog says what that leaves for you.
- Each fix runs in a fresh session. GG Coder then runs your project's checks and commits the fix when they pass. A fix that still fails after one retry is undone and set aside with the reason. A fix that passes but the map still flags is kept, noted, and not tried again unless it made progress. Ignored files such as `.env` are never touched. Before splitting or simplifying code, the run pauses and asks you to continue. In a workspace project, each fix is checked in the packages it touched and the ones that use them, and the full checks run every 10 fixes and at the end. The fixes run in a background session listed in the sidebar; click **Open** in the Fixes panel to watch it. Every session in the project, on any branch, shows the same run and can pause, resume or stop it. Nothing is pushed or merged: you end up with a branch of small commits to review. The run's folder stays afterwards so you can review the branch; remove it from the project's **All sessions** page when you're done. A run that ends without a single fix (its first checks failed, you cancelled it, or every fix failed) removes its folder and branch itself.

## Testing in a real browser

- Ask GG to test your web app in the browser (for example "check the signup flow works"). It opens pages in its own browser, clicks, fills in forms and takes screenshots, and reports console errors and failed or slow requests.
- It runs on this computer, so it can only reach pages this computer can reach, such as your local dev server.
- GG can also drive a phone app on a booted iOS Simulator or Android emulator, or a desktop app's window. Taps on the iOS Simulator need idb (`pip install fb-idb`). On macOS, desktop windows need GG Coder allowed under System Settings → Privacy & Security → Screen Recording and Accessibility.
- GG checks visible changes and can use screenshots as needed. For layout or theme changes it can show every width and light/dark in one grid, and for a visual fix a before/after side by side.

## Recordings and Proofs

- Click a screenshot or a linked picture to open it in chat. Other local file links open in your default app. If the file can't be found, the app tells you.
- On macOS 15 or newer, native window recordings include the selected app's sound, not the microphone. Screenshot-based recordings have no audio. Older silent recordings stay silent.

- GG can record a flow or animation as a short video: a cursor, a ripple where it clicks, zoom toward the action, captions for each step, and a title and end slide. Idle moments are cut short. The video shows in the chat with its poster and length; click it to play.
- A **Proof** is GG's verdict on a change you can see: the checks it planned, each step's result, and the screenshots and recordings that show it. It shows as one card in the chat that moves from **Planned** to **Passed**, **Failed** or **Partly passed**. Click the passed step count to show or hide the checks and captures. **Open report** opens a single HTML page with everything in it, saved in the project's `.gg/proof` folder.
- GG automatically makes a Proof for visible changes only when you message from your paired phone. It uses screenshots unless the behaviour needs video. Otherwise, including scheduled runs and pull requests, GG makes a Proof or records video only when you ask for it.
- A Proof only passes when every step passed and it has evidence; otherwise it says what failed.
- After the first passing Proof in a project, GG may ask to save how it started and tested the app as a `test-this-app` skill, so the next run starts faster. It never writes passwords or keys into it.

## GG's view

- In the side panel, click the **GG's view** tab to watch GG's own browser (or the simulator it's driving) live while it works. The row under the tabs shows the page's address.
- **Take over** (in that row) gives you the page: click, scroll and type in it while GG waits. **Give back** hands it back. Closing the panel gives it back too.

## Slash commands

Type `/` to open the menu. You only see commands in a Code-mode window.

- `/schedule` (alias `/sched`): run a prompt on a repeating schedule (see Schedules below).
- `/init`: create or update the project's CLAUDE.md, or its AGENTS.md if it already has one.
- `/knowledge`: writes or updates `.gg/knowledge/`, short notes on how this project builds things (where a new screen or route goes, which helpers to copy, the steps a repeating change takes). Every later session sees its index and reads the matching notes before building. Re-running it updates only what changed since the last run. Text after the command sets a focus. To keep the notes but stop the agent seeing them in one project, use **Turn off** on the Checklist's Project knowledge row.
- `/commit`: runs the project's checks and tests, fixes failures and has a helper review the full diff. GG fixes confirmed issues automatically, reruns the checks and verifies the fixes. If anything remains unresolved, it stops before committing and tells you why. Otherwise it stages the relevant files, commits and pushes if the branch has an upstream. GG follows `.gg/commands/commit.md` when present, but ignores older instructions to ask whether to fix issues.
- `/setup-commit`: writes a project-specific `.gg/commands/commit.md` with that project's checks, review and automatic fixes.
- `/expand`: researches similar products and reports a ranked table of user-facing features to add. Nothing is changed until you pick an option. Text after the command sets a focus.

Custom commands: each Markdown file in the project's `.gg/commands/` folder becomes a `/<name>` command with its own description. Folders added with **Add folder** bring their `.gg/commands` too. A custom command can't take over a built-in name.

## Schedules

- Format: `/schedule <prompt> | <interval> [| <times>]`, for example `/schedule run the full test suite | 1h30m | 10`.
- The interval uses minutes or hours: `15m`, `2h`, `1h30m`. Seconds aren't accepted. Leave out the run count to repeat until you stop it. A pipe inside the prompt is fine.
- A hint above the composer shows each part as you type and flags a mistake before you send. Pressing Enter adds a transcript line starting "Scheduled ·", followed by something like "Every 15 min · until stopped".
- Active schedules appear as an "N schedules" button. It opens **Schedules**, with each one's cadence, progress and next run, plus a **Stop** button. Schedules only run while that window stays open.

## Prompt enhancement

- To enhance a prompt, type a draft and click **Enhance**, the small key to the left of send. Its tooltip reads **Rewrite your prompt with clearer wording and the right terms**.
- The key only shows when there is text in the composer. It hides while the slash or @ menu is open, while you're typing a `/schedule`, and once the current text is already enhanced.
- While it works, the key reads **Enhancing…**. Your draft fades out, a line of faint ASCII characters holds its place, and the new text types itself in. You can't type during the animation. With reduced motion turned on in your system, the text is simply replaced.
- What it does: it rewrites your draft into a clear request for GG. It keeps your intent (a question stays a question), keeps every path, name and number, and doesn't add scope. A clear draft can come back almost unchanged.
- Technical terms it swaps in are highlighted. Hover one to see **you said:** with your original words and a short note. The highlight also stays on the sent message in the transcript.
- It uses the model currently selected for this window, so it bills like any other request to that model.
- Nothing is sent until you press Enter. You can edit the result first. Editing it removes the highlights and brings the Enhance key back.
- There is no undo button. To get your original back, retype it or use the text editing undo in the field if your system supports it.
- If enhancement fails, an error notice appears and your draft stays as it was.

## Plan mode and plan review

- In plan mode GG reads and plans but edits nothing. A **Plan mode** line appears in the chat with GG's reason for planning under it. Once you decide, the line reads APPROVED, REVISED or SHELVED.
- There is no plan-mode switch for the user. GG enters plan mode itself for larger or riskier changes, and you can ask it to plan first.
- When GG finishes a plan, the **Plan review** screen opens with the plan and the status **Your call on the plan**.
  - **Accept plan**: GG leaves plan mode and carries the plan out. Whether you or Autopilot approve it, the planning messages stay in the same conversation, including when you reopen it. GG starts the work with the approved plan in a fresh context.
  - **Reject**: turns the plan down. GG doesn't start the work.
  - Type in the **Tell GG what to change in the plan…** box and press Enter (or click send) to ask for a revision. GG revises and shows the plan again.
  - A few critters walk a floor marked with one numbered stake per step. One keeps pace as you scroll, they react when you point at Accept or Reject, and they play out your decision before the screen closes. They're decoration.
  - Switching to another conversation doesn't lose the plan. Open that conversation again and the Plan review screen comes back.
- While Autopilot is on, Ken may review the plan as well. The status then reads **Ken is reviewing it. Your call still wins**.
- After 30 seconds of work, the line below the reply shows what GG is doing now, with the plan step and the time. Click it for Done and Next, the plan and recent updates. When you reopen a running session, its progress appears with the chat preview. GG updates it during the run, even in TLDR mode. When the agent hasn't reported yet, the current activity or plan step shows instead. Long-running tools can delay an update.
- With an approved plan, it lists completed, current and upcoming steps. Progress folds away when work ends. Each finished plan step still leaves a line in chat such as "✓ Step 2 completed". The summary keeps its Markdown formatting below that line, including when you reopen the chat.

## Tools

- The **Tools** key on the bottom bar, beside ⋯, opens GG's own switches: **Autopilot**, **TLDR** and **Double-check**. It shows in Code windows.
- Like **More** and its panels, it floats above the bottom bar and leaves the message box and your draft in place. Click outside or press Esc to close it.
- Each tool has its own critter. It's up and moving while its tool is on, and rests, dimmed, while it's off.

## Autopilot

- Turn **Autopilot** on or off in the **Tools** popover (the **Tools** key on the bottom bar, beside ⋯). After each run, Ken reviews the work and GG continues if it needs changes. Busywork such as commits or status checks is skipped.
- You can't change the switch during a run or a review.

## TLDR

- Turn **TLDR** on or off in the **Tools** popover (the **Tools** key on the bottom bar, beside ⋯), right after **Autopilot**. Its tooltip says: **TLDR: GG's replies say only what you need to know, in every Code session**. You'll see "TLDR IS ON" or "TLDR IS OFF" over the chat for a moment.
- With it on, GG's reply is just the outcome in one line, then a few bullets for anything you must do or decide, aiming for under 80 words in all. Ask for more detail any time.
- It's one setting for the whole app: turning it on in one window turns it on in every Code window, and it's remembered after a restart. It's off until you turn it on.
- It doesn't change Goals, Play, Chat or Motion, or Ken's reviews.
- You can't change the switch during a run.

## Double-check

- Turn **Double-check** on or off in the **Tools** popover (the **Tools** key on the bottom bar, beside ⋯), right after **TLDR**. Its tooltip says: **Double-check: press Enter in an empty message box to check whether the work meets every request and fits your overall goal**.
- With it on, once the session has messages and is idle, the empty composer's placeholder reads **Did you meet every request? Does it all fit together and serve the bigger goal?** Press Enter or click send without typing anything, and that prompt goes to GG as a normal message.
- Type something, or attach, mention or pick something, and the composer works as usual: only what you wrote is sent.
- A new session with no messages yet keeps the normal placeholder, and Enter in its empty composer does nothing.
- It waits while GG, Ken or an Autopilot review is working, or while a question is open: the placeholder goes back to normal and Enter in an empty composer does nothing. During a run the send button is Stop.
- It's one setting for the whole app: turning it on in one window turns it on in every Code window, and it's remembered after a restart. It's off until you turn it on.
- It doesn't apply in Goals, Play, Chat or Motion.

## Tasks

- **More** → **Tasks** opens a floating list of the project's tasks. Each shows **Pending**, **Running** or **Done**.
- You don't type tasks in yourself. Ask GG to add tasks, for example "add a task to fix the login bug". With none yet, the list says **No tasks yet. Ask the agent to add tasks, then run them here.**
- **Run** starts that task in a fresh session. **Run all** runs every pending task, one fresh session each. Both are disabled while GG is running.
- The x (**Delete task**) removes a task.

## Notes

- **More** → **Notes** opens **Your notes**, a floating notepad kept per project on this computer. GG never sees it, and it saves as you type.

## Checklist

- **Checklist** in the **More** panel, or **Project checklist** on the icon rail, opens the project checklist: tests, CI, security, design and more. It shows how many items pass, and you can run a check on any item.

## Git in the title row

- In a folder that isn't a git repository yet, the title row shows **Initialize Git** on the right. It opens a dialog that sets up git, creates a GitHub repository and configures CI for the stack.
  - **Repository name** defaults to the folder name. If it needs cleaning up, the dialog shows the name it will use.
  - Visibility: Private or Public.
  - **Also set up**: **CI workflow + Dependabot**, **Branch protection** and **CLAUDE.md**, each a checkbox. If the project already has an AGENTS.md, that file is updated instead.
  - Click **Initialize** (or press Enter in the name field), and GG does the setup as a normal run. **Cancel** closes the dialog.
- The title row shows the Git key while a session opens. It shows **Commit** with the changed-file count, **Push** (up arrow) for unpushed commits, **Pull** (down arrow) when the remote is ahead, or **Changes** with the code brackets when clean. Narrow windows show just the brackets for **Changes**. Click to open **Changes** without running the action. The same **Commit** button moves above the file list and returns to the title row when you close the panel. The branch under the message box also toggles the Git view.
- When there is nothing to ship, the panel shows **Clean**.
- **Initialize Git** is disabled while GG is running.
- **Changes** shows the branch, uncommitted count, CI progress, **Open on GitHub** and the ship key above the changed files. Each file shows its folder, lines added and removed, and status letter. Click **Branches** in the same tab row. GitHub projects also show **Pull requests** and **Issues** with their open counts when available. The last two list 50 at a time, newest first. Use **Previous page** and **Next page** at the bottom to browse, or click an item to open it on GitHub. **Investigate** beside an issue opens its existing conversation or asks before using extra model usage for a read-only background investigation. Click **Open investigation** to read it. Plain follow-up questions work there, not commands or edits.
- With staged edits, open the commit menu or open a file under **Staged** in Git review. Click **Merge impact** to compare the current commit and that staged patch against each sibling worktree without merging. New conflicts are separate from existing conflicts and files both sides touched that merge cleanly. Unavailable snapshots or unsupported merges say **Not checked**. Recheck after edits.
- The ship key offers the next step for the repo, with the changed-file count inside it, or **Clean** when there's nothing to do. For **Commit**, the first option, **Review & commit**, runs `/commit` in the chat. It checks, fixes and reviews the full set of changes, not just the staged files, and follows the project's commit and push instructions. To commit directly, type a commit message (leave it blank and GG writes one) and click the action below it, which names the branch: "Commit & push to main" on the default branch, "Commit & push to feat/x, open PR" on another branch (without the PR part when one is already open, or `gh` isn't signed in), "Push to …" (optionally with "open PR") for unpushed commits, "Pull from …" when only the remote moved (runs at once, fast-forward only), or "Commit to …" without a remote. The message's first line becomes the PR title. On the default branch, **Open a PR instead** commits on a new `gg/…` branch and opens a PR (needs `gh` signed in, and no other window on the folder). When the project has a recent Proof, **Add the Proof to the pull request** (off by default, remembered per project) puts its verdict, steps and screenshots in the PR description; the screenshots and clip go to a `gg-proof` branch on GitHub (up to about 10 MB per PR), never into your branch. It waits while the agent works, runs the repo's hooks, and never force-pushes. If the branches have diverged, click `Can't push` in the Git panel to see why. A detached HEAD shows `Can't ship`. Both explanations and Git errors offer **Ask GG to fix**.
- A GitHub pull request gets a row below the reply, with its title and a link (`owner/repo#N`, **Open on GitHub**). This covers PRs opened by the agent (`gh pr create`, including one that says the PR already exists, `gh api` to `/pulls`, or a GitHub MCP tool), its sub-agents and background workers, and the ship key's "open PR". A worker finishing later adds its row at once. PRs opened with `gh pr create --web` or on other hosts get no row. **Ship it** tells the agent to merge without adding a chat bubble. **Request changes** starts "Changes for owner/repo#N: " in the message box; rewrite it freely. The row follows the new reply. A check means **Shipped**; if the PR is still open, **Not merged yet** keeps both actions available. When the current branch's merge is verified, **Switch to** followed by the default branch opens **Branches** for confirmation. In a session without that PR, the same shortcut appears above the message box. Open PRs refresh when you return to the window and every couple of minutes while idle. Reopened sessions keep the rows in place.
- Each window can be on its own branch. The **Branches** tab filters, creates and picks branches. If no other window uses the folder, picking a branch switches it there. If other windows share the folder, this window moves to its own git worktree for that branch (under `~/.gg/worktrees`, with ignored `.env` files copied over) and keeps its conversation; the project's setup (for example its install) runs there once as a background task. To switch the shared folder for every window instead, choose **This folder** rather than **Own worktree** above the list. A branch marked **Open worktree** is already checked out in another folder; picking it moves this window there.
- A reopened conversation comes back where its branch is checked out. If the branch isn't checked out anywhere, the chat says so; pick the branch in the **Branches** section to continue on it.
- A project's session list (right-click the project in the sidebar and choose **All sessions**) lists its worktrees with their branch and status. You can open one, or remove one GG made (the branch stays). GG asks first when removing would lose uncommitted changes or commits no branch has, and waits for a setup that is still running.

## Reviewing a turn

- Open the file count in the reply actions for **This turn**. **Ask Ken** adds `@Ken` to the start of your draft in the main message box. Type your question and press Enter. Switch to **All changes** or **Staged** for current Git changes. Choose a file and a line, then Shift-select another line for a range. The private note field stays below the diff. **Add note** keeps a note private until you send the batch. Hover over a saved note or tab to it to edit or remove it. Editing reuses the note field and restores any unfinished draft when you save or cancel. Use **Back to files** or Escape to return to the list without losing an unfinished note. **Explain changes** walks the highlighted diffs file by file. It does not run checks.
- **Undo this turn** requires a complete snapshot in an idle, unshared GG worktree. Review the reverse patch before **Confirm undo**. A recovery copy is saved first. Changed files, branch or staging can block undo. Turn snapshots expire; use current changes if a snapshot is missing.
- No staging or file selection is required. For a direct Git commit, click **Commit** in **Changes**, then the action naming your branch. If nothing is staged, this includes all changes and new non-ignored files. If you already staged edits, only those staged versions are committed. The menu reports the scope and count. If the checkout changes, reopen the menu.
- Under **Issues**, **Investigate** reopens earlier work or asks before spending usage on a read-only background conversation. The issue link still opens GitHub.
- From the reply or Git review, **Share review** lists available diffs and Proof evidence. Nothing starts checked. Filter by file or folder, use **Select matches** for those results or **Select all** for one group, then **Preview selection**. You can include up to 100 items. Inspect images and text for secrets. **Save HTML** writes a new standalone local file; it does not upload it. Evidence over 12 MB or unavailable after reopening cannot be included.
- In live preview, mark individual elements or regions and edit or remove the numbered notes before sending together. Recheck moved targets after reload.

## CI indicator

- When the project has GitHub Actions CI, an indicator shows the number of runs and their status: running, passed or failed. Running shimmers. Click it to open GitHub Actions.
- A finished, passing result hides itself after about 10 seconds. A failure stays until you click **Dismiss CI failure**.
- If the status can't be fetched it reads **CI unavailable**, and the last result may be out of date.

## Working line and working beam

- The live clock shows total elapsed time. After a run, the tool summary separates time spent waiting for answers from work time. Older replies without that timing still show the total.

- The working line under the reply starts with three dots while sending, then a small wave, a rotating word and the elapsed time. After 30 seconds in Code, it shows a turning ring with what GG is doing now, the plan step and the time. Click the line to see **Done**, **Next**, the plan and recent updates. **Waiting for you**, **Stopping…**, **Retrying…** or **Interrupted** take priority. The progress display goes away when the run ends.
- While GG, Ken or an Autopilot review is running, a light beam moves around the composer. It is decorative only.
- During **Fix all**, a **Fixes** key in the deck shows how many are done (for example **14/41**), how many were set aside, and what it's doing between fixes (**Checking…**, **Committing…**). Click it to see the progress, the fix in hand and what it's doing right now, and to **Pause**, **Resume** or **Stop**, or **Open** the session doing the fixes. Under **needs a look** it lists each fix that was set aside or that the map still flags, with its reason; click one to see more of it. **Pause** takes effect at once: the unfinished fix is undone and runs again when you resume. **Stop** ends the run and clears the key; the branch and its commits stay. A run that finishes shows its result until you dismiss it.

## Sub-agents

- When GG sends out helpers, a lane of ASCII ground opens above the message box and each helper appears on it as a critter. A line in the chat tracks them: launched, still working, finished, failed or called back. See ken-and-autopilot.md, which also covers Ken and Autopilot.

## Notices in the transcript

- Tool calls in a reply are grouped in a block with a one-line summary. Each row opens to the call and its output (long output shows its first lines, then "Show all N lines"). Blocks stay folded until you open them.
- A `mermaid` diagram in a reply is drawn as box art. Below it, switch between **Diagram** and **Source** or copy the source. Unsupported kinds stay as code.

- Compaction: when the context is compacted, a line led by a critter shows it working and then done. If you switch away and back while GG is working, the chat still shows queued images, answered questions and messages you sent after compaction.
- Hooks: when a project hook steps in, a shimmering line led by a critter says what it's doing, for example "A critter is running the project's checks…". Others cover reviewing the work, re-checking new edits, checking that tests weren't weakened, breaking out of a loop, or re-reading the request after compaction. They are informational; no action is needed.

## Model switches in the chat

- When you change the model partway through a conversation, a divider like the time markers shows the change, for example "Switched from Opus 5.6 to Sol 6.2". It's there live and when you reopen the conversation.
- Switching several times in a row without sending a message shows one line, from the first model to the latest. Switching back to where you started removes it.

## Moving around the transcript

- After five prompts, the marks beside the scrollbar show your sent messages, including images. The longer mark shows where you are. Hover or focus a mark to preview the prompt and its reply. Click it to jump there, even if that part of the chat hasn't loaded onscreen yet.
- Tab to the marks and use Up or Down to move, Home or End for the first or last prompt, and Enter to jump. In long chats or narrow windows, use **Jump to a prompt** to pick from the whole list. In a narrow window the list key moves to the bottom bar, beside the model picker. The list opens above the message box.
- **Back** and **Forward** switch conversations, not prompts. They remember the spot you were reading in each conversation for this window.

- Drag the scrollbar at the right edge of the chat, between the title row and the message box. After you scroll up, **Scroll to bottom** appears in the corner.
- **You have new chats** jumps to new output that arrived below.

## Common questions

Q: Do I need Autopilot for GG to check for the same bug elsewhere?
A: No. If the bug points to shared or repeated code, GG should check likely places and fix confirmed cases within the task. Autopilot adds a separate review by Ken.
Q: If I ask whether GG finished a step, will it just tell me?
A: If the step was part of the task, GG should check, finish any safe work it missed and tell you what changed. Say “just check, don't change anything” for a status report only.
Q: How do I enhance my prompt?
A: Type a draft, then click **Enhance** next to the send button. GG rewrites it with clearer wording using the current model, and you can edit it before pressing Enter.
Q: Can I undo an enhancement?
A: There is no undo button. Edit or retype the text; any change removes the enhancement highlights.
Q: What are the highlighted words after enhancing?
A: They are technical terms swapped in for your wording. Hover one to see what you originally said.
Q: How do I commit my changes?
A: Open **Changes** from the title row, click **Commit**, then **Review & commit** to run `/commit` with checks, fixes and a full review. For a direct Git commit instead, choose the action naming your branch. Leave the message blank for GG to write it.
Q: Why does the panel say Clean?
A: There are no uncommitted changes in the project, so there is nothing to commit.
Q: How do I merge a pull request the agent opened?
A: Click **Ship it** in the PR row. The agent handles the merge. A check appears beside the PR link when GitHub confirms it.
Q: How do I put my project on GitHub?
A: In a folder without git, click **Initialize Git**, pick a name and visibility, choose extras, and click **Initialize**.
Q: How do I run a terminal command?
A: Start the message with `!`, for example `!git status`, and press Enter. It runs in the project folder without starting an agent turn.
Q: How do I stop being asked before every command?
A: Choose **Always allow in this project** on the confirmation. To turn asking back on, click **Ask first instead** in the `!` picker.
Q: How do I stop a command that's running?
A: Click **Stop** on its output block.
Q: Does GG see my command output?
A: Yes, with your next message. The block shows **Shared with GG** once it has been sent.
Q: Can I send a message while GG is working?
A: Yes. It is queued and delivered at the next turn boundary. Click its x to cancel it.
Q: Can I make a queued message wait until GG is done, or send it right away?
A: Point at it and click **Send next** to hold it for its own turn, or **Send now** to stop the run and send it at once.
Q: How do I reply to one part of GG's answer?
A: Select that text in the chat and click **Quote**. It goes into your message as a quote.
Q: How do I stop a dev server GG started?
A: Click the key under the message box that counts background tasks, then click **Stop** next to it in the **Background tasks** list.
Q: How do I stop GG?
A: Click the square send button (**Stop the run**) or press Esc.
Q: How do I reference a file?
A: Type `@` and part of the file name, then pick it with Enter or Tab.
Q: How big can attachments be?
A: Up to 100 MB in total per message.
Q: How do I bring back something I typed earlier?
A: Press Up in an empty composer to step through earlier prompts.
Q: How do I make GG plan before changing code?
A: Ask it to plan first. When the plan is ready, choose **Accept plan**, **Reject**, or type what to change.
Q: How do I run something every hour?
A: Use `/schedule <prompt> | 1h`. Add `| <times>` to limit the runs. The window must stay open.
Q: How do I stop a schedule?
A: Click the schedules button under the message box and click **Stop** next to it.
Q: How do I add tasks and run them?
A: Ask GG to add tasks, then open **Tasks** in the deck and click **Run** or **Run all**.
Q: How do I add my own slash command?
A: Put a Markdown file in the project's `.gg/commands/` folder. Its file name becomes the command, unless a `name:` line at the top sets another name.
Q: How do I see my web app and talk to GG from it?
A: Click **Live preview** in the **More** panel (the ⋯ key). If your dev server isn't running yet, click **Start dev server**. Your app opens in the browser with GG's chat on it; right-click an element to ask about it.
Q: How do I work on two folders at once?
A: Click **Add folder** in the **More** panel (the ⋯ key on the bottom bar) and pick the folder. To drop it, click **Remove folder** and then **Remove** next to it.
Q: GG missed something I asked for. Is there a quick way to check?
A: Turn on **Double-check** in the **Tools** popover (the **Tools** key on the bottom bar). Press Enter in an empty composer to ask GG whether it met every request and whether the work fits together and serves your overall goal.
Q: Where can I keep private notes?
A: Open **Notes** in the deck. GG never sees them.
Q: How do I fix everything on the Feature map at once?
A: Open the map and click **Fix all**. It works on a new branch in its own folder, commits each fix after your checks pass, and never pushes. You can keep working in your folder meanwhile. Follow it with the **Fixes** key in the deck.
Q: Why won't Fix all start?
A: The dialog says why. Usually another Fix all run is already going in this project, the install in the run's folder failed, or your project's checks already fail before any fix.
