# @kenkaiiii/gg-ai

## 9.1.1

## 9.1.0

## 9.0.1

## 9.0.0

## 8.9.0

## 8.8.0

## 8.7.12

## 8.7.11

## 8.7.10

## 8.7.9

## 8.7.8

## 8.7.7

## 8.7.6

## 8.7.5

## 8.7.4

## 8.7.3

## 8.7.2

## 8.7.1

## 8.7.0

## 8.6.4

## 8.6.3

## 8.6.2

## 8.6.1

## 8.6.0

## 8.5.0

## 8.4.2

## 8.4.1

## 8.4.0

## 8.3.2

## 8.3.1

## 8.3.0

## 8.2.0

## 8.1.7

## 8.1.6

## 8.1.5

## 8.1.4

## 8.1.3

## 8.1.2

## 8.1.1

## 8.1.0

## 8.0.0

## 7.16.1

## 7.16.0

## 7.15.0

## 7.14.3

## 7.14.2

## 7.14.1

## 7.14.0

## 7.13.3

## 7.13.2

## 7.13.1

## 7.13.0

## 7.12.0

### Patch Changes

- b6d2b90: Keep OpenAI conversations working when MCP tools such as REA accept mixed-type arguments that cannot use strict validation.

## 7.11.0

## 7.10.0

## 7.9.1

## 7.9.0

## 7.8.1

## 7.8.0

## 7.7.6

## 7.7.5

## 7.7.4

## 7.7.3

## 7.7.2

## 7.7.1

## 7.7.0

## 7.6.0

## 7.5.0

## 7.4.1

## 7.4.0

## 7.3.1

## 7.3.0

## 7.2.0

## 7.1.0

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

## 6.4.0

## 6.3.0

## 6.2.2

## 6.2.1

## 6.2.0

## 6.1.0

## 6.0.2

## 6.0.1

## 6.0.0

### Patch Changes

- c1e0cd6: Stop three prompt-cache rewrites in long sessions. A message sent while the agent is still working (your own steering, or the agent's completion-gate, re-grounding, stream-recovery and review nudges) now continues the run instead of starting a new turn, so the run's reasoning is kept and its cached history is reused instead of re-sent. Cache prewarm now applies the stale tool-output prune the next request would make, and skips warming when that request (or a post-turn compaction) is going to compact anyway, so it no longer writes a whole history that is discarded on the very next request. On 5-minute cache routes, pruning old tool output now leaves a cache breakpoint at the point the prune made stable (new `Message.cacheAnchor` hint in gg-ai), so the next prune re-sends only what follows it instead of the whole conversation; 1-hour routes keep their existing breakpoints.

## 5.109.0

### Minor Changes

- ce3827c: **GLM-5.4 is here, with a GLM Coding Plan key route.** Z.AI now takes two kinds of key: a GLM Coding Plan key (Coding Plan endpoint, `api.z.ai/api/coding/paas/v4`, stored as `glm-coding`) and the existing pay-per-token Z.AI API key. Each endpoint now serves a different flagship: GLM-5.4 runs on the Coding Plan key only (the standard endpoint refuses it), and GLM-5.3 on the pay-per-token key only (the Coding Plan endpoint stopped serving it when 5.4 landed). GLM-5.3-Flash runs on either, plan key first. GLM-5.4 is the new GLM default; the model picker greys out whichever flagship your key can't run.

  GLM-5.4 reads images natively (verified live), so its image attachments go inline instead of through the zai_vision MCP server, which GLM-5.3 still uses. It has a 1M context, all five thinking levels (low to max) and a max default. The Z.AI MCP servers (vision, web search, web reader, zread) now start only for GLM models that can't read images (GLM-5.3); GLM-5.4 and 5.3-Flash use GG Coder's own web_search, web_fetch and Steroids tools. Switching between those models reconnects the servers. When they do start, they use whichever GLM key is connected, Coding Plan first.

  **GLM-5.3 thinking follows Z.AI's narrower ladder.** The endpoint now accepts only `low`, `high` and `max` for 5.3, and refuses to turn its thinking off. The picker offers those three; a saved `medium` or `xhigh` drops to the rung below; and "thinking off" no longer sends the rejected `disabled` toggle, matching Kimi K2.7.

## 5.108.0

## 5.107.0

### Patch Changes

- 1d64d55: Updated the bundled HTTP client (undici) to 7.30.2, which fixes its published security advisories, so installing GG Coder's packages no longer reports a high-severity `npm audit` warning for it.

## 5.106.1

## 5.106.0

## 5.105.0

### Minor Changes

- cecf292: Add Gemini 4 Hydrogen (`gemini-4-hydrogen`), Argon (`gemini-4-argon`) and Carbon (`gemini-4-carbon`), each with a 1M window, 64K output and image and video input, and Gemini 3.6 Flash (`gemini-3.6-flash`), which replaced 3.5 Flash. Gemini 3.1 Flash Lite stays the Gemini default. Gemini 4 and later get a thinking level instead of a token budget, the way Gemini 3 does (a budget 400s there).

## 5.104.0

### Minor Changes

- 7c90836: Replace GPT-6 Astra with GPT-6.2 Astra (`gpt-6.2-astra`) and GPT-6.1 Sol with GPT-6.2 Sol (`gpt-6.2-sol`), plus their Fast variants. Both have 1.05M context on the public Responses API (922K max input), 128K output and text+image input. Astra costs $8/$40 per MTok (cached input $0.40) and Sol $2/$10 (cached input $0.10). The 272K ChatGPT-plan window, the `low` default effort and the full ladder up to `ultra` carry over from the models they replace.

  GPT-6.2 Sol is the new OpenAI default (registry, CLI, benchmarks). The login hub, footer names, READMEs, Fast mode, Ultra delegation and subagent policy now use the 6.2 ids. `gpt-6-astra` and `gpt-6.1-sol` are retired, so a saved session still on one falls back to the provider default on next start.

### Patch Changes

- 7c90836: When OpenAI stops ChatGPT plan requests with `subscription_sharing_usage_limit_exceeded`, the desktop error now says the limit can be the plan's or the one ChatGPT sets for GG Coder, and offers a Manage usage button that opens chatgpt.com/settings/usage. It used to say "Wait for the reset, or use another provider", which left users thinking GG Coder was broken. A `subscription_sharing_usage_unavailable` reply (OpenAI couldn't check usage) no longer shows as "usage limit reached".

