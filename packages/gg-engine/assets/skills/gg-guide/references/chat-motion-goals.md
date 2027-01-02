# Chat, Motion, Goals and Play

## Contents

- Chat
- Motion
- Goals
- Play
- Common questions

The icon rail on the left has a button for each mode: **Play**, **Code**, **Chat**, **Goal** and **Motion**. **Play** opens your channels. **Code** shows its start page, with your projects in the sidebar. **Chat** and **Motion** open a fresh chat or video straight away, and **Goal** opens the Goals start page. If this window already has a session of that mode open, its own mode button goes back to it. New conversations open with the message box in the center, below a greeting that varies by mode, time of day and weekday. It moves to the bottom after the first message. Earlier chats, videos and goals are listed in the sidebar. Code is for working in a project folder. The other three are covered here. Chat and Motion both need a projects folder: set one in **Settings** first. You can switch modes while this window is working: the session you leave keeps working in the background.

## Chat

Chat is for talking things through. You don't need a project.

How do I open Chat?

- Click **Chat** on the icon rail. After switching to **Code**, click **Chat** again to return to this window's last conversation, even if it changed agents. If there's no chat to return to, a fresh one opens.
- To start another conversation, click the **New chat** pencil at the top of the Chat sidebar (Cmd/Ctrl+N).
- Earlier chats are listed in the sidebar while Chat is picked. Click one to pick it up again.
- If no projects folder is set, you're taken to **Settings** to choose one first.

What are the chat agents?

- There are three. The title row shows which one is active: General, Therapist or Research.
- General handles broad, everyday conversation.
- Therapist handles emotional support, reflection, coping, relationships and wellbeing.
- Research handles evidence, sources, current information, comparisons and deep analysis.
- All three can search the web and open pages. General and Research can also draw tables, charts and diagrams in a reply.
- New chats start with General unless they continue from another agent.

How do I switch agents?

- The agents hand the conversation to each other. When the main need of a chat clearly changes, the active agent passes the whole conversation to a better-suited one, and the title row label changes.
- A handoff keeps the full conversation history. It lasts until the next handoff and isn't a one-off side task.
- When you reopen a chat, it opens with the agent that was last active in it.
- There's no agent picker button. To steer things, ask in the chat, for example "let the research agent handle this".

What does Chat remember?

- All three agents share one memory. The agents save lasting facts about you on their own, without being asked. These include who you are, stable preferences, ongoing projects or goals, important relationships or dates, recurring constraints, and significant health or work context.
- They don't save one-off task details, conversation summaries, guesses, passwords or secrets, or passing moods.
- Therapist asks first before saving anything sensitive, such as trauma, abuse, self-harm, sexuality, a diagnosis or someone else's secret, because General and Research read the same memory.
- Jiwa is a second shared store. It holds lasting instructions about how the chat agents should behave: a name or persona you gave them, tone and formatting, interaction style, boundaries and preferred workflow. It also holds requests to stop doing something that annoys you.
- To add or remove something, say so in the chat. The agents act on "remember…", "forget…" and "stop doing…".
- Each entry is at most 600 characters. When a store reaches about 60 entries, the agents merge related ones and remove old ones. 90 is the upper limit.

How do I view or delete memories?

- In a chat, open the **More** panel from the window's bottom bar and click **Brain**.
- The **Brain** panel has two tabs, **Memories** and **Jiwa**, each with its count. Every entry shows its category, its importance (1 to 5) and when it was last updated under the text.
- To delete an entry, click the bin icon on its row. An empty tab says **No durable memories yet.** or **No Jiwa instructions yet.**
- Memories are stored in `~/.gg/chat-memories.json` and Jiwa in `~/.gg/chat-jiwa.json`.

Other chat controls (the **More** panel):

- **Export chat** saves the conversation as a Markdown file. It's greyed out until the chat has messages.
- **Add folder** lets the chat agents read and work with files in another folder you pick, such as a folder of documents.
- **Remove folder** (shown once a folder is added) lists the added folders. Click **Remove** next to one to drop it.
- **Notes** opens a notes pad that is saved on this computer.
- **Radio** plays internet radio: pick a station, then press **Play** or **Pause** and set the volume.

