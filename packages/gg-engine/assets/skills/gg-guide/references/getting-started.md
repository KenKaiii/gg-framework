# Getting started with the GG Coder desktop app

## Contents

- First run and setup
- The window: rail, sidebar and title row
- Session status marks
- GG Home
- Projects
- Windows
- Menu-bar (tray) menu
- Updates
- What's new
- About
- Keep awake, sound and appearance
- Zoom
- Keyboard shortcuts
- Common questions

## First run and setup

- On macOS, open the `.dmg` and follow the arrow under Yaa: drag the smiling blue GG Coder icon with pink cheeks into Applications. On Windows, run the `.exe` or `.msi` and follow the setup wizard.
- While the app loads, a face forms from blue dots, then dissolves as the window appears. With reduced motion, a background window or the **Home animation** switch off (**Settings** › **General** › **Effects**), it shows the still face and swaps straight to the app.
- If there's no window to restore and you haven't set a projects folder, GG opens a small setup window. **Welcome to GG Coder** uses the same wallpaper and theme as Home. Yaa guides you through four steps:
  1. Pick a workspace background under the GG Coder lettering, or keep the current one. The choice carries over to Home. Click **Start now**. The speaker at the top right mutes the setup music and remembers your choice.
  2. **Optional permissions** lets you allow notifications. On macOS, **Open** takes you to System Settings for Full Disk Access, Screen Recording, Accessibility or Automation. Opening a pane doesn't grant access. You can click **Continue** without granting anything. Some prompts appear only when you first use a feature.
  3. **Connect AI** with a provider or local model, or click **Skip** to connect later.
  4. **Your first project**: choose **Open a project** and pick the actual folder to work in, or **New project** to name a new folder. For a new project, change **Location** by typing a full path or clicking **Browse**, then click **Create project**. That location becomes the default for future projects. Cancelling the picker leaves setup open.
- The window expands into a new Code session in your project. If you skipped sign-in, you can draft your first message and use **Connect AI** under the message box when you're ready.
- A new window without a session to restore opens on Home. After **Skip**, all five mode buttons still open their own pages. Chat and Motion use your projects folder for drafts. If you try to send a message without a connection, GG opens **Settings** › **AI Providers** and keeps your draft. Code's start page shows any missing setup step.
- On **General**, the **Project folder** section sets where new projects are created. Click **Choose…** or type a path. It saves straight away.
- **AI Providers** lists every supported provider. Sign in with OAuth, an API key, or both, depending on the provider.
- Home re-checks setup whenever its window gets focus, so you don't need to restart after signing in.

## The window: rail, sidebar and title row

Every window has the same layout: a narrow icon rail on the left, the session sidebar beside it, and the main panel with a title row on top. On macOS the window buttons sit on the title row's line; drag the title row (or the strip above the sidebar) to move the window, and double-click it to fill the available screen or return to the previous size and position. This follows the macOS title-bar double-click setting and skips the animation with Reduce Motion. Settings keeps the icon rail too, with its own list in place of the session sidebar. When you resize the window or toggle a side panel, the conversation keeps your place in the text or image you’re reading. At the bottom, it keeps following new replies. A new window opens at 1280×820.

Press Escape to dismiss the topmost dismissible dialog. The dialog and its backdrop fade out together, or close immediately with reduced motion.

Digital Sand is the faint ASCII pattern in the bottom-right corner of a conversation. Each new session gets its own dunes, ripples or eddies. The same pattern returns when you reopen the conversation. It rests in background windows and stays still with reduced motion.

The icon rail, top to bottom (point at a button for its name):

- The square-and-pencil button at the top (Cmd/Ctrl+N) starts a **New session**, **New chat**, **New goal**, **New video** or **New channel** in the current mode. When the window is too narrow for the rail, this button sits in the title row.
- **GG Home**: the GG face below the divider opens your work across modes.
- Drag the five mode buttons to reorder them, or focus one and use Alt+Up or Alt+Down. Home stays above the modes. The order is saved on this computer and shared across windows.
- The five modes:
  - **Play**: your channels, where you talk to each channel's captain and it sends work to a coder per project. See the Play section of the Chat, Motion, Goals and Play page.
  - **Code**: its start page, with your projects in the sidebar.
  - **Chat**: a fresh chat, straight away.
  - **Goal**: the Goals start page. Click **New goal** to open the form.
  - **Motion**: a fresh video session, straight away.
  - Each mode's earlier sessions are listed in the sidebar. When you switch modes, the list refreshes automatically once the new session is ready. If this window already has a session of that mode open, its own mode button goes back to it; a session you leave keeps working in the background.
