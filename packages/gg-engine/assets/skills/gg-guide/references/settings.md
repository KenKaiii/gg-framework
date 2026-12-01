# Settings

## Contents

- Opening Settings
- The tray Settings dialog
- General
- AI Providers
- Remote
- MCP
- Steroids
- About
- What is not in Settings
- Common questions

Settings is where you set up GG Coder: how it looks, sounds and behaves, your project folder, your AI providers, your Telegram bot, extra tools (MCP servers) and Steroids. It also has an About page.

## Opening Settings

- Click **Settings** at the bottom of the icon rail on the left of any window. On macOS and Windows the tray menu also has a **Settings** item.
- Settings fills the window. The icon rail stays on the left, and beside it the Settings list takes the place of the session sidebar: **Settings** at the top, a **Search** field (**Search settings**) that filters the list, then the pages in groups:
  - **App**: **General**, **Remote**
  - **Agent**: **AI Providers**, **MCP**, **Steroids**
  - **GG Coder**: **About**
- The installed version sits at the bottom of the list, for example "GG Coder 0.122.0".
- Click a page to open it, or use the Up and Down arrow keys to move through the list. In the search field, Enter opens the first match.
- Each page has a title and a one-line subtitle, then one column of titled sections. Each row has its name and a short description on the left and its control on the right. There are no buttons or badges next to the page title.
- In a narrow window the list shows as a row of tabs above the page instead.
- Click **Back** (the arrow at the top of the list) to return to where you were, or use any button on the icon rail. Home then re-checks your folder and providers.
- Settings has no sidebar toggle; its list always shows.
- GG Coder opens Settings for you when something is missing. Starting a session without a project folder shows "Set a workspace folder first." and opens General. With no AI provider connected it shows "Connect an AI provider first." and opens AI Providers.

## The tray Settings dialog