Where do chat files live?

- The chat workspace is a folder called `GG Chat` inside your projects folder. It never shows up in your project list.

Chat skills:

- Skills for Chat go in `GG Chat/.gg/skills/<name>/SKILL.md`, with `name` and `description` frontmatter.
- Every chat and all three agents can use them. Code and Motion can't. A new skill loads when you start the next chat.

## Motion

Motion makes short videos and animations from a request: product launches, app walkthroughs, website videos, before-and-after videos, developer tool videos, or a video in the style of an example you supply.

How do I start a video?

- Click **Motion** on the icon rail, or the **New video** pencil at the top of the sidebar (Cmd/Ctrl+N). A fresh video session opens straight away (or, if this window already has one open, the button goes back to it). Earlier video sessions are listed in the sidebar.
- On a fresh video's page, up to three shortcuts under the centered message box fill in the start of a request, and you finish the sentence before sending (point at one to see what it's for):
  - **Make a product launch**
  - **Make an app walkthrough**
  - **Make a website video**
- You can also just type what you want and attach a logo, photos, screenshots, footage or an example video.

What will I be asked?

- Motion asks only what it can't work out, on a single card of at most four questions. A detailed request gets no questions.
- Typical questions:
  - Where people will mostly watch it: on a phone (tall video), on a website or YouTube (wide), slides or a big screen, a background loop, or sent to someone.
  - Whether it should have music.
  - What to build the visuals from: your images, photos from your website, illustrations, or a mix.
  - What it should include.
  - What people should get from it.
  - How it should feel.
  - How long it should be: about 10 seconds, about 30 seconds or about a minute.
- For a new video it may also pitch two or three ideas, plus "Let GG Motion choose". This only gathers your preference. It isn't an approval step.

How is it made and rendered?

- Motion builds the video in one go, checks a few still frames, then renders the final video once, with sound and motion blur.
- The render also adjusts the volume and checks the video for harmful flashing. A video that fails the flashing check is fixed and rendered again, never delivered.
- When it's done, Motion opens the file for you and says what it checked. Stills aren't the same as watching it play, so watch the video yourself.
- It re-renders only to fix something visibly broken. For an edit, ask in the same session. Only what you asked for changes.

Where are videos saved?

- **Motion** sessions are listed like chats. The **More** panel has **Notes**, **Radio**, **Export chat** and **Arrange**. Earlier videos are in the sidebar.

- Each video gets its own folder inside the `GG Motion` folder in your projects folder.
- Finished files go in that video's `renders/` folder as versioned `.mp4` files, such as `name-v1.mp4`. Earlier exports are never overwritten.

Limits:

- Motion uses only real material: your product's real name, words, colours, logo and screens. It won't invent features, facts or prices. If assets are missing, it asks for them.
- It won't generate images unless you ask. Drawn scenes are built as illustrations instead.
- It asks before overwriting a finished export, deleting things, installing software or spending money.
- A new video always starts fresh, even for the same subject. To change an earlier video, reopen its session or say which one you mean.
- Motion has its own skills, stored in `GG Motion/.gg/skills`. It can't use Chat skills.

## Goals

A goal is a long-running objective that's too big for one session, for example "Get checkout loading under one second on mobile". Goals hands it to GG Goals, an agent that coordinates a team of worker agents.

How do I create a goal?

- Click **Goal** on the icon rail, then **New goal** in the center. If a goal is already open, the rail takes you back to it. You can always use **New goal** in the Goals sidebar or Cmd/Ctrl+N in Goals. In the dialog, fill in:
  - **Name**: up to 15 characters.
  - **Goal**: the objective, up to 2000 characters.
  - **Context** (optional): click **Add**, then **Add folders** or **Add files**. Up to 20 items, such as repos, specs or mockups. Remove one with its x button.
  - **Instructions** (optional): rules for the whole goal, up to 4000 characters, for example "Ask before adding dependencies". GG Goals and its workers follow them throughout.
- **Create goal** stays greyed out until Name and Goal are filled in. The goal opens straight away.
- Your goals are listed in the sidebar while Goal is picked. Clicking one reopens its conversation. A goal is one ongoing conversation, so there's no session list.

