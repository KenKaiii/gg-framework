/**
 * Human-readable, hype-toned release notes shown in the dedicated, screen-centered
 * "What's new" window after the app updates to a new version (opened by
 * `WhatsNewModal.tsx`, rendered by `WhatsNewWindow.tsx`).
 *
 * MAINTENANCE: this list is rewritten by the `/release` flow — see
 * `.gg/commands/release.md` (Track B). Each item is one distinct user-facing
 * feature, never one feature split into several bullets. Backticks wrap concrete
 * names, controls, models, and numbers that render as themed inline highlights.
 * Keep entries newest-first and the voice punchy — every line should make the
 * update sound worth installing, never a dry technical note.
 */
export interface ChangelogEntry {
  /** App version this entry ships in, e.g. "0.4.1" (no leading "v"). */
  version: string;
  /** Release date, ISO `YYYY-MM-DD`. */
  date: string;
  /** One cohesive bullet per distinct feature; backticks highlight specifics. */
  items: string[];
}

/** Newest first. Prepended by the `/release` flow. */
export const CHANGELOG: ChangelogEntry[] = [
  {
    version: "0.171.0",
    date: "2027-01-03",
    items: [
      "I made long chats open faster by bringing back your latest `20 turns` first. Scroll up or pick `Load earlier prompts` in `Jump to a prompt` to go further back. You can switch chats and come right back to the line you were reading.",
      "I fixed the sidebar so a finished run goes straight from `Working` to `Done`, even if you switched windows. No more seeing `Stopped` when GG finished the job.",
      "I brought the soft blur back behind your chat on `Live` wallpapers. Try switching scenes midstream. The picture fades smoothly instead of flashing.",
    ],
  },
  {
    version: "0.170.0",
    date: "2027-01-02",
    items: [
      "I brought your wallpaper to life. Open `Live` in Backgrounds and themes to watch koi glide under your chat or fireflies light up the dark. All `8 scenes` go still when you step away.",
      "One click takes you back to the session that needs you. I made desktop notifications clickable and added `Show banners` so you can pick when they appear. Turn on `Reply previews` for a peek at the answer.",
      "Only want to hear when GG has a question? I gave finished sessions, questions and errors their own switches under `Sound`. Hit `Preview` to hear each chime before you decide.",
      "Your first session opens right in your project. I put `Open a project` and `New project` in setup so you can jump straight into your own folder, even if you connect AI later.",
      "I made GG keep your place mid-sentence. Resize the window or open the `side panel` and the same line of a long reply stays in view. It even works halfway down a picture.",
    ],
  },
  {
    version: "0.169.0",
    date: "2027-01-02",
    items: [
      "Chat covering the button you’re trying to test? I made `Live preview` chat float. Drag it anywhere, tuck it into a corner or choose `Hide until reload` to see the whole page.",
      "I gave `GG Home` a memory. Pick a conversation or channel, hop over to another mode and come back to the exact one you picked.",
      "No more waiting for a long `Code` session to open before you can type. I bring your draft back right away so you can keep writing while the conversation loads.",
      "I put the message box front and center in new conversations, with a greeting that changes with your day. Send your `first message` and the box slides down to make room for the reply.",
      "I made `Escape` close just the top dialog, even if you tap it again as the window fades. You won’t accidentally close the one underneath.",
    ],
  },
  {
    version: "0.168.0",
    date: "2027-01-02",
    items: [
      "Make GG look like yours. I packed `Backgrounds and themes` with `36 backgrounds` and `14 palettes`. Try a moonlit cabin, a moving wave or a painting, then hit Apply when it feels right.",
      "I gave Yaa a whole new face, right down to the app icon. The little `Play` critters got the same soft, rounded look, and you can watch them read, type and celebrate as they work.",
      "I put `Review & commit` at the top of `Commit`. Pick it to run your checks, review the full diff and fix confirmed issues before committing. If a check still fails, GG stops and tells you why.",
      "Clean up your model picker without signing out. I added a switch for each connected provider in `AI Providers`, plus controls to install or update `Claude Code` and check for `Ollama` updates.",
      "If GG asks you a question and you head to bed, that’s not eight hours of work. I made `Worked for` show the time GG spent waiting for your answers separately.",
    ],
  },
  {
    version: "0.167.0",
    date: "2027-01-01",
    items: [
      "I took the file picker out of `Commit`. If you staged edits, only those go in. Otherwise you get all your changes, including new files Git doesn’t ignore. Check the count and branch before you hit go.",
      "Keep `Changes` wide open in one session and your `App` preview beside the chat in another. I made each session remember its own panel, even in the same project.",
      "I put the file count, `Share review` and `Ask Ken` together under the reply, without the `Next steps` menu. Ask Ken right in your message box and he’ll know which reply you mean, even after you switch away and come back.",
      "I gave your titles the whole first line in `Recents`. The project, branch and status sit underneath, so you can spot the right session without opening it.",
      "More room on a laptop. I made the sidebar sit beside your chat down to `860px`. Go narrower and it floats below the title bar instead.",
    ],
  },
  {
    version: "0.166.0",
    date: "2027-01-01",
    items: [
      "Give two models the same task and see who nailed it. I added `Compare proofs` so you can check the results side by side, then hit `Keep` to open your favorite without merging a thing.",
      "I made it easy to review just what GG did in `This turn`. Click the file count under a reply, leave notes on specific lines and send them all at once.",
      "I added `Share review` so you can hand someone the changes and screenshots you pick in a single `HTML` file. Preview it before you save. Nothing gets uploaded.",
      "Pick the staged files you want to commit and leave the rest for later. I added `Merge impact` so you can spot new conflicts with your other branches before you merge.",
      "Got a follow-up while GG is busy? I added `Send next` so you can pick a different model for just that message without interrupting the work in progress.",
      "I turned the suggestions in longer replies into a `Next steps` menu. Pick what you want done, then run it right here or in the background without losing your draft.",
      "I gathered open questions and plans in `Needs you`. Hit `Shift+U` to jump to the next one, then `Return to draft` to pick up where you left off.",
    ],
  },
  {
    version: "0.165.0",
    date: "2026-12-31",
    items: [
      "I gave `More` a menu of its own. Now you can browse project tools and session shortcuts side by side without putting your draft away.",
      "I put your pull request right under the reply. Hit `Ship it` without adding another chat bubble. Once GitHub confirms the merge, you can head back to your default branch right from that row.",
      "Working in a narrow window? I moved `Jump to a prompt` down beside the model picker so you can still hop straight to any question.",
      "I tucked passed `Proof` checks and screenshots behind the step count. Click it to see the evidence. Failed checks stay in plain sight.",
      "I trimmed successful command output to the last `3 lines`. Expand it for the full story, or hit `Copy` to grab it all.",
    ],
  },
  {
    version: "0.164.2",
    date: "2026-12-31",
    items: [
      "Your edits now show up in `Live preview` even when your app has its own live chat or data feed. I also made the address bar keep up as you click around and stopped hidden thumbnails from slowing you down.",
      "Lost the connection halfway through an `OpenAI` reply? I made GG reconnect and pick up where it left off, without losing or repeating the words you already got.",
    ],
  },
  {
    version: "0.164.1",
    date: "2026-12-30",
    items: [
      "One stuck chat shouldn't make you restart `GG Coder`. After `2` failed attempts to connect, I made GG try a fresh connection for just that chat. Your other chats keep running.",
    ],
  },
  {
    version: "0.164.0",
    date: "2026-12-30",
    items: [
      "I added `Back` and `Forward` for your conversations. Hop from Code to Chat and back, and you're right on the line you left, even if new replies came in.",
      "No more scrolling through a mile of chat to find that one question. I added little marks beside the scrollbar. Hover to preview your prompt and the reply, click to jump there, or use `Jump to a prompt` for the full list.",
      "I gave your chat some breathing room. Click `Show side panel` to reach `App` or `Map` without losing your sidebar. If there isn't room for both, the panel slides over the chat instead of squeezing your text.",
    ],
  },
  {
    version: "0.163.8",
    date: "2026-12-29",
    items: [
      "Ever gone to click a chat and had it duck out from under you? I made `Recents` hold still while you move your pointer. Live and unread chats stay in sight, even past the first `8`.",
      "Jump between sessions and you'll see the one you picked right away. I smoothed out the `sidebar` and `side panel` too, so you can slide them in and out without losing your place in a reply.",
      "Call a chat what you like. I fixed `Rename` so your title sticks when you come back, even if you started with a slash command or a `Checklist` item.",
      "More room for answers from `Ollama`. I made GG check how much your model can handle before it starts. If it spends the whole reply thinking, GG tries again and asks it to get straight to the answer.",
    ],
  },
  {
    version: "0.163.7",
    date: "2026-12-29",
    items: [
      "Sorry, this one's on me. With `TLDR` on, some of your session titles turned into `Environment update` instead of what you asked for. I fixed it, and the messed up ones go back to normal.",
      "Leave a busy chat and come back to the real picture. Your running `!` commands, images still being made and `critters` are all there when you return, and each one tells you honestly if it's working, done or failed.",
      "The little working spinners stay alive now. I fixed a graphics hiccup that could leave them blank and turn the dots on image cards black.",
    ],
  },
  {
    version: "0.163.6",
    date: "2026-12-29",
    items: [
      "`TLDR` now sticks. I caught it slipping back into essays in long chats and after big jobs, so now `GG Coder` gets reminded with every message and aims for under `80 words`. You get the answer, what you need to do, and that's it.",
      "One question, one answer. On a `Claude` subscription, `GG Coder` would sometimes finish a reply and then say it all over again. I tracked down the main cause and fixed it, so there's a lot less to scroll past.",
    ],
  },
  {
    version: "0.163.5",
    date: "2026-12-27",
    items: [
      "Coming back to a chat feels right again. I fixed the little `critter` line that kept saying it was tidying up your chat long after it had finished. Now it does its job once and gets out of your way, even if you switched away halfway through.",
      "When `GG Coder` says something finished, you can trust it. The dot on `Chat` now clears when you open what's new instead of hanging around forever, and a session that's only tidying itself up in the background no longer tells you it's `Done`.",
      "Jump back to a chat that's still replying and you land right on its `latest messages`. No more old copy showing up first and then jumping.",
    ],
  },
  {
    version: "0.163.4",
    date: "2026-12-27",
    items: [
      "`Plan mode` can finally look around properly. I taught it to tell a safe lookup from a risky command, so it reads your files, searches your project and checks GitHub without getting blocked for no reason. Anything that could change something still stays locked out.",
      "Go make a coffee. When `GG Coder` asks you something mid-task, it now waits `30 minutes` for your answer instead of `5`. `Play` keeps its quicker pace so your coders don't stall.",
      "Editing the same `TypeScript` file again and again feels snappier. I fixed the check that could sit there for `3 seconds` on a clean file and then give up. Now it gets a real answer, usually in well under a second.",
      "Huge command outputs don't bury the bad news anymore. I made sure the first errors survive when a long log gets trimmed, so `GG Coder` goes after the real problem sooner.",
      "Web searches on your `Claude` subscription come back faster. I cut out an extra step, so you spend less time waiting for answers.",
    ],
  },
  {
    version: "0.163.3",
    date: "2026-12-26",
    items: [
      "Stepped away when a coder in `Play` asked to push or merge? Your yes still counts. I kept the question open under `Needs you` until that coder asks something else, so you can answer late. The coder picks the step back up without asking twice, and your captain hears how it went.",
      "Long `Claude Code` runs finish properly now. I fixed a hang that could leave a run waiting forever once it had taken in more than `64` messages.",
      "`GG Coder` takes it easier when you're not doing anything. I rebuilt the logo shimmer and the little working animations so an idle window does far less drawing. Same sparkle, less busywork for your machine.",
    ],
  },
  {
    version: "0.163.2",
    date: "2026-12-24",
    items: [
      "Your `Brain` is fully back in chat. I fixed the missing `Memories` and `Jiwa` tabs, so you can flip between what I've remembered about you and how you like me to talk. Long memories read in full now, and every delete button is right where you can reach it.",
      "Picking a branch feels calm now. I rebuilt `Branches` to match the rest of the side panel, with your current branch lit up and the search box staying put while you scroll. Sharing the folder with another window? Choose `Own worktree` or `This folder` with one click.",
      "Dropping a folder you added is quicker. I made `Added folders` shrink to fit your list and kept the remove button in plain sight.",
    ],
  },
  {
    version: "0.163.1",
    date: "2026-12-22",
    items: [
      "A saved script that pushes now stops for your yes. I taught `Play` to read scripts like `release.sh`, package scripts and make targets before a coder runs them. Upgrades ask first too, and helper agents hand those steps back instead of taking them.",
      "Follow the work without the clutter. I folded each group of tool calls into one line that names the current file or command, and slimmed the progress update down to a single line. Click either one when you want the details.",
      "Edits made through the shell get the same care as any other edit now. I made `GG Coder` check those files for mistakes, and `Autopilot` wants a passing check on them before it signs off.",
      "Tell a `Goal` to start and it gets going right there. I fixed the setup reply ending early and leaving your goal standing still.",
      "Answers from `GPT` models read clean again. I cleared out the garbled citation codes that could slip in after a web search.",
    ],
  },
  {
    version: "0.163.0",
    date: "2026-12-22",
    items: [
      "I added `Claude Opus 5.6` and `Claude Sonnet 5.6`. Both start at Medium. Turn `Reasoning` down to Low for a quick fix or up to Max for the really tough stuff.",
      "PR merged? I put a shortcut back to your default branch right above the message box. Open `Branches` to see where your edits will stay before you switch. Your chat and draft come with you, even into a new `Worktree`.",
      "Even the longest repo names leave room for the PR number now. I kept `Ship it` and `Request changes` together so you can act on a pull request in a narrow chat.",
      "I gave `Settings` a row of tabs in narrow windows. Use the `Left` and `Right` arrows to zip between them.",
    ],
  },
  {
    version: "0.162.1",
    date: "2026-12-21",
    items: [
      "You shouldn't have to ask, 'Where else does this break?' I taught `GG Coder` to check for the same bug in shared or copied code and fix the cases it finds within your task, even with `Autopilot` off.",
      "Ask for advice about your project and get an answer grounded in your code. I made `GG Coder` look at the relevant files before weighing in.",
    ],
  },
  {
    version: "0.162.0",
    date: "2026-12-20",
    items: [
      "Follow the work without a wall of tool calls. I kept the latest `5` in view. Click to see earlier calls, then `Show latest 5` to tuck them away without losing the output you opened.",
      "Big edits can finish in one go again. I fixed a cutoff that stopped `GPT-6.3 Astra` and other models mid-write just because they sent the file in tiny pieces.",
      "No more crosshair on `Stop`. I fixed the `Send` arrow sticking around on top of the square after you sent a message.",
    ],
  },
  {
    version: "0.161.2",
    date: "2026-12-20",
    items: [
      "Scan your plan at a glance. I fixed the stray asterisks after `Step 2 completed` so bold summaries, lists and code stay easy to read, even when you reopen the chat.",
    ],
  },
  {
    version: "0.161.1",
    date: "2026-12-19",
    items: [
      "Switch chats as fast as you like. I fixed the flicker so your model, `Reasoning` level and context meter stay in view, and `Send` or `Stop` matches the chat you picked.",
      "Pick up right where you left off. I made your `@` files, `$` skills and `Live preview` picks come back with your draft. Even if a message fails after you switch, it goes back to the chat you sent it from.",
    ],
  },
  {
    version: "0.161.0",
    date: "2026-12-19",
    items: [
      "Give each `Code` conversation its own model and `Reasoning` level. I made both stick, even after a restart. Hit `New session` and you’ll start with the last model you picked for that project.",
      "Jump back into a busy chat and see what GG’s doing right away. I brought `Done`, `Now` and `Next` into the chat preview, so you can even open the plan while the rest loads.",
    ],
  },
  {
    version: "0.160.0",
    date: "2026-12-19",
    items: [
      "No more guessing what GG is up to. I gave longer Code tasks three live lines that appear after 30 seconds: `Done`, `Now` and `Next`. Click the count to see the full plan or catch up on what you missed.",
      "Put your favorite mode right under `Home`. I made all five mode icons draggable, and GG remembers your order across windows.",
      "I gave your message box a cleaner look. The outline brightens when you click in, and the round `+` and `Send` buttons are easier to spot.",
    ],
  },
  {
    version: "0.159.0",
    date: "2026-12-19",
    items: [
      "Jump straight from your running app to the files you changed. I put `App`, `Changes` and `Branches` on one row, and the side panel remembers your last tab when you reopen it.",
      "Keep your chat, get your tools back. I made GG retry your `MCP` connection on your next message. Hit `Refresh` in Settings to reconnect right away or see what's still in the way.",
      "I kept `Search` and the `New session` pencil right at your fingertips, even with the sidebar tucked away. You can find an old conversation or start fresh from the same spot in every mode.",
      "Go ahead, write the long version. I made the project suggestions in `Code` fade out when your draft needs the room and pop back in when you trim it.",
      "Ask about a step GG missed and it can pick up where it left off. I taught GG to check the work first and stick to a report if you say `just check`.",
    ],
  },
  {
    version: "0.158.1",
    date: "2026-12-17",
    items: [
      "You can read the whole equation right in chat. I put the power back in `x²`, lined up fractions and brought back the arrows over vectors.",
      "Spot your files at a glance again. I restored the missing colors and shapes on icons for `Docker Compose`, `VS Code`, `Godot` and more.",
    ],
  },
  {
    version: "0.158.0",
    date: "2026-12-17",
    items: [
      "Ask for the latest docs and jump straight to the source. I wired web search into your `ChatGPT` plan so your model can look things up and link the sources right in its answer.",
      "Switch from `Code` to `Chat` or `Play` and watch the sidebar stay put. I stopped the rows from shifting sideways when a long list starts to scroll.",
    ],
  },
  {
    version: "0.157.2",
    date: "2026-12-16",
    items: [
      "Bounce from `Chat` to `Code` and back without losing your thread. I made sure you return to the same conversation with the right agent, even if a specialist took over while you were away.",
      "Queue a screenshot without typing a word. I moved `Send now` and `Send next` above the preview and ditched the empty bubble underneath. Your image stays put when it sends.",
    ],
  },
  {
    version: "0.157.1",
    date: "2026-12-16",
    items: [
      "Pick up your work without making another copy. I kept the original `Claude Code` and `Codex` chats out of your project history and search. Anything you already imported is still there, and `Pick up where you left off` only shows projects with a saved session.",
    ],
  },
  {
    version: "0.157.0",
    date: "2026-12-15",
    items: [
      "Drop in a screen recording and ask where the glitch starts, or send a voice note and ask for the highlights. I gave `GPT-6.3 Astra` and `Astra Fast` eyes and ears for clips when you use an `OpenAI API key`.",
      "Hit `Stop` without losing a single screenshot. I put your queued messages and their original attachments right back beside the draft you're typing.",
      "I got you back into long chats faster. GG Coder gets out of the launch animation as soon as it's ready, opens at your `newest message` and keeps your place if you scroll up while the rest loads.",
      "I put the controls right where you finish reading. Switch from a preview to its source underneath it, or copy a whole data table as `CSV` or `Markdown` in one click.",
      "I tucked a little `Digital Sand` into the corner of every conversation. Each chat gets its own dunes, ripples or swirls, and the same pattern greets you when you come back.",
    ],
  },
  {
    version: "0.156.0",
    date: "2026-12-15",
    items: [
      "Your `GPT` sessions just got cheaper and snappier. I tuned how GG Coder talks to OpenAI so nearly every step of a long chat is served straight from the prompt cache, which stretches your plan or credits much further and gets replies started sooner.",
      "GG Coder now keeps an eye on your spend for you. If any model's prompt cache, from `Claude` to `GLM`, ever stops pulling its weight mid-chat, a heads-up lands right in the conversation so you can switch models before it eats into your plan. I also test every provider's cache live before each release, so it stays fast and cheap.",
    ],
  },
  {
    version: "0.155.2",
    date: "2026-12-14",
    items: [
      "Your menu bar menu now jumps straight into any mode. Pick `Open Play`, `New code session`, `New chat`, `New goal` or `New Motion video` and you land right there, and `Settings` opens the full Settings page instead of a cramped little dialog.",
      "Big, long-running sessions are rock solid again. I fixed a bug that cut off the newest part of a huge chat when it reloaded, which could crash the window the moment you opened its tool calls. Every step now comes back whole, even past `900` tool calls.",
    ],
  },
  {
    version: "0.155.1",
    date: "2026-12-14",
    items: [
      "GG Coder got a whole new wardrobe. Every icon in the app is now a crisp, iOS-style `Framework7` glyph, and on Mac the menu bar shows Yaa's own face instead of a plain G. Same app you love, just sharper everywhere you look.",
      "Your sidebar, your order. Drag any section heading, like `Pinned`, your own sections or `Projects`, to wherever you want it, or drag a project to move it within its list. Every pick-up, pass and set-down plays its own satisfying little click, keyboard fans get `Alt+Up/Down` too, and every list remembers your order on this computer.",
      "`GG Home` now stays with you. Open any session from Home's list and it lands right in the main panel with Home's list still beside it, so you can hop between Code, Chat, Play and the rest from one spot. Drag Home's modes into your own order, and click a mode on the rail whenever you want its own list back.",
      "Quitting is safe now. The menu bar icon has a new `Quit GG Coder` item that checks with you first if an agent is still working, so you never cut off a job by accident.",
      "`What's new` has its own gift key on the rail, just above Settings, so the latest goodies are always one click away.",
    ],
  },
  {
    version: "0.154.0",
    date: "2026-12-14",
    items: [
      "`GG Home` is now your one-stop launchpad. Its sidebar lists your latest `3` sessions from every mode in the rail's order, Play, Code, Chat, Goals and Motion, so you can jump back into anything without opening each mode. Modes with nothing to continue stay out of the way, and I cleared out the old activity and usage cards so Home stays calm.",
      "Deleting a session is instant now. Hit `Delete` and the dialog closes, the row vanishes, and you land straight on your newest other session in that project, or a fresh one if there isn't any. If a delete ever fails, the row comes right back and tells you why.",
      "The message box holds perfectly still. Answering one of GG's questions no longer bounces your chat up and down, and a long draft keeps its full size when you hop to another mode and come back.",
      "Switching modes looks clean. The logo goes straight from `GG Home` to `GG Play` with no stray names flashing in between, and on Mac every dialog now matches the app's own grey.",
    ],
  },
  {
    version: "0.153.3",
    date: "2026-12-14",
    items: [
      "Zoom in or out all you like. The model picker, `Tools` and every other popup now open right on their button and stay fully on screen at any `Cmd +` or `Cmd -` level, instead of sliding off the edge where you couldn't reach them.",
    ],
  },
  {
    version: "0.153.2",
    date: "2026-12-14",
    items: [
      "GG Coder sounds brand new. I gave every button and session a low, soft click, and when GG finishes a turn you get a warm `stereo` chord that fades out instead of a chirp. Flip `Sound` off in Settings any time.",
      "`Background tasks` keep you properly in the loop. GG catches a quiet task's first output, stops nagging about tasks that already finished, and knows when you stopped one on purpose.",
      "Every chat starts leaner. I trimmed GG's built-in instructions so more room goes to your work, and I stopped false cache warnings on `OpenAI` and custom endpoints.",
    ],
  },
  {
    version: "0.153.1",
    date: "2026-12-13",
    items: [
      "I gave `Yaa` the best spot on your desktop. Look for those red cheeks on the new GG Coder icon and a little wave when you install on `Mac` or `Windows`.",
    ],
  },
  {
    version: "0.153.0",
    date: "2026-12-13",
    items: [
      "I built `GG Home` so you can see what's working, what needs you and how much of your plan is left. Click the GG face to check in without closing your session.",
      "Meet `Yaa`, your guide through first setup. I made permissions and AI sign-in optional so you can pick a projects folder and look around first.",
      "You can scroll back to the very first question, even in a long chat. I kept your planning conversation in place after `Accept plan`, too, so you can reopen it and see why you made each call.",
      "You can now tell the `Play` captain to stop one project's coder. I made sure the others keep working and your queued messages stay put.",
      "I fixed when GG makes a `Proof` on its own. You'll get one for visible changes you request from your paired phone. Everywhere else, just ask when you want one.",
      "Your window recordings can finally sound like your app. On `macOS 15` and newer, I added audio from the window's app and left your microphone out.",
    ],
  },
  {
    version: "0.152.0",
    date: "2026-12-13",
    items: [
      "I rebuilt the sidebar so you can set it up your way. Make your own sections, switch to `One list` across projects, or select a whole batch of sessions to move, pin or archive in one go.",
      "You can tuck the sidebar away and still jump straight into a project. I gave each project a critter on the left. Hover it for recent sessions or hit `New session here` to start fresh.",
      "Your first nine sessions are a shortcut away. Hold `Cmd` or `Ctrl` to see the numbers, then tap `1 to 9` to jump in, even with the sidebar hidden.",
      "I put your `usage rings` right beside the model name. Hover to see how much room is left in your chat and, on `Claude` or `Kimi Code` plans, when your limits reset.",
      "Big chats with lots of code feel snappier. I cut the work GG does when you switch `Code` sessions, so you can get right back to typing.",
    ],
  },
  {
    version: "0.151.0",
    date: "2026-12-12",
    items: [
      "Meet `Double-check`. Flip it on, then hit Enter in an empty message box and GG gets asked whether everything is clear and everything you asked for is really done. One keypress to catch anything it missed.",
      "GG's own switches have a new home: the `Tools` key on the bottom bar. `Autopilot`, `TLDR` and `Double-check` each get a little critter that perks up while its tool is on and rests while it's off, and the message box stays live underneath so you never stop typing.",
      "`Background tasks` are back in their own list, better than before. A key under the message box counts what's running, every task wears its tool's icon and shows how long it has been going, and `Stop all` shuts the lot down in one click. It takes over from the waiting strip, so the space above your message box is clear again.",
      "Signing in with `Claude Code` works on its newest version again. I now open the exact sign-in page it asks for, so one click in your browser and you're in.",
      "Critters head home the moment their work is done and stroll back out when you send a follow-up, so the lane only shows who's really busy.",
    ],
  },
  {
    version: "0.150.0",
    date: "2026-12-12",
    items: [
      "You now steer every queued message. Point at one and hit `Send now` to cut in right away, `Send next` to hold it for its own turn, or `Edit` to pull it back into the box. Total control while GG works.",
      "Meet the `waiting strip`. One tidy line above the message box tells you exactly what's going on: plan progress, running processes, helpers at work and anything that broke. Unfold it to stop processes or jump to the details.",
      "Picking a model feels brand new. The Model panel floats right above the button, your provider logos lead the way, and a smooth `Reasoning` slider sets how hard GG thinks. Switch models mid-chat and a quiet marker shows who wrote what.",
      "Reply to exactly the part you mean. Select any text in the chat and hit `Quote` to drop it into your message, or `Attach` to hand it to GG as a file.",
      "`GPT-6.3 Astra` is here, OpenAI's new flagship, plus a `Check for updates` button in Settings, a sleek blue update bar, and a quick link to grab GG Coder for iPhone.",
    ],
  },
  {
    version: "0.149.0",
    date: "2026-12-12",
    items: [
      "Your code window just got a proper command center. One `side panel` now holds your live app, GG's own browser, the feature map and a brand new `Git` tab, one click apart, all sharing the same width so nothing jumps around.",
      "The new `Git` tab puts your whole repo at your fingertips. See every changed file with its added and removed lines, switch or create branches, browse pull requests and issues, and ship with one big button that always knows the next step.",
      "Meet `TLDR` mode. Flip it on in the More panel and GG answers with just the outcome and a few bullets, in every Code session, so you get what matters and skip the essay.",
      "Sessions working in their own branch now show that branch right on their row, and `F2` renames or `Delete` removes a focused session in a flash.",
    ],
  },
  {
    version: "0.148.3",
    date: "2026-12-11",
    items: [
      "Installing and updating on `Windows` is now lightning quick. I packed thousands of tiny files into just `3`, so antivirus stops freezing your PC mid-install, and old update downloads get swept away automatically so they stop eating your disk.",
      "Updates fight through antivirus now. If a scanner blocks the download, I grab a fresh copy and try again by myself, and if it still won't budge I tell you exactly what to allow instead of a cryptic error.",
      "No more flicker of wrong info. `PR cards` wait for GitHub before showing buttons, so a merged PR never offers `Ship it` again, and the model list and Hugging Face pulls open straight into their real state.",
      "Your phone only buzzes for `Play` runs now, and proof recordings play right on your phone.",
    ],
  },
  {
    version: "0.148.2",
    date: "2026-12-11",
    items: [
      "GG Coder just went on a diet. I cut the heavy speech engine behind `Telegram` voice notes out of the app, so updates download faster and it launches lighter. Type your Telegram messages instead and everything else works exactly as before.",
    ],
  },
  {
    version: "0.148.1",
    date: "2026-12-11",
    items: [
      "Your `Play` crew is easier to read at a glance. Coders now sit neatly tucked under their captain as slim one-line rows with a small critter, just like sessions under a project in `Code`. And a coder never vanishes from the sidebar again while it still has work going or a question for you, even when you approve something late.",
      "Your rail always shows where you are. Open a `Code`, `Chat` or `Motion` session and its key stays lit, just like `Play` does.",
      "Your phone now pings you the moment any run finishes, quick ones included, not just the long ones.",
    ],
  },
  {
    version: "0.148.0",
    date: "2026-12-11",
    items: [
      "Your paired phone now buzzes you the moment GG Coder needs you. Get a nudge when a long run is `done` or when GG has a question, a plan to review or a Play request waiting, then tap straight into that session. Every notification is end-to-end encrypted, so only your phone can read it, and you pick which ones you get and whether they make a sound.",
    ],
  },
  {
    version: "0.147.0",
    date: "2026-12-11",
    items: [
      "GG Coder has a brand new face. The `dot critter` icon is everywhere now: your Dock, the installer, the terminal banner, and a launch splash that gathers out of coral dust, then waits until your sidebar and sessions are fully loaded before it lifts. No more half-drawn screens.",
      "Your sidebar's `Now` section finally keeps up with you. Send a message and that session jumps to the top straight away, no clicking away first. Anything you've worked in stays right there for `2 hours`, newest first, even after you've read it, then quietly heads back to its project.",
    ],
  },
  {
    version: "0.146.0",
    date: "2026-12-10",
    items: [
      "Your captain's updates in `Play` now stay put. A message it wrote to you mid-task used to vanish the second it reached for its next tool. Now every word it says stays right where you read it.",
      "Your `Play` channels are yours to arrange. Drag any channel, or press `Alt+Up` and `Alt+Down`, to put it exactly where you want, and it stays that way in every window. Each one wears its proper `#` name in the sidebar too.",
      "Every critter in Play now has a face of its own. A coder never shows up as a twin of another channel's captain, so you can tell your whole crew apart at a glance.",
      "GG Coder opens lighter and quicker. I trimmed the first load by fetching the `Brain` panel and plan review only when you actually open them.",
    ],
  },
  {
    version: "0.145.2",
    date: "2026-12-10",
    items: [
      "Your desktop and your `Phone` finally talk in perfect sync. Replies no longer stutter into doubled, jumbled words when you hop away from a chat your phone has open and come back, and anything you send from your phone now pops up on the desktop the instant you hit send. No more switching away and back just to see your own message.",
    ],
  },
  {
    version: "0.145.1",
    date: "2026-12-10",
    items: [
      "Typing is calm again. The critters in your sidebars used to twitch and snap back to their first pose with every key you pressed. Now they keep their own easy rhythm while you write, so the sidebar stays still and lets you focus.",
    ],
  },
  {
    version: "0.145.0",
    date: "2026-12-10",
    items: [
      "Your Play captains now remember. Tell one your rules, your preferences or that you're in Sydney and it keeps them, sharing facts about you with every captain so you only say them once. It also logs every job its coders ran, so it checks what was done before redoing anything. Open the new `Space` pane and peek at the `Memory` tab to see exactly what it knows, and bin anything it got wrong.",
      "You decide how often coders stop to ask. Every risky step now offers `This job`, which says yes to every push (or merge, or install) until the job is done, and the `Approvals` tab in `Space` has a switch for each kind, so a channel can just push without bugging you at all.",
      "Running two GG Coders on one computer no longer kicks your phone off. Both now share the same paired phones, so your `Phone` remote stays connected whichever one is in charge.",
    ],
  },
  {
    version: "0.144.0",
    date: "2026-12-09",
    items: [
      "Play just came alive. Your captain and coders now act out their work right under the chat: the critter reads, types, spins while a command runs, buds off a little helper when it hands out a job and celebrates `Done` when it lands. The line spells out exactly what it's up to, like `Running pnpm test`, and all the tool chatter stays out of your channel, so you only see the replies and questions that matter.",
      "The Play sidebar tells you who's busy at a glance. The captain reads `Leading 2 coders`, `Thinking` or `Idle` the instant it changes, running rows get a turning ring and a moving shine, and a coder never wears a colour close to its captain's, so you always know who's who.",
      "Gmail's MCP server now just works. I taught GG to carry a client secret and a custom scope for MCP sign-in, and the secret never touches your disk.",
      "OpenAI models stopped tripping over MCP tools with mixed-type arguments. Tools like REA now run smoothly with `GPT` models instead of erroring out.",
    ],
  },
  {
    version: "0.143.0",
    date: "2026-12-09",
    items: [
      "Your phone is now a GG remote. Open Settings and hit `Phone`, click `Show code` and scan the QR code with GG Coder on your phone, and you're driving your sessions from the couch. Everything travels end to end encrypted, and your paired phones line up newest first with a clear `Connected` or `Not connected` tag, so you know exactly which old ones to unpair.",
      "Project instructions now live in `CLAUDE.md` by default. `/init` and Initialize Git write there, and if your project already has an `AGENTS.md`, GG happily keeps using it.",
    ],
  },
  {
    version: "0.142.0",
    date: "2026-12-09",
    items: [
      "GG now shows its work instead of just saying done. When it changes something you can see, it records a `Proof`: screenshots, a captioned recording and a clear pass or fail verdict in one card right in the chat. Away from your desk? It lands on Telegram, and one tick tacks it onto your pull request.",
      "Watch GG drive in real time. Its browser, a phone simulator or any desktop window streams live into the preview, and one click on `Take over` puts you in the driver's seat until you hand it back.",
      "Adding MCP servers got painless. Paste a command, a docs snippet, an install link or a URL and it just works, or hit `Import all` to pull in every server you already set up in Claude Desktop, Cursor, VS Code and friends.",
      "Meet `/knowledge`. GG writes down how your project builds things, so every later session follows your patterns instead of guessing, and a new Checklist row keeps it fresh. Want it quiet in one project? Hit `Turn off` and GG ignores the notes while they stay safe on disk.",
    ],
  },
  {
    version: "0.141.1",
    date: "2026-12-08",
    items: [
      "Long runs read cleaner now. Only the newest tool block stays open while GG works, older ones fold away on their own, and the `Worked for` line sits right under the final reply with every tool the turn used.",
      "`Play` channels now light up in the rail when they finish while you're looking elsewhere, so you never miss a captain wrapping up a job.",
      "Plain Code chats now get the full rich treatment too: tables, diagrams, `charts` and math whenever they beat a wall of text. And html previews finally show their real styling instead of bare unstyled pages.",
    ],
  },
  {
    version: "0.141.0",
    date: "2026-12-08",
    items: [
      "Meet `Play`, a whole new way to work, first on the rail. Start a channel, add your projects, and talk to its captain, a little dot-matrix critter with a name of its own. It never touches your code: it hands each job to a fresh `coder` in that project, reads every answer, and decides what happens next, and every reply links straight to the work. It keeps an eye on your CI and pull requests too, and anything risky like a `push`, a merge or a new package always stops for your one-click `Approve`, whatever the job said. Ask for a page and it previews right in the chat, safely sandboxed.",
      "Replies got a serious glow-up. Ask about numbers and GG draws a real `chart` right in the chat, math lands as clean typeset formulas, and every code block now shows line numbers, wraps long lines on request and copies in one click.",
      "Type `$` in the message box to pick any skill by name. It drops in as a chip right next to your files, and GG puts it to work the moment you hit send.",
      "GG's questions now pop up right at the top of the message box with every option ready, so answering takes one click or one number key.",
      "A fresh coat of paint everywhere: crisp new icons, a proper icon for every `file type`, and tool calls that tuck into tidy blocks with a one-line summary, so even long runs stay easy to follow.",
    ],
  },
  {
    version: "0.140.0",
    date: "2026-12-07",
    items: [
      "Ask GG to diagram something and it now draws it right in the chat. Flowcharts and `sequence diagrams` land as crisp ASCII art that sweeps in from dust, spreads across the full panel so wide ones fit, and lights up whatever box you hover. Need the code behind it? `source` and `copy` sit right underneath.",
    ],
  },
  {
    version: "0.139.2",
    date: "2026-12-06",
    items: [
      "Switching sessions and modes is rock solid now. I stopped the whole screen from jumping around when you hop between chats. Your `Readouts` rail and status line stay put, the `Version` label is there from the first frame, and each mode's list is already waiting in the sidebar, so `Code`, `Chat` and `Motion` just snap into place. Panels stay open and responsive while the next session loads.",
    ],
  },
  {
    version: "0.139.1",
    date: "2026-12-06",
    items: [
      "Your sidebar loads way faster and stays tidy. I taught GG to skip the hundreds of throwaway temp and test folders it used to dig through and to remember what it already read, so your projects pop right in. Projects you haven't touched in `30 days` step aside unless you pin them, and opening a session no longer bumps it out of place or relabels it `now` before it actually does anything.",
      "Switching projects is calm now. Your chat simply fades in right where it lands instead of flashing a placeholder, and the `Ship` button and project health badge hold steady while you hop around instead of blinking out and back.",
      "New tools show up without a restart. Hand-edit your `mcp.json` or add a fresh skill, and every open session picks it up on the very next message, in Code, Chat and Motion alike. Closing a window also shuts down any tool server that was still starting up, so nothing lingers in the background.",
      "Long chats hold together better. After GG compacts a conversation, reopening it picks up the same live session instead of splitting your history in two, and the last reply you saw stays right there. `Live Preview` also catches files dropped into brand new folders the moment they land.",
    ],
  },
  {
    version: "0.139.0",
    date: "2026-12-06",
    items: [
      "Sessions open in a blink. I start reading a chat the moment your pointer lands on it, so a click puts it on screen in about `40 ms`, already sitting at the right spot with zero jumping. Launching got the same treatment: your last chat is back in about `half a second`, twice as fast as before.",
      "Replies now stream in butter smooth. I hunted down a hidden hitch that froze the whole window every time a reply started or finished, and it got worse the longer your chat grew. Now it's `0` dropped frames, and scrolling up to read while GG is still writing holds perfectly still.",
      "The sidebar is calm and steady. Rows glide when they move and fade out when they leave, switching modes fades the list in instead of snapping, every working spinner turns in step, and nothing redraws while you're just sitting there.",
      "Started a new session and wandered off before typing? It now stays at the top of its project with your draft right where you left it, and you can `Close` it from the right-click menu whenever you're done.",
      "GG Coder has a new eye for design. The `ui-design` skill checks color, contrast and the tired look-alike styles AI apps keep shipping, so the interfaces it builds for you look crafted, not generated.",
    ],
  },
  {
    version: "0.138.0",
    date: "2026-12-05",
    items: [
      "Your sidebar finally keeps up with you. A new `Now` section gathers everything live across every project: what needs you, what's working, and what finished while you were away. Every session shows its status in plain words on a second line, projects show just their last two days, and sleepy ones tuck themselves into `Quiet`. Sessions glide into place as they change, and the one you're in never jumps out from under you.",
      "Hopping between sessions is instant now. I keep your last `5` chats ready, so switching back shows them immediately, and the loading placeholder only appears when something is genuinely slow.",
      "The mode buttons on the rail take you straight back to the session you were last in, and a little dot tells you when something finished there while you weren't looking.",
      "Starting fresh takes one step: hit `New` beside Projects, give it a name, and I create the folder and open a session in it.",
    ],
  },
  {
    version: "0.137.0",
    date: "2026-12-05",
    items: [
      "No more losing work to a stray `⌘Q`. On a Mac you now hold it for `1.5 seconds` while GG forms out of coral dust and a bar fills up. Let go early and everything stays open, and if agents are still working I tell you how many before you commit.",
      "Closing things is safe and forgiving now. If an agent is still working, I ask before a window closes or the app quits and show you exactly what would stop. On a Mac, `⌘W` on your last window just tucks it away, and `⌘⇧T` brings back the window you just closed, right at its session.",
      "The launch screen now wears the same soft grey as the rest of the app, so opening GG Coder flows straight in with no darker flash.",
    ],
  },
  {
    version: "0.136.2",
    date: "2026-12-05",
    items: [
      "Opening a session now feels buttery. Your chat lands once, already sitting at your newest message, with no little hop or slide after it appears. Quick switches skip the placeholder entirely, and the last reply's time stays crisp above the message box instead of hiding under the frost.",
    ],
  },
  {
    version: "0.136.1",
    date: "2026-12-04",
    items: [
      "Your send key finally has a pulse. The pixel arrow fills up as you type, shoots out of the key with a coral trail the moment you hit send, and folds into the `Stop` square while I work. `Enhance` got the same treatment: it decodes into view, scrambles its letters when you hover, and shimmers while it rewrites your prompt.",
      "The sidebar got a cleaner top. The `GG Coder` name now sits right beside the sidebar toggle in every layout, and session search is always open as a quiet `Search` field lined up with the `+`, so finding an old chat is just a click and a few letters.",
    ],
  },
  {
    version: "0.136.0",
    date: "2026-12-04",
    items: [
      "The whole app got a pixel makeover. Every icon, from the rail to the composer, menus and toasts, is now drawn in crisp square pixels to match the ASCII look, and the sidebar's title is set in `pixel` letters with a coral shimmer running through it.",
      "Starting fresh is one click from anywhere. A `+` now sits at the top of the left rail and turns into `New chat`, `New goal` or `New video` to match the mode you are in, which hands the sidebar back to your actual sessions.",
      "Hover hints finally look the part. Your plan usage, branch, model and level now show a bold headline over a softer detail line instead of one cramped sentence, and the usage ring became a little `░▓` meter with the exact percent right on it.",
    ],
  },
  {
    version: "0.135.0",
    date: "2026-12-04",
    items: [
      "Committing is one click again. The `Commit` key now drops a small menu: `Review & commit` hands it to GG to run your checks, review the changes and push, or you can commit and push straight away. Leave the message blank and I write it for you after you press, so there is no more waiting on a dialog.",
      "GG Coder is lighter on your machine. Commands left running after a crash or a force quit are now cleaned up for you, a closed side panel stops animating in the background, and every sub-agent starts faster on about `40%` less memory.",
      "Switching back to a session picks up exactly where it stood: run time, tokens, the current step and plan progress all come back. A run you stopped now says how, like `You stopped this run with Esc`.",
      "Text fields across the app got the message box's calm look: a soft dark well with no outline, and a quiet ring only when you click in.",
    ],
  },
  {
    version: "0.134.0",
    date: "2026-12-04",
    items: [
      "Opening a saved session is now about twice as fast, and the row lights up the instant you click it. With the `Feature map` open, hopping between Code sessions went from nearly half a second to about `70 ms`, and long conversations show their newest messages first so you are reading right away.",
      "Every mode now drops you straight into work. `Chat` and `Motion` open a fresh session the moment you click, `Code` greets you with your recent projects, and `Goal` opens a clean setup page. Stopped runs now show a clear cross in the sidebar too.",
      "Your screenshots stay put. I fixed a sneaky bug that could turn images in older conversations into broken pictures after you came back and kept chatting.",
      "If an update ever fails to install, I now tell you straight away with `Retry` and a direct `Download` link, instead of quietly restarting on the old version.",
      "GG Coder now opens with a little flourish: `GG` condenses out of coral dust while everything loads, then melts away into your workspace.",
    ],
  },
  {
    version: "0.133.0",
    date: "2026-12-03",
    items: [
      "Your chats now know what time it is. A quiet marker shows when a conversation `Started`, and when you come back hours later it tells you, like `3 hours later`. Hover or tab onto any message to see exactly when it was sent.",
      "`Fix all` is smarter and more honest. Anything that needs your eye now sits right inside the Fixes box under `needs a look`, one tidy row each with its reason in a line or two. I also stopped chasing false alarms: tests named after a file count, config files are left alone, and side projects with their own setup get their own checks.",
      "Cleaning up is safe now. Old conversations and stale uploads go to a `7-day` trash instead of vanishing, so anything tidied away by mistake can still come back.",
      "Sessions running in a GG worktree now show up under their project in the sidebar, right where you expect them.",
    ],
  },
  {
    version: "0.132.0",
    date: "2026-12-03",
    items: [
      "The `Live preview` now keeps itself up to date. Every time a file changes, the page updates on its own, usually in under a second, keeping your scroll spot. No more asking me to refresh. If the page breaks, you see why right in the pane, and I hear about it too while I am working.",
      "Phone apps now run right inside the preview. Your `iOS Simulator` or Android emulator screen shows up in the pane, and Flutter apps hot reload the moment I save. Native desktop apps rebuild by themselves after each change, and command-line apps rerun with their colourful output on show.",
      "Plain websites with no dev server just work. I serve your project's real folders straight into the preview, with no extra server and no copied files.",
      "`Fix all` is friendlier to start. Hide the dialog while it sets up and keep working, and when a check fails, its output tucks neatly behind `Show output`.",
    ],
  },
  {
    version: "0.131.1",
    date: "2026-12-03",
    items: [
      "`Fix all` is now rock solid when you pause and pick it back up. A resumed run always wraps up cleanly as finished, instead of sometimes claiming it was `interrupted`, especially on Windows.",
    ],
  },
  {
    version: "0.131.0",
    date: "2026-12-03",
    items: [
      "Meet `Fix all`. One click on the Feature map and I work through every fixable finding by myself, running your project's own checks after each fix and committing only what passes. It all happens on a fresh branch in its own folder, so your project and branch stay exactly as they are and you keep coding the whole time. Follow along from the `Fixes` badge, pause or stop whenever you like, and hop into the live run with `Open`.",
      "Your subscription usage now lives in a tidy ring in the icon rail, always one glance away.",
      "Switching sessions no longer wipes the activity bar. The timer, tokens and current step pick up right where they were when you come back.",
      "Picking an element on a page now just tucks the preview away instead of closing it, so it is right there when you are done.",
    ],
  },
  {
    version: "0.130.1",
    date: "2026-12-02",
    items: [
      "No more runaway wrap-ups. If a helper agent never finishes, I now stop after a couple of reminders and tell you exactly what is still pending, instead of repeating `no further changes` and quietly burning your tokens.",
    ],
  },
  {
    version: "0.130.0",
    date: "2026-12-02",
    items: [
      "Meet the `Feature map`. Hit `Map` in the title bar and I draw your whole project as a live map of its features, each box telling you in plain words what needs fixing: files that grew too big, functions that got too tangled, code with no tests, copy-paste and more. Click a box and one button sends me the exact fix, then watch the box glow while I work and clear itself the moment it is solved.",
      "Notifications now tell you how things really ended. Background sessions ping you when they finish or fail, a run that still `needs a check` says so, and if you stopped it yourself I stay quiet.",
      "The title bar and side panels feel smoother. Your `Commit` key no longer blinks when you open a panel, panels fade away cleanly instead of sliding off, long session titles keep their distance from your keys, and the big welcome banner shrinks gracefully to fit.",
    ],
  },
  {
    version: "0.129.0",
    date: "2026-12-01",
    items: [
      "Your session history is finally easy to dig through. The sidebar keeps each project tidy with `Show more` and `Show fewer` to page back in time, a new `All sessions` menu item opens the full list, and the project picker's new `Search sessions` box finds any chat you ever had by title. Rows now glide smoothly into place instead of jumping around.",
      "Sessions that need you are impossible to miss now. A background session waiting on you raises a `Needs you` alert that sticks until you open it, and finished chats you have not read yet get a green tick.",
      "Plan review is friendlier. It now covers just the chat panel so your sidebar stays in reach, and once you hit `Accept` your conversation keeps its title and carries straight on into the build.",
    ],
  },
  {
    version: "0.128.0",
    date: "2026-12-01",
    items: [
      "Every pull request now gets its own card right in your chat. Whether I open it, a helper does, or you use the `Commit` key's open PR, you get the title and branch with `Ship it` and `Request changes` buttons. It keeps itself in sync with GitHub, folds into a tidy `Shipped` line once it merges, and if a merge does not land it says so and keeps its buttons.",
      "GG Coder now taps you on the shoulder. While you are in another app, a desktop `notification` tells you when a session needs you, hits an error or finishes a long run, and a few at once share one ping. Not your thing? Flip it off in `Settings`.",
      "Your live sessions now sit right in the tray menu. See what is `Running` and what `Needs you`, click one to jump straight to it, and on macOS the live count sits next to the icon.",
      "Local models like `Qwen` that write their tool calls as text now actually run them. No more raw XML in your chat, just the work getting done.",
      "The chat got a sharper, calmer look. Ken's suggested prompts, error notices and the show more links now share one clean style, with buttons that finally all match.",
    ],
  },
  {
    version: "0.127.0",
    date: "2026-12-01",
    items: [
      "Ship in one click from the top of the window. The `Commit` key is now a smart button that reads your repo and offers exactly the next step for the branch you are on, `Commit & push to main`, `Commit & push to feature, open PR`, `Push` or `Pull`, then shows a confirm with an AI-written commit message you can edit. On your main branch, `Open a PR instead` moves the work to a fresh branch. Your hooks always run, nothing is ever force-pushed, and if git says no you see its exact words with an `Ask GG to fix` button.",
      "Your `Pinned` list is finally yours to arrange. I made pinned chats, goals and projects draggable: pick one up, watch the others slide aside, and drop it right where you want it. Prefer the keyboard? `Alt+Up` and `Alt+Down` move it too, and the order sticks.",
    ],
  },
  {
    version: "0.126.0",
    date: "2026-12-01",
    items: [
      "Switch tabs as much as you like, nothing gets lost. A plan waiting for your review, an open question, your unsent attachments and your `!` command output all wait right where you left them, and when you hit `Accept` the plan starts building in that exact chat, every time.",
      "Plan reviews now come with a crew. A little ASCII team celebrates your decision in a warm new `Heat` coral, then politely gets out of the way. It respects reduced motion and your Effects setting.",
      "`Live` preview got a lot smarter. It recognises desktop apps built with `Tauri` or `Electrobun` instead of treating them like web pages, the start button adapts to your stack, thumbnails show your real pages instead of white boxes, and a new `Disconnect` key closes it cleanly.",
      "A calmer workspace. The update bar is gone from under your chat box and lives in the sidebar, which now offers `Retry` if an install ever fails. Image cards stop stretching to match their neighbours, and a busy session no longer flashes a checkmark when you switch back to it.",
    ],
  },
  {
    version: "0.125.0",
    date: "2026-12-01",
    items: [
      "Watch your app come to life right inside GG Coder. Hit `Live` next to Commit and your running site opens beside the chat, with every page as a live thumbnail underneath. As GG saves, the page updates on the spot and its thumbnail lights up as `Updated`. Flip between desktop, tablet and phone widths, zoom with a pinch, or start the dev server with one click.",
      "Point at it, change it. Click the `pointer` key, tap any element on your page and it lands in your message box as a neat chip, ready for you to say what to change. Picking stays on, so you can keep pointing until you are done.",
      "Small windows feel just as good as big ones. The sidebar now glides out from the icon rail and the rail stays exactly where it is, attachment chips settle in without a hitch, and if something ever does break you get a calm `Reload` screen instead of a blank window.",
    ],
  },
  {
    version: "0.124.0",
    date: "2026-11-30",
    items: [
      "Never miss a finished task again. Sessions that wrap up while you are busy elsewhere now light up as `Unread` in the sidebar, in every window, and stay bright until you open them.",
      "Switch away from a session that is running your app and it keeps going. Your `dev server` stays up in the background, waiting quietly until you come back.",
      "Updates are one click from anywhere. A green `Update ready` key now sits at the bottom of the sidebar and fills a slick ASCII progress bar while it installs.",
      "Smoother getting around. Pressing `Settings` again takes you right back to where you were, and switching sessions no longer flashes a stale checkmark.",
    ],
  },
  {
    version: "0.123.1",
    date: "2026-11-30",
    items: [
      "Every session now keeps its own half-written message. Hop to another chat and back and your draft is right where you left it, never leaking into the wrong session, and it even survives a restart.",
      "The `Live preview` chat now wears the full `Studio` look, with a live status light that tells you at a glance when it is working or done.",
      "Lots of polish across the board. The `Checklist` loads every time you open it, quitting with `Cmd+Q` on Mac now shuts down cleanly, and throwaway temp folders no longer clutter your project list.",
      "GG Coder now tidies up after itself, quietly clearing out old transcripts and sub-agent history you will never open again so your disk stays lean.",
    ],
  },
  {
    version: "0.123.0",
    date: "2026-11-30",
    items: [
      "Say hello to the brand new `Studio`. I rebuilt GG Coder around a session sidebar that shows every project, chat, goal and video at a glance, with live marks telling you what is working, what needs you and what is done. Pin your favourites, rename sessions, archive the clutter, and hide the whole thing with `Cmd/Ctrl+B` when you want room to think.",
      "Jump between sessions without stopping anything. Click another session and the one you left keeps working in the `background`, its ring still turning, ready to pick back up right where it is. Deleted sessions go to a safe trash folder, so nothing is ever truly gone by accident.",
      "Home got a gorgeous new look: a turning ASCII crystal over a dissolving title, your project critters pacing below it, and smart cards that pick up right where you left off. Even the installer wears the new style now.",
      "Editors that talk to GG Coder over `ACP` can now list your project's tasks and run one with a single click, each in a fresh, focused context.",
    ],
  },
  {
    version: "0.122.0",
    date: "2026-11-28",
    items: [
      "The `Live preview` chat is now a proper little window tucked into the bottom-right corner of your app. It wears the same title bar, project colour and glow as GG Coder itself, your page scrolls and clicks freely around it, and if you minimise it, it stays minimised through every refresh.",
      "Show me instead of telling me. Paste a screenshot, drop in a file or hit the paperclip right inside the `Live preview` chat, and your images show up as thumbnails in the conversation, exactly like in the app.",
      "Open your app in as many browser tabs as you like. Every tab now gets its own `Live preview` chat, so a fix you are making on one page never spills into another.",
    ],
  },
  {
    version: "0.121.2",
    date: "2026-11-27",
    items: [
      "Your `Security audit` just got a serious upgrade. I now hunt the bugs that actually cost small teams money: unsigned webhooks, coupons and credits spent twice, private pages a CDN can cache for strangers, and sign-ins that hijack accounts by email. Anything I cannot prove from your code alone goes on a separate `needs validation` list with the exact check to run, so your report stays real findings only.",
      "Running me on your `Claude` sign-in? You now watch files take shape live as I write them, just like on every other model.",
    ],
  },
  {
    version: "0.121.1",
    date: "2026-11-27",
    items: [
      'I finally learned when to just talk. While you are asking questions or thinking out loud, I answer and let you lead: no surprise `question cards`, no "want me to...?" nudges and no jumping into `plan mode` before you are ready. You decide when it is time to build.',
    ],
  },
  {
    version: "0.121.0",
    date: "2026-11-24",
    items: [
      "Every window can now live on its own branch. Open the `Branches` tab in the Git panel and pick one: if another window shares the folder, I give this window its own worktree with your `.env` files copied over, so nobody steps on anyone. Home lists your worktrees, and I always ask before removing one that would lose work.",
      "Long sessions just got cheaper. When you steer me `mid-run`, I keep going instead of re-sending the whole conversation, and I stopped warming up history that was about to be trimmed anyway. Less waste on every big chat.",
      "I moved GG onto `Node 24` and upgraded my PDF reader, so documents full of images and Asian-language text come through cleaner, and TypeScript checks now run on the newest language server.",
      "No more endless spinners. If the engine ever gets stuck, the app lets go after `5 minutes` instead of waiting forever, and Settings opens snappier because the `About` page only loads when you visit it.",
      "After a long chat gets compacted, I still remember the calls you made when I asked you questions, and I never mistake `Autopilot` answers for your own.",
    ],
  },
  {
    version: "0.120.0",
    date: "2026-11-23",
    items: [
      "`GLM-5.4` just landed and it is now your default GLM. Connect a `GLM Coding Plan` key and it runs on your plan, writing about half again as fast as 5.3 and reading your screenshots by itself. Pay-per-token Z.AI keys still work too, and the picker greys out whichever model your key can't run, so nothing fails by surprise.",
      "GLM sessions start lighter. On GLM-5.4 and 5.3-Flash I skip the extra Z.AI helper servers entirely and use my own web search and fetch tools, so there is less to launch and less clutter for the model.",
      "GLM-5.3 keeps working after Z.AI changed it under the hood. It now only takes `low`, `high` or `max` thinking, so I offer exactly those and quietly fix any older setting instead of letting it error.",
      "The browser tool fixes itself after updates. If its Chromium build goes missing, I download the right one the first time you need it instead of failing.",
    ],
  },
  {
    version: "0.119.0",
    date: "2026-11-22",
    items: [
      "Your chat input is calm again. I removed the `cache may have expired` strip that kept nagging you after every restart and model switch. Compacting early never actually saved you anything there, so I now quietly trim old tool output on my own and leave your input alone.",
      "Skills from your other coding agents now just work. I read the shared `.agents/skills` folders that Codex, Amp and friends use, and a skill marked manual-only stays put until you ask for it by name. Your own `.gg/skills` still win if two share a name.",
      "My built-in safety skills got a fresh brain for December. They know the newest privacy and AI rules landing in the next few weeks, the new `OWASP 2026` AI security list and `Postgres 19`, so the guardrails I build into your app match today, not last month.",
    ],
  },
  {
    version: "0.118.0",
    date: "2026-11-21",
    items: [
      '`Continue with ChatGPT` now works with every ChatGPT account and workspace you have. Pick `Use a different account or workspace` and I set GG Coder up for it, instead of hitting the old "only available to members of its workspace" wall.',
      "The activity bar got a glow-up. Every step now has its own pixel glyph, from thinking to editing to running checks, and your token count is exact and rolls up live, like `25,734 tok`. The timer and token boxes never jump around, and a tick only shows when checks actually passed.",
      "Speed-up jobs finish way sooner. When you ask me to make slow code fast, I now prove the new version matches on thousands of small inputs instead of re-running your slow original for minutes. My speed-up benchmark task usually took `150s` and now mostly wraps in under a minute.",
      "`MiMo UltraSpeed` now runs on your Xiaomi Token Plan. Pro and Max plans use it at `10x` credits, and API Credits still work as a fallback.",
      "Light mode now wears `Racing Red` to match dark mode, with deeper red text that stays easy to read on every surface.",
      "Linux updates on Fedora and other `.rpm` installs just work again. I install them myself now, so newer RPM versions stop refusing the update.",
    ],
  },
  {
    version: "0.117.1",
    date: "2026-11-20",
    items: [
      "The helpers GG Coder sends off now think as hard as you set it to. They used to drop to the `lowest` thinking level whatever you picked, so research, reviews and side tasks now get the same brainpower as your main chat.",
      "`/commit` reviews are the real deal now. The reviewer reads every line of your changes and has to list each file it checked before it can call things clear. I put it through a change that used to sail through in `6 seconds`, and it caught a real bug.",
      "Ask me a question and you get the full answer first. If I need to ask you something back, it comes after the answer, so you always have what you need to pick.",
    ],
  },
  {
    version: "0.117.0",
    date: "2026-11-19",
    items: [
      "GG Coder now tests your app in a real `browser`. It opens your dev server, clicks through, fills in forms, checks the results and grabs screenshots in a single go, and any console errors or failed requests get flagged automatically. I tuned it so a whole flow takes about `half the turns` it used to, so you get a checked, working UI back faster.",
    ],
  },
  {
    version: "0.116.0",
    date: "2026-11-18",
    items: [
      "Google's Gemini 4 family is here. `Gemini 4 Hydrogen` is the fast everyday one (free tier too), `Gemini 4 Argon` and `Gemini 4 Carbon` bring the heavy reasoning, and all three read a `1M` token window with images and video. `Gemini 3.6 Flash` joins them as the new Flash, so add your Gemini key and pick one.",
    ],
  },
  {
    version: "0.115.0",
    date: "2026-11-18",
    items: [
      "OpenAI's newest brains just landed. `GPT-6.2 Astra` is their most capable model yet, now cheaper to run, and `GPT-6.2 Sol` is your new OpenAI default for everyday coding. Both come with Fast mode and the full reasoning dial up to `ultra`, so just pick them and go.",
      "Hit a ChatGPT usage wall that made no sense? I fixed that. ChatGPT lets you cap how much GG Coder can use, and when that cap stops you I now say so plainly and give you a `Manage usage` button that takes you straight to the switch. One click and you're coding again.",
    ],
  },
  {
    version: "0.114.0",
    date: "2026-11-17",
    items: [
      "Meet `Live Preview`. Open it from the `More` panel and your running web app pops up in your browser with GG's chat right on the page. Right-click any button, card or heading and ask GG to change it. No dev server running yet? I start it for you in one click.",
      "Typing feels calmer. I fixed the tiny jump when you cleared your message, so the box stays perfectly still when you delete everything.",
    ],
  },
  {
    version: "0.113.1",
    date: "2026-11-15",
    items: [
      "Running models on `llama.cpp` now just works with images. I check whether your model can see before sending a screenshot or picture, so vision models get them and text-only ones never choke on them.",
    ],
  },
  {
    version: "0.113.0",
    date: "2026-11-15",
    items: [
      "`Autopilot` now handles its own questions. When GG Coder stops to ask you something, Ken answers it for you and you see exactly what he picked. Anything that really needs you, he leaves on the card with a one-line reason, so you never come back to a run that's stuck waiting.",
      "`/init` now writes a lean, sharp project file. I cut it down to just the traps your agent would actually fall into, so every chat carries less baggage and stays focused on your task.",
      "The `Checklist` git and CI checks now walk you through fixing branch protection and hardening your workflows right in the chat, and the slash command trophy unlocks after `3` commands instead of 5.",
    ],
  },
  {
    version: "0.112.1",
    date: "2026-11-14",
    items: [
      "No more surprise `Sign in with Claude` nags. If the Claude Code engine ever goes missing, I quietly fetch it again and keep you working, and GG Coder now plays nicely with your other apps that share it, so they stop knocking each other's copy out.",
    ],
  },
  {
    version: "0.112.0",
    date: "2026-11-14",
    items: [
      "Your critters now put on a real show. They drop in by `parachute`, hatch out of eggs and tumble from a flying saucer, and when a mean monster stomps in, `Ken` himself turns up to knock it flat while the whole crowd cheers.",
      "Hover any critter and a little `name tag` pops up with who it is and exactly what it's working on right now. Click one and the tag stays up for a moment, in your chat and on the farm.",
      "Four new faces joined the gang: a penguin, a bunny, a capybara and an alien. That makes `19` critters, and your Home screen now rotates a fresh crew of `9`, so it never looks the same twice.",
      "The `Goals` farm has visitors. A saucer swoops in to pinch a daikon, a monster rattles the gate, and little Ken powers up to send it packing. Your workers can now arrive by saucer and float home on a `lantern`.",
      "The `Prompt Enhancer` keeps its highlights when you tweak the draft. Fix one word and every other corrected term stays lit, tooltip and all, right through to the message you send.",
    ],
  },
  {
    version: "0.111.2",
    date: "2026-11-13",
    items: [
      "Your chat now stays perfectly still when you send a message while I'm working. No more jumping up and snapping back. The `queued` label floats calmly above your message and fades away the moment I pick it up, and every queued message gets its own `x` right there in the chat, so cancelling the exact one you want takes a single click.",
    ],
  },
  {
    version: "0.111.1",
    date: "2026-11-13",
    items: [
      "I tightened up the engine under the hood. When you add a tool server, every open window now picks it up in a steady, predictable order, and the `web_fetch` engine got a new safety hook that checks every redirect before following it. Same GG Coder, just more solid.",
    ],
  },
  {
    version: "0.111.0",
    date: "2026-11-13",
    items: [
      "Adding tools from Claude Code is now pure copy and paste. Put a `!` in front of any `claude mcp add` line, send it, and GG Coder sets the server up for itself. It loads straight into every open window, no restart needed.",
      "`Add folder` and `Remove folder` now live right in the More panel, in both Code and Chat. Point GG Coder at a second folder, like your docs or another repo, and drop it again with one click.",
      "GG Coder now knows its own app inside out. Ask it how anything works, from `Autopilot` to your settings, and you get a straight answer in Code or Chat.",
      "When GG Coder asks you to pick, it now gives you the answer first. A line or two of real context, then the choices, so you always know what you're clicking.",
    ],
  },
  {
    version: "0.110.3",
    date: "2026-11-13",
    items: [
      "Typing in the composer feels smoother than ever. When you delete back down to `one line`, the box now glides down in a single smooth motion instead of jumping for a split second. Pure butter.",
      "Your download just went on a diet. GG Coder was quietly carrying about `180 MB` of AI engine files built for other kinds of computers. I now keep only the ones your machine actually runs, so installs are leaner and Apple silicon Macs see a true native app.",
    ],
  },
  {
    version: "0.110.2",
    date: "2026-11-12",
    items: [
      "`Continue with ChatGPT` now signs you in on the first go. If OpenAI turns down the very first sign-in code, I quietly retry once the way OpenAI recommends, so you land straight in your chat instead of on an `invalid_grant` error. Cancelling now frees things up instantly, so you can try again right away.",
      "I gave GG Coder a deep spring clean. Nearly `3,000` lines of old code and two unused libraries are gone, so the app you download is leaner and there's less that can ever go wrong.",
    ],
  },
  {
    version: "0.110.1",
    date: "2026-11-11",
    items: [
      "Dark mode has a brand new look, and I call it `Obsidian`. Deep near-black surfaces with a soft sheen, cool `Ice Grey` text, and a bold `Racing Red` accent on the buttons that matter. Light mode stays exactly as you know it.",
      "Running all your `Tasks` in one go is now rock solid. A message you send between two tasks waits its turn and runs right after the last one, instead of crashing into the next task, and a new session can no longer cut in halfway.",
    ],
  },
  {
    version: "0.110.0",
    date: "2026-11-11",
    items: [
      "Your `OpenCode Go` subscription now plugs straight into GG Coder. Paste your OpenCode API key under AI Providers and pick from models like `Kimi K3` and `GLM-5.3`, with the model list keeping itself fresh. Pay-as-you-go OpenCode credits work the same way. This one is brand new, so tell me if a model misbehaves.",
    ],
  },
  {
    version: "0.109.1",
    date: "2026-11-11",
    items: [
      "The chat now moves like one smooth sheet. When the message box grows, a `Deck` panel opens, or you answer a question, your messages glide to their new spot instead of jumping there in a single frame. I also fixed a sneaky bug that could nudge a pinned chat up by `330px` and stop it following the reply.",
      "Chats on your `Claude` subscription pick up where you left off far more reliably. If an old conversation's saved state has gone missing, I now rebuild it from your own history instead of failing, the tools that chat was using come back with it, and long summaries no longer get cut off mid-stream.",
      "Long sessions waste fewer tokens. I made the cleanup of old tool output much pickier about when it runs, so your cache stays warm for longer and you spend less re-reading the same conversation.",
    ],
  },
  {
    version: "0.109.0",
    date: "2026-11-10",
    items: [
      "`Claude Fable 5.2` is here, and it is cheaper and faster to pick up. I added it with a full `1M` context window, and there is a `Fable 5.2 Fast` option when you want answers up to `2.5x` quicker. It replaces Fable 5.1 in the picker, and `xhigh` thinking now works on it.",
      "Updates can no longer fail in silence. If an install does not go through, I now show an `Update failed` bar with `Retry` and a one-click manual download, so you are never left staring at nothing.",
    ],
  },
  {
    version: "0.108.2",
    date: "2026-11-09",
    items: [
      "Marathon chats on your `Claude subscription` now stay lean. I taught GG Coder to tidy up long conversations at `400k` tokens, just like every other model, so your sessions stay fast and focused instead of ballooning until they are nearly full.",
    ],
  },
  {
    version: "0.108.1",
    date: "2026-11-09",
    items: [
      "Skip a question card and just reply with a `screenshot`, and Claude reads it all in one go. No more stray `Awaiting the user's next message` lines sneaking into your chat before the real answer.",
    ],
  },
  {
    version: "0.108.0",
    date: "2026-11-09",
    items: [
      "Every mode now has its own skills. Drop one into `GG Chat` and all three chat agents can use it, drop one into `GG Motion` for your videos, and your coding skills stay in code. Just ask for a new skill: the agent knows exactly where it goes, and in code mode it asks whether it's for `this project` or every project.",
      "Your chats now live in their own tidy `GG Chat` folder, and every chat window is named after what you asked, so you can tell your conversations apart at a glance. Your older chats are all still right there.",
      "Replies never run into each other anymore. When Claude answers twice in a row, each answer gets its own clean bubble instead of mashing together mid-sentence.",
    ],
  },
  {
    version: "0.107.1",
    date: "2026-11-09",
    items: [
      "When Claude asks you a question with a choice card, you can now just type your answer instead. It reads your reply on the spot and gets right back to work, no more `I'll wait for your message` stalls.",
      "Your messages cut straight through again on your `Claude` subscription. Send one while Claude is sitting on a long wait and it stops within a blink to answer you, and a message you fire off mid-answer always gets its own reply instead of vanishing.",
      "Connecting `Anthropic` now speaks plain app. If a sign-in hiccups you get a clear try-again message, never a terminal command you can't run.",
    ],
  },
  {
    version: "0.107.0",
    date: "2026-11-08",
    items: [
      "Home now has a `Weekly poll`, and you get a say in what I build next. Pick the feature you want most, watch the bars fill as everyone votes, and change your mind any time that week. Your vote is anonymous.",
      "Claude on your subscription now stays warm between messages. I keep one live `Claude Code` session per chat instead of starting fresh every time, so replies kick off faster, and a message you send mid-run slips straight into the work Claude is already doing.",
      "Plans tick themselves off reliably again. Every finished step lands on the `progress` bar as Claude goes, so a plan never sits at `0/8` while the work is actually getting done.",
      "I retired `GG World` to keep GG Coder lean and focused on your work. Fewer moving parts, a lighter app, more speed where it counts.",
    ],
  },
  {
    version: "0.106.2",
    date: "2026-11-08",
    items: [
      "Messages you send while Claude is mid-task now show up right where they belong. On a `Claude` subscription, the `Queued` label clears the moment Claude picks your message up, and a message you fire off just as a run wraps is kept safe for the next one.",
    ],
  },
  {
    version: "0.106.1",
    date: "2026-11-08",
    items: [
      "Claude on your subscription now grabs the right tool on the very first try. When it reaches for `web search`, `web fetch` or a `screenshot`, it just works instead of stumbling once and retrying, so your runs go smoother and waste less of your plan.",
    ],
  },
  {
    version: "0.106.0",
    date: "2026-11-07",
    items: [
      "Connecting your AI accounts got a clean upgrade. `Continue with ChatGPT` now uses OpenAI's official sign-in, and you can add an OpenAI `API key` too, which steps in automatically if your plan's usage runs out. Kimi, xAI and Gemini now connect with an `API key`, and if you used an older sign-in, the app asks you once to reconnect. That's it.",
      "The model picker now tells you upfront what you can run. Any model your plan or keys don't cover is greyed out with a short note saying exactly what it needs.",
      "Plan review now feels like part of the chat. `Accept plan` and `Reject` sit right beside send, so you can give feedback or decide in one spot.",
      "Image generation now runs on OpenAI's Image API with `GPT Image 2.6`. Add an OpenAI API key and you're set.",
    ],
  },
  {
    version: "0.105.0",
    date: "2026-11-07",
    items: [
      "I refreshed how your `Claude` account connects so your Claude models keep running smoothly. One quick thing: if you use Claude, open `AI Providers` and sign in to Anthropic once more. You can now connect with an Anthropic `API key` too.",
      "`GPT-6.1 Terra` just landed, with a Fast mode that runs `1.5x` quicker. It is light, cheap and climbs all the way up to `Ultra` when you want it to really think.",
    ],
  },
  {
    version: "0.104.1",
    date: "2026-11-06",
    items: [
      "A quick follow-up so your `Mac` gets this update too. The smarter `Plan Mode`, the one red Stop button and Ken's fresh look now land on Mac, Windows and Linux together.",
    ],
  },
  {
    version: "0.104.0",
    date: "2026-11-06",
    items: [
      "`Plan Mode` got a full glow-up. It now kicks in on its own for the big, careful jobs and stays out of your way on quick fixes. It researches the real code first, asks you when something is unclear, and can send read-only helpers like `researcher` to dig in parallel. Plans land under a gold pixel title with crisp pixel ticks as each step is done.",
      "Stopping is now one big red button. The send key turns red and pulses while GG, `Autopilot` or Ken is working, and one click stops whichever of them is busy. No more hunting for a tiny Stop link.",
      "Ken has a fresh look. Your `@Ken` messages are solid teal bubbles, and his replies come with his little pixel face and name on top, so you always know who is talking.",
    ],
  },
  {
    version: "0.103.1",
    date: "2026-11-05",
    items: [
      "A quick follow-up so every platform gets the new `GIF` maker, playing GIF previews and image `download` button at the same time. I also hardened the release pipeline so updates land on Mac, Windows and Linux together.",
    ],
  },
  {
    version: "0.103.0",
    date: "2026-11-05",
    items: [
      "Your agent can now make real animated `GIFs`. Just ask for a frog walking or a rocket blasting off and it draws every frame and stitches them into a looping GIF that plays right in your chat, even after you reopen it. It already knows it can make images and GIFs the moment your `OpenAI` account is connected, so no more hand-coded animations.",
      "Waiting on an image is actually fun now. A glowing dot board fills in as your picture develops, with a live progress pill, and you can click it to play `Snake` while you wait.",
      "Every image in your chat now has a little `download` button in its corner. Click it, pick any folder, and the full-size original is yours.",
    ],
  },
  {
    version: "0.102.3",
    date: "2026-11-05",
    items: [
      "The `AI Providers` page is now a living brain. Every provider sits in its own bank grouped by country, and the moment you connect one a glowing nerve shoots out of its card and plugs straight into a `3D` brain that lights up as you wire in more. It looks great in a tiny window or full screen, and connecting your models has never felt this good.",
    ],
  },
  {
    version: "0.102.2",
    date: "2026-11-05",
    items: [
      "Drop in a `PDF` or `EPUB` and GG Coder actually reads it now. I taught the agent to open books, papers and docs as plain text, raised the limit to `100 MB` per message, and if a file is ever too big you get a clear heads-up with your draft still waiting, instead of a message that silently goes nowhere.",
      "Your attachments finally show up where you sent them. Every file and video now sits right inside your message with its name, stays there when you reopen the chat, and the paperclip button happily picks any file type, not just pictures and videos.",
    ],
  },
  {
    version: "0.102.1",
    date: "2026-11-04",
    items: [
      "OpenRouter just got way more flexible. Point your key at any compatible gateway with an optional base URL, then hit `Sync models` to swap in exactly what that endpoint serves, complete with real context sizes, image support and effort levels. Pick `max` and you now get `max`, no sneaky downgrades.",
      "Local models now run at their true size. Pin a `context length` on any custom endpoint in Local models, and llama.cpp servers tell GG Coder their real window by themselves, so long chats stop getting cut short.",
      "Radio finally knows when to stop. If the app crashes or gets force-quit, the next launch silences the leftover player, and on Windows hitting stop now really stops the music.",
      "The `Update` key looks sharp again. I lined its version number up perfectly with the label, so it sits neat and tidy right where it belongs.",
    ],
  },
  {
    version: "0.102.0",
    date: "2026-11-04",
    items: [
      "MiniMax just got a serious upgrade. `MiniMax M3.1 Flash` is now the default, it works on MiniMax plan keys, and you pick how hard it thinks, from quick to `max`. Your key now finds its own region by itself, whether it came from the global or the China site, and plan problems finally say MiniMax instead of pretending to be Anthropic.",
      "Xiaomi `Token Plan` keys from Europe and China now just work. I made GG Coder find the cluster that issued your key instead of rejecting it as invalid and throwing it away.",
      "`GG Goals` now starts when you tell it to, even on small local models. Type `start the goal now` and it goes, a new window opens straight on your saved local model, and one bad setting can no longer wipe the rest of your preferences.",
    ],
  },
  {
    version: "0.101.0",
    date: "2026-11-04",
    items: [
      "Local models just grew up. The tile is now `Local models`, and LM Studio, llama.cpp, vLLM or any OpenAI-compatible gateway is one `Add endpoint` away, with or without a key. I made GG Coder learn the real context size each model runs with, bring your saved local model back after a restart, group the picker by server, and open your workspace even if local models are all you use.",
      "Long sessions got leaner and cheaper. On Claude, web search now runs off to the side so whole result pages stop piling into your chat, web pages are read in tidy chunks that can jump straight to a `#section`, and giant command output gets trimmed at `30 KB`. I also stopped busy tool loops from rebuilding the cache, so you wait less and spend less.",
    ],
  },
  {
    version: "0.100.1",
    date: "2026-11-03",
    items: [
      "No more surprise crashes on `macOS 27`. A new macOS hiccup, often set off by the Siri button over selected text, could close GG Coder out of nowhere. I fixed it so the app shrugs it off and keeps running, and if anything ever does go wrong, the real reason now lands in the log so I can squash it fast.",
    ],
  },
  {
    version: "0.100.0",
    date: "2026-11-02",
    items: [
      "I put a terminal right inside the chat. Start your message with `!`, like `!git status`, and it runs in your project with live output, a Stop button and the exit code, while errors show up in their own colour. A picker lists the commands you use most and the ones that fit your project, GG Coder sees the output with your next message, and nothing ever runs without your OK unless you pick `Always allow` for that project.",
      "Images in replies actually show up now. I fixed it so when GG Coder points at a screenshot or picture on your computer, you see the real image right in the chat instead of a broken question mark, and one click opens it full size.",
    ],
  },
  {
    version: "0.99.1",
    date: "2026-11-01",
    items: [
      "Picking up an old chat just works again. If GG Coder had searched the web earlier in a conversation, reopening it after the last update could bounce back with an `HTTP 400` error. I fixed it, so every saved chat continues right where you left off.",
      "Helpers report back once, cleanly. After you collect a helper's result, you no longer get a second \"it's done\" ping, and the app now clears out checkpoint folders older than `30 days` on startup, freeing up to `51 MB` on a busy machine.",
    ],
  },
  {
    version: "0.99.0",
    date: "2026-11-01",
    items: [
      "Long sessions just got a lot snappier. I now tidy conversations up at `400k` tokens instead of letting them balloon toward a million, and pulling in a new tool mid-chat no longer throws away the prompt cache, so replies start sooner and cost less.",
      "Really long sessions keep their memory now. When a giant conversation gets summarized, I shrink and retry instead of falling back to a thin file list, so GG Coder still knows your goal and everything it already did.",
      "Everyday tools are faster. `find` runs up to `49x` quicker in big repos, helpers spin up sooner, and their reports land with the answer on top instead of cut off at the end.",
      "GG Coder now cleans up after itself. Old checkpoints, diagnostics and helper leftovers clear out after `30 days`, logs are about a third smaller, and your prompts never get written into debug logs.",
    ],
  },
  {
    version: "0.98.2",
    date: "2026-11-01",
    items: [
      "Signing in with your Claude account just got sturdier. GG Coder now always speaks to Anthropic as a current Claude Code, even on a first launch with no internet, so `Opus 5.5` never gets turned away for an outdated version.",
    ],
  },
  {
    version: "0.98.1",
    date: "2026-10-31",
    items: [
      "No more getting bounced back with `Set a workspace folder first` on a fresh install. Settings now tells you when the default folder isn't saved yet, and one press of `Enter` locks it in so Code, Chat and Motion open right up.",
    ],
  },
  {
    version: "0.98.0",
    date: "2026-10-31",
    items: [
      "GG Coder now runs on `Linux`. Grab the `.deb` for Ubuntu and Debian or the `.rpm` for Fedora, install it, and you get the exact same app as on Mac and Windows, with updates landing right inside the app.",
      "Ken's activity bar now looks just like the main one, with the same `Stop` key and the tool panel toggle right beside it, so keeping an eye on him or cutting him off takes one click.",
      "Home feels right at every size. The mode plates and tagline grow together in big windows and all `five` modes stay on one tidy row even in the smallest window.",
      "`Notes` in the side panel now wrap properly instead of running off the edge, so long notes stay readable.",
    ],
  },
  {
    version: "0.97.5",
    date: "2026-10-28",
    items: [
      "Big, ambitious tasks no longer get stuck on `retrying`. When Claude needs a long, deep think before building something huge, I now let it finish instead of cutting it off and starting over, so your agent keeps working for up to `30 minutes` on a single answer and you get the result instead of a spinner.",
    ],
  },
  {
    version: "0.97.4",
    date: "2026-10-28",
    items: [
      "Your agent now writes cleaner code. It keeps comments to a single short line, only where the why is not obvious, so files stay readable and every answer comes back leaner: about `60%` fewer comment lines and `5.5%` less output, which means a little less waiting and a little less spend.",
      "Built-in skills now show up only for the job they are made for. I sharpened how `Compliance Guard`, `Durable` and friends describe themselves, so a hunt for a data leak stays a security hunt instead of turning into a legal review. I also retired the old `/setup-skills` workflow to keep your command list tight.",
    ],
  },
  {
    version: "0.97.3",
    date: "2026-10-28",
    items: [
      "Roaming `GG World` is smooth from your very first step. That little stutter as you explored new rooms is gone: I now get every floor ready while the loading screen is up, so walking from the bar to the roof to the basement just flows.",
    ],
  },
  {
    version: "0.97.2",
    date: "2026-10-28",
    items: [
      "`GG World` really opens now. I tracked the black screen down to a security rule that quietly stopped the game from starting inside the app, and fixed it at the root. Your character, the rooms and your saved progress all load straight up, and I watched it happen in a real build before shipping.",
    ],
  },
  {
    version: "0.97.1",
    date: "2026-10-28",
    items: [
      "`GG World` now opens straight into the action. I fixed the black screen some of you hit on launch, so the whole 3D world, your character and every room load up right away. Grab a drink, it's all there.",
    ],
  },
  {
    version: "0.97.0",
    date: "2026-10-28",
    items: [
      "Say hello to `GG World`, the brand-new hangout that replaces GG Royale. Walk around a living 3D world with up to `50` real players, chat, emote, grab a drink and code at an in-game PC that opens your own GG Coder. Every mini-game was rebuilt from scratch, it runs a buttery `60 fps`, and an optional online save keeps your progress, wardrobe and level wherever you play.",
      "Your agent got leaner and smarter about when to slow down. I benchmarked every built-in skill on and off and kept only the ones that actually change results: `durable` for anything that could lose data and `compliance-guard` for privacy, consent and tracking. The rest just made runs slower, so they're gone. GPT models also stopped loading skills they don't need, cutting wasted steps on everyday tasks.",
    ],
  },
  {
    version: "0.96.3",
    date: "2026-10-25",
    items: [
      "The little critter that greets you on a fresh window got a glow-up. Its speech bubble is now proper chunky pixel art in the same `m5x7` lettering and stepped tail the `GG Royale` critters talk in, and the critter itself stands at its true size with a shadow underneath instead of looking squished.",
      "Your built-in malware guard now stays sharp on `Windows` too. I fixed a sneaky case where a quick refresh of the daily threat feed could leave GG holding yesterday's list, so freshly flagged bad packages get caught the moment they land.",
    ],
  },
  {
    version: "0.96.2",
    date: "2026-10-25",
    items: [
      "This is a whole new level for GG Coder. I raced it against `19` other coding agents on the same model, `Claude Code` included, and GG finished first on speed and used the least of every single one of them. Your agent now makes each change in one clean move and already knows your project's files before it starts, so a typical task lands about `21%` faster than last version while burning less of your plan. The fastest coding agent I have ever tested.",
    ],
  },
  {
    version: "0.96.1",
    date: "2026-10-24",
    items: [
      "Heads up on `Gemini`: Google is suspending accounts for using their Gemini subscription through third-party harnesses. That's any third-party tool, not just GG Coder. I'm not supporting that trash here, so Gemini is gone from the login list, the model picker and startup. If you were signed in, GG simply moves you to another provider and your account stays safe.",
      "Grok subscription chats are back. xAI started rejecting older clients with an `HTTP 426` error, so I updated GG to speak their latest `Grok CLI` version and your Grok plan works again right away.",
      "Your agent now reads routine command output in far fewer tokens. Long `git log` and `git status` output, folder listings and all-green test runs get trimmed down to just the facts, so every session runs a little cheaper and a little faster. Failures always come through in full.",
    ],
  },
  {
    version: "0.96.0",
    date: "2026-10-24",
    items: [
      "Welcome to `GG Royale`, an online blackjack table built right into GG Coder. You play with chips you earn by actually coding: finished runs, commits, bugs you squash and deploys that go live all pay out, and you can sit at a table with other players and chat. There is no real money anywhere. Linking only shares that something happened, never your code, files or prompts, and you can wipe all your Royale data any time.",
      "Home got a full pixel-art makeover. A hand-lettered gold `GG Coder` title now sits over an evening clearing in the pines that follows your local time of day, with drifting mist, sunbeams and fireflies, plus chunky new plate buttons and tooltips to match. Even this `What's new` window now opens beside a little campfire.",
      "No more two-minute stalls when the AI goes quiet. If a reply hasn't started when it should, GG quietly fires a backup request and takes whichever answers first, so a stuck request costs you seconds instead of a long `Retrying…`, and a slow but healthy reply is never cut off.",
      "I sharpened the built-in skills GG leans on for security, privacy law, databases, UI design, speed and debugging. They are leaner, more up to date and kick in at the right moments, so you get better answers with less wasted effort.",
    ],
  },
  {
    version: "0.95.0",
    date: "2026-10-21",
    items: [
      "Trophies are here, and there are `144` of them to hunt. Every one you earn teaches you something GG can do, from your first slash command and a polished `Enhance` prompt all the way up to a `365`-day streak. Each unlock lands in the corner as a card that charges up, crackles with light and spins over, with its own sound, then files itself away. Open the context key on the deck and hit the trophy button beside your level to see what you've won, what's still out there and exactly how to get it. Everyone starts from zero today, so the race is wide open.",
    ],
  },
  {
    version: "0.94.3",
    date: "2026-10-21",
    items: [
      "No more surprise sign-outs. When several windows refreshed your login at the same moment, one could wipe out the fresh login another had just saved, and every chat suddenly said `Not logged in`. Now GG notices the newer login and keeps using it, so your sessions stay connected through the night.",
      "GG keeps its flight recorder running no matter how long the app stays open. It used to go quiet after just `15 minutes` when the log file was nearly full, so when something went wrong a day later there was nothing to look at. Now it rolls over to a fresh file and keeps recording, so I can track down real problems fast.",
    ],
  },
  {
    version: "0.94.2",
    date: "2026-10-19",
    items: [
      "Web research can't jam a long session anymore. When your agent ran a `web_search` and fetched a page in the same breath right before your chat got tidied up, every message after that could bounce back with a scary `400` error. I fixed it at the root, so research-heavy sessions just keep flowing, and if one of yours is stuck right now, this update brings it back to life on the next message.",
    ],
  },
  {
    version: "0.94.1",
    date: "2026-10-19",
    items: [
      "Your agent stops installing old versions with serious security holes. AI models love pinning ancient releases like `axios@0.21.1`, so when a version has a known high or critical flaw and a fixed release exists in the same line, GG quietly moves it there instead, straight to `axios@0.34.0`. Nothing breaks, nothing asks you anything, and everyday installs stay exactly as fast as before.",
    ],
  },
  {
    version: "0.94.0",
    date: "2026-10-19",
    items: [
      "Your agent can no longer install a hijacked package. Every big npm hijack of the last two years was live for only a few hours, so GG now skips any release younger than `2 days` and checks every install against the public malware list, which refreshes itself daily. If a package already in your project gets flagged later, GG spots it, swaps it out and writes it into your `CLAUDE.md` so every future session steers clear. No pop-ups, no questions. It just handles it.",
      "Poisoned skills, sneaky `MCP` servers and booby-trapped web pages can't turn your agent against you anymore. Skills carrying malware never load, MCP tools with hidden orders get quietly hidden, and if a README tries to make your agent leak your keys or switch off its own safety, GG stops it cold.",
      "You always know what got stopped. Every block lands in your chat as one plain line, repeats fold into a single row, and your agent tells you what it did instead. I ran all of it against over `100,000` of my own real coding actions to make sure it stays out of your way, and GG starts just as fast as before.",
    ],
  },
  {
    version: "0.93.6",
    date: "2026-10-18",
    items: [
      "GG Coder just got leaner again. I only load web search when you actually need the web, slimmed down what searches hand back to your agent, and moved a startup check out of your way. On `Claude Haiku 5.5` that's `24%` fewer tokens per task with more tasks passing, and in a fresh race against `9` other agents GG came out cheapest of all and level with the fastest. Your plan now stretches to about `2.2x` the coding you'd get from Claude Code.",
      "A search that hits minified files can no longer flood your chat. One unlucky search could dump `135k` tokens into a single reply and burn through your usage, so I now hold oversized output to its `50 KB` cap no matter how it's shaped.",
      "The titlebar stops calling your project `not a git repo` just because git was slow to answer on a busy machine. GG now waits it out in the background and shows the real state.",
    ],
  },
  {
    version: "0.93.5",
    date: "2026-10-18",
    items: [
      "GG Coder is now the leanest coding agent I've tested. I raced it against `9` other agents on the same model, `Claude Haiku 5.5`, and GG finished every task, tied the two fastest and came out cheapest of the lot. Against Claude Code it was 14% faster and burned 47% less usage, and against Oh My Pi it was 23% faster and burned 34% less. On a subscription, that stretches your plan to roughly `1.9x` the coding you'd get from Claude Code. The trick: after it changes code, GG now gives you a tight summary instead of an essay, while answers and reviews keep their full length.",
      "Work whose tests passed now shows as verified. Your agent often runs tests inside a bigger command, and GG couldn't count that as proof, so finished work could still look `incomplete`. Now GG quietly re-checks those tests itself in under a second, so the badge tells you the truth.",
    ],
  },
  {
    version: "0.93.4",
    date: "2026-10-17",
    items: [
      "Long jobs no longer die at the `5 minute` mark. A hidden limit was killing big file writes and long, quiet thinking on every model, then retrying the same doomed request until it gave up, so I ripped it out. If a giant write still stalls, I tell your agent to break it into smaller pieces, and the error now says the reply stalled instead of blaming your internet.",
      "Grok just got a lot sharper in long sessions. I moved it onto xAI's newer `Responses API`, so it keeps its own reasoning from one step to the next instead of starting cold after every tool call, on both API keys and `SuperGrok` logins.",
    ],
  },
  {
    version: "0.93.3",
    date: "2026-10-17",
    items: [
      "Image generation now tells you the size you actually got. If you ask for `2048x2048` and OpenAI sends back something smaller, you hear about it right away, and your file stays exactly as it arrived with no sneaky resizing and no extra charge. A brief hiccup on OpenAI's side is also retried automatically, so fewer images fail on you.",
    ],
  },
  {
    version: "0.93.2",
    date: "2026-10-17",
    items: [
      "Image generation is back. I rebuilt it on the same image service Codex itself uses, so creating and editing pictures with your ChatGPT login works again. It also does `transparent backgrounds` now, can blend up to `5` reference images in one edit, and tells you straight up when your plan or daily limit is the problem instead of showing a cryptic error.",
    ],
  },
  {
    version: "0.93.1",
    date: "2026-10-17",
    items: [
      "Answering your agent's questions feels buttery now. When you pick an answer it fills in and holds for a beat, then the card melts away and your answer lands at the bottom of the chat. Pressing a number key like `1` gives the same satisfying press as a click.",
      "Questions with several answers to tick are no longer a scavenger hunt. I put a single `Send answers` button at the very bottom of the card, and it counts down how many questions are left, so it's always clear what happens next.",
    ],
  },
  {
    version: "0.93.0",
    date: "2026-10-16",
    items: [
      "Your million-token models finally get their whole memory back. I tuned when each model tidies up its conversation from real evidence, so `MiMo`, `DeepSeek`, `Kimi` and `Qwen` now keep up to `850K` tokens in view instead of forgetting at a third of the way. Grok, GPT-6 and Gemini 3.1 Pro tidy up just before their pricier long-context rates kick in, so you never pay double without knowing.",
      "Gemini works again for personal Google accounts. Google stopped serving them through sign-in, so I added a `Gemini API key` option right next to it. Paste a key from Google AI Studio and every Gemini model is back, and if your sign-in can't reach Gemini I now tell you exactly why instead of sending you to a model that fails the same way.",
      "Your agent reacts the moment a build, test run or CI check fails. It used to sit there until the whole job finished or a timer ran out. Now it jumps on the failure line in about `2 seconds`, and if something breaks after it already finished, it comes back to deal with it on its own.",
      "No surprise bills. `MiMo UltraSpeed` now asks before you switch to it, just like Claude fast mode, and paid models never sneak into helpers, restarts or your saved default.",
      "Grok remembers your conversation on xAI's side now, so long chats run cheaper and snappier, and `Claude Fable 5.1` finally gets its full `xhigh` thinking when you ask for it.",
    ],
  },
  {
    version: "0.92.0",
    date: "2026-10-15",
    items: [
      "Fast mode just landed, right on the plans you already pay for. Pick `GPT-6.1 Sol Fast`, `GPT-6 Astra Fast` or `GPT-6 Luna Fast` and Codex serves your answers from its priority lane using your ChatGPT plan, same brains, less waiting.",
      "`Claude Opus 5.5 Fast` is in the model menu too, streaming answers up to `2.5x` faster with your Claude login. Anthropic bills it to your usage credits, so if they're off I tell you exactly where to switch them on instead of throwing a confusing limit error.",
    ],
  },
  {
    version: "0.91.2",
    date: "2026-10-15",
    items: [
      "Zoom in or out with `Cmd +` and `Cmd -` all you like. Your chat now stays right where it belongs, with the newest message sitting neatly above the message box instead of sliding underneath it.",
      "`esc` finally closes every panel under the message box, wherever you clicked. Your agent keeps right on working while you do it, and one more `esc` stops it whenever you want. `Usage` and `Model` now get the same tidy header and close button as everything else.",
      "`Goal settings` now uses the whole panel. No more odd empty strip down the side, and the context box hugs what you've added instead of sitting there as a big empty slab.",
    ],
  },
  {
    version: "0.91.1",
    date: "2026-10-14",
    items: [
      "The `About` tab now looks the way I built it. Little Ken sits beside his intro instead of stretching across the whole page, with your buttons right next to him.",
      "The `CI` status in your Git panel finally matches everything around it. It is the same size as `Open on GitHub` and lines up neatly beside it.",
    ],
  },
  {
    version: "0.91.0",
    date: "2026-10-14",
    items: [
      "Updates now arrive like a level up in an arcade. A pixel `Update` key pops up on your home screen and along the bottom of your window, turns into an XP bar with the little builder running across it while it downloads, and bursts into pixels at `100%`. I also fixed the old button going see-through when you pressed it.",
      "Say hi in the new `About` tab at the end of Settings. Little Ken introduces himself, and a calendar shows every desktop release so far, one square per day. Point at any day to see what changed, and find me on `Skool` and YouTube right there.",
      "Settings feels a whole lot smoother. The tabs glide over in one easy motion instead of hopping around, and every page opens fully loaded, so you never catch it flickering half-ready first.",
      "The `What's new` window now matches your theme. Its stories sit on the same cards as the rest of the app, so everything reads clearly in both `Light` and `Dark`.",
      "Home got a tidy up. `Goals` wears a little Beta tag, and your version number now sits right beside What's new.",
    ],
  },
  {
    version: "0.90.1",
    date: "2026-10-14",
    items: [
      "Tables and code finally get room to breathe. `Tables`, `code blocks` and Ken's prompt blocks now stretch across the whole chat, so columns stop squishing and long lines stop wrapping into a mess, while your reading text stays at a comfy width.",
    ],
  },
  {
    version: "0.90.0",
    date: "2026-10-14",
    items: [
      "Meet the `Deck`, a brand new home for everything at the bottom of your window. Your model, usage, background tasks, radio, notes and checklist now open right where you type instead of floating over your chat, so even a tiny window keeps the whole conversation in view. And whatever you were typing stays safe while you look around.",
      "Your project's Git story now lives one tap away. The new `Git` panel shows every changed file with its line counts, plus your open pull requests and issues on GitHub, and opens the repo in a single click.",
      "Picking a model is now instant and fun. Type something like `opus55` or `kimi code` and the right one pops up from the whole list, and you can jump straight to any thinking level with a simple row of dots instead of clicking through them one by one.",
      "GG Coder now comes in `Light` and `Dark`, or `Auto` to follow your Mac or PC. Flip it once and every open window switches with you, all wearing a crisp new font.",
      "Everything just feels smoother. Your project, chat and goal lists show up instantly on every return visit, numbered steps keep counting right past code blocks, typed arrows turn into real ones, and a goal running on your phone never gets started twice on your desktop.",
    ],
  },
  {
    version: "0.89.0",
    date: "2026-10-13",
    items: [
      "The `Goals` farm finally has a voice. Every single thing you poke now makes its own cozy sound, timed right to its animation: the bamboo spout clacks, the well echoes your hello back, the hen bawks and lays an egg, and each tree hides a different songbird. That's `80` hand-tuned little sounds, soft enough to play all day, and the critters at work tap and saw now and then too. Your sound toggle mutes them along with everything else.",
      "Attach a repo to a goal and its own slash commands come right along. Every `.gg/commands` file in the repos you add shows up in the `/` menu and runs exactly like your project's own, and the same goes for folders you add with `/add-dir`.",
    ],
  },
  {
    version: "0.88.1",
    date: "2026-10-13",
    items: [
      "Searching your code is now blazing fast, even in giant projects. I spread every search across your CPU cores and skip ignored folders like `node_modules` without even looking inside. I also raised the limit to `100k` files, so nothing hides past the first `10k` anymore and huge repos and `Goals` folders get searched end to end.",
    ],
  },
  {
    version: "0.88.0",
    date: "2026-10-13",
    items: [
      "You'll never wonder if `Goals` is still working again. A little storybook pill in the corner of the farm now tells you exactly what I'm doing, like `Reading search.ts`, with a live timer so even a long think clearly reads as progress. Hover it for one more detail, and I pop a thought bubble over my head on the farm while I think, wait on a command, or need you. It politely steps aside when I'm talking or a question card is up, so the screen never gets cluttered.",
      "Claude `Opus 5.5`, `Sonnet 5.5` and `Haiku 5.5` now start fresh chats at `medium` effort, the same default Anthropic uses. You get answers faster and spend less, and any level you've already picked stays exactly as you set it.",
    ],
  },
  {
    version: "0.87.3",
    date: "2026-10-13",
    items: [
      "`Goals` workers now build from real code instead of memory. Your builders and checkers can pull up how the best open-source projects actually use a library before they write a line, so the work lands right the first time.",
      "The `Steroids` page now shows exactly how much disk your code library takes, like `2.0 GB on disk`, right next to your repos and files. I also tidied the row so it lines up cleanly with everything around it.",
      "Settings just got lighter. Pick a new projects folder and it saves on the spot, no `Save` button to hunt for, and the power switch now simply reads `Keep awake`.",
    ],
  },
  {
    version: "0.87.2",
    date: "2026-10-12",
    items: [
      "Long sessions just got a lot cheaper and snappier. Adding or removing a folder mid-chat used to re-send around `75k` tokens, and now it costs almost nothing. When a worker finishes or a background task wraps up, the agent keeps its train of thought and your cache instead of starting over. It also waits until your context is half full before tidying up old tool output, so you stop paying for cleanups that cost more than they saved.",
      "`Goals` workers now see every folder you attach, even ones you add after the goal has started. A worker picking up a `followup_task` can edit those files properly instead of working around them, so the job lands cleaner.",
    ],
  },
  {
    version: "0.87.1",
    date: "2026-10-12",
    items: [
      "`Goals` now end every stretch of work with a proper end-of-level card right on the farm. You get Ken's face, his parting line and the score: time, workers, turns and tokens written, plus one tap to `Read summary in Chat`. Goal windows also show the branch, CI and Project Health of the project you attached, so you always know where the work landed.",
      "Updates now arrive with a little parade. A frog, a bee and an axolotl hop on a strip of meadow beside `Ken just updated GG Coder!`, then march along the grass as the download fills. The ready chime plays once per update instead of once per window, and a run that fails now plays the error cue instead of the happy done sound, so you can tell what happened without looking.",
      "Changing your projects folder in Settings no longer wipes everything else. Your saved models, `Autopilot` picks, hidden projects and local endpoints all stay exactly where you left them.",
      "Switch languages mid-chat and the agent keeps up. The moment a new language shows up in your project, it picks up the right coding style, and its helper agents get the same guidance, all without throwing away the conversation's cache.",
      "Sending a message feels calmer. File chips and the cache notice now clear in the same beat as your send, so the chat stops jumping up and back down.",
    ],
  },
  {
    version: "0.87.0",
    date: "2026-10-12",
    items: [
      "Say hello to `Goals`, my brand new mode, now in `Beta`. Tap `New goal` on the home screen, name it, describe the outcome you want, and attach any folders it should know about. GG Goals agrees the plan with you up front, then owns the whole thing end to end, doing the work itself or sending out a little team of critter workers to build, scout, research and check while you walk away. You can watch them get busy on a cozy farm, and any question it asks you waits safely even if you reload. It is fresh out of the oven, so I would love to hear how it goes for you.",
      "Rewriting files is smoother now. When the agent needs to replace a file it just does it instead of stalling, and it backs up any lines it had not looked at yet so nothing you care about quietly disappears.",
    ],
  },
  {
    version: "0.86.0",
    date: "2026-10-10",
    items: [
      "Meet the built-in `/commit`, in every project. One command runs your checks and tests, reviews the change, then commits and pushes it. Because the commit is now where your work gets proven, plain replies stop nagging you with `Unverified` badges.",
      "Claude just got a lot cheaper and quicker in GG Coder. I rebuilt the caching and handed Claude a simpler edit tool, so long agent runs reuse more and break fewer edits. In my benchmarks, Sonnet runs cost up to `45%` less.",
      "Fewer runs die on a bad network day. When a provider hiccups with a Cloudflare `520` to `524` error, I now retry it for you automatically instead of stopping your task cold.",
    ],
  },
  {
    version: "0.85.0",
    date: "2026-10-09",
    items: [
      "The engine under GG Coder just learned to search by meaning. I built `embeddings` and `reranking` right into it, working across OpenAI, OpenRouter, Gemini and your own local models, so it now has the foundation for smarter, privacy-first retrieval without a single extra moving part on your machine.",
    ],
  },
  {
    version: "0.84.0",
    date: "2026-10-09",
    items: [
      "Meet `Project Health`, a live score from `0` to `100` sitting right in your workspace header. My little owl inspects your repo for giant files, messy hygiene, missing safety nets and leaked secrets, shows you the worst offenders, and one click on `Review` hands any of it to your agent to sort out.",
      "Your checklist finally respects your judgment. When you decide a finding is fine as is, choose `Accept these findings as is` and the item counts as reviewed without nagging you about it ever again. Plus checklist saves on Windows no longer trip over themselves.",
      "Every popover got a glow up. `Background tasks` and `Schedules` now open in a sleek glassy panel with tiny pixel critters that hop, doze or tip over to show you what each job is up to at a glance. The model picker, slash commands and file mentions got matching polish, and your chat gently dissolves into view when it loads.",
    ],
  },
  {
    version: "0.83.1",
    date: "2026-10-08",
    items: [
      "Run as many windows as you like and your Mac barely notices. Any window you're not looking at now rests: critters, spinners and sparkles hold still and pick up right where they left off when you come back. Windows on the same repo also share `one` set of git and GitHub checks instead of each running their own.",
      "`Claude Haiku 5.5` just got a turbo boost. It now writes about `25%` faster, and when it fumbles an edit I quietly catch the slip and land the change instead of letting your run fail.",
      "Links behave perfectly now. Every link you click in chat, settings or sign-in opens straight in your default app, `mailto:` and `tel:` links included, and nothing gets left running in the background afterwards.",
    ],
  },
  {
    version: "0.83.0",
    date: "2026-10-08",
    items: [
      "Meet `Claude Haiku 5.5`, the new speed demon in your model picker. It replaces Haiku 4.5 with a massive `1M` token memory, room for `128K` tokens of output and the full thinking range from low all the way to max. Fast, cheap and smarter than any Haiku before it. Plus `Kimi K2.7 Code HighSpeed` lands on Moonshot, and Hugging Face gets Kimi K2.7 Code and DeepSeek V4.1 Flash for fast, affordable coding.",
      "Your agent got a serious diet. I cut the hidden instructions it reads every turn by about `70%` and taught it to load rarely used tools only the moment it actually reaches for them. Every reply starts faster, every chat costs less and you get more room to work before anything needs compacting.",
      "You can finally watch Claude think again. Newer Claude models were quietly hiding their reasoning, so I switched it back on as clean, readable summaries, and `Codex` thoughts now land in tidy separate sections instead of one long wall of text.",
      "Ask the new `Don't embarrass me` checklist to look at your project the way a seasoned developer would on day one. It catches the rookie tells before anyone else does, and every checklist result now warns you with `Code changed since` when your code has moved on, so you never trust a stale verdict.",
      "This very window got a glow-up. What's new is now a cozy campfire scene where a crew of pixel critters gathers round the fire and every update is a story told in its light. Under the hood I rebuilt big chunks of the app into cleaner pieces, so fixes and new features reach you faster.",
    ],
  },
  {
    version: "0.82.4",
    date: "2026-10-07",
    items: [
      "Plans never get stuck in limbo again. Whether `Autopilot` approves, hands a plan back to you or hits a snag, the `Accept` box now shows up the moment the plan is truly yours, and it even comes back after a reload. If an accept can't go through, I tell you why and let you try again instead of silently doing nothing.",
      "Planning got sharper and safer. If your agent drafts a plan but forgets to submit it, I nudge it to finish the job, and when you or Ken send feedback it revises in `read-only` mode, so no code gets touched until you approve.",
    ],
  },
  {
    version: "0.82.3",
    date: "2026-10-07",
    items: [
      "Your workspace just got a smoother rhythm. I cleaned up the jumps when you hit `Send`, open details or close menus and dialogs, and coming back from `Checklist` no longer replays the chat you've already read. Less motion in your way, more flow.",
      "See your project's health at a glance. I gave `Checklist` clearer colors and distinct icons, so you can spot what's passed, what's due and what needs attention without reading every line.",
    ],
  },
  {
    version: "0.82.2",
    date: "2026-10-07",
    items: [
      "No more mystery empty lists. When your `projects`, sessions or `MCP` servers fail to load, I now tell you what went wrong and give you a way to retry, instead of pretending there is nothing there.",
      "A crash can no longer leave you staring at a blank window. If something breaks, you get a calm screen with the details and a `Reload window` button, and your chats stay safe.",
      "The whole app moves as one now. I rebuilt colors, spacing and animations on a single shared system, so every panel, menu and notice looks and feels consistent.",
      "Your agent got leaner and more focused. I trimmed what it carries on every request, so replies start faster and cost less, and when you name the checks you want, it runs `only those`.",
    ],
  },
  {
    version: "0.82.1",
    date: "2026-10-06",
    items: [
      "`Ultra` on OpenAI now thinks the way Codex does. I matched its reasoning on `GPT-6.1 Sol` and `GPT-6 Astra`, and your helper agents now inherit the effort level you picked instead of quietly dropping to the lowest one. Deeper thinking, all the way down.",
      "Attachments land every time. `Send` now waits until your files finish loading, so nothing gets left behind, and anything that fails to load tells you instead of quietly vanishing.",
      "Error notices got friendlier. All `15` critters now take turns showing up, each one stays put when you reopen a chat, and the details toggle opens and closes smoothly.",
      "Fresh starts feel fresh. A new session now opens straight to the welcome screen instead of showing the last run's `cancelled` status.",
    ],
  },
  {
    version: "0.82.0",
    date: "2026-10-06",
    items: [
      "I built you a project health hub. Open `Checklist` to work through setup, tests, security and shipping one check at a time, with saved results and a nudge when a check is due again.",
      "When a chat hits a snag, I make the next step clearer. Usage limits, sign-in trouble and unavailable models now get their own helpful notices, with `reset times`, expandable details and a `model picker` when switching can help.",
      "Your plans now wait for you, not the other way around. I fixed `plan review` so the agent stops cleanly when it hands over a plan, instead of burning extra turns while you decide.",
      "I tightened the rules behind `checks passed`. Mixed shell commands no longer get mistaken for fresh verification, and the agent gets a clear way to run its checks and inspect the diff without hiding a failure.",
      "I made `Find references` reach further in JavaScript projects without a config file. It now includes callers in unopened files and tells the agent when coverage is incomplete, so it knows when to look further.",
    ],
  },
  {
    version: "0.81.0",
    date: "2026-10-05",
    items: [
      "I put GG head to head with OpenAI's own `Codex` on the same model and tasks, then tuned until it won. GG now finishes the whole run about `5%` faster than Codex and roughly `20%` faster than before, with every task still passing.",
      "Big changes land in one sweep. The agent can now edit `10` files in a single step instead of crawling through them one at a time, so renames and refactors across your project finish way sooner.",
      "Bug fixes are quicker and they stick. When the cause is clear, I have the agent ship the fix together with a small regression test and run it once, so the same bug can't sneak back.",
      "Less busywork before the real work. The agent stops hunting for instruction files it already knows about, skips loading extra skills for everyday fixes, and reads the files it needs in one go.",
    ],
  },
  {
    version: "0.80.0",
    date: "2026-10-04",
    items: [
      "OpenAI models just got a serious speed boost. Your `ChatGPT` and API key chats can now fire off several tool calls in one go instead of one at a time, and they stop wasting tokens filling in blanks, so work lands faster and costs less. Prefer the old style? Two new settings bring it right back.",
      "`Gemini` is back in full swing. I fixed a hidden snag that made it refuse requests whenever tools like `web_fetch` were loaded, so it now just works with your whole toolbox.",
      "Helper agents are rock solid in the desktop app again. I squashed a crash that stopped the `subagent` tool before it even started, so you can hand off work and get answers back without a hitch.",
      "Every turn is a little leaner. I tightened the agent's instructions and moved rarely used tools out of the way until they're needed, so each request is lighter, quicker and cheaper.",
    ],
  },
  {
    version: "0.79.0",
    date: "2026-10-04",
    items: [
      "Your home screen is now a cozy campfire clearing in the pines, and it lives on your clock. Stars and an owl at `night`, mist and waking birds at dawn, sunbeams through the trees by day, then fireflies and bats at dusk. Every visit feels a little different.",
      "Replies look finished from the very first letter. Bold, code and links render as they stream instead of flashing raw symbols, long chats stay light and snappy, and a floating pill appears to whisk you back down to `You have new chats` or straight to `You have a new question` the moment you scroll away.",
      "Plan review got a glow up. Plans now open full window, laid out just like your chat, with a little critter crew cheering you on while you decide to accept, reject or send feedback.",
      "Motion mode just learned sound and style. Your animations can now mark their own sound effects that stay locked to the action even when you retime it, plus real motion blur, music that cuts to your video on the beat, and `10` fresh animation pieces to build from.",
      "Your agent got faster and cheaper. I cut the extra review passes that padded every turn, so answers land sooner and spend fewer tokens, and sign-ins and the Telegram bot no longer freeze on a flaky connection.",
    ],
  },
  {
    version: "0.78.0",
    date: "2026-10-03",
    items: [
      "Your agent can now debug like a pro. The new `debug` tool pauses your Node program on a breakpoint, steps through it line by line, and peeks at live variables, so bugs get found by watching the code run instead of guessing.",
      "Slow builds and test runs no longer get cut off. Anything still going after `2 minutes` slides into the background and keeps running while the agent carries on, and when you quit the app every background command shuts down with it, so nothing is left running behind your back.",
      "Helper agents now have to meet the bar. The main agent can set checks up front, like a file must exist or a command must pass, and I verify each one from what the helper really did: `PASS`, `FAIL` or `UNVERIFIED`. And if a model isn't available on your plan, helpers and chat summaries quietly fall back to the one you're using instead of failing.",
      "Fewer wasted turns. After an edit the agent now learns exactly which tests reach the file it touched, and when it fumbles a tool call it gets told the right name and fields so the very next try lands.",
      "The cache heads-up above your chat box now glides open and folds away smoothly instead of popping in and out.",
    ],
  },
  {
    version: "0.77.0",
    date: "2026-10-02",
    items: [
      "GG Coder just got a whole lot more personality. A fresh `app icon`, a little robot face that reacts to how each task went, and tiny critters that greet you on an empty chat, munch your old messages when the chat gets compacted, and narrate every safety check. Click one and it hops and says hi.",
      "Never pay full price by surprise again. If you step away long enough for the AI's memory of your chat to go cold, a heads-up appears before you send, with a one-click `Compact first` so the next message stays cheap.",
      "Your helper agents now come with proof. Every report carries a receipt of the files they really read and changed and the commands they really ran, so the main agent can spot claims that don't add up.",
      "Interrupt the agent mid-command and it listens instantly. Send a new message while a tool runs and it stops right there and picks up your note, while file edits always finish cleanly so nothing is left half-written.",
      "I tightened the safety net. Web pages and tool results that try to sneak orders to the agent now get flagged, plugin tools that report progress are no longer cut off early, and the guard against wiping your home folder now catches Windows paths like `C:\\Users` too.",
    ],
  },
  {
    version: "0.76.1",
    date: "2026-10-02",
    items: [
      "Less waiting on your videos. I sped up `GG Motion` checks by letting up to `4` parts run at once, with the workload matched to your computer. You get back to creating sooner.",
      "Long chats full of `screenshots` now make better use of what the AI already remembers. I changed how old images are tidied up, so each new picture doesn't keep forcing the AI to reread the same history. Less repeated work as you keep building.",
    ],
  },
  {
    version: "0.76.0",
    date: "2026-10-02",
    items: [
      "Your laptop won't nap halfway through a big job anymore. A new `Keep computer awake` switch in Settings, under `Power`, keeps it working while the agent runs. Your screen can still turn off, and it's on by default.",
      "A question you missed won't freeze the agent anymore. If you haven't answered after `10 minutes`, or `2 minutes` on `Autopilot`, it carries on with its best guess. The question stays on screen, and if you answer later, your answer still gets sent.",
      "I added a safety net around risky commands. The agent now refuses to run git commands that would wipe your uncommitted work, scripts piped straight from the internet into your shell, and packages with lookalike names or known malware.",
      "Replies start faster and long plans cost less. When you start typing, I get Claude's memory ready before you hit send, and on multi-step plans the agent tidies up its context after each finished step.",
      "Set the agent's habits with your own `rules`. Drop a short markdown file into `.gg/rules` and the agent gets a reminder whenever its output breaks that rule, like adding a stray `console.log`.",
    ],
  },
  {
    version: "0.75.0",
    date: "2026-10-02",
    items: [
      "Ken finally has a face. His replies now open with a little animated pixel portrait of me that blinks and talks while he types. Flip `Autopilot` on and he wakes up with a happy hop, flip it off and he nods off with a sleepy `z`.",
      "Your home screen is alive. The whole critter crew now beams in along the bottom on a fresh world every visit, from a sunny `meadow` to a beach, a desert, snow or deep `space`. Watch them wander, meet up and play, and give one a click to make it jump.",
      "`Autopilot` reviews are sharper and never quietly stall. Ken now sees exactly which files changed before he signs off, and he tells you plainly when he couldn't double-check against real-world code. I also fixed a check that could leave finished work stuck on `Unverified` and stop him reviewing altogether.",
    ],
  },
  {
    version: "0.74.0",
    date: "2026-10-01",
    items: [
      "Your helper agents now come to life as little pixel `critters`. Watch them beam in above the chat, wander around, hop with every new task and tell you what they're up to, then wave goodbye when the job is done. Give one a click and see how it reacts.",
      "`GG Motion` now gets to know your video before it starts. It asks up to `3` plain questions, like where people will mostly watch it, then builds the whole thing without bugging you again. Every render is also screened for harmful flashing, so your videos stay safe for people with photosensitive epilepsy.",
      "Your project list is clean again. I stopped it from filling up with hidden tool folders and projects you opened once but never actually worked in, so only your real work shows up.",
      "On `Windows` and `Linux`, the window layout menu no longer hides behind your chat. Every option is right there and ready to click.",
    ],
  },
  {
    version: "0.73.3",
    date: "2026-09-30",
    items: [
      "No more mystery freezes. A command like `npm run dev &` could leave the AI stuck waiting for a full `2 minutes`, and now it's back in about a second. With the sandbox switched on, the Stop button now truly stops a command too.",
      "Your big files are safe with the AI. If it has only read the first `2,000 lines` of a huge file, I now stop it from rewriting the whole thing and quietly losing the lines it never saw. It has to read the rest first, every single time.",
      "Your passwords stay private. Some database links, like the ones `Redis` uses, could sneak a password right past my secret filter. I sealed those gaps, so your passwords never reach the AI or land in your saved chats.",
      "Signed in with `ChatGPT`? Long answers no longer stop mid-sentence and pretend they're finished. GG Coder now picks right back up when a reply gets cut off, and a dropped connection simply retries instead of running a half-written command.",
      "Opening someone else's project is safer than ever. Sneaky repos can hide instructions in invisible text inside files like `AGENTS.md`, and I now scrub it out before the AI reads a word. I also gave the optional `sandbox` the latest security upgrades.",
    ],
  },
  {
    version: "0.73.2",
    date: "2026-09-30",
    items: [
      "Scrolling finally listens to you. I fixed the chat yanking you back to the bottom while the AI is still typing, so scroll up to reread anything and it stays exactly where you put it. Scroll back down and `auto-scroll` picks right back up.",
      "`GG Motion` now turns your tweaks around faster. I taught it to check just the moments it changed, skip re-checking anything that stayed the same, and see far more of what needs fixing in one go. Your finished video still gets the same careful full check.",
      "Helpers that hit their time limit now bring back what they found. One could work for `10 minutes` and still come back empty-handed, and the reviewer that double-checks your bigger changes could get cut off before giving its verdict. I fixed both, so no effort goes to waste.",
      "I gave the whole app a silkier feel. Tooltips now fade away gently instead of blinking out, buttons and links glide into their hover colors, and in a narrow window the `uncommitted` count shrinks to just its number so your project name stays readable.",
    ],
  },
  {
    version: "0.73.1",
    date: "2026-09-30",
    items: [
      "`GPT-6.1 Sol` now works when you sign in with your ChatGPT account. OpenAI only hands it out to the newest Codex apps, so I brought GG Coder right up to date. Your new default model is ready to roll.",
    ],
  },
  {
    version: "0.73.0",
    date: "2026-09-30",
    items: [
      "Meet `GG Motion`, my brand new video studio. Hit the Motion button on the home screen, describe the video you want, and it plans, designs and renders a real `MP4` for you with its own fonts, music and sound effects. It's still a work in progress, so expect it to keep getting better with every update. For the best results, switch to `Thinking max`: it takes longer, but the videos come out noticeably better.",
      "Fresh brains just landed. `GPT-6.1 Sol` is the new OpenAI default and `Claude Sonnet 5.5` takes over for Anthropic, both sharper than the models they replace. Just pick them and go.",
      "Helpers that report back honestly. When a helper agent got stuck partway through a task, its half-finished notes could come back looking like a finished answer. Now a stuck helper clearly reports that it failed, so the main agent never builds on work that didn't happen.",
    ],
  },
  {
    version: "0.72.1",
    date: "2026-09-28",
    items: [
      "The `Radio` is ready the moment GG Coder opens. I fixed a startup hiccup where it could ask for your stations before the app had fully woken up, so your music is there from the very first click.",
      "Typing and sending feels smoother. I tidied up how the chat box resizes itself, so it glides to the right size without tripping over its own feet every time you hit send.",
    ],
  },
  {
    version: "0.72.0",
    date: "2026-09-28",
    items: [
      "Your home screen now moves. I added a living `dithered wave` background that drifts behind your projects and pauses whenever the window is out of focus, so it never burns your battery. Not your vibe? Turn it off under Settings, Effects.",
      "Settings got a proper home. Instead of a cramped popup, you now get a full `Settings` screen with tabs for General, AI Providers, Remote, MCP and Steroids, and a tab bar that glides smoothly between them.",
      "The whole app got a fresh coat of paint. I swapped in a crisper icon set, restyled the sign-in screen, and polished menus, popups and notifications so everything feels cleaner and more consistent.",
    ],
  },
  {
    version: "0.71.0",
    date: "2026-09-28",
    items: [
      "Four fresh brains just landed in your model picker. Sign in with Kimi and you get `Kimi K2.8 Preview` with a huge 1M memory and video support, `DeepSeek V4.1 Flash` can now look at your screenshots, Sakana's new `Fugu Max` joins the lineup, and OpenRouter now starts on the mighty `Qwen3.8 Max`. Pick the one that fits the job and keep right on going.",
      "Your Kimi sign-in now stays fresh on its own. When your login quietly expired, the new Kimi model could fail out of nowhere. I made it renew in the background, so you just keep chatting.",
      "GG Coder stops nagging you after simple housekeeping. Quick commands like `git status` could trick it into thinking your work still needed re-checking. I taught it the difference, so it only asks for proof when something actually changed.",
    ],
  },
  {
    version: "0.70.5",
    date: "2026-09-27",
    items: [
      "Big edits and deep thinking now go all the way through. The AI used to get cut off halfway through writing a large file, then start over and hit the same wall again. I gave big file edits up to `5 minutes` of quiet and deep thinking up to `10 minutes`, so your biggest changes land on the first try. If a retry does happen after a long wait, I now show it on screen instead of hiding it.",
    ],
  },
  {
    version: "0.70.4",
    date: "2026-09-26",
    items: [
      "No more blank screens when the AI asks you a few quick questions. When a question card had two or more `Yes / No` questions, the whole window could go empty. I fixed the root cause, and now the app sets aside any card it can't draw instead of wiping your screen. Your sessions stay right where you left them.",
    ],
  },
  {
    version: "0.70.3",
    date: "2026-09-23",
    items: [
      "Your network rules stay in charge even while a page is loading. I made `web fetch` and `web search` stop when you block their destination, instead of letting an already-started request slip through.",
      "No more accidental double moves. If the AI repeats the exact same `tool call` in one response, I run it once, but I still let it retry when your task actually changes.",
      "A command that never started now says so. I fixed `shell` launch failures so you and the AI see the error right away instead of a result that looks successful.",
    ],
  },
  {
    version: "0.70.2",
    date: "2026-09-23",
    items: [
      "GG Coder feels alive now. Your messages rise into the chat, tool steps slide in as they run, popups and menus fade away instead of vanishing, and every screen change glides with a soft `crossfade`. Hit `Show full output` on a long code block and it grows open smoothly instead of jumping.",
      "Reviewing a plan is a proper moment now. The `YOUR PLAN` banner draws itself in line by line, your plan rises in underneath, and a stray Enter can never approve it by accident. It's fully keyboard friendly, so Tab stays right where your decision is.",
      "Errors wait for you now. They stay on screen until you close them, and any notice holds still while you hover it, so nothing important slips past while you're looking away.",
      "A calmer, cleaner look. The top bar keeps `/commit` as the one standout action, Ken's replies read in easy normal text with his signature teal stripe, and your project list is tidier with neat, lined-up times.",
    ],
  },
  {
    version: "0.70.1",
    date: "2026-09-23",
    items: [
      "Every button now tells you what it does. I built slick new `tooltips` across the whole app that actually show up on Mac, pop in instantly as you glide between buttons, and never appear when you didn't ask for them.",
      "GG Coder got a serious polish pass. Faint grey text is crisper and easier on the eyes, menus and popups now float in smoothly, and keyboard users get a clear `focus ring` so you always know where you are. Got `Reduce Motion` switched on? I calm every animation down for you now.",
      "Squeeze your windows as small as you like. At narrow sizes the header buttons neatly wrap instead of sliding off the edge, your issue and PR counts stay fully readable, and the logo shrinks to fit.",
    ],
  },
  {
    version: "0.70.0",
    date: "2026-09-23",
    items: [
      "OpenAI's brand new `GPT-6 Sol` and `GPT-6 Luna` just landed. Sol is your new OpenAI default, a serious coder that climbs all the way to `ultra` effort, and Luna is the lightning-fast, dirt-cheap sidekick I now hand your helper agents. Both read screenshots and remember a huge amount of your project at once.",
      "Your secrets are safer than ever. I hide API keys and passwords from the AI, and now I also make sure it can never accidentally overwrite a real key in your files with the hidden placeholder it was shown. Your `.env` stays exactly as you left it.",
    ],
  },
  {
    version: "0.69.0",
    date: "2026-09-23",
    items: [
      "`Claude Opus 5.5` just landed and I made it the flagship Anthropic pick. Anthropic built it for exactly the long coding sessions we live in, it thinks adaptively at every effort level up to `max`, and it dropped `20%` off the price at `$4/$20` per million tokens. Pick it in the model menu and it just works.",
    ],
  },
  {
    version: "0.68.0",
    date: "2026-09-22",
    items: [
      "`Grok 4.7` is here and it's your new default on xAI. xAI built it for exactly what we do: hours of coding, agents that don't wander, and deep research. Same huge `500K` context and price as before, plus a new extra-deep `xhigh` thinking mode for the gnarliest problems.",
      "Xiaomi's whole `MiMo-V2.6` family just landed. `MiMo-V2.6-Pro` now reads screenshots and watches video clips right alongside your code, the bargain `MiMo-V2.6-Flash` quietly handles the quick lookups so your bill stays tiny, and `UltraSpeed` returns when you want raw pace.",
    ],
  },
  {
    version: "0.67.1",
    date: "2026-09-22",
    items: [
      "Long sessions just stay fast now. I taught the engine to slim a conversation down on a smart per-model budget before it ever gets heavy, so that sluggish crawl an hour into a big task is gone. A task that took `60 minutes` now finishes in around `10`.",
      "No more phantom stalls on big prompts. The engine used to give up after `45 seconds` and restart from scratch; now it waits as long as the work actually needs, so you see far fewer random pauses and retries mid-task.",
    ],
  },
  {
    version: "0.67.0",
    date: "2026-09-22",
    items: [
      "Ask for UI and get the real thing. Your agent can now browse `Bklit` and `Kokonutui` for actual components, pull their genuine source into your project, and wire up imports and dependencies for you. No more invented lookalikes. I watched it nail `6 out of 6` fresh builds in testing with the real library code, verbatim.",
      "Animations that behave like an adult. New `Motion` guidance means the agent builds with real animation APIs, honors your `reduced motion` preference, and cleans up its own animation drivers on unmount. Smooth where it should be, still where you need it.",
    ],
  },
  {
    version: "0.66.4",
    date: "2026-09-21",
    items: [
      "Less clutter, more care in the interfaces your agent builds. I tightened the `UI skill` to cut repetitive descriptions, reuse consistent controls, and check `keyboard focus` and `dropdowns` through real interactions instead of relying on screenshots alone.",
    ],
  },
  {
    version: "0.66.3",
    date: "2026-09-21",
    items: [
      "Your agent's scratch files should keep work moving, not hold it up. I fixed temporary-file handling across `macOS`, `Linux`, and `Windows`, so your agent can read, write, and edit its scratch files without getting tripped up by the wrong folder.",
    ],
  },
  {
    version: "0.66.2",
    date: "2026-09-21",
    items: [
      "Your pictures no longer get left behind in connected editors. I fixed missing `screenshots` and `generated images` in `ACP` connections, so you can see them as they arrive and when you reopen a saved chat.",
    ],
  },
  {
    version: "0.66.1",
    date: "2026-09-20",
    items: [
      "Your `activity bar` now tells the story of the request you just made, not the last one. I separated earlier check warnings from fresh answers, gave research and background work clearer finish messages, and stopped blocked checks from leaving you waiting on a review that won't start.",
    ],
  },
  {
    version: "0.66.0",
    date: "2026-09-20",
    items: [
      "Know what's happening without reading the whole chat. I rebuilt the `activity bar` with short, color-coded statuses and smooth transitions, so `Needs you` and `Not verified` stand out even after the work stops.",
      "I tightened `Ken` and `Autopilot` reviews around what you actually asked for. Your latest decisions stay in focus, and reviews check for unfinished work without chasing endless optional improvements.",
      "Your `slash commands` now listen to what you ask this time. I fixed custom instructions getting lost behind template defaults, so your chosen scope and format take priority.",
    ],
  },
  {
    version: "0.65.2",
    date: "2026-09-19",
    items: [
      "Deep-thinking models just got dramatically faster out of the gate. New chats on models like `GPT-6 Astra` no longer start at maximum reasoning, and `plan mode` caps its deep thinking, so you get answers sooner and burn far less of your usage.",
      "Your next message no longer waits for housekeeping. I moved context compaction into the background so it tidies up while you read the answer, which keeps long conversations snappy instead of pausing your next prompt.",
    ],
  },
  {
    version: "0.65.1",
    date: "2026-09-16",
    items: [
      "Get the answer without digging through a checklist. I rewrote how `GG Coder` replies so you get a clear takeaway first, followed by a natural explanation that fits your question or coding task.",
      "Changed your mind about a queued message? I fixed `queue cancellation` so older updates stay out of your way and cancelling one of two identical messages removes the right one. Your chat stays in step with what is actually waiting to run.",
    ],
  },
  {
    version: "0.65.0",
    date: "2026-09-15",
    items: [
      "Your buttons, your style. I added `GG UI` under `Settings > Effects` so you can switch between the metallic finish and the original look, with your choice remembered across restarts and windows. I also fixed those doubled edges when you zoom, so the shine stays neatly on your buttons.",
    ],
  },
  {
    version: "0.64.5",
    date: "2026-09-15",
    items: [
      "I fixed the desktop effects that went missing after the last update. Your input's animated glow is back, and the metal finish on `Send`, `Enhance?`, and your New and Commit buttons follows their rounded edges instead of spilling into square corners.",
    ],
  },
  {
    version: "0.64.4",
    date: "2026-09-15",
    items: [
      "You can spot active work at a glance now. I gave `Agent is working…` and `Ken` animated orbs and shimmering labels, plus a moving glow around your input and `Stop` button while the action happens.",
      "I gave `Send`, `Enhance?`, and your New and Commit actions a liquid-metal finish. Your New and Commit buttons keep their familiar colors, with a little extra shine where you reach most.",
    ],
  },
  {
    version: "0.64.3",
    date: "2026-09-15",
    items: [
      "I refreshed `GG Coder`'s AI and voice engines and trimmed the code it ships with. Your desktop app and command-line tools get the same updated engine, with no new workflows to learn.",
    ],
  },
  {
    version: "0.64.2",
    date: "2026-09-14",
    items: [
      "A little housekeeping for your `GG Coder`. I refreshed the desktop foundations in this update, with no new buttons or workflows for you to learn.",
    ],
  },
  {
    version: "0.64.1",
    date: "2026-09-13",
    items: [
      "Your `OpenAI` chats now get a second chance when the dreaded `encrypted content` error strikes. I added an automatic recovery attempt that keeps your messages and tool results intact, so you can get back to building without starting over.",
    ],
  },
  {
    version: "0.64.0",
    date: "2026-09-12",
    items: [
      "Your existing projects now get a dedicated `refactoring` skill. I built in guidance for small, test-checked changes and older code without tests, so you can ask for a cleanup with clearer safeguards around what already works.",
      "Tell GG Coder what matters before shrinking a long conversation. I added `/compact [focus]` so you can name the decisions or topics you want the summary to prioritize, instead of leaving that choice entirely to the agent.",
    ],
  },
  {
    version: "0.63.4",
    date: "2026-09-12",
    items: [
      "Long sessions just got smarter about the code you're fixing. When your tests fail, the agent now keeps every failing test name in its memory even after the conversation gets compacted, and drops each one the moment it goes green. No more lost bugs resurfacing or chasing failures you already fixed. In my measurements that's `100%` of failing tests remembered where the old memory lost `1 in 6`.",
    ],
  },
  {
    version: "0.63.3",
    date: "2026-09-11",
    items: [
      "I fixed a sneaky edit bug that could corrupt your code. Global `replace_all` edits now replace each match exactly once, so you stop seeing duplicate properties or half-finished changes that leave the agent chasing `TypeScript` errors it created itself. Fewer repair loops, cleaner diffs, faster finishes.",
      "Your chat stays clean while the agent works. I pulled the raw post-edit diagnostic dumps out of the conversation, so edits that check out no longer spray gray error walls mid-reply. The agent still sees every real problem and fixes it, you just read the result instead of the noise.",
    ],
  },
  {
    version: "0.63.2",
    date: "2026-09-11",
    items: [
      "Know where you stand without reading the whole reply. I made your agent lead with a clear status like `DONE`, `NOT FIXED`, or `NEEDS APPROVAL`, followed by what you need to do next. Finished work, remaining limits, and updates still waiting to ship no longer get buried.",
      "I cut another source of repeat `verification` interruptions. Your agent now keeps credit for completed checks when a follow-up command leaves your code untouched, without treating that follow-up as proof of fresh checks.",
      "No more chasing an image setting that cannot deliver. I made `Flare` and `Sunburst` explain up front that `transparent backgrounds` are currently unavailable through your ChatGPT connection, instead of retrying the same failed request or quietly giving you an opaque image.",
    ],
  },
  {
    version: "0.63.1",
    date: "2026-09-11",
    items: [
      "I cut the repeat interruptions from `verification` and `Autopilot`, so your agent can keep moving instead of proving the same work again. Background checks and builds that leave your code unchanged now get the credit they earned, while real errors still get caught. Progress notices show what is actually happening, without pretending every edit is the finish line.",
    ],
  },
  {
    version: "0.63.0",
    date: "2026-09-09",
    items: [
      "Your image toolbox just leveled up. I added `GPT Image 2.5 Flare` for fast creation and `Sunburst` for precise edits, plus `transparent backgrounds` so you can make artwork ready to drop into your project.",
      "Your words, sharpened without changing the mission. I tuned the `Prompt Enhancer` to keep your questions, details, and boundaries intact while respecting your selected model's settings. If a rewrite comes back empty or cut short, your original draft stays safe.",
      "Less stop-start while your agent codes. I moved `edit checks` into the background and streamlined `verification` follow-ups, so you get smoother progress and a final answer about your task, not a detour about the checks.",
      "No more waiting for a running preview to shut down. I fixed `dev-server readiness` waits so your agent can check the page when it is ready and leave the server running for you.",
    ],
  },
  {
    version: "0.62.1",
    date: "2026-09-08",
    items: [
      "Stay in your flow across windows and the `CLI`. I fixed a sneaky login glitch that could leave one session using an old login after another refreshed it, so you get fewer surprise interruptions.",
      "A little less baggage every time you open `GG Coder`. I moved `What's new` out of your workspace's startup load and stopped hidden input animations from ticking away, so the app does less busywork while you focus elsewhere.",
    ],
  },
  {
    version: "0.62.0",
    date: "2026-09-07",
    items: [
      "Big coding jobs now get a fresh pair of eyes. I gave `Ideal` an independent reviewer that reads your changes without the original agent's excuses, then sends real issues back for another pass before you get the final answer.",
      "Less spinning, more progress. I upgraded `loop detection` to spot failed retries even when the agent keeps changing the wording, so it can try a genuinely different approach. Your next prompt gets a clean slate, not yesterday's warning.",
      "Ask a question and get an answer, not a surprise testing detour. I stopped unfinished checks from dragging `Hook engaged` into your question-only turns, and made verification explain exactly why a check did not count.",
    ],
  },
  {
    version: "0.61.2",
    date: "2026-09-07",
    items: [
      "I killed the phantom `Hook engaged` interruptions. Ask a plain question right after opening the app and your answer now streams untouched, because verified work stays verified and checks piped through `tail` finally count as proof.",
      "A red test suite can never dress up as green again. Every command now runs with `pipefail`, so piping tests through `tail` still surfaces the failure and the agent has to actually fix it.",
      "No more endless `a check failed` loops. One stale failure no longer blocks every later green run: any fresh passing check on newer code clears the slate.",
      "Follow-up re-checks now answer in `one line`, not a wall. After a tiny change the agent confirms with a short delta instead of re-printing the whole checklist you already read.",
    ],
  },
  {
    version: "0.61.1",
    date: "2026-09-06",
    items: [
      "Your `CI` chip now tells the whole story at a glance. While jobs run it shimmers with quiet suspense, then settles to calm `green` on a pass or honest `red` the moment something breaks. No more guessing.",
      "Agents on `OpenAI` got sharper hands. I made every tool call ship in a strictly validated shape, so fewer calls bounce back with malformed arguments. That means fewer retries and less waiting for you.",
    ],
  },
  {
    version: "0.61.0",
    date: "2026-09-06",
    items: [
      "Stop hopping between tabs to see if your build passed. I brought live `CI` counts into your title bar: green clears after `10 seconds`, red stays until you dismiss it, and one click opens `GitHub Actions`.",
      "Passing tests should count, not cause a scare. I fixed checks that start with `git status` and stopped unfinished verification from masquerading as an app crash. You get `Unverified` when more checking is needed, not a bogus bug report.",
    ],
  },
  {
    version: "0.60.1",
    date: "2026-09-06",
    items: [
      "A green light should mean something. I tightened `Autopilot` so failed or unfinished checks stay `Unverified`, even after you reopen a chat.",
      "No more vanishing caveats. I kept `Steroids` review warnings in your chat history, so you can see when a review lacked a real-code cross-check.",
    ],
  },
  {
    version: "0.60.0",
    date: "2026-09-05",
    items: [
      "More models for you to try. I added `Gemini 3.8 Flash`, `Gemini 3.5 Flash Lite`, and experimental `DeepSeek V4 Flash Vision` to the picker. The new Gemini options still depend on Google enabling access for your account, so your working default stays put.",
      "Show `Qwen3.6-Plus` what you mean. I unlocked image and video input through `OpenRouter`, so you can bring screenshots and clips into the conversation instead of describing everything by hand.",
      "Your thinking controls now do what they promise. I lined up `DeepSeek` with its real reasoning levels and unlocked `max` for `Fugu Ultra`, so you can choose how hard they work on your problem.",
      "Long local chats have a better safety net. I made GG Coder respect the memory you actually gave `Ollama` or `LM Studio`, not the model's advertised maximum, so it can summarize before your loaded model runs out of room.",
    ],
  },
  {
    version: "0.59.1",
    date: "2026-09-05",
    items: [
      "The `Prompt Enhancer` is back on `GPT-6 Astra` and the whole `GPT-5.6` family. OpenAI's newest models refuse to run with thinking fully off, which was bouncing the enhancer and blanking the screen. I gave them a proper reasoning floor, and if anything ever fails again your draft stays put with a clear message instead of a white window.",
      "`Autopilot` on the new OpenAI models works again too, same fix. And the misleading warning that your ChatGPT account could not use a model is gone: I only show it when OpenAI actually says so.",
    ],
  },
  {
    version: "0.59.0",
    date: "2026-09-05",
    items: [
      "`GPT-6 Astra` actually runs now. OpenAI quietly gates Astra behind a newer client handshake, so the first build got bounced with a cryptic error. I upgraded the handshake, and Astra answers on your ChatGPT login with the full reasoning dial up to `ultra`. I also retired `GPT-5.5` from the picker so your OpenAI list is just the current lineup.",
      "Error messages finally talk to you like an app, not a terminal. Every provider hint now tells you to use the model selector or update GG Coder, never to upgrade some CLI you have never seen. The `AI Providers` sign-in page lists the real models for every provider too, Astra and Fable 5.1 included.",
      "Two chats compacting at the same moment on Windows could trip over each other. I fixed the lock so they take turns cleanly, and a real permission problem now surfaces instead of hanging forever.",
    ],
  },
  {
    version: "0.58.0",
    date: "2026-09-05",
    items: [
      "`GPT-6 Astra` is here, the day OpenAI shipped it. Pick it from the model selector with your ChatGPT login and you get OpenAI's most capable model yet, with a `1M` token memory and the full reasoning dial from low all the way up to `ultra`, where it proactively splits big jobs across helper agents and runs them in parallel. I wired it into the same caching and streaming path as the 5.6 family, so it feels instant from the first message. Astra is still rolling out on OpenAI's side, so if your account is not in yet, GG Coder tells you plainly and points you at what works today.",
    ],
  },
  {
    version: "0.57.5",
    date: "2026-09-04",
    items: [
      "Squashed a crash that could take the whole app down. If GG Coder tried to run a command in the background and the program behind it was not installed, the failure escaped and killed everything instead of being reported. Now it just tells you the command could not start and carries on like nothing happened.",
    ],
  },
  {
    version: "0.57.4",
    date: "2026-09-04",
    items: [
      "No more watching GG Coder nap. When it starts a build, a test run or an install in the background, it used to guess how long that would take and just sleep, sometimes a full `30 seconds` after the job already finished. Now it waits on the real finish line and picks straight back up the moment your command is done, so long jobs feel dramatically snappier and it can no longer talk itself into an idle loop.",
    ],
  },
  {
    version: "0.57.3",
    date: "2026-09-03",
    items: [
      "Every question GG Coder asks you now fits neatly in its card. Long options used to spill off the right edge of the chat and get cut in half, so you were picking between answers you could not fully read. Now they wrap cleanly, the `Recommended` tag stays pinned where it belongs, and nothing hides past the edge no matter how narrow your window is.",
      "I refreshed the engine room under the app and made the Windows build tell me the truth when something goes wrong. You get the same GG Coder, on fresher parts, with one more class of startup crash caught before it can ever reach you.",
    ],
  },
  {
    version: "0.57.2",
    date: "2026-09-03",
    items: [
      "GG Coder now builds from proof, not memory. Before it plans or writes anything nontrivial, it checks `Agent Steroids`, your local library of real, current open-source code, and copies the patterns that actually ship. If your library has no match, it goes and finds the right repos, asks you once, indexes them, and then builds from what it read. I ran it `16` times back to back on `GLM-5.3` to make sure it never skips this step. And if you have not installed Steroids yet, it will tell you exactly where the button is.",
    ],
  },
  {
    version: "0.57.1",
    date: "2026-09-03",
    items: [
      "Your Mac can breathe again. A user sent me a profile showing GG Coder's graphics process chewing `468%` CPU with `7` windows open, and I found the culprit: the ambient glow behind every window was being re-blurred by hand on every single repaint, cursor blink included. I rebuilt the glow so it costs almost nothing, keeps its soft look, and still shifts colour per window. Same vibe, a fraction of the power.",
    ],
  },
  {
    version: "0.57.0",
    date: "2026-09-02",
    items: [
      "Your agent stops writing last year's code. I plugged in `Agent Steroids`: a corpus of real, current open-source repos on your own disk that it reads before it writes, offline and with no rate limits. Hit the new `Steroids` button on Home to install it in one click, then run `/steroids` and I profile your project, hunt down the repos that match it, and index only the ones you pick.",
      "GG Coder now knows which platform CLIs you already have. It spots `31` tools like `railway`, `vercel` and `gh` in your project and drives them for logs, deploys and env vars instead of sending you off to a dashboard.",
      "Background windows finally sit still. Every decorative animation and canvas loop pauses the moment a window loses focus, so a stack of open projects no longer burns CPU and battery while you work in one of them.",
    ],
  },
  {
    version: "0.56.0",
    date: "2026-09-02",
    items: [
      "`Claude Fable 5.1` just landed and it is yours right now. Anthropic's newest and sharpest model, with a `1 million` token memory and thinking that dials itself up when the problem gets hard. Pick it in the model selector and go.",
      "The connect screen finally tells you the truth about what you are signing into. Every provider now lists the exact models you get, so `Z.AI` shows its Flash sibling and `OpenRouter` names the model it actually runs instead of hiding behind a label.",
    ],
  },
  {
    version: "0.55.5",
    date: "2026-09-02",
    items: [
      "Every question I ask you now looks the same: one clean stack of options, whatever I am asking. No chips on one question and rows on the next, no stray `Something else` link, no send button to hunt for. Answer in any order, change an early pick while you think about the rest, and the last answer sends it.",
      "Flipping `Autopilot` on and off finally feels as good as it sounds. The blocky sign and the flat black slab behind it are gone, replaced by one calm glowing line over your chat, and I muted the loud toggle chimes.",
      "Your files stay exactly where you put them. A repo can no longer hide a shortcut in a folder and trick me into writing outside your project, into things like `~/.ssh` or your shell config. If something does get blocked, I now tell you precisely which path redirected where.",
      "Hand me a new folder mid-chat and I actually know about it. `/add-dir` used to go unheard in my sessions, so I would turn around and refuse to work in the very folder you just gave me.",
    ],
  },
  {
    version: "0.55.4",
    date: "2026-08-31",
    items: [
      "No more double answers. When I double-check my own work before replying, my rough first draft used to slip onto the screen and sit there right above the polished one. Now you only ever see the final answer, and I stop repeating the same `reviewing` notice over and over while I dig through the files.",
    ],
  },
  {
    version: "0.55.3",
    date: "2026-08-29",
    items: [
      "You can now ignore my question and just tell me what you actually want. Typing your own reply instead of tapping an option used to leave me frozen for up to `10 minutes` before I even read it. Now your message reaches me instantly, the question card clears itself out of the way, and the chat holds perfectly still while it goes.",
    ],
  },
  {
    version: "0.55.2",
    date: "2026-08-29",
    items: [
      "My questions are clickable again. I had started slipping them back into the reply as a line of text, so you were stuck typing out an answer to something that should take one tap. Now every question I end on, even a casual `want me to also do this?`, opens the real question band with the options ready to pick.",
    ],
  },
  {
    version: "0.55.1",
    date: "2026-08-29",
    items: [
      "Your chat box finally sits still. Type all the way to the edge of the first line and it used to bounce up and down on every keystroke, yanking the text out from under your eyes. I taught it to make up its mind once and hold, so writing long prompts is calm again.",
      "The bar along the bottom feels smoother to use. Hovering `Thinking` or a model name no longer slaps an underline on it. The text just warms up brightly under your cursor and stays exactly where it is, so nothing twitches while you aim.",
    ],
  },
  {
    version: "0.55.0",
    date: "2026-08-29",
    items: [
      "I can finally just ask you a question. When I hit a real fork in the road, a question band opens right inside the reply with the options laid out, and I wait on your call instead of guessing and getting it wrong. Click an option, press its number, or hit `Something else` and type your own answer straight into the composer. No more coming back to find I picked the thing you did not want.",
      "GG Coder got a new look. Deeper, near black surfaces, a soft periwinkle accent, and a gentle glow that shifts with every window so no two ever feel like the same template. The glow also breathes while I work, so you can tell I am busy from across the room without reading a word.",
      "The composer feels like a real writing space now. `Send` lives in its own round button that becomes stop the instant I start running, and the box grows with your draft instead of jumping around under your cursor. I also dropped the bundled fonts for the ones your system already loves, so there is less to ship and less to load.",
    ],
  },
  {
    version: "0.54.0",
    date: "2026-08-28",
    items: [
      "My replies flow onto the screen now instead of stuttering. Text used to land in whatever clumps the network delivered, so it read like a typewriter with hiccups. I set my own steady pace and softly fade in each word as it arrives, so watching me work feels smooth no matter how fast the model bursts.",
      "`GLM-5.3-Flash` just joined the lineup. It reads your images natively, keeps the full `1M` context and the top thinking ceiling, and costs about a twentieth of GLM-5.3 with triple the plan quota. I quietly route background work like scouting and summaries through it too, so your GLM sessions stretch much further.",
    ],
  },
  {
    version: "0.53.12",
    date: "2026-08-27",
    items: [
      "No new buttons this time, just fresher foundations. I updated the core libraries GG Coder runs on, including `tokio` and `serde`, so the app stays current and steady underneath you while I build the next batch.",
    ],
  },
  {
    version: "0.53.11",
    date: "2026-08-26",
    items: [
      "Open a monster file and the app just shrugs. Reading something enormous could eat all the memory and take down every window at once, wiping out sessions that had nothing to do with it. I cap reads at `20 MB` now and hand back a clean answer instead, so one oversized log never costs you your work.",
      "Hitting stop is genuinely safe now. If you cancelled mid run, I used to report every unfinished step as though it never happened, so a `git push` that had already gone through could quietly fire a second time. I can finally tell never started apart from outcome unknown, and I say which one it was instead of guessing.",
      "A crash costs you far less. When the app went down mid save, the half written line used to swallow your next message with it, so you came back to find your own words missing from the `history`. I stitch that torn line back up on the way in, so the only thing lost is the one that was actually interrupted.",
      "Sneaky files cannot trick me into reading what you never opened. A `symlink` swapped in at the last instant could point me at something private sitting well outside your project. I refuse those at the door now, and I proved it by running the attack on myself first.",
      "Settings is leaner. I pulled the `Agent plugins` section out while it gets rebuilt properly, so there is one less half finished thing in your way.",
    ],
  },
  {
    version: "0.53.10",
    date: "2026-08-26",
    items: [
      "Typing a long prompt is dead steady now. The thread used to twitch up and drift back down on every line that wrapped, exactly the kind of tiny wobble that pulls you out of your thoughts. I made the chat settle in one smooth motion, so the newest message just sits there while you write.",
      "Start a fresh chat and it actually looks fresh. New sessions were opening with the last run's `token` count and timing still sitting under the box, like you had already asked something. That ghost is gone.",
      "You can trust a green check again. If I ever touch a test, a `tsconfig`, or a lint rule while fixing something, I now have to say so outright instead of letting a rigged check pass as proof. I locked my own instructions behind a snapshot too, so nothing about how I think shifts between releases without you seeing it.",
    ],
  },
  {
    version: "0.53.9",
    date: "2026-08-25",
    items: [
      "Write a long, multi-line prompt and your chat stays exactly where it should. Past the `3rd` line break the input box used to creep up and cover the newest messages, so you lost sight of the reply you were answering. Now the thread glides up with every line you add, no matter how long the prompt gets.",
      "Dropping images and videos into chat now works on `Windows` too. Those attachments were quietly vanishing before they ever reached the model. They land properly now, so you get a real answer instead of silence.",
    ],
  },
  {
    version: "0.53.8",
    date: "2026-08-24",
    items: [
      "Drop an image in the chat with a `GLM` model and it finally gets seen. I rewired attachments so they reach the real `zai vision` engine instead of a dead-end name, and gave slow, careful analysis room to breathe by lifting the cutoff from `60s` to `180s`. Big screenshots now come back with real answers instead of a timeout.",
    ],
  },
  {
    version: "0.53.7",
    date: "2026-08-24",
    items: [
      "Downloading models from `Hugging Face` finally just works. Loads of models used to refuse to install, and the ones that did could quietly hand you the wrong file: a vision add-on or a tiny helper model instead of the real thing. I fixed how GG Coder finds and picks the file, then checked it against the `66` most popular model repos. Every single one installs now, and it lands in your model dropdown the moment it finishes.",
      "The download progress is smooth as glass. That percentage and speed readout used to flicker and jump backwards while you watched it. Now it only ever moves forward, in one clean line: `161 MB / 18 GB`, speed, time left. When something does go wrong you get a straight answer, like being told you hit a rate limit and should wait a minute, instead of a wall of terminal gibberish.",
    ],
  },
  {
    version: "0.53.6",
    date: "2026-08-23",
    items: [
      "GG Coder just went on a diet. I found `3.4 MB` of test code riding along inside every install for no reason at all, and cut it clean out. Same power, lighter download, faster updates from here on.",
    ],
  },
  {
    version: "0.53.5",
    date: "2026-08-23",
    items: [
      "A booby-trapped web page can no longer hijack your agent. Attackers hide instructions inside characters that are completely invisible to you, then wait for GG Coder to read them and obey. I now scrub every one of those out of web pages and `MCP` tool results before GG Coder ever sees them, and it tells you when it caught someone trying.",
      "The safety sandbox finally keeps the promise it makes. It used to leave the `Docker` socket reachable by sandboxed commands, which is a straight shot at your whole machine, and on Linux it would quietly run with protections missing while still calling itself safe. Both are shut now, and your dev servers keep working exactly as they always did.",
      "No more hunting bugs you never caused. When GG Coder edits a file it now says plainly whether it `introduced` those errors or whether they were `already present`, so you stop chasing ghosts through code that was never the problem.",
      "Long sessions stop dying on you. When a provider rejects a request for being too big, GG Coder now learns the real limit and quietly fits inside it for the next `24 hours` instead of failing the exact same way on every turn after.",
    ],
  },
  {
    version: "0.53.4",
    date: "2026-08-23",
    items: [
      "GG Coder gets to the point now. Its answers had quietly grown into walls of text you stopped reading, because the length limit let bullet lists slide straight past it. I closed that loophole with one hard `120 word` budget nothing escapes, capped every bullet at a single line, and told it to skip the file names and jargon unless you actually need to open something. Same answers, a third of the reading.",
      "`Ken` now catches bad plans before a single line gets written. He used to wave through anything that looked reasonable, so a wonky design only showed itself once the code existed and cost you real time to unpick. Now he asks what you would ask: does every step deserve to be there, is anything split in the wrong place, does that order actually matter, and what happens on the paths nobody thought about. He still refuses to nitpick taste, so he only speaks up when something is genuinely off.",
    ],
  },
  {
    version: "0.53.3",
    date: "2026-08-23",
    items: [
      "`Autopilot` is back, and it is bulletproof. Yesterday's build had a bug that killed every single review the instant it started, so Ken never got to check your work and you just got an error. I found it, crushed it, and locked it down with a test so it can never come back.",
      "Your settings no longer lie to you mid task. The `Ken` model picker and the `Thinking` level looked clickable while GG Coder was working, but changing them did nothing to the run you were watching. Now they dim politely and tell you exactly why, so what you see is always what you get.",
    ],
  },
  {
    version: "0.53.2",
    date: "2026-08-23",
    items: [
      "GG Coder stops repeating itself at the end of a task. It used to hand you an answer, quietly send itself back to work, then hand you a second and even a third version of the same thing. Now you get one answer, once, and a clear `Hook engaged` note whenever it goes back to double-check its work.",
      "Answers land a lot faster too. GG Coder ran your tests with commands like `cd project && npm test` and then failed to notice it had run them at all, so it kept re-checking work it had already proven. That blind spot is gone, and the wait at the end of every task went with it.",
    ],
  },
  {
    version: "0.53.1",
    date: "2026-08-21",
    items: [
      "Your model picker never gets stuck again. If the model list lost a race while the app was booting, the dropdown could stay greyed out for the whole session with no way back. Now I retry until it loads, and if it ever is locked I tell you exactly why instead of just ignoring your click.",
      "Windows just got a lot smoother. I taught GG Coder to read the `Git Bash` style paths Windows hands back, so files it finds are files it can actually open. No more mystery failures on paths that looked perfectly fine.",
      "Reading the web is now dramatically cheaper. The new `outline` mode turns a page into a tight numbered map and follows links by number, cutting a six page research run from `16,402` tokens down to `1,936`. That is money straight back in your pocket.",
      "I hardened the sandbox. A sneaky repo could plant a shortcut in a cache folder and trick a later run into handing over write access to your whole machine, including your `SSH` keys. That door is now shut and locked.",
    ],
  },
  {
    version: "0.53.0",
    date: "2026-08-21",
    items: [
      "You can now fill your machine with models without leaving the app. Hit the new `Hugging Face` tile on the Connect page, search anything, click once, and I download it straight into `Ollama` with a live progress bar you can cancel. Fresh models appear in your picker instantly, no restart.",
      "Three heavyweights joined the roster: `Grok 4.6` with a new extra-deep thinking mode, `Gemini 3.7 Flash` at a full `1M` context, and the stable `DeepSeek V4 Pro 0813` build.",
      "Hugging Face accounts now plug in directly. One token unlocks hosted `Qwen3 Coder 480B` and `GPT-OSS 120B` with zero setup.",
      "The Connect page got a strict diet. One clean `Ollama` tile with its real logo, one-line descriptions everywhere, and none of the dead servers nobody used.",
    ],
  },
  {
    version: "0.52.0",
    date: "2026-08-20",
    items: [
      "New projects now launch fully loaded. Hit `Initialize Git` and I create your GitHub repo plus a hardened `CI` pipeline, `Dependabot` updates, branch protection, and an `AGENTS.md`, all matched to your exact stack. Any language, one click, zero config.",
      "Existing repos got a fast pass too. The new `/setup-ci` command audits what you already have or generates it fresh: leaner runners, quicker builds, tighter security. I even collapse expensive matrix legs and cancel stale runs so your CI bill stays tiny.",
    ],
  },
  {
    version: "0.51.0",
    date: "2026-08-19",
    items: [
      "GG Coder just got five new built-in superpowers, and they switch on by themselves. When a plan is fuzzy it reaches for `clarify`, builds test-first with `tdd` when you ask for it, chases stubborn bugs from red repro to real fix with `root-cause`, keeps your project's vocabulary tight with `shared-language`, and checks both what you asked for and how well it's built with `code-review`. No setup, no config, they just show up when the work needs them.",
      "It asks you better questions, way less often. I taught it the difference between facts and decisions: facts it now digs up on its own, and real decisions come to you as one batched list with a recommended answer next to each. The one-question-at-a-time interrogation drip is dead.",
    ],
  },
  {
    version: "0.50.3",
    date: "2026-08-18",
    items: [
      "GG Coder got a fresh set of guardrails, and it shows. It now treats your git history like the precious thing it is: no surprise commits, no force pushes, and it stops to ask instead of touching changes it doesn't recognize. It also refuses to make a failing test pass by weakening it, reproduces a bug before fixing it, and knows the difference between you asking a question and asking for a fix.",
      "The `kencode` superpower is now front and center. When building something nontrivial, GG Coder reaches for real code from `millions of GitHub repos` to see how it's actually done before writing a single line, instead of guessing from memory.",
    ],
  },
  {
    version: "0.50.2",
    date: "2026-08-18",
    items: [
      "GG Coder just dropped `120 MB` of dead weight. I found the installer quietly shipping a pile of files nothing ever reads and cut every last one, so each download is smaller and the app takes up way less room on your disk. Same power, way lighter on its feet.",
    ],
  },
  {
    version: "0.50.1",
    date: "2026-08-17",
    items: [
      "Big cleanup runs no longer stop dead halfway. I caught the `lean` specialist shutting down the very engine it runs inside, taking your session with it mid-task, and taught it to never touch its own host again. Long jobs now run to the end, every time.",
    ],
  },
  {
    version: "0.50.0",
    date: "2026-08-17",
    items: [
      "Two new specialists joined the crew. `lean` hunts down slow loads, memory leaks, and zombie processes in any stack, so everything I build stays fast and light. `durable` makes sure one bad migration or runaway script can't wipe you out, with verified backups and a guard on every destructive operation.",
      "The whole team got more proactive. Skills like `bulletproof` and the new duo now engage while I'm building, not just when you ask for a checkup, so the right patterns land from the very first line. Less rework, fewer surprises, better software.",
    ],
  },
  {
    version: "0.49.0",
    date: "2026-08-17",
    items: [
      "Finished now means proven. If the agent edits code, it literally cannot wrap up until it has run the tests or the typecheck after the last change, so `done` means `verified`, not `trust me`.",
      "Background builds stopped needing babysitters. The agent now gets woken the instant a build prints an `error`, a dev server says `listening`, or a task goes quiet on its own, instead of checking every few seconds. Faster reactions, fewer wasted turns, smaller bills.",
      "`Plan mode` got real teeth. Destructive commands like `git branch -D` and `find -delete` used to sneak past the read-only guard wearing a harmless disguise. I shut every door I could find, including sneaky flag clusters like `sort -ro`.",
    ],
  },
  {
    version: "0.48.3",
    date: "2026-08-17",
    items: [
      "Armor under the hood. I added release guardrails that prove prompt caching and session replay stay intact on every build, so long chats keep hitting the cache and cost less, and a resumed chat always replays exactly what really happened. Every release now clears `2,400+` automated checks before it reaches you.",
    ],
  },
  {
    version: "0.48.2",
    date: "2026-08-15",
    items: [
      "No more prompts that just vanish into thin air. Once in a while a model would come back with literally nothing, and GG Coder would quietly stop like nothing happened, leaving you staring at a dead chat. Now I retry it for you, and if the model truly ghosts, you get a clear `empty response` warning instead of silence. Even better, that blank reply used to poison the whole session so every message after it came back empty too. That is gone for good.",
    ],
  },
  {
    version: "0.48.1",
    date: "2026-08-15",
    items: [
      "Edits that used to kill a run now recover on the spot. Roughly `1%` of file edits came back garbled, and GG Coder would resend the exact same broken payload until `three strikes` ended your whole turn. I made the error tell it precisely what broke, so a long task stops collapsing seconds from the finish line.",
    ],
  },
  {
    version: "0.48.0",
    date: "2026-08-15",
    items: [
      "`GLM-5.3` just landed and it is a monster at coding. Z.AI says it is `50%` better at code than the model it replaces, and it is the strongest open model out there right now on real terminal work. I made it the one and only GLM you get, so picking a weaker sibling by accident is no longer a thing. Same `1M` context, same login, way more firepower.",
      "GLM thinking levels are finally real. Every level you picked used to secretly run at full blast, burning your quota and your patience on questions that never needed it. Now `low` truly is a quick think and `max` truly is a deep one, so you can spend big on the hard stuff and fly through the easy stuff. Nothing gets slower by default, you just got the dial you thought you already had.",
    ],
  },
  {
    version: "0.47.4",
    date: "2026-08-14",
    items: [
      "GG Coder now writes dramatically less code to do the exact same job. I taught it to think like a lazy senior dev getting paged at 3am: reuse what your repo already has, reach for the standard library, never bolt on a dependency for something a few lines can do. I benchmarked it head to head against the old brain with every single result executed against real tests, and it holds a `100%` pass rate while shipping `50-76%` less code and up to `38%` fewer output tokens. Smaller diffs, cheaper runs, far less to review. The one thing it will never trim is your safety net: validation, error handling, security and accessibility stay untouchable.",
      "No more watching an answer appear and then vanish. When GG Coder decides to double check its own work, it now knows that before it starts typing, so you only ever see the final reviewed answer land whole. `Zero` ghost drafts.",
      "Your queued messages now glide into the conversation instead of snapping into place, and the view stays pinned to your newest message while everything settles. I also fixed the chat box landing at the wrong height when you zoom with `Cmd +/-` or resize the window.",
    ],
  },
  {
    version: "0.47.3",
    date: "2026-08-13",
    items: [
      "You can now switch the meme GIFs on your home screen on or off whenever you want. Pop into `Settings` and you will find a new toggle right next to the sound effects switch. Your pick sticks across restarts, so your home screen stays exactly how you like it.",
    ],
  },
  {
    version: "0.47.2",
    date: "2026-08-13",
    items: [
      "Your home screen and wake screen no longer choke when you have multiple project windows open. I made each window pause its canvas the moment it loses focus, so only the window you are looking at is doing the work. No more black frames, frozen star fields, or matrix rain bunched into a corner when you restore a minimized window.",
      "Those meme cards on your home screen actually show up now. They were loading from a remote CDN that your app's own security policy blocks, so you were staring at blank cards. I bundled every `GIF` locally so they load instantly every time with zero network calls.",
      "Project-scoped MCP servers just got way less annoying. Adding a server to a repo's `.gg/mcp.json` now trusts that one project automatically. You never have to flip the global `trustProjectMcpServers` toggle and trust every repo on your machine just to use one project's tools.",
    ],
  },
  {
    version: "0.47.1",
    date: "2026-08-13",
    items: [
      "Your agent now has a locked front door. I sealed the internal connection between GG Coder and its engine so no other app or website on your machine can silently drive it, run commands, or touch your keys. What happens in your workspace stays in your workspace.",
      "Opening a project is now safe from booby-trapped repos. A repo's config files can no longer launch commands the moment you open them. If a project needs that kind of power, you flip it on yourself with `trustProjectMcpServers`.",
    ],
  },
  {
    version: "0.47.0",
    date: "2026-08-12",
    items: [
      "Attackers now use AI to find holes in your code at machine speed, so I stopped waiting to be asked about security. The new `bulletproof` skill hardens what you are building while you build it, on whatever you are actually making: a `CLI` tool, a desktop app, an iPhone or Android app, a smart contract, firmware, or an AI pipeline. It ranks by what actually breaks small teams, like a key left in your code or a page that quietly shows one customer another customer's data. And it will never tell you your code is `secure`, because nobody can promise that: you get what was checked, what got fixed, and what is still open.",
      "`/bullet-proof` is gone from your slash menu, and that is the upgrade. It only ever ran when you remembered to type it, which was usually after the risky code already shipped. The skill now shows up on its own the moment you touch a login, an upload, a payment, or a new dependency, and you can still just ask me if something is safe to ship.",
    ],
  },
  {
    version: "0.46.1",
    date: "2026-08-11",
    items: [
      "You never have to hunt for what I need from you again. When I get stuck on something only you can decide, that one question now lands in its own highlighted quote block at the very end of my reply. One question, never five. If you see that block, you know instantly that I am waiting on you.",
      "I stopped burying the answer in a wall of text. My replies now lead with what actually happened, cut the reasoning you cannot act on, and never re-explain something I already told you. Same work, a fraction of the reading.",
      "Jargon now comes with the stakes attached. I still use the real file name, the real command, the real setting, but the first time it shows up I tell you what it actually does or risks in the same breath. You get the precision without needing to know the codebase.",
    ],
  },
  {
    version: "0.46.0",
    date: "2026-08-11",
    items: [
      "Find out what you're legally missing *before* you launch, not after a demand letter. Ask GG Coder if your app is safe to ship and the new `compliance-guard` skill reads your actual code \u2014 your schema, your tracking scripts, your checkout, your uploads \u2014 then tells you what you owe in plain English, fixes what code can fix, and ranks the rest by what really gets small apps sued.",
      "It tells you straight when something can't legally ship. An `AI vet` that prescribes medication, cash prizes for spins, cashing out a wallet balance, cloning someone's voice without asking \u2014 these are licensed or banned, not to-do items, and you get told before the code gets written, with the version you *can* build.",
      "Skills stay out of your way now. They used to jump in whenever a task merely sounded like their topic; they now match the actual work, skip routine changes, and never reload themselves mid-conversation.",
    ],
  },
  {
    version: "0.45.4",
    date: "2026-08-11",
    items: [
      "Long runs stop dying halfway through. If anything else refreshed your login while your agent was working, every remaining turn used to fail with an `authentication error` until you restarted. Now each turn picks up your live credentials, and your windows quit logging each other out.",
      "A slow provider no longer ends your run. `Request timed out` used to escape straight to you as a dead end. Now it quietly replays the turn like any other blip and carries on.",
      "Your `MCP` tools can finally show pictures. A server sending back a screenshot, chart, or rendered diagram used to arrive as `(empty response)`, so your agent saw nothing at all. Those images now go straight to the model, sized to fit.",
      "A small touch up in the title bar: when your provider reports only one usage window, the meter stops pretending to be a button. No phantom hover, no click sound for a press that does nothing.",
    ],
  },
  {
    version: "0.45.3",
    date: "2026-08-10",
    items: [
      "The radio just grew a whole dark side. I added `14` new stations built to drop you into another world while you work: `The Dark Zone` for staring into the abyss, `Cryosleep` for zero-beat deep space, and `Nightride FM` when you want rain on neon. I streamed every single one before shipping it, so nothing in that list is dead air.",
    ],
  },
  {
    version: "0.45.2",
    date: "2026-08-10",
    items: [
      "When your provider or proxy throttles you, you finally see why. Errors buried inside a `200` response used to surface as a mystery stall, then quietly burn `10` retries that re-billed your whole prompt every time. Now the real reason lands straight away and your credits stay yours.",
      "Your conversation stops getting thrown away for no reason. A per-minute token limit used to look like a full context overflow, so your agent would compact your history, lose the thread, and still fail. Now it waits the limit out and picks up right where you left off.",
    ],
  },
  {
    version: "0.45.1",
    date: "2026-08-10",
    items: [
      "Your code map got a serious cleanup. Ask for a file's structure and you get a clean list that reads straight down the file, real declarations only. On one of my own files that took the outline from `89` cluttered entries to the `17` that actually matter.",
      "Now you can just say the name. No hunting for a line number first: give `code_nav` any function or class and it goes straight to where that lives and every place it gets used.",
    ],
  },
  {
    version: "0.45.0",
    date: "2026-08-10",
    items: [
      "Your agent now understands your code the way your editor does. It can `go to definition` and `find all references` across your whole project instead of guessing from text matches. Renames catch every caller and edits land where they should.",
      "Search stopped missing your files. It now looks inside folders like `.github` that it used to skip completely, leaves out the build junk your project already ignores, and runs nearly twice as fast while doing it.",
      "Smart code search finally speaks your language. I taught it `five` more: Python, Go, Rust, Java and C#. Describe what a function does and it finds the right one, even when you cannot recall the name.",
      "Every conversation got cheaper. I stripped out invisible baggage riding along with your requests and cut billed input by `15%` in my testing, and your agent still reaches for every tool it needs.",
    ],
  },
  {
    version: "0.44.0",
    date: "2026-08-09",
    items: [
      "Your agent now has a real crew. `Six` specialists ship with every install: `bee` builds things, `owl` maps your codebase, `researcher` digs through real docs, `worker` opens PRs, plus an auditor and a skeptic for security passes. They arrive ready to go and quietly refresh themselves with each update, so you never get stuck with a stale copy.",
      "Delegated work comes back sharper. Helpers used to get silently dropped onto the cheap model and handed a stripped down brief, so they missed things you would never accept from your main agent. Now they inherit your model by default and keep your project rules, tools, and environment, and I stretched their time budget so long jobs actually finish.",
      "Quitting means quitting. Closing a terminal or hitting `Ctrl+C` no longer leaves a stubborn background process clinging to its port when a slow plugin refuses to let go. Shutdown gets `5` seconds, then it exits for real.",
    ],
  },
  {
    version: "0.43.0",
    date: "2026-08-08",
    items: [
      "You can now sign in to `Grok` with your SuperGrok or `X Premium` subscription. No API key, no per-token bill, just log in and start building. Add a key as well and I will always spend your subscription first, then slide over to the key the moment your plan usage runs dry, and back again once it resets.",
      "Long sessions stay rock solid. I sealed a slow leak that ate system resources every time GG Coder reopened your archived chats, and background logs in `~/.gg` now tidy up after themselves instead of quietly growing on your disk forever.",
    ],
  },
  {
    version: "0.42.0",
    date: "2026-08-08",
    items: [
      "Your rank no longer stops at the top. I stretched the ladder from `50` levels all the way to `1000`, with `145` fresh rank names waiting past Singularity, from Starforge and Voidwalker to Omega and Origin. Every level you already earned stays exactly where it is, so you just keep climbing.",
      "The stat bars on your scorecard actually mean something now. Instead of sitting pinned at full forever, each one chases your next real milestone and empties the moment you smash it. Glance at your card and you can see exactly how close you are to `1K` commits or your next `60` day streak.",
    ],
  },
  {
    version: "0.41.2",
    date: "2026-08-07",
    items: [
      "Your chat window works properly again. My last update tried to get clever about how the conversation is drawn and got it badly wrong: messages went invisible, new replies never appeared, and the spacing at the bottom fell apart. I tore that change back out and put the solid original rendering back, so every message shows up exactly where it should.",
    ],
  },
  {
    version: "0.41.1",
    date: "2026-08-07",
    items: [
      "Killed a nasty crash that could poison a whole conversation. One stray half-emoji, from a model, a long file, or a wild terminal dump, used to make every single message after it bounce with a `Bad Request`, even after a retry or a model switch. I now clean it before it ever leaves your machine, and chats that were already stuck heal themselves on the very next message.",
    ],
  },
  {
    version: "0.41.0",
    date: "2026-08-07",
    items: [
      "Your chat window just got a lot lighter on its feet. I now only draw the part of the conversation you are actually looking at, so a full day of work costs about the same as five minutes of it. My heaviest window dropped from `753 MB` to `380 MB` and the scrolling stayed buttery.",
      "Giant command dumps no longer bury your chat. Anything long now folds into a neat preview with a `Show full output` button, so you skim the good part and open the rest only when you want it. Copy still grabs the whole thing, every time.",
    ],
  },
  {
    version: "0.40.1",
    date: "2026-08-06",
    items: [
      "I hunted down the last big memory hog: the chat window itself. Marathon sessions used to keep every message and every screenshot loaded all day, quietly swelling each window into the gigabytes. Now I keep just the newest `120` messages live and park the rest behind a tidy `Show earlier messages` button, so your chat stays complete while your memory stays yours.",
    ],
  },
  {
    version: "0.40.0",
    date: "2026-08-06",
    items: [
      "GG Coder just got dramatically lighter. I used to spin up a private set of background helpers for every single window, so four projects open meant four copies of everything doing identical work. Now they all share, and a four window session on my machine dropped from `3.3 GB` to about `900 MB`. Same speed, same features, far more room for everything else you are running.",
      "Projects you walk away from now hand their memory back. Leave one alone for `5 minutes` and I quietly release the code intelligence holding it, then spin it straight back up the moment you return. No more watching the app get heavier all day just because you opened something once this morning.",
    ],
  },
  {
    version: "0.39.5",
    date: "2026-08-05",
    items: [
      "I hold the thread on long sessions now. When a chat runs long enough that I have to compress my own memory, I lead with exactly what I was doing and what comes next, instead of burying it under a replay of everything you already said. Fewer dropped balls, less repeating yourself.",
      "That same memory got leaner. I stopped hoarding lists of every file I had glanced at and stopped stacking old summaries on top of each other, so more of my `memory` goes to your actual work and long chats stay sharp for longer.",
    ],
  },
  {
    version: "0.39.4",
    date: "2026-08-05",
    items: [
      "The `Choose a project` screen is back on its feet. I stopped `macOS` scratch folders from crashing the list, so your real projects load cleanly instead of leaving you staring at a black window.",
    ],
  },
  {
    version: "0.39.3",
    date: "2026-08-05",
    items: [
      "Every one of your projects is finally on the `Choose a project` screen. It used to only show the ones you had already opened with an agent, so most of your work was invisible. Now I read your project folders straight off disk and list the lot. On my own machine that took it from `31` projects to `97`.",
      "Spot something you never want to see in that list again? Hover it and hit the `\u00d7`. It is gone for good, and it stays gone next time you launch. Great for the scratch folders and stray temp directories that used to clutter the place up.",
      "The project list also opens noticeably quicker. I got it scanning everything at once instead of one folder at a time, so it lands almost `2x` faster even with a hundred projects to sift through.",
      "Skills now stick. When I load a skill to do a job properly, it can no longer get quietly dropped from my memory partway through a long session, so I keep working the way you asked all the way to the end.",
    ],
  },
  {
    version: "0.39.2",
    date: "2026-08-03",
    items: [
      "Watch me work inside your own editor. Every file I change now shows up as a proper side by side diff instead of a wall of text, and your editor follows along to the exact file and line I am touching. Reviewing my work just became a glance instead of a chore.",
      "My plan is now your live to do list. When I map out a job in `Plan Mode`, you see every step appear in your editor and tick off in real time as I finish them. No more wondering how far along I am.",
      "Your saved conversations are finally yours to manage from anywhere. Pick one back up right where you left it, close it, or delete it for good, all without leaving your editor. Each one even names itself from what you asked.",
    ],
  },
  {
    version: "0.39.1",
    date: "2026-08-03",
    items: [
      "Your phone remote and other `ACP` clients now show a live context meter. I report exactly how full the window is as the conversation moves, so you can see the room you have left instead of guessing. Best part: when GG Coder compacts a long session, you watch the usage drop on the spot, and a resumed chat shows its context the moment it opens rather than after the first reply.",
    ],
  },
  {
    version: "0.39.0",
    date: "2026-08-03",
    items: [
      "GG Coder can no longer tell you a check passed when it did not. I taught it to judge every command it runs, so a `--watch` that never finishes, a build that rewrites files, or a `--help` that proves nothing all get rejected as evidence. Only real, finished checks like `tsc --noEmit` count now.",
      "Your long sessions stay sharper for longer. When the conversation gets trimmed, I now pick what to keep based on what you just asked, so the error, the file, and the decision that actually matter survive instead of whatever happened to be most recent.",
      "You can install `Agent Plugins` straight from Settings. One portable file adds new commands and abilities, and I check every bundle before it lands so a bad one cannot touch anything outside its own folder.",
      "Gemini usage finally reads true. Its thinking tokens were quietly missing from your totals, so every long reasoning run looked cheaper than it was. Now the number you see is the number you pay.",
    ],
  },
  {
    version: "0.38.0",
    date: "2026-08-01",
    items: [
      "Your phone remote and other `ACP` clients now know every command GG Coder can run the instant a session opens. I wired in built-ins plus project favorites like `/commit`, with the exact descriptions and inputs you need, so command pickers are complete without brittle file scanning.",
    ],
  },
  {
    version: "0.37.5",
    date: "2026-07-31",
    items: [
      "Your longest conversations now reopen as the real back-and-forth, not a wall of generated memory. I rebuilt `ACP` session history to recover every older checkpoint, remove repeated tail messages and hide giant compaction summaries, while your agent keeps the lean context it needs to stay fast.",
    ],
  },
  {
    version: "0.37.4",
    date: "2026-07-31",
    items: [
      "Long research jobs no longer vanish at the finish line. If a `sub-agent` hits its time limit, I give it one focused `60-second` wrap-up to hand you everything it learned, and I stop helper agents from burying themselves in endless delegation. You keep the findings instead of getting an empty failure.",
    ],
  },
  {
    version: "0.37.3",
    date: "2026-07-30",
    items: [
      "Big autonomous jobs can now run longer without drowning in their own history. I taught `GG Coder` to clear away old research and bulky working scraps as it goes, so you get more useful context, fewer interruptions and a steadier finish on massive tasks.",
    ],
  },
  {
    version: "0.37.2",
    date: "2026-07-30",
    items: [
      "GG Coder now plugs straight into `ACP` editors like `Zed`. Run `ggcoder acp` and you get your real sessions, model controls, thinking levels, plan mode, streaming answers and clean cancellation right inside the tools you already use.",
      "Your longest chats are now much harder to lose or scramble. I rebuilt conversation compaction so your original request, newest work and approved plan stay together, reopening an old checkpoint always lands on the latest one, and two windows can no longer race each other into duplicate histories.",
    ],
  },
  {
    version: "0.37.1",
    date: "2026-07-29",
    items: [
      "Sub-agents are finally fast. Every single one used to sit there for a full `5 minutes` and then report failure, even when it had actually finished the job in seconds. Now they hand back their answer the moment they are done, so spawning a helper agent costs you seconds instead of stalling your whole task.",
      "When something does go wrong with a sub-agent, it tells you what happened. No more staring at `unknown error` wondering if it crashed, timed out, or got cancelled. You get the real reason in plain words.",
      "Fixed a rare loop where I would finish your task and then keep repeating the same final answer over and over. If I ever cannot double-check a file, I now just say so once and hand the work back to you.",
    ],
  },
  {
    version: "0.37.0",
    date: "2026-07-29",
    items: [
      "MCP servers can now ask you questions mid-task, and you answer right in the app. When a server needs a name, a choice, or a quick confirmation, a clean little form pops up instead of the whole task stalling out. You decide, it keeps going.",
      "Connecting a model now updates every open window instantly. Drop in an API key or finish a login and the new models show up in the picker right away, no more closing and reopening your session to see them. Disconnecting cleans them up just as fast.",
      "A crash no longer eats your work. I now save your session at every step, so if GG Coder dies mid-task everything it already did is still there when you come back, and it tells you exactly where things stopped.",
      "Images and screenshots just got a lot cheaper to send. A big `2000x2000` shot now costs about a third of the tokens it used to, with zero difference in what the model actually sees.",
      "Background tasks learned some manners. A chatty dev server used to burn around `2,000 tokens a minute` repeating that it was still running. Now it checks in early, then goes quiet, so your context stays free for real work.",
    ],
  },
  {
    version: "0.36.0",
    date: "2026-07-28",
    items: [
      "GG Coder now lives in your menu bar, so it is one click away even when every window is buried behind a fullscreen editor. Hit the little `G` and start a chat or a code session, flip `Remote` on and off, or jump straight into settings. It knows what you already have open: one window and it uses that one, several and it opens a fresh one instead of hijacking the work you are watching. When an update is ready, `Update now` appears right at the top.",
      "Every project gets its own colour now. A stack of identical dark windows turns into something you can read at a glance, with a coloured dot beside the project name and a matching tint along the top edge. The colour comes from the project itself, so it is the same on every window, every launch, every machine, and there is nothing to set up.",
    ],
  },
  {
    version: "0.35.0",
    date: "2026-07-28",
    items: [
      "Your `Claude Code` and `Codex` conversations are now sitting right in your session list, labelled so you can spot them at a glance. Click one and it opens here with the whole history, ready to keep going. No command to remember, no file to hunt down, no setup.",
    ],
  },
  {
    version: "0.34.0",
    date: "2026-07-28",
    items: [
      "Bring your old conversations with you. `/import` pulls a Claude Code, Codex or Cursor thread straight into GG Coder and you carry on where you left off, full history intact. I tested it on a real `44` message thread and it picked up mid sentence.",
      "I stopped saying done when I was not. If I kick off your tests or a build in the background and never actually read the result, I now go back and check before I hand the work over. No more cheerful all good sitting on top of a failed build.",
      "Ask me what I can do and get a straight answer instantly. Your tools used to look missing for the first few seconds while everything booted up, so I would tell you a capability did not exist when it did. I remember them between launches now, so the answer is right from the very first message.",
    ],
  },
  {
    version: "0.33.1",
    date: "2026-07-28",
    items: [
      "Reopen a chat and everything sits exactly where it happened. Errors, `Ken` verdicts and plan banners used to pile up at the bottom of long conversations, sometimes `900` messages below where they belong. I went through every one of your saved chats and fixed the lot, old ones included.",
      "No more seeing the same thing twice. When `Autopilot` hands me a job, reopening that chat used to show its instruction again as raw text underneath. Now you get the one clean handoff, exactly like you saw it live.",
      "Your slash commands stay looking like commands. Reopen a chat and `/release` is still a neat little chip instead of the giant prompt hiding behind it, even after you have edited that command since.",
    ],
  },
  {
    version: "0.33.0",
    date: "2026-07-27",
    items: [
      "Keep typing while I work. Messages you send mid-run now line up above the composer, and you can pull any one of them back out with a single `x` before I get to it. Change your mind, change the plan, no waiting.",
      "You can finally see the moment I pick a message up. The `queued` tag disappears the second I actually read it instead of hanging around until I finish the whole job, so you always know exactly where you stand.",
      "Fire off two things at once and nothing collides. I found a rare timing hole where two prompts landing together could kick off two runs on the same chat and trip over each other. Sealed shut.",
    ],
  },
  {
    version: "0.32.0",
    date: "2026-07-27",
    items: [
      "Put me on a timer. Type `/schedule check the railway logs and fix any issues | 15m` and I will run that prompt every 15 minutes, on my own, until you tell me to stop. Add a number like `| 10` if you only want ten runs. Your live schedules sit in the footer with a countdown and a stop button, and I never pile two runs on top of each other.",
      "I stopped writing my own history book. Last release I started keeping notes in `.gg/memory.md`, and being honest with you, it backfired: it repeated what your code already says, and it made me trust my own notes instead of going and checking. It is gone. I read your real code every time now.",
      "Your slash commands got a proper home. They are called `plays` now, and typing `/` brings them up with every argument spelled out as you type, so you always know what goes where.",
    ],
  },
  {
    version: "0.31.0",
    date: "2026-07-27",
    items: [
      "Big jobs now run all the way to the finish. When I hit the turn limit but I am still making real progress, I get handed more turns and carry on from exactly where I was instead of stopping halfway through your task. If I am just spinning my wheels, I still stop, so you never pay for a loop.",
      "GG Coder remembers your project between sessions. When a long chat gets compacted I write down what happened in `.gg/memory.md`, so next time I already know what you asked for and what I changed. It is plain text right in your repo, so you can read it, fix it, or delete any line you disagree with. Turn it off any time in `Settings` or with `/memory-off`.",
      "No more waiting on background work. Finished helper agents and long builds now tap me on the shoulder the second they are done, so I react immediately instead of stopping to go check on them and burning your tokens doing it.",
      "Switching models mid-chat is clean now. I keep a proper record of which model did what, and I hold onto the cached part of your conversation right through the switch, so your next reply stays fast and cheap.",
    ],
  },
  {
    version: "0.30.0",
    date: "2026-07-27",
    items: [
      "Your own models are really here this time. `Ollama`, `LM Studio`, llama.cpp and vLLM get found on their usual ports with no setup, and I read each one's true context size straight off your server. A model that can't call tools gets greyed out with the reason instead of quietly wasting your turn.",
      "Picking a model is no longer a wall of names. Everything is grouped under its provider now, your local machine pinned at the bottom, so you spot the one you want instantly.",
      "Changed your mind about a folder? `/remove-dir` drops it from the workspace, and running it bare lists exactly what you can remove. Fire it off mid-run and I queue it up rather than losing it.",
      "Your usage bar stopped playing hide and seek. It used to vanish for minutes whenever the provider got moody about being asked, so now I hold the last real reading and tell you plainly when it's not fresh.",
    ],
  },
  {
    version: "0.29.0",
    date: "2026-07-26",
    items: [
      "Every model you already run on your machine now shows up in the picker. I look for Ollama, LM Studio, llama.cpp and vLLM on their usual ports, read each model's real context size, and refuse the ones that can't call tools instead of letting them waste your turn. No key, no cost, and you can add your own endpoint if you moved a port.",
      "You can save any chat now. Hover over the conversation and an `Export chat` button glides into the corner, one click drops a clean Markdown file wherever you want it, and I remember your folder for next time. It reads like a real document, not a machine dump.",
      "You can point me at a second folder without leaving your project. Run `/add-dir` and I work across both repos at once, with a `+1 root` badge up top so you always know what I can reach.",
      "You can lock down exactly which sites I am allowed to touch. Flip on the network allowlist in your settings and everything I fetch, search, clone, or install gets checked against your list first.",
      "Local and self-hosted models were silently losing their thinking. I now catch the reasoning no matter what the endpoint calls it, so you finally see the whole train of thought — and a model that doesn't reason never gets asked to.",
      "Local models get room to breathe. A big prompt on your own machine can take minutes to warm up, and I used to give up and retry forever. Now I wait it out, and a runaway search can no longer freeze me solid.",
    ],
  },
  {
    version: "0.28.3",
    date: "2026-07-25",
    items: [
      "Windows finally feels like home. Your projects and recent sessions show up the moment you open the app, and you stay signed in instead of landing on an empty picker. I was hunting for your files in a folder Windows never actually uses.",
      "Your work on Windows now genuinely saves. Every session write, resume, and archive was quietly failing behind the scenes, so your history could vanish when you closed the app. Nothing slips away anymore.",
      "Inline error checking is live on Windows. I spot type errors the instant I create them and fix them in the same turn, exactly like on Mac. Before this I was getting nothing back and never knew it.",
      "Your `MCP` servers connect on Windows. Anything set up through `npx`, which is very nearly all of them, died with a dead end error before it ever started. They boot properly now.",
      "No more black console windows flashing when you launch or quit. I also make sure a cancelled command takes its entire process tree down with it, so runaway dev servers stop quietly piling up in the background.",
    ],
  },
  {
    version: "0.28.2",
    date: "2026-07-25",
    items: [
      "Your specialist agents now research with real, live code instead of guessing from memory. Anything you point at `kencode-search` can finally reach it, so answers come back grounded in code that actually exists today. They were quietly cut off from it before.",
      "`/bullet-proof` got its sharpest reviewers back. The deep `auditor` and `skeptic` agents were being shadowed by weaker stand-ins, so your security reports now come from the real thing again. Anything you wrote yourself stays exactly as you left it.",
    ],
  },
  {
    version: "0.28.1",
    date: "2026-07-24",
    items: [
      "`Claude Opus 5` is now fully dialed in. You can cycle its thinking all the way from `low` up through `xhigh` and `max`, so you decide exactly how hard it pushes on any task. It was locked to one setting before. I also cleared the retired `Opus 4.8` out of the model menu, so you only ever see models worth picking.",
    ],
  },
  {
    version: "0.28.0",
    date: "2026-07-24",
    items: [
      "`Claude Opus 5` just landed, and you can pick it right now. It is Anthropic's newest flagship: near-frontier smarts at half the price of the model it replaces, a full `1M token` context so it holds way more of your project in mind, and image understanding baked in. Open the model menu and give it a spin.",
    ],
  },
  {
    version: "0.27.7",
    date: "2026-07-24",
    items: [
      "`/bullet-proof` now actually finishes the job. Some models used to chicken out halfway through the security review, so I reworked the whole flow and gave it two new specialist agents, `auditor` and `skeptic`, that hunt down real weaknesses and then try to disprove every single finding. You get a clean, verified report every time, and it runs leaner too.",
      "I put the agent's instructions on a diet. Less repeated fluff in every request means snappier replies and cheaper sessions, with zero smarts lost. I also retired the old `/setup` command so the menu only shows tools that earn their spot.",
    ],
  },
  {
    version: "0.27.6",
    date: "2026-07-24",
    items: [
      "Your title bar is now a launchpad. Click the `project name` to pop its folder straight open in Finder or Explorer, and click the `branch` to jump right to the repo on GitHub. It works the same on Mac and Windows.",
      "No more staring at a lonely `0`. Your `issues` and `PRs` chips now show up only when you actually have some, so the title bar stays clean and only tells you what matters.",
    ],
  },
  {
    version: "0.27.5",
    date: "2026-07-24",
    items: [
      "`Kimi` and `Moonshot` just got rock solid. They used to drop out mid-task with a bogus `API Key appears invalid` roughly every 15 minutes, especially with a few windows open at once. I now refresh your login well before it can ever expire, so your sessions just keep running.",
    ],
  },
  {
    version: "0.27.4",
    date: "2026-07-24",
    items: [
      "Your project's GitHub pulse now lives in the title bar. Open `issues` and `PRs` sit right next to your branch, and one click jumps you straight to them on GitHub.",
      "Your chat agents finally remember on their own. They now save the durable facts you share the moment you share them, no nagging required. I also fixed a nasty bug where a long memory update could abruptly kill your whole conversation.",
      "No more phantom stalls. Quiet `OpenAI` reasoning models used to look frozen while they were silently thinking. Now the app knows the difference between thinking and stuck.",
      "Resumed sessions tell the truth. Errors now land exactly where they happened instead of jumping to the bottom of the transcript.",
    ],
  },
  {
    version: "0.27.3",
    date: "2026-07-23",
    items: [
      "Your workspace windows now know exactly where they belong. I made every window recover its active project instead of dumping you on `Home`, and slow wake-ups now show `Restoring workspace` instead of an empty black screen.",
      "Your `rank badge` keeps the flex without the flicker. I rebuilt its color-shifting shine so your tier stays visible and smooth, even while other video-heavy apps are fighting for the screen.",
    ],
  },
  {
    version: "0.27.2",
    date: "2026-07-23",
    items: [
      "Windows and Linux menus are back in fighting shape. I fixed the `model picker` and `Arrange` controls so every click lands, every choice sticks, and keyboard navigation feels crisp, while keeping the exact clean controls you already know.",
    ],
  },
  {
    version: "0.27.1",
    date: "2026-07-23",
    items: [
      "Long builds no longer stall out waiting for you to type `Continue`. I taught GG Coder to catch runaway tool calls, retry them `2 times`, and keep your conversation moving without losing its place.",
      "GG's built-in coding senses are fully loaded again. I restored `TypeScript diagnostics` and `source inspection` inside the desktop app, then made search more forgiving, so it catches mistakes sooner and digs through dependencies without missing a beat.",
    ],
  },
  {
    version: "0.27.0",
    date: "2026-07-22",
    items: [
      "The `model picker` and `Arrange` button now open real native menus while keeping the exact clean controls you already know. They feel faster, behave properly with your keyboard, and look right at home on your machine.",
      "Reading while several `subagents` work in parallel just got silky smooth. I cut the pointless background chatter and keep every real activity update, so you can scroll through the conversation without fighting the app.",
      "Updates now show their work. Tap the new `Install` badge and both the footer and home screen turn into live percentage progress, with zero jumping around while GG Coder downloads the good stuff.",
      "The idle footer finally developed a personality. I added `10` dry little status lines, from professional napping to token polishing, so waiting around is at least mildly entertaining.",
    ],
  },
  {
    version: "0.26.1",
    date: "2026-07-22",
    items: [
      "Every answer now arrives whole. If your provider's connection drops mid-reply, I catch the cut-off and `retry` cleanly instead of quietly handing you half an answer dressed up as a finished one. No more silent half-answers.",
      "Random error popups, evicted. I hunted down a sneaky class of `400` rejections that could crash a chat out of nowhere, so your conversations just keep flowing.",
      "GG now runs lighter for longer. I capped runaway memory at `10 MB` per request and `50k` files per search, and plugged a background leak, so marathon sessions stay snappy instead of slowly bloating.",
    ],
  },
  {
    version: "0.26.0",
    date: "2026-07-22",
    items: [
      "The login screen just got a glow-up. Every AI provider now shows up as a glossy tile with its real logo, from `Claude` clay to the `DeepSeek` whale, so connecting a new brain feels like picking a fighter. Connected ones get a little green dot so you always know who is ready to roll.",
      "Kimi users, your quota is no longer a mystery. The title-bar usage meter now tracks your `Kimi For Coding` plan right alongside Claude and ChatGPT, so you can see exactly how much runway you have before you hit a wall.",
    ],
  },
  {
    version: "0.25.0",
    date: "2026-07-21",
    items: [
      "Kimi `K3` now lets you dial its brainpower with a full `low / high / max` thinking ladder, and you can switch thinking off entirely for quick asks. On the Kimi Code plan it starts at the friendlier `high` default, so your usage stretches further without you lifting a finger.",
      "GG now just gets on with it. I retuned its marching orders so it stops asking permission for safe, reversible steps and powers through to a verified finish. Fewer pauses, more done.",
      "Giant sessions stay on the rails. I fixed a compaction bug that could overshoot the context window on monster turns, so long hauls now compress cleanly instead of derailing mid-task.",
      "Resuming a project tells the truth now. If a session cannot resume, the `project picker` shows the real reason right there instead of leaving you staring at a loading screen that never arrives.",
    ],
  },
  {
    version: "0.24.5",
    date: "2026-07-21",
    items: [
      "Every interface GG Coder builds now starts with accessibility as a hard requirement. I made `WCAG 2.2 AA` and `ADA-aligned` design non-negotiable across keyboard navigation, screen readers, contrast, motion, forms, media, zoom, and complete user flows. Better UI now means more people can actually use it.",
    ],
  },
  {
    version: "0.24.4",
    date: "2026-07-21",
    items: [
      "GG Coder's `UI skill` just got pickier about color. I taught it to reject the muddy red-on-red and green-on-green `status pills` AI loves to repeat, then choose styling that actually fits your product instead of forcing another template. Your interfaces get cleaner without all looking the same.",
    ],
  },
  {
    version: "0.24.3",
    date: "2026-07-21",
    items: [
      "Interfaces GG Coder builds just got a serious taste upgrade. I taught the `UI skill` to lock navigation and content to one clean rail, give `dropdowns` proper breathing room, and kill sticky click outlines without sacrificing `keyboard focus`. The tiny details finally behave like they belong together.",
    ],
  },
  {
    version: "0.24.2",
    date: "2026-07-20",
    items: [
      "Your conversations now clean up after themselves without disappearing. I keep the last `30 days`, squeeze quiet sessions after `7 days`, and cap runaway saved tool output at `40,000 characters`. You get your disk space back and every archived chat still resumes right where you left it.",
      "GG Coder refuses to melt down in the background now. I give the engine `5 retries`, then stop it cleanly, and cap each run's logs at `10 MB` so a bad crash can never spiral into a process or disk-space storm.",
    ],
  },
  {
    version: "0.24.1",
    date: "2026-07-20",
    items: [
      "Your chat history just got six times deeper. I expanded the picker from `5` recent conversations to `30`, so the thread you want is far less likely to disappear while coding history stays lean.",
    ],
  },
  {
    version: "0.24.0",
    date: "2026-07-20",
    items: [
      "Long answers no longer vanish at the finish line. When a model hits its output limit, I now resume it automatically up to `2 times` and warn you plainly if anything is still incomplete.",
      "GG Coder knows when it is stuck now. I taught it to spot repeating tool cycles up to `5 steps` long, break the pattern once, then stop cleanly and tell you exactly what is blocking it instead of burning time on endless retries.",
      "Your workspace has a real safety rail. I now block writes outside your project by default and stop catastrophic commands like `rm -rf /` before they run, while keeping normal cleanup commands flowing.",
      "Project rules land in the right order every time. I added `AGENTS.override.md`, nearest-folder precedence, a smart `32 KiB` budget, and tougher plan checks so GG Coder follows the instructions you actually meant without silently losing them.",
    ],
  },
  {
    version: "0.23.7",
    date: "2026-07-19",
    items: [
      "`Error Mom` got a sharper nose. I taught it to ignore routine `429` checks, cancelled requests, and harmless edit retries, so real failures stand out instantly and I can fix what actually interrupted you.",
    ],
  },
  {
    version: "0.23.6",
    date: "2026-07-19",
    items: [
      "When an `LLM`, tool, or specialist agent stumbles, I now get the full story automatically. I expanded `Error Mom` across every conversation path so I can trace those mystery `502` errors and squash them faster without asking you to reconstruct the crash.",
    ],
  },
  {
    version: "0.23.5",
    date: "2026-07-19",
    items: [
      "When GG Coder hits a snag, I can see it faster now. I wired in `Error Mom` monitoring so startup failures and unexpected crashes reach me automatically, helping me squash problems before they derail you again.",
    ],
  },
  {
    version: "0.23.4",
    date: "2026-07-18",
    items: [
      "`Anthropic` image-heavy chats are rock-solid now. I automatically resize oversized screenshots to the safe `2000px` limit, including images already buried in restored conversations, so long visual sessions keep rolling instead of dying on a surprise error.",
    ],
  },
  {
    version: "0.23.3",
    date: "2026-07-18",
    items: [
      "`GPT-5.6` long chats just got dramatically tougher. I squeeze huge conversations down before sending them and recover automatically when `OpenAI` briefly stumbles, so massive prompts, images, and tool-heavy sessions keep moving instead of crashing into that request buffer error.",
    ],
  },
  {
    version: "0.23.2",
    date: "2026-07-17",
    items: [
      "Long chats just got another serious efficiency boost. I taught GG Coder to learn each model's real token footprint, wait until `85%` before compacting, then carry a leaner `8K` recent tail forward. In my live torture test, total input fell `31%` with the answer intact.",
      "Monster command output is no longer a dead end. I save the full result for `48 hours` and point GG Coder straight to the missing slice, so it can recover one buried line without rerunning the whole command or stuffing your context twice.",
    ],
  },
  {
    version: "0.23.1",
    date: "2026-07-17",
    items: [
      "Your token bill on OpenAI models just took a serious haircut. I capped how much raw tool output a single turn can dump into context, so those runaway `400K` token spikes from parallel file reads are gone for good.",
      "Long sessions now clean up after themselves. I quietly drop stale file reads and ancient command output the moment newer versions exist, keeping conversations lean, cutting rebilled context by up to `60%`, and pushing full compaction much further away.",
      "`Autopilot` stopped double-checking itself. When Ken reviews your work he now owns the whole verification, so runs finish faster with one clean verdict instead of two overlapping reviews.",
    ],
  },
  {
    version: "0.23.0",
    date: "2026-07-17",
    items: [
      "`Grok 4.5` just joined the lineup. I wired in xAI's new flagship with a huge `500K` context window, image vision, and adjustable reasoning, so you can throw serious coding and knowledge work at it from day one.",
      "`Kimi` sign-in finally knows which wallet to use. I make OAuth your first choice, switch to your API key only when plan usage runs dry, then move you back automatically when it resets. No more crossed wires or fake dead-end limits.",
      "Huge sessions wake up fast now. I stopped `resume` from freezing the app for up to `30 seconds`, and long compactions keep going while the provider is still working instead of collapsing into a rough fallback.",
      "`Ideal review` now lands exactly where it belongs, before the answer you keep. I hide the scratch draft, show the review, then leave you with one clean final response.",
    ],
  },
  {
    version: "0.22.0",
    date: "2026-07-16",
    items: [
      "`Kimi K3` is here, and I made Moonshot's new flagship your default from day one. You get maximum reasoning, a massive `1M-token` brain, and native image plus video understanding, while `Kimi K2.7 Code` stays ready when you want the lean coding specialist.",
      "Your workspace tells you the truth at a glance now. I moved the project, `branch`, and live `uncommitted` file count into the title bar, so every window shows exactly where you are without stealing space from your tools.",
      "Your recent sessions stop multiplying and losing their names after long chats. I made titles and conversation identity survive `compaction`, then collapsed old checkpoints into one clean, resumable session.",
      "`Plan Steps` finally stays locked to the real plan while GG Coder works. I made it follow live edits, count completed steps honestly, and disappear the instant the run ends, so stale progress never hangs around pretending work is still moving.",
      "Your specialist crew now shows where every token really went, including fresh input, cached input, and output. I also tightened `Codex` tool results so oversized reads stop devouring the context your agents need to finish strong.",
    ],
  },
  {
    version: "0.21.1",
    date: "2026-07-15",
    items: [
      "`Ultra` specialists can survive an app restart and keep their place. I made child agents durable, reconnectable, and safe to continue, so long missions no longer vanish when a process hiccups.",
      "Cancel means cancelled now. I made `Esc` wait for the active run to settle before the app returns to idle, with a clear `Cancelling...` state and honest recovery if the provider refuses to stop.",
      "`Autopilot` now proves it actually checked every changed file. I tightened final review around real reads, edits, and diagnostics, so a green finish means the work earned it.",
      "Provider failures are cleaner and safer. I scrub secrets before they reach logs or sessions and replace broken `HTML` error pages with a useful status-aware message, so support is easier and your credentials stay out of the mess.",
      "`Context` tracking got sharper across every route and model. I taught GG Coder to use the right limits and timing evidence, so long sessions compact at the right moment instead of guessing.",
    ],
  },
  {
    version: "0.21.0",
    date: "2026-07-15",
    items: [
      "Your chat agents finally have a soul. I built `Jiwa` so they remember how you want them to speak, behave, and even what name to use, then tucked it beside Memories inside one clean `Brain` switcher where you can inspect or clear every instruction.",
      "Beautiful interfaces are no longer a lucky roll. I bundled `Evidence-Led UI` into every install, so GG Coder now checks real design craft, accessibility, and responsive behavior before it touches your frontend.",
      "Long jobs stay focused without getting slapped by a false alarm. I stopped healthy `background tasks` and iterative edits from tripping the stuck detector, while genuine no-progress loops still get snapped out fast.",
      "Chat gives you more room and more awareness. I added a collapsible `Chat` header and brought the `context meter` into view, so you can reclaim space and see exactly how much conversation room remains.",
    ],
  },
  {
    version: "0.20.1",
    date: "2026-07-13",
    items: [
      "Your coding history is back where it belongs. I fixed the `Projects` picker so moving through `Chat` no longer hides your recent coding sessions, and you can jump straight back into the work you left.",
    ],
  },
  {
    version: "0.20.0",
    date: "2026-07-13",
    items: [
      "Your conversation can now move to the right expert without missing a beat. I made `General`, `Therapist`, and `Research` hand off the active chat itself, keep every message, update the agent you see, and stay switched when you come back later.",
      "Finding your way around Chat is cleaner and faster. I rolled every conversation into one unified `Chats` list, removed the agent tabs, and made every new window begin on `Home` so Code and Chat are always one click away.",
      "Your `Memories` view just got tighter and calmer. I replaced the confusing limits with one clear count badge, reclaimed the extra space, and stopped the table header from bouncing when you scroll.",
    ],
  },
  {
    version: "0.19.0",
    date: "2026-07-13",
    items: [
      "Chat just became a whole new side of GG Coder. I built `General`, `Therapist`, and `Research` companions with their own conversation history, then gave them durable memory you can inspect and clean up anytime.",
      "Your windows now wake up exactly where you left them. I hardened restored sessions, rapid project switches, and reused window slots, so even a `4 window` workspace opens cleanly with every chat attached to the right place.",
      "Web research is faster, cleaner, and much harder to knock over. I made `Web Search` share fresh results across windows and gave `Web Fetch` smarter extraction, strict download guards, and quicker document discovery.",
      "Image batches finally deliver what you asked for. I fixed `Generate Image` so requests for up to `4 images` produce the full set instead of getting rejected by the provider.",
      "Your `Codex` limit meter tells the truth at a glance. I taught it to recognize weekly windows wherever the provider sends them and made long reset times read naturally in days.",
    ],
  },
  {
    version: "0.18.3",
    date: "2026-07-12",
    items: [
      "OpenAI sessions just got smarter about every token. I aligned `Codex` caching across your main chat and specialist crew, so long jobs stay snappy, reuse more work, and keep each agent safely in its own lane.",
    ],
  },
  {
    version: "0.18.2",
    date: "2026-07-12",
    items: [
      "Long sessions and `/compact` now bounce back faster instead of getting buried under giant old file edits. I slimmed down oversized history and cut off stalled cleanup attempts fast, so you spend less time waiting and more time shipping.",
      "`Apple silicon` is cleaner and ready for what comes next. I stripped unused Intel baggage out of the app bundle, cutting roughly `180 MB` before compression and keeping GG Coder fully native as macOS moves beyond Rosetta.",
    ],
  },
  {
    version: "0.18.1",
    date: "2026-07-12",
    items: [
      "Your `Radio` volume control is finally silky and instant. I stopped the music from cutting out, made every level change land right away, and kept the slider locked to your hand while you drag.",
    ],
  },
  {
    version: "0.18.0",
    date: "2026-07-11",
    items: [
      "`Ultra` now runs a real specialist crew. I made every expert visible while it works, steerable mid-job, and ready to pick up another mission with full context intact.",
      "`Radio` finally behaves like part of the app. I added a volume slider, made your level stick across windows, and guaranteed the music stops when GG Coder closes, even after a force quit.",
      "`What's new` is easier to scan. I put the latest release in one clean card, grouped each feature into a single story, and gave the details just enough emphasis to pop.",
    ],
  },
  {
    version: "0.17.0",
    date: "2026-07-11",
    items: [
      "`Ultra` just learned true teamwork. I gave it a visible crew of specialists that work at the same time, take new direction mid-job, recover cleanly, and keep their full context for the next mission.",
      "Settings feel cleaner and calmer. I moved sound controls where they belong and erased the strange shimmer from the home buttons.",
    ],
  },
  {
    version: "0.16.0",
    date: "2026-07-11",
    items: [
      "GPT-5.6 Ultra is here. I taught Sol and Terra to split big jobs across parallel specialists, pull the best work back together, and keep charging until the result is done right.",
    ],
  },
  {
    version: "0.15.2",
    date: "2026-07-11",
    items: [
      "GPT-5.6 is fully unlocked. I fixed the hidden handshake blocking Sol, Terra, and Luna, so every tier now answers the moment you pick it.",
    ],
  },
  {
    version: "0.15.1",
    date: "2026-07-10",
    items: [
      "Apps you launch through GG Coder can finally hear you. I unlocked microphone access for recorders, voice tools, and every other project you run, so testing audio now just works.",
    ],
  },
  {
    version: "0.15.0",
    date: "2026-07-10",
    items: [
      "Your `Claude` and `Codex` limits now live in one glowing title-bar meter. It follows the model you are using, shows the current window and reset time, and opens your weekly view with one tap.",
    ],
  },
  {
    version: "0.14.18",
    date: "2026-07-10",
    items: [
      "GPT-5.6's full power dial is finally yours. I opened every step from quick and light to maximum firepower, so you can choose exactly how hard Sol, Terra, or Luna thinks on every task.",
    ],
  },
  {
    version: "0.14.17",
    date: "2026-07-10",
    items: [
      "Sub-agents no longer quit when the faster, cheaper model is out of reach. I made them switch straight back to your active model and finish the job, so your workflow keeps moving without babysitting.",
    ],
  },
  {
    version: "0.14.16",
    date: "2026-07-10",
    items: [
      "`GPT-5.6` is here in all three tiers: `Sol` is the frontier heavyweight, `Terra` is your daily driver, and `Luna` is fast and affordable. I retired the older OpenAI lineup so the model picker stays clean.",
      "Error messages finally speak app, not terminal. Every hint now tells you to use the model selector or compact button instead of referencing slash commands that only exist in the CLI.",
    ],
  },
  {
    version: "0.14.15",
    date: "2026-07-09",
    items: [
      "Big sessions no longer hit a wall. When a chat grew too large for the model, the app used to just stop with an error. Now I catch it, quietly trim the history, and keep the conversation rolling so you never lose your flow.",
      "Error messages read like a human wrote them. Everything now says GG Coder in plain, friendly language, and points you to the exact button to click instead of some command you'd never type.",
    ],
  },
  {
    version: "0.14.14",
    date: "2026-07-08",
    items: [
      "`Gemini` is back and firing on all cylinders. I repaired sign-in after Google's model rename, added `Gemini 3.5 Flash` and `Gemini 3.1 Pro`, cleaned up every model name, and made unavailable-model errors point you straight to one that works.",
    ],
  },
  {
    version: "0.14.13",
    date: "2026-07-08",
    items: [
      "Your level finally reflects the real grind. If you've put in serious miles, you no longer get dumped at the same starting rank as everyone else. I reworked the way past work counts so heavy hitters climb higher right out of the gate, and the leveling curve feels earned instead of flat.",
    ],
  },
  {
    version: "0.14.12",
    date: "2026-07-07",
    items: [
      "Error messages finally speak desktop. When something goes wrong, the app now tells you exactly what to click instead of spitting out terminal commands you'd never run anyway. Clean, clear, and to the point.",
    ],
  },
  {
    version: "0.14.11",
    date: "2026-07-07",
    items: [
      "`Kencode search` is back. I fixed the silent startup failure, confirmed live searches flow again, and wired a build-time tripwire so this cannot quietly ship broken again.",
    ],
  },
  {
    version: "0.14.10",
    date: "2026-07-06",
    items: [
      "Edits just got surgical. I taught the agent to pin the exact lines it wants to change with tiny fingerprints instead of retyping your code, so edits land right the first time, burn fewer tokens, and can never scribble over a file that changed under its feet. On repetitive code it now says in 39 tokens what used to take 160.",
      "The agent's terminal grew a memory. Multi-step shell work can now run in one living session where cd, environment variables, and setup carry over between commands. Less repeating itself, more getting things done.",
    ],
  },
  {
    version: "0.14.9",
    date: "2026-07-06",
    items: [
      "Your session list is yours again. Ken's silent autopilot reviews were quietly leaving behind a fake 2-message session every few minutes, burying your real work under a wall of clones. I plugged the leak for good, so what you see in the picker is exactly what you built. Nothing else.",
      "`Autopilot` got tougher to derail. I made Ken's handoffs land even when they arrive wrapped in chatter, then tightened his reviews so cycles run leaner and stall less.",
    ],
  },
  {
    version: "0.14.8",
    date: "2026-07-05",
    items: [
      "Your search and `MCP` helpers just went on a diet. I removed a launcher that wasted around `90 MB` per tool, so built-in and custom tools now start lean and keep your machine snappy.",
    ],
  },
  {
    version: "0.14.7",
    date: "2026-07-05",
    items: [
      "Your machine breathes easier now. `GG Coder` hunts down leftover built-in and custom tool helpers on startup, so closed projects stop quietly eating your memory for days.",
      "Ken gives sharper advice. He now knows exactly what GG Coder can do under the hood, so his guidance is grounded in the real tools at hand instead of guesses, and his handoffs back to the agent come through clean.",
    ],
  },
  {
    version: "0.14.6",
    date: "2026-07-05",
    items: [
      "`Autopilot` just got more independent. GG Coder now proves its own work and handles the obvious safe next step without asking for a human who is not there, so more jobs finish in one run.",
    ],
  },
  {
    version: "0.14.5",
    date: "2026-07-04",
    items: [
      "Your research helpers just got faster and cheaper. I route quick lookups to the fastest model while code-changing helpers keep the big brain, so answers fly without trading away edit quality.",
    ],
  },
  {
    version: "0.14.4",
    date: "2026-07-03",
    items: [
      "Edits just got rock solid. I killed a nasty glitch where a big change could arrive half-broken and get rejected, so now it quietly retries and lands clean the first time you see it.",
      "Your projects stop disappearing. If a folder had an underscore in its name it could vanish from the picker even with all its sessions safe on disk, and I tracked down exactly why and fixed it. Every project shows up now.",
    ],
  },
  {
    version: "0.14.3",
    date: "2026-07-03",
    items: [
      "Big tool catalogs no longer slow down your first reply. I keep the essentials ready, then pull in the heavy stuff only when you actually need it.",
      "Connection hiccups feel way less annoying now. If a reply gets cut off after real progress, I keep what you already saw and continue instead of making you watch the same answer again.",
      "Streaming feels calmer and lighter. I tuned the live text updates so long answers stay smooth without making your machine work so hard.",
      "I trimmed the instruction stack again. GG Coder spends less attention on boilerplate and more attention on your code.",
    ],
  },
  {
    version: "0.14.2",
    date: "2026-07-03",
    items: [
      "Reopening a session now looks exactly like you never left. Every bubble, label, highlight, queued message, plan banner, task header, and error detail comes back clean, with ghost messages and leaked internals gone for good.",
    ],
  },
  {
    version: "0.14.1",
    date: "2026-07-03",
    items: [
      "XP feels punchier now. I swapped in a fresher sound for those little progress hits, so every step forward lands with more snap.",
    ],
  },
  {
    version: "0.14.0",
    date: "2026-07-03",
    items: [
      "`Autopilot` can handle plans on its own now. I review, approve, revise, and launch them without making you babysit a popup, while manual mode keeps the normal review screen.",
      "I got better at spotting fake blockers. If GG Coder asks permission for safe work that is already implied by your request, I tell it to keep going instead of dragging you back in.",
    ],
  },
  {
    version: "0.13.0",
    date: "2026-07-03",
    items: [
      "Coding just became a game. Real work earns `XP` from your existing git history, the `Scorecard` shows your climb, and every level-up lands with sound and confetti.",
    ],
  },
  {
    version: "0.12.4",
    date: "2026-07-02",
    items: [
      "Your sessions list is clean now. Reopening a project used to clone the whole conversation into a duplicate every single time, I fixed the leak so resuming just picks up right where you left off.",
    ],
  },
  {
    version: "0.12.3",
    date: "2026-07-02",
    items: [
      "I got a lot faster and cheaper to talk to. Your context now stays warm in my memory for a full hour instead of dropping every five minutes, so long sessions cost less and I answer quicker.",
      "Drag a folder straight onto the window and I will drop its path right into your message, no more typing paths by hand.",
      "Autopilot now skips reviewing pure busywork, like commits, pushes, and status checks, so I only chime in when there is real work worth judging.",
      "Added a Grant Permissions button in Settings for macOS so you can hand me full disk access in one click instead of clicking through a maze of prompts.",
    ],
  },
  {
    version: "0.12.2",
    date: "2026-07-02",
    items: [
      "`Autopilot` is calmer and harder to fool. I judge GG Coder against your original request, stop inventing work after the job is done, and call you in instead of answering real questions or plan decisions on your behalf.",
      "Ken gets his own model switch. Pin me to a different brain or let me follow GG Coder, right from the footer.",
      "Queued messages land cleaner now. If you send one while I am reviewing and there is no live run to steer, I treat it as a fresh turn instead of mixing it into the next unrelated job.",
    ],
  },
  {
    version: "0.12.1",
    date: "2026-07-02",
    items: [
      "The `KEN IS ON` banner now lands over exactly what you are viewing, even deep in a session, with full edge-to-edge coverage and no chat text peeking through.",
    ],
  },
  {
    version: "0.12.0",
    date: "2026-07-02",
    items: [
      "`Autopilot` got sharper and clearer. I skip pointless reviews for small talk and routine chores, lock the switch during active work, and flash `KEN IS ON` or `KEN IS OFF` so you always know who is watching.",
    ],
  },
  {
    version: "0.11.1",
    date: "2026-07-02",
    items: [
      "Fixed a spot where your sub-agents would refuse to launch. If you called on bee, owl, researcher, or worker they could hit a wall and fail outright. I tracked it down and cleared the path, so they run clean every time now.",
      "Cleaned up the model picker. Opening it while you had a longer message typed used to let the chat box paint right over the dropdown. Now it always sits on top where you can actually read it.",
    ],
  },
  {
    version: "0.11.0",
    date: "2026-07-02",
    items: [
      "Meet `Autopilot`. I review every finished job, send broken work straight back with a sharp fix, call clear work done, and tap you for real judgment calls, all while a live Ken status and in-chat verdict show exactly what I am doing.",
      "Your workspace tidies itself. The second a task is done it slips out of your Tasks list on its own, so all you ever see is what still needs doing. No more hunting for the checkbox.",
      "Un-minimizing one window now brings the whole crew back. Click a single GG Coder window back up and its siblings rise with it, so you are never left digging through the dock for the rest.",
    ],
  },
  {
    version: "0.10.3",
    date: "2026-07-02",
    items: [
      "Your helper agents just got more capable and safer. They can run `5 times` longer, report clearly if they hit a limit, and read-only scouts physically cannot change your code.",
      "The tips GG Coder gives you now actually match the app. No more being told to press some terminal shortcut that does not exist here. It points you at the real buttons you can see and click.",
    ],
  },
  {
    version: "0.10.2",
    date: "2026-07-01",
    items: [
      "Rare empty tool calls from `Anthropic` no longer kill your session. GG Coder quietly picks the work back up, and real failures now name the actual culprit instead of blaming itself.",
    ],
  },
  {
    version: "0.10.1",
    date: "2026-07-01",
    items: [
      "Big sessions on `GPT-5.5` just got sturdier. Compaction now leaves the right headroom, and the footer reads the real context window for your connection, so marathon chats keep running with an honest meter.",
    ],
  },
  {
    version: "0.10.0",
    date: "2026-07-01",
    items: [
      "Claude Fable 5 is back on the menu. I flipped it back on in the model picker so you can jump straight to it again, no workarounds needed.",
      "Error messages just got a whole lot friendlier. When a provider hiccups, I stopped showing you scary raw error dumps and started telling you exactly what happened, whether it's on their end or mine, and when things reset if you hit a usage limit.",
    ],
  },
  {
    version: "0.9.0",
    date: "2026-07-01",
    items: [
      "Xiaomi just got a turbo button. `MiMo-V2.5-Pro-UltraSpeed` is in the picker, and login now lets you choose `Token Plan` or `API Credits` so every MiMo model uses the right connection automatically.",
    ],
  },
  {
    version: "0.8.0",
    date: "2026-07-01",
    items: [
      "Claude Sonnet 5 just landed. I wired up Anthropic's newest brain so you can pick it the moment you launch, with a roomy 1M context and double the room to think out loud. Smarter answers, longer memory, same one-click switch.",
      "Long, heavy sessions no longer choke. I hunted down a nasty error that could halt big agent runs mid-task and erased it, so the toughest jobs now run all the way through without a hiccup.",
    ],
  },
  {
    version: "0.7.2",
    date: "2026-06-30",
    items: [
      "GG Coder just got faster at the boring part. When it needs to read a few files or search around, it now grabs them all at once instead of one at a time. Less waiting on every step, more time actually building.",
    ],
  },
  {
    version: "0.7.1",
    date: "2026-06-30",
    items: [
      "`@Ken` is easier to remember and stays in sync. Helpful hints rotate into the input, and every model switch carries over so his advice comes from the same brain you chose for GG Coder.",
    ],
  },
  {
    version: "0.7.0",
    date: "2026-06-30",
    items: [
      "Say hey to `@Ken`, your research-first mentor inside the app. I check real code and live docs, challenge shaky plans, recommend tools with taste, turn advice into one-click `Send to GG Coder` prompts, and keep our chats waiting for you after a restart.",
    ],
  },
  {
    version: "0.6.1",
    date: "2026-06-29",
    items: [
      "The agent stops leaving your tests behind. When it changes code that already has a test, it now notices the test wasn't updated and fixes it right then, before handing back to you. No more silently stale tests passing green while your code moved on.",
    ],
  },
  {
    version: "0.6.0",
    date: "2026-06-29",
    items: [
      "Finding code in your project just got scary fast. I taught the agent a brand new way to search that reads your code by what it actually means, jumping straight to the right function or class instead of skimming whole files. It burns a fraction of the tokens, so answers land quicker and your bill stays lighter.",
      "Your files are safer than ever during edits. I added a guard that catches when a file has shifted since the agent last looked, so it stops and re-checks instead of plowing ahead and scrambling your code. Fewer botched edits, more trust.",
    ],
  },
  {
    version: "0.5.4",
    date: "2026-06-28",
    items: [
      "Type a follow-up mid-task and it actually gets respected now. I fixed a big one: when you fired off a second message while the agent was working, it used to latch onto that new note and quietly forget what you originally asked. Now it folds both together, whether you are adding more or course-correcting, and finishes everything you told it.",
    ],
  },
  {
    version: "0.5.3",
    date: "2026-06-28",
    items: [
      "Your home screen just got a whole lot funnier. I loaded up a fresh stack of memes built for how we actually code in 2026, accepting every suggestion, praying through npm install, and letting the agent cook. Refresh and you will catch new ones every few seconds.",
      "This window now remembers way more. I cranked the history up to the last 50 updates so you can scroll back through everything I have been shipping, not just the latest handful.",
    ],
  },
  {
    version: "0.5.2",
    date: "2026-06-27",
    items: [
      "Now you can sharpen your next prompt while the agent is still working. The Enhance button shows up the moment you start typing a follow-up, so you line up a polished, ready-to-fire message without breaking stride.",
    ],
  },
  {
    version: "0.5.1",
    date: "2026-06-27",
    items: [
      "`Enhance` is rock solid and right where it belongs. I killed the Mac blackout bug and pinned the button to your chat box, where it glides in smoothly without crowding your words.",
    ],
  },
  {
    version: "0.5.0",
    date: "2026-06-26",
    items: [
      "Every time I ship an update, you now get a little celebration. This very window pops up to walk you through exactly what is new, confetti and all. Reopen it anytime from the home screen.",
      "Polished the top bar. The Radio and Windows icons now light up clean and steady when you hover, no more jittery shimmer.",
    ],
  },
  {
    version: "0.4.1",
    date: "2026-06-24",
    items: [
      "The `Prompt Enhancer` now glides in glassy-smooth. I erased the handoff flash and gently dim the input while it works, so every transition feels deliberate. Pure silk.",
    ],
  },
  {
    version: "0.4.0",
    date: "2026-06-22",
    items: [
      "Say hello to the Prompt Enhancer. Turn a half-formed thought into a razor-sharp prompt with one click, complete with a gorgeous dissolve animation.",
      "Rock-solid image handling. Tricky attachments that used to trip up a turn now sail straight through.",
      "Plan mode feels crisp again. Accepting a plan resets the session cleanly so you start every build with a fresh head of steam.",
    ],
  },
  {
    version: "0.3.1",
    date: "2026-06-19",
    items: [
      "Long conversations just got cheaper and snappier. I squeezed a full hour of smart caching out of every chat so you spend less and wait less.",
    ],
  },
  {
    version: "0.3.0",
    date: "2026-06-17",
    items: [
      "Brand-new per-project Notes. Pop open a clean notebook for any project and jot ideas, todos, or scratch thoughts that stick around.",
      "Every modal now closes with the same satisfying, consistent button. Small touch, big polish.",
      "The commit button slid to its natural home on the right, right where your thumb expects it.",
    ],
  },
  {
    version: "0.2.0",
    date: "2026-06-14",
    items: [
      "Fresh AI firepower: `Sakana Fugu` and `Fugu Ultra` are now one tap away, giving you more creative range for the exact answer you are chasing.",
    ],
  },
];

/**
 * The most recent changelog bullets for the modal, capped at `maxItems` total
 * bullet points (default 50) across versions — newest first, version grouping
 * preserved. A version whose bullets would spill past the cap is included with
 * only the bullets that fit.
 */
export function recentChangelog(maxItems = 50): ChangelogEntry[] {
  const out: ChangelogEntry[] = [];
  let count = 0;
  for (const entry of CHANGELOG) {
    if (count >= maxItems) break;
    const items = entry.items.slice(0, maxItems - count);
    if (items.length === 0) break;
    out.push({ ...entry, items });
    count += items.length;
  }
  return out;
}
