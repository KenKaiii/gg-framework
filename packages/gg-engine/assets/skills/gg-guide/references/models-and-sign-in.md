# Models and sign-in

## Contents

- Where providers are connected
- The providers list
- Connecting a provider
- Providers and their routes
- Using your Claude subscription
- Using your ChatGPT plan
- When plan usage runs out
- Disconnecting
- Retired sign-ins
- The Model panel
- Does my model choice stick?
- Paid fast models
- Thinking levels
- Ken's and the Critters' model
- Local models
- Downloading from Hugging Face
- Usage rings
- Common questions

How to connect AI providers in the GG Coder desktop app, choose a model and thinking level, use local models, and read your plan usage.

## Where providers are connected

- Click **Settings** at the bottom of the icon rail and choose **AI Providers** in the Settings list.
- If the list can't be read, the page says "Couldn't read your AI providers." with a **Try again** button.
- GG Coder also sends you here itself: if you try to start a session with no provider connected, it shows "Connect an AI provider first." and opens this page. Code's start page also shows a **Connect an AI provider to start working.** card until one is connected, and Home shows **Connect AI**.
- Every window shares the same sign-ins. Connecting or disconnecting in one window updates the others.

## The providers list

- Providers are listed in sections by region: United States, Japan, Gateways and China, then Other if there are any. Each section heading shows a count such as "1 of 3".
- Under each name is the tool version when available, otherwise a short sign-in method. Anthropic shows GG’s Claude Code version. Click **Connect** to add an account, or the **Manage** chevron to change one. OpenRouter’s **Sync models** stays inside its account dialog.
- **Show in model picker** hides or restores a connected provider in model lists, search and favourites. It applies across windows on this computer. It does not sign you out, unstar models or switch the current model. If the picker is empty, turn a provider back on here.
- **Refresh providers and check for updates** checks connections and tools. Claude Code’s **Install** or **Update** button uses the build compatible with GG Coder, not a shell installation. The old and new versions appear together when an update is available. If it fails, use **Retry**. Closing Settings doesn’t cancel the download.
- Ollama’s version is the client’s, even if the server is stopped. Its download or update button opens the official site. Finish the update and restart Ollama as directed, then return to GG to recheck.
- The **On your machine** section also includes: **Local models**, with **Set up**, and **Hugging Face**, with **Connect** or **Manage** for your Hugging Face token and **Browse** to find models.

## Connecting a provider

Click **Connect** (or **Manage**) on a provider's row to open its "Connect" window. It lists the models that provider offers. There are three kinds of connection:

1. Sign in through your browser (Anthropic and OpenAI only). If the provider asks for it, paste the code or callback URL back into the app and click **Submit**.
2. A pay-per-token API key from the provider's console. Paste it into the **Paste your API key** box and click **Connect** (or press Enter).
3. A plan key: some subscriptions connect by pasting a key. Under **Key type**, pick the plan option before pasting.

- When a provider offers both a sign-in and a key, the window first shows one card for each. Each card says in one line what it bills, with **Connect** (or **Replace** when already connected) and **Disconnect**.
- Both methods can be connected at once. The one being used is marked **In use** and the other **Standby**. A line under the cards explains which one wins.
- After choosing a method you can click **Back** to return to the comparison. **Cancel** stops a sign-in that is waiting.

## Providers and their routes