Briefing, then starting:

- A new goal starts in its briefing phase. GG Goals replies on its own: it sums up the goal, asks questions, and does no work.
- When you're ready, choose the start option on GG Goals' question card, or type "start the goal now". This switches the goal to active, and work begins. A question or a delayed start ("start it tomorrow") doesn't count.
- If GG Goals needs an answer while it works, its question card appears in the chat. Questions wait safely even if you reload.

Following a goal's work:

- A goal window is its chat. Each worker GG Goals brings in shows as a critter row in the chat, and walks the lane above the message box while it works.
- The title row has one readout for the goal. Its mark turns while the goal works, shows a check once its tasks are done, "||" while paused and "×" if a task failed. Next to the mark are the counts that aren't zero: how many workers are working, and how many tasks are done and failed. Before anything has run it reads "Ready", or "Working" while GG Goals starts.
- The play/pause button at the end of the readout reads **Pause the goal**, **Resume the goal**, or "Not running. Carry the goal on" when the goal has stopped.
- In a Git repository, click **Commit** with its changed-file count, **Push**, **Pull** or the code brackets when clean in the title row to open **Changes**. The same tab row shows **Branches** and, for a GitHub repository, **Pull requests** and **Issues**.
- When a stretch of work finishes, GG Goals writes its summary in the chat.

Goal settings:

- In the **More** panel, click **Goal settings** to change the goal's standing instructions and its attached folders and files, then click **Save**.
- You can't change settings while the goal is working. Pause it first. GG Goals picks up the change on its next step.
- Goals also have **Radio**, but no **Notes** or **Export chat**. Use the sidebar to switch to another goal.

Critters model:

- In a goal, the model picker has a second setting, **Critters**, for the workers. By default it follows GG Goals' model. Pick a different model to run workers on it.

Deleting a goal:

- In the sidebar, right-click a goal and choose **Delete…**, then **Delete**. This removes the goal and its conversation. Attached folders and files are not touched. It can't be undone. There's no archive.

Where does goal data live?

- Each goal has a folder at `~/.gg/goals/<id>/`, containing `goal.json` with its name, goal text and the attached paths.
- Goal folders never appear in the project list. A goal isn't a project and isn't a project task.

## Play

Play is where you run your projects through **channels**. Each channel has its own **captain**, a little Softie critter with a name of its own: "captain" in one of 21 languages, like Capitano, Taichō or Kapitän. You talk to the captain. It never changes your code itself: it reads, decides what each project needs, and sends the work to a **coder** in that project: a GG Coder session that lives in the project. Every job gets a fresh coder with a new conversation that remembers nothing from earlier jobs, so the captain writes each job with everything the coder needs.

Opening Play:

