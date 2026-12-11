<p align="center">
  <img src="gg-app/icon-source.png" alt="GG Coder app icon" width="128">
</p>

<p align="center">
  <img src="docs/art/home.png" alt="GG Coder desktop home screen">
</p>

<p align="center">
  <strong>Cause the other agents piss me off.</strong>
</p>

<p align="center">
  <strong>English</strong> | <a href="README.zh-CN.md">简体中文</a> | <a href="README.ja.md">日本語</a> | <a href="README.ko.md">한국어</a> | <a href="README.es.md">Español</a> | <a href="README.pt-BR.md">Português</a> | <a href="README.de.md">Deutsch</a> | <a href="README.fr.md">Français</a>
</p>

<p align="center">
  <a href="https://github.com/KenKaiii/gg-framework/releases/latest"><img src="https://img.shields.io/github/v/release/KenKaiii/gg-framework?style=for-the-badge&label=Download&color=b0b6ff" alt="GG Coder desktop release"></a>
  <a href="https://github.com/KenKaiii/gg-framework"><img src="https://img.shields.io/github/stars/KenKaiii/gg-framework?style=for-the-badge&label=Stars&color=yellow" alt="Star GG Coder on GitHub"></a>
  <a href="https://github.com/KenKaiii/gg-framework/releases"><img src="https://img.shields.io/github/downloads/KenKaiii/gg-framework/total?style=for-the-badge&label=App%20downloads&color=2ecc71" alt="Desktop app downloads"></a>
  <a href="https://www.npmjs.com/package/@kenkaiiii/ggcoder"><img src="https://img.shields.io/npm/dm/@kenkaiiii/ggcoder?style=for-the-badge&label=CLI%20downloads&color=2ecc71" alt="ggcoder npm downloads per month"></a>
  <a href="https://www.npmjs.com/package/@kenkaiiii/ggcoder"><img src="https://img.shields.io/npm/v/@kenkaiiii/ggcoder?style=for-the-badge&label=CLI&color=blue" alt="ggcoder npm version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0-blue.svg?style=for-the-badge" alt="AGPL-3.0 License"></a>
  <a href="https://youtube.com/@kenkaidoesai"><img src="https://img.shields.io/badge/YouTube-FF0000?style=for-the-badge&logo=youtube&logoColor=white" alt="YouTube"></a>
  <a href="https://www.skool.com/kenkai"><img src="https://img.shields.io/badge/Skool-Raid%2B-b0b6ff?style=for-the-badge" alt="Raid+ on Skool"></a>
  <a href="https://www.kenkais.com"><img src="https://img.shields.io/badge/Website-kenkais.com-b0b6ff?style=for-the-badge" alt="kenkais.com"></a>
</p>

GG Coder is a desktop coding agent that gets more out of the AI subscription you already pay for.