- A divider, then **Project checklist**: the open project's Checklist. It only works in a code project.
- Hiding the sidebar keeps the rail's mode buttons in place. In Code, scroll the project icons between the modes and the bottom buttons if they don't all fit. Below 1000px, the list starts hidden. The sidebar key opens it beside the chat when it fits. Below 860px it floats under the title bar with the same solid background as the docked sidebar. Below 640px the icon rail opens alongside it as a separate strip. Click outside or press Esc to close it.
- **Backgrounds and themes**, the picture key. Preview a wallpaper or palette. **Apply** or clicking another mode keeps the look; **Cancel** discards it. Hide the sidebar with ⌘B (Ctrl+B on Windows) to leave just the rail over the picture.
- **GG Coder for iPhone**, the phone key above **What's new**. It has a coral dot until you first open it, and opens **Settings** › **Phone**, where you can get the iPhone app.
- **What's new**, the gift key just above Settings: opens the release notes window (below).
- **Settings**, at the bottom. Pressing it again while in Settings goes back to the page you were on.

The session sidebar, top to bottom:

- Press Cmd/Ctrl+K to open **Search** in the sidebar, showing the list if needed. Type to filter. Escape clears the search, then closes the field.
- Scroll the list with a mouse wheel or trackpad. The scrollbar stays hidden so the rows keep the same width when you switch modes.
- What follows depends on the mode picked on the icon rail, or the open session's mode:
  - **Chat**: **Chats**, your chats newest first.
  - **Goal**: **Goals**, by name, each with its state (working, needs you, done).
  - **Motion**: **Videos**, your video sessions.
  - **Code** (and Home or Settings): **Recents**, **Pinned**, your own sections, **Projects** and **Quiet**, below.
    Each row opens like a session row. A window that has one open shows its live state on that row.