## 5.103.0

## 5.102.0

## 5.101.0

## 5.100.3

## 5.100.2

## 5.100.1

## 5.100.0

## 5.99.0

## 5.98.2

## 5.98.1

## 5.98.0

### Minor Changes

- ec684b8: Add OpenCode as two providers: **OpenCode Go** (the subscription) and **OpenCode** (pay-as-you-go), each connected with an OpenCode Console API key (#142). Every request carries GG Coder's own User-Agent and a stable `x-opencode-session` per conversation, which Go requires; calls made outside a conversation (summaries, the prompt enhancer) share one fallback id. Models are listed as `opencode-go/<id>` and `opencode/<id>` and run over the gateway's Chat Completions API, so only the models OpenCode serves on that API are offered (19 of Go's 30 today); models whose own API is Responses, Anthropic Messages or Gemini are left out for now. Requests cap output with `max_tokens` and return earlier thinking as `reasoning_content`, which the gateway's backends require. The desktop app reads each connected plan's public model list (context, output cap, image input, effort levels) and refreshes it every six hours; pay-as-you-go leaves out the free tier, which only runs inside OpenCode. Kimi K3, GLM-5.3 and GLM-5.3-Flash are built in for the CLI and offline starts.

  - gg-ai: new `opencode` and `opencode-go` providers.
  - gg-core: `parseOpenCodeCatalog`, `OPENCODE_CATALOG_URLS`, `OPENCODE_PROVIDERS`, `formatOpenCodeModelId`.

## 5.97.1

## 5.97.0

### Minor Changes

- 4900c19: Add Claude Fable 5.2 (`claude-fable-5-2`, released 2026-11-09) to the model registry — 1M context, 128k output, image input, always-on adaptive thinking, now $8/$40 MTok (down from $10/$50) with cache reads at $0.20/MTok. It replaces Fable 5.1, which is retired from the registry, model picker and login copy — a session still pinned to it falls back to the provider default on next start. The API surface matches 5.1 (no forced tool use, no prefill, no sampling params), so no call path changes.

  Add Claude Fable 5.2 Fast (`claude-fable-5-2-fast`): the same model in fast mode at up to 2.5x output speed, billed to Claude usage credits at $16/$80 MTok, with the same paid-model confirmation as Opus 5.5 Fast. The thinking picker now offers `xhigh` on the Fable line, which Anthropic supports on all five effort levels. Fast-mode refusals now point back to "the same model without Fast" instead of always naming Opus 5.5.

## 5.96.2

## 5.96.1

## 5.96.0

## 5.95.4

## 5.95.3

## 5.95.2

## 5.95.1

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

## 5.94.0

### Minor Changes

- 5092ebc: Updated Claude sign-in. Claude Pro/Max plans now connect through Anthropic's official sign-in, and an Anthropic API key is also an option. If you were signed in to Claude before, sign in once more (`ggcoder login`, or AI Providers in the desktop app) to keep using Claude models. Removed `loginAnthropic`, `refreshAnthropicToken` and `getClaudeCliUserAgent`.
- 5092ebc: Add GPT-6.1 Terra (`gpt-6.1-terra`, released 2026-10-26) and its Fast mode (`gpt-6.1-terra-fast`, 1.5x speed). It has a 1.05M context window on the public Responses API, 500K on the ChatGPT OAuth/Codex route, 128K output and text+image input, and costs $1/$5 per MTok (cached input $0.05). It starts at `low` effort and runs the full ladder up to `ultra`, which maps to xhigh plus the async-subagent orchestration prompt, the same as Sol and Astra. GPT-6.1 Sol stays the OpenAI default.

## 5.93.0

## 5.92.0

## 5.91.2

## 5.91.1

### Patch Changes

- 8627ee6: Radio no longer keeps playing after the app crashes or is force-quit: the next start stops the leftover player, but only when it is still playing that station, so an unrelated process that reused the ID is never touched. On Windows, stopping a station now stops the real player behind a launcher too. Custom local endpoints can pin a context length (a new field in Local models), and llama.cpp-style servers that report `meta.n_ctx` get their real window. OpenRouter keys can point at a compatible gateway with an optional base URL, changeable without pasting the key again, and "Sync models" replaces the built-in OpenRouter list with what that endpoint actually serves (tool-capable models only, with their context, output cap, image support and effort levels). A model that lists its own effort levels gets exactly those in the picker, and the chosen one is sent as-is, so `max` is no longer sent as `xhigh`.

## 5.91.0

## 5.90.0

## 5.89.0

## 5.88.1

## 5.88.0

## 5.87.3

### Patch Changes

- Anthropic OAuth requests that don't pass `userAgent` now send the live Claude Code version instead of `claude-cli/2.1.75`, which Anthropic rejects for Opus 5.5. The offline fallback is now 2.1.316, and older cached versions are raised to it.

## 5.87.2

## 5.87.1

## 5.87.0

## 5.86.3

## 5.86.2

## 5.86.1

### Patch Changes

- 1c91814: Fix Grok subscription (OAuth) chats failing with HTTP 426: report Grok CLI version 1.0.67, since xAI's chat proxy now rejects clients below 1.0.13.

## 5.86.0

## 5.85.0

## 5.84.3

## 5.84.2

## 5.84.1

## 5.84.0

## 5.83.5

## 5.83.4

### Patch Changes

- 420b1ad: Provider requests honour HTTP_PROXY / HTTPS_PROXY / NO_PROXY again when Node's env proxy is on (`NODE_USE_ENV_PROXY=1` or `--use-env-proxy`). Since the 300s timeout fix, provider calls went through their own connection pool and skipped the proxy, so they failed on networks that only allow proxied traffic.

## 5.83.3

## 5.83.2

## 5.83.1

## 5.83.0

## 5.82.0

## 5.81.0

## 5.80.1

## 5.80.0

## 5.79.4

## 5.79.3

## 5.79.2

### Patch Changes

- Runtime notices (a worker finished, a background process exited, post-edit diagnostics) no longer count as a new user turn for Anthropic. Before, each notice stripped the run's reasoning mid-run and rewrote the whole cached prefix; now the notice continues the current turn and the cache stays intact.

## 5.79.1

## 5.79.0

## 5.78.0

## 5.77.0

### Minor Changes

- 60a2495: gg-ai can now make embeddings and rerank documents. `embed()` and `rerank()` work through the same provider registry as `stream()`, so apps doing retrieval no longer need their own HTTP calls. `embed()` batches long inputs at each provider's limit and returns one vector per input in input order. It throws instead of padding when the count or `dimensions` don't match, and `normalize: true` L2-normalizes the output. `rerank()` returns `{ index, score }` sorted best-first and checks every index. Embeddings are available for OpenAI, OpenRouter, Gemini (native API with an AI Studio key) and local servers. Reranking is available for OpenRouter and local llama.cpp/vLLM servers. The `palsu` fake provider gets deterministic embed and rerank fakes for tests. Custom providers can add `embed`/`rerank` next to `stream`, and `providerRegistry.supports(name, "embed")` reports what a provider offers. Calling either API on a provider without it (such as Anthropic) throws a `"capability"` error. A new `providerOptions` field passes provider-specific body fields, such as OpenRouter's `provider: { zdr: true }`, to `stream()`, `embed()` and `rerank()` without overriding fields gg-ai sets. gg-agent now forwards `providerOptions` and `fetch` to every model request.

## 5.76.0

## 5.75.1

## 5.75.0

### Patch Changes

- 4f763ed: Packages now declare Node.js 22 or newer as their supported runtime, matching what CI tests. `ggcoder` no longer ships its internal benchmark scripts in the npm tarball, and `gg-core` now has a README covering the model registry, auth storage and local-model discovery.

## 5.74.3

## 5.74.2

## 5.74.1

## 5.74.0

## 5.73.0

## 5.72.0

## 5.71.0

## 5.70.0

## 5.69.0

## 5.68.1

## 5.68.0

## 5.67.1

## 5.67.0

## 5.66.4

## 5.66.3

### Patch Changes

- 946c459: Close six gaps found in the ecosystem scan. Secret redaction now hides the whole password in URLs with no username (`redis://:pw@host`) or an `@` inside the password, both of which previously leaked. ChatGPT-login replies cut off at the output limit now report `max_tokens` (so the agent continues them) instead of passing as finished, a stream that ends early is retried instead of running a tool call with cut-off arguments, and reasoning that only led into a dropped call is no longer replayed. `write` now refuses to overwrite a file the model has only partly read (offset/limit or the 2000-line cap) and names the unread lines, and clearing, rewinding, branching or resuming a conversation makes the model re-read files before changing them. `bash` no longer runs a command whose Stop arrived during sandbox setup, and no longer hangs until the timeout when a command leaves a process running with `&`. Invisible characters are stripped from AGENTS.md/CLAUDE.md, skills, agent files and custom commands before they reach the model. The OS sandbox library is updated to 0.0.78, which fixes a Linux race that could leave a protected file unprotected.

## 5.66.2

## 5.66.1

### Patch Changes

- 7dd643f: Fix GPT-6.1 Sol failing on ChatGPT (Codex) logins with "The 'gpt-6.1-sol' model is not supported when using Codex with a ChatGPT account." The ChatGPT backend only serves GPT-6.1 Sol to Codex clients 0.159.0 and newer, while GG Coder still identified itself as Codex 0.155.1. It now reports Codex 0.159.1, the latest release.

## 5.66.0

### Minor Changes

- Add GG Motion, the desktop app's video workspace: it plans, designs and renders MP4 videos from a prompt, using bundled fonts, music, sound effects, a style library and 3D, and designs every video from a shared motion-language guide rather than fixed templates. Motion is still a work in progress; `max` thinking gives the best results. Replace Claude Sonnet 5 with Claude Sonnet 5.5 (same 1M context and 128K output, now with `xhigh`) as the Anthropic default and compaction model. Sub-agent turns that stop on a loop error now fail instead of passing the child's mid-task narration off as its answer, and the `read` tool's error explains that `offset` takes one line number, not a range.
- 331e868: Replace GPT-6 Sol with GPT-6.1 Sol (`gpt-6.1-sol`, released 2026-09-29). It keeps Sol's shape — 1.05M context on the public Responses API, 272K on the ChatGPT OAuth/Codex route, 128K output, text+image input, $2/$10 per MTok (cached input $0.10) — but now starts at `low` effort, matching OpenAI's Codex catalog. It runs the full ladder up to `ultra`, where it gets the proactive async-subagent orchestration prompt.

  GPT-6.1 Sol is the new OpenAI default (registry, CLI, benchmarks), and GPT-6 Luna stays the fast subagent model. The login hub, footer names, README, and the "not in catalog" error hint now say GPT-6.1 Sol. `gpt-6-sol` is retired: a saved session still on it falls back to the provider default on next start. GPT-6 ids with a point release (`gpt-6.1-*`) now get the Codex responses-lite transport and the six-rung effort ladder; a bare `gpt-6-` prefix check would have missed them.

## 5.65.1

## 5.65.0

## 5.64.3

## 5.64.2

## 5.64.1

## 5.64.0

### Minor Changes

- 4800b0f: Add GPT-6 Sol (`gpt-6-sol`) and GPT-6 Luna (`gpt-6-luna`), released 2026-09-22, and retire the GPT-5.6 family (Sol, Terra, Luna). There is no GPT-6 Terra — OpenAI's Codex catalog upgrades 5.6 Terra to 6 Sol. Both new models get 1.05M context on the public Responses API and 272K on the ChatGPT OAuth/Codex route, 128K output, text+image input, and the responses-lite transport. Sol costs $2/$10 per MTok, defaults to `medium` effort, and runs the full ladder up to `ultra`, where it gets the proactive async-subagent orchestration prompt. Luna costs $0.10/$0.50 per MTok, defaults to `medium`, and tops out at `max`.

  GPT-6 Sol is now the OpenAI default (registry, CLI, benchmarks), and GPT-6 Luna is the fast model for subagents. The login hub, footer names, README, and the "not in catalog" error hint list GPT-6 Astra, Sol, and Luna. A saved session still on a GPT-5.6 id falls back to the provider default on next start.

## 5.63.0

## 5.62.0

## 5.61.1

## 5.61.0

## 5.60.9

## 5.60.8

## 5.60.7

## 5.60.6

## 5.60.5

## 5.60.4

## 5.60.3

## 5.60.2

## 5.60.1

## 5.60.0

## 5.59.4

## 5.59.3

## 5.59.2

## 5.59.1

## 5.59.0

## 5.58.1

## 5.58.0

## 5.57.2

## 5.57.1

## 5.57.0

## 5.56.1

## 5.56.0

## 5.55.1

## 5.55.0

### Minor Changes

- 7ade77f: Fix GPT-6 Astra on the ChatGPT OAuth route. OpenAI gates Astra on the Codex client version (`minimal_client_version: 0.153.0`) and rejected our `0.144.1` header with "requires a newer version of Codex"; we now advertise `0.153.4`, the current openai/codex release. When a future model is gated the same way, the error guidance says plainly that GG Coder needs updating and to switch model meanwhile, instead of echoing OpenAI's "upgrade the app or CLI" as if it were the user's problem.

  Remove GPT-5.5 from the model registry, footers, login hub, README, and CLI defaults (OpenAI now defaults to GPT-5.6 Sol everywhere, matching the registry). Sync the desktop login hub descriptions with the registry for every provider (Claude Fable 5.1, GPT-6 Astra, GLM-5.3-Flash, OpenRouter Qwen3.6-Plus). Drop the last slash-command reference from a generic error hint so guidance reads correctly in the app.

## 5.54.1

## 5.54.0

### Minor Changes

- 7ad7339: Add GPT-6 Astra (`gpt-6-astra`, released 2026-09-03) to the model registry — 1.05M context on the public Responses API, 272K on the ChatGPT OAuth/Codex route, 128k output, text+image input, $10/$50 MTok with cache reads at $1/MTok. It takes the full six-rung Codex effort ladder (low → medium → high → xhigh → max → ultra) and uses the same responses-lite transport and `prompt_cache_options` cache shape as the GPT-5.6 family; at `ultra` it receives the proactive async-subagent orchestration prompt, matching its `multi_agent v2` catalog entry.

  Astra is still rolling out (`visibility: hide` in OpenAI's Codex catalog), so accounts without access get the existing "not in the current Codex catalog" hint, which now names Astra among the alternatives. Through a plain OpenAI API key, OpenAI requires the Responses API for tool calling on Astra, so the Chat Completions path stays text-only — the OAuth Codex route is the supported way to run it as an agent.

## 5.53.3

## 5.53.2

## 5.53.1

## 5.53.0

## 5.52.0

### Minor Changes

- 17ca096: Add Claude Fable 5.1 (`claude-fable-5-1`, released 2026-09-01) to the model registry — 1M context, 128k output, image input, always-on adaptive thinking on the low→max ladder (no xhigh), $10/$50 MTok with cache reads at $0.25/MTok. It replaces Fable 5, which is retired from the registry and the model picker — a session still pinned to it falls back to the provider default on next start. Fable 5.1 rejects forced tool use (`tool_choice` `any`/`tool`) with a 400; gg-coder only ever sends `auto`/`none`, so no call path changes.

  The login screen now derives its provider rows from `AUTH_PROVIDERS` instead of keeping a second hardcoded copy, and a new test pins every provider description to the model registry — which caught two stale ones: Z.AI now lists GLM-5.3-Flash alongside GLM-5.3, and OpenRouter names Qwen3.6-Plus rather than just "multi-provider gateway".

## 5.51.4

## 5.51.3

## 5.51.2

## 5.51.1

## 5.51.0

## 5.50.0

## 5.49.11

## 5.49.10

## 5.49.9

## 5.49.8

## 5.49.7

## 5.49.6

## 5.49.5

## 5.49.4

## 5.49.3

## 5.49.2

## 5.49.1

## 5.49.0

### Minor Changes

- 05685fe: Add Gemini 3.7 Flash (`gemini-3.7-flash`, released 2026-08-13) and retarget `deepseek-v4-pro` to DeepSeek-V4-Pro-0813 under the same API id. 3.7 Flash is Google's most capable Flash for coding and agents — 1M context, 64K output, thinking low/medium/high, video input (20 MB inline cap) — listed as a selectable option for Gemini but kept non-default because it ships on our Code Assist transport ahead of gemini-cli (issue #28802 tracks upstream); free/personal accounts get the existing account-gated 404 guidance while entitled Code Assist Standard/Enterprise accounts can use it. DeepSeek's `deepseek-v4-pro` alias now serves the first stable V4 Pro (0813, supersedes the April preview, calling name unchanged): max output corrected to 393,216 and costTier dropped to `medium` to match the ~$0.43/$0.87 per-MTok pricing; saved sessions keep working since the id is unchanged.
- 05685fe: Add Grok 4.6 (`grok-4.6`, released 2026-08-12) to the model registry and make it the xAI default — 500K context, image input, $2/$6 MTok (under 200K prompt tokens), and a `reasoning_effort` ladder that adds a new `xhigh` top rung (`low`/`medium`/`high` default/`xhigh`), which `XAI_THINKING_LEVELS` now exposes; thinking starts at `xhigh`. Grok 4.5 stays registered as a legacy option, still capped at `high` since it rejects `xhigh`. The OpenAI-compatible transport needs no changes — `xhigh` passes through `toOpenAIReasoningEffort` unchanged — so both the public API and the Grok CLI OAuth proxy serve the new model; CLI/app login defaults point at `grok-4.6`.
- 05685fe: Add a first-class `huggingface` provider backed by Hugging Face's Inference Providers router (`https://router.huggingface.co/v1`, OpenAI-compatible Chat Completions, one HF token with "Make calls to Inference Providers" permission). Model ids are Hub repo paths: `Qwen/Qwen3-Coder-480B-A35B-Instruct` (default; 262K context, tool-native, non-thinking Coder line) and `openai/gpt-oss-120b` (low-tier sibling for summaries and scout sub-agents; reasoning effort low/medium/high). Auth is a static API key wired through the existing apikey login flow in both TUI and desktop app, with label/logo/order entries everywhere providers are enumerated (`config`/`settings-manager`/`app-sidecar`/`auth-providers`/`ModelSelector`/`login`/`provider-labels`/`provider-logos`). Local-weight users keep the existing routes: Ollama `hf.co/...` pulls and any self-hosted OpenAI-compatible server via local endpoints.

## 5.48.0

## 5.47.0

## 5.46.2

## 5.46.1

## 5.46.0

## 5.45.0

## 5.44.3

### Patch Changes

- Export `resolveToolSchema` from gg-ai so the exact request-path tool-schema serialization (raw input-schema passthrough for MCP tools, zod-to-JSON otherwise) is reusable; ggcoder's new tool-catalog test pins every default tool's name, description, and schema against a committed snapshot so accidental schema drift fails CI instead of silently invalidating cached prompt prefixes.

## 5.44.2

## 5.44.1

## 5.44.0

### Minor Changes

- bc99e74: **GLM-5.3 is now the only GLM model.** Z.AI's new coding-first flagship (released 2026-08-14) replaces GLM-5.2, and GLM-5.1 / GLM-4.7 / GLM-4.7 Flash are retired from the registry — they routed to strictly worse coding for the same plan quota, and the coding endpoint already answers `glm-5.2` requests as glm-5.3. Sessions saved on any retired id fall back to the provider default.

  Same GLM-5 base as 5.2 with every gain from post-training: Z.AI reports ~50% better coding and open-source SOTA on Terminal-Bench 3.0 and Agent's Last Exam. Context window (1M) and max output (131K) are unchanged, so compaction budgeting is untouched.

  **GLM thinking is now a real effort ladder, not an on/off toggle.** ggcoder previously sent only `thinking: { type: "enabled" }`, which silently ran Z.AI's `max` default at every setting. The endpoint in fact declares `none, minimal, low, medium, high, xhigh, max` (an unknown value 400s with that list), so `low / medium / high / xhigh / max` are now selectable and sent as `reasoning_effort` alongside the toggle. Measured end-to-end on one hard reasoning prompt: `low` → 0.8K reasoning chars in 15s, `high` → 3.2K in 28s, `max` → 24.9K in 129s. The default stays `max`, matching what the server was already doing, so existing behaviour is unchanged — but dialing effort _down_ is now possible for the first time.

  Note `max` is kept as `max` on the wire for GLM rather than remapped to `xhigh` the way OpenAI-compatible efforts are: GLM spells its own top rung `max`.

  With no low-cost GLM sibling left, compaction-summary and scout sub-agent routing keep GLM-5.3 instead of downshifting — the existing graceful fallback, no crash and no cross-provider jump.

## 5.43.0

## 5.42.0

## 5.41.1

## 5.41.0

## 5.40.1

## 5.40.0

## 5.39.4

## 5.39.3

## 5.39.2

## 5.39.1

## 5.39.0

## 5.38.0

## 5.37.0

## 5.36.0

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

## 5.35.0

## 5.34.3

## 5.34.2

## 5.34.1

## 5.34.0

## 5.33.0

## 5.32.0

## 5.31.0

## 5.30.3

## 5.30.2

## 5.30.1

## 5.30.0

## 5.29.1

## 5.29.0

## 5.28.0

## 5.27.0

## 5.26.3

## 5.26.2

## 5.26.1

## 5.26.0

## 5.25.0

## 5.24.0

## 5.23.3

## 5.23.2

## 5.23.1

## 5.23.0

### Minor Changes

- a6a78c2: Add Claude Opus 5 (`claude-opus-5`, released 2026-07-24) to the model registry — 1M context, 128k output, image input, adaptive thinking with the full effort ladder (low→max, xhigh included), $5/$25 MTok (same price as Opus 4.8). gg-ai treats it as an adaptive-thinking model (no interleaved-thinking beta, xhigh passes through), footers short-name it "Opus" (Opus 4.8 becomes "Opus 4.8"), login/provider descriptions mention it, and gg-boss's default boss model moves from `claude-opus-4-8` to `claude-opus-5`. Opus 4.8 stays registered as a legacy option.

## 5.22.6

## 5.22.5

## 5.22.4

## 5.22.3

## 5.22.2

## 5.22.1

### Patch Changes

- Reliability fixes from the baseline harness (bench/baseline):
  - **Truncated-stream guard (gg-ai):** a clean stream close with no terminal event (no `message_stop` / `finish_reason`) now throws a retryable `ProviderError(504)` instead of silently returning partial text as a phantom-complete `end_turn`. Applies to both the Anthropic and OpenAI-compatible providers.
  - **Sidecar bounds (ggcoder):** inbound HTTP bodies capped at 10 MB (413) via `readCappedBody`; the `~/.gg` progress `fs.watch` handle is now closed on shutdown; the project-file glob search streams and bails after 50k entries. Closes three unbounded-memory/leak paths.
  - **Cap-divergence marker (gg-agent):** `capToolResults`/`capTurnToolResults` now stamp `ToolResult.capped = { originalChars, keptChars, scope }` when they trim, so the event-transcript vs model-input divergence is programmatically visible. Internal metadata only — never serialized to the provider.
  - **Empty-part serializer fix (gg-ai):** `toAnthropicMessages` no longer emits empty text parts (user `""`, user `{text:""}`, settled assistant `""`), eliminating live Anthropic 400 "text content blocks must be non-empty" failures.
  - **Tool-id remap fix (gg-ai):** `remapToolCallId` now strips the full `toolu_` prefix (`slice(6)`), mapping `toolu_01ABC` → clean `call_01ABC` instead of the lossy double-underscore `call__01ABC`.

## 5.22.0

## 5.21.0

## 5.20.5

## 5.20.4

## 5.20.3

## 5.20.2

## 5.20.1

## 5.20.0

## 5.19.6

## 5.19.5

## 5.19.4

## 5.19.3

### Patch Changes

- b6e7562: Compress large OpenAI Codex request bodies with zstd and automatically retry HTTP 507 upstream retry-buffer failures.

## 5.19.2

## 5.19.1

## 5.19.0

## 5.18.0

### Minor Changes

- e00de5b: Add Kimi K3 as Moonshot's default model with its 1M-token multimodal registry metadata and endpoint-specific max-effort request handling for both the public API and Kimi Code OAuth. Keep Kimi K2.7 Code available as the dedicated coding alternative.

## 5.17.0

### Minor Changes

- a3916ff: Harden provider error handling, cancellation settlement, review evidence, LSP confidence, route-aware context limits, turn metrics, and durable child-agent recovery.

## 5.16.0

## 5.15.1

## 5.15.0

## 5.14.0

## 5.13.3

## 5.13.2

## 5.13.1

## 5.13.0

## 5.12.0

## 5.11.0

## 5.10.1

## 5.10.0

## 5.9.7

## 5.9.6

## 5.9.5

## 5.9.4

## 5.9.3

## 5.9.2

## 5.9.1

### Patch Changes

- Fix error guidance to use desktop-app UI actions instead of CLI commands in the gg-app

## 5.9.0

## 5.8.8

## 5.8.7

## 5.8.6

## 5.8.5

## 5.8.4

## 5.8.3

## 5.8.2

## 5.8.1

## 5.8.0

## 5.7.0

## 5.6.3

## 5.6.2

## 5.6.1

## 5.6.0

## 5.5.1

## 5.5.0

## 5.4.3

## 5.4.2

## 5.4.1

## 5.4.0

## 5.3.0

## 5.2.0

## 5.1.2

## 5.1.1

## 5.1.0

## 5.0.0

## 4.15.0

## 4.14.3

## 4.14.2

## 4.14.1

## 4.14.0

## 4.13.3

## 4.13.2

## 4.13.1

## 4.13.0

### Minor Changes

- Update system prompt talk section for ADHD-readable responses

  Rewrite `renderTalkSection()` so every reply leads with the outcome word
  (Fixed/Done/Broken/Failed), enforces bottom-line-first scanning, one idea
  per line, pick-don't-menu, concrete metrics, no unresolved it-depends, and
  affirmative phrasing. Designed for fast scanning and low working memory.

## 4.12.2

### Patch Changes

- Fix Windows sidecar crash: the session-folder name encoder (`encodeCwd`) now strips Windows extended-length path prefixes (`\\?\` and `\\?\UNC\`) and all reserved filename characters (`<>:"|?*`). Previously, Windows canonicalized cwds (`\\?\C:\Users\brams`) produced illegal folder names containing `?`, causing `mkdir` ENOENT and a fatal sidecar crash on startup — blocking OAuth/login for all Windows users.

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

## 4.12.0

### Minor Changes

- Add generate_image tool: generate and edit images via OpenAI gpt-image-2 through the Codex backend. Conditionally registered when OpenAI is connected. Includes inline image preview in transcript, shimmering skeleton placeholder during generation, 1:1 history reconstruction for tool-produced images and sub-agent groups on session resume, and image path exposure for multi-turn editing.

## 4.11.3

## 4.11.2

## 4.11.1

## 4.11.0

## 4.10.2

## 4.10.1

## 4.10.0

### Minor Changes

- Update Kimi to K2.7 (`kimi-k2.7-code`) as the Moonshot default model, replacing Kimi K2.6 across the registry, CLI, login UI, and docs.

  Harden Kimi OAuth token refresh so it no longer silently falls back to a paid Moonshot API key: refresh reuses the existing refresh token when the server doesn't rotate it, tokens are renewed proactively before expiry (60s skew), `baseUrl` is preserved across refreshes, and a genuinely-dead OAuth credential now logs a warning instead of switching billing silently.

## 4.9.1

## 4.9.0

## 4.8.7

## 4.8.6

## 4.8.5

## 4.8.4

## 4.8.3

## 4.8.2

## 4.8.1

## 4.8.0

### Minor Changes

- Add Claude Fable 5 (`claude-fable-5`) and Claude Mythos 5 (`claude-mythos-5`) to the model registry with adaptive thinking (low→max), correct beta-header handling in the Anthropic provider, footer short names, and a clear invite-only (Project Glasswing) error for Mythos instead of the raw `not_found_error`.

## 4.7.0

## 4.6.3

### Patch Changes

- Fix Anthropic rejecting foreign `raw` content blocks (e.g. OpenAI Codex encrypted reasoning items) when switching a session to an Anthropic model. Raw blocks whose wire type isn't a valid Anthropic input content block are now dropped on the way out.

## 4.6.2

### Patch Changes

- Fix OpenAI OAuth account switching by adding prompt=login to authorize URL. Previously, re-running `ggcoder login` with OpenAI would silently re-approve the cached browser session, preventing users from switching accounts.

## 4.6.1

### Patch Changes

- Fix provider stream cancellation and usage-limit handling, and sanitize Codex tool-call IDs when continuing sessions across model transports.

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

## 4.5.0

## 4.4.0

### Minor Changes

- 9e381ad: Extract `@kenkaiiii/gg-core` — a provider-agnostic, UI-free shared foundation
  that owns the model registry, thinking levels, app paths, OAuth + auth storage,
  the file-writer logger core, telegram + voice transcription, and the
  self-updater. ggcoder, gg-boss, and gg-editor now inherit a single source of
  truth for provider-coupled code instead of maintaining duplicates.

  Move provider-error classification into `@kenkaiiii/gg-ai` as
  `classifyProviderError`, reconciled with `isHardBillingMessage` so billing
  wording lives in one place.