- Anthropic: Sign in with Claude (your Claude Pro or Max plan), or an Anthropic API key (pay-per-token). The key is used only while you are not signed in with Claude.
- OpenAI: **Continue with ChatGPT** (your ChatGPT plan), or an OpenAI API key (pay-per-token). The plan is used first; the key takes over while the plan's usage is out, then it switches back.
- ChatGPT ties GG Coder to the account and workspace you first signed in with. To use another one, or if ChatGPT's page says the app is "only available to members of its workspace", click **Use a different account or workspace** in the sign-in box, even while it is still waiting. In the terminal, `ggcoder login` asks which one to use.
- Kimi (Moonshot): key only. Key type "Kimi Code plan" (create it in the Kimi Code Console) or "Moonshot API" (pay-per-token). With both set, the plan key is used first and the Moonshot key covers models the plan doesn't include.
- Xiaomi (MiMo): key only. Key type "Token Plan" or "API Credits". UltraSpeed runs on the Token Plan (Pro and Max plans only) at 10x MiMo-V2.6-Pro's credit rate, or on API Credits at a higher per-token rate.
- MiniMax: one key box. An M Plan key bills your plan; a pay-as-you-go key is pay-per-token. The key you paste decides which.
- Z.AI (GLM): pay-per-token key only. GLM Coding Plan quota can't be used in GG Coder.
- xAI (Grok): API key only. SuperGrok and X Premium usage can't be used.
- OpenCode Go: an OpenCode API key from a workspace subscribed to Go; uses your Go subscription.
- OpenCode: an OpenCode API key billed to your Console credits. Free-tier models only run inside OpenCode, so they are not listed.
- Gemini (a Google AI Studio key), DeepSeek, Sakana (Fugu) and OpenRouter: API key, pay-per-token.
- OpenRouter also has an optional API base URL, so you can point it at any compatible gateway. Once connected, **Sync models** loads the list that endpoint serves, and **Use built-in list** goes back. Changing only the URL shows a **Save base URL** button.

## Using your Claude subscription

- Open **AI Providers**, click **Connect** on the Anthropic row, then Connect on the Sign in with Claude card and click **Continue**. Finish the sign-in in your browser.
- Claude plans run through Anthropic's official Claude Code. If it isn’t installed yet, GG Coder downloads it automatically the first time you pick this.
- Claude Code holds the login; GG Coder never stores the token itself.

## Using your ChatGPT plan