> [!TIP]
> **Want the step-by-step guide?**
>
> - **Raid+:** land your first paying client in 90 days or your money back, plus private tools you won't find anywhere else: [skool.com/kenkai](https://www.skool.com/kenkai)
> - **Want it built for you?** [work.kenkais.com](https://work.kenkais.com/)

> ⭐ **If GG Coder saves you time or money, give it a star.** It's the main way other developers find it.

## Why GG Coder

The coding agents from the big AI providers are bloated: huge built-in instructions sent with every request, and little you can change beyond add-ons like skills. You pay for that bloat in usage, and you wait for it on every step.

GG Coder runs the same powerful models without the bloat. The job gets done sooner and uses less: more out of your subscription, or a smaller API bill.

> [!NOTE]
> **Faster doesn't mean more tokens per second.** Every agent below ran the same model, so the model itself was equally fast for all of them. What differs is the agent: how much it makes the model read and write, and how many steps it takes to finish. Less of both gets the job done sooner and uses less.

<img src="docs/art/readme-usage.webp" alt="Where your usage goes: a bloated agent re-sends huge built-in instructions with every request, GG Coder sends a sliver and finishes in fewer requests" width="100%">

In a race of 20 agents on the same model, GG Coder finished first and used the least. Claude Code took 39% longer and used 169% more for the same work.

<img src="docs/art/readme-race.webp" alt="Same task, same model: GG Coder finishes in 102 s for $0.014, Claude Code takes 142 s and $0.037" width="100%">

| Agent              | Time to finish | Usage           |
| ------------------ | -------------- | --------------- |
| **GG Coder**       | **102 s**      | **$0.014**      |
| Codewhale          | 112 s (+10%)   | $0.022 (+58%)   |
| Goose              | 132 s (+29%)   | $0.020 (+46%)   |
| GitHub Copilot CLI | 136 s (+33%)   | $0.025 (+83%)   |
| Kimi Code          | 138 s (+36%)   | $0.024 (+74%)   |
| Claude Code        | 142 s (+39%)   | $0.037 (+169%)  |
| ForgeCode          | 155 s (+52%)   | $0.042 (+204%)  |
| Dirac              | 160 s (+57%)   | $0.029 (+114%)  |
| Crush              | 165 s (+62%)   | $0.037 (+173%)  |
| Factory Droid      | 167 s (+64%)   | $0.025 (+83%)   |
| Mistral Vibe       | 169 s (+66%)   | $0.036 (+164%)  |
| DeepSeek-Reasonix  | 170 s (+67%)   | $0.027 (+99%)   |
| Oh My Pi           | 170 s (+67%)   | $0.031 (+123%)  |
| Xum                | 172 s (+69%)   | $0.041 (+203%)  |
| Docker Agent       | 173 s (+70%)   | $0.021 (+51%)   |
| Qwen Code          | 177 s (+74%)   | $0.049 (+257%)  |
| Prime Agent        | 190 s (+86%)   | $0.029 (+111%)  |
| Hermes Agent       | 190 s (+87%)   | $0.027 (+100%)  |
| Deep Agents        | 201 s (+97%)   | $0.041 (+198%)  |
| jcode              | 380 s (+274%)  | $0.178 (+1196%) |

<sub>Table: one full race on 4 November 2026. 20 agents, each on a current stable release (GG Coder v0.102.0), 7 tasks, 5 runs each (700 runs), all on Claude Haiku 5.5 with the same thinking setting. Every agent got the same prompts and a fresh copy of the project each run, and ran bare, GG Coder included: its own built-in prompt and tools, with no skills, plugins, MCP servers or custom instructions. The tasks use small test projects plus one question about Vite's codebase (v8.3.5), so no agent works on its own code. A run counts only if hidden tests pass or the answer is correct.</sub>

## Also included

- **Done means checked.** Ken Autopilot keeps the work going until it's actually verified.
- **Ship it properly, even as a beginner.** Coding is only part of it. One-click checks for security, compliance, data safety, accessibility, tests and more, so you don't need to know what to ask for.
- **Your subscriptions.** Claude, ChatGPT, Kimi Code, MiniMax and MiMo plans, any API key, or local models.
- **Play:** one channel for all your projects. Its captain hands each job to a coder in the right project, watches your CI and pull requests, and stops for your approval before anything risky.
  <br><img src="docs/art/readme-play.webp" alt="A Play channel: the captain hands the fix to a coder, asks before pushing, then reports back" width="100%">
- **GG Goals:** hand over a whole goal; a team of workers sees it through.
- **Chat:** conversations that remember context.
- **GG Motion:** turns your ideas into videos.
- **GG Coder for iPhone:** your agents in your pocket. Answer, approve and stop them from anywhere. [Join the beta on TestFlight](https://testflight.apple.com/join/gHGMuU1K).

## Get started

1. Install GG Coder:

   **macOS (Apple Silicon):** [Download the latest release](https://github.com/KenKaiii/gg-framework/releases/latest) and open the `.dmg`.

   **Windows:** [Download the latest release](https://github.com/KenKaiii/gg-framework/releases/latest) and run the `.exe` installer.

   **Linux (x86_64):** [Download the latest release](https://github.com/KenKaiii/gg-framework/releases/latest) and install the `.deb` (`sudo apt install ./GG*.deb`) or `.rpm` (`sudo dnf install ./GG*.rpm`).

   **Development:** With Node.js, pnpm, and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) installed:

   ```bash
   git clone https://github.com/KenKaiii/gg-framework.git
   cd gg-framework
   pnpm install
   pnpm build
   pnpm --filter gg-app tauri dev
   ```

2. Open the app, connect your AI provider, and pick Play, Code, Chat, Goals or Motion.

## Build with the framework

Want the engine without the desktop app? Use the same packages in your own apps. Install just what you need.

- [**@kenkaiiii/gg-ai**](packages/gg-ai/README.md): Connect to AI providers and stream responses.
- [**@kenkaiiii/gg-agent**](packages/gg-agent/README.md): Build agents that use your tools and work through tasks.
- [**@kenkaiiii/gg-core**](packages/gg-core/README.md): Model selection, authentication, and local model discovery.
- [**@kenkaiiii/gg-engine**](packages/gg-engine/README.md): The coding agent, sessions, and tools behind the app and CLI.
- [**@kenkaiiii/gg-protocol**](packages/gg-protocol/README.md): Types for the app's HTTP contract with the engine.
- [**@kenkaiiii/ggcoder**](packages/ggcoder/README.md): The command-line app.

For your own agent, start here:

```bash
npm install @kenkaiiii/gg-ai @kenkaiiii/gg-agent
```

The package links above cover setup and usage. Licensed under AGPL-3.0: you can build on it, and if you distribute your changes or run them as a network service, you share their source under the same license.

## Contributing

Bug reports, ideas and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md) before you start.

## Learn with me

Want to make money with AI? **[Raid+](https://www.skool.com/kenkai)**: land your first paying client in 90 days or your money back, plus private tools you won't find anywhere else.

Want it built for you? **[work.kenkais.com](https://work.kenkais.com/)**

## Star history

<a href="https://star-history.com/#KenKaiii/gg-framework&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date&amp;theme=dark">
    <img alt="GG Coder star history chart" src="https://api.star-history.com/svg?repos=KenKaiii/gg-framework&amp;type=Date">
  </picture>
</a>

<p align="center">If GG Coder is useful to you, ⭐ star the repo so more people find it.</p>