- On macOS and Windows, the menu-bar (tray) menu has a **Settings** item. It opens a smaller dialog titled **Settings** over the current window.
- It has the same settings as the General page, in the same rows: **Full Disk Access** (**Grant access…** until it's granted), **Appearance** (Light, Dark or Auto), the **Sound**, **Home animation** and **Keep awake** switches, and **Project folder** with **Choose…**. Appearance, Effects and Power apply as soon as you change them.
- In this dialog the project folder is only saved when you click **Save**. **Cancel** closes it without saving the folder.

## General

General opens first. It has no Save button: every change saves as soon as you make it.

### Window

- **Appearance**: three small pictures, **Light**, **Dark** and **Auto**. Click one to pick it. Auto follows your computer's light or dark setting.
- The default is Dark.
- The change applies right away, to every GG Coder window.

### Effects

- **Sound**: a switch for all of the app's sound effects: soft terminal-style ticks and short muffled tones, such as the few quick ticks and soft chime when GG finishes a turn. It is on by default. Turning it back on plays a click to confirm.
- **Home animation**: a switch for the dissolving title on Home. With it off, Home shows a still frame. It is on by default.
- Both choices are kept on this computer and last after a restart.

### Power

- **Keep awake**: a switch that stops your computer from going to sleep while the agent is working. The screen can still turn off.
- It is on by default. The change applies right away, including to a task already running, and is remembered.

### Files

- **Project folder**: the folder where new projects are created. The example text in the box is /Users/you/gg-projects.
- Click **Choose…** to pick a folder, or type a path in the box and press Enter or click outside it. Either way it saves immediately and "Project folder saved." appears.
- If you clear the box, nothing is saved and the folder you saved before comes back.
- If you have never saved a folder, the row says "Not saved yet. Press Enter to use this folder, or choose another". Until you save one, opening a workspace sends you back here.
- Changing the folder doesn't affect your saved models, Autopilot choices, hidden projects or local endpoints.
- **Full Disk Access** (macOS only): shows **Granted** with a ✓ once GG Coder has it. Otherwise it shows a **Grant access…** button, which opens your computer's System Settings so you can turn it on. GG Coder checks again each time you switch back to its window, so the row updates on its own. The row is hidden on systems where there is nothing to grant.

## AI Providers

- Lists every AI provider you can connect, in sections: United States, Japan, Gateways and China (and Other if there are any). Each section heading shows how many are connected, for example "1 of 3".
- Each provider is one row saying **Connected with your account**, **Connected with an API key** or **Not connected**.
- A connected row shows **Connected** with a ✓ and a **Manage** button. Other rows have a **Connect** button.
- **Connect** opens the provider's sign-in: sign in through your browser, or paste a key into the **Paste your API key** box and click **Connect**.
- In **Manage**, **Replace** swaps in a new key or sign-in and **Disconnect** removes it. With both methods connected, the bottom button reads **Disconnect both**.
- **On your machine** has two more rows: **Local models** (**Set up**) and **Hugging Face** (**Connect** or **Manage**, plus **Browse**). They set up models that run on your own computer.
- You need at least one connected provider (or a local model) before you can start a session or Remote.
- Choosing a model and thinking level is not done here; it's in the Model panel inside a session. See the models and sign-in page for every provider and the Model panel.

## Remote

Remote lets you message your agent on this computer from your phone, using your own Telegram bot.

### Bot

- **Bot token**: create a bot with @BotFather in Telegram (send /newbot), then paste the token it gives you. If a token is already saved, the row shows a shortened version. Leave the box blank to keep the saved token.
- **Your Telegram user ID**: your numeric Telegram ID. Message @userinfobot in Telegram to find it. The box accepts only digits.
- **Save bot** checks the token and saves your bot. On success "Telegram connected." appears; if the check fails, the error appears under the boxes.

### Serving

- **Status** shows **Live** with a ✓ while the bot is running, and **Off** when it isn't.
- **Start serving** starts the bot. It stays greyed out until a bot is saved ("Save your bot first"), and needs a connected AI provider. Once it's running, "Serving on Telegram. Message your bot." appears.
- **Stop serving** turns the bot off.
- On macOS and Windows, the tray menu's Remote item reads "Remote · Turn off" while the bot is running.

## MCP

MCP servers are extra tools your agent can use.

### Servers

- Lists the servers for the scope chosen under **Where** below. The section heading says **Global** or **This project**.
- Each row shows the server's name, its tool count (or **Requires login**), and its state: **Ready** with a ✓, **Needs you** with a ?, or **Failed** with a ×.
- **Sign in** appears on a server that needs you to log in. The × button at the end of a row removes that server.
- If nothing is set up yet, the list says "No MCP servers yet".

### Add a server

- **Command**: paste a `claude mcp add` command, for example `claude mcp add --transport http notion https://mcp.notion.com/mcp`.
- **Where**: choose **Global** for every project, or **Project** for one project. With Project, a **Project** row appears: type the project's path or click **Choose…** to pick the folder.
- Click **Add server** (or press Enter in the command box).
- Windows that are already open load a new server right away.

## Steroids

Steroids lets your agent read current code from real repositories on your computer before it writes code. It is free and works offline.

- **Corpus** section:
  - **Status** shows **Connected** with a ✓ (with the version, number of repos and files, and disk space used), **Not installed** with an **Install Steroids** button, **Broken** with a × and the error, or **Empty corpus** with a ? when it is installed but has no repos.
  - **Add repos**: ask the agent to "curate a Steroids corpus for this project".
  - **How it works**: **Read the README** opens the Steroids documentation.
- When Steroids is not connected, a **?** appears next to **Steroids** in the Settings list.

## About

- At the top, a line from Ken types itself out. Click it to finish the line or go to the next one.
- **Ken** section: **Learn with Ken on Skool** (**Open Skool**) and **YouTube** (**Watch**).
- **Releases** section:
  - Four figures: **Your version**, **Releases** (how many there have been), **CLI since** and **App since**.
  - A calendar with one square per day since the first desktop app release, in steps of grey from **Less** to **More**. Brighter squares mean more releases that day. Point at a day, or move to it with the arrow keys, to read what shipped under the calendar. The day your installed version shipped is marked **Your version**.
  - **Release notes**: **Read every release** opens the full list of release notes.
- **Licence** section: **GNU AGPL-3.0** (free software, no warranty) with a **Source code** link, and **Credits** for the fonts and Home's picture.

## What is not in Settings

- Model and thinking level: the Model panel in each session, saved per project.
- Ken's model: the Ken target in the Model panel.
- Autopilot is switched on per project inside a code window.
- Other agent behaviour (for example compaction) has no switch in the app.

## Common questions

Q: Where is Settings?
A: Click **Settings** at the bottom of the icon rail on the left of any window. On macOS and Windows the tray menu also has a **Settings** item.

Q: Do I need to press Save?
A: Not on the Settings screen; every change saves as you make it. Only the tray Settings dialog has a **Save** button, and it only saves the project folder.

Q: How do I switch to light mode?
A: In **General**, under **Appearance**, click **Light**, or **Auto** to follow your computer. It applies to every window at once.

Q: How do I turn off the sounds?
A: In **General**, under **Effects**, turn off the **Sound** switch.

Q: How do I stop the moving title on Home?
A: In **General**, under **Effects**, turn off the **Home animation** switch.

Q: Why does my computer stay awake?
A: The **Keep awake** switch under **Power** is on by default while the agent works. Turn it off to let the computer sleep; the screen can still sleep either way.

Q: Where are new projects created?
A: In the folder under **Project folder** in General, under **Files**. Click **Choose…**, or type a path and press Enter.

Q: It keeps saying "Set a workspace folder first."
A: Open **General** and press Enter in the **Project folder** box, or click **Choose…** to pick a folder. It saves right away.

Q: Where do I add my API key?
A: In **AI Providers**. Click **Connect** on the provider's row, paste the key and click **Connect**.

Q: Where do I change the model in Settings?
A: There is no model setting in Settings. Click the model name in the bar under the message box in a session.

Q: How do I use GG Coder from my phone?
A: In **Remote**, paste your bot token and Telegram user ID, click **Save bot**, then **Start serving**.

Q: How do I add an MCP server?
A: In **MCP**, paste a `claude mcp add` command into **Command**, choose **Global** or **Project** under **Where**, and click **Add server**.

Q: Why is there a dot next to Steroids?
A: Steroids isn't connected. Open the page to install it or to see why it isn't working.

Q: Where is Full Disk Access?
A: In **General**, under **Files**. It only appears on macOS. Click **Grant access…** to open System Settings; once it's on the row shows **Granted**.

Q: How do I find a setting quickly?
A: Type in the **Search** field at the top of the Settings list. It filters the pages; press Enter to open the first match.

Q: How do I see what changed in each release?
A: Open **About**, point at a day in the release calendar, or click **Read every release**.

Q: Is the bot running?
A: Open **Remote** and look at **Status** under **Serving**: **Live** means it's running, **Off** means it isn't. Use **Start serving** or **Stop serving** next to it.