- **Back** and **Forward** in the title row (Cmd/Ctrl+[ and Cmd/Ctrl+]) go through saved conversations you visited in this window, across modes. They skip deleted sessions and sessions open in another window. Opening another session after going back clears the forward list. Closing the window clears the list.
- A first visit opens at the newest message. Return in the same window and GG remembers where you were reading, even if the session has more replies. If you left at the bottom, you still see the newest message. You can scroll while history is loading.
- Outside Recents, session rows put the title and a status slot on one line. The slot shows a status while it's working, waiting, at a limit, or finished while you weren't looking; otherwise how long ago, short ("5m", "now"). When a title or that slot changes, the old one fades out as the new one fades in, so the row never jumps.
- **Recents** (Code only) shows at the top when something is live or recent in any project: sessions working, waiting on you, finished while you weren't looking (bright until you open them), new sessions not saved yet, and any session worked in during the last 2 hours. Needs you comes first, then working, then the most recently worked in. The title gets its own line. Point at the row for the latest activity while GG works. The bottom line shows the project, the branch when known (current or last recorded), and the status or age on the right. The project name matches its critter’s colour, even on different branches. Failed and stopped sessions keep their labels after you open them. The count beside **Recents** turns coral when something needs you. It shows 8 at first, plus any that are live or that you haven't seen yet; **Show more** lists the rest. When nothing is live, **Recents** isn't shown.
- A session sits in one place only: in **Recents** while it's live or worked in during the last 2 hours, else in **Pinned** if pinned, else in the section you moved it to, else under its project. A session goes back to its project 2 hours after you last sent it something or it last ran, even if you've read it (a pinned session you haven't opened goes back to **Pinned** as soon as it's done). Opening a session doesn't move it, and neither does leaving it for another: one you opened in **Recents** stays there for 2 hours after you leave it, pinned ones too. Pinning it or moving it to a section moves it at once. While you move the pointer over the list, rows keep their places and only their marks change; the list re-sorts when the pointer leaves it or rests for 4 seconds. Sending a message moves it to **Recents** straight away.
- **Projects**, with **New** (**Create a new project folder**: name it, and it's made in your project folder and a session starts there) and a + button (**Open a project**) that asks for a project folder and starts a session in it. Under it, each project shows its critter mark and its sessions from the last two days, up to three, plus any you have open. Older ones wait behind "N older". A project with sessions in **Recents** shows how many need you (?) and how many are working beside its name. A project's critter walks while one of its sessions is working.
- **Quiet** (folded at first) holds projects with nothing live and nothing from the last two days. Click it to open it.
- Drag a section's heading up or down to move the whole section: **Recents**, **Pinned**, your own sections, **Projects** (or **Sessions**) and **Quiet** in Code, and **Pinned**, your sections and the mode's list in Chat, Goal and Motion. With a heading focused, Alt+Up/Down moves it too. Each list keeps its own order on this computer, shared by its windows. Sections don't move while you search.
- Drag a project's row to move it within **Projects** or **Quiet** (or Alt+Up/Down with it focused, or **Move up** / **Move down** in its menu). Your order is kept on this computer; a project you've never moved, like one you just opened, keeps its usual place next to its neighbours. Pinned projects keep their own order in **Pinned**.
- Click the **Projects** heading to fold the whole list away, and click it again to bring it back. The sidebar remembers this. Every heading and project folds the same way: its rows fade out, then the space closes; opening, the space opens, then the rows fade in. With reduced motion turned on in your system settings, it folds at once.
- **View** (the list key on the sidebar's first heading) changes how the list is laid out. In Code: **Group by project** (the usual) or **One list**, which swaps **Projects** and **Quiet** for one **Sessions** list across every project, newest first, each row led by its project's critter (20 at first; **Show more** adds 20). In every mode: **Sort by last activity** (the usual) or **Sort by created** (when each session was started; a continued conversation counts from its latest checkpoint). **New section…** makes a section of your own. Your choices are remembered on this computer and shared by its windows.
- Your own sections show under **Pinned**, each with its own heading, in every mode. Move a session there from its right-click menu (**Move to** and the section's name, or **New section…** to make one with it in), and take it out with **Remove from** and the section's name. A section's … key (or right-clicking its heading) has **Rename…** and **Delete section**; deleting a section sends its sessions back to their projects. A new section shows everywhere until something is moved into it; after that it shows in the lists that have its sessions.
- **Pinned** appears at the top of the sidebar once you pin something, in every mode: pinned sessions and projects in Code, pinned chats in Chat, pinned goals in Goal, pinned videos in Motion. Pinned things stay there in the order you pinned them. A pinned session moves out of its project into **Pinned**, led by its project's critter. The **Pinned** heading folds the same way as **Projects**, and so do the **Chats**, **Goals** and **Videos** headings.
- Click a project's row to fold its sessions away, and click again to show them. A chevron on the row shows which way it is. The choice is remembered on this computer. Clicking a project with no sessions yet starts one.
- Point at a project to see two buttons. The + (tooltip **New session here**; screen readers hear "New session in" and the project name) starts a fresh session on the branch checked out in the project folder. **All sessions** in the project menu lists earlier conversations and worktrees. The … (tooltip **More**) opens the project's menu.
- The project's menu (the … button, or right-click the project) has **New session**, **Fold sessions** (or **Show sessions**), **Pin** (or **Unpin**), **Reveal in Finder** (**Open folder** on Windows and Linux), **Copy path** and **Remove from list**.
- **Remove from list** takes the project off the sidebar. Its folder and files stay on your computer. To bring it back, open its folder again with the + next to **Projects**.
- Right-click a session for **Rename**, **Pin** (or **Unpin**), **Move to** a section (or **Remove from** it) and **New section…**, **Open** (or **Go to its window** when another window has it), **Open in new window**, **Copy title**, **Copy file path**, **Archive** (or **Unarchive**) and **Delete…**. Each item shows a letter you can press while the menu is open; Escape closes it.
- To act on several sessions at once, Cmd-click (Ctrl-click on Windows and Linux) each one, or Shift-click to pick every row between the last one and this. Picked rows are highlighted and a "N selected" bar with **Clear** floats at the bottom of the sidebar. Right-click a picked row for **Pin** (or **Unpin**), **Move to** a section, **New section…**, **Archive** (or **Unarchive**), Delete with the count (for example "Delete 3…") and **Clear selection**; the Delete key deletes them too, after asking. Deleting several leaves out any that are open in another window or still working, and says which. A plain click, Escape or **Clear** drops the selection.
- Hold Cmd (Ctrl on Windows and Linux) for a moment and the first nine rows show their keys, ⌘1 to ⌘9, in place of their time. Cmd/Ctrl plus a number opens that row, even while the sidebar is hidden. The keys don't show for a quick Cmd-shortcut or Cmd-click.
- Drag the sidebar's right edge to make it wider or narrower (242 to 400 pixels). With the edge focused, the arrow keys step it, Home and End go to the narrowest and widest, and double-clicking it goes back to the usual width. The width is remembered and shared by every window.
- **Rename** gives the session a title of your own, shown in the title row, sidebar and session lists. It stays when you reopen the session, even if you started it with a slash command or a Checklist item.
- **Pin** moves a session, chat, goal or video into **Pinned** at the top of the sidebar. Pins are remembered on this computer. Right-clicking a goal offers **Pin**, **Open**, **Copy title** and **Delete…**, which deletes the whole goal and its conversation after you confirm (your attached folders and files aren't touched, and it can't be undone). It's greyed out while the goal is open in another window or still working.
- **Archive** hides a session from the sidebar without deleting anything. Once something is archived, the session and project menus offer **Show archived sessions** (archived rows show dimmed) and **Hide archived sessions**.
- **Delete…** asks first, then moves the whole conversation, with its saved images, to GG Coder's trash folder (`~/.gg/trash/sessions`). The row leaves the sidebar as soon as you confirm; if the delete fails, it comes back and a message says why. To bring a deleted session back, move its files back where they were. You can delete the session open in this window: the window goes on to the most recent other session in the same project (or chat or video list), or a new session there if there isn't one (for a goal, to the Goals start page). It's greyed out while the session is open in another window ("Close its window first") or still working ("Stop it first").
- Opening a session keeps its done check until it starts working again, and a session's mark fades from one state to the next.
- While you search, every match shows, even in folded projects.
- Each open session is listed once. Its tooltip says "Open here" or "Open in another window".
- At the bottom, while an app update is out, a blue "Update ready v<version>" key (see Updates).

Clicking a session in the sidebar:

- If it's open in another window, that window comes to the front.
- Otherwise it opens here, even while this window is working. The session you leave keeps working in the background: its row keeps the turning ring, and clicking it again picks it back up where it is. It stops on its own once it finishes.
- Modes on the rail and **New session** work the same way: you can always move on, and nothing that's working is stopped.

Showing and hiding the sidebar:

- The sidebar button is at the left of the title row, before the history arrows. The shortcut is Cmd/Ctrl+B. Your choice is remembered. Showing or hiding the sidebar changes the width available to the chat, not the spacing around it. Messages stay blurred behind the title row.
- Under 1000px wide, the window shows just the rail. Under 640px (for example tiled windows), it shows just a title row and the chat. In both cases the toggle opens the sidebar over the chat; Escape or clicking outside it closes it again.
- With the sidebar hidden in Code, the rail lists your projects under the modes, as critters (pinned ones first, up to 8). A critter walks while one of its sessions works and wears a dot when one needs you. Point at one (or focus it with Tab) and a panel opens beside it with the project's name, its recent sessions (mark, title and time) and **New session here**. Press Enter or the right arrow to move into it, the arrow keys to move through it, and Escape to close it.
- Settings has its own list in place of the sidebar (beside the icon rail), so it has no toggle.

The title row:

- From the left: the session's status mark (see below), the project folder name, then the session title (its first prompt).
- Click the folder name to open the folder. Its tooltip shows the branch, uncommitted files and GitHub issues. In a GG worktree the title shows the project name and **Worktree**. Clicking it opens that worktree. Below the message box you still see the project name followed by its branch.
- Merging a pull request doesn't switch the project folder. If GitHub confirms the current commit was merged into the default branch, **Switch to** followed by that branch opens **Branches** with it first. Pick it to confirm. The × beside the switch button (**Dismiss branch suggestion**) hides the shortcut without changing branches. Check whether you're switching here, opening an existing worktree or creating a new one. If there are uncommitted edits or other windows share the folder, the suggestion defaults to a separate worktree. This leaves the original folder and its edits alone. Switching worktrees keeps the current conversation and draft on screen. A `!` command still waiting for approval is cancelled, so it cannot run in the new folder.
- On the right in a Code session: the map, app preview, Git and the side panel toggle. **Initialize Git** sets up a repository. Once set up, **Commit** with its file count, **Push**, **Pull** or the code brackets open **Changes**. A started Goal has its own readout with pause/play.
- The title row floats inside the panel. Messages scroll underneath it, with a soft blur behind the title and buttons.

## Finding live work

- In **Recents**, a live caption shows the latest progress. Open Git from the title row's Git button or the branch below the message box. The compact layout hides secondary text first.
- Press Shift+U outside a text field to visit outstanding questions and plans, oldest first. Opening it does not answer or approve anything. **Return to draft** goes back to the conversation you left. Play requests open with their channel.
- Search for a status such as `working`, `waiting`, `plan` or `failed`, a recorded branch name, or a known issue or pull request number like `#42`. Missing branch or issue metadata can limit matches.

## Session status marks

Session rows show a small spinner beside **Working**, and plain text for **Done** and **Stopped**. **Done** gives way to the time when you open the session. **Needs you** and **Plan ready** are coral, **Failed** is red and **Hit a limit** is amber.

The title row and the status line above the message box use these marks:

| Mark             | Meaning                                     |
| ---------------- | ------------------------------------------- |
| A turning ring   | Working                                     |
| Reply bubble     | Needs you (the row also says **Needs you**) |
| List             | Plan ready                                  |
| Warning triangle | Hit a limit                                 |
| Circled ×        | Failed (the row also says **Failed**)       |
| Solid square     | Stopped                                     |
| Circled check    | Done                                        |
| Blank            | Nothing has run yet                         |

Sessions open in any window show their live status. A normal finish goes straight from **Working** to **Done** or the time. **Stopped** means the run was cancelled or cut short.

## GG Home

Click **GG Home** (the GG face) to open the first available conversation or channel in your sidebar order. When you switch modes and come back, Home returns to the session you selected there in this window. If there is nothing to open, the welcome dashboard appears instead.

On GG Home the sidebar lists the 3 most recent conversations in each mode, in the rail's order: **Play**, **Code**, **Chat**, **Goals** and **Motion**. A mode with nothing to continue isn't listed. Click a row to pick up where you left off: it opens in the main panel while you stay in GG Home, with Home's list beside it and **GG Home** still lit on the rail, so you can jump between every mode's work from one list. Click a mode on the rail to leave Home for that mode's own list. A session open in another window switches to that window. Click a heading to fold it away, or drag it (or press Alt+Up/Down on it) to put the modes in your own order. Search in the sidebar lists every match, still grouped by mode. Plan usage is in the ring under the message box in a session.

When there’s nothing to resume, Home offers **Open a project** and **New project** under a greeting, or **Choose folder** or **Connect AI** if setup is missing. Below it are the installed version and an update button when a new version is available.

### Code's start page

- A greeting above the start controls varies with the mode, local time and day of the week. It stays put while you type.
- **Open a project to start a session** sits in the middle. It asks for a project folder.
- Below it, GG shows any missing setup step, or up to three "Pick up where you left off in <project>." shortcuts for recent projects with saved sessions.

In an empty code session:

- Cards built from the project, for example "Fix the failing <check> check in <project>.", "Review and commit the 3 changed files." and "Triage the 5 open GitHub issues by size.". The commit card runs a commit; the others fill the message box so you can edit before sending.
- The greeting appears first, followed by the centered message box, then any suggestions below it. Send your first message and the box moves to the bottom while the suggestions disappear.

## Projects

- **Code** on the icon rail shows its start page (or goes back to the open code session). Your projects are listed in the sidebar: point at one and click its + to start a session there.
- To open a folder that isn't listed, click the + next to **Projects** in the sidebar (**Open a project**) or the start key on Code's start page, **Open a project to start a session**. Pick any folder and a fresh session starts in it. There's no separate project list.
- A project's full session list: right-click it in the sidebar and choose **All sessions**.
  - **+ New session** starts fresh, and "Search sessions…" searches its whole history.
  - Clicking an earlier session resumes it.
  - The list and search show GG Coder sessions, including any copies you already imported from Claude Code or Codex.
- To make a new project, create its folder in the folder picker (or in Finder or Explorer), then open it.
- Each project also appears in the sidebar under **Projects** with its own critter mark and recent sessions. The critter is picked from the project's folder, so it stays the same in every window. Click the project's row to fold or show its sessions, or the + that appears when you point at it to start a new one.

## Windows

- Each window holds its own project, chat, goal or video session.
- Cmd/Ctrl+Shift+N opens a new window on Home.
- Clicking a session in the sidebar while this window is working opens it here; the working one carries on in the background (see above).
- Inside a session, **Arrange** in the **More** panel (the ⋯ key on the bottom bar) lays out windows. Its options:
  - **2 windows**, **4 windows** or **6 windows** sets the app up as a grid of that many windows.
  - **Auto-arrange all** tidies every open window into a grid.
- Escape closes the layout menu.
- Closing a window whose agent is still working asks **Close this window?** first; **Cancel** keeps it open and **Close window** stops the agent.
- On macOS, closing the last window (Cmd+W or its close button) only hides it; click the Dock icon to bring it back. Cmd+Shift+T reopens the most recently closed window at its session.
- On Windows and Linux, closing the last window quits the app, so it asks **Quit GG Coder?** first while agents are working.
- On macOS, Cmd+Q needs a hold: keep holding it for about 1.5 seconds while GG forms and a bar fills, and the app quits. Let go early and it stays open. While agents are working the overlay says how many will stop.
- Choosing **Quit GG Coder** from the app menu asks **Quit GG Coder?** while agents are working, listing what would stop, and quits at once otherwise.
- On relaunch (including the restart after an update), each window reopens with its mode, project folder and session, at its last position and size. A window whose folder no longer exists is skipped. If nothing can be restored, a single window opens on Home.

## Menu-bar (tray) menu

- On macOS the app puts Yaa's face (the app icon, in black and white) in the menu bar; on Windows it's in the notification area. Linux has no tray icon.
- While sessions are live, the menu starts with up to eight of them: "Needs you · <title>" for ones waiting on you, then "Running · <title>" for ones working. Click one to bring its window forward, or to open a session working in the background in a new window. On macOS the number of live sessions shows next to the icon.
- The menu items, top to bottom:
  - "Update now → v<version>" (only when an update is available; installs it and restarts)
  - "Open Play" (opens Play, in the channel you were last in)
  - "New code session" (opens Code's start page)
  - "New chat" (opens a fresh chat)
  - "New goal" (opens the goals list with the New goal dialog)
  - "New Motion video" (opens a fresh Motion session)
  - "Settings" (opens the Settings page)
  - "Quit GG Coder" (quits the app; asks first if an agent is still working)
- With exactly one window open, the Play and new items use it. With several open, they open a new window so no one's work is replaced. If no window is open, one is opened.

## Updates

- The app checks for updates in the background about once an hour. To check right away, click **Check for updates** in **Settings** › **General** › **Updates**.
- When one is out, Home shows an "Update to v<version>" key next to the version. In a workspace, the sidebar shows a blue "Update ready v<version>" key in place of the usage line. Clicking either installs the update and restarts the app. There's no update bar under the message box.
- While installing, the key on Home reads "Updating" with a percentage, and the sidebar key turns dark with a row of ten blue dots filling in and a percentage, then reads "Restarting…" and the app restarts.
- If the install fails, the sidebar shows **Update failed** with **Retry**, and a **Download** key that opens the latest release page on GitHub.
- The tray's "Update now" item does the same install.

## What's new

- **What's new** on the icon rail (the gift key above Settings) opens a separate window centred on your screen: Yaa and the version appear over your chosen wallpaper. Scroll through **New this time** and **Earlier updates** below it.
- Close it with Escape, Enter, the × (**Close**) or the **Got it** button.
- After an update restarts the app, the What's new window opens once by itself, headed **Fresh off the press** with a **Let's go** button. It does not open on a fresh install.

## About

- **Settings** › **About** has:
  - a short line from Ken, who builds GG Coder, typed out at the top; click it to go to the next line
  - **Ken**: **Learn with Ken on Skool** (**Open Skool**) and **YouTube** (**Watch**)
  - **Releases**: four figures (**Your version**, **Releases**, **CLI since**, **App since**), then a calendar with one square per day since the first app release, in grey steps from **Less** to **More** (brighter means more releases). Point at a day, or move to it with the arrow keys, to read what shipped. **Read every release** opens all the release notes.
  - **Licence**: GNU AGPL-3.0 (no warranty) with a **Source code** link, and **Credits**

## Keep awake, sound and appearance

All are in **Settings** › **General**.

- **Window**: **Customize** → **Themes** offers **Dark**, **Light** and **Auto** (follows your computer). Click **Apply** to save for all windows.
- **Effects**: the **Sound** switch turns all sound effects on or off, the **Notifications** switch turns system notifications on or off, and the **Home animation** switch controls the animation on GG Home. All three are remembered on this computer.
- Chimes cover background sessions too, even while you work in another session. Use **Preview** to hear the separate sounds for **Session finished**, **Questions and plans** and **Errors**. Turn off any you don't need.
- **Show banners** defaults to **Away** (another app is in front): questions, plans, errors, runs of a minute or more and background finishes, except successful chats. **Other sessions** alerts you unless that session has focus. **Always** includes the current session too. Both include short runs and chats. Banners wait a few seconds so a quick answer or another round can cancel them. Click to open the session; a grouped banner opens its first session. **Reply previews** are off by default.
- **Power**: the **Keep awake** switch stops the computer sleeping while the agent works. It's on by default and takes effect immediately, even mid-run. The screen can still turn off.

## Zoom

- Cmd/Ctrl + = (or +) zooms in, 5% per press. Cmd/Ctrl + - zooms out. Cmd/Ctrl + 0 resets to 100%.
- Zoom ranges from 50% to 200%. The level flashes briefly in the middle of the window.
- The level is shared by every window and kept after a restart.

## Keyboard shortcuts

On macOS use Cmd; on Windows and Linux use Ctrl.

| Shortcut              | Action                                                                                                   |
| --------------------- | -------------------------------------------------------------------------------------------------------- |
| Cmd/Ctrl+N            | New session (or new chat, goal or video, following the sidebar's mode), like the sidebar's pencil button |
| Cmd/Ctrl+Shift+N      | New window                                                                                               |
| Cmd/Ctrl+K            | Search sessions in the sidebar                                                                           |
| Cmd/Ctrl+`            | Next window                                                                                              |
| Cmd/Ctrl+Shift+`      | Previous window                                                                                          |
| Cmd/Ctrl+Shift+A      | Auto-arrange all windows                                                                                 |
| Cmd+W (macOS)         | Close the window                                                                                         |
| Cmd+Shift+T (macOS)   | Reopen the most recently closed window                                                                   |
| Hold Cmd+Q (macOS)    | Quit after about 1.5 seconds                                                                             |
| Cmd/Ctrl+B            | Show or hide the sidebar                                                                                 |
| Hold Cmd/Ctrl         | Show the sidebar's jump keys on its first nine rows                                                      |
| Cmd/Ctrl+1–9          | Open that row of the sidebar (works while it's hidden too)                                               |
| Cmd/Ctrl + = / - / 0  | Zoom in / out / reset                                                                                    |
| Enter                 | Send a message (in the composer)                                                                         |
| Shift+Enter           | New line in the composer                                                                                 |
| Up / Down             | Recall earlier prompts in the composer                                                                   |
| Tab or Enter          | Pick the highlighted item in the `/` or @ menu                                                           |
| Escape                | Stop the running reply; close a menu, dialog, the sidebar opened over the chat, or the What's new window |
| 1–9                   | Pick an answer on a question card (when the composer is empty)                                           |
| Enter                 | Confirm in the Initialize Git dialog                                                                     |
| Cmd/Ctrl+Enter        | Create, in the new goal dialog                                                                           |
| Arrow keys, Home, End | Move through dropdowns, the window layout menu and the About calendar                                    |
| Up / Down             | Move through the Settings list                                                                           |

- The window shortcuts (`, Shift+` and Shift+A) also work on the project, chat and goal lists.

## Common questions

Q: Why can't I start a session yet?
A: You still need a workspace folder and a connected AI provider. Code's start page shows what's missing. If you skipped connecting, click **Connect AI** on Home.

Q: Where did the sidebar go?
A: Press Cmd/Ctrl+B or click the toggle at the top left. Below 860px wide, the list opens over the chat instead of beside it.

Q: What do the marks next to my sessions mean?
A: A turning ring means working, a reply bubble means your answer is needed, and a list means a plan is ready. A warning triangle means a limit, a circled × means failed, a square means stopped and a circled check means done.

Q: If I switch sessions while one is working, does it stop?
A: No. It keeps working in the background with a turning ring on its row. Click the row to go back to it. Closing its window does stop it.

Q: How do I open a second project side by side?
A: Press Cmd/Ctrl+Shift+N for a new window and pick the project there, or open a session, choose **Arrange** in the **More** panel and pick **2 windows**.

Q: How do I tidy all my windows into a grid?
A: Choose **Auto-arrange all** from **Arrange** in the **More** panel, or press Cmd/Ctrl+Shift+A.

Q: Why doesn't Cmd+Q quit right away?
A: On macOS it needs a short hold so a stray press can't stop your agents. Keep holding Cmd+Q until the bar fills (about 1.5 seconds). The **Quit GG Coder** item in the app menu still works too.

Q: Will my windows come back after I quit?
A: Yes. Each window reopens with its mode, project, session, position and size, unless its folder was deleted.

Q: Can I group my sessions my own way?
A: Yes. Right-click a session and choose **New section…** (or **View** › **New section…** on the sidebar's first heading), name it, then use **Move to** on other sessions. **View** also lays everything out as **One list** and sorts by **last activity** or **created**.

Q: How do I delete or archive many sessions at once?
A: Cmd-click (Ctrl-click on Windows and Linux) or Shift-click the rows to pick them, then right-click one of them and choose **Archive**, or Delete with the count ("Delete 3…").

Q: Can I make the sidebar wider?
A: Drag its right edge. Double-click the edge to go back to the usual width.

Q: How do I remove a project from the list?
A: Right-click it in the sidebar and choose **Remove from list**. This only hides it; the folder stays on disk.

Q: How do I make a new project?
A: Click the + next to **Projects** in the sidebar, create a folder in the folder picker, and open it.

Q: How do I update the app?
A: Click the "Update to v<version>" key on Home, the "Update ready" key at the foot of the sidebar, **Update and restart** in **Settings** › **General** › **Updates**, or "Update now" in the menu-bar menu. It installs and restarts. To look for one now, click **Check for updates** there.

Q: The update failed. What now?
A: Click **Retry** next to **Update failed** at the foot of the sidebar, or **Download** to get the latest release from GitHub.

Q: How do I see what changed in the latest version?
A: Click **What's new** (the gift key above Settings on the icon rail). It also opens once by itself after an update.

Q: How do I turn off the sounds?
A: **Settings** › **General** › **Effects**, then turn off the **Sound** switch.

Q: Can I stop Yaa and the heading from moving on GG Home?
A: Yes. In **Settings** › **General** › **Effects**, turn off **Home animation**.

Q: How do I switch to dark mode?
A: **Settings** › **General** › **Customize** › **Themes**. Pick **Dark** (or **Auto** to follow your computer), then click **Apply**.

Q: Can I stop my laptop sleeping during a long task?
A: The **Keep awake** switch under **Power** in **Settings** › **General** does this and is on by default. The screen may still turn off.

Q: The text is too small. How do I zoom?
A: Press Cmd/Ctrl + = to zoom in, Cmd/Ctrl + - to zoom out and Cmd/Ctrl + 0 to reset. Every window uses the same zoom.

Q: What's in the menu-bar icon?
A: Your live sessions first ("Needs you" or "Running", click one to open it), then "Open Play", "New code session", "New chat", "New goal", "New Motion video", "Settings", "Quit GG Coder", and "Update now" when an update is out. There is no tray icon on Linux.

Q: How do I stop the notifications?
A: **Settings** › **General** › **Effects**, then turn off the **Notifications** switch.

Q: Where can I find the version I'm running?
A: On the welcome dashboard when **GG Home** has no sessions, in **Settings** › **General** › **App updates**, and under **Your version** in **Settings** › **About**.

Q: Where did Code, Chat, Goal and Motion go?
A: They're on the icon rail on the left, after **Play**. Each opens its own list.

Q: How do I hide a project's sessions in the sidebar?
A: Click the project's row. Its sessions fold away; click again to show them. The app remembers this on your computer.