- Click **Connect** on the OpenAI row, then Connect on the **Continue with ChatGPT** card and click **Continue with ChatGPT**.
- After your first sign-in on this computer, a window titled "You're using your ChatGPT plan" appears, with **Manage usage** (opens ChatGPT's usage settings, where you can set a limit for GG Coder) and **Got it**.
- While an OpenAI model is in use on the plan, the Model panel shows "Using ChatGPT plan · **Manage usage**".
- On a ChatGPT plan, ask to search the web and your selected model can search and answer in one streamed request, with clickable sources. If the model rejects native search, GG Coder uses its built-in search instead. OpenAI API keys use the built-in search directly.
- A filtered search can still run separately. GG Coder can reuse an identical separate lookup for up to 60 seconds in the same session. It doesn't cache searches the model runs inside an answer.

## When plan usage runs out

- ChatGPT plan: if an OpenAI API key is also connected, requests move to the key until the usage window resets. The connect window then says, for example, "Subscription usage is out for ~3h — requests are using the OpenAI API key until it resets."
- If no key is connected, you get the provider's usage-limit error with its reset time, never a silent switch to paid billing.
- In the chat, the error comes with a model picker labelled "Switch provider" so you can move to another provider straight away. Other errors offer "Choose model".

## Disconnecting

- Click **Manage** on the provider's row. On a two-method provider, each card has its own **Disconnect**.
- The **Disconnect** button at the bottom left removes everything for that provider. On a two-method provider it shows only when both are connected, as **Disconnect both**.

## Retired sign-ins

- Some older sign-ins no longer work: the old ChatGPT/Codex token, the old pasted Claude token, the old Kimi and xAI sign-ins and the Google sign-in for Gemini. They never count as connected.
- **AI Providers** shows a notice such as "Your old Claude sign-in no longer works. Sign in with Claude again to keep using your subscription." with **Reconnect** and **Dismiss**.
- **Reconnect** opens that provider's connect window; connecting again clears the old entry. **Dismiss** removes only the dead sign-in.

## The Model panel

- In a session, the model button sits at the right end of the bar under the message box. It shows the provider's logo, the model name, a small three-block gauge and the word for the thinking level (in a colour that rises from grey through blue to coral at Max), and "paid" when a paid fast model is on. In a narrow window the word goes first, then the model name; the logo and gauge stay.
- Click it to open the Model panel. It floats just above the button (or below it, when there's no room above) and the message box stays usable under it. A click outside it or Escape closes it.
- It opens small: your current model, then **Reasoning**. Click the current model, press the Up or Down arrow, or just start typing to open the full list: the provider logos (★ starred first), the search box and the models.
- Type in the search box (it reads "Search N models") to filter by model or provider name, for example "opus" or "kimi code". Use the arrow keys and Enter, or click. Escape clears the search, then folds the list back to the small view, then closes the panel.
- Models are grouped by provider, with the context size on the right. The checkmark stays on the current model as you move through the list. Only models from connected providers and local servers are listed.
- Greyed-out rows can't be picked. They say why: "no tool calling", what your plan or keys are missing, or "main chat only".
- You can't switch while the agent is working: "Can't switch models while the agent is working. Stop it or wait."
- If models fail to load, the panel says "Couldn't load models from the agent. Reopen the project to try again."
- A switch partway through a conversation leaves a quiet line in the chat, for example "Switched from Opus 5.6 to Sol 6.2", so you can see which model wrote what. It stays when you reopen the conversation.

## Does my model choice stick?

- Each Code session remembers its own model and thinking level, even after a restart. Switching models in one session doesn't change another session in the same project.
- A new Code session starts with the last model you picked in that project. After that, it keeps its own choice.
- A project you have never opened starts on the model you picked most recently anywhere.
- Paid fast models are the exception (see below).

## Paid fast models

- Some fast modes, such as Claude Fable 5.2 Fast and MiMo UltraSpeed, cost real money. The row shows its cost note.
- Picking one asks first: "spends real money", with **Cancel** (the default) and **Use it and pay**.
- It lasts for the current session only. New sessions, restarts and new windows go back to the standard model, and Ken and helper agents never use it.

## Thinking levels

- The **Reasoning** slider sits at the foot of the Model panel. Its notches are **Off** (when available) plus each level the current model supports, from **Minimal**, **Low**, **Medium**, **High**, **X-High** and **Max** (some OpenAI models also offer Ultra). Drag the knob, click a spot on the track, or focus it and use the arrow keys, Home and End. The fill behind the knob gets denser and brighter as the level rises.
- The levels change with the model. When you switch to a model that doesn't support your level, thinking stays on at a level it does support; if thinking was off it stays off where supported.
- Claude Opus 5.6 and Sonnet 5.6 always use adaptive thinking. They start at Medium and go from Low to Max, including X-High. Neither has a Fast option on the direct Claude API.
- Thinking can't be changed while the agent is working. In Code, the choice is saved for that session like the model.

## Ken's and the Critters' model

- In a code window the top of the Model panel has two targets: **GG** and **Ken**.
- Under Ken, choose "Follow GG" to use GG's model, or pick a model to pin Ken to it. The pin is saved for the project. Ken's model can't change while GG or Ken is working.
- In a Goal the second target is "Critters", which follow "GG Goals" unless you pin a model.
- Paid fast models show "main chat only" here and can't be picked.

## Local models

- Click **Set up** on the **Local models** row in **AI Providers**. GG Coder finds Ollama by itself and lists its models. For LM Studio, llama.cpp, vLLM or another OpenAI-compatible server, use **Add endpoint**.
- Point at a model to see its context size, what it supports (tool calling, vision, thinking) and whether it is loaded.
- **Scan** checks again. **Add endpoint** opens **Endpoint URL**, **Name**, **API key** and **Context length** (each optional), then **Save**. Leave context length empty to use what the server reports.
- Remove an added server with its **Remove** button.
- To use one, open the **Model** panel in a session and pick it from the local group. A model without tool calling can't run the agent.
- If Ollama runs a model with a small context, raise its context length in Ollama's settings, then pick the model again.

## Downloading from Hugging Face

- Click **Browse** on the **Hugging Face** row to open "Add a Hugging Face model". Search, then click a result to download it with Ollama.
- Progress is shown. **Hide** closes the window without stopping the download; **Cancel download** stops it.
- When it finishes it says it is installed in Ollama and ready to pick. **Download another** starts a new search.

## Choosing a model for one queued turn

While GG works, press Enter to queue the message. Point at the queued message, click **Send next**, then **Choose model**. Confirm paid usage when prompted. This leaves the active run alone. If the model becomes unavailable, choose an available model or retry before the queue can continue.

## Usage rings

When the provider supplies the duration and next reset, the plan bar marks the percentage of the window already elapsed. Focus the ring to hear elapsed time alongside usage. This is not a prediction. Last-known or incomplete readings omit the time marker.

- Two small rings sit at the right end of the bar under the message box, after the model name. Hover one, or Tab to it, for its card.
- The plan ring shows on a Claude sign-in or a Kimi Code plan key. It fills to whichever limit is most used. Its card is headed with the plan (for example "Anthropic plan") and has a row per limit (5-hour and weekly): a bar, the percentage and when it resets ("Resets in 2h 14m"). It turns amber from 80% and red from 95%.
- Claude figures update after each request, so the plan ring appears once you have sent one.
- The context ring shows how full the conversation is: its card has **Context**, the percentage, the tokens used out of the model's window and how many are left. It turns amber from 75% and red from 90%.
- If usage can't be fetched, the last known figures stay up, and the card says "Last known".

## Common questions

Q: Where do I change models?
A: In a session, click the model name at the right end of the bar under the message box. The Model panel opens; search and pick a model.

Q: How do I use my Claude subscription?
A: In Settings, **AI Providers**, click **Connect** on the Anthropic row and connect Sign in with Claude. It needs a Claude Pro or Max plan, and GG Coder downloads Claude Code (about 140 MB) once.

Q: How do I use a local model?
A: Start Ollama, LM Studio or another local server, open **Local models** in **AI Providers** and click **Scan** for Ollama or **Add endpoint** for anything else. Then pick the model in the Model panel.

Q: How do I use my ChatGPT plan?
A: Click **Connect** on the OpenAI row in **AI Providers** and use **Continue with ChatGPT**. You can also add an OpenAI API key to cover you when the plan's usage runs out.

Q: Will my model choice be kept for new sessions?
A: Reopening a Code session restores its choice. A new session starts with the last model you picked in that project. Paid fast models are not kept.

Q: Why is a model greyed out?
A: It can't call tools, your plan or keys don't cover it (the row says what it needs), or it is a paid model in Ken's list.

Q: Why can't I switch models?
A: Models and thinking can't change while the agent is working. Stop it or wait for it to finish.

Q: How do I change how hard the model thinks?
A: Click the model button under the message box and move the **Reasoning** slider at the foot of the panel. The levels offered depend on the model.

Q: Can Ken use a different model from GG?
A: Yes. In the Model panel choose the Ken target and pin a model, or "Follow GG" to match GG.

Q: What do In use and Standby mean?
A: With both a sign-in and a key connected, In use is the one requests go through and Standby is the backup.

Q: My plan ran out. What now?
A: Connect a pay-per-token key for that provider, or click "Switch provider" in the error to use another model until the reset time.

Q: How do I disconnect a provider?
A: Click **Manage** on its row in **AI Providers** and click **Disconnect**, or **Disconnect both** to remove both methods.

Q: Can I use my GLM Coding Plan or SuperGrok?
A: No. Z.AI and xAI only work with pay-per-token API keys in GG Coder.

Q: How do I download a model from Hugging Face?
A: Click **Browse** on the **Hugging Face** row, search, and click a result. It downloads into Ollama and then appears in the Model panel.

Q: Where do I see how much of my plan I've used?
A: Hover the plan ring at the right end of the bar under the message box (Claude sign-in or Kimi Code plan). Its card shows each limit and when it resets.

Q: It says my old sign-in no longer works.
A: Click **Reconnect** on the notice in **AI Providers** and connect again, or **Dismiss** to remove the dead sign-in.