- Click **Play** at the top of the icon rail. It opens the channel you were last in, or your newest one. With no channels yet, click **New channel** in the center.
- The sidebar shows each channel as its own group (click the group's name to fold it): the captain's row first, then a row for each coder that's working right now, marked **Coder**, with its job's title (or **Needs you**, or "Waiting:" and the title for a job waiting its turn). The captain's line says what it's doing: "Leading 2 coders" while coders run (with a dot in each running coder's colour), "Thinking" while it works alone, or **Idle**. A running row has a turning ring and a moving shine on its line; a reply bubble marks **Needs you**. A coder never wears its captain's colour, or one close to it. Click the captain to open the channel's conversation; click a coder to open its conversation, watch it work and type to steer it. When its job ends, the coder's row goes away.
- A coral number counts the open questions on that row. **Search** filters by channel, captain or project name.

Starting a channel:

- Click the **New channel** pencil at the top of Play's sidebar (or press Cmd/Ctrl+N). Type a **Channel name**: one word of letters, digits and dashes, up to 10 characters (like `clients` or `web-app`). Click **Add** to pick its project folders (up to 20), then click **Create channel**, which stays greyed out until there's a name and at least one project. The channel gets its own captain straight away.
- To add a project later, use **Add** on the **Projects** tab of **Space**, or ask the captain; it asks you to confirm.
- Each project is read once and described in two or three lines. While that happens the channel shows "Reading…" with the projects being read, and it opens by itself when they're done. Reading uses a small model and only looks at files.

Jobs:

- Tell the captain what you need ("fix the video editor"). It picks the project by its description and sends the job to that project's coder.
- Only one job works in a project at a time, and one more can wait behind it.
- To stop a coder, tell the captain which project to stop. It stops that coder and cancels any job waiting for that project in this channel. Other channels and projects keep working. This doesn't undo changes already made.
- A coder's thread opens with a "Message from" the captain line. The job itself isn't shown there; the coder gets the whole job, and the sidebar shows its short title. When the coder finishes, its answer always goes back to the captain's conversation, shown there as a "Reply from" the project line with an Open work link to the coder's thread, and the captain decides what's next: it tells you, sends a follow-up, or starts work in another project.
- Each reply has an **Open work** link to the conversation of the coder that did it, so a finished job's work stays one click away.
- The captain checks before it tells you something is done or in place.
- For routine work the captain can use one of GG's recipes (CI fixes, pull request reviews, releases, dependency updates and issue triage), which give the coder standing instructions for that kind of job.

What the captain remembers:

- Each captain keeps a short memory for its channel: rules and preferences you've given it, decisions, lessons learned and lasting facts, one line each, at most 80. Every captain also reads up to 20 facts about you (your name, time zone, how you like to work), so you only say them once.
- It saves only what will matter later, never the details of a job. Rules, preferences and facts about you come only from what you say: a coder's reply or a GG watch notice can't add them.
- It's context, not orders: what you say now always wins. Decisions, lessons and facts that haven't been confirmed for 30 days get checked again before the captain relies on them, and are dropped after 120. An entry can also be saved until a date.
- See it on the **Memory** tab of **Space**: this channel's entries, then the facts every captain shares, each with its kind and age. Hover an entry and click the bin to delete it; the captain hears about it at its next turn. Deleting a channel deletes its memory too.
- The captain also has a log of every job the channel's coders ran, with the date, project, title and how it went, so it can check what was done before it redoes anything.

Watching CI and pull requests:

- Each channel watches its projects' CI runs and your open pull requests every 5 minutes with GitHub's `gh` tool. Both are on for a new channel. Turn either off or on from the captain row's right-click menu: **Stop watching CI** / **Watch CI** and **Stop watching PRs** / **Watch PRs**.
- When a CI run fails, or a pull request gets a review asking for changes, new comments or merge conflicts, the captain gets a notice "from GG watch". It decides whether to start a job for it or just tell you; nothing starts on its own. Failures and reviews from before the first check are skipped, and each one is noticed once.
- Each project also has its own CI and PRs keys, when you add projects and on the **Projects** tab of **Space**, to turn its watchers on or off.
- This needs `gh` installed and signed in (`gh auth login`); without it, watching stays off and the rest of Play works as usual.

The channel's menu:

- Right-click the captain's row.
- **Space** opens the channel's Space in a pane beside the conversation (the **Space** key in the title row opens it too). It opens with **Projects** (with how many there are) and **Memory**. Click **+** to open **Approvals** beside them. Arrow keys move between tabs. The panel button on the right closes the pane. A row under the tabs names the channel.
- On **Projects**, click a project to edit its description and click **Save**, click the reload key to read it again, or remove it. **Add** adds more; each new one is read before the captain hears about it. **Add** stays in the row under the tabs, whether or not the sidebar is hidden.
- **Rename…** changes the channel's name (same rule: one word, up to 10 characters). **Remove** takes the channel and its captain off the sidebar; their conversations stay saved.

Requests:

- Risky steps stop for your yes, even when the job asked for them: `git push`, `git merge`, `gh pr merge`, deleting a branch, installing or upgrading packages (`npm update`, `pip install -U`, `brew upgrade` and the like), and editing dependency files (like `package.json`'s dependencies, `requirements.txt` or `go.mod`) or `.env` files, whether with the edit tools or a shell command. GG Coder checks each command and edit itself before it runs. A coder's helper agents can't take these steps at all; they hand them back to the coder, which asks you. Restoring what's already listed (a plain `npm install`) or only checking for updates (`npm outdated`) doesn't ask, and neither does text written into a file or a commit message (a README that mentions `npm install`).
- Each ask offers "Reject", "This job" and "Allow once". A command that does two of these at once (install, then push) asks about both. "Allow once" runs just this step. "This job" runs it and every step of the same kind (every push, say) until the coder's job ends; the next job asks again. "Reject" means the step doesn't run, and the coder carries on without it and says so. With no answer in 5 minutes the coder also carries on, but the question stays open under **Needs you** until that coder asks something else: answer it later and the coder runs the step then, without asking twice, and tells the captain how it went.
- The **Approvals** tab of **Space** has a switch for each kind: **Pushes**, **Merges**, **Branch deletes**, **Installs**, **Dependency edits** and **.env edits**. **Installs** covers upgrades too. A saved script that does one of these asks as well: GG reads shell, node and python scripts, package scripts and make targets before a coder runs them, and the question names the script. Lit means coders ask you first. Turn one off and that kind always goes ahead in this channel without asking; it takes effect from the next step, even mid-job. All are lit for a new channel.
- Open questions collect under **Needs you**, at the top of the message box. In a captain's conversation it lists every open question in the channel, the captain's and all its coders'; in a coder's conversation, only that coder's. Answer a yes/no or short-choice question in one click (**Approve** / **Reject**, or a risky step's three buttons); click a question to scroll to it, opening the coder's conversation first if it's a coder's.

While it works:

- In Play, the line under the chat shows who is working: its critter, its name, what it's doing now ("Reading App.tsx", "Running pnpm test", "Starting a job in gg-app", "Thinking") and how long it has run. Hover the line to see the full action.
- The critter acts it out: it reads, looks around while searching, types while editing, spins while running a command, buds off a little one when it starts a job, and hops toward you when it **Needs you**. When the turn ends it celebrates **Done** (or slumps if it **Stopped on an error**) for a moment, then the line fades. With reduced motion it holds one still pose.
- What it says along the way and its tool calls stay out of Play's chat, in captain and coder conversations alike: you see its replies, its questions and the messages it gets.
- Only Play does this; Code, Chat and Motion keep showing tool blocks and the usual working line.

HTML in replies:

- In Play, an HTML block in a reply shows as a live preview. Below it, switch between **Preview** and **Code**, copy the HTML, or click **Expand preview** for a large view. The preview runs no scripts and loads nothing from the internet.

Where does Play's data live?

- Channels, with their captains, projects, descriptions and a record of each job's coder conversation, are in `~/.gg/play/channels.json`. Each captain's own folder is `~/.gg/play/channels/<id>`. What the watchers have already seen is in `~/.gg/play/watch.json`. Captains' memory is in `~/.gg/play/memory`: one file per channel, plus `shared.json` for the facts every captain reads. Coders' conversations are kept in `~/.gg/play/sessions`, so they don't show in Code's session lists; Play's folders and captains' conversations never show in Code, Chat or Motion either.

## Common questions

Q: How do I start a new chat?
A: Click **Chat** on the icon rail. Then click the **New chat** pencil at the top of the sidebar, or press Cmd/Ctrl+N.
Q: How do I go back to an old chat?
A: Click it in the sidebar. It reopens with the agent that was last active.
Q: How do I switch to the Therapist or Research agent?
A: There's no picker. Ask in the chat, or just talk about what you need. The agent hands the whole conversation over when the need changes.
Q: How do I make GG forget something?
A: Say "forget …" in a chat, or open **Brain** from the **More** panel and click the bin icon on that entry.
Q: How do I see what GG remembers about me?
A: Open **Brain** in a chat. The **Memories** tab holds facts about you, and **Jiwa** holds instructions on how the agents should behave.
Q: How do I make the chat agents stop doing something?
A: Say "stop doing …" in a chat. It's saved to Jiwa and all three agents follow it.
Q: How do I save a chat?
A: Click **Export chat** in the **More** panel to save it as a Markdown file.
Q: Where are chat skills kept?
A: In `GG Chat/.gg/skills/<name>/SKILL.md` inside your projects folder. They load from the next new chat.
Q: Why can't I start a chat or a video?
A: Chat and Motion need a projects folder. Choose one in **Settings** first.
Q: How do I make a video?
A: Click **Motion** on the icon rail. Pick a starter card or type your request, attach any logo, screenshots or footage, and answer the short question card.
Q: Where is my video saved?
A: In that video's `renders/` folder, inside the `GG Motion` folder in your projects folder, as a versioned `.mp4`. Motion opens the file when it's done.
Q: How do I change a video Motion made?
A: Reopen its session from the sidebar and say what to change. Only that part changes, and the new render gets a new version number.
Q: Can Motion make up images or facts?
A: No. It uses your real product, words and assets, asks for missing ones, and only generates images if you ask.
Q: How do I create a goal?
A: Click **Goal** on the icon rail, then **New goal**. Fill in **Name** and **Goal**, optionally add context and instructions, and click **Create goal**.
Q: Why isn't my goal doing any work?
A: New goals start in briefing, where GG Goals only asks questions. Choose the start option or type "start the goal now".
Q: How do I pause a goal?
A: Click the pause button in the goal's title row (**Pause the goal**). Click it again to resume.
Q: How do I change a goal's instructions or folders?
A: Pause the goal, then open **Goal settings** in the **More** panel, edit, and click **Save**.
Q: How do I watch the workers?
A: In the goal's chat: each worker has a critter row, and the title row counts how many are working and how many tasks are done or failed.
Q: What happens when a goal is done?
A: The title row's mark shows a check, and GG Goals writes its summary in the chat.
Q: How do I delete a goal?
A: In the sidebar, right-click it, choose **Delete…**, then **Delete**. Your attached files are kept, but this can't be undone.
Q: Can workers use a cheaper model?
A: Yes. Set the **Critters** model in the goal's model picker. By default it follows GG Goals.
Q: Where is goal data stored?
A: In `~/.gg/goals/<id>/`, with the goal's details in `goal.json`.

Q: Can the chat look at files in one of my folders?
A: Yes. Click **Add folder** in the **More** panel (the ⋯ key on the bottom bar) and pick the folder. The agents are told about it before their next reply.
Q: What is Play?
A: Channels on the icon rail. Each channel has a captain you talk to, and a coder for each of its projects. The captain sends the coders work and reads their answers; it never writes code itself.
Q: How do I start a channel?
A: Click the **New channel** pencil at the top of Play's sidebar, type a one-word **Channel name** (letters, digits and dashes, up to 10 characters), click **Add** to pick its project folders, then click **Create channel**.
Q: How does the captain know which project I mean?
A: Each project in a channel has a short description, written when it was added. Check or fix them on the **Projects** tab of **Space** (right-click the captain's row, or the **Space** key in the title row).
Q: Why is a job waiting?
A: Another job is already working in that project. The next one starts when it finishes.
Q: A coder wants to push. Where do I say yes?
A: Under **Needs you** at the top of the message box: click "Allow once", "This job" (every push until the job ends) or "Reject". The push doesn't run until you allow it.
Q: Can coders push without asking me every time?
A: Yes. Open **Space**, choose **+** then **Approvals**, and turn off **Pushes**: that channel's coders then push without asking. Turn it back on to be asked again. The other kinds (merges, installs and so on) have their own switches.
Q: How do I stop a channel watching CI?
A: Right-click the channel's captain and click **Stop watching CI**. **Stop watching PRs** does the same for pull requests.
Q: Where is a project's earlier work?
A: In the captain's conversation: each coder's reply has an **Open work** link to the conversation that did the job. The sidebar only lists coders while they work.
Q: How do I make the captain remember something?
A: Just tell it ("always open a PR, never push to main", "I'm in Sydney"). It saves what will matter later and shows it on the **Memory** tab of **Space**. Things about you are shared with every captain.
Q: The captain remembers something wrong. How do I fix it?
A: Tell it, and it corrects or forgets the entry. Or open **Space**, find it on the **Memory** tab and delete it.
Q: Can an HTML preview in Play run code?
A: No. It runs no scripts and loads nothing from the internet. Use **Code** to see the source.
